import { z } from 'zod'

export const EXTENSION_ID_RE = /^[a-z0-9][a-z0-9-]{1,47}$/
export const EXTENSION_ITEM_ID_RE = /^[a-z0-9][a-z0-9-]{0,47}$/
export const EXTENSION_TILE_RE = /^ext:([a-z0-9][a-z0-9-]{1,47}):([a-z0-9][a-z0-9-]{0,47})$/
export const EXTENSION_VIEW_RE = /^ext:([a-z0-9][a-z0-9-]{1,47}):([a-z0-9][a-z0-9-]{0,47})$/

export type ExtensionTileType = `ext:${string}:${string}`
export type ExtensionViewKind = `ext:${string}:${string}`

export function extensionTileType(extensionId: string, tileId: string): ExtensionTileType {
  return `ext:${extensionId}:${tileId}`
}

export function isExtensionTileType(type: string): type is ExtensionTileType {
  return EXTENSION_TILE_RE.test(type)
}

export function parseExtensionTileType(type: string): { extensionId: string; tileId: string } | null {
  const m = EXTENSION_TILE_RE.exec(type)
  if (!m) return null
  return { extensionId: m[1], tileId: m[2] }
}

export function extensionViewId(extensionId: string, pageId: string): ExtensionViewKind {
  return `ext:${extensionId}:${pageId}`
}

export function isExtensionView(view: string): view is ExtensionViewKind {
  return EXTENSION_VIEW_RE.test(view)
}

export function parseExtensionView(view: string): { extensionId: string; pageId: string } | null {
  const m = EXTENSION_VIEW_RE.exec(view)
  if (!m) return null
  return { extensionId: m[1], pageId: m[2] }
}

export const extensionTileManifestSchema = z.object({
  id: z.string().regex(EXTENSION_ITEM_ID_RE, 'Tile id must be lowercase alphanumeric/hyphen'),
  label: z.string().trim().min(1).max(60),
  description: z.string().trim().min(1).max(160),
  minW: z.number().int().min(1).max(12).default(2),
  minH: z.number().int().min(1).max(6).default(2),
  defaultW: z.number().int().min(1).max(12).default(3),
  defaultH: z.number().int().min(1).max(6).default(2),
  allowMultiple: z.boolean().default(false),
  /** Optional page id inside the same extension opened when tapping the tile */
  navPageId: z.string().regex(EXTENSION_ITEM_ID_RE).optional(),
  /** True when the tile renders its own buttons/controls */
  interactive: z.boolean().optional(),
  /** True for edge-to-edge media tiles with no inner padding */
  fullBleed: z.boolean().optional()
})

export const extensionPageManifestSchema = z.object({
  id: z.string().regex(EXTENSION_ITEM_ID_RE, 'Page id must be lowercase alphanumeric/hyphen'),
  label: z.string().trim().min(1).max(40),
  /** If true, adds a button in the top kiosk navigation bar */
  showInNav: z.boolean().default(false)
})

export const extensionCompanionPageManifestSchema = z.object({
  id: z.string().regex(EXTENSION_ITEM_ID_RE, 'Companion page id must be lowercase alphanumeric/hyphen'),
  label: z.string().trim().min(1).max(24),
  /** If true, adds a tab in the Phone Companion navigation bar (matches kiosk pages.showInNav) */
  showInNav: z.boolean().default(false)
})

export const extensionEntrySchema = z.object({
  main: z.string().trim().min(1).max(120).optional(),
  renderer: z.string().trim().min(1).max(120).optional(),
  companion: z.string().trim().min(1).max(120).optional(),
  style: z.string().trim().min(1).max(120).optional()
})

export const extensionManifestSchema = z.object({
  id: z.string().regex(EXTENSION_ID_RE, 'Extension id must be 2-48 lowercase alphanumeric/hyphen chars'),
  name: z.string().trim().min(1).max(60),
  version: z.string().trim().min(1).max(32),
  description: z.string().trim().min(1).max(240),
  author: z.string().trim().min(1).max(80).optional(),
  repo: z.string().trim().max(200).optional(),
  minHostVersion: z.string().trim().max(32).optional(),
  hasSettings: z.boolean().default(false),
  entry: extensionEntrySchema.default({}),
  tiles: z.array(extensionTileManifestSchema).default([]),
  pages: z.array(extensionPageManifestSchema).default([]),
  companionPages: z.array(extensionCompanionPageManifestSchema).default([])
})

export type ExtensionTileManifest = z.infer<typeof extensionTileManifestSchema>
export type ExtensionPageManifest = z.infer<typeof extensionPageManifestSchema>
export type ExtensionCompanionPageManifest = z.infer<typeof extensionCompanionPageManifestSchema>
export type ExtensionManifest = z.infer<typeof extensionManifestSchema>

export interface InstalledExtensionDto {
  id: string
  manifest: ExtensionManifest
  enabled: boolean
  installedAt: string | null
  sourceRepo: string | null
  loadError: string | null
  hasRendererBundle: boolean
  hasCompanionBundle: boolean
  hasStyleBundle: boolean
}

export interface ExtensionUpdateInfoDto {
  id: string
  currentVersion: string
  latestVersion: string | null
  hasUpdate: boolean
  repo: string | null
}

export interface ExtensionNavTabItem {
  id: ExtensionViewKind
  extensionId: string
  extensionName: string
  label: string
  kiosk: boolean
  companion: boolean
}

/** Collects toggleable navigation tabs contributed by enabled extensions across kiosk & Phone Companion. */
export function collectExtensionNavTabs(extensions: InstalledExtensionDto[]): ExtensionNavTabItem[] {
  const byId = new Map<string, ExtensionNavTabItem>()
  for (const ext of extensions) {
    if (!ext.enabled) continue
    for (const page of ext.manifest.pages) {
      if (!page.showInNav) continue
      const id = extensionViewId(ext.id, page.id)
      const existing = byId.get(id)
      if (existing) {
        existing.kiosk = true
      } else {
        byId.set(id, {
          id,
          extensionId: ext.id,
          extensionName: ext.manifest.name,
          label: page.label,
          kiosk: true,
          companion: false
        })
      }
    }
    if (ext.hasCompanionBundle) {
      for (const page of ext.manifest.companionPages) {
        if (!page.showInNav) continue
        const id = extensionViewId(ext.id, page.id)
        const existing = byId.get(id)
        if (existing) {
          existing.companion = true
        } else {
          byId.set(id, {
            id,
            extensionId: ext.id,
            extensionName: ext.manifest.name,
            label: page.label,
            kiosk: false,
            companion: true
          })
        }
      }
    }
  }
  return [...byId.values()]
}

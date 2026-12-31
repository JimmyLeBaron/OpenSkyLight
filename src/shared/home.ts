import type { BuiltinHomeTileType, HomePage, HomeTile, HomeTileConfig, HomeTileType } from './types'
import { isExtensionTileType } from './extensions'

/**
 * Pure grid math for the customizable home screen. Shared by the renderer
 * (drag/resize validation) and the tests; no DOM, no Electron.
 */

export const HOME_COLS = 12
export const HOME_ROWS = 6

export interface TileSpec {
  minW: number
  minH: number
  defaultW: number
  defaultH: number
  allowMultiple: boolean
  /** The only config keys this tile type may carry — the single source of
   * truth that sanitizeLayout enforces (per-type, so a list tile can never
   * smuggle a cameraId, and forgetting a key here fails visibly in tests). */
  configKeys: (keyof HomeTileConfig)[]
}

export const TILE_SPECS: Record<BuiltinHomeTileType, TileSpec> = {
  todayEvents: { minW: 3, minH: 3, defaultW: 4, defaultH: 6, allowMultiple: false, configKeys: ['color'] },
  weekAgenda: { minW: 4, minH: 3, defaultW: 5, defaultH: 4, allowMultiple: false, configKeys: ['color'] },
  weather: { minW: 2, minH: 2, defaultW: 3, defaultH: 2, allowMultiple: false, configKeys: ['color'] },
  choresProgress: { minW: 2, minH: 2, defaultW: 3, defaultH: 2, allowMultiple: false, configKeys: ['color'] },
  starBalances: { minW: 2, minH: 2, defaultW: 2, defaultH: 2, allowMultiple: false, configKeys: ['color'] },
  list: { minW: 2, minH: 3, defaultW: 3, defaultH: 4, allowMultiple: true, configKeys: ['listId', 'color'] },
  meals: { minW: 2, minH: 2, defaultW: 3, defaultH: 2, allowMultiple: false, configKeys: ['color'] },
  clock: { minW: 2, minH: 2, defaultW: 2, defaultH: 2, allowMultiple: false, configKeys: ['color'] },
  photo: { minW: 2, minH: 2, defaultW: 3, defaultH: 4, allowMultiple: true, configKeys: ['color'] },
  news: { minW: 3, minH: 2, defaultW: 4, defaultH: 3, allowMultiple: true, configKeys: ['feedId', 'color'] },
  camera: { minW: 3, minH: 2, defaultW: 4, defaultH: 3, allowMultiple: true, configKeys: ['cameraId', 'color'] },
  timer: { minW: 3, minH: 2, defaultW: 4, defaultH: 3, allowMultiple: false, configKeys: ['color'] },
  navShortcut: { minW: 2, minH: 1, defaultW: 2, defaultH: 2, allowMultiple: true, configKeys: ['target', 'color'] },
  goalsOverview: { minW: 2, minH: 2, defaultW: 4, defaultH: 3, allowMultiple: false, configKeys: ['color'] },
  goalSpotlight: { minW: 2, minH: 2, defaultW: 3, defaultH: 2, allowMultiple: true, configKeys: ['goalId', 'color'] },
  mealieDinner: { minW: 3, minH: 3, defaultW: 6, defaultH: 4, allowMultiple: false, configKeys: ['color'] }
}

const DEFAULT_EXTENSION_TILE_SPEC: TileSpec = {
  minW: 2,
  minH: 2,
  defaultW: 3,
  defaultH: 2,
  allowMultiple: false,
  configKeys: ['color']
}

export function getTileSpec(type: HomeTileType, extraSpecs?: Record<string, TileSpec>): TileSpec {
  if (type in TILE_SPECS) return TILE_SPECS[type as BuiltinHomeTileType]
  if (extraSpecs && type in extraSpecs) return extraSpecs[type]
  return DEFAULT_EXTENSION_TILE_SPEC
}

/** Tiles the full 12x6 grid with no gaps. Clock/weather tiles are NOT placed by
 * default — the header already shows both — but stay in the Add Tile sheet. */
export const DEFAULT_HOME_LAYOUT: HomeTile[] = [
  { id: 'default-todayEvents', type: 'todayEvents', x: 0, y: 0, w: 4, h: 6 },
  { id: 'default-weekAgenda', type: 'weekAgenda', x: 4, y: 0, w: 5, h: 6 },
  { id: 'default-meals', type: 'meals', x: 9, y: 0, w: 3, h: 2 },
  { id: 'default-choresProgress', type: 'choresProgress', x: 9, y: 2, w: 3, h: 2 },
  { id: 'default-starBalances', type: 'starBalances', x: 9, y: 4, w: 3, h: 2 }
]

export const MAX_HOME_PAGES = 8
export const HOME_PAGE_NAME_MAX = 32
export const DEFAULT_HOME_PAGE_ID = 'page-home'
export const DEFAULT_HOME_PAGE_NAME = 'Home'
export const DEFAULT_HOME_PAGES: HomePage[] = [
  { id: DEFAULT_HOME_PAGE_ID, name: DEFAULT_HOME_PAGE_NAME, tiles: DEFAULT_HOME_LAYOUT }
]

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

export function inBounds(r: Rect): boolean {
  return r.x >= 0 && r.y >= 0 && r.w >= 1 && r.h >= 1 && r.x + r.w <= HOME_COLS && r.y + r.h <= HOME_ROWS
}

/** Can `rect` be placed without leaving the grid or hitting another tile? */
export function canPlace(layout: HomeTile[], rect: Rect, excludeId?: string): boolean {
  if (!inBounds(rect)) return false
  return layout.every((t) => t.id === excludeId || !rectsOverlap(t, rect))
}

/** First free w×h spot scanning row-major, or null when the grid is full. */
export function findFreeSpot(layout: HomeTile[], w: number, h: number): { x: number; y: number } | null {
  for (let y = 0; y + h <= HOME_ROWS; y++) {
    for (let x = 0; x + w <= HOME_COLS; x++) {
      if (canPlace(layout, { x, y, w, h })) return { x, y }
    }
  }
  return null
}

const TILE_TYPES = new Set<string>(Object.keys(TILE_SPECS))

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/**
 * Make any stored value safe to render: drop garbage, clamp coords, enforce
 * per-type minimum sizes, dedupe ids, and resolve overlaps deterministically.
 * Returns DEFAULT_HOME_LAYOUT when the value isn't an array at all.
 */
export function sanitizeLayout(raw: unknown, extraSpecs?: Record<string, TileSpec>): HomeTile[] {
  if (!Array.isArray(raw)) return DEFAULT_HOME_LAYOUT
  const out: HomeTile[] = []
  const seenIds = new Set<string>()

  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue
    const t = entry as Partial<HomeTile>
    if (typeof t.type !== 'string' || (!TILE_TYPES.has(t.type) && !isExtensionTileType(t.type))) continue
    // id constraints mirror homeTileSchema — anything sanitize keeps must
    // also be SAVEABLE, or the user gets stuck unable to persist any edit
    if (typeof t.id !== 'string' || t.id.length === 0 || t.id.length > 80 || seenIds.has(t.id)) continue
    const spec = getTileSpec(t.type as HomeTileType, extraSpecs)

    let w = clamp(Math.round(Number(t.w) || spec.defaultW), spec.minW, HOME_COLS)
    let h = clamp(Math.round(Number(t.h) || spec.defaultH), spec.minH, HOME_ROWS)
    let x = clamp(Math.round(Number(t.x) || 0), 0, HOME_COLS - 1)
    let y = clamp(Math.round(Number(t.y) || 0), 0, HOME_ROWS - 1)
    // shift left/up before shrinking
    x = Math.min(x, HOME_COLS - w)
    y = Math.min(y, HOME_ROWS - h)

    let rect: Rect = { x, y, w, h }
    if (!canPlace(out, rect)) {
      const spot = findFreeSpot(out, w, h) ?? findFreeSpot(out, spec.minW, spec.minH)
      if (!spot) continue // grid full — drop the tile
      const fitsDefault = canPlace(out, { ...spot, w, h })
      rect = fitsDefault ? { ...spot, w, h } : { ...spot, w: spec.minW, h: spec.minH }
    }

    seenIds.add(t.id)
    // copy only this type's declared config keys, with schema-compatible values
    let config: HomeTileConfig | undefined
    if (spec.configKeys.length > 0 && t.config && typeof t.config === 'object') {
      const rawConfig = t.config as Record<string, unknown>
      for (const key of spec.configKeys) {
        const value = rawConfig[key]
        if (typeof value !== 'string' || value.length < 1 || value.length > 200) continue
        if (key === 'color' && !/^#[0-9a-fA-F]{6}$/.test(value)) continue
        if (
          key === 'target' &&
          !['calendar', 'chores', 'goals', 'lists', 'recipes', 'settings'].includes(value)
        ) {
          continue
        }
        config = { ...config, [key]: value }
      }
    }
    out.push({
      id: t.id,
      type: t.type as HomeTileType,
      ...rect,
      ...(config ? { config } : {})
    })
  }
  return out
}

/**
 * Make stored multi-page Home layouts safe to render. Preserves intentionally
 * empty pages (`tiles: []`), clamps/trims names, dedupes ids, enforces
 * MAX_HOME_PAGES, and migrates legacy single-page `homeLayout` values.
 */
export function sanitizePages(
  rawPages: unknown,
  legacyLayout?: unknown,
  extraSpecs?: Record<string, TileSpec>
): HomePage[] {
  if (Array.isArray(rawPages)) {
    const out: HomePage[] = []
    const seenIds = new Set<string>()
    for (const entry of rawPages) {
      if (out.length >= MAX_HOME_PAGES) break
      if (typeof entry !== 'object' || entry === null) continue
      const p = entry as Partial<HomePage>
      if (typeof p.id !== 'string' || p.id.length === 0 || p.id.length > 80 || seenIds.has(p.id)) continue
      seenIds.add(p.id)
      const trimmed = typeof p.name === 'string' ? p.name.trim().slice(0, HOME_PAGE_NAME_MAX) : ''
      const name = trimmed.length > 0 ? trimmed : out.length === 0 ? DEFAULT_HOME_PAGE_NAME : `Page ${out.length + 1}`
      const tiles = Array.isArray(p.tiles) ? sanitizeLayout(p.tiles, extraSpecs) : []
      out.push({ id: p.id, name, tiles })
    }
    if (out.length > 0) return out
  }
  return [
    {
      id: DEFAULT_HOME_PAGE_ID,
      name: DEFAULT_HOME_PAGE_NAME,
      tiles: sanitizeLayout(legacyLayout, extraSpecs)
    }
  ]
}

/** Swap the page at `index` with its neighbor in direction `delta`. No-op at boundaries. */
export function reorderPages(pages: HomePage[], index: number, delta: -1 | 1): HomePage[] {
  const nextIndex = index + delta
  if (index < 0 || index >= pages.length || nextIndex < 0 || nextIndex >= pages.length) {
    return pages
  }
  const copy = [...pages]
  const tmp = copy[index]!
  copy[index] = copy[nextIndex]!
  copy[nextIndex] = tmp
  return copy
}

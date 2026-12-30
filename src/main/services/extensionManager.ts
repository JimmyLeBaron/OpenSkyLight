import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { extname, join, resolve, sep } from 'node:path'
import { protocol, safeStorage } from 'electron'
import {
  EXTENSION_ID_RE,
  extensionManifestSchema,
  parseExtensionTileType,
  parseExtensionView,
  type ExtensionManifest,
  type ExtensionUpdateInfoDto,
  type InstalledExtensionDto
} from '@shared/extensions'
import type { AppSettings, PersonDto } from '@shared/types'
import type { SettingsService } from './settingsService'
import type { PeopleService } from './peopleService'
import type { AuthService } from './authService'
import type { Kiosk } from '../kiosk/kiosk'
import { AppError } from './errors'
import { extractZipSafely } from './zipExtract'

export interface ExtensionIpcOptions {
  companion?: boolean
}

export type ExtensionIpcHandler = (
  payload: unknown,
  caller: 'kiosk' | 'companion'
) => Promise<unknown> | unknown

export interface ExtensionMainContext {
  id: string
  manifest: ExtensionManifest
  dataDir: string
  settings: {
    get<T = unknown>(key: string, fallback?: T): T | undefined
    set(key: string, value: unknown): void
    getAll(): Record<string, unknown>
  }
  secrets: {
    get(key: string): string | null
    set(key: string, value: string): void
    delete(key: string): void
  }
  ipc: {
    handle(method: string, handler: ExtensionIpcHandler, opts?: ExtensionIpcOptions): void
  }
  people: {
    list(): PersonDto[]
  }
  hostSettings: {
    getAll(): AppSettings
  }
  kiosk: {
    isSleeping(): boolean
    wakeScreensaver(): void
  }
  auth: {
    pinSet(): boolean
    isUnlocked(): boolean
    assertUnlocked(): void
  }
  fetch: typeof fetch
  broadcast: () => void
  log: (...args: unknown[]) => void
}

interface LoadedExtensionRuntime {
  dispose?: () => void | Promise<void>
  handlers: Map<string, { handler: ExtensionIpcHandler; companion: boolean }>
}

interface StoredExtMeta {
  enabled: boolean
  installedAt: string | null
  sourceRepo: string | null
}

const MIME_MAP: Record<string, string> = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2'
}

const GITHUB_REPO_RE = /^(?:https?:\/\/github\.com\/)?([a-zA-Z0-9_.-]+)\/([a-zA-Z0-9_.-]+?)(?:\.git|\/)?$/

export function parseGitHubRepo(input: string): { owner: string; repo: string; slug: string } {
  const m = GITHUB_REPO_RE.exec(input.trim())
  if (!m) {
    throw new AppError('INVALID_INPUT', 'Enter a GitHub repository like owner/repo or https://github.com/owner/repo')
  }
  return { owner: m[1], repo: m[2], slug: `${m[1]}/${m[2]}` }
}

function normalizeVersion(v: string): string {
  return v.trim().replace(/^v/i, '')
}

function compareSemver(a: string, b: string): number {
  const pa = normalizeVersion(a).split('.').map((n) => parseInt(n, 10) || 0)
  const pb = normalizeVersion(b).split('.').map((n) => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length, 3)
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0
    const db = pb[i] ?? 0
    if (da !== db) return da - db
  }
  return 0
}

function encryptSecret(plain: string): string {
  try {
    if (safeStorage?.isEncryptionAvailable()) {
      return safeStorage.encryptString(plain).toString('base64')
    }
  } catch {
    // plaintext fallback on headless Linux without keyring
  }
  return Buffer.from(`plain:${plain}`, 'utf8').toString('base64')
}

function decryptSecret(b64: string): string | null {
  try {
    const buf = Buffer.from(b64, 'base64')
    const asStr = buf.toString('utf8')
    if (asStr.startsWith('plain:')) return asStr.slice(6)
    return safeStorage.decryptString(buf)
  } catch {
    return null
  }
}

export function createExtensionManager(deps: {
  extensionsDir: string
  dataRootDir: string
  settings: SettingsService
  people: PeopleService
  kiosk?: Pick<Kiosk, 'isSleeping' | 'wakeScreensaver'>
  auth?: Pick<AuthService, 'pinSet' | 'isUnlocked' | 'assertUnlocked'>
  broadcast: (channel: 'push:dataChanged', payload: { domain: 'extensions' | 'settings' | `ext:${string}` }) => void
  fetchFn?: typeof fetch
  registerProtocol?: boolean
  enableAutoUpdate?: boolean
}) {
  const { extensionsDir, dataRootDir, settings, people, broadcast } = deps
  const fetchFn = deps.fetchFn ?? fetch

  const runtimes = new Map<string, LoadedExtensionRuntime>()
  const loadErrors = new Map<string, string>()
  const failedUpdates = new Set<string>()
  let autoUpdateInitialTimer: ReturnType<typeof setTimeout> | null = null
  let autoUpdateIntervalTimer: ReturnType<typeof setInterval> | null = null
  let autoUpdateInFlight = false

  function metaKey(id: string): string {
    return `ext.meta.${id}`
  }

  function settingsKey(id: string): string {
    return `ext.settings.${id}`
  }

  function secretKey(id: string, key: string): string {
    return `ext.secret.${id}.${key}`
  }

  function readMeta(id: string): StoredExtMeta {
    const raw = settings.getRaw(metaKey(id))
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Partial<StoredExtMeta>
        return {
          enabled: parsed.enabled !== false,
          installedAt: typeof parsed.installedAt === 'string' ? parsed.installedAt : null,
          sourceRepo: typeof parsed.sourceRepo === 'string' ? parsed.sourceRepo : null
        }
      } catch {
        // ignore corrupt meta
      }
    }
    return { enabled: true, installedAt: null, sourceRepo: null }
  }

  function writeMeta(id: string, meta: StoredExtMeta): void {
    settings.setRaw(metaKey(id), JSON.stringify(meta))
  }

  function getSettings(id: string): Record<string, unknown> {
    const raw = settings.getRaw(settingsKey(id))
    if (!raw) return {}
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {}
    } catch {
      return {}
    }
  }

  function setSettings(id: string, patch: Record<string, unknown>): Record<string, unknown> {
    const next = { ...getSettings(id), ...patch }
    settings.setRaw(settingsKey(id), JSON.stringify(next))
    broadcast('push:dataChanged', { domain: 'extensions' })
    return next
  }

  function extDir(id: string): string {
    if (!EXTENSION_ID_RE.test(id)) {
      throw new AppError('INVALID_INPUT', `Invalid extension id: ${id}`)
    }
    return join(extensionsDir, id)
  }

  function extDataDir(id: string): string {
    const dir = join(dataRootDir, id)
    mkdirSync(dir, { recursive: true })
    return dir
  }

  function readManifestFromDir(dir: string): ExtensionManifest {
    const manifestPath = join(dir, 'manifest.json')
    if (!existsSync(manifestPath)) {
      throw new AppError('INVALID_INPUT', 'Extension package is missing manifest.json')
    }
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(manifestPath, 'utf8'))
    } catch (err) {
      throw new AppError('INVALID_INPUT', `Invalid manifest.json: ${err instanceof Error ? err.message : String(err)}`)
    }
    const parsed = extensionManifestSchema.safeParse(raw)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new AppError('INVALID_INPUT', `Invalid manifest.json (${issue?.path.join('.') || 'root'}): ${issue?.message}`)
    }
    return parsed.data
  }

  function safeResolveInExt(id: string, relPath: string): string | null {
    const root = resolve(extDir(id))
    const cleanRel = relPath.replace(/^\/+/, '')
    if (!cleanRel || cleanRel.includes('..')) return null
    const full = resolve(root, cleanRel)
    if (full !== root && !full.startsWith(root + sep)) return null
    return full
  }

  function hasFile(id: string, relPath: string | undefined): boolean {
    if (!relPath) return false
    const full = safeResolveInExt(id, relPath)
    return full !== null && existsSync(full) && statSync(full).isFile()
  }

  function buildDto(manifest: ExtensionManifest): InstalledExtensionDto {
    const meta = readMeta(manifest.id)
    return {
      id: manifest.id,
      manifest,
      enabled: meta.enabled,
      installedAt: meta.installedAt,
      sourceRepo: meta.sourceRepo ?? manifest.repo ?? null,
      loadError: loadErrors.get(manifest.id) ?? null,
      hasRendererBundle: hasFile(manifest.id, manifest.entry.renderer),
      hasCompanionBundle: hasFile(manifest.id, manifest.entry.companion),
      hasStyleBundle: hasFile(manifest.id, manifest.entry.style)
    }
  }

  function list(): InstalledExtensionDto[] {
    if (!existsSync(extensionsDir)) return []
    const out: InstalledExtensionDto[] = []
    for (const entry of readdirSync(extensionsDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !EXTENSION_ID_RE.test(entry.name)) continue
      try {
        const manifest = readManifestFromDir(join(extensionsDir, entry.name))
        if (manifest.id !== entry.name) continue
        out.push(buildDto(manifest))
      } catch {
        // skip broken directories
      }
    }
    return out.sort((a, b) => a.manifest.name.localeCompare(b.manifest.name))
  }

  async function unloadRuntime(id: string): Promise<void> {
    const rt = runtimes.get(id)
    runtimes.delete(id)
    if (rt?.dispose) {
      try {
        await rt.dispose()
      } catch (err) {
        console.error(`[extensions:${id}] dispose error:`, err)
      }
    }
  }

  async function loadRuntime(manifest: ExtensionManifest): Promise<void> {
    await unloadRuntime(manifest.id)
    loadErrors.delete(manifest.id)

    const meta = readMeta(manifest.id)
    if (!meta.enabled) return
    if (!manifest.entry.main) return

    const entryPath = safeResolveInExt(manifest.id, manifest.entry.main)
    if (!entryPath || !existsSync(entryPath)) {
      loadErrors.set(manifest.id, `Main entry not found: ${manifest.entry.main}`)
      return
    }

    const handlers = new Map<string, { handler: ExtensionIpcHandler; companion: boolean }>()
    const ctx: ExtensionMainContext = {
      id: manifest.id,
      manifest,
      dataDir: extDataDir(manifest.id),
      settings: {
        get<T = unknown>(key: string, fallback?: T): T | undefined {
          const all = getSettings(manifest.id)
          return key in all ? (all[key] as T) : fallback
        },
        set(key: string, value: unknown): void {
          setSettings(manifest.id, { [key]: value })
        },
        getAll(): Record<string, unknown> {
          return getSettings(manifest.id)
        }
      },
      secrets: {
        get(key: string): string | null {
          const raw = settings.getRaw(secretKey(manifest.id, key))
          return raw ? decryptSecret(raw) : null
        },
        set(key: string, value: string): void {
          settings.setRaw(secretKey(manifest.id, key), encryptSecret(value))
        },
        delete(key: string): void {
          settings.deleteRaw(secretKey(manifest.id, key))
        }
      },
      ipc: {
        handle(method: string, handler: ExtensionIpcHandler, opts?: ExtensionIpcOptions): void {
          handlers.set(method, { handler, companion: opts?.companion === true })
        }
      },
      people: {
        list: () => people.list()
      },
      hostSettings: {
        getAll: () => settings.getAll()
      },
      kiosk: {
        isSleeping: () => deps.kiosk?.isSleeping() ?? false,
        wakeScreensaver: () => deps.kiosk?.wakeScreensaver()
      },
      auth: {
        pinSet: () => deps.auth?.pinSet() ?? false,
        isUnlocked: () => deps.auth?.isUnlocked() ?? true,
        assertUnlocked: () => deps.auth?.assertUnlocked()
      },
      fetch: fetchFn,
      broadcast: () => broadcast('push:dataChanged', { domain: `ext:${manifest.id}` }),
      log: (...args: unknown[]) => console.log(`[ext:${manifest.id}]`, ...args)
    }

    try {
      const code = readFileSync(entryPath, 'utf8')
      const extRequire = createRequire(entryPath)
      const mod: { exports: Record<string, unknown> } = { exports: {} }
      const fn = new Function('require', 'module', 'exports', '__filename', '__dirname', code)
      fn(extRequire, mod, mod.exports, entryPath, extDir(manifest.id))

      const exp = (mod.exports as { default?: unknown; activate?: unknown }) ?? {}
      const activate =
        typeof exp.activate === 'function'
          ? exp.activate
          : typeof exp.default === 'function'
            ? exp.default
            : typeof (exp.default as { activate?: unknown } | undefined)?.activate === 'function'
              ? (exp.default as { activate: unknown }).activate
              : null

      let dispose: (() => void | Promise<void>) | undefined
      if (typeof activate === 'function') {
        const res = await (activate as (c: ExtensionMainContext) => unknown)(ctx)
        if (typeof res === 'function') {
          dispose = res as () => void | Promise<void>
        } else if (res && typeof (res as { dispose?: unknown }).dispose === 'function') {
          dispose = (res as { dispose: () => void | Promise<void> }).dispose
        }
      }
      runtimes.set(manifest.id, { dispose, handlers })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      loadErrors.set(manifest.id, msg)
      console.error(`[extensions:${manifest.id}] failed to load main entry:`, err)
    }
  }

  async function installFromStaging(stagingDir: string, sourceRepo: string | null): Promise<InstalledExtensionDto> {
    const manifest = readManifestFromDir(stagingDir)
    const targetDir = extDir(manifest.id)
    mkdirSync(extensionsDir, { recursive: true })

    const prevMeta = readMeta(manifest.id)
    const hadExistingMeta = settings.getRaw(metaKey(manifest.id)) !== null
    await unloadRuntime(manifest.id)

    const backupDir = existsSync(targetDir)
      ? join(extensionsDir, `.backup-${manifest.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`)
      : null
    if (backupDir) {
      renameSync(targetDir, backupDir)
    }

    const restoreBackup = async (): Promise<void> => {
      if (!backupDir || !existsSync(backupDir)) return
      if (existsSync(targetDir)) {
        rmSync(targetDir, { recursive: true, force: true })
      }
      renameSync(backupDir, targetDir)
      if (hadExistingMeta) {
        writeMeta(manifest.id, prevMeta)
      } else {
        settings.deleteRaw(metaKey(manifest.id))
      }
      loadErrors.delete(manifest.id)
      try {
        const prevManifest = readManifestFromDir(targetDir)
        await loadRuntime(prevManifest)
      } catch {
        // leave previous manifest unreadable error unthrown so caller gets the update failure
      }
      broadcast('push:dataChanged', { domain: 'extensions' })
    }

    try {
      cpSync(stagingDir, targetDir, { recursive: true })
      writeMeta(manifest.id, {
        enabled: prevMeta.installedAt ? prevMeta.enabled : true,
        installedAt: new Date().toISOString(),
        sourceRepo: sourceRepo ?? manifest.repo ?? prevMeta.sourceRepo
      })
      await loadRuntime(manifest)
    } catch (err) {
      if (backupDir) {
        await restoreBackup()
      }
      throw err
    }

    const loadErr = loadErrors.get(manifest.id)
    if (loadErr && backupDir) {
      await restoreBackup()
      throw new AppError('REMOTE_ERROR', `Updated extension failed to load and was rolled back: ${loadErr}`)
    }

    if (backupDir && existsSync(backupDir)) {
      rmSync(backupDir, { recursive: true, force: true })
    }
    broadcast('push:dataChanged', { domain: 'extensions' })
    return buildDto(manifest)
  }

  async function installFromDir(dirPath: string): Promise<InstalledExtensionDto> {
    const resolved = resolve(dirPath)
    if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
      throw new AppError('NOT_FOUND', `Extension directory not found: ${dirPath}`)
    }
    return installFromStaging(resolved, null)
  }

  async function installFromGitHub(repoInput: string): Promise<InstalledExtensionDto> {
    const { owner, repo, slug } = parseGitHubRepo(repoInput)
    const releaseUrl = `https://api.github.com/repos/${owner}/${repo}/releases/latest`

    let relRes: Response
    try {
      relRes = await fetchFn(releaseUrl, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'OpenSkyLight-ExtensionManager'
        }
      })
    } catch (err) {
      throw new AppError('NETWORK', `Could not reach GitHub: ${err instanceof Error ? err.message : String(err)}`)
    }

    if (!relRes.ok) {
      throw new AppError(
        relRes.status === 404 ? 'NOT_FOUND' : 'REMOTE_ERROR',
        `GitHub release lookup failed (${relRes.status}) for ${slug}. Make sure the repo has a published Release with a .zip asset.`
      )
    }

    const release = (await relRes.json()) as {
      tag_name?: string
      assets?: { name: string; browser_download_url: string }[]
    }
    const zipAsset = (release.assets ?? []).find((a) => a.name.toLowerCase().endsWith('.zip'))
    if (!zipAsset) {
      throw new AppError('NOT_FOUND', `Latest release for ${slug} has no .zip extension bundle attached`)
    }

    let dlRes: Response
    try {
      dlRes = await fetchFn(zipAsset.browser_download_url, {
        headers: { 'User-Agent': 'OpenSkyLight-ExtensionManager' }
      })
    } catch (err) {
      throw new AppError('NETWORK', `Failed to download release archive: ${err instanceof Error ? err.message : String(err)}`)
    }
    if (!dlRes.ok) {
      throw new AppError('REMOTE_ERROR', `Release download failed (${dlRes.status})`)
    }

    const buf = Buffer.from(await dlRes.arrayBuffer())
    const stagingDir = join(extensionsDir, `.staging-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    mkdirSync(stagingDir, { recursive: true })
    try {
      extractZipSafely(buf, stagingDir)
      return await installFromStaging(stagingDir, slug)
    } finally {
      rmSync(stagingDir, { recursive: true, force: true })
    }
  }

  async function setEnabled(id: string, enabled: boolean): Promise<InstalledExtensionDto> {
    const dir = extDir(id)
    if (!existsSync(dir)) {
      throw new AppError('NOT_FOUND', `Extension "${id}" is not installed`)
    }
    const manifest = readManifestFromDir(dir)
    const meta = readMeta(id)
    writeMeta(id, { ...meta, enabled })
    if (enabled) {
      await loadRuntime(manifest)
    } else {
      await unloadRuntime(id)
      loadErrors.delete(id)
    }
    broadcast('push:dataChanged', { domain: 'extensions' })
    return buildDto(manifest)
  }

  async function uninstall(id: string, purgeData = false): Promise<void> {
    const dir = extDir(id)
    await unloadRuntime(id)
    loadErrors.delete(id)
    if (existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true })
    }
    settings.deleteRaw(metaKey(id))
    if (purgeData) {
      settings.deleteRaw(settingsKey(id))
      const dataDir = join(dataRootDir, id)
      if (existsSync(dataDir)) {
        rmSync(dataDir, { recursive: true, force: true })
      }
    }
    const current = settings.getAll()
    const settingsPatch: Partial<AppSettings> = {}
    if (Array.isArray(current.homeLayout)) {
      const nextLayout = current.homeLayout.filter((tile) => parseExtensionTileType(tile.type)?.extensionId !== id)
      if (nextLayout.length !== current.homeLayout.length) {
        settingsPatch.homeLayout = nextLayout
      }
    }
    if (Array.isArray(current.homePages)) {
      let pagesChanged = false
      const nextPages = current.homePages.map((page) => {
        const nextTiles = page.tiles.filter((tile) => parseExtensionTileType(tile.type)?.extensionId !== id)
        if (nextTiles.length !== page.tiles.length) pagesChanged = true
        return nextTiles.length !== page.tiles.length ? { ...page, tiles: nextTiles } : page
      })
      if (pagesChanged) {
        settingsPatch.homePages = nextPages
      }
    }
    if (current.extensionNavTabs && typeof current.extensionNavTabs === 'object') {
      const nextNavTabs: Record<string, boolean> = {}
      let changedNavTabs = false
      for (const [key, val] of Object.entries(current.extensionNavTabs)) {
        if (parseExtensionView(key)?.extensionId === id) {
          changedNavTabs = true
        } else {
          nextNavTabs[key] = val
        }
      }
      if (changedNavTabs) {
        settingsPatch.extensionNavTabs = nextNavTabs
      }
    }
    if (Object.keys(settingsPatch).length > 0) {
      settings.set(settingsPatch)
      broadcast('push:dataChanged', { domain: 'settings' })
    }
    broadcast('push:dataChanged', { domain: 'extensions' })
  }

  async function checkUpdates(): Promise<ExtensionUpdateInfoDto[]> {
    const installed = list()
    const results: ExtensionUpdateInfoDto[] = []
    for (const ext of installed) {
      const repoStr = ext.sourceRepo
      if (!repoStr) {
        results.push({
          id: ext.id,
          currentVersion: ext.manifest.version,
          latestVersion: null,
          hasUpdate: false,
          repo: null
        })
        continue
      }
      try {
        const { owner, repo, slug } = parseGitHubRepo(repoStr)
        const res = await fetchFn(`https://api.github.com/repos/${owner}/${repo}/releases/latest`, {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': 'OpenSkyLight-ExtensionManager'
          }
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const rel = (await res.json()) as { tag_name?: string }
        const latest = rel.tag_name ? normalizeVersion(rel.tag_name) : null
        const hasUpdate = latest !== null && compareSemver(latest, ext.manifest.version) > 0
        results.push({
          id: ext.id,
          currentVersion: ext.manifest.version,
          latestVersion: latest,
          hasUpdate,
          repo: slug
        })
      } catch {
        results.push({
          id: ext.id,
          currentVersion: ext.manifest.version,
          latestVersion: null,
          hasUpdate: false,
          repo: repoStr
        })
      }
    }
    return results
  }

  async function invoke(
    extensionId: string,
    method: string,
    payload: unknown,
    caller: 'kiosk' | 'companion'
  ): Promise<unknown> {
    const rt = runtimes.get(extensionId)
    if (!rt) {
      throw new AppError('NOT_FOUND', `Extension "${extensionId}" is not loaded`)
    }
    const entry = rt.handlers.get(method)
    if (!entry) {
      throw new AppError('NOT_FOUND', `Extension "${extensionId}" has no handler "${method}"`)
    }
    if (caller === 'companion' && !entry.companion) {
      throw new AppError('UNAUTHORIZED', `Handler "${method}" is not exposed to the Phone Companion`)
    }
    return await entry.handler(payload, caller)
  }

  function readAsset(extensionId: string, relPath: string): { content: Buffer; contentType: string } | null {
    if (!EXTENSION_ID_RE.test(extensionId)) return null
    const full = safeResolveInExt(extensionId, relPath)
    if (!full || !existsSync(full) || !statSync(full).isFile()) return null
    const ext = extname(full).toLowerCase()
    return {
      content: readFileSync(full),
      contentType: MIME_MAP[ext] ?? 'application/octet-stream'
    }
  }

  async function autoUpdateAll(): Promise<{
    updated: string[]
    failed: { id: string; version: string; error: string }[]
  }> {
    if (autoUpdateInFlight) {
      return { updated: [], failed: [] }
    }
    autoUpdateInFlight = true
    const updated: string[] = []
    const failed: { id: string; version: string; error: string }[] = []
    try {
      const enabledById = new Map(list().map((ext) => [ext.id, ext.enabled]))
      const updates = await checkUpdates()
      for (const upd of updates) {
        if (!upd.hasUpdate || !upd.latestVersion || !upd.repo) continue
        if (!enabledById.get(upd.id)) continue
        const failKey = `${upd.id}@${upd.latestVersion}`
        if (failedUpdates.has(failKey)) continue
        try {
          await installFromGitHub(upd.repo)
          updated.push(upd.id)
          console.log(`[extensions] auto-updated ${upd.id} to v${upd.latestVersion}`)
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          failedUpdates.add(failKey)
          failed.push({ id: upd.id, version: upd.latestVersion, error: msg })
          console.error(`[extensions] auto-update failed for ${failKey}:`, msg)
        }
      }
      return { updated, failed }
    } finally {
      autoUpdateInFlight = false
    }
  }

  function startAutoUpdater(opts?: { intervalMs?: number; initialDelayMs?: number }): void {
    if (deps.enableAutoUpdate === false) return
    const intervalMs = opts?.intervalMs ?? 6 * 60 * 60 * 1000
    const initialDelayMs = opts?.initialDelayMs ?? 2 * 60 * 1000

    const runIfEnabled = (): void => {
      if (settings.getAll().autoUpdateExtensions === false) return
      void autoUpdateAll().catch((err) => {
        console.error('[extensions] auto-update check error:', err)
      })
    }

    if (autoUpdateInitialTimer) clearTimeout(autoUpdateInitialTimer)
    if (autoUpdateIntervalTimer) clearInterval(autoUpdateIntervalTimer)

    autoUpdateInitialTimer = setTimeout(() => {
      autoUpdateInitialTimer = null
      runIfEnabled()
    }, initialDelayMs)
    autoUpdateInitialTimer.unref?.()

    autoUpdateIntervalTimer = setInterval(runIfEnabled, intervalMs)
    autoUpdateIntervalTimer.unref?.()
  }

  async function start(): Promise<void> {
    mkdirSync(extensionsDir, { recursive: true })
    mkdirSync(dataRootDir, { recursive: true })

    if (deps.registerProtocol !== false) {
      protocol.handle('osl-ext', (request) => {
        try {
          const parsed = new URL(request.url)
          const extId = parsed.hostname
          const relPath = decodeURIComponent(parsed.pathname).replace(/^\/+/, '')
          const asset = readAsset(extId, relPath)
          if (!asset) return new Response('Not found', { status: 404 })
          return new Response(new Uint8Array(asset.content), {
            status: 200,
            headers: {
              'Content-Type': asset.contentType,
              'Cache-Control': 'no-store'
            }
          })
        } catch {
          return new Response('Bad request', { status: 400 })
        }
      })
    }

    for (const ext of list()) {
      if (ext.enabled) {
        await loadRuntime(ext.manifest)
      }
    }

    startAutoUpdater()
  }

  async function shutdown(): Promise<void> {
    if (autoUpdateInitialTimer) {
      clearTimeout(autoUpdateInitialTimer)
      autoUpdateInitialTimer = null
    }
    if (autoUpdateIntervalTimer) {
      clearInterval(autoUpdateIntervalTimer)
      autoUpdateIntervalTimer = null
    }
    for (const id of [...runtimes.keys()]) {
      await unloadRuntime(id)
    }
  }

  return {
    list,
    installFromGitHub,
    installFromDir,
    setEnabled,
    uninstall,
    checkUpdates,
    autoUpdateAll,
    getSettings,
    setSettings,
    invoke,
    readAsset,
    start,
    shutdown
  }
}

export type ExtensionManager = ReturnType<typeof createExtensionManager>

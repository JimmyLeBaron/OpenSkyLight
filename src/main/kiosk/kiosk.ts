import { app, dialog, nativeImage, net, powerMonitor, powerSaveBlocker, protocol } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve, extname, sep, basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DateTime } from 'luxon'
import type { ScreensaverPhotoEntry, ScreensaverPhotoMeta } from '@shared/types'
import type { SettingsService } from '../services/settingsService'
import { AppError } from '../services/errors'
import { isInSleepWindow } from '@shared/sleepWindow'
import { isLinuxAutostartEnabled, setLinuxAutostart } from './linuxAutostart'
import { panelOff, panelOn } from './linuxDisplay'
import { readImageDimensions } from './photoDimensions'
import {
  getMutterIdleSeconds,
  isExternalMediaActive as defaultIsExternalMediaActive,
  requestReturnToOpenSkyLight
} from './externalActivity'

const PHOTO_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp'])
const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif'
}
const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp'
}
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024
const IDLE_POLL_MS = 5_000
const SLEEP_POLL_MS = 5_000
/** Matches the renderer's tap-to-wake override during the sleep window. */
const WAKE_OVERRIDE_MS = 5 * 60 * 1000

export function createKiosk(deps: {
  settings: SettingsService
  broadcast: (ch: string, p: unknown) => void
  photosDir?: string
  getSystemIdleSeconds?: () => Promise<number | null>
  isExternalMediaActive?: () => Promise<boolean>
  requestReturnToApp?: () => void
  idlePollMs?: number
}) {
  const { settings, broadcast } = deps
  const getSystemIdleSeconds = deps.getSystemIdleSeconds ?? getMutterIdleSeconds
  const checkExternalMediaActive = deps.isExternalMediaActive ?? defaultIsExternalMediaActive
  const requestReturnToApp = deps.requestReturnToApp ?? requestReturnToOpenSkyLight
  const idlePollMs = deps.idlePollMs ?? IDLE_POLL_MS
  const getManagedPhotosDir = (): string => deps.photosDir ?? join(app.getPath('userData'), 'screensaver-photos')
  const dimCache = new Map<string, { mtimeMs: number; size: number; width: number; height: number }>()
  let idleTimer: NodeJS.Timeout | null = null
  let sleepTimer: NodeJS.Timeout | null = null
  let screensaverOn = false
  let sleeping = false
  let blockerId: number | null = null
  let windowFocused = true
  let returningForScreensaver = false
  let returningClearTimer: NodeJS.Timeout | null = null
  let externalCheckInFlight = false
  // Linux: powerMonitor.getSystemIdleTime is unreliable (Wayland, some X11 setups), so the
  // renderer reports pointer/touch/key activity and idle time is measured from that.
  let lastActivity = Date.now()
  // Linux: the panel is switched off explicitly while sleeping; a touch turns it back on
  let panelIsOff = false
  let reSleepTimer: NodeJS.Timeout | null = null
  const sleepListeners = new Set<(sleeping: boolean) => void>()

  function setPanel(off: boolean): void {
    if (process.platform !== 'linux' || panelIsOff === off) return
    panelIsOff = off
    void (off ? panelOff() : panelOn())
  }

  function reportActivity(): void {
    lastActivity = Date.now()
    if (sleeping && panelIsOff) {
      setPanel(false)
      if (reSleepTimer) clearTimeout(reSleepTimer)
      reSleepTimer = setTimeout(() => sleeping && setPanel(true), WAKE_OVERRIDE_MS)
    }
  }

  function idleSeconds(): number {
    if (process.platform === 'linux') return Math.floor((Date.now() - lastActivity) / 1000)
    return powerMonitor.getSystemIdleTime()
  }

  /** Photos are served through osl-photo:// so the sandboxed renderer never touches the filesystem. */
  function registerPhotoProtocol(): void {
    protocol.handle('osl-photo', (request) => {
      const folder = settings.getAll().screensaver.folder
      if (!folder) return new Response('no folder', { status: 404 })
      const url = new URL(request.url)
      const name = decodeURIComponent(url.pathname.replace(/^\//, ''))
      const full = resolve(join(folder, name))
      // path-traversal guard: the resolved file must stay inside the folder
      if (!full.startsWith(resolve(folder))) return new Response('forbidden', { status: 403 })
      return net.fetch(pathToFileURL(full).toString())
    })
  }

  function listPhotos(): string[] {
    const folder = settings.getAll().screensaver.folder
    if (!folder) return []
    try {
      return readdirSync(folder)
        .filter((f) => PHOTO_EXTENSIONS.has(extname(f).toLowerCase()))
        .sort()
        .map((f) => `osl-photo://photos/${encodeURIComponent(f)}`)
    } catch {
      return []
    }
  }

  function listPhotoMeta(): ScreensaverPhotoMeta[] {
    const folder = settings.getAll().screensaver.folder
    if (!folder) return []
    try {
      const files = readdirSync(folder)
        .filter((f) => PHOTO_EXTENSIONS.has(extname(f).toLowerCase()))
        .sort()
      const activePaths = new Set<string>()
      const out: ScreensaverPhotoMeta[] = []

      for (const f of files) {
        const full = join(folder, f)
        activePaths.add(full)
        let width = 0
        let height = 0
        try {
          const st = statSync(full)
          if (!st.isFile()) continue
          const cached = dimCache.get(full)
          if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
            width = cached.width
            height = cached.height
          } else {
            const dims = readImageDimensions(full)
            if (dims) {
              width = dims.width
              height = dims.height
            } else {
              try {
                if (nativeImage && typeof nativeImage.createFromPath === 'function') {
                  const img = nativeImage.createFromPath(full)
                  if (!img.isEmpty()) {
                    const size = img.getSize()
                    width = size.width
                    height = size.height
                  }
                }
              } catch {
                // leave width/height as 0 (classified as wide fallback)
              }
            }
            dimCache.set(full, { mtimeMs: st.mtimeMs, size: st.size, width, height })
          }
        } catch {
          continue
        }
        out.push({ url: `osl-photo://photos/${encodeURIComponent(f)}`, width, height })
      }

      for (const key of dimCache.keys()) {
        if (!activePaths.has(key)) dimCache.delete(key)
      }
      return out
    } catch {
      return []
    }
  }

  function resolvePhotoPath(name: string): { folder: string; full: string } {
    const folder = settings.getAll().screensaver.folder
    if (!folder) throw new AppError('NOT_FOUND', 'No screensaver folder configured')
    if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) {
      throw new AppError('INVALID_INPUT', 'Invalid photo filename')
    }
    const root = resolve(folder)
    const full = resolve(join(root, name))
    if (!full.startsWith(root + sep)) {
      throw new AppError('FORBIDDEN', 'Invalid photo path')
    }
    return { folder: root, full }
  }

  function listPhotoEntries(): ScreensaverPhotoEntry[] {
    const folder = settings.getAll().screensaver.folder
    if (!folder) return []
    try {
      const entries: ScreensaverPhotoEntry[] = []
      for (const f of readdirSync(folder)) {
        if (!PHOTO_EXTENSIONS.has(extname(f).toLowerCase())) continue
        try {
          const st = statSync(join(folder, f))
          if (!st.isFile()) continue
          entries.push({ name: f, sizeBytes: st.size, mtimeMs: st.mtimeMs })
        } catch {
          // ignore disappearing/unreadable files
        }
      }
      entries.sort((a, b) => b.mtimeMs - a.mtimeMs || a.name.localeCompare(b.name))
      return entries
    } catch {
      return []
    }
  }

  function getPhotoThumb(name: string): { name: string; dataUrl: string } {
    const { full } = resolvePhotoPath(name)
    if (!existsSync(full)) throw new AppError('NOT_FOUND', 'Photo not found')
    try {
      if (nativeImage && typeof nativeImage.createFromPath === 'function') {
        const img = nativeImage.createFromPath(full)
        if (!img.isEmpty()) {
          const size = img.getSize()
          const thumb = size.width > 360 ? img.resize({ width: 360, quality: 'good' }) : img
          const jpg = thumb.toJPEG(80)
          if (jpg.length > 0) {
            return { name, dataUrl: `data:image/jpeg;base64,${jpg.toString('base64')}` }
          }
        }
      }
    } catch {
      // fall back to raw file bytes (e.g. headless unit tests)
    }
    const raw = readFileSync(full)
    const mime = EXT_TO_MIME[extname(full).toLowerCase()] ?? 'image/jpeg'
    return { name, dataUrl: `data:${mime};base64,${raw.toString('base64')}` }
  }

  function uploadPhoto(input: { dataUrl: string; filename?: string }): ScreensaverPhotoEntry {
    const match = /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(input.dataUrl.trim())
    if (!match) {
      throw new AppError('INVALID_INPUT', 'Unsupported image format (use JPEG, PNG, WebP, or GIF)')
    }
    const mime = match[1].toLowerCase()
    const ext = MIME_TO_EXT[mime] ?? '.jpg'
    const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64')
    if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
      throw new AppError('INVALID_INPUT', 'Image must be between 1 byte and 12 MB')
    }

    const current = settings.getAll().screensaver
    const folder = current.folder || getManagedPhotosDir()
    mkdirSync(folder, { recursive: true })
    if (!current.folder) {
      settings.set({ screensaver: { ...current, folder } })
    }

    const rawStem = input.filename ? basename(input.filename, extname(input.filename)) : 'photo'
    const safeStem = rawStem.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36) || 'photo'
    const name = `${safeStem}-${Date.now()}-${randomBytes(3).toString('hex')}${ext}`
    const target = join(folder, name)
    const tmp = `${target}.tmp`
    writeFileSync(tmp, buf)
    renameSync(tmp, target)
    const st = statSync(target)

    broadcast('push:dataChanged', { domain: 'screensaver' })
    return { name, sizeBytes: st.size, mtimeMs: st.mtimeMs }
  }

  function deletePhoto(name: string): void {
    const { full } = resolvePhotoPath(name)
    if (!existsSync(full)) return
    unlinkSync(full)
    broadcast('push:dataChanged', { domain: 'screensaver' })
  }

  async function pickFolder(): Promise<{ folder: string | null }> {
    const result = await dialog.showOpenDialog({
      title: 'Choose a photo folder',
      properties: ['openDirectory']
    })
    if (result.canceled || result.filePaths.length === 0) return { folder: settings.getAll().screensaver.folder }
    const folder = result.filePaths[0]
    settings.set({ screensaver: { ...settings.getAll().screensaver, folder } })
    return { folder }
  }

  function setScreensaver(on: boolean): void {
    if (screensaverOn === on) return
    screensaverOn = on
    broadcast('push:kioskIdle', { state: on ? 'screensaver' : 'active' })
  }

  function setSleeping(on: boolean): void {
    if (sleeping === on) return
    sleeping = on
    broadcast('push:sleepState', { sleeping: on })
    if (reSleepTimer) clearTimeout(reSleepTimer)
    reSleepTimer = null
    setPanel(on)
    // while awake, keep the display alive; while asleep, let the OS power it down
    if (on) {
      if (blockerId !== null && powerSaveBlocker.isStarted(blockerId)) powerSaveBlocker.stop(blockerId)
      blockerId = null
    } else if (blockerId === null) {
      blockerId = powerSaveBlocker.start('prevent-display-sleep')
    }
    for (const listener of sleepListeners) listener(on)
  }

  function isSleeping(): boolean {
    return sleeping
  }

  function onSleepChange(listener: (sleeping: boolean) => void): () => void {
    sleepListeners.add(listener)
    return () => {
      sleepListeners.delete(listener)
    }
  }

  function wakeScreensaver(): void {
    lastActivity = Date.now()
    setScreensaver(false)
  }

  function clearReturningFlag(): void {
    returningForScreensaver = false
    if (returningClearTimer) {
      clearTimeout(returningClearTimer)
      returningClearTimer = null
    }
  }

  function setWindowFocused(focused: boolean): void {
    windowFocused = focused
    if (focused) {
      if (returningForScreensaver) {
        clearReturningFlag()
      } else {
        wakeScreensaver()
      }
    }
  }

  async function checkIdle(): Promise<void> {
    const s = settings.getAll().screensaver
    if (windowFocused) {
      setScreensaver(s.folder !== null && idleSeconds() >= s.idleMinutes * 60)
      return
    }
    if (s.folder === null || sleeping || externalCheckInFlight) return
    externalCheckInFlight = true
    try {
      const sysIdle = await getSystemIdleSeconds()
      if (sysIdle === null || sysIdle < s.idleMinutes * 60) return
      if (await checkExternalMediaActive()) return
      if (windowFocused || sleeping || settings.getAll().screensaver.folder === null) return
      returningForScreensaver = true
      if (returningClearTimer) clearTimeout(returningClearTimer)
      returningClearTimer = setTimeout(clearReturningFlag, 5_000)
      setScreensaver(true)
      requestReturnToApp()
    } finally {
      externalCheckInFlight = false
    }
  }

  /** Used by the settings "Preview" button. */
  function previewScreensaver(): void {
    broadcast('push:kioskIdle', { state: 'screensaver' })
  }

  function start(): void {
    registerPhotoProtocol()
    blockerId = powerSaveBlocker.start('prevent-display-sleep')

    idleTimer = setInterval(() => {
      void checkIdle()
    }, idlePollMs)

    sleepTimer = setInterval(() => {
      const s = settings.getAll().sleep
      if (!s.enabled) {
        setSleeping(false)
        return
      }
      const now = DateTime.now()
      setSleeping(isInSleepWindow(now.hour * 60 + now.minute, s.start, s.end))
    }, SLEEP_POLL_MS)
  }

  function stop(): void {
    if (idleTimer) clearInterval(idleTimer)
    if (sleepTimer) clearInterval(sleepTimer)
    if (reSleepTimer) clearTimeout(reSleepTimer)
    clearReturningFlag()
  }

  function setLaunchOnStartup(enabled: boolean): void {
    if (!app.isPackaged) return // pointless (and confusing) for dev runs
    if (process.platform === 'linux') return setLinuxAutostart(enabled, process.execPath)
    app.setLoginItemSettings({ openAtLogin: enabled, path: process.execPath })
  }

  /** On Linux the autostart file is the source of truth; elsewhere the stored setting is. */
  function getLaunchOnStartup(stored: boolean): boolean {
    if (process.platform === 'linux' && app.isPackaged) return isLinuxAutostartEnabled()
    return stored
  }

  return {
    start,
    stop,
    listPhotos,
    listPhotoMeta,
    listPhotoEntries,
    getPhotoThumb,
    uploadPhoto,
    deletePhoto,
    pickFolder,
    wakeScreensaver,
    setWindowFocused,
    checkIdle,
    previewScreensaver,
    setLaunchOnStartup,
    getLaunchOnStartup,
    reportActivity,
    isSleeping,
    onSleepChange
  }
}

export type Kiosk = ReturnType<typeof createKiosk>

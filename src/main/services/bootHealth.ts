import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface BootHealthMarker {
  version: string
  pid: number
  bootedAt: string
}

export const BOOT_HEALTH_FILENAME = 'last-healthy-boot.json'

/**
 * Resolves the OpenSkyLight app version. When running unpackaged (e.g. a dev
 * checkout started via `electron out/main/index.js`), Electron's
 * `app.getVersion()` returns the Electron runtime version rather than the app's
 * version, so we read `package.json` instead.
 */
export function resolveAppVersion(
  appPath: string,
  fallbackVersion: string,
  isPackaged: boolean
): string {
  if (isPackaged) return fallbackVersion
  try {
    const pkg = JSON.parse(readFileSync(join(appPath, 'package.json'), 'utf8')) as {
      version?: unknown
    }
    if (typeof pkg.version === 'string' && pkg.version.trim().length > 0) {
      return pkg.version.trim()
    }
  } catch {
    // ignore missing or unreadable package.json and use Electron fallback
  }
  return fallbackVersion
}

/**
 * Atomically writes `<userDataDir>/last-healthy-boot.json` once the main window
 * finishes loading after extensions have started. The kiosk auto-updater checks
 * this file after swapping releases and restarting the service.
 */
export function writeBootHealthyMarker(
  userDataDir: string,
  version: string,
  pid: number = process.pid
): BootHealthMarker {
  mkdirSync(userDataDir, { recursive: true })
  const marker: BootHealthMarker = {
    version,
    pid,
    bootedAt: new Date().toISOString()
  }
  const dest = join(userDataDir, BOOT_HEALTH_FILENAME)
  const tmp = `${dest}.tmp-${pid}-${Date.now()}`
  writeFileSync(tmp, JSON.stringify(marker, null, 2) + '\n', 'utf8')
  renameSync(tmp, dest)
  return marker
}

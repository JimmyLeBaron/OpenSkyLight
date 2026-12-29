import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface BootHealthMarker {
  version: string
  pid: number
  bootedAt: string
}

export const BOOT_HEALTH_FILENAME = 'last-healthy-boot.json'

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

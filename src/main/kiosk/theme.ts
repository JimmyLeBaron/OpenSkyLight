import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export type RunCmd = (cmd: string, args: string[]) => Promise<unknown>

export interface ThemeSyncOptions {
  platform?: NodeJS.Platform
  run?: RunCmd
}

function defaultRun(cmd: string, args: string[]): Promise<unknown> {
  return execFileAsync(cmd, args, { timeout: 10_000 })
}

/**
 * Propagates the OpenSkyLight light/dark theme to the rest of the kiosk session:
 *  - GNOME `color-scheme` (runs as the kiosk user; no privileges needed)
 *  - Waydroid night mode (`waydroid shell` needs root, so it goes through the
 *    narrow sudoers drop-in installed by scripts/kiosk-provision.sh)
 * Each step is best-effort: a missing Waydroid or gsettings never throws.
 */
export async function syncKioskTheme(
  dark: boolean,
  opts: ThemeSyncOptions = {}
): Promise<{ gnome: boolean; waydroid: boolean }> {
  const platform = opts.platform ?? process.platform
  const run = opts.run ?? defaultRun
  if (platform !== 'linux') return { gnome: false, waydroid: false }

  const result = { gnome: false, waydroid: false }
  try {
    await run('gsettings', [
      'set',
      'org.gnome.desktop.interface',
      'color-scheme',
      dark ? 'prefer-dark' : 'default'
    ])
    result.gnome = true
  } catch {
    // not a GNOME session
  }
  try {
    await run('sudo', [
      '-n',
      '/usr/bin/waydroid',
      'shell',
      '--',
      'cmd',
      'uimode',
      'night',
      dark ? 'yes' : 'no'
    ])
    result.waydroid = true
  } catch {
    // Waydroid not installed / session not running / sudoers rule missing
  }
  return result
}

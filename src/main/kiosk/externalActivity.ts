import { execFile } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const ACTIVE_MEDIA_CLASSES = new Set([
  'Stream/Input/Audio',
  'Stream/Output/Audio',
  'Stream/Input/Video'
])

function getRuntimeDir(): string {
  return (
    process.env.XDG_RUNTIME_DIR ||
    (typeof process.getuid === 'function' ? `/run/user/${process.getuid()}` : '')
  )
}

function getLinuxEnv(): NodeJS.ProcessEnv {
  const runtimeDir = getRuntimeDir()
  const dbusAddr =
    process.env.DBUS_SESSION_BUS_ADDRESS ||
    (runtimeDir && existsSync(join(runtimeDir, 'bus')) ? `unix:path=${join(runtimeDir, 'bus')}` : '')
  return {
    ...process.env,
    ...(runtimeDir ? { XDG_RUNTIME_DIR: runtimeDir } : {}),
    ...(dbusAddr ? { DBUS_SESSION_BUS_ADDRESS: dbusAddr } : {})
  }
}

export function parseMutterIdleMs(stdout: string): number | null {
  const match = /uint64\s+(\d+)/.exec(stdout)
  if (!match) return null
  const ms = Number(match[1])
  return Number.isFinite(ms) && ms >= 0 ? ms : null
}

export async function getMutterIdleSeconds(): Promise<number | null> {
  if (process.platform !== 'linux') return null
  try {
    const { stdout } = await execFileAsync(
      'gdbus',
      [
        'call',
        '--session',
        '--dest',
        'org.gnome.Mutter.IdleMonitor',
        '--object-path',
        '/org/gnome/Mutter/IdleMonitor/Core',
        '--method',
        'org.gnome.Mutter.IdleMonitor.GetIdletime'
      ],
      { timeout: 1500, env: getLinuxEnv() }
    )
    const ms = parseMutterIdleMs(stdout)
    return ms === null ? null : Math.floor(ms / 1000)
  } catch {
    return null
  }
}

export function hasActivePipeWireStream(pwDumpJson: string): boolean {
  let nodes: unknown
  try {
    nodes = JSON.parse(pwDumpJson)
  } catch {
    return false
  }
  if (!Array.isArray(nodes)) return false
  for (const node of nodes) {
    if (!node || typeof node !== 'object') continue
    const rec = node as Record<string, unknown>
    if (rec.type !== 'PipeWire:Interface:Node') continue
    const info = rec.info as Record<string, unknown> | undefined
    if (!info || info.state !== 'running') continue
    const props = info.props as Record<string, unknown> | undefined
    const mediaClass = typeof props?.['media.class'] === 'string' ? props['media.class'] : ''
    if (ACTIVE_MEDIA_CLASSES.has(mediaClass)) return true
  }
  return false
}

export async function isExternalMediaActive(): Promise<boolean> {
  if (process.platform !== 'linux') return false
  try {
    const { stdout } = await execFileAsync('pw-dump', [], {
      timeout: 1500,
      maxBuffer: 4 * 1024 * 1024,
      env: getLinuxEnv()
    })
    if (hasActivePipeWireStream(stdout)) return true
  } catch {
    // ignore if pw-dump unavailable
  }

  try {
    const { stdout } = await execFileAsync('fuser', ['/dev/video0'], { timeout: 1000 })
    const pids = stdout
      .trim()
      .split(/\s+/)
      .map((s) => Number.parseInt(s, 10))
      .filter((n) => Number.isFinite(n) && n > 0 && n !== process.pid)
    if (pids.length > 0) return true
  } catch {
    // fuser exits non-zero when no process holds /dev/video0
  }
  return false
}

export function requestReturnToOpenSkyLight(): void {
  if (process.platform !== 'linux') return
  const runtimeDir = getRuntimeDir()
  const flagPath = runtimeDir ? join(runtimeDir, 'raise-waydroid') : '/tmp/raise-waydroid'
  try {
    writeFileSync(flagPath, 'openskylight\n', 'utf8')
  } catch {
    // Non-fatal on desktops without the kiosk window watcher
  }
}

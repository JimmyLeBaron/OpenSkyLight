import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { AppError } from '../services/errors'

const execFileAsync = promisify(execFile)

export interface PowerControllerOptions {
  platform?: NodeJS.Platform
  run?: (cmd: string, args: string[]) => Promise<void>
}

const LINUX_POWER_OFF_COMMANDS: readonly [string, readonly string[]][] = [
  ['systemctl', ['poweroff', '--no-ask-password']],
  ['sudo', ['-n', '/usr/bin/systemctl', 'poweroff']],
  ['sudo', ['-n', '/usr/sbin/poweroff']]
]

async function defaultRun(cmd: string, args: string[]): Promise<void> {
  await execFileAsync(cmd, [...args], { timeout: 5_000 })
}

export function createPowerController(opts: PowerControllerOptions = {}) {
  const platform = opts.platform ?? process.platform
  const run = opts.run ?? defaultRun

  async function powerOff(): Promise<void> {
    let commands: readonly [string, readonly string[]][]
    if (platform === 'linux') {
      commands = LINUX_POWER_OFF_COMMANDS
    } else if (platform === 'darwin') {
      commands = [['osascript', ['-e', 'tell application "System Events" to shut down']]]
    } else if (platform === 'win32') {
      commands = [['shutdown', ['/s', '/t', '0']]]
    } else {
      throw new AppError('POWER_OFF_FAILED', 'Power off is not supported on this platform.')
    }

    for (const [cmd, args] of commands) {
      try {
        await run(cmd, [...args])
        return
      } catch {
        // try next fallback command
      }
    }

    throw new AppError(
      'POWER_OFF_FAILED',
      'Could not power off automatically — check system power permissions.'
    )
  }

  return { powerOff }
}

const defaultController = createPowerController()

export async function powerOffSystem(): Promise<void> {
  return defaultController.powerOff()
}

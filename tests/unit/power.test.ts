import { describe, expect, it, vi } from 'vitest'
import { createPowerController } from '../../src/main/kiosk/power'
import { AppError } from '../../src/main/services/errors'

describe('createPowerController', () => {
  it('on Linux calls systemctl poweroff --no-ask-password first and stops on success', async () => {
    const run = vi.fn(async () => undefined)
    const power = createPowerController({ platform: 'linux', run })

    await power.powerOff()

    expect(run).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenCalledWith('systemctl', ['poweroff', '--no-ask-password'])
  })

  it('on Linux falls back to sudo -n systemctl poweroff, then sudo -n poweroff', async () => {
    const calls: string[] = []
    const run = vi.fn(async (cmd: string, args: string[]) => {
      calls.push(`${cmd} ${args.join(' ')}`)
      if (calls.length < 3) throw new Error('Permission denied')
    })
    const power = createPowerController({ platform: 'linux', run })

    await power.powerOff()

    expect(calls).toEqual([
      'systemctl poweroff --no-ask-password',
      'sudo -n /usr/bin/systemctl poweroff',
      'sudo -n /usr/sbin/poweroff'
    ])
  })

  it('throws AppError POWER_OFF_FAILED when all attempts fail', async () => {
    const run = vi.fn(async () => {
      throw new Error('Failed')
    })
    const power = createPowerController({ platform: 'linux', run })

    await expect(power.powerOff()).rejects.toMatchObject({
      name: 'AppError',
      code: 'POWER_OFF_FAILED'
    })
    try {
      await power.powerOff()
    } catch (err) {
      expect(err).toBeInstanceOf(AppError)
    }
  })

  it('uses osascript on darwin and shutdown on win32', async () => {
    const macRun = vi.fn(async () => undefined)
    await createPowerController({ platform: 'darwin', run: macRun }).powerOff()
    expect(macRun).toHaveBeenCalledWith('osascript', ['-e', 'tell application "System Events" to shut down'])

    const winRun = vi.fn(async () => undefined)
    await createPowerController({ platform: 'win32', run: winRun }).powerOff()
    expect(winRun).toHaveBeenCalledWith('shutdown', ['/s', '/t', '0'])
  })
})

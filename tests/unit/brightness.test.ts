import { afterEach, describe, expect, it, vi } from 'vitest'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBrightnessBackend } from '../../src/main/kiosk/brightness'

const cleanups: (() => void)[] = []

function makeSysfsRoot(
  entries: { name: string; brightness: number; maxBrightness: number; type?: string; mode?: number }[]
): string {
  const root = mkdtempSync(join(tmpdir(), 'osl-backlight-'))
  for (const e of entries) {
    const dir = join(root, e.name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'max_brightness'), `${e.maxBrightness}\n`, 'utf8')
    writeFileSync(join(dir, 'brightness'), `${e.brightness}\n`, 'utf8')
    if (e.type) writeFileSync(join(dir, 'type'), `${e.type}\n`, 'utf8')
    if (e.mode !== undefined) chmodSync(join(dir, 'brightness'), e.mode)
  }
  cleanups.push(() => {
    for (const e of entries) {
      try {
        chmodSync(join(root, e.name, 'brightness'), 0o644)
      } catch {
        // ignore
      }
    }
    rmSync(root, { recursive: true, force: true })
  })
  return root
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
})

describe('createBrightnessBackend', () => {
  it('uses DDC/CI when available and caches the ddc backend', async () => {
    const runDdc = vi.fn(async (args: string[]) => {
      if (args[0] === 'getvcp') return 'VCP 10 C 64 100'
      return ''
    })
    const backend = createBrightnessBackend({
      platform: 'linux',
      sysfsRoot: makeSysfsRoot([{ name: 'intel_backlight', brightness: 5000, maxBrightness: 10000, type: 'raw' }]),
      runDdc
    })

    const status = await backend.getBrightness()
    expect(status).toEqual({ supported: true, value: 64 })
    expect(backend.getActiveBackend()).toBe('ddc')

    await backend.setBrightness(80)
    expect(runDdc).toHaveBeenCalledWith(['setvcp', '10', '80'])
  })

  it('falls back to sysfs preferring raw over firmware/platform and enforces a 2% minimum floor', async () => {
    const root = makeSysfsRoot([
      { name: 'acpi_video0', brightness: 50, maxBrightness: 100, type: 'firmware' },
      { name: 'intel_backlight', brightness: 6818, maxBrightness: 6818, type: 'raw' }
    ])
    const runDdc = vi.fn(async () => {
      throw new Error('Display not found')
    })
    const backend = createBrightnessBackend({
      platform: 'linux',
      sysfsRoot: root,
      runDdc
    })

    const initial = await backend.getBrightness()
    expect(initial).toEqual({ supported: true, value: 100 })
    expect(backend.getActiveBackend()).toBe('sysfs')

    // 0% maps to 2% floor (round(6818 * 0.02) = 136), never 0
    await backend.setBrightness(0)
    const rawZero = Number(readFileSync(join(root, 'intel_backlight', 'brightness'), 'utf8').trim())
    expect(rawZero).toBe(136)
    expect((await backend.getBrightness()).value).toBe(0)

    // 50% maps linearly between minRaw (136) and maxRaw (6818)
    await backend.setBrightness(50)
    const rawHalf = Number(readFileSync(join(root, 'intel_backlight', 'brightness'), 'utf8').trim())
    expect(rawHalf).toBe(Math.round(136 + 0.5 * (6818 - 136)))
    expect((await backend.getBrightness()).value).toBe(50)

    // Firmware backlight was left untouched
    expect(readFileSync(join(root, 'acpi_video0', 'brightness'), 'utf8').trim()).toBe('50')
  })

  it('reports permission denied when sysfs backlight exists but is not writable', async () => {
    const root = makeSysfsRoot([
      { name: 'intel_backlight', brightness: 1000, maxBrightness: 2000, type: 'raw', mode: 0o444 }
    ])
    const backend = createBrightnessBackend({
      platform: 'linux',
      sysfsRoot: root,
      runDdc: async () => {
        throw new Error('Display not found')
      }
    })

    // Note: root user ignores chmod 0444 in some containers; assert shape safely
    const isRoot = typeof process.getuid === 'function' && process.getuid() === 0
    const res = await backend.getBrightness()
    if (!isRoot) {
      expect(res).toEqual({ supported: false, value: null, error: 'Backlight permission denied' })
    } else {
      expect(res.supported).toBe(true)
    }
  })

  it('returns unsupported when neither DDC/CI nor sysfs backlight is available', async () => {
    const backend = createBrightnessBackend({
      platform: 'linux',
      sysfsRoot: makeSysfsRoot([]),
      runDdc: async () => {
        throw new Error('Display not found')
      }
    })

    const res = await backend.getBrightness()
    expect(res).toEqual({
      supported: false,
      value: null,
      error: 'No controllable display detected'
    })
  })
})

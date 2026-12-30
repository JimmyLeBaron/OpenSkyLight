import { execFile } from 'node:child_process'
import { accessSync, constants, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export interface BrightnessStatus {
  supported: boolean
  value: number | null
  error?: string
}

export interface BrightnessBackendOptions {
  platform?: NodeJS.Platform
  sysfsRoot?: string
  runDdc?: (args: string[]) => Promise<string>
}

interface SysfsBacklight {
  dir: string
  brightnessPath: string
  maxRaw: number
  minRaw: number
  typeRank: number
}

const DEFAULT_SYSFS_ROOT = '/sys/class/backlight'

function defaultRunDdc(args: string[]): Promise<string> {
  return execFileAsync('ddcutil', args, { timeout: 6000 }).then(({ stdout }) => stdout.trim())
}

function readInt(path: string): number | null {
  try {
    const raw = readFileSync(path, 'utf8').trim()
    if (!/^\d+$/.test(raw)) return null
    const val = Number(raw)
    return Number.isFinite(val) ? val : null
  } catch {
    return null
  }
}

function readTypeRank(dir: string): number {
  try {
    const t = readFileSync(join(dir, 'type'), 'utf8').trim().toLowerCase()
    if (t === 'raw') return 3
    if (t === 'platform') return 2
    if (t === 'firmware') return 1
    return 0
  } catch {
    return 0
  }
}

function computeMinRaw(maxRaw: number): number {
  if (maxRaw <= 1) return 0
  return Math.max(1, Math.round(maxRaw * 0.02))
}

function rawToPercent(raw: number, minRaw: number, maxRaw: number): number {
  const span = Math.max(1, maxRaw - minRaw)
  return Math.max(0, Math.min(100, Math.round(((raw - minRaw) / span) * 100)))
}

function percentToRaw(percent: number, minRaw: number, maxRaw: number): number {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)))
  return Math.max(minRaw, Math.min(maxRaw, Math.round(minRaw + (clamped / 100) * (maxRaw - minRaw))))
}

function detectSysfsBacklight(sysfsRoot: string): { device: SysfsBacklight | null; error?: string } {
  let entries: string[]
  try {
    entries = readdirSync(sysfsRoot)
  } catch {
    return { device: null }
  }

  const candidates: SysfsBacklight[] = []
  for (const name of entries) {
    const dir = join(sysfsRoot, name)
    const brightnessPath = join(dir, 'brightness')
    const maxRaw = readInt(join(dir, 'max_brightness'))
    const curRaw = readInt(brightnessPath)
    if (maxRaw === null || maxRaw <= 0 || curRaw === null) continue
    candidates.push({
      dir,
      brightnessPath,
      maxRaw,
      minRaw: computeMinRaw(maxRaw),
      typeRank: readTypeRank(dir)
    })
  }

  if (candidates.length === 0) return { device: null }
  candidates.sort((a, b) => b.typeRank - a.typeRank || b.maxRaw - a.maxRaw)

  let sawPermissionDenied = false
  for (const cand of candidates) {
    try {
      accessSync(cand.brightnessPath, constants.W_OK)
      return { device: cand }
    } catch {
      sawPermissionDenied = true
    }
  }

  return {
    device: null,
    error: sawPermissionDenied ? 'Backlight permission denied' : 'No controllable display detected'
  }
}

export function createBrightnessBackend(opts: BrightnessBackendOptions = {}) {
  const platform = opts.platform ?? process.platform
  const sysfsRoot = opts.sysfsRoot ?? DEFAULT_SYSFS_ROOT
  const runDdc = opts.runDdc ?? defaultRunDdc

  let activeBackend: 'ddc' | 'sysfs' | null = null
  let cachedSysfs: SysfsBacklight | null = null
  let cachedDdcMax = 100
  let inflight: Promise<void> | null = null
  let pendingRaw: number | null = null

  async function tryDdc(): Promise<BrightnessStatus> {
    try {
      const out = await runDdc(['getvcp', '10', '--brief'])
      // Format: "VCP 10 C <current> <max>"
      const match = /VCP\s+10\s+\S+\s+(\d+)\s+(\d+)/i.exec(out)
      if (!match) {
        return { supported: false, value: null, error: 'Unexpected DDC/CI response' }
      }
      const current = Number(match[1])
      const max = Math.max(1, Number(match[2]))
      cachedDdcMax = max
      activeBackend = 'ddc'
      const pct = Math.max(0, Math.min(100, Math.round((current / max) * 100)))
      return { supported: true, value: pct }
    } catch {
      return { supported: false, value: null, error: 'No controllable display detected' }
    }
  }

  function trySysfs(): BrightnessStatus {
    if (platform !== 'linux') {
      return { supported: false, value: null, error: 'No controllable display detected' }
    }
    const found = detectSysfsBacklight(sysfsRoot)
    if (!found.device) {
      return {
        supported: false,
        value: null,
        error: found.error ?? 'No controllable display detected'
      }
    }
    cachedSysfs = found.device
    activeBackend = 'sysfs'
    const current = readInt(found.device.brightnessPath)
    if (current === null) {
      return { supported: false, value: null, error: 'Unable to read backlight brightness' }
    }
    return {
      supported: true,
      value: rawToPercent(current, found.device.minRaw, found.device.maxRaw)
    }
  }

  async function getBrightness(): Promise<BrightnessStatus> {
    if (activeBackend === 'sysfs' && cachedSysfs) {
      const current = readInt(cachedSysfs.brightnessPath)
      if (current !== null) {
        return {
          supported: true,
          value: rawToPercent(current, cachedSysfs.minRaw, cachedSysfs.maxRaw)
        }
      }
      activeBackend = null
      cachedSysfs = null
    }

    const ddc = await tryDdc()
    if (ddc.supported) return ddc

    return trySysfs()
  }

  async function flushPendingDdc(): Promise<void> {
    while (pendingRaw !== null) {
      const raw = pendingRaw
      pendingRaw = null
      await runDdc(['setvcp', '10', String(raw)])
    }
  }

  async function setBrightness(percent: number): Promise<{ value: number }> {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)))

    if (activeBackend === null) {
      const detected = await getBrightness()
      if (!detected.supported) {
        throw new Error(detected.error ?? 'No controllable display detected')
      }
    }

    if (activeBackend === 'sysfs' && cachedSysfs) {
      const raw = percentToRaw(clamped, cachedSysfs.minRaw, cachedSysfs.maxRaw)
      writeFileSync(cachedSysfs.brightnessPath, `${raw}\n`, 'utf8')
      return { value: clamped }
    }

    const raw = Math.max(0, Math.min(cachedDdcMax, Math.round((clamped / 100) * cachedDdcMax)))
    pendingRaw = raw

    if (!inflight) {
      inflight = flushPendingDdc().finally(() => {
        inflight = null
      })
    }
    await inflight
    return { value: clamped }
  }

  return {
    getBrightness,
    setBrightness,
    getActiveBackend: () => activeBackend
  }
}

const defaultBackend = createBrightnessBackend()

export async function getDdcBrightness(): Promise<BrightnessStatus> {
  return defaultBackend.getBrightness()
}

export async function setDdcBrightness(percent: number): Promise<{ value: number }> {
  return defaultBackend.setBrightness(percent)
}

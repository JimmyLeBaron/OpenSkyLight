import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

export interface BrightnessStatus {
  supported: boolean
  value: number | null
  error?: string
}

let cachedMax = 100
let inflight: Promise<void> | null = null
let pendingRaw: number | null = null

async function runDdcutil(args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('ddcutil', args, { timeout: 6000 })
  return stdout.trim()
}

export async function getDdcBrightness(): Promise<BrightnessStatus> {
  try {
    const out = await runDdcutil(['getvcp', '10', '--brief'])
    // Format: "VCP 10 C <current> <max>"
    const match = /VCP\s+10\s+\S+\s+(\d+)\s+(\d+)/i.exec(out)
    if (!match) {
      return { supported: false, value: null, error: 'Unexpected DDC/CI response' }
    }
    const current = Number(match[1])
    const max = Math.max(1, Number(match[2]))
    cachedMax = max
    const pct = Math.max(0, Math.min(100, Math.round((current / max) * 100)))
    return { supported: true, value: pct }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (/Display not found|No display|Invalid display/i.test(msg)) {
      return { supported: false, value: null, error: 'No DDC/CI external display detected' }
    }
    return { supported: false, value: null, error: 'DDC/CI unavailable' }
  }
}

async function flushPending(): Promise<void> {
  while (pendingRaw !== null) {
    const raw = pendingRaw
    pendingRaw = null
    await runDdcutil(['setvcp', '10', String(raw)])
  }
}

export async function setDdcBrightness(percent: number): Promise<{ value: number }> {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)))
  const raw = Math.max(0, Math.min(cachedMax, Math.round((clamped / 100) * cachedMax)))
  pendingRaw = raw

  if (!inflight) {
    inflight = flushPending().finally(() => {
      inflight = null
    })
  }
  await inflight
  return { value: clamped }
}

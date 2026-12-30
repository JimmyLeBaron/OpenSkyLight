export interface AutoBrightnessCurvePoint {
  light: number
  brightness: number
}

export interface AutoBrightnessSettings {
  enabled: boolean
  curve: AutoBrightnessCurvePoint[]
}

export type AutoBrightnessState =
  | 'idle'
  | 'active'
  | 'sleeping'
  | 'camera_busy'
  | 'camera_unavailable'
  | 'display_unsupported'
  | 'error'

export interface AutoBrightnessStatus {
  enabled: boolean
  state: AutoBrightnessState
  cameraAvailable: boolean
  lightLevel: number | null
  lightLabel: string | null
  targetBrightness: number | null
  currentBrightness: number | null
  exposureMode: 'manual' | 'auto' | null
  customized: boolean
  lastSampledAt: string | null
  error: string | null
}

export const DEFAULT_AUTO_BRIGHTNESS: AutoBrightnessSettings = {
  enabled: false,
  curve: []
}

export const DEFAULT_AUTO_BRIGHTNESS_CURVE: readonly AutoBrightnessCurvePoint[] = [
  { light: 0, brightness: 12 },
  { light: 25, brightness: 32 },
  { light: 50, brightness: 58 },
  { light: 75, brightness: 82 },
  { light: 100, brightness: 100 }
]

/** Reference V4L2 absolute exposure value (15.6 ms in 100 µs units). */
export const REFERENCE_EXPOSURE = 156

const MAX_CURVE_POINTS = 12
const LEARN_MERGE_DISTANCE = 8

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, value))
}

/**
 * Computes the trimmed mean luma (0..255) of a raw 8-bit grayscale frame,
 * dropping extreme dark/bright outlier pixels on each tail.
 */
export function trimmedMeanLuma(frame: Uint8Array, trimFraction = 0.1): number {
  const n = frame.length
  if (n === 0) return 0
  const sorted = Uint8Array.from(frame).sort()
  const safeTrim = clamp(trimFraction, 0, 0.45)
  const drop = Math.floor(n * safeTrim)
  const start = drop
  const end = n - drop
  if (end <= start) return sorted[Math.floor(n / 2)] ?? 0
  let sum = 0
  for (let i = start; i < end; i++) sum += sorted[i]
  return sum / (end - start)
}

/**
 * Maps a webcam luma/exposure reading to a normalized ambient light level (0..100).
 * In manual exposure mode, luma is normalized by exposure time and scaled
 * logarithmically so dim and bright rooms have useful dynamic range.
 */
export function sampleToLightLevel(sample: {
  luma: number
  exposure: number | null
  mode: 'manual' | 'auto'
}): number {
  const luma = clamp(sample.luma, 0, 255)
  if (sample.mode === 'manual' && sample.exposure !== null && Number.isFinite(sample.exposure) && sample.exposure > 0) {
    const intensity = luma * (REFERENCE_EXPOSURE / sample.exposure)
    const level = (100 * Math.log2(1 + intensity / 4)) / Math.log2(1 + 1000 / 4)
    return Math.round(clamp(level, 0, 100) * 10) / 10
  }
  const level = (luma / 255) * 100
  return Math.round(clamp(level, 0, 100) * 10) / 10
}

export function lightLevelLabel(light: number): string {
  if (light < 15) return 'Dark'
  if (light < 35) return 'Dim'
  if (light < 60) return 'Indoor'
  if (light < 85) return 'Bright'
  return 'Very bright'
}

/**
 * Clamps, rounds, sorts, deduplicates, enforces non-decreasing monotonicity,
 * and caps the curve length to keep adaptive learning well-behaved.
 */
export function sanitizeCurve(points: readonly AutoBrightnessCurvePoint[]): AutoBrightnessCurvePoint[] {
  if (!Array.isArray(points) || points.length === 0) return []
  const byLight = new Map<number, number>()
  for (const p of points) {
    if (!p || typeof p !== 'object') continue
    if (typeof p.light !== 'number' || typeof p.brightness !== 'number') continue
    if (!Number.isFinite(p.light) || !Number.isFinite(p.brightness)) continue
    const light = Math.round(clamp(p.light, 0, 100))
    const brightness = Math.round(clamp(p.brightness, 0, 100))
    byLight.set(light, brightness)
  }
  const sorted = [...byLight.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([light, brightness]) => ({ light, brightness }))

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].brightness < sorted[i - 1].brightness) {
      sorted[i] = { ...sorted[i], brightness: sorted[i - 1].brightness }
    }
  }
  if (sorted.length > MAX_CURVE_POINTS) {
    return sorted.slice(0, MAX_CURVE_POINTS)
  }
  return sorted
}

/**
 * Piecewise linear interpolation along a brightness curve, clamped to endpoints.
 * Falls back to DEFAULT_AUTO_BRIGHTNESS_CURVE when the curve is empty.
 */
export function evaluateBrightnessCurve(
  light: number,
  curve: readonly AutoBrightnessCurvePoint[]
): number {
  const pts = curve.length > 0 ? sanitizeCurve(curve) : DEFAULT_AUTO_BRIGHTNESS_CURVE
  if (pts.length === 0) return Math.round(DEFAULT_AUTO_BRIGHTNESS_CURVE[0].brightness)
  const l = clamp(light, 0, 100)
  if (l <= pts[0].light) return Math.round(clamp(pts[0].brightness, 0, 100))
  const last = pts[pts.length - 1]
  if (l >= last.light) return Math.round(clamp(last.brightness, 0, 100))

  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1]
    const curr = pts[i]
    if (l <= curr.light) {
      const span = curr.light - prev.light
      if (span <= 0) return Math.round(clamp(curr.brightness, 0, 100))
      const t = (l - prev.light) / span
      return Math.round(clamp(prev.brightness + t * (curr.brightness - prev.brightness), 0, 100))
    }
  }
  return Math.round(clamp(last.brightness, 0, 100))
}

/**
 * Android-style adaptive curve update: records a user's manual brightness choice
 * at the current room light level, merging nearby anchors and keeping the curve
 * monotonically non-decreasing around the newly learned point.
 */
export function learnCurvePoint(
  existingCurve: readonly AutoBrightnessCurvePoint[],
  light: number,
  chosenBrightness: number
): AutoBrightnessCurvePoint[] {
  const base = existingCurve.length > 0 ? sanitizeCurve(existingCurve) : DEFAULT_AUTO_BRIGHTNESS_CURVE.map((p) => ({ ...p }))
  const l = Math.round(clamp(light, 0, 100))
  const b = Math.round(clamp(chosenBrightness, 0, 100))
  const learned: AutoBrightnessCurvePoint = { light: l, brightness: b }

  let nearestIdx = -1
  let nearestDist = Infinity
  for (let i = 0; i < base.length; i++) {
    const dist = Math.abs(base[i].light - l)
    if (dist <= LEARN_MERGE_DISTANCE && dist < nearestDist) {
      nearestDist = dist
      nearestIdx = i
    }
  }

  const next = base.map((p) => ({ ...p }))
  if (nearestIdx >= 0) {
    next[nearestIdx] = learned
  } else {
    next.push(learned)
  }

  next.sort((a, c) => a.light - c.light)

  for (const p of next) {
    if (p.light < l && p.brightness > b) {
      p.brightness = b
    } else if (p.light > l && p.brightness < b) {
      p.brightness = b
    }
  }

  while (next.length > MAX_CURVE_POINTS) {
    let dropIdx = -1
    let minGap = Infinity
    for (let i = 1; i < next.length - 1; i++) {
      if (next[i].light === l && next[i].brightness === b) continue
      const gap = Math.min(next[i].light - next[i - 1].light, next[i + 1].light - next[i].light)
      if (gap < minGap) {
        minGap = gap
        dropIdx = i
      }
    }
    if (dropIdx < 0) break
    next.splice(dropIdx, 1)
  }

  return sanitizeCurve(next)
}

/**
 * Exponential moving average with faster step response when room lighting
 * changes abruptly (e.g. flipping a light switch).
 */
export function smoothLightLevel(prev: number | null, reading: number): number {
  const clamped = clamp(reading, 0, 100)
  if (prev === null || !Number.isFinite(prev)) {
    return Math.round(clamped * 10) / 10
  }
  const alpha = Math.abs(clamped - prev) >= 25 ? 0.75 : 0.4
  return Math.round((alpha * clamped + (1 - alpha) * prev) * 10) / 10
}

import type { GoalPeriodKind } from './types'

/**
 * Pure date, streak, period, and circle-grid packing helpers for Generic Goals.
 * Safe for main, renderer, companion, and unit tests (no DOM, no Electron).
 */

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const YEAR_MONTH_RE = /^(\d{4})-(\d{2})$/

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
]

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function isValidIsoDate(isoDate: string): boolean {
  const m = ISO_DATE_RE.exec(isoDate)
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
}

export function subtractDaysIso(isoDate: string, days: number): string {
  const m = ISO_DATE_RE.exec(isoDate)
  if (!m) return isoDate
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - days))
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`
}

export function addDaysIso(isoDate: string, days: number): string {
  return subtractDaysIso(isoDate, -days)
}

export function computeGoalStreak(loggedDates: ReadonlySet<string>, todayIso: string): number {
  let cursor = todayIso
  if (!loggedDates.has(todayIso)) {
    cursor = subtractDaysIso(todayIso, 1)
  }
  let streak = 0
  while (loggedDates.has(cursor)) {
    streak += 1
    cursor = subtractDaysIso(cursor, 1)
  }
  return streak
}

export function computeGoalLongestStreak(loggedDates: ReadonlySet<string>): number {
  const sorted = [...loggedDates].filter((d) => isValidIsoDate(d)).sort()
  if (sorted.length === 0) return 0
  let longest = 1
  let current = 1
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!
    const cur = sorted[i]!
    if (prev === subtractDaysIso(cur, 1)) {
      current += 1
      if (current > longest) longest = current
    } else {
      current = 1
    }
  }
  return longest
}

export function currentPeriodKey(periodKind: GoalPeriodKind, todayIso: string, weekStartsOn: 0 | 1): string {
  if (periodKind === 'month') {
    return todayIso.slice(0, 7)
  }
  const m = ISO_DATE_RE.exec(todayIso)
  if (!m) return todayIso
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  const dow = dt.getUTCDay() // 0 = Sun .. 6 = Sat
  const diff = (dow - weekStartsOn + 7) % 7
  return subtractDaysIso(todayIso, diff)
}

export function shiftPeriodKey(periodKind: GoalPeriodKind, periodKey: string, delta: number): string {
  if (periodKind === 'month') {
    const m = YEAR_MONTH_RE.exec(periodKey)
    if (!m) return periodKey
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + delta, 1))
    return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}`
  }
  return addDaysIso(periodKey, delta * 7)
}

export function formatPeriodLabel(periodKind: GoalPeriodKind, periodKey: string): string {
  if (periodKind === 'month') {
    const m = YEAR_MONTH_RE.exec(periodKey)
    if (!m) return periodKey
    const mo = Number(m[2])
    return `${LONG_MONTHS[mo - 1] ?? periodKey} ${m[1]}`
  }
  const m = ISO_DATE_RE.exec(periodKey)
  if (!m) return periodKey
  const startYear = Number(m[1])
  const startMo = Number(m[2])
  const startDay = Number(m[3])
  const endIso = addDaysIso(periodKey, 6)
  const em = ISO_DATE_RE.exec(endIso)!
  const endYear = Number(em[1])
  const endMo = Number(em[2])
  const endDay = Number(em[3])
  const sLabel = `${SHORT_MONTHS[startMo - 1]} ${startDay}`
  const eLabel =
    startYear === endYear && startMo === endMo
      ? `${endDay}`
      : `${SHORT_MONTHS[endMo - 1]} ${endDay}`
  return `${sLabel} – ${eLabel}`
}

export function daysInYearMonth(ym: string): number {
  const m = YEAR_MONTH_RE.exec(ym)
  if (!m) return 30
  return new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate()
}

export function shiftYearMonth(ym: string, delta: number): string {
  return shiftPeriodKey('month', ym, delta)
}

export function weekdayOfFirstOfMonth(ym: string): number {
  const m = YEAR_MONTH_RE.exec(ym)
  if (!m) return 0
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)).getUTCDay()
}

export function formatShortDate(isoDate: string): string {
  const m = ISO_DATE_RE.exec(isoDate)
  if (!m) return isoDate
  return `${SHORT_MONTHS[Number(m[2]) - 1]} ${Number(m[3])}`
}

export interface CircleGridLayout {
  diameter: number
  gap: number
  rowSizes: number[]
}

/**
 * Compute optimal circle packing inside a width × height container so circles
 * fill as much space as possible. Square containers prefer square grids with
 * remainder circles centered on the top row.
 */
export function computeCircleGridLayout(width: number, height: number, count: number): CircleGridLayout {
  if (count <= 0 || width <= 0 || height <= 0) {
    return { diameter: 0, gap: 0, rowSizes: [] }
  }

  let bestCols = 1
  let bestRows = count
  let bestDiameter = 0
  let bestGap = 4

  const isSquareish = width / height >= 0.8 && width / height <= 1.25
  let bestScore = -1

  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols)
    // Pick gap scaled gently relative to cell size
    const rawCellW = width / cols
    const rawCellH = height / rows
    const rawCell = Math.min(rawCellW, rawCellH)
    const gap = Math.max(4, Math.min(12, Math.round(rawCell * 0.14)))

    const availW = (width - gap * (cols - 1)) / cols
    const availH = (height - gap * (rows - 1)) / rows
    const diameter = Math.floor(Math.min(availW, availH))
    if (diameter <= 0) continue

    let score = diameter
    if (isSquareish && cols === rows) score += 0.25
    // Prefer balanced rows when diameters tie
    const fillRatio = count / (cols * rows)
    score += fillRatio * 0.1

    if (score > bestScore) {
      bestScore = score
      bestCols = cols
      bestRows = rows
      bestDiameter = diameter
      bestGap = gap
    }
  }

  if (bestDiameter <= 0) {
    return { diameter: 0, gap: 0, rowSizes: [] }
  }

  const rowSizes: number[] = []
  const remainder = count % bestCols
  if (remainder > 0) {
    rowSizes.push(remainder)
    for (let r = 1; r < bestRows; r++) rowSizes.push(bestCols)
  } else {
    for (let r = 0; r < bestRows; r++) rowSizes.push(bestCols)
  }

  return { diameter: bestDiameter, gap: bestGap, rowSizes }
}

export const LONG_PRESS_MS = 550
export const LONG_PRESS_VISUAL_DELAY_MS = 120
export const LONG_PRESS_SLOP_PX = 10

export const SWIPE_LOCK_DX_PX = 12
export const SWIPE_LOCK_DY_PX = 14
export const SWIPE_LOCK_RATIO = 1.25
export const SWIPE_VELOCITY_THRESHOLD = 0.35
export const SWIPE_VELOCITY_MIN_DX = 28
export const EDGE_RESISTANCE = 0.28

export function applyEdgeResistance(dx: number, activeIndex: number, pageCount: number): number {
  const atLeftEdge = activeIndex <= 0 && dx > 0
  const atRightEdge = activeIndex >= pageCount - 1 && dx < 0
  return atLeftEdge || atRightEdge ? dx * EDGE_RESISTANCE : dx
}

export function decideSwipeDirection(opts: {
  dx: number
  vx: number
  viewportWidth: number
  activeIndex: number
  pageCount: number
}): -1 | 0 | 1 {
  const { dx, vx, viewportWidth, activeIndex, pageCount } = opts
  if (pageCount <= 1) return 0

  const distanceThreshold = Math.max(56, Math.min(110, viewportWidth * 0.14))
  const byDistance = Math.abs(dx) >= distanceThreshold
  const byVelocity = Math.abs(vx) > SWIPE_VELOCITY_THRESHOLD && Math.abs(dx) >= SWIPE_VELOCITY_MIN_DX && Math.sign(vx) === Math.sign(dx)

  if (!byDistance && !byVelocity) return 0
  if (dx < 0 && activeIndex < pageCount - 1) return 1
  if (dx > 0 && activeIndex > 0) return -1
  return 0
}

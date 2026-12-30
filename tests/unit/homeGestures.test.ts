import { describe, expect, it } from 'vitest'
import { applyEdgeResistance, decideSwipeDirection, EDGE_RESISTANCE } from '../../src/shared/homeGestures'

describe('homeGestures', () => {
  describe('applyEdgeResistance', () => {
    it('passes through movement toward an adjacent page', () => {
      expect(applyEdgeResistance(-120, 0, 3)).toBe(-120)
      expect(applyEdgeResistance(120, 1, 3)).toBe(120)
      expect(applyEdgeResistance(-120, 1, 3)).toBe(-120)
      expect(applyEdgeResistance(120, 2, 3)).toBe(120)
    })

    it('dampens movement past the first or last page', () => {
      expect(applyEdgeResistance(100, 0, 3)).toBeCloseTo(100 * EDGE_RESISTANCE)
      expect(applyEdgeResistance(-100, 2, 3)).toBeCloseTo(-100 * EDGE_RESISTANCE)
      expect(applyEdgeResistance(100, 0, 1)).toBeCloseTo(100 * EDGE_RESISTANCE)
      expect(applyEdgeResistance(-100, 0, 1)).toBeCloseTo(-100 * EDGE_RESISTANCE)
    })
  })

  describe('decideSwipeDirection', () => {
    it('returns 0 when there is only one page', () => {
      expect(decideSwipeDirection({ dx: -300, vx: -1.5, viewportWidth: 1000, activeIndex: 0, pageCount: 1 })).toBe(0)
    })

    it('switches pages on distance beyond clamped threshold', () => {
      // 1000 * 0.14 = 140 -> clamped to 110
      expect(decideSwipeDirection({ dx: -109, vx: -0.05, viewportWidth: 1000, activeIndex: 0, pageCount: 3 })).toBe(0)
      expect(decideSwipeDirection({ dx: -110, vx: -0.05, viewportWidth: 1000, activeIndex: 0, pageCount: 3 })).toBe(1)
      expect(decideSwipeDirection({ dx: 110, vx: 0.05, viewportWidth: 1000, activeIndex: 1, pageCount: 3 })).toBe(-1)

      // 300 * 0.14 = 42 -> clamped to 56
      expect(decideSwipeDirection({ dx: -55, vx: 0, viewportWidth: 300, activeIndex: 0, pageCount: 2 })).toBe(0)
      expect(decideSwipeDirection({ dx: -56, vx: 0, viewportWidth: 300, activeIndex: 0, pageCount: 2 })).toBe(1)
    })

    it('switches pages on a quick flick above velocity threshold', () => {
      expect(decideSwipeDirection({ dx: -32, vx: -0.5, viewportWidth: 1200, activeIndex: 0, pageCount: 2 })).toBe(1)
      expect(decideSwipeDirection({ dx: 32, vx: 0.5, viewportWidth: 1200, activeIndex: 1, pageCount: 2 })).toBe(-1)
      // too short
      expect(decideSwipeDirection({ dx: -20, vx: -0.9, viewportWidth: 1200, activeIndex: 0, pageCount: 2 })).toBe(0)
      // opposing velocity (user reversed back)
      expect(decideSwipeDirection({ dx: -40, vx: 0.5, viewportWidth: 1200, activeIndex: 0, pageCount: 2 })).toBe(0)
    })

    it('clamps to valid page bounds', () => {
      expect(decideSwipeDirection({ dx: 200, vx: 1, viewportWidth: 1000, activeIndex: 0, pageCount: 3 })).toBe(0)
      expect(decideSwipeDirection({ dx: -200, vx: -1, viewportWidth: 1000, activeIndex: 2, pageCount: 3 })).toBe(0)
    })
  })
})

import { describe, expect, it } from 'vitest'
import { computeTileGridLayout } from '../../src/shared/templeGrid'

describe('computeTileGridLayout', () => {
  it('handles empty or zero dimensions', () => {
    expect(computeTileGridLayout(300, 300, 0).rowSizes).toEqual([])
    expect(computeTileGridLayout(0, 300, 10).rowSizes).toEqual([])
    expect(computeTileGridLayout(300, 0, 10).rowSizes).toEqual([])
  })

  it('packs square tiles as squares with remainder centered on the top row', () => {
    expect(computeTileGridLayout(300, 300, 9)).toMatchObject({
      cols: 3,
      rows: 3,
      rowSizes: [3, 3, 3]
    })
    expect(computeTileGridLayout(300, 300, 10)).toMatchObject({
      cols: 3,
      rows: 4,
      rowSizes: [1, 3, 3, 3]
    })
    expect(computeTileGridLayout(300, 300, 15)).toMatchObject({
      cols: 4,
      rows: 4,
      rowSizes: [3, 4, 4, 4]
    })
    expect(computeTileGridLayout(300, 300, 17)).toMatchObject({
      cols: 4,
      rows: 5,
      rowSizes: [1, 4, 4, 4, 4]
    })
  })

  it('fills wide tiles with larger circles and more columns than rows', () => {
    const layout = computeTileGridLayout(480, 220, 17)
    expect(layout.cols).toBeGreaterThan(layout.rows)
    expect(layout.diameter).toBeGreaterThan(55)
    expect(layout.rowSizes.reduce((a, b) => a + b, 0)).toBe(17)
    // Remainder (if any) sits on the top row
    if (layout.rowSizes.length > 1) {
      expect(layout.rowSizes[0]).toBeLessThanOrEqual(layout.rowSizes[1])
    }
  })

  it('never overflows container bounds across counts and aspect ratios', () => {
    const boxes: [number, number][] = [
      [300, 300],
      [480, 220],
      [220, 420],
      [260, 160],
      [520, 320]
    ]
    const counts = [1, 2, 5, 10, 15, 17, 25, 40, 60]
    for (const [w, h] of boxes) {
      for (const n of counts) {
        const res = computeTileGridLayout(w, h, n)
        const totalW = res.cols * res.diameter + (res.cols - 1) * res.gap
        const totalH = res.rows * res.diameter + (res.rows - 1) * res.gap
        expect(totalW, `width overflow for ${n} in ${w}x${h}`).toBeLessThanOrEqual(w + 0.01)
        expect(totalH, `height overflow for ${n} in ${w}x${h}`).toBeLessThanOrEqual(h + 0.01)
        expect(res.rowSizes.reduce((a, b) => a + b, 0)).toBe(n)
      }
    }
  })
})

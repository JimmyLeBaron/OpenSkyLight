import { describe, expect, it } from 'vitest'
import {
  getSeasonForMonth,
  leafCanopyPosition,
  wrapLeafLines
} from '@shared/gratitudeSeasons'

describe('gratitudeSeasons', () => {
  it('maps each calendar month to the expected seasonal theme and leaf shape', () => {
    expect(getSeasonForMonth(1).id).toBe('winter')
    expect(getSeasonForMonth(1).shape).toBe('snowflake')
    expect(getSeasonForMonth(2).id).toBe('winter')
    expect(getSeasonForMonth(3).id).toBe('spring')
    expect(getSeasonForMonth(3).shape).toBe('leaf')
    expect(getSeasonForMonth(5).id).toBe('spring')
    expect(getSeasonForMonth(6).id).toBe('summer')
    expect(getSeasonForMonth(8).id).toBe('summer')
    expect(getSeasonForMonth(9).id).toBe('autumn')
    expect(getSeasonForMonth(9).shape).toBe('maple')
    expect(getSeasonForMonth(11).id).toBe('autumn')
    expect(getSeasonForMonth(12).id).toBe('christmas')
    expect(getSeasonForMonth(12).shape).toBe('ornament')
    expect(getSeasonForMonth(12).isPine).toBe(true)
  })

  it('wraps long gratitude notes cleanly within line limits', () => {
    const lines = wrapLeafLines('Grateful for Sunday dinners together with everyone in the family', 13, 3)
    expect(lines.length).toBe(3)
    expect(lines[2]!.endsWith('…')).toBe(true)
    for (const ln of lines) expect(ln.length).toBeLessThanOrEqual(14)
  })

  it('produces bounded deterministic canopy positions for both deciduous and pine trees', () => {
    for (let i = 0; i < 30; i++) {
      const dec = leafCanopyPosition(i, `leaf-${i}`, false)
      expect(dec.x).toBeGreaterThanOrEqual(145)
      expect(dec.x).toBeLessThanOrEqual(855)
      const pine = leafCanopyPosition(i, `leaf-${i}`, true)
      expect(pine.x).toBeGreaterThanOrEqual(210)
      expect(pine.x).toBeLessThanOrEqual(790)
    }
  })
})

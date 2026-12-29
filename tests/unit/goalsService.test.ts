import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import { openDatabase } from '../../src/main/db/client'
import { createPeopleService } from '../../src/main/services/peopleService'
import { createSettingsService } from '../../src/main/services/settingsService'
import { createGoalsService } from '../../src/main/services/goalsService'
import {
  computeCircleGridLayout,
  computeGoalLongestStreak,
  computeGoalStreak,
  currentPeriodKey,
  formatPeriodLabel,
  shiftPeriodKey
} from '../../src/shared/goals'

const cleanups: (() => void)[] = []

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'osl-goals-'))
  const { db, sqlite } = openDatabase(join(dir, 'test.db'))
  const settings = createSettingsService(db)
  const people = createPeopleService(db)
  const tz = () => 'UTC'
  const goals = createGoalsService(db, settings, tz)
  cleanups.push(() => {
    sqlite.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { db, settings, people, goals, today: DateTime.now().setZone('UTC').toISODate()! }
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
})

describe('pure goal helpers', () => {
  it('computes current and longest streaks across gaps and leap years', () => {
    const dates = new Set(['2024-02-28', '2024-02-29', '2024-03-01', '2024-03-02', '2026-12-27', '2026-12-28'])
    expect(computeGoalLongestStreak(dates)).toBe(4)
    expect(computeGoalStreak(dates, '2026-12-29')).toBe(2) // forgiving today
    expect(computeGoalStreak(dates, '2026-12-28')).toBe(2)
    expect(computeGoalStreak(dates, '2026-12-30')).toBe(0)
  })

  it('computes weekly and monthly period keys honoring weekStartsOn', () => {
    // 2026-12-29 is a Tuesday
    expect(currentPeriodKey('month', '2026-12-29', 0)).toBe('2026-12')
    expect(currentPeriodKey('week', '2026-12-29', 0)).toBe('2026-12-27') // Sunday
    expect(currentPeriodKey('week', '2026-12-29', 1)).toBe('2026-12-28') // Monday
    expect(shiftPeriodKey('month', '2026-12', 1)).toBe('2027-01')
    expect(formatPeriodLabel('month', '2026-12')).toBe('December 2026')
    expect(formatPeriodLabel('week', '2026-12-27')).toBe('Dec 27 – Jan 2')
  })

  it('packs square circle grids with remainder on top row', () => {
    const sq = computeCircleGridLayout(300, 300, 10)
    expect(sq.diameter).toBeGreaterThan(0)
    expect(sq.rowSizes.reduce((a, b) => a + b, 0)).toBe(10)
    expect(sq.rowSizes[0]).toBeLessThanOrEqual(sq.rowSizes[sq.rowSizes.length - 1]!)
  })
})

describe('goalsService', () => {
  it('supports single-person live color and multi-person ownership', () => {
    const { people, goals } = setup()
    const alex = people.create({ name: 'Alex', color: '#0091FF', role: 'parent' })
    const sam = people.create({ name: 'Sam', color: '#E93D82', role: 'parent' })

    const solo = goals.create({
      title: 'Morning run',
      trackingKind: 'streak',
      personIds: [alex.id],
      color: '#46A758'
    })
    expect(solo.color).toBe('#0091FF')

    people.update({ id: alex.id, color: '#F76B15' })
    expect(goals.list().find((g) => g.id === solo.id)?.color).toBe('#F76B15')

    const shared = goals.create({
      title: 'Couple walk',
      trackingKind: 'streak',
      personIds: [alex.id, sam.id],
      color: '#12A594'
    })
    expect(shared.personIds).toHaveLength(2)
    expect(shared.color).toBe('#12A594')
  })

  it('toggles daily streak dates and rejects future dates', () => {
    const { goals, today } = setup()
    const g = goals.create({ title: 'Journal', trackingKind: 'streak' })
    const yesterday = DateTime.fromISO(today, { zone: 'UTC' }).minus({ days: 1 }).toISODate()!
    const tomorrow = DateTime.fromISO(today, { zone: 'UTC' }).plus({ days: 1 }).toISODate()!

    const after1 = goals.toggleStreakDate(g.id, yesterday)
    expect(after1.streak).toBe(1)
    expect(after1.longestStreak).toBe(1)
    expect(after1.completedToday).toBe(false)

    const after2 = goals.toggleStreakDate(g.id, today)
    expect(after2.streak).toBe(2)
    expect(after2.longestStreak).toBe(2)
    expect(after2.completedToday).toBe(true)

    expect(() => goals.toggleStreakDate(g.id, tomorrow)).toThrow()
  })

  it('tracks periodic counts with bonus overflow and preserves period history', () => {
    const { goals, today } = setup()
    const g = goals.create({
      title: 'Date Night',
      trackingKind: 'periodic',
      periodKind: 'month',
      targetValue: 2
    })
    const prevKey = shiftPeriodKey('month', currentPeriodKey('month', today, 0), -1)
    goals.adjustPeriodCount(g.id, 1, prevKey)
    goals.adjustPeriodCount(g.id, 1, prevKey)

    goals.adjustPeriodCount(g.id, 1)
    goals.adjustPeriodCount(g.id, 1)
    const overflow = goals.adjustPeriodCount(g.id, 1)
    expect(overflow.periodCompleted).toBe(3)
    expect(overflow.periodTarget).toBe(2)
    expect(overflow.periodHistory).toHaveLength(1)
    expect(overflow.periodHistory[0]?.completedCount).toBe(2)

    // Updating target changes current period target without mutating history
    const updated = goals.update({ id: g.id, targetValue: 4 })
    expect(updated.periodTarget).toBe(4)
    expect(updated.periodHistory[0]?.targetCount).toBe(2)
  })

  it('handles numeric targets, milestones, archive, restore, and soft delete', () => {
    const { goals } = setup()
    const num = goals.create({
      title: 'Read Books',
      trackingKind: 'numeric',
      targetValue: 10,
      stepValue: 2,
      unit: 'books'
    })
    expect(goals.adjustNumeric(num.id, { delta: 2 }).currentValue).toBe(2)
    expect(goals.adjustNumeric(num.id, { delta: -5 }).currentValue).toBe(0)
    expect(goals.adjustNumeric(num.id, { setValue: 8 }).currentValue).toBe(8)

    const ms = goals.create({
      title: 'Plan Vacation',
      trackingKind: 'milestones',
      milestoneTitles: ['Pick dates', 'Book flights']
    })
    expect(ms.milestones).toHaveLength(2)
    const toggled = goals.toggleMilestone(ms.milestones[0]!.id)
    expect(toggled.milestones[0]?.completed).toBe(true)
    const added = goals.addMilestone(ms.id, 'Reserve hotel')
    expect(added.milestones).toHaveLength(3)
    const afterDel = goals.deleteMilestone(added.milestones[2]!.id)
    expect(afterDel.milestones).toHaveLength(2)

    const archived = goals.update({ id: num.id, completed: true, archived: true })
    expect(archived.archivedAt).not.toBeNull()
    expect(goals.list({ includeArchived: false }).map((g) => g.id)).toEqual([ms.id])

    goals.update({ id: num.id, archived: false })
    expect(goals.list({ includeArchived: false })).toHaveLength(2)

    goals.remove(num.id)
    expect(goals.list({ includeArchived: true })).toHaveLength(1)
  })
})

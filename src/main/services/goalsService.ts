import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { goalMilestones, goalPeople, goalPeriodLogs, goalStreakLogs, goals, people } from '../db/schema'
import { uuidv7 } from '@shared/uuid'
import {
  computeGoalLongestStreak,
  computeGoalStreak,
  currentPeriodKey,
  formatPeriodLabel,
  isValidIsoDate
} from '@shared/goals'
import type {
  GoalCreateInput,
  GoalDto,
  GoalMilestoneDto,
  GoalPeriodEntryDto,
  GoalPeriodKind,
  GoalUpdateInput
} from '@shared/types'
import { AppError } from './errors'
import type { SettingsService } from './settingsService'

const DEFAULT_GOAL_COLOR = '#12A594'

export function createGoalsService(db: AppDb, settings: SettingsService, deviceTz: () => string) {
  function todayIso(): string {
    return DateTime.now().setZone(deviceTz()).toISODate()!
  }

  function currentMonthIso(today: string): string {
    return today.slice(0, 7)
  }

  function getWeekStartsOn(): 0 | 1 {
    return settings.getAll().weekStartsOn ?? 0
  }

  function getPeopleColorMap(): Map<string, string> {
    const rows = db
      .select({ id: people.id, color: people.color })
      .from(people)
      .where(isNull(people.deletedAt))
      .all()
    return new Map(rows.map((p) => [p.id, p.color]))
  }

  function buildGoalDto(
    row: typeof goals.$inferSelect,
    opts: {
      month: string
      today: string
      weekStartsOn: 0 | 1
      peopleColors: ReadonlyMap<string, string>
      personIds: string[]
      streakDates: Set<string>
      periodLogs: (typeof goalPeriodLogs.$inferSelect)[]
      milestoneRows: (typeof goalMilestones.$inferSelect)[]
    }
  ): GoalDto {
    const activePersonIds = opts.personIds.filter((pid) => opts.peopleColors.has(pid))
    const resolvedColor =
      activePersonIds.length === 1 ? (opts.peopleColors.get(activePersonIds[0]!) ?? row.color) : row.color

    const monthPrefix = `${opts.month}-`
    const monthDates = [...opts.streakDates].filter((d) => d.startsWith(monthPrefix)).sort()
    const streak = row.trackingKind === 'streak' ? computeGoalStreak(opts.streakDates, opts.today) : 0
    const longestStreak = row.trackingKind === 'streak' ? computeGoalLongestStreak(opts.streakDates) : 0
    const completedToday = row.trackingKind === 'streak' ? opts.streakDates.has(opts.today) : false

    const periodKind: GoalPeriodKind | null =
      row.trackingKind === 'periodic' ? (row.periodKind ?? 'month') : null
    const curPeriodKey = periodKind ? currentPeriodKey(periodKind, opts.today, opts.weekStartsOn) : null
    const curPeriodLabel = periodKind && curPeriodKey ? formatPeriodLabel(periodKind, curPeriodKey) : null
    const defaultTarget = Math.max(1, Math.round(row.targetValue ?? 1))

    let periodCompleted = 0
    let periodTarget = defaultTarget
    const periodHistory: GoalPeriodEntryDto[] = []

    if (periodKind && curPeriodKey) {
      const curLog = opts.periodLogs.find((p) => p.periodKey === curPeriodKey)
      periodCompleted = curLog?.completedCount ?? 0
      periodTarget = curLog?.targetCount ?? defaultTarget

      const past = opts.periodLogs
        .filter((p) => p.periodKey < curPeriodKey)
        .sort((a, b) => b.periodKey.localeCompare(a.periodKey))
        .slice(0, 6)

      for (const p of past) {
        periodHistory.push({
          periodKey: p.periodKey,
          label: formatPeriodLabel(periodKind, p.periodKey),
          completedCount: p.completedCount,
          targetCount: p.targetCount
        })
      }
    }

    const milestones: GoalMilestoneDto[] = [...opts.milestoneRows]
      .sort((a, b) => (a.sortOrder !== b.sortOrder ? a.sortOrder - b.sortOrder : a.createdAt.localeCompare(b.createdAt)))
      .map((m) => ({
        id: m.id,
        goalId: m.goalId,
        title: m.title,
        completed: m.completed,
        completedAt: m.completedAt,
        sortOrder: m.sortOrder
      }))

    return {
      id: row.id,
      title: row.title,
      description: row.description,
      trackingKind: row.trackingKind,
      personIds: activePersonIds,
      color: resolvedColor,
      periodKind,
      targetValue: row.targetValue,
      currentValue: row.currentValue,
      unit: row.unit,
      stepValue: row.stepValue,
      targetDate: row.targetDate,
      pinned: row.pinned,
      completedAt: row.completedAt,
      archivedAt: row.archivedAt,
      sortOrder: row.sortOrder,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      streak,
      longestStreak,
      completedToday,
      month: opts.month,
      monthDates,
      totalLoggedDays: opts.streakDates.size,
      currentPeriodKey: curPeriodKey,
      currentPeriodLabel: curPeriodLabel,
      periodCompleted,
      periodTarget,
      periodHistory,
      milestones
    }
  }

  function hydrateOne(goalId: string, monthOverride?: string): GoalDto {
    const [row] = db
      .select()
      .from(goals)
      .where(and(eq(goals.id, goalId), isNull(goals.deletedAt)))
      .all()
    if (!row) throw new AppError('NOT_FOUND', 'Goal not found')

    const today = todayIso()
    const month = monthOverride ?? currentMonthIso(today)
    const weekStartsOn = getWeekStartsOn()
    const peopleColors = getPeopleColorMap()

    const assignedRows = db.select().from(goalPeople).where(eq(goalPeople.goalId, goalId)).all()
    const streakRows = db.select().from(goalStreakLogs).where(eq(goalStreakLogs.goalId, goalId)).all()
    const periodRows = db.select().from(goalPeriodLogs).where(eq(goalPeriodLogs.goalId, goalId)).all()
    const milestoneRows = db.select().from(goalMilestones).where(eq(goalMilestones.goalId, goalId)).all()

    return buildGoalDto(row, {
      month,
      today,
      weekStartsOn,
      peopleColors,
      personIds: assignedRows.map((r) => r.personId),
      streakDates: new Set(streakRows.map((r) => r.dateIso)),
      periodLogs: periodRows,
      milestoneRows
    })
  }

  function list(opts?: { month?: string; includeArchived?: boolean } | null): GoalDto[] {
    const today = todayIso()
    const month = opts?.month ?? currentMonthIso(today)
    const includeArchived = opts?.includeArchived ?? true
    const weekStartsOn = getWeekStartsOn()
    const peopleColors = getPeopleColorMap()

    const allRows = db
      .select()
      .from(goals)
      .where(isNull(goals.deletedAt))
      .orderBy(asc(goals.sortOrder), asc(goals.createdAt))
      .all()

    const filteredRows = includeArchived ? allRows : allRows.filter((r) => !r.archivedAt)
    if (filteredRows.length === 0) return []

    const ids = filteredRows.map((r) => r.id)
    const peopleRows = db.select().from(goalPeople).where(inArray(goalPeople.goalId, ids)).all()
    const streakRows = db.select().from(goalStreakLogs).where(inArray(goalStreakLogs.goalId, ids)).all()
    const periodRows = db.select().from(goalPeriodLogs).where(inArray(goalPeriodLogs.goalId, ids)).all()
    const milestoneRows = db.select().from(goalMilestones).where(inArray(goalMilestones.goalId, ids)).all()

    const peopleByGoal = new Map<string, string[]>()
    for (const p of peopleRows) {
      const list = peopleByGoal.get(p.goalId) ?? []
      list.push(p.personId)
      peopleByGoal.set(p.goalId, list)
    }

    const streaksByGoal = new Map<string, Set<string>>()
    for (const s of streakRows) {
      let set = streaksByGoal.get(s.goalId)
      if (!set) {
        set = new Set()
        streaksByGoal.set(s.goalId, set)
      }
      set.add(s.dateIso)
    }

    const periodsByGoal = new Map<string, (typeof goalPeriodLogs.$inferSelect)[]>()
    for (const p of periodRows) {
      const list = periodsByGoal.get(p.goalId) ?? []
      list.push(p)
      periodsByGoal.set(p.goalId, list)
    }

    const milestonesByGoal = new Map<string, (typeof goalMilestones.$inferSelect)[]>()
    for (const m of milestoneRows) {
      const list = milestonesByGoal.get(m.goalId) ?? []
      list.push(m)
      milestonesByGoal.set(m.goalId, list)
    }

    return filteredRows.map((row) =>
      buildGoalDto(row, {
        month,
        today,
        weekStartsOn,
        peopleColors,
        personIds: peopleByGoal.get(row.id) ?? [],
        streakDates: streaksByGoal.get(row.id) ?? new Set(),
        periodLogs: periodsByGoal.get(row.id) ?? [],
        milestoneRows: milestonesByGoal.get(row.id) ?? []
      })
    )
  }

  function create(input: GoalCreateInput): GoalDto {
    const title = input.title.trim()
    if (!title) throw new AppError('INVALID', 'Goal title is required')

    const peopleColors = getPeopleColorMap()
    const validPersonIds = [...new Set((input.personIds ?? []).filter((pid) => peopleColors.has(pid)))]
    const color =
      validPersonIds.length === 1
        ? (peopleColors.get(validPersonIds[0]!) ?? input.color ?? DEFAULT_GOAL_COLOR)
        : (input.color ?? DEFAULT_GOAL_COLOR)

    let periodKind: GoalPeriodKind | null = null
    let targetValue: number | null = input.targetValue ?? null
    let currentValue = Math.max(0, input.currentValue ?? 0)
    let unit = input.unit?.trim() || null
    let stepValue = input.stepValue && input.stepValue > 0 ? input.stepValue : 1

    if (input.trackingKind === 'periodic') {
      periodKind = input.periodKind ?? 'month'
      targetValue = Math.max(1, Math.min(200, Math.round(targetValue ?? 4)))
      currentValue = 0
      unit = null
      stepValue = 1
    } else if (input.trackingKind === 'numeric') {
      targetValue = targetValue && targetValue > 0 ? targetValue : 10
    } else if (input.trackingKind === 'streak' || input.trackingKind === 'milestones') {
      targetValue = null
      currentValue = 0
      unit = null
      stepValue = 1
    }

    const existing = db.select({ sortOrder: goals.sortOrder }).from(goals).where(isNull(goals.deletedAt)).all()
    const maxSort = existing.reduce((max, r) => Math.max(max, r.sortOrder), -1)

    const id = uuidv7()
    const now = new Date().toISOString()

    db.insert(goals)
      .values({
        id,
        title,
        description: input.description?.trim() || null,
        trackingKind: input.trackingKind,
        color,
        periodKind,
        targetValue,
        currentValue,
        unit,
        stepValue,
        targetDate: input.targetDate && isValidIsoDate(input.targetDate) ? input.targetDate : null,
        pinned: input.pinned ?? true,
        completedAt: null,
        archivedAt: null,
        sortOrder: maxSort + 1,
        createdAt: now,
        updatedAt: now,
        deletedAt: null
      })
      .run()

    for (const pid of validPersonIds) {
      db.insert(goalPeople).values({ goalId: id, personId: pid }).run()
    }

    if (input.trackingKind === 'milestones' && input.milestoneTitles?.length) {
      let sortOrder = 0
      for (const rawTitle of input.milestoneTitles) {
        const mt = rawTitle.trim()
        if (!mt) continue
        db.insert(goalMilestones)
          .values({
            id: uuidv7(),
            goalId: id,
            title: mt,
            completed: false,
            completedAt: null,
            sortOrder,
            createdAt: now
          })
          .run()
        sortOrder += 1
      }
    }

    return hydrateOne(id)
  }

  function update(input: GoalUpdateInput): GoalDto {
    const [existing] = db
      .select()
      .from(goals)
      .where(and(eq(goals.id, input.id), isNull(goals.deletedAt)))
      .all()
    if (!existing) throw new AppError('NOT_FOUND', 'Goal not found')

    const now = new Date().toISOString()
    const patch: Partial<typeof goals.$inferInsert> = { updatedAt: now }

    if (input.title !== undefined) {
      const trimmed = input.title.trim()
      if (!trimmed) throw new AppError('INVALID', 'Goal title cannot be empty')
      patch.title = trimmed
    }
    if (input.description !== undefined) patch.description = input.description?.trim() || null
    if (input.color !== undefined) patch.color = input.color
    if (input.periodKind !== undefined && existing.trackingKind === 'periodic') {
      patch.periodKind = input.periodKind ?? 'month'
    }
    if (input.targetValue !== undefined) {
      if (existing.trackingKind === 'periodic' && input.targetValue !== null) {
        const rounded = Math.max(1, Math.min(200, Math.round(input.targetValue)))
        patch.targetValue = rounded
        // Update current period's stored target without altering historical periods
        const pk = currentPeriodKey(patch.periodKind ?? existing.periodKind ?? 'month', todayIso(), getWeekStartsOn())
        const [curLog] = db
          .select()
          .from(goalPeriodLogs)
          .where(and(eq(goalPeriodLogs.goalId, input.id), eq(goalPeriodLogs.periodKey, pk)))
          .all()
        if (curLog) {
          db.update(goalPeriodLogs)
            .set({ targetCount: rounded, updatedAt: now })
            .where(and(eq(goalPeriodLogs.goalId, input.id), eq(goalPeriodLogs.periodKey, pk)))
            .run()
        }
      } else {
        patch.targetValue = input.targetValue
      }
    }
    if (input.currentValue !== undefined && existing.trackingKind === 'numeric') {
      patch.currentValue = Math.max(0, input.currentValue)
    }
    if (input.unit !== undefined) patch.unit = input.unit?.trim() || null
    if (input.stepValue !== undefined && input.stepValue > 0) patch.stepValue = input.stepValue
    if (input.targetDate !== undefined) {
      patch.targetDate = input.targetDate && isValidIsoDate(input.targetDate) ? input.targetDate : null
    }
    if (input.pinned !== undefined) patch.pinned = input.pinned
    if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder
    if (input.completed !== undefined) patch.completedAt = input.completed ? (existing.completedAt ?? now) : null
    if (input.archived !== undefined) {
      patch.archivedAt = input.archived ? (existing.archivedAt ?? now) : null
      if (!input.archived && input.completed === undefined) {
        patch.completedAt = null
      }
    }

    db.update(goals).set(patch).where(eq(goals.id, input.id)).run()

    if (input.personIds !== undefined) {
      const peopleColors = getPeopleColorMap()
      const validIds = [...new Set(input.personIds.filter((pid) => peopleColors.has(pid)))]
      db.delete(goalPeople).where(eq(goalPeople.goalId, input.id)).run()
      for (const pid of validIds) {
        db.insert(goalPeople).values({ goalId: input.id, personId: pid }).run()
      }
    }

    return hydrateOne(input.id)
  }

  function remove(id: string): void {
    const [existing] = db
      .select()
      .from(goals)
      .where(and(eq(goals.id, id), isNull(goals.deletedAt)))
      .all()
    if (!existing) throw new AppError('NOT_FOUND', 'Goal not found')
    db.update(goals).set({ deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }).where(eq(goals.id, id)).run()
  }

  function toggleStreakDate(goalId: string, date: string): GoalDto {
    const [existing] = db
      .select()
      .from(goals)
      .where(and(eq(goals.id, goalId), isNull(goals.deletedAt)))
      .all()
    if (!existing) throw new AppError('NOT_FOUND', 'Goal not found')
    if (existing.trackingKind !== 'streak') throw new AppError('INVALID', 'Goal is not a daily streak goal')
    if (!isValidIsoDate(date)) throw new AppError('INVALID', 'Invalid date')
    const today = todayIso()
    if (date > today) throw new AppError('INVALID', 'Cannot log future dates')

    const [found] = db
      .select()
      .from(goalStreakLogs)
      .where(and(eq(goalStreakLogs.goalId, goalId), eq(goalStreakLogs.dateIso, date)))
      .all()
    if (found) {
      db.delete(goalStreakLogs)
        .where(and(eq(goalStreakLogs.goalId, goalId), eq(goalStreakLogs.dateIso, date)))
        .run()
    } else {
      db.insert(goalStreakLogs)
        .values({ goalId, dateIso: date, completedAt: new Date().toISOString() })
        .run()
    }
    db.update(goals).set({ updatedAt: new Date().toISOString() }).where(eq(goals.id, goalId)).run()
    return hydrateOne(goalId)
  }

  function adjustPeriodCount(goalId: string, delta: 1 | -1, periodKeyOverride?: string): GoalDto {
    const [existing] = db
      .select()
      .from(goals)
      .where(and(eq(goals.id, goalId), isNull(goals.deletedAt)))
      .all()
    if (!existing) throw new AppError('NOT_FOUND', 'Goal not found')
    if (existing.trackingKind !== 'periodic') throw new AppError('INVALID', 'Goal is not a periodic count goal')

    const periodKind = existing.periodKind ?? 'month'
    const pk = periodKeyOverride ?? currentPeriodKey(periodKind, todayIso(), getWeekStartsOn())
    const defaultTarget = Math.max(1, Math.round(existing.targetValue ?? 1))
    const now = new Date().toISOString()

    const [cur] = db
      .select()
      .from(goalPeriodLogs)
      .where(and(eq(goalPeriodLogs.goalId, goalId), eq(goalPeriodLogs.periodKey, pk)))
      .all()
    if (cur) {
      const nextCount = Math.max(0, cur.completedCount + delta)
      db.update(goalPeriodLogs)
        .set({ completedCount: nextCount, updatedAt: now })
        .where(and(eq(goalPeriodLogs.goalId, goalId), eq(goalPeriodLogs.periodKey, pk)))
        .run()
    } else {
      const initial = delta > 0 ? 1 : 0
      db.insert(goalPeriodLogs)
        .values({ goalId, periodKey: pk, completedCount: initial, targetCount: defaultTarget, updatedAt: now })
        .run()
    }
    db.update(goals).set({ updatedAt: now }).where(eq(goals.id, goalId)).run()
    return hydrateOne(goalId)
  }

  function adjustNumeric(goalId: string, opts: { delta?: number; setValue?: number }): GoalDto {
    const [existing] = db
      .select()
      .from(goals)
      .where(and(eq(goals.id, goalId), isNull(goals.deletedAt)))
      .all()
    if (!existing) throw new AppError('NOT_FOUND', 'Goal not found')
    if (existing.trackingKind !== 'numeric') throw new AppError('INVALID', 'Goal is not a numeric target goal')

    let next = existing.currentValue
    if (opts.setValue !== undefined) {
      next = Math.max(0, opts.setValue)
    } else if (opts.delta !== undefined) {
      next = Math.max(0, Number((existing.currentValue + opts.delta).toFixed(4)))
    }

    db.update(goals).set({ currentValue: next, updatedAt: new Date().toISOString() }).where(eq(goals.id, goalId)).run()
    return hydrateOne(goalId)
  }

  function addMilestone(goalId: string, title: string): GoalDto {
    const [existing] = db
      .select()
      .from(goals)
      .where(and(eq(goals.id, goalId), isNull(goals.deletedAt)))
      .all()
    if (!existing) throw new AppError('NOT_FOUND', 'Goal not found')
    if (existing.trackingKind !== 'milestones') throw new AppError('INVALID', 'Goal is not a milestones goal')

    const trimmed = title.trim()
    if (!trimmed) throw new AppError('INVALID', 'Milestone title is required')

    const rows = db.select().from(goalMilestones).where(eq(goalMilestones.goalId, goalId)).all()
    const maxSort = rows.reduce((max, r) => Math.max(max, r.sortOrder), -1)
    const now = new Date().toISOString()

    db.insert(goalMilestones)
      .values({
        id: uuidv7(),
        goalId,
        title: trimmed,
        completed: false,
        completedAt: null,
        sortOrder: maxSort + 1,
        createdAt: now
      })
      .run()
    db.update(goals).set({ updatedAt: now }).where(eq(goals.id, goalId)).run()
    return hydrateOne(goalId)
  }

  function toggleMilestone(milestoneId: string): GoalDto {
    const [ms] = db.select().from(goalMilestones).where(eq(goalMilestones.id, milestoneId)).all()
    if (!ms) throw new AppError('NOT_FOUND', 'Milestone not found')

    const now = new Date().toISOString()
    const nextCompleted = !ms.completed
    db.update(goalMilestones)
      .set({ completed: nextCompleted, completedAt: nextCompleted ? now : null })
      .where(eq(goalMilestones.id, milestoneId))
      .run()
    db.update(goals).set({ updatedAt: now }).where(eq(goals.id, ms.goalId)).run()
    return hydrateOne(ms.goalId)
  }

  function deleteMilestone(milestoneId: string): GoalDto {
    const [ms] = db.select().from(goalMilestones).where(eq(goalMilestones.id, milestoneId)).all()
    if (!ms) throw new AppError('NOT_FOUND', 'Milestone not found')

    db.delete(goalMilestones).where(eq(goalMilestones.id, milestoneId)).run()
    db.update(goals).set({ updatedAt: new Date().toISOString() }).where(eq(goals.id, ms.goalId)).run()
    return hydrateOne(ms.goalId)
  }

  return {
    list,
    create,
    update,
    remove,
    toggleStreakDate,
    adjustPeriodCount,
    adjustNumeric,
    addMilestone,
    toggleMilestone,
    deleteMilestone
  }
}

export type GoalsService = ReturnType<typeof createGoalsService>

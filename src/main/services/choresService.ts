import { and, asc, eq, isNull } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { choreCompletions, chorePeople, chores, starLedger } from '../db/schema'
import { uuidv7 } from '@shared/uuid'
import { isoUtc } from '@shared/dates'
import { buildRRuleString, parseRRuleString } from '@shared/recurrence/build'
import { expandOccurrences } from '@shared/recurrence/expand'
import type { ChoreCreateInput, ChoreDto, ChoreUpdateInput, DayChoreDto, StarBalanceDto } from '@shared/types'
import { AppError, notFound } from './errors'

type ChoreRow = typeof chores.$inferSelect

function normalizePersonIds(input: { personIds?: string[]; personId?: string }): string[] {
  const raw = input.personIds && input.personIds.length > 0 ? input.personIds : input.personId ? [input.personId] : []
  const seen = new Set<string>()
  const out: string[] = []
  for (const pid of raw) {
    if (!pid || seen.has(pid)) continue
    seen.add(pid)
    out.push(pid)
  }
  return out
}

export function createChoresService(db: AppDb, deviceTz: () => string) {
  function loadAssigneesByChore(): Map<string, string[]> {
    const map = new Map<string, string[]>()
    for (const row of db.select().from(chorePeople).all()) {
      const list = map.get(row.choreId) ?? []
      list.push(row.personId)
      map.set(row.choreId, list)
    }
    return map
  }

  function assigneesForRow(row: ChoreRow, map: Map<string, string[]>): string[] {
    const linked = map.get(row.id)
    if (linked && linked.length > 0) return linked
    return row.personId ? [row.personId] : []
  }

  function loadAssigneesForChore(choreId: string, fallbackPersonId: string | null): string[] {
    const rows = db.select().from(chorePeople).where(eq(chorePeople.choreId, choreId)).all()
    if (rows.length > 0) return rows.map((r) => r.personId)
    return fallbackPersonId ? [fallbackPersonId] : []
  }

  function toDto(row: ChoreRow, personIds: string[]): ChoreDto {
    const zone = deviceTz()
    return {
      id: row.id,
      title: row.title,
      icon: row.icon,
      personId: personIds[0] ?? row.personId ?? '',
      personIds,
      starsValue: row.starsValue,
      recurrence: row.scheduleRrule ? parseRRuleString(row.scheduleRrule, zone) : null,
      anchorDate: row.dueDate ?? DateTime.fromISO(row.createdAt).setZone(zone).toISODate()!,
      routine: row.routine,
      active: row.active,
      sortOrder: row.sortOrder
    }
  }

  function list(): ChoreDto[] {
    const assigneeMap = loadAssigneesByChore()
    return db
      .select()
      .from(chores)
      .where(isNull(chores.deletedAt))
      .orderBy(asc(chores.sortOrder), asc(chores.createdAt))
      .all()
      .map((row) => toDto(row, assigneesForRow(row, assigneeMap)))
  }

  function create(input: ChoreCreateInput): ChoreDto {
    const personIds = normalizePersonIds(input)
    if (personIds.length === 0) {
      throw new AppError('INVALID_INPUT', 'At least one family member is required')
    }
    const zone = deviceTz()
    const anchor = input.anchorDate ?? DateTime.now().setZone(zone).toISODate()!
    const id = uuidv7()
    const now = isoUtc(DateTime.utc())
    db.transaction((tx) => {
      tx.insert(chores)
        .values({
          id,
          title: input.title,
          personId: personIds[0],
          starsValue: input.starsValue,
          scheduleRrule: input.recurrence ? buildRRuleString(input.recurrence, zone) : null,
          dueDate: anchor,
          routine: input.routine ?? null,
          active: true,
          createdAt: now
        })
        .run()
      for (const pid of personIds) {
        tx.insert(chorePeople).values({ choreId: id, personId: pid }).run()
      }
    })
    const [row] = db.select().from(chores).where(eq(chores.id, id)).all()
    return toDto(row, personIds)
  }

  function update(input: ChoreUpdateInput): ChoreDto {
    const zone = deviceTz()
    const patch: Partial<typeof chores.$inferInsert> = {}
    if (input.title !== undefined) patch.title = input.title
    if (input.starsValue !== undefined) patch.starsValue = input.starsValue
    if (input.recurrence !== undefined) {
      patch.scheduleRrule = input.recurrence ? buildRRuleString(input.recurrence, zone) : null
    }
    if (input.anchorDate !== undefined) patch.dueDate = input.anchorDate
    if (input.routine !== undefined) patch.routine = input.routine
    if (input.active !== undefined) patch.active = input.active

    const updatingAssignees = input.personIds !== undefined || input.personId !== undefined
    const nextIds = updatingAssignees ? normalizePersonIds(input) : []
    if (updatingAssignees) {
      if (nextIds.length === 0) {
        throw new AppError('INVALID_INPUT', 'At least one family member is required')
      }
      patch.personId = nextIds[0]
    }

    db.transaction((tx) => {
      const result = tx
        .update(chores)
        .set(patch)
        .where(and(eq(chores.id, input.id), isNull(chores.deletedAt)))
        .run()
      if (result.changes === 0) throw notFound('Chore')
      if (updatingAssignees) {
        tx.delete(chorePeople).where(eq(chorePeople.choreId, input.id)).run()
        for (const pid of nextIds) {
          tx.insert(chorePeople).values({ choreId: input.id, personId: pid }).run()
        }
      }
    })
    const [row] = db.select().from(chores).where(eq(chores.id, input.id)).all()
    const personIds = updatingAssignees ? nextIds : loadAssigneesForChore(row.id, row.personId)
    return toDto(row, personIds)
  }

  function remove(id: string): void {
    const result = db
      .update(chores)
      .set({ deletedAt: isoUtc(DateTime.utc()) })
      .where(and(eq(chores.id, id), isNull(chores.deletedAt)))
      .run()
    if (result.changes === 0) throw notFound('Chore')
  }

  /** Is this chore due on the given local calendar date? */
  function isDueOn(row: ChoreRow, date: string): boolean {
    const zone = deviceTz()
    const anchor = row.dueDate ?? DateTime.fromISO(row.createdAt).setZone(zone).toISODate()!
    if (!row.scheduleRrule) return anchor === date
    if (date < anchor) return false
    const dayStart = DateTime.fromISO(date, { zone }).startOf('day')
    const occurrences = expandOccurrences(
      {
        id: row.id,
        startAt: isoUtc(DateTime.fromISO(anchor, { zone }).startOf('day')),
        endAt: isoUtc(DateTime.fromISO(anchor, { zone }).startOf('day').plus({ days: 1 })),
        tz: zone,
        allDay: true,
        rrule: row.scheduleRrule,
        rdates: null,
        exdates: null
      },
      [],
      isoUtc(dayStart),
      isoUtc(dayStart.plus({ days: 1 }))
    )
    return occurrences.some((o) => DateTime.fromISO(o.start, { zone: 'utc' }).setZone(zone).toISODate() === date)
  }

  function getDay(date: string): DayChoreDto[] {
    const rows = db
      .select()
      .from(chores)
      .where(and(isNull(chores.deletedAt), eq(chores.active, true)))
      .orderBy(asc(chores.sortOrder), asc(chores.createdAt))
      .all()
    const assigneeMap = loadAssigneesByChore()
    const done = new Set(
      db
        .select()
        .from(choreCompletions)
        .where(eq(choreCompletions.dueDate, date))
        .all()
        .map((c) => `${c.choreId}:${c.personId}`)
    )
    const routineOrder = { morning: 0, null: 1, evening: 2 } as Record<string, number>
    const out: DayChoreDto[] = []
    for (const row of rows) {
      if (!isDueOn(row, date)) continue
      for (const pid of assigneesForRow(row, assigneeMap)) {
        out.push({
          choreId: row.id,
          title: row.title,
          icon: row.icon,
          personId: pid,
          starsValue: row.starsValue,
          routine: row.routine,
          completed: done.has(`${row.id}:${pid}`)
        })
      }
    }
    return out.sort((a, b) => routineOrder[String(a.routine)] - routineOrder[String(b.routine)])
  }

  function balanceOf(personId: string): number {
    const rows = db.select().from(starLedger).where(eq(starLedger.personId, personId)).all()
    return rows.reduce((acc, r) => acc + r.delta, 0)
  }

  function balances(): StarBalanceDto[] {
    const totals = new Map<string, number>()
    for (const row of db.select().from(starLedger).all()) {
      totals.set(row.personId, (totals.get(row.personId) ?? 0) + row.delta)
    }
    return [...totals.entries()].map(([personId, balance]) => ({ personId, balance }))
  }

  function complete(choreId: string, date: string, personId?: string): { balance: number } {
    const [chore] = db.select().from(chores).where(and(eq(chores.id, choreId), isNull(chores.deletedAt))).all()
    if (!chore) throw notFound('Chore')
    const assignees = loadAssigneesForChore(chore.id, chore.personId)
    const targetPersonId = personId ?? assignees[0] ?? chore.personId
    if (!targetPersonId || (assignees.length > 0 && !assignees.includes(targetPersonId))) {
      throw notFound('Chore')
    }
    const [existing] = db
      .select()
      .from(choreCompletions)
      .where(
        and(
          eq(choreCompletions.choreId, choreId),
          eq(choreCompletions.personId, targetPersonId),
          eq(choreCompletions.dueDate, date)
        )
      )
      .all()
    if (!existing) {
      const completionId = uuidv7()
      const now = isoUtc(DateTime.utc())
      db.transaction((tx) => {
        tx.insert(choreCompletions)
          .values({
            id: completionId,
            choreId,
            personId: targetPersonId,
            dueDate: date,
            completedAt: now,
            starsAwarded: chore.starsValue
          })
          .run()
        if (chore.starsValue > 0) {
          tx.insert(starLedger)
            .values({
              id: uuidv7(),
              personId: targetPersonId,
              delta: chore.starsValue,
              reason: 'chore',
              refId: completionId,
              createdAt: now
            })
            .run()
        }
      })
    }
    return { balance: balanceOf(targetPersonId) }
  }

  function uncomplete(choreId: string, date: string, personId?: string): { balance: number } {
    const [chore] = db.select().from(chores).where(eq(chores.id, choreId)).all()
    if (!chore) throw notFound('Chore')
    const assignees = loadAssigneesForChore(chore.id, chore.personId)
    const targetPersonId = personId ?? assignees[0] ?? chore.personId
    if (!targetPersonId) throw notFound('Chore')
    const [completion] = db
      .select()
      .from(choreCompletions)
      .where(
        and(
          eq(choreCompletions.choreId, choreId),
          eq(choreCompletions.personId, targetPersonId),
          eq(choreCompletions.dueDate, date)
        )
      )
      .all()
    if (completion) {
      db.transaction((tx) => {
        tx.delete(starLedger).where(eq(starLedger.refId, completion.id)).run()
        tx.delete(choreCompletions).where(eq(choreCompletions.id, completion.id)).run()
      })
    }
    return { balance: balanceOf(targetPersonId) }
  }

  return { list, create, update, remove, getDay, complete, uncomplete, balances, balanceOf }
}

export type ChoresService = ReturnType<typeof createChoresService>

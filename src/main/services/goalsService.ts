import { and, asc, eq, gte, isNull, lte } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { people, scriptureLogs, scriptureTracks, templeGoalCache } from '../db/schema'
import type { FamilyHubService } from './familyHubService'
import type {
  ScriptureMonthDto,
  ScriptureTrackDto,
  ScriptureTrackMonthDto,
  TempleMonthDto
} from '@shared/types'
import { uuidv7 } from '@shared/uuid'
import { AppError } from './errors'

const DEFAULT_FAMILY_TRACK_ID = 'family-study'
const DEFAULT_FAMILY_TRACK_COLOR = '#12A594'
const DEFAULT_MEMBER_COLOR = '#0091FF'

interface TempleMonthApiResponse {
  month: string
  opted_in: boolean
  my_target: number | null
  my_completed: number
  last_month_target: number | null
  pooled_target: number | null
  pooled_completed: number | null
}

function toTrackDto(
  row: typeof scriptureTracks.$inferSelect,
  peopleColors: ReadonlyMap<string, string>
): ScriptureTrackDto {
  const liveColor = row.personId ? peopleColors.get(row.personId) : undefined
  return {
    id: row.id,
    label: row.label,
    personId: row.personId ?? null,
    color: liveColor ?? row.color,
    sortOrder: row.sortOrder,
    active: row.active
  }
}

export function computeStreak(loggedDates: ReadonlySet<string>, todayIso: string): number {
  let cursor = DateTime.fromISO(todayIso)
  if (!cursor.isValid) return 0
  if (!loggedDates.has(todayIso)) {
    cursor = cursor.minus({ days: 1 })
  }
  let streak = 0
  while (loggedDates.has(cursor.toISODate()!)) {
    streak += 1
    cursor = cursor.minus({ days: 1 })
  }
  return streak
}

function cacheRowToDto(
  row: typeof templeGoalCache.$inferSelect,
  opts: { connected: boolean; offline?: boolean }
): TempleMonthDto {
  return {
    month: row.month,
    connected: opts.connected,
    optedIn: row.optedIn,
    myTarget: row.myTarget ?? null,
    myCompleted: row.myCompleted,
    lastMonthTarget: row.lastMonthTarget ?? null,
    pooledTarget: row.pooledTarget ?? null,
    pooledCompleted: row.pooledCompleted ?? null,
    syncedAt: row.syncedAt,
    ...(opts.offline ? { offline: true } : {})
  }
}

export function createGoalsService(deps: {
  db: AppDb
  familyHub: FamilyHubService
  deviceTz: () => string
}) {
  const { db, familyHub, deviceTz } = deps

  function todayIso(): string {
    return DateTime.now().setZone(deviceTz()).toISODate()!
  }

  function currentMonthIso(): string {
    return DateTime.now().setZone(deviceTz()).toFormat('yyyy-MM')
  }

  function upsertTempleCache(api: TempleMonthApiResponse): typeof templeGoalCache.$inferSelect {
    const now = new Date().toISOString()
    const [existing] = db.select().from(templeGoalCache).where(eq(templeGoalCache.month, api.month)).all()
    const values = {
      month: api.month,
      optedIn: api.opted_in,
      myTarget: api.my_target,
      myCompleted: api.my_completed,
      lastMonthTarget: api.last_month_target,
      pooledTarget: api.pooled_target,
      pooledCompleted: api.pooled_completed,
      syncedAt: now
    }
    if (existing) {
      db.update(templeGoalCache).set(values).where(eq(templeGoalCache.month, api.month)).run()
    } else {
      db.insert(templeGoalCache).values(values).run()
    }
    return values
  }

  async function getTempleMonth(month: string): Promise<TempleMonthDto> {
    if (!familyHub.getCredentials()) {
      return {
        month,
        connected: false,
        optedIn: false,
        myTarget: null,
        myCompleted: 0,
        lastMonthTarget: null,
        pooledTarget: null,
        pooledCompleted: null,
        syncedAt: null
      }
    }

    try {
      const api = await familyHub.request<TempleMonthApiResponse>(`/api/v1/temple/months/${month}`)
      const saved = upsertTempleCache(api)
      familyHub.markSyncResult(true)
      return cacheRowToDto(saved, { connected: true })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sync temple goal'
      familyHub.markSyncResult(false, msg)
      const [cached] = db.select().from(templeGoalCache).where(eq(templeGoalCache.month, month)).all()
      if (cached) {
        return cacheRowToDto(cached, { connected: true, offline: true })
      }
      throw err
    }
  }

  async function setTempleGoal(month: string, targetCount: number): Promise<TempleMonthDto> {
    const api = await familyHub.request<TempleMonthApiResponse>(`/api/v1/temple/months/${month}/goal`, {
      method: 'PUT',
      body: JSON.stringify({ target_count: targetCount })
    })
    const saved = upsertTempleCache(api)
    familyHub.markSyncResult(true)
    return cacheRowToDto(saved, { connected: true })
  }

  async function adjustTempleCount(month: string, delta: 1 | -1): Promise<TempleMonthDto> {
    const api = await familyHub.request<TempleMonthApiResponse>(`/api/v1/temple/months/${month}/adjust`, {
      method: 'POST',
      body: JSON.stringify({ delta })
    })
    const saved = upsertTempleCache(api)
    familyHub.markSyncResult(true)
    return cacheRowToDto(saved, { connected: true })
  }

  async function syncCurrentMonth(): Promise<boolean> {
    if (!familyHub.getCredentials()) return false
    const month = currentMonthIso()
    const [before] = db.select().from(templeGoalCache).where(eq(templeGoalCache.month, month)).all()
    const api = await familyHub.request<TempleMonthApiResponse>(`/api/v1/temple/months/${month}`)
    upsertTempleCache(api)
    familyHub.markSyncResult(true)

    if (!before) return true
    return (
      before.optedIn !== api.opted_in ||
      (before.myTarget ?? null) !== api.my_target ||
      before.myCompleted !== api.my_completed ||
      (before.lastMonthTarget ?? null) !== api.last_month_target ||
      (before.pooledTarget ?? null) !== api.pooled_target ||
      (before.pooledCompleted ?? null) !== api.pooled_completed
    )
  }

  function ensureDefaultTrack(): void {
    const existing = db.select({ id: scriptureTracks.id }).from(scriptureTracks).limit(1).all()
    if (existing.length > 0) return
    db.insert(scriptureTracks)
      .values({
        id: DEFAULT_FAMILY_TRACK_ID,
        label: 'Family Study',
        personId: null,
        color: DEFAULT_FAMILY_TRACK_COLOR,
        sortOrder: 0,
        active: true,
        createdAt: new Date().toISOString()
      })
      .run()
  }

  function getPeopleColorMap(): Map<string, string> {
    const rows = db
      .select({ id: people.id, color: people.color })
      .from(people)
      .where(isNull(people.deletedAt))
      .all()
    return new Map(rows.map((p) => [p.id, p.color]))
  }

  function listScriptureTracks(): ScriptureTrackDto[] {
    ensureDefaultTrack()
    const peopleColors = getPeopleColorMap()
    return db
      .select()
      .from(scriptureTracks)
      .orderBy(asc(scriptureTracks.sortOrder), asc(scriptureTracks.createdAt))
      .all()
      .map((row) => toTrackDto(row, peopleColors))
  }

  function getScriptureMonth(month: string): ScriptureMonthDto {
    ensureDefaultTrack()
    const dt = DateTime.fromFormat(month, 'yyyy-MM', { zone: deviceTz() })
    if (!dt.isValid) {
      throw new AppError('INVALID_INPUT', 'Invalid month format (expected YYYY-MM)')
    }
    const daysInMonth = dt.daysInMonth ?? 30
    const startIso = dt.startOf('month').toISODate()!
    const endIso = dt.endOf('month').toISODate()!
    const today = todayIso()

    const activeTracks = db
      .select()
      .from(scriptureTracks)
      .where(eq(scriptureTracks.active, true))
      .orderBy(asc(scriptureTracks.sortOrder), asc(scriptureTracks.createdAt))
      .all()

    const allLogs = db.select().from(scriptureLogs).all()
    const logsByTrack = new Map<string, Set<string>>()
    for (const log of allLogs) {
      let set = logsByTrack.get(log.trackId)
      if (!set) {
        set = new Set<string>()
        logsByTrack.set(log.trackId, set)
      }
      set.add(log.dateIso)
    }

    const monthLogs = db
      .select()
      .from(scriptureLogs)
      .where(and(gte(scriptureLogs.dateIso, startIso), lte(scriptureLogs.dateIso, endIso)))
      .all()
    const monthByTrack = new Map<string, string[]>()
    for (const log of monthLogs) {
      const list = monthByTrack.get(log.trackId) ?? []
      list.push(log.dateIso)
      monthByTrack.set(log.trackId, list)
    }

    const peopleColors = getPeopleColorMap()
    const tracks: ScriptureTrackMonthDto[] = activeTracks.map((t) => {
      const dates = (monthByTrack.get(t.id) ?? []).sort()
      const allDates = logsByTrack.get(t.id) ?? new Set<string>()
      return {
        ...toTrackDto(t, peopleColors),
        dates,
        monthCount: dates.length,
        streak: computeStreak(allDates, today),
        completedToday: allDates.has(today)
      }
    })

    return { month, today, daysInMonth, tracks }
  }

  function createScriptureTrack(input: {
    label: string
    personId?: string | null
    color?: string
  }): ScriptureTrackDto {
    ensureDefaultTrack()
    const label = input.label.trim()
    if (!label) throw new AppError('INVALID_INPUT', 'Track label is required')

    const personId = input.personId ?? null
    const peopleColors = getPeopleColorMap()
    let color = input.color
    if (personId) {
      color = peopleColors.get(personId) ?? color ?? DEFAULT_MEMBER_COLOR
    }
    if (!color) color = DEFAULT_FAMILY_TRACK_COLOR

    const existing = db.select({ sortOrder: scriptureTracks.sortOrder }).from(scriptureTracks).all()
    const maxSort = existing.reduce((max, r) => Math.max(max, r.sortOrder), -1)

    const row: typeof scriptureTracks.$inferInsert = {
      id: uuidv7(),
      label,
      personId,
      color,
      sortOrder: maxSort + 1,
      active: true,
      createdAt: new Date().toISOString()
    }
    db.insert(scriptureTracks).values(row).run()
    const [inserted] = db.select().from(scriptureTracks).where(eq(scriptureTracks.id, row.id)).all()
    return toTrackDto(inserted, peopleColors)
  }

  function updateScriptureTrack(input: {
    id: string
    label?: string
    color?: string
    active?: boolean
    sortOrder?: number
  }): ScriptureTrackDto {
    const [existing] = db.select().from(scriptureTracks).where(eq(scriptureTracks.id, input.id)).all()
    if (!existing) throw new AppError('NOT_FOUND', 'Scripture track not found')

    const patch: Partial<typeof scriptureTracks.$inferInsert> = {}
    if (input.label !== undefined) {
      const trimmed = input.label.trim()
      if (!trimmed) throw new AppError('INVALID_INPUT', 'Track label cannot be empty')
      patch.label = trimmed
    }
    if (input.color !== undefined) patch.color = input.color
    if (input.active !== undefined) patch.active = input.active
    if (input.sortOrder !== undefined) patch.sortOrder = input.sortOrder

    if (Object.keys(patch).length > 0) {
      db.update(scriptureTracks).set(patch).where(eq(scriptureTracks.id, input.id)).run()
    }
    const [updated] = db.select().from(scriptureTracks).where(eq(scriptureTracks.id, input.id)).all()
    return toTrackDto(updated, getPeopleColorMap())
  }

  function deleteScriptureTrack(id: string): void {
    const [existing] = db.select().from(scriptureTracks).where(eq(scriptureTracks.id, id)).all()
    if (!existing) throw new AppError('NOT_FOUND', 'Scripture track not found')
    db.delete(scriptureTracks).where(eq(scriptureTracks.id, id)).run()
  }

  function toggleScriptureLog(trackId: string, date: string): { completed: boolean } {
    const today = todayIso()
    if (date > today) {
      throw new AppError('INVALID_INPUT', 'Cannot log future dates')
    }
    const [track] = db.select({ id: scriptureTracks.id }).from(scriptureTracks).where(eq(scriptureTracks.id, trackId)).all()
    if (!track) throw new AppError('NOT_FOUND', 'Scripture track not found')

    const [existing] = db
      .select()
      .from(scriptureLogs)
      .where(and(eq(scriptureLogs.trackId, trackId), eq(scriptureLogs.dateIso, date)))
      .all()

    if (existing) {
      db.delete(scriptureLogs)
        .where(and(eq(scriptureLogs.trackId, trackId), eq(scriptureLogs.dateIso, date)))
        .run()
      return { completed: false }
    }

    db.insert(scriptureLogs)
      .values({ trackId, dateIso: date, completedAt: new Date().toISOString() })
      .run()
    return { completed: true }
  }

  return {
    getTempleMonth,
    setTempleGoal,
    adjustTempleCount,
    syncCurrentMonth,
    listScriptureTracks,
    getScriptureMonth,
    createScriptureTrack,
    updateScriptureTrack,
    deleteScriptureTrack,
    toggleScriptureLog
  }
}

export type GoalsService = ReturnType<typeof createGoalsService>

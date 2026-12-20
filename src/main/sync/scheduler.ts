import { and, eq, isNull } from 'drizzle-orm'
import type { AppDb } from '../db/client'
import { calendars } from '../db/schema'
import type { GoogleAuth } from './googleAuth'
import type { GoogleSync } from './googleSync'
import { httpStatus } from './googleSync'
import type { IcsSync } from './icsSync'
import type { OutboxWorker } from './outboxWorker'
import type { CaldavSync } from './caldavSync'
import type { MealSync } from './mealSync'
import type { GoalsService } from '../services/goalsService'
import type { GratitudeService } from '../services/gratitudeService'
import type { BargainsService } from '../services/bargainsService'

const GOOGLE_INTERVAL_MS = 60_000
const ICS_EVERY_N_TICKS = 30 // ≈ every 30 minutes

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'error'
  lastError: string | null
  calendars: { id: string; name: string; provider: string; lastSyncedAt: string | null; syncError: string | null }[]
}

export function createSyncManager(deps: {
  db: AppDb
  auth: GoogleAuth
  google: GoogleSync
  caldav?: CaldavSync
  outbox: OutboxWorker
  ics: IcsSync
  meals?: MealSync
  goals?: GoalsService
  gratitude?: GratitudeService
  bargains?: BargainsService
  broadcast: (channel: string, payload: unknown) => void
}) {
  const { db, auth, google, caldav, outbox, ics, meals, goals, gratitude, bargains, broadcast } = deps
  let running = false
  let state: SyncStatus['state'] = 'idle'
  let lastError: string | null = null
  let tickCount = 0
  let timer: NodeJS.Timeout | null = null

  function setState(next: SyncStatus['state'], message?: string): void {
    state = next
    if (next === 'error') lastError = message ?? lastError
    if (next === 'idle') lastError = null
    broadcast('push:syncStatus', { state, message: lastError ?? undefined })
  }

  async function tick(opts: { ics: boolean }): Promise<void> {
    if (running) return
    running = true
    let anyChange = false
    let mealsChanged = false
    let goalsChanged = false
    let gratitudeChanged = false
    let bargainsChanged = false
    let anyError: string | null = null
    setState('syncing')
    try {
      // 1. push local edits first so pulls don't race them
      try {
        anyChange = (await outbox.drain()) || anyChange
      } catch (err) {
        anyError = err instanceof Error ? err.message : 'push failed'
      }

      // 2. pull each google calendar
      const googleCals = db
        .select()
        .from(calendars)
        .where(and(eq(calendars.provider, 'google'), isNull(calendars.deletedAt)))
        .all()
      for (const cal of googleCals) {
        try {
          anyChange = (await google.pullCalendar(cal)) || anyChange
        } catch (err) {
          const message = err instanceof Error ? err.message : 'sync failed'
          anyError = message
          db.update(calendars).set({ syncError: message }).where(eq(calendars.id, cal.id)).run()
          if (httpStatus(err) === 401 && cal.googleAccountId) {
            auth.markAuthError(cal.googleAccountId, 'Sign-in expired — reconnect this account')
          }
        }
      }

      // 2b. pull each CalDAV (Apple iCloud) calendar
      if (caldav) {
        const caldavCals = db
          .select()
          .from(calendars)
          .where(and(eq(calendars.provider, 'caldav'), isNull(calendars.deletedAt)))
          .all()
        for (const cal of caldavCals) {
          try {
            anyChange = (await caldav.pullCalendar(cal)) || anyChange
          } catch (err) {
            const message = err instanceof Error ? err.message : 'caldav sync failed'
            anyError = message
            db.update(calendars).set({ syncError: message }).where(eq(calendars.id, cal.id)).run()
          }
        }
      }

      // 3. ICS feeds on the slow cadence
      if (opts.ics) {
        const icsCals = db
          .select()
          .from(calendars)
          .where(and(eq(calendars.provider, 'ics'), isNull(calendars.deletedAt)))
          .all()
        for (const cal of icsCals) {
          try {
            anyChange = (await ics.pullFeed(cal)) || anyChange
          } catch (err) {
            const message = err instanceof Error ? err.message : 'feed failed'
            anyError = message
            db.update(calendars).set({ syncError: message }).where(eq(calendars.id, cal.id)).run()
          }
        }
      }
      // 4. Active meal-plan sync (Mealie / Paprika)
      if (meals) {
        try {
          mealsChanged = await meals.pullActive()
        } catch (err) {
          anyError = err instanceof Error ? err.message : 'meal sync failed'
        }
      }
      // 5. Family Hub goals sync (Temple Attendance)
      if (goals) {
        try {
          goalsChanged = await goals.syncCurrentMonth()
        } catch (err) {
          anyError = err instanceof Error ? err.message : 'goals sync failed'
        }
      }
      // 6. Family Hub gratitude tree sync
      if (gratitude) {
        try {
          gratitudeChanged = await gratitude.sync()
        } catch (err) {
          anyError = err instanceof Error ? err.message : 'gratitude sync failed'
        }
      }
      // 7. Family Hub bargain finds sync
      if (bargains) {
        try {
          bargainsChanged = await bargains.sync()
        } catch (err) {
          anyError = err instanceof Error ? err.message : 'bargains sync failed'
        }
      }
    } finally {
      running = false
      if (anyChange) broadcast('push:dataChanged', { domain: 'events' })
      if (mealsChanged) broadcast('push:dataChanged', { domain: 'meals' })
      if (goalsChanged) broadcast('push:dataChanged', { domain: 'goals' })
      if (gratitudeChanged) broadcast('push:dataChanged', { domain: 'gratitude' })
      if (bargainsChanged) broadcast('push:dataChanged', { domain: 'bargains' })
      setState(anyError ? 'error' : 'idle', anyError ?? undefined)
    }
  }

  function start(): void {
    if (timer) return
    // first run shortly after boot, with ICS included
    setTimeout(() => void tick({ ics: true }), 3_000)
    timer = setInterval(() => {
      tickCount += 1
      void tick({ ics: tickCount % ICS_EVERY_N_TICKS === 0 })
    }, GOOGLE_INTERVAL_MS)
  }

  function stop(): void {
    if (timer) clearInterval(timer)
    timer = null
  }

  /** Manual "Sync now" — also used right after connecting/selecting calendars. */
  function syncNow(): void {
    void tick({ ics: true })
  }

  function getStatus(): SyncStatus {
    const rows = db
      .select()
      .from(calendars)
      .where(isNull(calendars.deletedAt))
      .all()
      .filter((c) => c.provider !== 'local')
    return {
      state,
      lastError,
      calendars: rows.map((c) => ({
        id: c.id,
        name: c.name,
        provider: c.provider,
        lastSyncedAt: c.lastSyncedAt,
        syncError: c.syncError
      }))
    }
  }

  return { start, stop, syncNow, getStatus }
}

export type SyncManager = ReturnType<typeof createSyncManager>

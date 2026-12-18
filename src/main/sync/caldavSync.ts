import { createDAVClient, type DAVCalendar } from 'tsdav'
import { safeStorage } from 'electron'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { caldavAccounts, calendars, events } from '../db/schema'
import { parseIcsFeed } from './icsMap'
import { rowToVCalendar } from './caldavMap'
import { uuidv7 } from '@shared/uuid'
import { isoUtc } from '@shared/dates'
import { AppError, notFound } from '../services/errors'

type CalendarRow = typeof calendars.$inferSelect
type EventRow = typeof events.$inferSelect

function encryptSecret(plain: string): Buffer {
  if (safeStorage.isEncryptionAvailable()) return safeStorage.encryptString(plain)
  return Buffer.from(`plain:${plain}`, 'utf8')
}

function decryptSecret(buf: Buffer): string {
  const asString = buf.toString('utf8')
  if (asString.startsWith('plain:')) return asString.slice(6)
  return safeStorage.decryptString(buf)
}

function normalizeServerUrl(url: string): string {
  const trimmed = url.trim() || 'https://caldav.icloud.com/'
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`
}

function normalizeColor(raw: unknown): string {
  if (typeof raw === 'string' && /^#[0-9a-f]{6}/i.test(raw.trim())) {
    return raw.trim().slice(0, 7)
  }
  return '#0091FF'
}

function isReadOnlyCal(c: DAVCalendar): boolean {
  const comps = c.components
  if (Array.isArray(comps) && comps.length > 0 && !comps.includes('VEVENT')) return true
  const resType = Array.isArray(c.resourcetype) ? c.resourcetype : []
  if (resType.includes('shared-subscribed')) return true
  return false
}

export function createCaldavSync(deps: { db: AppDb; deviceTz: () => string }) {
  const { db } = deps

  async function buildClient(accountId: string) {
    const [acc] = db.select().from(caldavAccounts).where(eq(caldavAccounts.id, accountId)).all()
    if (!acc) throw notFound('CalDAV account not found')
    if (!acc.passwordEnc) throw new AppError('UNAUTHORIZED', 'Missing CalDAV password — reconnect this account')

    let password: string
    try {
      password = decryptSecret(acc.passwordEnc)
    } catch {
      db.update(caldavAccounts)
        .set({ lastError: 'Saved password could not be decrypted — reconnect this account' })
        .where(eq(caldavAccounts.id, accountId))
        .run()
      throw new AppError('UNAUTHORIZED', 'Saved CalDAV password could not be decrypted — reconnect this account')
    }

    const client = await createDAVClient({
      serverUrl: acc.serverUrl,
      credentials: { username: acc.username, password },
      authMethod: 'Basic',
      defaultAccountType: 'caldav'
    })
    return client
  }

  async function connectAccount(input: {
    serverUrl?: string
    username: string
    password: string
  }): Promise<{ id: string; username: string }> {
    const serverUrl = normalizeServerUrl(input.serverUrl || 'https://caldav.icloud.com/')
    const username = input.username.trim()
    const password = input.password.trim()
    if (!username || !password) {
      throw new AppError('INVALID_INPUT', 'Apple ID / username and app-specific password are required')
    }

    // Verify login & discovery before persisting
    const client = await createDAVClient({
      serverUrl,
      credentials: { username, password },
      authMethod: 'Basic',
      defaultAccountType: 'caldav'
    })
    await client.fetchCalendars()

    const now = isoUtc(DateTime.utc())
    const existing = db
      .select()
      .from(caldavAccounts)
      .where(and(eq(caldavAccounts.serverUrl, serverUrl), eq(caldavAccounts.username, username)))
      .all()[0]

    const passwordEnc = encryptSecret(password)
    if (existing) {
      db.update(caldavAccounts)
        .set({ passwordEnc, connectedAt: now, lastError: null })
        .where(eq(caldavAccounts.id, existing.id))
        .run()
      return { id: existing.id, username }
    }

    const id = uuidv7()
    db.insert(caldavAccounts)
      .values({ id, serverUrl, username, passwordEnc, connectedAt: now, lastError: null })
      .run()
    return { id, username }
  }

  function listAccounts(): { id: string; serverUrl: string; username: string; error: string | null }[] {
    return db
      .select({
        id: caldavAccounts.id,
        serverUrl: caldavAccounts.serverUrl,
        username: caldavAccounts.username,
        error: caldavAccounts.lastError
      })
      .from(caldavAccounts)
      .all()
  }

  function disconnectAccount(accountId: string): void {
    const now = isoUtc(DateTime.utc())
    const cals = db.select().from(calendars).where(eq(calendars.caldavAccountId, accountId)).all()
    const calIds = cals.map((c) => c.id)
    db.transaction((tx) => {
      if (calIds.length > 0) {
        tx.update(events).set({ deletedAt: now }).where(inArray(events.calendarId, calIds)).run()
        tx.update(calendars).set({ deletedAt: now, caldavAccountId: null }).where(inArray(calendars.id, calIds)).run()
      }
      tx.delete(caldavAccounts).where(eq(caldavAccounts.id, accountId)).run()
    })
  }

  async function listRemoteCalendars(accountId: string) {
    const client = await buildClient(accountId)
    const remote = await client.fetchCalendars()
    const selectedUrls = new Set(
      db
        .select()
        .from(calendars)
        .where(and(eq(calendars.caldavAccountId, accountId), isNull(calendars.deletedAt)))
        .all()
        .map((c) => c.caldavUrl)
        .filter((u): u is string => Boolean(u))
    )

    return remote
      .filter((c) => !Array.isArray(c.components) || c.components.length === 0 || c.components.includes('VEVENT'))
      .map((c) => ({
        url: c.url,
        name: String(c.displayName || 'Calendar'),
        color: normalizeColor(c.calendarColor),
        readOnly: isReadOnlyCal(c),
        selected: selectedUrls.has(c.url)
      }))
  }

  function setCalendarSelected(input: {
    accountId: string
    caldavUrl: string
    name: string
    color: string
    readOnly: boolean
    selected: boolean
  }): void {
    const existing = db
      .select()
      .from(calendars)
      .where(and(eq(calendars.caldavAccountId, input.accountId), eq(calendars.caldavUrl, input.caldavUrl)))
      .all()[0]

    if (input.selected) {
      if (existing) {
        db.update(calendars)
          .set({ deletedAt: null, name: input.name, color: input.color, readOnly: input.readOnly, visible: true })
          .where(eq(calendars.id, existing.id))
          .run()
      } else {
        db.insert(calendars)
          .values({
            id: uuidv7(),
            provider: 'caldav',
            caldavAccountId: input.accountId,
            caldavUrl: input.caldavUrl,
            name: input.name,
            color: input.color,
            readOnly: input.readOnly,
            visible: true
          })
          .run()
      }
    } else if (existing) {
      const now = isoUtc(DateTime.utc())
      db.transaction((tx) => {
        tx.update(events).set({ deletedAt: now }).where(eq(events.calendarId, existing.id)).run()
        tx.update(calendars).set({ deletedAt: now }).where(eq(calendars.id, existing.id)).run()
      })
    }
  }

  /** Pull all VEVENT objects for one CalDAV calendar. Returns true if local rows changed. */
  async function pullCalendar(cal: CalendarRow): Promise<boolean> {
    if (!cal.caldavAccountId || !cal.caldavUrl) return false
    const client = await buildClient(cal.caldavAccountId)
    const allCals = await client.fetchCalendars()
    const target = allCals.find((c) => c.url === cal.caldavUrl) ?? { url: cal.caldavUrl }

    // Skip full fetch if ctag is unchanged
    const remoteCtag = 'ctag' in target && typeof target.ctag === 'string' ? target.ctag : null
    if (remoteCtag && cal.caldavCtag && remoteCtag === cal.caldavCtag) {
      db.update(calendars)
        .set({ lastSyncedAt: isoUtc(DateTime.utc()), syncError: null })
        .where(eq(calendars.id, cal.id))
        .run()
      return false
    }

    const objects = await client.fetchCalendarObjects({ calendar: target as DAVCalendar })
    let changed = false
    const now = isoUtc(DateTime.utc())

    db.transaction((tx) => {
      const existingRows = tx
        .select()
        .from(events)
        .where(and(eq(events.calendarId, cal.id), isNull(events.deletedAt)))
        .all()

      const byKey = new Map(existingRows.map((r) => [`${r.icalUid}|${r.originalStartAt ?? ''}`, r]))
      const masterIdByUid = new Map(
        existingRows.filter((r) => !r.recurringEventId && r.icalUid).map((r) => [r.icalUid!, r.id])
      )
      const seen = new Set<string>()

      for (const obj of objects) {
        if (!obj.data || typeof obj.data !== 'string') continue
        let parsed
        try {
          parsed = parseIcsFeed(obj.data, deps.deviceTz())
        } catch {
          continue
        }
        const masters = parsed.filter((m) => !m.recurrenceId && m.status !== 'cancelled')
        const exceptions = parsed.filter((m) => m.recurrenceId)

        const upsert = (m: (typeof parsed)[number], recurringLocalId: string | null): void => {
          const key = `${m.uid}|${m.recurrenceId ?? ''}`
          seen.add(key)
          const existing = byKey.get(key)
          // Never overwrite pending local outbox edits before outboxWorker drains them
          if (existing?.dirty) return

          const fields = {
            providerEventId: obj.url,
            etag: obj.etag ?? null,
            title: m.title,
            description: m.description,
            location: m.location,
            startAt: m.startAt,
            endAt: m.endAt,
            tz: m.tz,
            allDay: m.allDay,
            rrule: m.rrule,
            exdates: m.exdates.length > 0 ? JSON.stringify(m.exdates) : null,
            rdates: m.rdates.length > 0 ? JSON.stringify(m.rdates) : null,
            status: m.status,
            recurringEventId: recurringLocalId,
            originalStartAt: m.recurrenceId,
            updatedAt: now
          }

          if (existing) {
            tx.update(events).set(fields).where(eq(events.id, existing.id)).run()
          } else {
            const id = uuidv7()
            tx.insert(events)
              .values({ id, calendarId: cal.id, icalUid: m.uid, createdAt: now, ...fields })
              .run()
            if (!m.recurrenceId) masterIdByUid.set(m.uid, id)
          }
          changed = true
        }

        for (const m of masters) upsert(m, null)
        for (const m of exceptions) {
          const masterId = masterIdByUid.get(m.uid)
          if (masterId) upsert(m, masterId)
        }
      }

      // Tombstone clean rows that were deleted remotely
      const stale = existingRows.filter(
        (r) => !r.dirty && !seen.has(`${r.icalUid}|${r.originalStartAt ?? ''}`)
      )
      if (stale.length > 0) {
        tx.update(events).set({ deletedAt: now }).where(inArray(events.id, stale.map((r) => r.id))).run()
        changed = true
      }
    })

    db.update(calendars)
      .set({
        caldavCtag: remoteCtag,
        lastSyncedAt: isoUtc(DateTime.utc()),
        syncError: null
      })
      .where(eq(calendars.id, cal.id))
      .run()

    return changed
  }

  /** Push a local create/update/delete for a CalDAV-backed event. */
  async function pushEvent(cal: CalendarRow, row: EventRow): Promise<{ providerEventId?: string; etag?: string | null; icalUid?: string }> {
    if (!cal.caldavAccountId || !cal.caldavUrl) return {}
    const client = await buildClient(cal.caldavAccountId)

    // Exception rows are stored inside their master's .ics object on CalDAV
    if (row.recurringEventId) {
      const [master] = db.select().from(events).where(eq(events.id, row.recurringEventId)).all()
      if (!master || !master.providerEventId || !master.icalUid) return {}
      const siblings = db
        .select()
        .from(events)
        .where(and(eq(events.recurringEventId, master.id), isNull(events.deletedAt)))
        .all()
      const iCalString = rowToVCalendar(master, master.icalUid, siblings)
      const res = await client.updateCalendarObject({
        calendarObject: {
          url: master.providerEventId,
          data: iCalString,
          etag: master.etag ?? undefined
        }
      })
      const newEtag = res.headers?.get?.('etag') ?? null
      db.update(events).set({ etag: newEtag }).where(eq(events.id, master.id)).run()
      return { providerEventId: master.providerEventId, etag: newEtag, icalUid: master.icalUid }
    }

    // 1. Delete
    if (row.deletedAt || row.status === 'cancelled') {
      if (row.providerEventId) {
        try {
          await client.deleteCalendarObject({
            calendarObject: {
              url: row.providerEventId,
              etag: row.etag ?? undefined
            }
          })
        } catch (err) {
          const msg = err instanceof Error ? err.message : ''
          if (!msg.includes('404') && !msg.includes('410')) throw err
        }
      }
      return {}
    }

    const uid = row.icalUid || uuidv7()
    const exceptions = db
      .select()
      .from(events)
      .where(and(eq(events.recurringEventId, row.id), isNull(events.deletedAt)))
      .all()
    const iCalString = rowToVCalendar(row, uid, exceptions)

    // 2. Create
    if (!row.providerEventId) {
      const filename = `${uid}.ics`
      const base = cal.caldavUrl.endsWith('/') ? cal.caldavUrl : `${cal.caldavUrl}/`
      const objectUrl = `${base}${filename}`
      const res = await client.createCalendarObject({
        calendar: { url: cal.caldavUrl } as DAVCalendar,
        filename,
        iCalString
      })
      const newEtag = res.headers?.get?.('etag') ?? null
      return { providerEventId: objectUrl, etag: newEtag, icalUid: uid }
    }

    // 3. Update
    const res = await client.updateCalendarObject({
      calendarObject: {
        url: row.providerEventId,
        data: iCalString,
        etag: row.etag ?? undefined
      }
    })
    const newEtag = res.headers?.get?.('etag') ?? null
    return { providerEventId: row.providerEventId, etag: newEtag, icalUid: uid }
  }

  return {
    connectAccount,
    listAccounts,
    disconnectAccount,
    listRemoteCalendars,
    setCalendarSelected,
    pullCalendar,
    pushEvent
  }
}

export type CaldavSync = ReturnType<typeof createCaldavSync>

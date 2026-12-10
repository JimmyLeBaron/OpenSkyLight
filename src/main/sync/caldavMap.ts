import ICAL from 'ical.js'
import { DateTime } from 'luxon'
import type { events } from '../db/schema'

type EventRow = typeof events.$inferSelect

function isoToIcalTime(iso: string, tz: string, allDay: boolean): ICAL.Time {
  const dt = DateTime.fromISO(iso, { zone: 'utc' }).setZone(tz || 'UTC')
  if (allDay) {
    return ICAL.Time.fromDateString(dt.toFormat('yyyy-MM-dd'))
  }
  const utc = dt.toUTC()
  return ICAL.Time.fromData(
    {
      year: utc.year,
      month: utc.month,
      day: utc.day,
      hour: utc.hour,
      minute: utc.minute,
      second: utc.second,
      isDate: false
    },
    ICAL.Timezone.utcTimezone
  )
}

/**
 * Serialize a local event row (and optional override exception rows) into an
 * RFC 5545 VCALENDAR string for CalDAV PUT.
 */
export function rowToVCalendar(master: EventRow, uid: string, exceptions: EventRow[] = []): string {
  const vcal = new ICAL.Component(['vcalendar', [], []])
  vcal.updatePropertyWithValue('version', '2.0')
  vcal.updatePropertyWithValue('prodid', '-//OpenSkyLight//CalDAV Sync//EN')

  const addEventComp = (row: EventRow, isException: boolean): void => {
    const vevent = new ICAL.Component('vevent')
    vevent.updatePropertyWithValue('uid', uid)
    vevent.updatePropertyWithValue('dtstamp', ICAL.Time.now().convertToZone(ICAL.Timezone.utcTimezone))
    vevent.updatePropertyWithValue('summary', row.title || '(no title)')

    if (row.description) vevent.updatePropertyWithValue('description', row.description)
    if (row.location) vevent.updatePropertyWithValue('location', row.location)
    vevent.updatePropertyWithValue('status', row.status === 'cancelled' ? 'CANCELLED' : 'CONFIRMED')

    const dtStart = isoToIcalTime(row.startAt, row.tz, row.allDay)
    let dtEnd = isoToIcalTime(row.endAt, row.tz, row.allDay)
    if (row.allDay && row.endAt <= row.startAt) {
      const nextDay = DateTime.fromISO(row.startAt, { zone: 'utc' }).setZone(row.tz || 'UTC').plus({ days: 1 })
      dtEnd = ICAL.Time.fromDateString(nextDay.toFormat('yyyy-MM-dd'))
    }
    vevent.updatePropertyWithValue('dtstart', dtStart)
    vevent.updatePropertyWithValue('dtend', dtEnd)

    if (isException && row.originalStartAt) {
      vevent.updatePropertyWithValue('recurrence-id', isoToIcalTime(row.originalStartAt, row.tz, row.allDay))
    }

    if (!isException && row.rrule) {
      const raw = row.rrule.replace(/^RRULE:/i, '').trim()
      if (raw) {
        vevent.updatePropertyWithValue('rrule', ICAL.Recur.fromString(raw))
      }
    }

    if (!isException && row.exdates) {
      try {
        const list = JSON.parse(row.exdates) as string[]
        for (const ex of list) {
          vevent.addPropertyWithValue('exdate', isoToIcalTime(ex, row.tz, row.allDay))
        }
      } catch {
        /* ignore malformed exdates */
      }
    }

    if (!isException && row.rdates) {
      try {
        const list = JSON.parse(row.rdates) as string[]
        for (const rd of list) {
          vevent.addPropertyWithValue('rdate', isoToIcalTime(rd, row.tz, row.allDay))
        }
      } catch {
        /* ignore malformed rdates */
      }
    }

    vcal.addSubcomponent(vevent)
  }

  addEventComp(master, false)
  for (const ex of exceptions) {
    addEventComp(ex, true)
  }

  return vcal.toString()
}

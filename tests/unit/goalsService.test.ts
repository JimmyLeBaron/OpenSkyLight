import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import { openDatabase } from '../../src/main/db/client'
import { createSettingsService } from '../../src/main/services/settingsService'
import { createPeopleService } from '../../src/main/services/peopleService'
import { createFamilyHubService, type SecretCodec } from '../../src/main/services/familyHubService'
import { computeStreak, createGoalsService } from '../../src/main/services/goalsService'

const plainCodec: SecretCodec = {
  encrypt: (s) => Buffer.from(`test:${s}`, 'utf8'),
  decrypt: (b) => b.toString('utf8').replace(/^test:/, '')
}

function setup(fetchFn?: typeof fetch) {
  const dir = mkdtempSync(join(tmpdir(), 'osl-goals-'))
  const { db, sqlite } = openDatabase(join(dir, 'test.db'))
  const settings = createSettingsService(db)
  const people = createPeopleService(db)
  const familyHub = createFamilyHubService({
    db,
    settings,
    fetchFn,
    codec: plainCodec
  })
  const tz = () => 'America/Denver'
  const goals = createGoalsService({ db, familyHub, deviceTz: tz })
  return {
    dir,
    sqlite,
    settings,
    people,
    familyHub,
    goals,
    tz,
    cleanup: () => {
      sqlite.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

describe('computeStreak', () => {
  it('counts consecutive days ending today', () => {
    const logged = new Set(['2026-12-17', '2026-12-18', '2026-12-19'])
    expect(computeStreak(logged, '2026-12-19')).toBe(3)
  })

  it('keeps streak alive when today is not yet logged', () => {
    const logged = new Set(['2026-12-16', '2026-12-17', '2026-12-18'])
    expect(computeStreak(logged, '2026-12-19')).toBe(3)
  })

  it('returns 0 when neither today nor yesterday is logged', () => {
    const logged = new Set(['2026-12-17'])
    expect(computeStreak(logged, '2026-12-19')).toBe(0)
  })
})

describe('goalsService scripture study', () => {
  let ctx: ReturnType<typeof setup> | null = null
  afterEach(() => {
    ctx?.cleanup()
    ctx = null
  })

  it('seeds default Family Study track and supports member + custom tracks', () => {
    ctx = setup()
    const initial = ctx.goals.listScriptureTracks()
    expect(initial).toHaveLength(1)
    expect(initial[0].label).toBe('Family Study')
    expect(initial[0].personId).toBeNull()

    const mom = ctx.people.create({ name: 'Mom', color: '#D6409F', role: 'parent' })
    const momTrack = ctx.goals.createScriptureTrack({ label: mom.name, personId: mom.id })
    expect(momTrack.color).toBe('#D6409F')

    const custom = ctx.goals.createScriptureTrack({ label: "Couple's Study", color: '#6E56CF' })
    expect(custom.label).toBe("Couple's Study")

    const updated = ctx.goals.updateScriptureTrack({ id: custom.id, label: 'Come Follow Me' })
    expect(updated.label).toBe('Come Follow Me')

    const today = DateTime.now().setZone(ctx.tz()).toISODate()!
    const month = today.slice(0, 7)

    // Updating a family member's color live-syncs their linked scripture track
    // without touching custom tracks
    ctx.people.update({ id: mom.id, color: '#FFB224' })
    const tracksAfterColor = ctx.goals.listScriptureTracks()
    expect(tracksAfterColor.find((t) => t.id === momTrack.id)?.color).toBe('#FFB224')
    expect(tracksAfterColor.find((t) => t.id === custom.id)?.color).toBe('#6E56CF')
    const monthAfterColor = ctx.goals.getScriptureMonth(month)
    expect(monthAfterColor.tracks.find((t) => t.id === momTrack.id)?.color).toBe('#FFB224')
    expect(monthAfterColor.tracks.find((t) => t.id === custom.id)?.color).toBe('#6E56CF')

    const toggledOn = ctx.goals.toggleScriptureLog(custom.id, today)
    expect(toggledOn.completed).toBe(true)

    const monthData = ctx.goals.getScriptureMonth(month)
    const found = monthData.tracks.find((t) => t.id === custom.id)!
    expect(found.completedToday).toBe(true)
    expect(found.monthCount).toBe(1)
    expect(found.streak).toBe(1)

    const toggledOff = ctx.goals.toggleScriptureLog(custom.id, today)
    expect(toggledOff.completed).toBe(false)

    // Rejects future dates
    const tomorrow = DateTime.now().setZone(ctx.tz()).plus({ days: 1 }).toISODate()!
    expect(() => ctx!.goals.toggleScriptureLog(custom.id, tomorrow)).toThrow(/future/i)

    ctx.goals.deleteScriptureTrack(custom.id)
    expect(ctx.goals.listScriptureTracks().some((t) => t.id === custom.id)).toBe(false)
  })
})

describe('goalsService temple sync + offline cache', () => {
  let ctx: ReturnType<typeof setup> | null = null
  afterEach(() => {
    ctx?.cleanup()
    ctx = null
  })

  it('caches remote temple summary and falls back offline', async () => {
    let online = true
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      if (!online) throw new Error('network down')

      if (url.endsWith('/api/v1/auth/join')) {
        return new Response(
          JSON.stringify({
            household_id: 'hh-1',
            group_id: 'g-1',
            group_name: 'Smith Family',
            display_name: "Alex's Family",
            token: 'secret-token-123'
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      }

      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer secret-token-123')

      if (url.endsWith('/api/v1/temple/months/2026-12/goal')) {
        return new Response(
          JSON.stringify({
            month: '2026-12',
            opted_in: true,
            my_target: 5,
            my_completed: 0,
            last_month_target: null,
            pooled_target: 15,
            pooled_completed: 3
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }

      if (url.endsWith('/api/v1/temple/months/2026-12')) {
        return new Response(
          JSON.stringify({
            month: '2026-12',
            opted_in: true,
            my_target: 5,
            my_completed: 2,
            last_month_target: null,
            pooled_target: 15,
            pooled_completed: 7
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }

      return new Response('Not found', { status: 404 })
    }) as unknown as typeof fetch

    ctx = setup(mockFetch)

    // Before joining
    const disconnected = await ctx.goals.getTempleMonth('2026-12')
    expect(disconnected.connected).toBe(false)
    expect(disconnected.optedIn).toBe(false)

    // Join
    const status = await ctx.familyHub.join({
      serverUrl: 'https://hub.example.test',
      inviteCode: 'FAMILY-2026',
      displayName: "Alex's Family"
    })
    expect(status.connected).toBe(true)
    expect(status.groupName).toBe('Smith Family')

    // Token is stored encrypted via codec (not raw secret)
    expect(ctx.settings.getRaw('familyHub.tokenEnc')).not.toBe('secret-token-123')

    // Set goal & read live summary
    const opted = await ctx.goals.setTempleGoal('2026-12', 5)
    expect(opted.optedIn).toBe(true)
    expect(opted.pooledTarget).toBe(15)

    const live = await ctx.goals.getTempleMonth('2026-12')
    expect(live.pooledCompleted).toBe(7)
    expect(live.offline).toBeUndefined()

    // Go offline -> falls back to cached totals
    online = false
    const cached = await ctx.goals.getTempleMonth('2026-12')
    expect(cached.offline).toBe(true)
    expect(cached.pooledCompleted).toBe(7)
    expect(cached.myCompleted).toBe(2)

    // Disconnect clears credentials and cache
    ctx.familyHub.disconnect()
    expect(ctx.familyHub.getStatus().connected).toBe(false)
  })
})

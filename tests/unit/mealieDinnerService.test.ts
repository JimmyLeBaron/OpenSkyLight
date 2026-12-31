import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DateTime } from 'luxon'
import { openDatabase, type DbHandle } from '../../src/main/db/client'
import { createMealieDinnerService } from '../../src/main/services/mealieDinnerService'
import { DEFAULT_SETTINGS } from '../../src/shared/types'

function makeSettings(mealieUrl = 'https://mealie.example.com') {
  return {
    getAll: () => ({ ...DEFAULT_SETTINGS, mealieUrl })
  }
}

describe('mealieDinnerService', () => {
  let handle: DbHandle
  const fixedNow = () => DateTime.fromISO('2026-12-30T17:00:00', { zone: 'UTC' })

  beforeEach(() => {
    handle = openDatabase(':memory:')
  })

  it('returns configured=false when Mealie URL or token is missing', async () => {
    const svc = createMealieDinnerService({
      db: handle.db,
      settings: makeSettings(''),
      getMealieToken: () => null,
      deviceTz: () => 'UTC',
      nowFn: fixedNow
    })
    const res = await svc.getDashboard()
    expect(res.configured).toBe(false)
    expect(res.tonight).toEqual([])
    expect(res.upcoming).toEqual([])
  })

  it('filters to dinners only, splits tonight/upcoming, builds recipeUrl, and tracks completions idempotently', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          items: [
            { id: 1, date: '2026-12-30', entryType: 'breakfast', title: 'Oatmeal' },
            {
              id: 2,
              date: '2026-12-30',
              entryType: 'dinner',
              title: '',
              text: 'Serve with lime',
              recipeId: 'rec-tacos',
              recipe: {
                id: 'rec-tacos',
                name: 'Tacos',
                slug: 'tacos',
                image: 'img.webp',
                recipeServings: 4,
                prepTime: '15 min',
                cookTime: '20 min',
                tags: [{ name: 'Mexican' }, 'Quick']
              }
            },
            {
              id: 3,
              date: '2026-12-31',
              entryType: 'dinner',
              title: 'Pasta Night',
              recipeId: null,
              recipe: null
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    )

    const svc = createMealieDinnerService({
      db: handle.db,
      settings: makeSettings(),
      getMealieToken: () => 'tok-test',
      deviceTz: () => 'UTC',
      fetchFn: fetchMock as unknown as typeof fetch,
      nowFn: fixedNow
    })

    const d1 = await svc.getDashboard(14)
    expect(d1.configured).toBe(true)
    expect(d1.tonight).toHaveLength(1)
    expect(d1.tonight[0]).toMatchObject({
      mealPlanId: 2,
      recipeName: 'Tacos',
      recipeSlug: 'tacos',
      recipeUrl: 'https://mealie.example.com/g/home/r/tacos',
      servings: '4 servings',
      prepTime: '15 min',
      cookTime: '20 min',
      tags: ['Mexican', 'Quick'],
      hasImage: true,
      completed: false
    })
    expect(d1.upcoming).toHaveLength(1)
    expect(d1.upcoming[0].recipeName).toBe('Pasta Night')
    expect(d1.upcoming[0].recipeUrl).toBe('https://mealie.example.com/household/mealplan/planner')

    // Mark made twice (idempotent)
    const first = svc.markMade({ mealPlanId: 2, date: '2026-12-30', recipeId: 'rec-tacos', recipeName: 'Tacos' })
    const second = svc.markMade({ mealPlanId: 2, date: '2026-12-30', recipeId: 'rec-tacos', recipeName: 'Tacos' })
    expect(second.completedAt).toBe(first.completedAt)

    const d2 = await svc.getDashboard(14)
    expect(d2.tonight[0].completed).toBe(true)

    // Undo
    svc.unmarkMade(2, '2026-12-30')
    const d3 = await svc.getDashboard(14)
    expect(d3.tonight[0].completed).toBe(false)

    // Network failure falls back to stale cache
    fetchMock.mockRejectedValueOnce(new Error('offline'))
    const dStale = await svc.getDashboard(14)
    expect(dStale.stale).toBe(true)
    expect(dStale.tonight).toHaveLength(1)
    expect(dStale.error).toBe('offline')
  })

  it('previewMove skips occupied dinners but treats lunch-only dates as open', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const u = String(url)
      if (u.endsWith('/api/households/mealplans/10')) {
        return new Response(
          JSON.stringify({ id: 10, date: '2026-12-30', entryType: 'dinner', recipe: { name: 'Chili' } }),
          { status: 200 }
        )
      }
      return new Response(
        JSON.stringify({
          items: [
            { id: 11, date: '2026-12-31', entryType: 'dinner', title: 'Pizza' },
            { id: 12, date: '2027-01-01', entryType: 'lunch', title: 'Leftovers' },
            { id: 13, date: '2027-01-02', entryType: 'dinner', title: 'Soup' }
          ]
        }),
        { status: 200 }
      )
    })

    const svc = createMealieDinnerService({
      db: handle.db,
      settings: makeSettings(),
      getMealieToken: () => 'tok-test',
      deviceTz: () => 'UTC',
      fetchFn: fetchMock as unknown as typeof fetch,
      nowFn: fixedNow
    })

    const preview = await svc.previewMove({ mealPlanId: 10, currentDate: '2026-12-30', horizonDays: 10 })
    expect(preview.proposedDate).toBe('2027-01-01')
    expect(preview.daysForward).toBe(2)
    expect(preview.openDates.some((d) => d.date === '2026-12-31')).toBe(false)
    expect(preview.openDates.some((d) => d.date === '2027-01-01')).toBe(true)
    expect(preview.openDates.some((d) => d.date === '2027-01-02')).toBe(false)
  })

  it('executeMove preserves full PUT payload, calls onMutated, detects conflicts, and logs history', async () => {
    let putBody: Record<string, unknown> | null = null
    let targetOccupied = false
    const onMutated = vi.fn()

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url)
      const method = (init?.method ?? 'GET').toUpperCase()
      if (u.endsWith('/api/households/mealplans/10') && method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 10,
            date: '2026-12-30',
            entryType: 'dinner',
            title: 'Chili',
            text: 'With cornbread',
            recipeId: 'rec-chili',
            groupId: 'grp-1',
            userId: 'usr-1',
            recipe: { id: 'rec-chili', name: 'Chili' }
          }),
          { status: 200 }
        )
      }
      if (u.includes('start_date=2027-01-01') && method === 'GET') {
        return new Response(
          JSON.stringify({
            items: targetOccupied ? [{ id: 99, date: '2027-01-01', entryType: 'dinner', title: 'Tacos' }] : []
          }),
          { status: 200 }
        )
      }
      if (u.endsWith('/api/households/mealplans/10') && method === 'PUT') {
        putBody = JSON.parse(String(init?.body))
        return new Response(JSON.stringify(putBody), { status: 200 })
      }
      return new Response('not found', { status: 404 })
    })

    const svc = createMealieDinnerService({
      db: handle.db,
      settings: makeSettings(),
      getMealieToken: () => 'tok-test',
      deviceTz: () => 'UTC',
      onMutated,
      fetchFn: fetchMock as unknown as typeof fetch,
      nowFn: fixedNow
    })

    // Conflict when target occupied
    targetOccupied = true
    await expect(
      svc.executeMove({ mealPlanId: 10, expectedCurrentDate: '2026-12-30', targetDate: '2027-01-01' })
    ).rejects.toThrow(/already has/)

    // Success preserves all fields
    targetOccupied = false
    const res = await svc.executeMove({
      mealPlanId: 10,
      expectedCurrentDate: '2026-12-30',
      targetDate: '2027-01-01'
    })
    expect(res.newDate).toBe('2027-01-01')
    expect(putBody).toEqual({
      id: 10,
      date: '2027-01-01',
      entryType: 'dinner',
      title: 'Chili',
      text: 'With cornbread',
      recipeId: 'rec-chili',
      groupId: 'grp-1',
      userId: 'usr-1'
    })
    expect(onMutated).toHaveBeenCalledTimes(1)

    svc.markMade({ mealPlanId: 2, date: '2026-12-29', recipeName: 'Soup' })
    const hist = svc.getHistory(10)
    expect(hist.length).toBe(2)
    expect(hist.map((h) => h.kind).sort()).toEqual(['made', 'moved'])
  })

  it('getRecipePhoto falls back from min-original.webp to original.webp and caches', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const u = String(url)
      if (u.endsWith('/min-original.webp')) return new Response(null, { status: 404 })
      if (u.endsWith('/original.webp')) {
        return new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { 'Content-Type': 'image/webp' }
        })
      }
      return new Response(null, { status: 404 })
    })

    const svc = createMealieDinnerService({
      db: handle.db,
      settings: makeSettings(),
      getMealieToken: () => 'tok-test',
      deviceTz: () => 'UTC',
      fetchFn: fetchMock as unknown as typeof fetch,
      nowFn: fixedNow
    })

    const p1 = await svc.getRecipePhoto('rec-1')
    const p2 = await svc.getRecipePhoto('rec-1')
    expect(p1.dataUrl).toBe('data:image/webp;base64,AQIDBA==')
    expect(p2.dataUrl).toBe(p1.dataUrl)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

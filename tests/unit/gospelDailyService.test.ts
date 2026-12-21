import { describe, expect, it, vi } from 'vitest'
import { createGospelDailyService } from '../../src/main/services/gospelDailyService'
import type { FamilyHubCredentials, FamilyHubService } from '../../src/main/services/familyHubService'

function makeStubFamilyHub(opts: {
  creds: FamilyHubCredentials | null
  requestImpl?: (path: string) => Promise<unknown>
}): FamilyHubService {
  return {
    getCredentials: () => opts.creds,
    request: vi.fn(async (path: string) => {
      if (!opts.requestImpl) throw new Error('unimplemented')
      return opts.requestImpl(path)
    }) as FamilyHubService['request']
  } as unknown as FamilyHubService
}

describe('gospelDailyService', () => {
  it('returns disconnected state when Family Hub is not configured', async () => {
    const svc = createGospelDailyService({
      familyHub: makeStubFamilyHub({ creds: null }),
      deviceTz: () => 'America/Denver'
    })
    const res = await svc.getDaily()
    expect(res.connected).toBe(false)
    expect(res.comeFollowMe).toBeNull()
    expect(res.verseOfTheDay).toBeNull()
    expect(res.quoteOfTheDay).toBeNull()
    expect(res.imageOfTheWeek).toBeNull()
  })

  it('fetches daily payload + cached data-URL images and serves stale cache on error', async () => {
    const creds: FamilyHubCredentials = {
      serverUrl: 'https://hub.example.com',
      token: 'tok-test',
      householdId: 'hh-1',
      groupName: 'Test Group',
      displayName: 'Smith Family'
    }

    let failRequest = false
    const familyHub = makeStubFamilyHub({
      creds,
      requestImpl: async () => {
        if (failRequest) throw new Error('network down')
        return {
          date: '2026-12-21',
          fetched_at: '2026-12-21T18:00:00Z',
          come_follow_me: {
            title: 'Christmas',
            date_range: 'December 21–27',
            volume: 'Old Testament',
            start_date: '2026-12-21',
            end_date: '2026-12-27',
            href: 'https://example.org/lesson/52',
            image_asset_id: 'cfm_asset_123456'
          },
          verse_of_the_day: {
            date: '2026-12-21',
            reference: 'Deuteronomy 18:15',
            text: 'The Lord thy God will raise up unto thee a Prophet.',
            href: 'https://example.org/verse/1'
          },
          quote_of_the_day: {
            date: '2026-12-21',
            author: 'Elder Test',
            text: 'Spiritual courage.',
            href: 'https://example.org/talk/1',
            image_asset_id: 'quote_asset_1234'
          },
          image_of_the_week: {
            title: 'Simeon Reverencing the Christ Child',
            artist: 'Greg Olson',
            start_date: '2026-12-20',
            end_date: '2026-12-26',
            image_asset_id: 'iotw_asset_12345',
            scripture_uri: '/scriptures/nt/luke/2'
          }
        }
      }
    })

    const fetchFn = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      return new Response(new Uint8Array([0xff, 0xd8, 0xff, url.length]), {
        status: 200,
        headers: { 'Content-Type': 'image/jpeg' }
      })
    }) as unknown as typeof fetch

    const svc = createGospelDailyService({
      familyHub,
      deviceTz: () => 'America/Denver',
      fetchFn
    })

    const first = await svc.getDaily()
    expect(first.connected).toBe(true)
    expect(first.comeFollowMe?.title).toBe('Christmas')
    expect(first.comeFollowMe?.dateRange).toBe('December 21–27')
    expect(first.comeFollowMe?.imageDataUrl).toMatch(/^data:image\/jpeg;base64,/)
    expect(first.verseOfTheDay?.reference).toBe('Deuteronomy 18:15')
    expect(first.quoteOfTheDay?.author).toBe('Elder Test')
    expect(first.quoteOfTheDay?.imageDataUrl).toMatch(/^data:image\/jpeg;base64,/)
    expect(first.imageOfTheWeek?.title).toBe('Simeon Reverencing the Christ Child')
    expect(first.imageOfTheWeek?.imageDataUrl).toMatch(/^data:image\/jpeg;base64,/)
    expect(fetchFn).toHaveBeenCalledTimes(3)

    // Second call uses in-memory cache
    failRequest = true
    const second = await svc.getDaily()
    expect(second.comeFollowMe?.title).toBe('Christmas')
    expect(familyHub.request).toHaveBeenCalledTimes(1)
  })
})

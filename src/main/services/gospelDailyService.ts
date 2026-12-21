import { DateTime } from 'luxon'
import type { GospelDailyDto } from '@shared/types'
import type { FamilyHubService } from './familyHubService'

interface RemoteComeFollowMe {
  title: string
  date_range?: string | null
  volume?: string | null
  start_date?: string | null
  end_date?: string | null
  href?: string | null
  image_asset_id?: string | null
}

interface RemoteVerse {
  date?: string | null
  reference: string
  text: string
  href?: string | null
}

interface RemoteQuote {
  date?: string | null
  author: string
  text: string
  href?: string | null
  image_asset_id?: string | null
}

interface RemoteImageOfWeek {
  title: string
  artist?: string | null
  start_date?: string | null
  end_date?: string | null
  image_asset_id?: string | null
  scripture_uri?: string | null
}

interface RemoteGospelDailyResponse {
  date: string
  fetched_at: string
  come_follow_me?: RemoteComeFollowMe | null
  verse_of_the_day?: RemoteVerse | null
  quote_of_the_day?: RemoteQuote | null
  image_of_the_week?: RemoteImageOfWeek | null
}

const CACHE_TTL_MS = 60 * 60_000
const MAX_IMAGE_CACHE = 24

export function createGospelDailyService(deps: {
  familyHub: FamilyHubService
  deviceTz: () => string
  fetchFn?: typeof fetch
}) {
  const { familyHub, deviceTz } = deps
  const fetchFn = deps.fetchFn ?? fetch

  const imageCache = new Map<string, string>()
  let cached: { key: string; fetchedAtMs: number; dto: GospelDailyDto } | null = null

  async function fetchImageDataUrl(assetId: string | null | undefined): Promise<string | null> {
    if (!assetId) return null
    const creds = familyHub.getCredentials()
    if (!creds) return null

    const cacheKey = `${creds.serverUrl}:${assetId}`
    const hit = imageCache.get(cacheKey)
    if (hit) return hit

    try {
      const res = await fetchFn(`${creds.serverUrl}/api/v1/gospel/images/${encodeURIComponent(assetId)}`, {
        headers: { Authorization: `Bearer ${creds.token}` }
      })
      if (!res.ok) return null
      const mime = res.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg'
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length === 0) return null
      const dataUrl = `data:${mime};base64,${buf.toString('base64')}`
      if (imageCache.size >= MAX_IMAGE_CACHE) {
        const oldest = imageCache.keys().next().value
        if (oldest) imageCache.delete(oldest)
      }
      imageCache.set(cacheKey, dataUrl)
      return dataUrl
    } catch {
      return null
    }
  }

  async function getDaily(): Promise<GospelDailyDto> {
    const today = DateTime.now().setZone(deviceTz()).toISODate() ?? new Date().toISOString().slice(0, 10)
    const creds = familyHub.getCredentials()
    if (!creds) {
      return {
        connected: false,
        date: today,
        fetchedAt: null,
        comeFollowMe: null,
        verseOfTheDay: null,
        quoteOfTheDay: null,
        imageOfTheWeek: null
      }
    }

    const cacheKey = `${creds.serverUrl}:${today}`
    if (cached && cached.key === cacheKey && Date.now() - cached.fetchedAtMs < CACHE_TTL_MS) {
      return cached.dto
    }

    try {
      const remote = await familyHub.request<RemoteGospelDailyResponse>(
        `/api/v1/gospel/daily?date=${encodeURIComponent(today)}`
      )
      const [cfmImg, quoteImg, iotwImg] = await Promise.all([
        fetchImageDataUrl(remote.come_follow_me?.image_asset_id),
        fetchImageDataUrl(remote.quote_of_the_day?.image_asset_id),
        fetchImageDataUrl(remote.image_of_the_week?.image_asset_id)
      ])

      const dto: GospelDailyDto = {
        connected: true,
        date: remote.date || today,
        fetchedAt: remote.fetched_at || new Date().toISOString(),
        comeFollowMe: remote.come_follow_me
          ? {
              title: remote.come_follow_me.title,
              dateRange: remote.come_follow_me.date_range ?? null,
              volume: remote.come_follow_me.volume ?? null,
              startDate: remote.come_follow_me.start_date ?? null,
              endDate: remote.come_follow_me.end_date ?? null,
              href: remote.come_follow_me.href ?? null,
              imageDataUrl: cfmImg
            }
          : null,
        verseOfTheDay: remote.verse_of_the_day
          ? {
              date: remote.verse_of_the_day.date ?? null,
              reference: remote.verse_of_the_day.reference,
              text: remote.verse_of_the_day.text,
              href: remote.verse_of_the_day.href ?? null
            }
          : null,
        quoteOfTheDay: remote.quote_of_the_day
          ? {
              date: remote.quote_of_the_day.date ?? null,
              author: remote.quote_of_the_day.author,
              text: remote.quote_of_the_day.text,
              href: remote.quote_of_the_day.href ?? null,
              imageDataUrl: quoteImg
            }
          : null,
        imageOfTheWeek: remote.image_of_the_week
          ? {
              title: remote.image_of_the_week.title,
              artist: remote.image_of_the_week.artist ?? null,
              startDate: remote.image_of_the_week.start_date ?? null,
              endDate: remote.image_of_the_week.end_date ?? null,
              scriptureUri: remote.image_of_the_week.scripture_uri ?? null,
              imageDataUrl: iotwImg
            }
          : null
      }

      cached = { key: cacheKey, fetchedAtMs: Date.now(), dto }
      return dto
    } catch {
      if (cached) return cached.dto
      return {
        connected: true,
        date: today,
        fetchedAt: null,
        comeFollowMe: null,
        verseOfTheDay: null,
        quoteOfTheDay: null,
        imageOfTheWeek: null
      }
    }
  }

  return { getDaily }
}

export type GospelDailyService = ReturnType<typeof createGospelDailyService>

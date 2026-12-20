import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '../../src/main/db/client'
import { createSettingsService } from '../../src/main/services/settingsService'
import { createFamilyHubService, type SecretCodec } from '../../src/main/services/familyHubService'
import { createGratitudeService } from '../../src/main/services/gratitudeService'

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const TINY_AUDIO_DATA_URL = 'data:audio/webm;base64,T2dnUwACAAAA'

const plainCodec: SecretCodec = {
  encrypt: (s) => Buffer.from(`test:${s}`, 'utf8'),
  decrypt: (b) => b.toString('utf8').replace(/^test:/, '')
}

function setup(fetchFn?: typeof fetch) {
  const dir = mkdtempSync(join(tmpdir(), 'osl-gratitude-'))
  const mediaDir = join(dir, 'media')
  const { db, sqlite } = openDatabase(join(dir, 'test.db'))
  const settings = createSettingsService(db)
  const familyHub = createFamilyHubService({ db, settings, fetchFn, codec: plainCodec })
  const tz = () => 'America/Denver'
  const gratitude = createGratitudeService({
    db,
    familyHub,
    settings,
    mediaDir,
    deviceTz: tz,
    fetchFn
  })
  return {
    dir,
    mediaDir,
    sqlite,
    settings,
    familyHub,
    gratitude,
    cleanup: () => {
      sqlite.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

describe('gratitudeService local CRUD and validation', () => {
  let ctx: ReturnType<typeof setup> | null = null
  afterEach(() => {
    ctx?.cleanup()
    ctx = null
  })

  it('creates text, drawing, and voice leaves, enforces 30s cap, and deletes media files', async () => {
    ctx = setup()

    const textLeaf = await ctx.gratitude.createLeaf({
      year: 2026,
      authorName: 'Alex',
      authorColor: '#0091FF',
      kind: 'text',
      textBody: 'Grateful for family walks!'
    })
    expect(textLeaf.kind).toBe('text')
    expect(textLeaf.hasMedia).toBe(false)

    const drawLeaf = await ctx.gratitude.createLeaf({
      year: 2026,
      authorName: 'Leo',
      authorColor: '#F76B15',
      kind: 'drawing',
      caption: 'My dog',
      mediaDataUrl: TINY_PNG_DATA_URL
    })
    expect(drawLeaf.hasMedia).toBe(true)
    const drawFile = join(ctx.mediaDir, `${drawLeaf.id}.png`)
    expect(existsSync(drawFile)).toBe(true)

    const fetched = await ctx.gratitude.getMedia(drawLeaf.id)
    expect(fetched.mimeType).toBe('image/png')
    expect(fetched.dataUrl.startsWith('data:image/png;base64,')).toBe(true)

    // Reject voice > 30s
    await expect(
      ctx.gratitude.createLeaf({
        year: 2026,
        authorName: 'Emma',
        authorColor: '#46A758',
        kind: 'voice',
        mediaDataUrl: TINY_AUDIO_DATA_URL,
        durationMs: 45_000
      })
    ).rejects.toThrow(/30 seconds/i)

    const voiceLeaf = await ctx.gratitude.createLeaf({
      year: 2026,
      authorName: 'Emma',
      authorColor: '#46A758',
      kind: 'voice',
      caption: 'Good news',
      mediaDataUrl: TINY_AUDIO_DATA_URL,
      durationMs: 12_000
    })
    expect(voiceLeaf.hasMedia).toBe(true)

    const tree = await ctx.gratitude.getTree({ year: 2026 })
    expect(tree.leaves).toHaveLength(3)
    expect(tree.isSelf).toBe(true)

    await ctx.gratitude.deleteLeaf(drawLeaf.id)
    expect(existsSync(drawFile)).toBe(false)
    const after = await ctx.gratitude.getTree({ year: 2026 })
    expect(after.leaves).toHaveLength(2)
  })
})

describe('gratitudeService remote sync & privacy', () => {
  let ctx: ReturnType<typeof setup> | null = null
  afterEach(() => {
    ctx?.cleanup()
    ctx = null
  })

  it('syncs own leaves, browses sibling tree read-only, and respects offline fallback', async () => {
    let online = true
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input)
      if (!online) throw new Error('offline')

      if (url.endsWith('/api/v1/auth/join')) {
        return new Response(
          JSON.stringify({
            household_id: 'hh-self',
            group_id: 'g-1',
            group_name: 'Smith Family',
            display_name: "Alex's Family",
            token: 'tok-123'
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url.includes('/api/v1/gratitude/privacy')) {
        return new Response(JSON.stringify({ public: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      }
      if (url.includes('/api/v1/gratitude/households')) {
        return new Response(
          JSON.stringify({
            households: [
              { household_id: 'hh-self', display_name: "Alex's Family", is_self: true, is_public: true, leaf_count: 1 },
              { household_id: 'hh-sis', display_name: "Sarah's Family", is_self: false, is_public: true, leaf_count: 1 }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url.includes('/api/v1/gratitude/trees/hh-sis')) {
        return new Response(
          JSON.stringify({
            household_id: 'hh-sis',
            display_name: "Sarah's Family",
            year: 2026,
            is_self: false,
            years: [2026],
            leaves: [
              {
                id: 'remote-leaf-1',
                household_id: 'hh-sis',
                year: 2026,
                author_member_id: null,
                author_name: 'Sarah',
                author_color: '#D6409F',
                kind: 'text',
                text_body: 'So grateful for sunshine today!',
                caption: null,
                media_mime: null,
                has_media: false,
                duration_ms: null,
                created_at: '2026-12-20T12:00:00Z'
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url.endsWith('/api/v1/gratitude/leaves')) {
        return new Response(JSON.stringify({ id: 'ok' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        })
      }
      return new Response('Not found', { status: 404 })
    }) as unknown as typeof fetch

    ctx = setup(mockFetch)
    await ctx.familyHub.join({
      serverUrl: 'https://hub.example.test',
      inviteCode: 'FAMILY-2026',
      displayName: "Alex's Family"
    })

    const hhs = await ctx.gratitude.listHouseholds(2026)
    expect(hhs.map((h) => h.displayName)).toEqual(["Alex's Family", "Sarah's Family"])

    const sisTree = await ctx.gratitude.getTree({ householdId: 'hh-sis', year: 2026 })
    expect(sisTree.isSelf).toBe(false)
    expect(sisTree.leaves).toHaveLength(1)

    // Cannot delete sibling's remote leaf
    await expect(ctx.gratitude.deleteLeaf('remote-leaf-1')).rejects.toThrow(/own household/i)

    // Offline falls back to cached tree
    online = false
    const cached = await ctx.gratitude.getTree({ householdId: 'hh-sis', year: 2026 })
    expect(cached.offline).toBe(true)
    expect(cached.leaves).toHaveLength(1)
  })
})

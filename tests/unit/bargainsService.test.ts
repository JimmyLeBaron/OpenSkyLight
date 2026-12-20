import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '../../src/main/db/client'
import { createSettingsService } from '../../src/main/services/settingsService'
import { createFamilyHubService, type SecretCodec } from '../../src/main/services/familyHubService'
import { createBargainsService } from '../../src/main/services/bargainsService'

const fakeCodec: SecretCodec = {
  encrypt: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
  decrypt: (buf) => buf.toString('utf8').replace(/^enc:/, '')
}

const tinyPngDataUrl =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

describe('bargainsService', () => {
  let dir: string
  let dbPath: string
  let mediaDir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'osl-bargains-test-'))
    dbPath = join(dir, 'test.db')
    mediaDir = join(dir, 'media')
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('creates structured and quick-note deals offline with photo storage and store chips', async () => {
    const { db, sqlite } = openDatabase(dbPath)
    const settings = createSettingsService(db)
    const familyHub = createFamilyHubService({ db, settings, codec: fakeCodec })
    const bargains = createBargainsService({ db, familyHub, mediaDir })

    const s1 = await bargains.create({
      mode: 'structured',
      itemName: 'Organic Apples 3 lb',
      store: 'Costco',
      price: '$3.99',
      couponCode: 'APPLE1',
      notes: 'Produce aisle',
      photoDataUrl: tinyPngDataUrl
    })
    expect(s1.isMine).toBe(true)
    expect(s1.hasPhoto).toBe(true)
    expect(s1.isOngoing).toBe(false)
    expect(s1.isActive).toBe(true)
    expect(s1.expiresAt).not.toBeNull()

    const n1 = await bargains.create({
      mode: 'note',
      store: 'WinCo',
      bodyText: 'Bulk rolled oats are half the price of boxed brands!',
      isOngoing: true
    })
    expect(n1.isOngoing).toBe(true)
    expect(n1.expiresAt).toBeNull()

    // Photo served from local disk cache
    const photo = await bargains.getPhoto(s1.id)
    expect(photo.mimeType).toBe('image/png')
    expect(photo.dataUrl.startsWith('data:image/png;base64,')).toBe(true)

    // Feed lists both + unique stores
    const feed = await bargains.list()
    expect(feed.posts).toHaveLength(2)
    expect(new Set(feed.stores)).toEqual(new Set(['Costco', 'WinCo']))

    // Owner update & markEnded
    const updated = await bargains.update({ id: s1.id, price: '$3.49', removePhoto: true })
    expect(updated.price).toBe('$3.49')
    expect(updated.hasPhoto).toBe(false)

    const ended = await bargains.markEnded(s1.id)
    expect(ended.isExpired).toBe(true)
    expect(ended.isActive).toBe(false)

    await bargains.deletePost(s1.id)
    expect((await bargains.list()).posts).toHaveLength(1)

    sqlite.close()
  })

  it('syncs pending local posts and enforces owner-only edit/delete on remote posts', async () => {
    const { db, sqlite } = openDatabase(dbPath)
    const settings = createSettingsService(db)
    const remotePosts: Array<Record<string, unknown>> = [
      {
        id: 'remote-1',
        household_id: 'hh-sam',
        household_name: "Sam's Family",
        is_mine: false,
        mode: 'structured',
        item_name: 'Greek Yogurt',
        store: "Trader Joe's",
        price: '$2.99',
        coupon_code: null,
        notes: null,
        body_text: null,
        photo_mime: null,
        has_photo: false,
        is_ongoing: false,
        expires_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        ended_at: null,
        ended_by_name: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }
    ]
    const calls: string[] = []
    const fetchFn = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = String(input)
      calls.push(`${init?.method ?? 'GET'} ${url}`)
      if (url.endsWith('/api/v1/auth/join')) {
        return new Response(
          JSON.stringify({
            household_id: 'hh-alex',
            group_id: 'g-1',
            group_name: 'Smith Family',
            display_name: "Alex's Family",
            token: 'tok-alex'
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      }
      if (url.endsWith('/api/v1/bargains/posts') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        const created = {
          ...body,
          household_id: 'hh-alex',
          household_name: "Alex's Family",
          is_mine: true,
          photo_mime: null,
          has_photo: false,
          ended_at: null,
          ended_by_name: null,
          updated_at: new Date().toISOString()
        }
        remotePosts.push(created)
        return new Response(JSON.stringify(created), { status: 201, headers: { 'Content-Type': 'application/json' } })
      }
      if (url.endsWith('/api/v1/bargains/posts/remote-1/end') && init?.method === 'POST') {
        const target = remotePosts.find((p) => p.id === 'remote-1')!
        target.ended_at = new Date().toISOString()
        target.ended_by_name = "Alex's Family"
        target.updated_at = new Date().toISOString()
        return new Response(JSON.stringify(target), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      if (url.endsWith('/api/v1/bargains/posts')) {
        return new Response(
          JSON.stringify({ posts: remotePosts, stores: ["Trader Joe's", 'Costco'] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      }
      return new Response('not found', { status: 404 })
    }

    const familyHub = createFamilyHubService({ db, settings, fetchFn, codec: fakeCodec })
    const bargains = createBargainsService({ db, familyHub, mediaDir, fetchFn })

    await familyHub.join({
      serverUrl: 'https://hub.example.test',
      inviteCode: 'FAMILY-2026',
      displayName: "Alex's Family"
    })

    const created = await bargains.create({
      mode: 'structured',
      itemName: 'Sourdough Loaf',
      store: 'Costco',
      price: '$5.99'
    })
    expect(created.isMine).toBe(true)

    const feed = await bargains.list()
    expect(feed.posts.map((p) => p.id).sort()).toEqual([created.id, 'remote-1'].sort())
    expect(calls.some((c) => c.startsWith('POST ') && c.endsWith('/api/v1/bargains/posts'))).toBe(true)

    // Cannot edit or delete another household's post
    await expect(bargains.update({ id: 'remote-1', price: '$0.99' })).rejects.toThrow(/posting household/i)
    await expect(bargains.deletePost('remote-1')).rejects.toThrow(/posting household/i)

    // Anyone in the group can mark a deal ended
    const ended = await bargains.markEnded('remote-1')
    expect(ended.isExpired).toBe(true)
    expect(ended.endedByName).toBe("Alex's Family")

    sqlite.close()
  })
})

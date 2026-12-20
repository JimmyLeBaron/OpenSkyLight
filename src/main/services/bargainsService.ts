import { desc, eq, isNull } from 'drizzle-orm'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import type { AppDb } from '../db/client'
import { bargainPosts } from '../db/schema'
import type { FamilyHubService } from './familyHubService'
import type {
  BargainCreateInput,
  BargainFeedDto,
  BargainMode,
  BargainPhotoDto,
  BargainPostDto,
  BargainUpdateInput
} from '@shared/types'
import { uuidv7 } from '@shared/uuid'
import { AppError } from './errors'

const MAX_MEDIA_BYTES = 1_572_864 // 1.5 MB
const DEFAULT_EXPIRY_DAYS = 14
const LOCAL_HOUSEHOLD_ID = 'local'

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/webp': 'webp',
  'image/jpeg': 'jpg'
}

function normalizeMime(raw: string): string {
  return raw.split(';', 1)[0].trim().toLowerCase()
}

function parseDataUrl(dataUrl: string): { mimeType: string; buffer: Buffer; ext: string } {
  const match = dataUrl.match(/^data:([^,]+);base64,(.+)$/s)
  if (!match) {
    throw new AppError('INVALID_INPUT', 'Invalid photo data URL')
  }
  const mimeType = normalizeMime(match[1])
  const ext = MIME_EXT[mimeType]
  if (!ext) {
    throw new AppError('INVALID_INPUT', `Unsupported photo format: ${mimeType}`)
  }
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64')
  if (buffer.length === 0 || buffer.length > MAX_MEDIA_BYTES) {
    throw new AppError('INVALID_INPUT', 'Photo must be between 1 byte and 1.5 MB')
  }
  return { mimeType, buffer, ext }
}

function cleanOpt(val: string | null | undefined): string | null {
  if (val === undefined || val === null) return null
  const t = val.trim()
  return t.length > 0 ? t : null
}

function defaultExpiresAt(): string {
  return new Date(Date.now() + DEFAULT_EXPIRY_DAYS * 86_400_000).toISOString()
}

function normalizeExpiresAt(isOngoing: boolean, raw: string | null | undefined, fallbackDefault = true): string | null {
  if (isOngoing) return null
  const text = cleanOpt(raw)
  if (!text) return fallbackDefault ? defaultExpiresAt() : null
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return `${text}T23:59:59Z`
  const ms = Date.parse(text)
  if (Number.isNaN(ms)) {
    throw new AppError('INVALID_INPUT', 'Invalid expiration date')
  }
  return new Date(ms).toISOString()
}

function isRowExpired(row: { isOngoing: boolean; expiresAt: string | null; endedAt: string | null }, nowMs: number): boolean {
  if (row.endedAt) return true
  if (row.isOngoing) return false
  if (!row.expiresAt) return false
  const ms = Date.parse(row.expiresAt)
  return !Number.isNaN(ms) && ms < nowMs
}

function validateModeFields(
  mode: BargainMode,
  itemName: string | null,
  store: string | null,
  price: string | null,
  bodyText: string | null
): void {
  if (mode === 'structured') {
    if (!itemName || !store || !price) {
      throw new AppError('INVALID_INPUT', 'Structured deals require an item name, store, and price')
    }
  } else if (!bodyText) {
    throw new AppError('INVALID_INPUT', 'Quick notes require a message')
  }
}

function rowToDto(row: typeof bargainPosts.$inferSelect, nowMs: number): BargainPostDto {
  const expired = isRowExpired(row, nowMs)
  return {
    id: row.id,
    householdId: row.householdId,
    householdName: row.householdName,
    isMine: row.isMine,
    mode: row.mode,
    itemName: row.itemName ?? null,
    store: row.store ?? null,
    price: row.price ?? null,
    couponCode: row.couponCode ?? null,
    notes: row.notes ?? null,
    bodyText: row.bodyText ?? null,
    photoMime: row.photoMime ?? null,
    hasPhoto: Boolean(row.hasPhoto || row.photoFile),
    isOngoing: Boolean(row.isOngoing),
    expiresAt: row.expiresAt ?? null,
    endedAt: row.endedAt ?? null,
    endedByName: row.endedByName ?? null,
    isExpired: expired,
    isActive: !expired,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt
  }
}

function computeStores(rows: { store: string | null; createdAt: string }[]): string[] {
  const map = new Map<string, { count: number; latest: string; display: string }>()
  for (const r of rows) {
    const s = cleanOpt(r.store)
    if (!s) continue
    const key = s.toLowerCase()
    const prev = map.get(key)
    if (!prev) {
      map.set(key, { count: 1, latest: r.createdAt, display: s })
    } else {
      map.set(key, {
        count: prev.count + 1,
        latest: r.createdAt > prev.latest ? r.createdAt : prev.latest,
        display: prev.display
      })
    }
  }
  return Array.from(map.values())
    .sort((a, b) => (a.latest === b.latest ? b.count - a.count : a.latest < b.latest ? 1 : -1))
    .map((v) => v.display)
}

interface RemoteBargainPostApi {
  id: string
  household_id: string
  household_name: string
  is_mine: boolean
  mode: BargainMode
  item_name: string | null
  store: string | null
  price: string | null
  coupon_code: string | null
  notes: string | null
  body_text: string | null
  photo_mime: string | null
  has_photo: boolean
  is_ongoing: boolean
  expires_at: string | null
  ended_at: string | null
  ended_by_name: string | null
  created_at: string
  updated_at: string
}

interface RemoteBargainListApi {
  posts: RemoteBargainPostApi[]
  stores: string[]
}

export function createBargainsService(deps: {
  db: AppDb
  familyHub: FamilyHubService
  mediaDir: string
  fetchFn?: typeof fetch
}) {
  const { db, familyHub, mediaDir } = deps
  const fetchFn = deps.fetchFn ?? fetch

  function safeMediaPath(fileName: string): string {
    const root = resolve(mediaDir)
    const full = resolve(root, fileName)
    if (!full.startsWith(root + sep)) {
      throw new AppError('INVALID_INPUT', 'Invalid media path')
    }
    return full
  }

  function writePhotoFile(fileName: string, buffer: Buffer): void {
    mkdirSync(mediaDir, { recursive: true })
    writeFileSync(safeMediaPath(fileName), buffer)
  }

  function readPhotoAsDataUrl(fileName: string, mimeType: string): string | null {
    const full = safeMediaPath(fileName)
    if (!existsSync(full)) return null
    const buf = readFileSync(full)
    return `data:${mimeType};base64,${buf.toString('base64')}`
  }

  function removePhotoFile(fileName: string | null): void {
    if (!fileName) return
    try {
      const full = safeMediaPath(fileName)
      if (existsSync(full)) unlinkSync(full)
    } catch {
      // ignore missing file cleanup error
    }
  }

  function localHouseholdName(): string {
    return familyHub.getStatus().displayName?.trim() || 'Our Family'
  }

  function localHouseholdId(): string {
    return familyHub.getStatus().householdId || LOCAL_HOUSEHOLD_ID
  }

  function readLocalFeed(offline = false): BargainFeedDto {
    const nowMs = Date.now()
    const rows = db
      .select()
      .from(bargainPosts)
      .where(isNull(bargainPosts.deletedAt))
      .orderBy(desc(bargainPosts.createdAt))
      .all()
    return {
      connected: familyHub.getStatus().connected,
      posts: rows.map((r) => rowToDto(r, nowMs)),
      stores: computeStores(rows),
      ...(offline ? { offline: true } : {})
    }
  }

  async function pushCreate(row: typeof bargainPosts.$inferSelect): Promise<void> {
    let photoDataUrl: string | undefined
    if (row.photoFile && row.photoMime) {
      const dataUrl = readPhotoAsDataUrl(row.photoFile, row.photoMime)
      if (dataUrl) photoDataUrl = dataUrl
    }
    const res = await familyHub.request<RemoteBargainPostApi>('/api/v1/bargains/posts', {
      method: 'POST',
      body: JSON.stringify({
        id: row.id,
        mode: row.mode,
        item_name: row.itemName,
        store: row.store,
        price: row.price,
        coupon_code: row.couponCode,
        notes: row.notes,
        body_text: row.bodyText,
        is_ongoing: row.isOngoing,
        expires_at: row.expiresAt,
        photo_data_url: photoDataUrl,
        created_at: row.createdAt
      })
    })
    db.update(bargainPosts)
      .set({
        householdId: res.household_id,
        householdName: res.household_name,
        isMine: res.is_mine,
        hasPhoto: res.has_photo,
        photoMime: res.photo_mime ?? row.photoMime,
        expiresAt: res.expires_at,
        updatedAt: res.updated_at,
        syncStatus: 'synced'
      })
      .where(eq(bargainPosts.id, row.id))
      .run()
  }

  async function pushUpdate(row: typeof bargainPosts.$inferSelect): Promise<void> {
    let photoDataUrl: string | undefined
    if (row.photoFile && row.photoMime && row.hasPhoto) {
      const dataUrl = readPhotoAsDataUrl(row.photoFile, row.photoMime)
      if (dataUrl) photoDataUrl = dataUrl
    }
    const res = await familyHub.request<RemoteBargainPostApi>(`/api/v1/bargains/posts/${encodeURIComponent(row.id)}`, {
      method: 'PUT',
      body: JSON.stringify({
        mode: row.mode,
        item_name: row.itemName,
        store: row.store,
        price: row.price,
        coupon_code: row.couponCode,
        notes: row.notes,
        body_text: row.bodyText,
        is_ongoing: row.isOngoing,
        expires_at: row.expiresAt,
        photo_data_url: photoDataUrl,
        remove_photo: !row.hasPhoto
      })
    })
    db.update(bargainPosts)
      .set({
        hasPhoto: res.has_photo,
        photoMime: res.photo_mime ?? null,
        expiresAt: res.expires_at,
        updatedAt: res.updated_at,
        syncStatus: 'synced'
      })
      .where(eq(bargainPosts.id, row.id))
      .run()
  }

  async function pushEnd(row: typeof bargainPosts.$inferSelect): Promise<void> {
    const res = await familyHub.request<RemoteBargainPostApi>(
      `/api/v1/bargains/posts/${encodeURIComponent(row.id)}/end`,
      { method: 'POST' }
    )
    db.update(bargainPosts)
      .set({
        endedAt: res.ended_at,
        endedByName: res.ended_by_name,
        updatedAt: res.updated_at,
        syncStatus: res.is_mine ? 'synced' : 'remote'
      })
      .where(eq(bargainPosts.id, row.id))
      .run()
  }

  async function pushDelete(row: typeof bargainPosts.$inferSelect): Promise<void> {
    const creds = familyHub.getCredentials()
    if (!creds) return
    const res = await fetchFn(`${creds.serverUrl}/api/v1/bargains/posts/${encodeURIComponent(row.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${creds.token}` }
    })
    if (res.ok || res.status === 404) {
      removePhotoFile(row.photoFile)
      db.delete(bargainPosts).where(eq(bargainPosts.id, row.id)).run()
      return
    }
    throw new AppError('NETWORK_ERROR', `Failed to delete bargain post (HTTP ${res.status})`)
  }

  async function flushPending(): Promise<boolean> {
    if (!familyHub.getCredentials()) return false
    let changed = false
    const allRows = db.select().from(bargainPosts).all()
    for (const row of allRows) {
      if (row.syncStatus === 'pending' && !row.deletedAt) {
        await pushCreate(row)
        changed = true
      } else if (row.syncStatus === 'pending_update' && !row.deletedAt) {
        await pushUpdate(row)
        changed = true
      } else if (row.syncStatus === 'pending_end' && !row.deletedAt) {
        await pushEnd(row)
        changed = true
      } else if (row.syncStatus === 'pending_delete') {
        await pushDelete(row)
        changed = true
      }
    }
    return changed
  }

  async function pullRemote(): Promise<boolean> {
    if (!familyHub.getCredentials()) return false
    const feed = await familyHub.request<RemoteBargainListApi>('/api/v1/bargains/posts')
    const remoteIds = new Set(feed.posts.map((p) => p.id))
    let changed = false

    const existingRows = db.select().from(bargainPosts).all()
    const existingById = new Map(existingRows.map((r) => [r.id, r]))

    for (const p of feed.posts) {
      const local = existingById.get(p.id)
      // Never clobber unsynced local mutations
      if (
        local &&
        (local.syncStatus === 'pending' ||
          local.syncStatus === 'pending_update' ||
          local.syncStatus === 'pending_end' ||
          local.syncStatus === 'pending_delete')
      ) {
        continue
      }
      const nextStatus = p.is_mine ? 'synced' : 'remote'
      if (!local) {
        db.insert(bargainPosts)
          .values({
            id: p.id,
            householdId: p.household_id,
            householdName: p.household_name,
            isMine: p.is_mine,
            mode: p.mode,
            itemName: p.item_name,
            store: p.store,
            price: p.price,
            couponCode: p.coupon_code,
            notes: p.notes,
            bodyText: p.body_text,
            photoFile: null,
            photoMime: p.photo_mime,
            hasPhoto: p.has_photo,
            isOngoing: p.is_ongoing,
            expiresAt: p.expires_at,
            endedAt: p.ended_at,
            endedByName: p.ended_by_name,
            createdAt: p.created_at,
            updatedAt: p.updated_at,
            deletedAt: null,
            syncStatus: nextStatus
          })
          .run()
        changed = true
      } else if (
        local.updatedAt !== p.updated_at ||
        local.householdName !== p.household_name ||
        local.endedAt !== p.ended_at ||
        local.hasPhoto !== p.has_photo ||
        local.syncStatus !== nextStatus
      ) {
        const keepPhotoFile = p.has_photo && local.updatedAt === p.updated_at ? local.photoFile : p.has_photo ? local.photoFile : null
        if (!p.has_photo && local.photoFile) {
          removePhotoFile(local.photoFile)
        }
        db.update(bargainPosts)
          .set({
            householdId: p.household_id,
            householdName: p.household_name,
            isMine: p.is_mine,
            mode: p.mode,
            itemName: p.item_name,
            store: p.store,
            price: p.price,
            couponCode: p.coupon_code,
            notes: p.notes,
            bodyText: p.body_text,
            photoFile: keepPhotoFile,
            photoMime: p.photo_mime,
            hasPhoto: p.has_photo,
            isOngoing: p.is_ongoing,
            expiresAt: p.expires_at,
            endedAt: p.ended_at,
            endedByName: p.ended_by_name,
            updatedAt: p.updated_at,
            syncStatus: nextStatus
          })
          .where(eq(bargainPosts.id, p.id))
          .run()
        changed = true
      }
    }

    // Remove synced/remote rows that were deleted or pruned on server
    for (const local of existingRows) {
      if ((local.syncStatus === 'synced' || local.syncStatus === 'remote') && !remoteIds.has(local.id)) {
        removePhotoFile(local.photoFile)
        db.delete(bargainPosts).where(eq(bargainPosts.id, local.id)).run()
        changed = true
      }
    }

    return changed
  }

  async function sync(): Promise<boolean> {
    if (!familyHub.getCredentials()) return false
    const pushed = await flushPending()
    const pulled = await pullRemote()
    return pushed || pulled
  }

  async function list(): Promise<BargainFeedDto> {
    if (!familyHub.getCredentials()) {
      return readLocalFeed(false)
    }
    try {
      await sync()
      return readLocalFeed(false)
    } catch {
      return readLocalFeed(true)
    }
  }

  async function create(input: BargainCreateInput): Promise<BargainPostDto> {
    const itemName = cleanOpt(input.itemName)
    const store = cleanOpt(input.store)
    const price = cleanOpt(input.price)
    const couponCode = cleanOpt(input.couponCode)
    const notes = cleanOpt(input.notes)
    const bodyText = cleanOpt(input.bodyText)
    validateModeFields(input.mode, itemName, store, price, bodyText)

    const isOngoing = Boolean(input.isOngoing)
    const expiresAt = normalizeExpiresAt(isOngoing, input.expiresAt, true)
    const postId = uuidv7()
    const now = new Date().toISOString()

    let photoFile: string | null = null
    let photoMime: string | null = null
    if (input.photoDataUrl) {
      const parsed = parseDataUrl(input.photoDataUrl)
      photoFile = `${postId}.${parsed.ext}`
      photoMime = parsed.mimeType
      writePhotoFile(photoFile, parsed.buffer)
    }

    db.insert(bargainPosts)
      .values({
        id: postId,
        householdId: localHouseholdId(),
        householdName: localHouseholdName(),
        isMine: true,
        mode: input.mode,
        itemName,
        store,
        price,
        couponCode,
        notes,
        bodyText,
        photoFile,
        photoMime,
        hasPhoto: Boolean(photoFile),
        isOngoing,
        expiresAt,
        endedAt: null,
        endedByName: null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        syncStatus: 'pending'
      })
      .run()

    const inserted = db.select().from(bargainPosts).where(eq(bargainPosts.id, postId)).get()!
    if (familyHub.getCredentials()) {
      try {
        await pushCreate(inserted)
      } catch {
        // Keep pending locally; scheduler retries automatically
      }
    }
    const fresh = db.select().from(bargainPosts).where(eq(bargainPosts.id, postId)).get()!
    return rowToDto(fresh, Date.now())
  }

  async function update(input: BargainUpdateInput): Promise<BargainPostDto> {
    const existing = db.select().from(bargainPosts).where(eq(bargainPosts.id, input.id)).get()
    if (!existing || existing.deletedAt) {
      throw new AppError('NOT_FOUND', 'Bargain post not found')
    }
    if (!existing.isMine) {
      throw new AppError('FORBIDDEN', 'Only the posting household can edit this deal')
    }

    const mode = input.mode ?? existing.mode
    const itemName = input.itemName !== undefined ? cleanOpt(input.itemName) : existing.itemName
    const store = input.store !== undefined ? cleanOpt(input.store) : existing.store
    const price = input.price !== undefined ? cleanOpt(input.price) : existing.price
    const couponCode = input.couponCode !== undefined ? cleanOpt(input.couponCode) : existing.couponCode
    const notes = input.notes !== undefined ? cleanOpt(input.notes) : existing.notes
    const bodyText = input.bodyText !== undefined ? cleanOpt(input.bodyText) : existing.bodyText
    validateModeFields(mode, itemName, store, price, bodyText)

    const isOngoing = input.isOngoing !== undefined ? input.isOngoing : existing.isOngoing
    const expiresAt = isOngoing
      ? null
      : input.expiresAt !== undefined
        ? normalizeExpiresAt(false, input.expiresAt, true)
        : existing.expiresAt ?? defaultExpiresAt()

    let photoFile = existing.photoFile
    let photoMime = existing.photoMime
    let hasPhoto = existing.hasPhoto
    if (input.removePhoto) {
      removePhotoFile(photoFile)
      photoFile = null
      photoMime = null
      hasPhoto = false
    }
    if (input.photoDataUrl) {
      const parsed = parseDataUrl(input.photoDataUrl)
      removePhotoFile(photoFile)
      photoFile = `${existing.id}-${Date.now()}.${parsed.ext}`
      photoMime = parsed.mimeType
      hasPhoto = true
      writePhotoFile(photoFile, parsed.buffer)
    }

    const nextStatus = existing.syncStatus === 'pending' ? 'pending' : 'pending_update'
    const now = new Date().toISOString()
    db.update(bargainPosts)
      .set({
        mode,
        itemName,
        store,
        price,
        couponCode,
        notes,
        bodyText,
        photoFile,
        photoMime,
        hasPhoto,
        isOngoing,
        expiresAt,
        updatedAt: now,
        syncStatus: nextStatus
      })
      .where(eq(bargainPosts.id, existing.id))
      .run()

    const updated = db.select().from(bargainPosts).where(eq(bargainPosts.id, existing.id)).get()!
    if (familyHub.getCredentials()) {
      try {
        if (updated.syncStatus === 'pending') await pushCreate(updated)
        else await pushUpdate(updated)
      } catch {
        // Retry in background sync
      }
    }
    const fresh = db.select().from(bargainPosts).where(eq(bargainPosts.id, existing.id)).get()!
    return rowToDto(fresh, Date.now())
  }

  async function markEnded(id: string): Promise<BargainPostDto> {
    const existing = db.select().from(bargainPosts).where(eq(bargainPosts.id, id)).get()
    if (!existing || existing.deletedAt) {
      throw new AppError('NOT_FOUND', 'Bargain post not found')
    }

    const now = new Date().toISOString()
    const nextStatus = existing.syncStatus === 'pending' ? 'pending' : 'pending_end'
    db.update(bargainPosts)
      .set({
        endedAt: existing.endedAt ?? now,
        endedByName: existing.endedByName ?? localHouseholdName(),
        updatedAt: now,
        syncStatus: nextStatus
      })
      .where(eq(bargainPosts.id, id))
      .run()

    const updated = db.select().from(bargainPosts).where(eq(bargainPosts.id, id)).get()!
    if (familyHub.getCredentials()) {
      try {
        if (updated.syncStatus === 'pending') {
          await pushCreate(updated)
          await pushEnd(updated)
        } else {
          await pushEnd(updated)
        }
      } catch {
        // Retry in background sync
      }
    }
    const fresh = db.select().from(bargainPosts).where(eq(bargainPosts.id, id)).get()!
    return rowToDto(fresh, Date.now())
  }

  async function deletePost(id: string): Promise<void> {
    const existing = db.select().from(bargainPosts).where(eq(bargainPosts.id, id)).get()
    if (!existing || existing.deletedAt) {
      throw new AppError('NOT_FOUND', 'Bargain post not found')
    }
    if (!existing.isMine) {
      throw new AppError('FORBIDDEN', 'Only the posting household can delete this deal')
    }

    if (existing.syncStatus === 'pending' || !familyHub.getCredentials()) {
      removePhotoFile(existing.photoFile)
      db.delete(bargainPosts).where(eq(bargainPosts.id, id)).run()
      return
    }

    db.update(bargainPosts)
      .set({
        deletedAt: new Date().toISOString(),
        syncStatus: 'pending_delete'
      })
      .where(eq(bargainPosts.id, id))
      .run()

    try {
      await pushDelete(existing)
    } catch {
      // Keep pending_delete locally so sync finishes deleting on server
    }
  }

  async function getPhoto(postId: string): Promise<BargainPhotoDto> {
    const row = db.select().from(bargainPosts).where(eq(bargainPosts.id, postId)).get()
    if (!row || row.deletedAt) {
      throw new AppError('NOT_FOUND', 'Bargain post not found')
    }
    if (row.photoFile && row.photoMime) {
      const cached = readPhotoAsDataUrl(row.photoFile, row.photoMime)
      if (cached) return { mimeType: row.photoMime, dataUrl: cached }
    }
    const creds = familyHub.getCredentials()
    if (!creds || !row.hasPhoto) {
      throw new AppError('NOT_FOUND', 'Photo not available')
    }
    const res = await fetchFn(`${creds.serverUrl}/api/v1/bargains/posts/${encodeURIComponent(postId)}/photo`, {
      headers: { Authorization: `Bearer ${creds.token}` }
    })
    if (!res.ok) {
      throw new AppError('NOT_FOUND', `Could not load photo (HTTP ${res.status})`)
    }
    const mimeType = normalizeMime(res.headers.get('content-type') || row.photoMime || 'image/jpeg')
    const ext = MIME_EXT[mimeType] ?? 'jpg'
    const buf = Buffer.from(await res.arrayBuffer())
    const fileName = `remote-${postId}.${ext}`
    writePhotoFile(fileName, buf)
    db.update(bargainPosts)
      .set({ photoFile: fileName, photoMime: mimeType })
      .where(eq(bargainPosts.id, postId))
      .run()
    return {
      mimeType,
      dataUrl: `data:${mimeType};base64,${buf.toString('base64')}`
    }
  }

  return {
    list,
    create,
    update,
    markEnded,
    deletePost,
    getPhoto,
    sync
  }
}

export type BargainsService = ReturnType<typeof createBargainsService>

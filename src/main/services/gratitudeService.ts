import { and, asc, eq, isNull } from 'drizzle-orm'
import { mkdirSync, readFileSync, unlinkSync, writeFileSync, existsSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { gratitudeLeaves, gratitudeRemoteHouseholds } from '../db/schema'
import type { FamilyHubService } from './familyHubService'
import type { SettingsService } from './settingsService'
import type {
  GratitudeCreateInput,
  GratitudeHouseholdDto,
  GratitudeLeafDto,
  GratitudeTreeDto
} from '@shared/types'
import { uuidv7 } from '@shared/uuid'
import { AppError } from './errors'

const MAX_MEDIA_BYTES = 1_572_864 // 1.5 MB
const MAX_VOICE_DURATION_MS = 31_000
const LOCAL_HOUSEHOLD_ID = 'local'

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav'
}

function normalizeMime(raw: string): string {
  return raw.split(';', 1)[0].trim().toLowerCase()
}

function parseDataUrl(dataUrl: string): { mimeType: string; buffer: Buffer; base64: string; ext: string } {
  const match = dataUrl.match(/^data:([^,]+);base64,(.+)$/s)
  if (!match) {
    throw new AppError('INVALID_INPUT', 'Invalid media data URL')
  }
  const mimeType = normalizeMime(match[1])
  const ext = MIME_EXT[mimeType]
  if (!ext) {
    throw new AppError('INVALID_INPUT', `Unsupported media format: ${mimeType}`)
  }
  const base64 = match[2].replace(/\s+/g, '')
  const buffer = Buffer.from(base64, 'base64')
  if (buffer.length === 0 || buffer.length > MAX_MEDIA_BYTES) {
    throw new AppError('INVALID_INPUT', 'Media file must be between 1 byte and 1.5 MB')
  }
  return { mimeType, buffer, base64, ext }
}

function rowToDto(row: typeof gratitudeLeaves.$inferSelect): GratitudeLeafDto {
  return {
    id: row.id,
    householdId: row.householdId,
    year: row.year,
    authorMemberId: row.authorMemberId ?? null,
    authorName: row.authorName,
    authorColor: row.authorColor,
    kind: row.kind,
    textBody: row.textBody ?? null,
    caption: row.caption ?? null,
    mediaMime: row.mediaMime ?? null,
    hasMedia: Boolean(row.mediaFile || row.syncStatus === 'remote' && row.mediaMime),
    durationMs: row.durationMs ?? null,
    createdAt: row.createdAt
  }
}

interface RemoteHouseholdsApi {
  households: {
    household_id: string
    display_name: string
    is_self: boolean
    is_public: boolean
    leaf_count: number
  }[]
}

interface RemoteLeafApi {
  id: string
  household_id: string
  year: number
  author_member_id: string | null
  author_name: string
  author_color: string
  kind: 'text' | 'drawing' | 'voice'
  text_body: string | null
  caption: string | null
  media_mime: string | null
  has_media: boolean
  duration_ms: number | null
  created_at: string
}

interface RemoteTreeApi {
  household_id: string
  display_name: string
  year: number
  is_self: boolean
  years: number[]
  leaves: RemoteLeafApi[]
}

export function createGratitudeService(deps: {
  db: AppDb
  familyHub: FamilyHubService
  settings: SettingsService
  mediaDir: string
  deviceTz: () => string
  fetchFn?: typeof fetch
}) {
  const { db, familyHub, settings, mediaDir, deviceTz } = deps
  const fetchFn = deps.fetchFn ?? fetch

  function currentYear(): number {
    return DateTime.now().setZone(deviceTz()).year
  }

  function ensureMediaDir(): void {
    mkdirSync(mediaDir, { recursive: true })
  }

  function mediaPathFor(fileName: string): string {
    const root = resolve(mediaDir)
    const full = resolve(join(root, fileName))
    if (!full.startsWith(root + sep)) {
      throw new AppError('INVALID_INPUT', 'Invalid media file path')
    }
    return full
  }

  function safeUnlink(fileName: string | null): void {
    if (!fileName) return
    try {
      const full = mediaPathFor(fileName)
      if (existsSync(full)) unlinkSync(full)
    } catch {
      // ignore missing/corrupt file cleanup errors
    }
  }

  function localLeafCount(year: number): number {
    return db
      .select({ id: gratitudeLeaves.id })
      .from(gratitudeLeaves)
      .where(
        and(
          eq(gratitudeLeaves.householdId, LOCAL_HOUSEHOLD_ID),
          eq(gratitudeLeaves.year, year),
          isNull(gratitudeLeaves.deletedAt)
        )
      )
      .all().length
  }

  function localDisplayName(): string {
    return familyHub.getStatus().displayName?.trim() || 'Our Family'
  }

  function getLocalYears(): number[] {
    const rows = db
      .select({ year: gratitudeLeaves.year })
      .from(gratitudeLeaves)
      .where(and(eq(gratitudeLeaves.householdId, LOCAL_HOUSEHOLD_ID), isNull(gratitudeLeaves.deletedAt)))
      .all()
    const set = new Set<number>([currentYear()])
    for (const r of rows) set.add(r.year)
    return Array.from(set).sort((a, b) => b - a)
  }

  function readCachedRemoteHouseholds(): GratitudeHouseholdDto[] {
    return db
      .select()
      .from(gratitudeRemoteHouseholds)
      .where(eq(gratitudeRemoteHouseholds.isSelf, false))
      .all()
      .map((r) => ({
        householdId: r.householdId,
        displayName: r.displayName,
        isSelf: false,
        leafCount: r.leafCount
      }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName))
  }

  async function refreshRemoteHouseholds(year: number): Promise<boolean> {
    if (!familyHub.getCredentials()) return false
    const api = await familyHub.request<RemoteHouseholdsApi>(`/api/v1/gratitude/households?year=${year}`)
    const now = new Date().toISOString()
    const before = readCachedRemoteHouseholds()

    db.transaction((tx) => {
      tx.delete(gratitudeRemoteHouseholds).run()
      for (const hh of api.households) {
        tx.insert(gratitudeRemoteHouseholds)
          .values({
            householdId: hh.household_id,
            displayName: hh.display_name,
            isSelf: hh.is_self,
            leafCount: hh.leaf_count,
            syncedAt: now
          })
          .run()
      }
    })

    const after = readCachedRemoteHouseholds()
    return JSON.stringify(before) !== JSON.stringify(after)
  }

  async function listHouseholds(year: number): Promise<GratitudeHouseholdDto[]> {
    const own: GratitudeHouseholdDto = {
      householdId: LOCAL_HOUSEHOLD_ID,
      displayName: localDisplayName(),
      isSelf: true,
      leafCount: localLeafCount(year)
    }

    if (!familyHub.getCredentials()) {
      return [own]
    }

    try {
      await refreshRemoteHouseholds(year)
      familyHub.markSyncResult(true)
    } catch (err) {
      familyHub.markSyncResult(false, err instanceof Error ? err.message : 'Gratitude sync failed')
    }

    return [own, ...readCachedRemoteHouseholds()]
  }

  async function getTree(input: { householdId?: string | null; year: number }): Promise<GratitudeTreeDto> {
    const targetId = input.householdId?.trim() || LOCAL_HOUSEHOLD_ID
    const creds = familyHub.getCredentials()
    const isLocal = targetId === LOCAL_HOUSEHOLD_ID || (creds?.householdId && targetId === creds.householdId)

    if (isLocal) {
      const rows = db
        .select()
        .from(gratitudeLeaves)
        .where(
          and(
            eq(gratitudeLeaves.householdId, LOCAL_HOUSEHOLD_ID),
            eq(gratitudeLeaves.year, input.year),
            isNull(gratitudeLeaves.deletedAt)
          )
        )
        .orderBy(asc(gratitudeLeaves.createdAt))
        .all()
      const years = Array.from(new Set([...getLocalYears(), input.year])).sort((a, b) => b - a)
      return {
        householdId: LOCAL_HOUSEHOLD_ID,
        displayName: localDisplayName(),
        year: input.year,
        isSelf: true,
        years,
        leaves: rows.map(rowToDto)
      }
    }

    // Remote extended-family tree (read-only)
    try {
      const api = await familyHub.request<RemoteTreeApi>(
        `/api/v1/gratitude/trees/${encodeURIComponent(targetId)}?year=${input.year}`
      )
      db.transaction((tx) => {
        const existing = tx
          .select()
          .from(gratitudeLeaves)
          .where(and(eq(gratitudeLeaves.householdId, targetId), eq(gratitudeLeaves.year, input.year)))
          .all()
        const existingById = new Map(existing.map((r) => [r.id, r]))
        const incomingIds = new Set(api.leaves.map((l) => l.id))

        for (const leaf of api.leaves) {
          const prev = existingById.get(leaf.id)
          if (prev) {
            tx.update(gratitudeLeaves)
              .set({
                authorName: leaf.author_name,
                authorColor: leaf.author_color,
                textBody: leaf.text_body,
                caption: leaf.caption,
                mediaMime: leaf.media_mime,
                durationMs: leaf.duration_ms,
                deletedAt: null,
                syncStatus: 'remote'
              })
              .where(eq(gratitudeLeaves.id, leaf.id))
              .run()
          } else {
            tx.insert(gratitudeLeaves)
              .values({
                id: leaf.id,
                householdId: targetId,
                year: leaf.year,
                authorMemberId: leaf.author_member_id,
                authorName: leaf.author_name,
                authorColor: leaf.author_color,
                kind: leaf.kind,
                textBody: leaf.text_body,
                caption: leaf.caption,
                mediaFile: null,
                mediaMime: leaf.media_mime,
                durationMs: leaf.duration_ms,
                createdAt: leaf.created_at,
                deletedAt: null,
                syncStatus: 'remote'
              })
              .run()
          }
        }

        // Remove stale cached leaves deleted remotely
        for (const old of existing) {
          if (!incomingIds.has(old.id)) {
            safeUnlink(old.mediaFile)
            tx.delete(gratitudeLeaves).where(eq(gratitudeLeaves.id, old.id)).run()
          }
        }
      })

      const cached = db
        .select()
        .from(gratitudeLeaves)
        .where(
          and(
            eq(gratitudeLeaves.householdId, targetId),
            eq(gratitudeLeaves.year, input.year),
            isNull(gratitudeLeaves.deletedAt)
          )
        )
        .orderBy(asc(gratitudeLeaves.createdAt))
        .all()

      familyHub.markSyncResult(true)
      return {
        householdId: api.household_id,
        displayName: api.display_name,
        year: api.year,
        isSelf: false,
        years: api.years,
        leaves: cached.map(rowToDto)
      }
    } catch (err) {
      familyHub.markSyncResult(false, err instanceof Error ? err.message : 'Unable to fetch remote tree')
      const cached = db
        .select()
        .from(gratitudeLeaves)
        .where(
          and(
            eq(gratitudeLeaves.householdId, targetId),
            eq(gratitudeLeaves.year, input.year),
            isNull(gratitudeLeaves.deletedAt)
          )
        )
        .orderBy(asc(gratitudeLeaves.createdAt))
        .all()
      const hh = db
        .select()
        .from(gratitudeRemoteHouseholds)
        .where(eq(gratitudeRemoteHouseholds.householdId, targetId))
        .all()[0]
      if (cached.length > 0 || hh) {
        return {
          householdId: targetId,
          displayName: hh?.displayName ?? 'Family Tree',
          year: input.year,
          isSelf: false,
          years: Array.from(new Set([currentYear(), input.year])).sort((a, b) => b - a),
          leaves: cached.map(rowToDto),
          offline: true
        }
      }
      throw err
    }
  }

  async function pushLeaf(row: typeof gratitudeLeaves.$inferSelect): Promise<void> {
    let mediaBase64: string | null = null
    if (row.mediaFile) {
      const full = mediaPathFor(row.mediaFile)
      if (!existsSync(full)) return
      mediaBase64 = readFileSync(full).toString('base64')
    }
    await familyHub.request('/api/v1/gratitude/leaves', {
      method: 'POST',
      body: JSON.stringify({
        id: row.id,
        year: row.year,
        author_member_id: row.authorMemberId,
        author_name: row.authorName,
        author_color: row.authorColor,
        kind: row.kind,
        text_body: row.textBody,
        caption: row.caption,
        media_base64: mediaBase64,
        media_mime: row.mediaMime,
        duration_ms: row.durationMs,
        created_at: row.createdAt
      })
    })
    db.update(gratitudeLeaves).set({ syncStatus: 'synced' }).where(eq(gratitudeLeaves.id, row.id)).run()
  }

  async function createLeaf(input: GratitudeCreateInput): Promise<GratitudeLeafDto> {
    const authorName = input.authorName.trim()
    if (!authorName) throw new AppError('INVALID_INPUT', 'Author name is required')

    const textBody = input.textBody?.trim() || null
    const caption = input.caption?.trim() || null

    if (input.kind === 'text' && !textBody) {
      throw new AppError('INVALID_INPUT', 'Please write a gratitude message')
    }
    if ((input.kind === 'drawing' || input.kind === 'voice') && !input.mediaDataUrl) {
      throw new AppError('INVALID_INPUT', 'Drawing or voice recording is required')
    }
    if (input.kind === 'voice' && (input.durationMs ?? 0) > MAX_VOICE_DURATION_MS) {
      throw new AppError('INVALID_INPUT', 'Voice recordings are capped at 30 seconds')
    }

    const id = uuidv7()
    let mediaFile: string | null = null
    let mediaMime: string | null = null

    if ((input.kind === 'drawing' || input.kind === 'voice') && input.mediaDataUrl) {
      const parsed = parseDataUrl(input.mediaDataUrl)
      ensureMediaDir()
      mediaFile = `${id}.${parsed.ext}`
      writeFileSync(mediaPathFor(mediaFile), parsed.buffer)
      mediaMime = parsed.mimeType
    }

    const row: typeof gratitudeLeaves.$inferInsert = {
      id,
      householdId: LOCAL_HOUSEHOLD_ID,
      year: input.year,
      authorMemberId: input.authorMemberId ?? null,
      authorName,
      authorColor: input.authorColor,
      kind: input.kind,
      textBody: input.kind === 'text' ? textBody : null,
      caption: input.kind !== 'text' ? caption : null,
      mediaFile,
      mediaMime,
      durationMs: input.kind === 'voice' ? (input.durationMs ?? null) : null,
      createdAt: new Date().toISOString(),
      deletedAt: null,
      syncStatus: 'pending'
    }

    db.insert(gratitudeLeaves).values(row).run()
    const [inserted] = db.select().from(gratitudeLeaves).where(eq(gratitudeLeaves.id, id)).all()

    if (familyHub.getCredentials() && settings.getAll().gratitude.shareWithFamily) {
      try {
        await pushLeaf(inserted)
        familyHub.markSyncResult(true)
      } catch (err) {
        // Keep locally with syncStatus='pending' so the sync loop retries
        familyHub.markSyncResult(false, err instanceof Error ? err.message : 'Unable to upload leaf')
      }
    }

    const [latest] = db.select().from(gratitudeLeaves).where(eq(gratitudeLeaves.id, id)).all()
    return rowToDto(latest)
  }

  async function deleteLeaf(id: string): Promise<void> {
    const [row] = db.select().from(gratitudeLeaves).where(eq(gratitudeLeaves.id, id)).all()
    if (!row) throw new AppError('NOT_FOUND', 'Leaf not found')
    if (row.householdId !== LOCAL_HOUSEHOLD_ID) {
      throw new AppError('FORBIDDEN', 'Only your own household leaves can be deleted')
    }

    safeUnlink(row.mediaFile)
    const now = new Date().toISOString()
    db.update(gratitudeLeaves)
      .set({ deletedAt: now, mediaFile: null, syncStatus: 'pending_delete' })
      .where(eq(gratitudeLeaves.id, id))
      .run()

    if (familyHub.getCredentials()) {
      try {
        const creds = familyHub.getCredentials()!
        const res = await fetchFn(`${creds.serverUrl}/api/v1/gratitude/leaves/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${creds.token}` }
        })
        if (res.ok || res.status === 404) {
          db.delete(gratitudeLeaves).where(eq(gratitudeLeaves.id, id)).run()
          familyHub.markSyncResult(true)
        }
      } catch (err) {
        familyHub.markSyncResult(false, err instanceof Error ? err.message : 'Delete sync pending')
      }
    }
  }

  async function getMedia(leafId: string): Promise<{ mimeType: string; dataUrl: string }> {
    const [row] = db.select().from(gratitudeLeaves).where(eq(gratitudeLeaves.id, leafId)).all()
    if (!row || row.deletedAt) throw new AppError('NOT_FOUND', 'Media not found')

    if (row.mediaFile) {
      const full = mediaPathFor(row.mediaFile)
      if (existsSync(full)) {
        const buf = readFileSync(full)
        const mimeType = row.mediaMime || 'application/octet-stream'
        return { mimeType, dataUrl: `data:${mimeType};base64,${buf.toString('base64')}` }
      }
    }

    const creds = familyHub.getCredentials()
    if (!creds) throw new AppError('NOT_FOUND', 'Media file unavailable offline')

    let res: Response
    try {
      res = await fetchFn(`${creds.serverUrl}/api/v1/gratitude/leaves/${encodeURIComponent(leafId)}/media`, {
        headers: { Authorization: `Bearer ${creds.token}` }
      })
    } catch (err) {
      throw new AppError('NETWORK', err instanceof Error ? err.message : 'Unable to download media')
    }
    if (!res.ok) {
      throw new AppError(res.status === 403 ? 'FORBIDDEN' : 'NOT_FOUND', 'Could not load media')
    }

    const mimeType = normalizeMime(res.headers.get('content-type') || row.mediaMime || 'application/octet-stream')
    const ext = MIME_EXT[mimeType] ?? 'bin'
    const buffer = Buffer.from(await res.arrayBuffer())
    ensureMediaDir()
    const fileName = `${leafId}.${ext}`
    writeFileSync(mediaPathFor(fileName), buffer)
    db.update(gratitudeLeaves).set({ mediaFile: fileName, mediaMime: mimeType }).where(eq(gratitudeLeaves.id, leafId)).run()
    return { mimeType, dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}` }
  }

  async function syncPrivacy(shareWithFamily: boolean): Promise<void> {
    if (!familyHub.getCredentials()) return
    await familyHub.request('/api/v1/gratitude/privacy', {
      method: 'PUT',
      body: JSON.stringify({ public: shareWithFamily })
    })
  }

  async function sync(): Promise<boolean> {
    const creds = familyHub.getCredentials()
    if (!creds) return false
    let changed = false

    const sharing = settings.getAll().gratitude.shareWithFamily
    await syncPrivacy(sharing)

    // 1. Push pending deletes
    const pendingDeletes = db
      .select()
      .from(gratitudeLeaves)
      .where(eq(gratitudeLeaves.syncStatus, 'pending_delete'))
      .all()
    for (const row of pendingDeletes) {
      try {
        const res = await fetchFn(`${creds.serverUrl}/api/v1/gratitude/leaves/${encodeURIComponent(row.id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${creds.token}` }
        })
        if (res.ok || res.status === 404) {
          db.delete(gratitudeLeaves).where(eq(gratitudeLeaves.id, row.id)).run()
          changed = true
        }
      } catch {
        // retry on next tick
      }
    }

    // 2. Push pending local leaves when sharing is enabled
    if (sharing) {
      const pending = db
        .select()
        .from(gratitudeLeaves)
        .where(
          and(
            eq(gratitudeLeaves.householdId, LOCAL_HOUSEHOLD_ID),
            eq(gratitudeLeaves.syncStatus, 'pending'),
            isNull(gratitudeLeaves.deletedAt)
          )
        )
        .all()
      for (const row of pending) {
        try {
          await pushLeaf(row)
          changed = true
        } catch {
          // retry on next tick
        }
      }
    }

    // 3. Refresh remote sibling household list
    try {
      const hhChanged = await refreshRemoteHouseholds(currentYear())
      changed = changed || hhChanged
      familyHub.markSyncResult(true)
    } catch (err) {
      familyHub.markSyncResult(false, err instanceof Error ? err.message : 'Gratitude sync failed')
    }

    return changed
  }

  return {
    listHouseholds,
    getTree,
    createLeaf,
    deleteLeaf,
    getMedia,
    syncPrivacy,
    sync
  }
}

export type GratitudeService = ReturnType<typeof createGratitudeService>

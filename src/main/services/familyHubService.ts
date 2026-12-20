import { safeStorage } from 'electron'
import type { AppDb } from '../db/client'
import { templeGoalCache } from '../db/schema'
import type { SettingsService } from './settingsService'
import type { FamilyHubStatusDto } from '@shared/types'
import { AppError } from './errors'

const KEY_SERVER_URL = 'familyHub.serverUrl'
const KEY_TOKEN_ENC = 'familyHub.tokenEnc'
const KEY_GROUP_NAME = 'familyHub.groupName'
const KEY_HOUSEHOLD_ID = 'familyHub.householdId'
const KEY_DISPLAY_NAME = 'familyHub.displayName'

export const DEFAULT_FAMILY_HUB_URL = ''

export interface SecretCodec {
  encrypt(plain: string): Buffer
  decrypt(buf: Buffer): string
}

const defaultCodec: SecretCodec = {
  encrypt(plain: string): Buffer {
    try {
      if (safeStorage?.isEncryptionAvailable()) return safeStorage.encryptString(plain)
    } catch {
      // fall through to plaintext fallback (matches mealSync.ts on Linux without keyring)
    }
    return Buffer.from(`plain:${plain}`, 'utf8')
  },
  decrypt(buf: Buffer): string {
    const asString = buf.toString('utf8')
    if (asString.startsWith('plain:')) return asString.slice(6)
    return safeStorage.decryptString(buf)
  }
}

export interface FamilyHubCredentials {
  serverUrl: string
  token: string
  householdId: string | null
  groupName: string | null
  displayName: string | null
}

export function normalizeServerUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '')
}

interface JoinApiResponse {
  household_id: string
  group_id: string
  group_name: string
  display_name: string
  token: string
}

interface ProfileApiResponse {
  household_id: string
  group_id: string
  group_name: string
  display_name: string
}

export function createFamilyHubService(deps: {
  db: AppDb
  settings: SettingsService
  fetchFn?: typeof fetch
  codec?: SecretCodec
}) {
  const { db, settings } = deps
  const fetchFn = deps.fetchFn ?? fetch
  const codec = deps.codec ?? defaultCodec

  let lastSyncedAt: string | null = null
  let lastError: string | null = null

  function getSecret(key: string): string | null {
    const b64 = settings.getRaw(key)
    if (!b64) return null
    try {
      return codec.decrypt(Buffer.from(b64, 'base64'))
    } catch {
      settings.deleteRaw(key)
      return null
    }
  }

  function getCredentials(): FamilyHubCredentials | null {
    const token = getSecret(KEY_TOKEN_ENC)
    if (!token) return null
    const serverUrl = settings.getRaw(KEY_SERVER_URL) || DEFAULT_FAMILY_HUB_URL
    if (!serverUrl) return null
    return {
      serverUrl: normalizeServerUrl(serverUrl),
      token,
      householdId: settings.getRaw(KEY_HOUSEHOLD_ID),
      groupName: settings.getRaw(KEY_GROUP_NAME),
      displayName: settings.getRaw(KEY_DISPLAY_NAME)
    }
  }

  function getStatus(): FamilyHubStatusDto {
    const creds = getCredentials()
    const serverUrl = settings.getRaw(KEY_SERVER_URL) || DEFAULT_FAMILY_HUB_URL
    return {
      connected: creds !== null,
      serverUrl,
      groupName: creds?.groupName ?? null,
      householdId: creds?.householdId ?? null,
      displayName: creds?.displayName ?? null,
      lastSyncedAt,
      lastError
    }
  }

  function markSyncResult(ok: boolean, error?: string | null): void {
    if (ok) {
      lastSyncedAt = new Date().toISOString()
      lastError = null
    } else {
      lastError = error ?? 'Sync failed'
    }
  }

  function clearTempleCache(): void {
    db.delete(templeGoalCache).run()
  }

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const creds = getCredentials()
    if (!creds) {
      throw new AppError('UNAUTHORIZED', 'Connect to Family Hub in Settings first')
    }
    const url = `${creds.serverUrl}${path}`
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${creds.token}`)
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }

    let res: Response
    try {
      res = await fetchFn(url, { ...init, headers })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Family Hub server'
      throw new AppError('NETWORK', msg)
    }

    if (!res.ok) {
      let detail = `Family Hub error (${res.status})`
      try {
        const body = (await res.json()) as { detail?: string }
        if (typeof body?.detail === 'string' && body.detail.trim()) detail = body.detail
      } catch {
        // non-JSON error body
      }
      if (res.status === 401) throw new AppError('UNAUTHORIZED', detail)
      if (res.status === 404) throw new AppError('NOT_FOUND', detail)
      if (res.status === 409) throw new AppError('CONFLICT', detail)
      throw new AppError('REMOTE_ERROR', detail)
    }

    return (await res.json()) as T
  }

  async function join(input: {
    serverUrl: string
    inviteCode: string
    displayName: string
  }): Promise<FamilyHubStatusDto> {
    const serverUrl = normalizeServerUrl(input.serverUrl)
    const inviteCode = input.inviteCode.trim()
    const displayName = input.displayName.trim()
    if (!inviteCode || !displayName) {
      throw new AppError('INVALID_INPUT', 'Invite code and household display name are required')
    }

    let res: Response
    try {
      res = await fetchFn(`${serverUrl}/api/v1/auth/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invite_code: inviteCode, display_name: displayName })
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach Family Hub server'
      throw new AppError('NETWORK', msg)
    }

    if (!res.ok) {
      let detail = `Could not join group (${res.status})`
      try {
        const body = (await res.json()) as { detail?: string }
        if (typeof body?.detail === 'string' && body.detail.trim()) detail = body.detail
      } catch {
        // ignore
      }
      throw new AppError(res.status === 404 ? 'NOT_FOUND' : 'UNAUTHORIZED', detail)
    }

    const json = (await res.json()) as JoinApiResponse
    settings.setRaw(KEY_SERVER_URL, serverUrl)
    settings.setRaw(KEY_TOKEN_ENC, codec.encrypt(json.token).toString('base64'))
    settings.setRaw(KEY_GROUP_NAME, json.group_name)
    settings.setRaw(KEY_HOUSEHOLD_ID, json.household_id)
    settings.setRaw(KEY_DISPLAY_NAME, json.display_name)
    clearTempleCache()
    lastError = null
    lastSyncedAt = new Date().toISOString()
    return getStatus()
  }

  async function updateDisplayName(displayName: string): Promise<FamilyHubStatusDto> {
    const trimmed = displayName.trim()
    if (!trimmed) throw new AppError('INVALID_INPUT', 'Household display name is required')
    const json = await request<ProfileApiResponse>('/api/v1/auth/me', {
      method: 'PATCH',
      body: JSON.stringify({ display_name: trimmed })
    })
    settings.setRaw(KEY_DISPLAY_NAME, json.display_name)
    settings.setRaw(KEY_GROUP_NAME, json.group_name)
    markSyncResult(true)
    return getStatus()
  }

  function disconnect(): void {
    settings.deleteRaw(KEY_TOKEN_ENC)
    settings.deleteRaw(KEY_GROUP_NAME)
    settings.deleteRaw(KEY_HOUSEHOLD_ID)
    settings.deleteRaw(KEY_DISPLAY_NAME)
    clearTempleCache()
    lastSyncedAt = null
    lastError = null
  }

  return {
    getStatus,
    getCredentials,
    request,
    join,
    updateDisplayName,
    disconnect,
    markSyncResult
  }
}

export type FamilyHubService = ReturnType<typeof createFamilyHubService>

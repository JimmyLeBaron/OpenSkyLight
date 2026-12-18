import { safeStorage } from 'electron'
import { and, eq, gte, lte } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { mealSlots } from '../db/schema'
import type { SettingsService } from '../services/settingsService'
import type { MealSlotKind } from '@shared/types'
import { MEAL_SLOTS } from '@shared/types'
import { uuidv7 } from '@shared/uuid'
import { AppError } from '../services/errors'

const KEY_MEALIE_TOKEN = 'meals.mealieTokenEnc'
const KEY_PAPRIKA_EMAIL = 'meals.paprikaEmail'
const KEY_PAPRIKA_TOKEN = 'meals.paprikaTokenEnc'

const PAPRIKA_LOGIN_URLS = [
  'https://www.paprikaapp.com/api/v2/account/login',
  'https://www.paprikaapp.com/api/v1/sync/login/'
]
const PAPRIKA_MEALS_URL = 'https://www.paprikaapp.com/api/v2/sync/meals/'
const PAPRIKA_USER_AGENT = 'Paprika Recipe Manager 3/3.0.0'

const PAPRIKA_TYPE_TO_SLOT: Record<number, MealSlotKind> = {
  0: 'breakfast',
  1: 'lunch',
  2: 'dinner',
  3: 'snack'
}

function encryptSecret(plain: string): Buffer {
  if (safeStorage.isEncryptionAvailable()) return safeStorage.encryptString(plain)
  return Buffer.from(`plain:${plain}`, 'utf8')
}

function decryptSecret(buf: Buffer): string {
  const asString = buf.toString('utf8')
  if (asString.startsWith('plain:')) return asString.slice(6)
  return safeStorage.decryptString(buf)
}

export function createMealSync(deps: { db: AppDb; settings: SettingsService; deviceTz: () => string }) {
  const { db, settings } = deps
  let lastSyncedAt: string | null = null
  let lastError: string | null = null

  function getSecret(key: string): string | null {
    const b64 = settings.getRaw(key)
    if (!b64) return null
    try {
      return decryptSecret(Buffer.from(b64, 'base64'))
    } catch {
      settings.deleteRaw(key)
      return null
    }
  }

  function setMealieToken(token: string | null): void {
    const trimmed = token?.trim() ?? ''
    if (!trimmed) {
      settings.deleteRaw(KEY_MEALIE_TOKEN)
    } else {
      settings.setRaw(KEY_MEALIE_TOKEN, encryptSecret(trimmed).toString('base64'))
    }
    lastError = null
  }

  async function connectPaprika(input: { email: string; password: string }): Promise<{ email: string }> {
    const email = input.email.trim()
    const password = input.password
    if (!email || !password) {
      throw new AppError('INVALID_INPUT', 'Paprika email and password are required')
    }

    let token: string | null = null
    let lastMsg = 'Paprika sign-in failed'

    for (const url of PAPRIKA_LOGIN_URLS) {
      try {
        const body = new URLSearchParams({ email, password })
        const res = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': PAPRIKA_USER_AGENT
          },
          body: body.toString()
        })
        const json = (await res.json()) as { result?: { token?: string }; error?: { message?: string } }
        if (res.ok && json?.result?.token) {
          token = json.result.token
          break
        }
        if (json?.error?.message) lastMsg = json.error.message
      } catch (err) {
        lastMsg = err instanceof Error ? err.message : lastMsg
      }
    }

    if (!token) {
      throw new AppError('UNAUTHORIZED', lastMsg)
    }

    settings.setRaw(KEY_PAPRIKA_EMAIL, email)
    settings.setRaw(KEY_PAPRIKA_TOKEN, encryptSecret(token).toString('base64'))
    lastError = null
    return { email }
  }

  function disconnectPaprika(): void {
    settings.deleteRaw(KEY_PAPRIKA_EMAIL)
    settings.deleteRaw(KEY_PAPRIKA_TOKEN)
    lastError = null
  }

  function getStatus() {
    const s = settings.getAll()
    return {
      recipesMode: s.recipesMode,
      mealieConfigured: getSecret(KEY_MEALIE_TOKEN) !== null,
      paprikaEmail: settings.getRaw(KEY_PAPRIKA_EMAIL),
      lastSyncedAt,
      lastError
    }
  }

  function applyMealRange(
    start: string,
    end: string,
    incoming: Map<string, string[]>
  ): boolean {
    let changed = false
    db.transaction((tx) => {
      const existing = tx
        .select()
        .from(mealSlots)
        .where(and(gte(mealSlots.date, start), lte(mealSlots.date, end)))
        .all()
      const byKey = new Map(existing.map((r) => [`${r.date}|${r.slot}`, r]))
      const seen = new Set<string>()

      for (const [key, names] of incoming.entries()) {
        seen.add(key)
        const text = names.join(', ')
        const row = byKey.get(key)
        if (row) {
          if (row.freeText !== text) {
            tx.update(mealSlots).set({ freeText: text }).where(eq(mealSlots.id, row.id)).run()
            changed = true
          }
        } else {
          const [date, slot] = key.split('|') as [string, MealSlotKind]
          tx.insert(mealSlots).values({ id: uuidv7(), date, slot, freeText: text }).run()
          changed = true
        }
      }

      for (const row of existing) {
        const key = `${row.date}|${row.slot}`
        if (!seen.has(key)) {
          tx.delete(mealSlots).where(eq(mealSlots.id, row.id)).run()
          changed = true
        }
      }
    })
    return changed
  }

  async function pullMealie(): Promise<boolean> {
    const token = getSecret(KEY_MEALIE_TOKEN)
    if (!token) return false

    const baseUrl = settings.getAll().mealieUrl.replace(/\/+$/, '')
    const now = DateTime.now().setZone(deps.deviceTz())
    const start = now.minus({ days: 7 }).toISODate()!
    const end = now.plus({ days: 30 }).toISODate()!

    const res = await fetch(
      `${baseUrl}/api/households/mealplans?start_date=${start}&end_date=${end}&perPage=200`,
      { headers: { Authorization: `Bearer ${token}` } }
    )
    if (!res.ok) throw new Error(`Mealie API returned HTTP ${res.status}`)

    const json = (await res.json()) as {
      items?: { date?: string; entryType?: string; title?: string | null; recipe?: { name?: string | null } | null }[]
    }
    const items = Array.isArray(json.items) ? json.items : []
    const grouped = new Map<string, string[]>()

    for (const item of items) {
      const date = item.date?.slice(0, 10)
      const slot = item.entryType?.toLowerCase() as MealSlotKind
      const title = (item.recipe?.name || item.title || '').trim()
      if (!date || !MEAL_SLOTS.includes(slot) || !title) continue
      const key = `${date}|${slot}`
      const arr = grouped.get(key) ?? []
      arr.push(title)
      grouped.set(key, arr)
    }

    const changed = applyMealRange(start, end, grouped)
    lastSyncedAt = DateTime.utc().toISO()!
    lastError = null
    return changed
  }

  async function pullPaprika(): Promise<boolean> {
    const token = getSecret(KEY_PAPRIKA_TOKEN)
    if (!token) return false

    const res = await fetch(PAPRIKA_MEALS_URL, {
      headers: {
        Authorization: `Bearer ${token}`,
        'User-Agent': PAPRIKA_USER_AGENT
      }
    })
    if (res.status === 401) {
      throw new Error('Paprika sign-in expired — reconnect in Settings')
    }
    if (!res.ok) throw new Error(`Paprika API returned HTTP ${res.status}`)

    const json = (await res.json()) as {
      result?: { date?: string; type?: number; name?: string | null }[]
    }
    const items = Array.isArray(json.result) ? json.result : []

    const now = DateTime.now().setZone(deps.deviceTz())
    const start = now.minus({ days: 7 }).toISODate()!
    const end = now.plus({ days: 30 }).toISODate()!
    const grouped = new Map<string, string[]>()

    for (const item of items) {
      const date = item.date?.slice(0, 10)
      const slot = typeof item.type === 'number' ? PAPRIKA_TYPE_TO_SLOT[item.type] : undefined
      const name = (item.name || '').trim()
      if (!date || date < start || date > end || !slot || !name) continue
      const key = `${date}|${slot}`
      const arr = grouped.get(key) ?? []
      arr.push(name)
      grouped.set(key, arr)
    }

    const changed = applyMealRange(start, end, grouped)
    lastSyncedAt = DateTime.utc().toISO()!
    lastError = null
    return changed
  }

  async function pullActive(): Promise<boolean> {
    const mode = settings.getAll().recipesMode
    try {
      if (mode === 'paprika') return await pullPaprika()
      if (mode === 'mealie') return await pullMealie()
      return false
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Meal sync failed'
      return false
    }
  }

  return {
    setMealieToken,
    connectPaprika,
    disconnectPaprika,
    getStatus,
    pullActive
  }
}

export type MealSync = ReturnType<typeof createMealSync>

import { and, desc, eq, gte, lte } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { AppDb } from '../db/client'
import { mealieDinnerCompletions, mealieDinnerReschedules } from '../db/schema'
import type { SettingsService } from './settingsService'
import { AppError } from './errors'
import { uuidv7 } from '@shared/uuid'
import type {
  MealieDinnerDashboardDto,
  MealieDinnerItemDto,
  MealieHistoryItemDto,
  MealieMovePreviewDto,
  MealieMoveResultDto
} from '@shared/types'

interface MealieTagRaw {
  name?: string | null
}

interface MealieRecipeRaw {
  id?: string | null
  name?: string | null
  slug?: string | null
  image?: string | null
  recipeServings?: number | string | null
  recipeYield?: string | null
  recipeYieldQuantity?: number | string | null
  prepTime?: string | null
  cookTime?: string | null
  performTime?: string | null
  totalTime?: string | null
  tags?: (MealieTagRaw | string)[] | null
}

interface MealiePlanEntryRaw {
  id: number
  date?: string | null
  entryType?: string | null
  title?: string | null
  text?: string | null
  recipeId?: string | null
  groupId?: string | null
  userId?: string | null
  recipe?: MealieRecipeRaw | null
}

const REQUEST_TIMEOUT_MS = 10_000
const PHOTO_CACHE_MAX = 60
const PHOTO_CACHE_TTL_MS = 30 * 60_000
const MAX_OPEN_DATE_CHIPS = 8

function isDinnerEntry(entry: MealiePlanEntryRaw): boolean {
  const et = entry.entryType?.trim().toLowerCase()
  return !et || et === 'dinner'
}

function cleanStr(val: unknown): string | null {
  if (val === null || val === undefined) return null
  const s = String(val).trim()
  return s ? s : null
}

function formatServings(recipe: MealieRecipeRaw | null | undefined): string | null {
  if (!recipe) return null
  const y = cleanStr(recipe.recipeYield)
  if (y) return y
  const servings = Number(recipe.recipeServings)
  if (Number.isFinite(servings) && servings > 0) {
    return `${servings} ${servings === 1 ? 'serving' : 'servings'}`
  }
  const qty = Number(recipe.recipeYieldQuantity)
  if (Number.isFinite(qty) && qty > 0) return `${qty}`
  return null
}

function extractTags(recipe: MealieRecipeRaw | null | undefined): string[] {
  if (!recipe || !Array.isArray(recipe.tags)) return []
  const out: string[] = []
  for (const t of recipe.tags) {
    const name = typeof t === 'string' ? t.trim() : t?.name?.trim()
    if (name) out.push(name)
  }
  return out
}

function buildRecipeUrl(baseUrl: string, slug: string | null): string {
  if (slug) return `${baseUrl}/g/home/r/${encodeURIComponent(slug)}`
  return `${baseUrl}/household/mealplan/planner`
}

export function createMealieDinnerService(deps: {
  db: AppDb
  settings: Pick<SettingsService, 'getAll'>
  getMealieToken: () => string | null
  deviceTz: () => string
  onMutated?: () => Promise<void> | void
  fetchFn?: typeof fetch
  nowFn?: () => DateTime
}) {
  const { db, settings, getMealieToken, deviceTz, onMutated } = deps
  const fetchFn = deps.fetchFn ?? fetch
  const nowFn = deps.nowFn ?? (() => DateTime.now().setZone(deviceTz()))

  const photoCache = new Map<string, { dataUrl: string | null; expiresAt: number }>()
  let lastDashboardCache: { key: string; dto: MealieDinnerDashboardDto } | null = null
  let moveChain: Promise<unknown> = Promise.resolve()

  function getConfig(): { baseUrl: string; token: string } | null {
    const baseUrl = (settings.getAll().mealieUrl ?? '').trim().replace(/\/+$/, '')
    const token = getMealieToken()?.trim() ?? ''
    if (!baseUrl || !token) return null
    return { baseUrl, token }
  }

  async function mealieFetch(url: string, token: string, init: RequestInit = {}): Promise<Response> {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS)
    try {
      const headers = new Headers(init.headers)
      headers.set('Authorization', `Bearer ${token}`)
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json')
      }
      return await fetchFn(url, { ...init, headers, signal: ctrl.signal })
    } finally {
      clearTimeout(timer)
    }
  }

  async function mealieJson<T>(baseUrl: string, token: string, path: string, init: RequestInit = {}): Promise<T> {
    const res = await mealieFetch(`${baseUrl}${path}`, token, {
      ...init,
      headers: { Accept: 'application/json', ...(init.headers as Record<string, string> | undefined) }
    })
    if (res.status === 401 || res.status === 403) {
      throw new AppError('UNAUTHORIZED', 'Mealie authentication failed — verify your API token in Settings')
    }
    if (res.status === 404) {
      throw new AppError('NOT_FOUND', `Mealie resource not found (${path})`)
    }
    if (!res.ok) {
      throw new AppError('REMOTE_ERROR', `Mealie API returned HTTP ${res.status}`)
    }
    if (res.status === 204) return undefined as T
    return (await res.json()) as T
  }

  function applyCompletionState(items: MealieDinnerItemDto[], start: string, end: string): MealieDinnerItemDto[] {
    const rows = db
      .select()
      .from(mealieDinnerCompletions)
      .where(and(gte(mealieDinnerCompletions.planDate, start), lte(mealieDinnerCompletions.planDate, end)))
      .all()
    const byKey = new Map(rows.map((r) => [`${r.mealPlanId}|${r.planDate}`, r]))
    return items.map((item) => {
      const hit = byKey.get(`${item.mealPlanId}|${item.date}`)
      return hit
        ? { ...item, completed: true, completedAt: hit.completedAt }
        : { ...item, completed: false, completedAt: null }
    })
  }

  function mapEntry(entry: MealiePlanEntryRaw, baseUrl: string): MealieDinnerItemDto | null {
    const date = entry.date?.slice(0, 10)
    if (!date || !Number.isInteger(entry.id) || entry.id <= 0) return null
    const recipe = entry.recipe ?? null
    const recipeId = cleanStr(entry.recipeId) ?? cleanStr(recipe?.id)
    const recipeSlug = cleanStr(recipe?.slug)
    const recipeName = cleanStr(recipe?.name) ?? cleanStr(entry.title) ?? 'Planned Dinner'
    const hasImage = Boolean(recipeId && (recipe?.image || recipe?.id))
    return {
      mealPlanId: entry.id,
      date,
      title: cleanStr(entry.title) ?? '',
      text: cleanStr(entry.text) ?? '',
      recipeId,
      recipeSlug,
      recipeName,
      hasImage,
      servings: formatServings(recipe),
      prepTime: cleanStr(recipe?.prepTime),
      cookTime: cleanStr(recipe?.cookTime) ?? cleanStr(recipe?.performTime),
      totalTime: cleanStr(recipe?.totalTime),
      tags: extractTags(recipe),
      recipeUrl: buildRecipeUrl(baseUrl, recipeSlug),
      completed: false,
      completedAt: null
    }
  }

  async function getDashboard(days = 14): Promise<MealieDinnerDashboardDto> {
    const cfg = getConfig()
    const todayDt = nowFn().startOf('day')
    const today = todayDt.toISODate()!
    const clampedDays = Math.max(1, Math.min(60, Math.round(days)))
    const end = todayDt.plus({ days: clampedDays }).toISODate()!

    if (!cfg) {
      return {
        configured: false,
        mealieUrl: (settings.getAll().mealieUrl ?? '').trim(),
        today,
        tonight: [],
        upcoming: [],
        fetchedAt: null,
        error: null
      }
    }

    const cacheKey = `${cfg.baseUrl}|${today}|${clampedDays}`
    try {
      const json = await mealieJson<{ items?: MealiePlanEntryRaw[] } | MealiePlanEntryRaw[]>(
        cfg.baseUrl,
        cfg.token,
        `/api/households/mealplans?start_date=${today}&end_date=${end}&perPage=150&orderDirection=asc&orderBy=date`
      )
      const rawItems = Array.isArray(json) ? json : Array.isArray(json?.items) ? json.items : []
      const mapped = rawItems
        .filter(isDinnerEntry)
        .map((e) => mapEntry(e, cfg.baseUrl))
        .filter((item): item is MealieDinnerItemDto => item !== null)
      const withCompletions = applyCompletionState(mapped, today, end)
      withCompletions.sort((a, b) => a.date.localeCompare(b.date) || a.mealPlanId - b.mealPlanId)

      const dto: MealieDinnerDashboardDto = {
        configured: true,
        mealieUrl: cfg.baseUrl,
        today,
        tonight: withCompletions.filter((i) => i.date === today),
        upcoming: withCompletions.filter((i) => i.date > today),
        fetchedAt: DateTime.utc().toISO()!,
        stale: false,
        error: null
      }
      lastDashboardCache = { key: cacheKey, dto }
      return dto
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach Mealie'
      if (lastDashboardCache && lastDashboardCache.key === cacheKey) {
        const refreshedTonight = applyCompletionState(lastDashboardCache.dto.tonight, today, end)
        const refreshedUpcoming = applyCompletionState(lastDashboardCache.dto.upcoming, today, end)
        return {
          ...lastDashboardCache.dto,
          tonight: refreshedTonight,
          upcoming: refreshedUpcoming,
          stale: true,
          error: message
        }
      }
      return {
        configured: true,
        mealieUrl: cfg.baseUrl,
        today,
        tonight: [],
        upcoming: [],
        fetchedAt: null,
        stale: false,
        error: message
      }
    }
  }

  function cachePhoto(key: string, dataUrl: string | null): void {
    if (photoCache.size >= PHOTO_CACHE_MAX) {
      const oldestKey = photoCache.keys().next().value
      if (oldestKey !== undefined) photoCache.delete(oldestKey)
    }
    photoCache.set(key, { dataUrl, expiresAt: Date.now() + PHOTO_CACHE_TTL_MS })
  }

  async function getRecipePhoto(recipeId: string): Promise<{ dataUrl: string | null }> {
    const cfg = getConfig()
    if (!cfg) return { dataUrl: null }
    const cacheKey = `${cfg.baseUrl}|${recipeId}`
    const cached = photoCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      return { dataUrl: cached.dataUrl }
    }

    const candidates = ['min-original.webp', 'original.webp']
    for (const file of candidates) {
      try {
        const res = await mealieFetch(
          `${cfg.baseUrl}/api/media/recipes/${encodeURIComponent(recipeId)}/images/${file}`,
          cfg.token
        )
        if (res.status === 404) continue
        if (!res.ok) continue
        const contentType = res.headers.get('content-type')?.split(';', 1)[0].trim() || 'image/webp'
        if (!contentType.startsWith('image/')) continue
        const buf = Buffer.from(await res.arrayBuffer())
        if (buf.length === 0) continue
        const dataUrl = `data:${contentType};base64,${buf.toString('base64')}`
        cachePhoto(cacheKey, dataUrl)
        return { dataUrl }
      } catch {
        return { dataUrl: null }
      }
    }
    cachePhoto(cacheKey, null)
    return { dataUrl: null }
  }

  function markMade(input: {
    mealPlanId: number
    date: string
    recipeId?: string | null
    recipeName: string
    servings?: string | null
  }): { completedAt: string } {
    const existing = db
      .select()
      .from(mealieDinnerCompletions)
      .where(
        and(
          eq(mealieDinnerCompletions.mealPlanId, input.mealPlanId),
          eq(mealieDinnerCompletions.planDate, input.date)
        )
      )
      .get()
    if (existing) {
      return { completedAt: existing.completedAt }
    }
    const completedAt = DateTime.utc().toISO()!
    db.insert(mealieDinnerCompletions)
      .values({
        id: uuidv7(),
        mealPlanId: input.mealPlanId,
        planDate: input.date,
        recipeId: input.recipeId ?? null,
        recipeName: input.recipeName.trim(),
        servings: input.servings ?? null,
        completedAt
      })
      .onConflictDoNothing()
      .run()
    return { completedAt }
  }

  function unmarkMade(mealPlanId: number, date: string): void {
    db.delete(mealieDinnerCompletions)
      .where(and(eq(mealieDinnerCompletions.mealPlanId, mealPlanId), eq(mealieDinnerCompletions.planDate, date)))
      .run()
  }

  async function previewMove(input: {
    mealPlanId: number
    currentDate: string
    horizonDays?: number
  }): Promise<MealieMovePreviewDto> {
    const cfg = getConfig()
    if (!cfg) {
      throw new AppError('INVALID_INPUT', 'Configure your Mealie URL and API token in Settings → Recipes & Meals')
    }
    const horizon = Math.max(1, Math.min(90, Math.round(input.horizonDays ?? 30)))
    const currentDt = DateTime.fromISO(input.currentDate, { zone: deviceTz() }).startOf('day')
    if (!currentDt.isValid) {
      throw new AppError('INVALID_INPUT', 'Invalid current dinner date')
    }

    const plan = await mealieJson<MealiePlanEntryRaw>(
      cfg.baseUrl,
      cfg.token,
      `/api/households/mealplans/${input.mealPlanId}`
    )
    const recipeName = cleanStr(plan.recipe?.name) ?? cleanStr(plan.title) ?? 'Planned Dinner'
    const searchStart = currentDt.plus({ days: 1 })
    const searchEnd = currentDt.plus({ days: horizon })

    const json = await mealieJson<{ items?: MealiePlanEntryRaw[] } | MealiePlanEntryRaw[]>(
      cfg.baseUrl,
      cfg.token,
      `/api/households/mealplans?start_date=${searchStart.toISODate()!}&end_date=${searchEnd.toISODate()!}&perPage=150&orderDirection=asc&orderBy=date`
    )
    const entries = Array.isArray(json) ? json : Array.isArray(json?.items) ? json.items : []
    const occupiedDates = new Set<string>()
    for (const item of entries) {
      if (item.id === input.mealPlanId) continue
      if (isDinnerEntry(item)) {
        const d = item.date?.slice(0, 10)
        if (d) occupiedDates.add(d)
      }
    }

    const openDates: { date: string; daysForward: number }[] = []
    for (let i = 1; i <= horizon && openDates.length < MAX_OPEN_DATE_CHIPS; i++) {
      const candidate = currentDt.plus({ days: i }).toISODate()!
      if (!occupiedDates.has(candidate)) {
        openDates.push({ date: candidate, daysForward: i })
      }
    }

    const first = openDates[0] ?? null
    return {
      mealPlanId: input.mealPlanId,
      recipeName,
      currentDate: input.currentDate,
      proposedDate: first?.date ?? null,
      daysForward: first?.daysForward ?? null,
      openDates,
      message: first
        ? `Earliest open dinner slot is ${first.date} (+${first.daysForward} ${first.daysForward === 1 ? 'day' : 'days'}).`
        : `No open dinner date found in the next ${horizon} days.`
    }
  }

  async function executeMoveInner(input: {
    mealPlanId: number
    expectedCurrentDate: string
    targetDate: string
  }): Promise<MealieMoveResultDto> {
    const cfg = getConfig()
    if (!cfg) {
      throw new AppError('INVALID_INPUT', 'Configure your Mealie URL and API token in Settings → Recipes & Meals')
    }
    if (input.targetDate === input.expectedCurrentDate) {
      throw new AppError('INVALID_INPUT', 'Pick a different date to move this dinner to')
    }

    const plan = await mealieJson<MealiePlanEntryRaw>(
      cfg.baseUrl,
      cfg.token,
      `/api/households/mealplans/${input.mealPlanId}`
    )
    const actualDate = plan.date?.slice(0, 10)
    if (actualDate !== input.expectedCurrentDate) {
      throw new AppError(
        'CONFLICT',
        `This dinner moved in Mealie (now on ${actualDate ?? 'another date'}). Please refresh and try again.`
      )
    }

    const targetJson = await mealieJson<{ items?: MealiePlanEntryRaw[] } | MealiePlanEntryRaw[]>(
      cfg.baseUrl,
      cfg.token,
      `/api/households/mealplans?start_date=${input.targetDate}&end_date=${input.targetDate}&perPage=50`
    )
    const targetEntries = Array.isArray(targetJson)
      ? targetJson
      : Array.isArray(targetJson?.items)
        ? targetJson.items
        : []
    const conflict = targetEntries.find((e) => e.id !== input.mealPlanId && isDinnerEntry(e))
    if (conflict) {
      const conflictTitle = cleanStr(conflict.recipe?.name) ?? cleanStr(conflict.title) ?? 'another dinner'
      throw new AppError('CONFLICT', `${input.targetDate} already has "${conflictTitle}" planned.`)
    }

    const recipeName = cleanStr(plan.recipe?.name) ?? cleanStr(plan.title) ?? 'Planned Dinner'
    const recipeId = cleanStr(plan.recipeId) ?? cleanStr(plan.recipe?.id)
    const nowIso = DateTime.utc().toISO()!

    const payload = {
      id: input.mealPlanId,
      date: input.targetDate,
      entryType: plan.entryType ?? 'dinner',
      title: plan.title ?? '',
      text: plan.text ?? '',
      recipeId: plan.recipeId ?? null,
      groupId: plan.groupId ?? undefined,
      userId: plan.userId ?? undefined
    }

    let updated: MealiePlanEntryRaw
    try {
      updated = await mealieJson<MealiePlanEntryRaw>(
        cfg.baseUrl,
        cfg.token,
        `/api/households/mealplans/${input.mealPlanId}`,
        { method: 'PUT', body: JSON.stringify(payload) }
      )
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update meal plan in Mealie'
      db.insert(mealieDinnerReschedules)
        .values({
          id: uuidv7(),
          mealPlanId: input.mealPlanId,
          recipeId,
          recipeName,
          originalDate: input.expectedCurrentDate,
          newDate: input.targetDate,
          rescheduledAt: nowIso,
          status: 'failed',
          errorMessage: msg
        })
        .run()
      throw err
    }

    const verifiedDate = updated?.date?.slice(0, 10)
    if (verifiedDate && verifiedDate !== input.targetDate) {
      const msg = `Mealie returned unexpected date ${verifiedDate} (expected ${input.targetDate}).`
      db.insert(mealieDinnerReschedules)
        .values({
          id: uuidv7(),
          mealPlanId: input.mealPlanId,
          recipeId,
          recipeName,
          originalDate: input.expectedCurrentDate,
          newDate: input.targetDate,
          rescheduledAt: nowIso,
          status: 'failed',
          errorMessage: msg
        })
        .run()
      throw new AppError('REMOTE_ERROR', msg)
    }

    db.insert(mealieDinnerReschedules)
      .values({
        id: uuidv7(),
        mealPlanId: input.mealPlanId,
        recipeId,
        recipeName,
        originalDate: input.expectedCurrentDate,
        newDate: input.targetDate,
        rescheduledAt: nowIso,
        status: 'success',
        errorMessage: null
      })
      .run()

    lastDashboardCache = null
    if (onMutated) {
      try {
        await onMutated()
      } catch {
        // local meal strip sync failure should not fail the already-committed move
      }
    }

    return {
      mealPlanId: input.mealPlanId,
      recipeName,
      originalDate: input.expectedCurrentDate,
      newDate: input.targetDate,
      message: `Moved "${recipeName}" to ${input.targetDate}.`
    }
  }

  function executeMove(input: {
    mealPlanId: number
    expectedCurrentDate: string
    targetDate: string
  }): Promise<MealieMoveResultDto> {
    const run = moveChain.then(() => executeMoveInner(input))
    moveChain = run.catch(() => undefined)
    return run
  }

  function getHistory(limit = 30): MealieHistoryItemDto[] {
    const clamped = Math.max(1, Math.min(200, Math.round(limit)))
    const made = db
      .select()
      .from(mealieDinnerCompletions)
      .orderBy(desc(mealieDinnerCompletions.completedAt))
      .limit(clamped)
      .all()
      .map<MealieHistoryItemDto>((r) => ({
        id: `made:${r.id}`,
        kind: 'made',
        mealPlanId: r.mealPlanId,
        recipeName: r.recipeName,
        date: r.planDate,
        newDate: null,
        timestamp: r.completedAt,
        status: 'completed'
      }))

    const moved = db
      .select()
      .from(mealieDinnerReschedules)
      .orderBy(desc(mealieDinnerReschedules.rescheduledAt))
      .limit(clamped)
      .all()
      .map<MealieHistoryItemDto>((r) => ({
        id: `moved:${r.id}`,
        kind: 'moved',
        mealPlanId: r.mealPlanId,
        recipeName: r.recipeName,
        date: r.originalDate,
        newDate: r.newDate,
        timestamp: r.rescheduledAt,
        status: r.status
      }))

    return [...made, ...moved]
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, clamped)
  }

  return {
    getDashboard,
    getRecipePhoto,
    markMade,
    unmarkMade,
    previewMove,
    executeMove,
    getHistory
  }
}

export type MealieDinnerService = ReturnType<typeof createMealieDinnerService>

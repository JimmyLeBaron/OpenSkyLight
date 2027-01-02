import { app, ipcMain, BrowserWindow, nativeTheme, shell } from 'electron'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DateTime } from 'luxon'
import type { ZodType } from 'zod'
import { ZodError } from 'zod'
import type { IpcChannel, IpcContract, IpcResult } from '@shared/ipc/contract'
import * as s from '@shared/ipc/schemas'
import { AppError } from '../services/errors'
import type { SettingsService } from '../services/settingsService'
import type { PeopleService } from '../services/peopleService'
import type { CalendarService } from '../services/calendarService'
import type { EventService } from '../services/eventService'
import type { GoogleAuth } from '../sync/googleAuth'
import type { GoogleSync } from '../sync/googleSync'
import type { IcsSync } from '../sync/icsSync'
import type { CaldavSync } from '../sync/caldavSync'
import type { MealSync } from '../sync/mealSync'
import type { SyncManager } from '../sync/scheduler'
import type { WeatherService } from '../services/weatherService'
import type { AuthService } from '../services/authService'
import type { ChoresService } from '../services/choresService'
import type { GoalsService } from '../services/goalsService'
import type { RewardsService } from '../services/rewardsService'
import type { ListsService } from '../services/listsService'
import type { MealsService } from '../services/mealsService'
import type { MealieDinnerService } from '../services/mealieDinnerService'
import type { Kiosk } from '../kiosk/kiosk'
import type { AutoBrightnessService } from '../kiosk/autoBrightness'
import { getDdcBrightness, setDdcBrightness } from '../kiosk/brightness'
import { powerOffSystem } from '../kiosk/power'
import { syncKioskTheme } from '../kiosk/theme'
import { secretsStoredAsPlainText } from '../secretStorage'
import type { Updater } from '../updater'
import type { RssService } from '../services/rssService'
import type { CameraService } from '../services/cameraService'
import type { CompanionServer } from '../companion/companionServer'
import type { ExtensionManager } from '../services/extensionManager'
import type { HomeBackgroundService } from '../services/homeBackgroundService'
import type { SttService } from '../services/sttService'

export interface Services {
  settings: SettingsService
  people: PeopleService
  calendars: CalendarService
  events: EventService
  googleAuth: GoogleAuth
  googleSync: GoogleSync
  caldavSync: CaldavSync
  icsSync: IcsSync
  mealSync: MealSync
  syncManager: SyncManager
  weather: WeatherService
  auth: AuthService
  chores: ChoresService
  goals: GoalsService
  rewards: RewardsService
  lists: ListsService
  meals: MealsService
  mealieDinner: MealieDinnerService
  kiosk: Kiosk
  autoBrightness: AutoBrightnessService
  updater: Updater
  rss: RssService
  camera: CameraService
  companion: CompanionServer
  extensions: ExtensionManager
  homeBackground: HomeBackgroundService
  stt: SttService
}

/**
 * Channels behind the parental PIN gate. Enforced here in the main process —
 * the renderer's lock screen is UX, this is the security boundary.
 */
const PARENT_GATED: Set<IpcChannel> = new Set([
  'settings:set',
  'homeBg:pickFile',
  'homeBg:upload',
  'homeBg:clear',
  'auth:setPin',
  'google:setCredentials',
  'google:connect',
  'google:disconnect',
  'google:setCalendarSelected',
  'caldav:connect',
  'caldav:disconnect',
  'caldav:setCalendarSelected',
  'ics:add',
  'calendars:create',
  'calendars:update',
  'calendars:delete',
  'people:create',
  'people:update',
  'people:delete',
  'chores:create',
  'chores:update',
  'chores:delete',
  'rewards:create',
  'rewards:update',
  'rewards:delete',
  'rewards:grant',
  'screensaver:pickFolder',
  'camera:add',
  'camera:remove',
  'companion:issueToken',
  'companion:unpairAll',
  'meals:setMealieToken',
  'meals:connectPaprika',
  'meals:disconnectPaprika',
  'extensions:installGitHub',
  'extensions:installLocal',
  'extensions:setEnabled',
  'extensions:uninstall',
  'extensions:setSettings',
  'kiosk:resetAutoBrightnessCurve',
  'kiosk:powerOff'
])

/** Channels that mutate data, mapped to the domain the renderer should refetch. */
type MutationDomain =
  | 'events'
  | 'people'
  | 'calendars'
  | 'settings'
  | 'lists'
  | 'meals'
  | 'chores'
  | 'goals'
const MUTATION_DOMAINS: Partial<Record<IpcChannel, MutationDomain>> = {
  'settings:set': 'settings',
  'people:create': 'people',
  'people:update': 'people',
  'people:delete': 'people',
  'calendars:create': 'calendars',
  'calendars:update': 'calendars',
  'calendars:delete': 'calendars',
  'events:create': 'events',
  'events:update': 'events',
  'events:delete': 'events',
  'google:connect': 'calendars',
  'google:finishPhoneAuth': 'calendars',
  'google:disconnect': 'calendars',
  'google:setCalendarSelected': 'calendars',
  'caldav:connect': 'calendars',
  'caldav:disconnect': 'calendars',
  'caldav:setCalendarSelected': 'calendars',
  'ics:add': 'calendars',
  'lists:create': 'lists',
  'lists:update': 'lists',
  'lists:delete': 'lists',
  'listItems:add': 'lists',
  'listItems:toggle': 'lists',
  'listItems:delete': 'lists',
  'listItems:clearChecked': 'lists',
  'meals:set': 'meals',
  'meals:setMealieToken': 'meals',
  'meals:connectPaprika': 'meals',
  'meals:disconnectPaprika': 'meals',
  'meals:markMade': 'meals',
  'meals:unmarkMade': 'meals',
  'meals:executeMove': 'meals',
  'chores:create': 'chores',
  'chores:update': 'chores',
  'chores:delete': 'chores',
  'chores:complete': 'chores',
  'chores:uncomplete': 'chores',
  'goals:create': 'goals',
  'goals:update': 'goals',
  'goals:delete': 'goals',
  'goals:toggleStreakDate': 'goals',
  'goals:adjustPeriodCount': 'goals',
  'goals:adjustNumeric': 'goals',
  'goals:addMilestone': 'goals',
  'goals:toggleMilestone': 'goals',
  'goals:deleteMilestone': 'goals'
}

export function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(channel, payload)
  }
}

interface ChannelEntry {
  schema: ZodType | null
  fn: (req: unknown, caller: 'kiosk' | 'companion') => unknown
}
export type ChannelTable = Map<IpcChannel, ChannelEntry>

/**
 * Run one request through the full pipeline: gate → validate → handler →
 * change broadcast → envelope. Shared by ipcMain (gate: 'pin') and the
 * companion HTTP server (gate: 'none' — its bearer token IS the parent
 * credential, since issuing it required the PIN).
 */
export async function dispatch<K extends IpcChannel>(
  services: Services,
  table: ChannelTable,
  channel: K,
  payload: unknown,
  opts: { gate: 'pin' | 'none' }
): Promise<IpcResult<IpcContract[K]['res']>> {
  const entry = table.get(channel)
  if (!entry) return { ok: false, error: { code: 'NOT_FOUND', message: 'Unknown channel' } }
  try {
    if (opts.gate === 'pin' && PARENT_GATED.has(channel)) {
      services.auth.assertUnlocked()
    }
    const req = entry.schema ? entry.schema.parse(payload) : payload
    const caller: 'kiosk' | 'companion' = opts.gate === 'none' ? 'companion' : 'kiosk'
    const data = (await entry.fn(req, caller)) as IpcContract[K]['res']
    const domain = MUTATION_DOMAINS[channel]
    if (domain) broadcast('push:dataChanged', { domain })
    return { ok: true, data }
  } catch (err) {
    if (err instanceof AppError) {
      return { ok: false, error: { code: err.code, message: err.message } }
    }
    if (err instanceof ZodError) {
      return { ok: false, error: { code: 'INVALID', message: err.issues[0]?.message ?? 'Invalid input' } }
    }
    console.error(`[ipc] ${channel} failed:`, err)
    return { ok: false, error: { code: 'INTERNAL', message: 'Something went wrong' } }
  }
}

export function registerIpcHandlers(services: Services, table: ChannelTable): void {
  for (const channel of table.keys()) {
    ipcMain.handle(channel, (_event, payload) => dispatch(services, table, channel, payload, { gate: 'pin' }))
  }
}

/** The single channel → {schema, handler} map consumed by ipcMain AND the companion HTTP API. */
export function buildChannelTable(services: Services): ChannelTable {
  const table: ChannelTable = new Map()
  function handle<K extends IpcChannel>(
    channel: K,
    schema: ZodType | null,
    fn: (
      req: IpcContract[K]['req'],
      caller: 'kiosk' | 'companion'
    ) => IpcContract[K]['res'] | Promise<IpcContract[K]['res']>
  ): void {
    table.set(channel, {
      schema,
      fn: fn as (req: unknown, caller: 'kiosk' | 'companion') => unknown
    })
  }

  handle('app:getInfo', null, () => ({
    version: app.getVersion(),
    platform: process.platform,
    zone: DateTime.local().zoneName ?? 'UTC',
    plaintextSecrets: secretsStoredAsPlainText()
  }))
  handle('app:installUpdate', null, () => services.updater.quitAndInstall())

  handle('settings:getAll', null, () => {
    const all = services.settings.getAll()
    return { ...all, launchOnStartup: services.kiosk.getLaunchOnStartup(all.launchOnStartup) }
  })
  handle('settings:set', s.settingsPatchSchema, (req) => {
    const result = services.settings.set(req.patch)
    if (req.patch.launchOnStartup !== undefined) services.kiosk.setLaunchOnStartup(req.patch.launchOnStartup)
    if (req.patch.companion !== undefined) services.companion.applySettings()
    if (req.patch.autoBrightness !== undefined) services.autoBrightness.applySettings()
    return result
  })

  handle('people:list', null, () => services.people.list())
  handle('people:create', s.personCreateSchema, (req) => services.people.create(req))
  handle('people:update', s.personUpdateSchema, (req) => services.people.update(req))
  handle('people:delete', s.idSchema, (req) => services.people.remove(req.id))

  handle('calendars:list', null, () => services.calendars.list())
  handle('calendars:create', s.calendarCreateSchema, (req) => services.calendars.create(req))
  handle('calendars:update', s.calendarUpdateSchema, (req) => services.calendars.update(req))
  handle('calendars:delete', s.idSchema, (req) => services.calendars.remove(req.id))

  handle('events:getOccurrences', s.occurrenceQuerySchema, (req) => services.events.getOccurrences(req))
  handle('events:get', s.idSchema, (req) => services.events.getEvent(req.id))
  handle('events:create', s.eventCreateSchema, (req) => services.events.create(req))
  handle('events:update', s.eventUpdateSchema, (req) => services.events.update(req))
  handle('events:delete', s.eventDeleteSchema, (req) => services.events.remove(req))

  handle('google:getStatus', null, () => ({
    configured: services.googleAuth.isConfigured(),
    notice: services.googleAuth.getNotice(),
    accounts: services.googleAuth.listAccounts()
  }))
  handle('google:setCredentials', s.googleCredentialsSchema, (req) =>
    services.googleAuth.setCredentials(req.clientId, req.clientSecret)
  )
  handle('google:connect', null, async () => {
    const result = await services.googleAuth.connect()
    services.syncManager.syncNow()
    return result
  })
  handle('google:startPhoneAuth', null, () => services.googleAuth.startPhoneAuth())
  handle('google:finishPhoneAuth', s.googlePhoneFinishSchema, async (req) => {
    const result = await services.googleAuth.finishPhoneAuth(req.redirectUrl)
    services.syncManager.syncNow()
    return result
  })
  handle('google:disconnect', s.accountIdSchema, (req) => services.googleAuth.disconnect(req.accountId))
  handle('google:listRemoteCalendars', s.accountIdSchema, (req) =>
    services.googleSync.listRemoteCalendars(req.accountId)
  )
  handle('google:setCalendarSelected', s.googleCalendarSelectSchema, (req) => {
    services.googleSync.setCalendarSelected(req)
    if (req.selected) services.syncManager.syncNow()
  })

  handle('ics:add', s.icsAddSchema, (req) => {
    const row = services.icsSync.addFeed(req)
    services.syncManager.syncNow()
    return {
      id: row.id,
      provider: row.provider,
      name: row.name,
      color: row.color,
      readOnly: row.readOnly,
      visible: row.visible
    }
  })

  handle('caldav:getStatus', null, () => ({
    accounts: services.caldavSync.listAccounts()
  }))
  handle('caldav:connect', s.caldavConnectSchema, async (req) => {
    const res = await services.caldavSync.connectAccount(req)
    services.syncManager.syncNow()
    return res
  })
  handle('caldav:disconnect', s.accountIdSchema, (req) => services.caldavSync.disconnectAccount(req.accountId))
  handle('caldav:listRemoteCalendars', s.accountIdSchema, (req) =>
    services.caldavSync.listRemoteCalendars(req.accountId)
  )
  handle('caldav:setCalendarSelected', s.caldavCalendarSelectSchema, (req) => {
    services.caldavSync.setCalendarSelected(req)
    if (req.selected) services.syncManager.syncNow()
  })

  handle('sync:now', null, () => services.syncManager.syncNow())
  handle('sync:getStatus', null, () => services.syncManager.getStatus())

  handle('chores:list', null, () => services.chores.list())
  handle('chores:create', s.choreCreateSchema, (req) => services.chores.create(req))
  handle('chores:update', s.choreUpdateSchema, (req) => services.chores.update(req))
  handle('chores:delete', s.idSchema, (req) => services.chores.remove(req.id))
  handle('chores:getDay', s.choreDaySchema, (req) => services.chores.getDay(req.date))
  handle('chores:complete', s.choreCheckSchema, (req) => services.chores.complete(req.choreId, req.date, req.personId))
  handle('chores:uncomplete', s.choreCheckSchema, (req) => services.chores.uncomplete(req.choreId, req.date, req.personId))

  handle('stars:balances', null, () => services.chores.balances())

  handle('rewards:list', null, () => services.rewards.list())
  handle('rewards:create', s.rewardCreateSchema, (req) => services.rewards.create(req))
  handle('rewards:update', s.rewardUpdateSchema, (req) => services.rewards.update(req))
  handle('rewards:delete', s.idSchema, (req) => services.rewards.remove(req.id))
  handle('rewards:redeem', s.redeemSchema, (req) => services.rewards.redeem(req.rewardId, req.personId))
  handle('rewards:redemptions', null, () => services.rewards.pendingRedemptions())
  handle('rewards:grant', s.grantSchema, (req) => services.rewards.grant(req.redemptionId))

  handle('lists:getAll', null, () => services.lists.getAll())
  handle('lists:create', s.listCreateSchema, (req) => services.lists.create(req))
  handle('lists:update', s.listUpdateSchema, (req) => services.lists.update(req))
  handle('lists:delete', s.idSchema, (req) => services.lists.remove(req.id))
  handle('listItems:add', s.listItemAddSchema, (req) => services.lists.addItem(req.listId, req.text))
  handle('listItems:toggle', s.idSchema, (req) => services.lists.toggleItem(req.id))
  handle('listItems:delete', s.idSchema, (req) => services.lists.removeItem(req.id))
  handle('listItems:clearChecked', s.listIdSchema, (req) => services.lists.clearChecked(req.listId))

  handle('meals:getRange', s.mealsRangeSchema, (req) => services.meals.getRange(req.start, req.end))
  handle('meals:set', s.mealSetSchema, (req) => services.meals.set(req.date, req.slot, req.text))
  handle('meals:getSyncStatus', null, () => services.mealSync.getStatus())
  handle('meals:setMealieToken', s.mealieTokenSchema, (req) => {
    services.mealSync.setMealieToken(req.token)
    services.syncManager.syncNow()
  })
  handle('meals:connectPaprika', s.paprikaConnectSchema, async (req) => {
    const res = await services.mealSync.connectPaprika(req)
    services.syncManager.syncNow()
    return res
  })
  handle('meals:disconnectPaprika', null, () => services.mealSync.disconnectPaprika())
  handle('meals:getDinnerDashboard', s.mealieDashboardSchema, (req) =>
    services.mealieDinner.getDashboard(req?.days ?? 14)
  )
  handle('meals:getRecipePhoto', s.mealieRecipePhotoSchema, (req) =>
    services.mealieDinner.getRecipePhoto(req.recipeId)
  )
  handle('meals:markMade', s.mealieMarkMadeSchema, (req) => services.mealieDinner.markMade(req))
  handle('meals:unmarkMade', s.mealieUnmarkMadeSchema, (req) =>
    services.mealieDinner.unmarkMade(req.mealPlanId, req.date)
  )
  handle('meals:previewMove', s.mealiePreviewMoveSchema, (req) =>
    services.mealieDinner.previewMove(req)
  )
  handle('meals:executeMove', s.mealieExecuteMoveSchema, (req) =>
    services.mealieDinner.executeMove(req)
  )
  handle('meals:getDinnerHistory', s.mealieHistorySchema, (req) =>
    services.mealieDinner.getHistory(req?.limit ?? 30)
  )

  handle('rss:getFeed', s.rssFeedSchema, (req) => services.rss.getFeed(req.feedId))

  handle('camera:list', null, () => services.camera.list())
  handle('camera:add', s.cameraAddSchema, (req) => services.camera.add(req.name, req.url))
  handle('camera:remove', s.cameraIdSchema, (req) => services.camera.remove(req.cameraId))
  handle('camera:start', s.cameraIdSchema, (req) => services.camera.start(req.cameraId))
  handle('camera:stop', s.cameraSessionSchema, (req) => services.camera.stop(req.sessionId))

  handle('weather:get', null, () => services.weather.get())
  handle('weather:searchCity', s.citySearchSchema, (req) => services.weather.searchCity(req.query))

  handle('screensaver:pickFolder', null, () => services.kiosk.pickFolder())
  handle('screensaver:listPhotos', null, () => services.kiosk.listPhotos())
  handle('screensaver:listPhotoMeta', null, () => services.kiosk.listPhotoMeta())
  handle('screensaver:listEntries', null, () => services.kiosk.listPhotoEntries())
  handle('screensaver:getThumb', s.screensaverPhotoNameSchema, (req) => services.kiosk.getPhotoThumb(req.name))
  handle('screensaver:uploadPhoto', s.screensaverUploadSchema, (req) => services.kiosk.uploadPhoto(req))
  handle('screensaver:deletePhoto', s.screensaverPhotoNameSchema, (req) => services.kiosk.deletePhoto(req.name))
  handle('kiosk:previewScreensaver', null, () => services.kiosk.previewScreensaver())
  handle('kiosk:activity', null, () => services.kiosk.reportActivity())
  handle('kiosk:openRecipes', null, () => {
    const child = spawn('/usr/local/bin/waydroid-kiosk-ctl', ['open', 'paprika'], {
      detached: true,
      stdio: 'ignore'
    })
    child.unref()
  })
  handle('kiosk:openMealie', s.kioskOpenMealieSchema, (req) => {
    const baseRaw = services.settings.getAll().mealieUrl.trim()
    if (!baseRaw) {
      throw new AppError('INVALID_INPUT', 'Configure your Mealie URL in Settings → Recipes & Meals')
    }
    let targetUrl = baseRaw
    if (req?.url) {
      try {
        const baseOrigin = new URL(baseRaw).origin
        const reqUrl = new URL(req.url)
        if (reqUrl.origin === baseOrigin && (reqUrl.protocol === 'https:' || reqUrl.protocol === 'http:')) {
          targetUrl = reqUrl.toString()
        }
      } catch {
        // fall back to configured base URL
      }
    }
    if (process.platform === 'linux') {
      const candidates = [
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable'
      ]
      const bin = candidates.find((p) => existsSync(p))
      if (bin) {
        const profileDir = join(app.getPath('userData'), 'mealie-pwa-profile')
        const child = spawn(
          bin,
          [
            `--app=${targetUrl}`,
            '--start-fullscreen',
            `--user-data-dir=${profileDir}`,
            '--class=mealie-pwa',
            '--ozone-platform-hint=auto'
          ],
          { detached: true, stdio: 'ignore' }
        )
        child.unref()
        return
      }
    }
    void shell.openExternal(targetUrl)
  })
  handle('kiosk:openGnomeSettings', null, () => {
    const child = spawn('gnome-control-center', [], {
      detached: true,
      stdio: 'ignore'
    })
    child.unref()
  })
  handle('kiosk:setTheme', s.themeSetSchema, (req) => {
    nativeTheme.themeSource = req.dark ? 'dark' : 'light'
    void syncKioskTheme(req.dark)
  })
  handle('kiosk:getBrightness', null, () => getDdcBrightness())
  handle('kiosk:setBrightness', s.brightnessSetSchema, async (req) => {
    const res = await setDdcBrightness(req.value)
    services.autoBrightness.recordManualAdjustment(res.value)
    return res
  })
  handle('kiosk:getAutoBrightnessStatus', null, () => services.autoBrightness.getStatus())
  handle('kiosk:resetAutoBrightnessCurve', null, () => services.autoBrightness.resetCurve())
  handle('kiosk:powerOff', null, () => powerOffSystem())

  handle('companion:getStatus', null, () => services.companion.getStatus())
  handle('companion:issueToken', null, () => services.companion.issueToken())
  handle('companion:unpairAll', null, () => services.companion.unpairAll())

  handle('auth:getStatus', null, () => ({
    pinSet: services.auth.pinSet(),
    unlocked: services.auth.isUnlocked()
  }))
  const broadcastAuth = (): void => {
    broadcast('push:authChanged', {
      pinSet: services.auth.pinSet(),
      unlocked: services.auth.isUnlocked()
    })
  }
  handle('auth:verifyPin', s.pinVerifySchema, (req) => {
    const valid = services.auth.verifyPin(req.pin)
    if (valid) broadcastAuth()
    return { valid }
  })
  handle('auth:setPin', s.pinSetSchema, (req) => {
    services.auth.setPin(req.pin)
    broadcastAuth()
  })
  handle('auth:lock', null, () => {
    services.auth.lock()
    broadcastAuth()
  })

  handle('extensions:list', null, () => services.extensions.list())
  handle('extensions:installGitHub', s.extensionInstallGitHubSchema, (req) =>
    services.extensions.installFromGitHub(req.repo)
  )
  handle('extensions:installLocal', s.extensionInstallLocalSchema, (req) =>
    services.extensions.installFromDir(req.dirPath)
  )
  handle('extensions:setEnabled', s.extensionSetEnabledSchema, (req) =>
    services.extensions.setEnabled(req.id, req.enabled)
  )
  handle('extensions:uninstall', s.extensionUninstallSchema, (req) =>
    services.extensions.uninstall(req.id, req.purgeData ?? false)
  )
  handle('extensions:checkUpdates', null, () => services.extensions.checkUpdates())
  handle('extensions:getSettings', s.extensionIdSchema, (req) => services.extensions.getSettings(req.id))
  handle('extensions:setSettings', s.extensionSetSettingsSchema, (req) =>
    services.extensions.setSettings(req.id, req.patch)
  )
  handle('extensions:invoke', s.extensionInvokeSchema, (req, caller) =>
    services.extensions.invoke(req.extensionId, req.method, req.payload, caller)
  )

  handle('homeBg:get', s.homeBgVariantInputSchema, (req) => services.homeBackground.get(req?.variant))
  handle('homeBg:getAll', null, () => services.homeBackground.getAll())
  handle('homeBg:pickFile', s.homeBgVariantInputSchema, (req) => services.homeBackground.pickFile(req?.variant))
  handle('homeBg:upload', s.homeBgUploadSchema, (req) => services.homeBackground.upload(req.dataUrl, req.variant))
  handle('homeBg:clear', s.homeBgVariantInputSchema, (req) => services.homeBackground.clear(req?.variant))

  handle('stt:getStatus', null, () => services.stt.getStatus())
  handle('stt:transcribe', s.sttTranscribeSchema, (req) => services.stt.transcribe(req.wavBase64))

  handle('goals:list', s.goalsListSchema, (req) => services.goals.list(req ?? undefined))
  handle('goals:create', s.goalCreateSchema, (req) => services.goals.create(req))
  handle('goals:update', s.goalUpdateSchema, (req) => services.goals.update(req))
  handle('goals:delete', s.idSchema, (req) => services.goals.remove(req.id))
  handle('goals:toggleStreakDate', s.goalToggleStreakDateSchema, (req) =>
    services.goals.toggleStreakDate(req.goalId, req.date)
  )
  handle('goals:adjustPeriodCount', s.goalAdjustPeriodSchema, (req) =>
    services.goals.adjustPeriodCount(req.goalId, req.delta, req.periodKey)
  )
  handle('goals:adjustNumeric', s.goalAdjustNumericSchema, (req) =>
    services.goals.adjustNumeric(req.goalId, { delta: req.delta, setValue: req.setValue })
  )
  handle('goals:addMilestone', s.goalAddMilestoneSchema, (req) =>
    services.goals.addMilestone(req.goalId, req.title)
  )
  handle('goals:toggleMilestone', s.goalMilestoneIdSchema, (req) =>
    services.goals.toggleMilestone(req.milestoneId)
  )
  handle('goals:deleteMilestone', s.goalMilestoneIdSchema, (req) =>
    services.goals.deleteMilestone(req.milestoneId)
  )

  return table
}

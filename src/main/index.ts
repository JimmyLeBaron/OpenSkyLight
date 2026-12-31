import { app, BrowserWindow } from 'electron'
import { join } from 'path'
import { DateTime } from 'luxon'
import { openDatabase } from './db/client'
import { createSettingsService } from './services/settingsService'
import { createPeopleService } from './services/peopleService'
import { createCalendarService } from './services/calendarService'
import { createEventService } from './services/eventService'
import {
  buildChannelTable,
  dispatch,
  registerIpcHandlers,
  broadcast,
  type ChannelTable,
  type Services
} from './ipc/router'
import { createCompanionTokens } from './companion/companionTokens'
import { createCompanionServer } from './companion/companionServer'
import { createMainWindow } from './window'
import { createWeatherService } from './services/weatherService'
import { createAuthService } from './services/authService'
import { createChoresService } from './services/choresService'
import { createGoalsService } from './services/goalsService'
import { createRewardsService } from './services/rewardsService'
import { createListsService } from './services/listsService'
import { createMealsService } from './services/mealsService'
import { createMealieDinnerService } from './services/mealieDinnerService'
import { createKiosk } from './kiosk/kiosk'
import { createAutoBrightnessService } from './kiosk/autoBrightness'
import { createUpdater } from './updater'
import { createRssService } from './services/rssService'
import { createCameraService } from './services/cameraService'
import { createGoogleAuth } from './sync/googleAuth'
import { createGoogleSync } from './sync/googleSync'
import { createOutboxWorker } from './sync/outboxWorker'
import { createIcsSync } from './sync/icsSync'
import { createCaldavSync } from './sync/caldavSync'
import { createMealSync } from './sync/mealSync'
import { createSyncManager } from './sync/scheduler'
import { createExtensionManager } from './services/extensionManager'
import { createHomeBackgroundService } from './services/homeBackgroundService'
import { createSttService } from './services/sttService'
import { resolveAppVersion, writeBootHealthyMarker } from './services/bootHealth'

// Test harnesses point this at a temp dir so smoke runs never touch real data
if (process.env.OSL_USER_DATA) {
  app.setPath('userData', process.env.OSL_USER_DATA)
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  let attachWindowFocus: ((win: BrowserWindow) => void) | null = null

  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    const { db } = openDatabase(join(app.getPath('userData'), 'openskylight.db'))
    const deviceTz = (): string => DateTime.local().zoneName ?? 'UTC'

    const settings = createSettingsService(db)
    const auth = createAuthService(settings)
    const kiosk = createKiosk({ settings, broadcast })
    const autoBrightness = createAutoBrightnessService({ settings, kiosk, broadcast })
    app.on('will-quit', () => autoBrightness.stop())
    const updater = createUpdater({ broadcast })
    const cameraService = createCameraService(settings)
    app.on('will-quit', () => cameraService.shutdown())
    const choresService = createChoresService(db, deviceTz)
    const goalsService = createGoalsService(db, settings, deviceTz)
    const googleAuth = createGoogleAuth(db, settings)
    const googleSync = createGoogleSync({ db, auth: googleAuth, deviceTz })
    const caldavSync = createCaldavSync({ db, deviceTz })
    const outbox = createOutboxWorker({
      db,
      sync: googleSync,
      caldav: caldavSync,
      onConflict: (title) => broadcast('push:syncConflict', { title })
    })
    const icsSync = createIcsSync({ db, deviceTz })
    const mealSync = createMealSync({ db, settings, deviceTz })
    const mealieDinner = createMealieDinnerService({
      db,
      settings,
      getMealieToken: () => mealSync.getMealieToken(),
      deviceTz,
      onMutated: async () => {
        const changed = await mealSync.pullActive()
        if (changed) broadcast('push:dataChanged', { domain: 'meals' })
      }
    })
    const people = createPeopleService(db)
    const extensions = createExtensionManager({
      extensionsDir: join(app.getPath('userData'), 'extensions'),
      dataRootDir: join(app.getPath('userData'), 'extensions-data'),
      settings,
      people,
      kiosk,
      auth,
      broadcast
    })
    app.on('will-quit', () => {
      void extensions.shutdown()
    })
    const homeBackground = createHomeBackgroundService({
      dir: join(app.getPath('userData'), 'home-background'),
      settings,
      onChanged: () => broadcast('push:dataChanged', { domain: 'settings' })
    })
    const syncManager = createSyncManager({
      db,
      auth: googleAuth,
      google: googleSync,
      caldav: caldavSync,
      outbox,
      ics: icsSync,
      meals: mealSync,
      broadcast
    })

    // companion dispatches through the same channel table built below; the
    // closure resolves after boot, before any HTTP request can arrive
    let channelTable: ChannelTable
    const companion = createCompanionServer({
      settings,
      tokens: createCompanionTokens(settings),
      dispatch: (channel, payload) => dispatch(services, channelTable, channel, payload, { gate: 'none' }),
      version: app.getVersion(),
      staticRoot: join(__dirname, '../companion'),
      readExtensionAsset: (extId, relPath) => extensions.readAsset(extId, relPath)
    })
    app.on('will-quit', () => companion.shutdown())

    const services: Services = {
      settings,
      people,
      calendars: createCalendarService(db),
      events: createEventService(db),
      googleAuth,
      googleSync,
      caldavSync,
      icsSync,
      mealSync,
      syncManager,
      weather: createWeatherService(settings),
      auth,
      chores: choresService,
      goals: goalsService,
      rewards: createRewardsService(db, choresService),
      lists: createListsService(db),
      meals: createMealsService(db),
      mealieDinner,
      kiosk,
      autoBrightness,
      updater,
      rss: createRssService(),
      camera: cameraService,
      companion,
      extensions,
      homeBackground,
      stt: createSttService()
    }
    channelTable = buildChannelTable(services)
    registerIpcHandlers(services, channelTable)
    attachWindowFocus = (win: BrowserWindow): void => {
      kiosk.setWindowFocused(win.isFocused())
      win.on('focus', () => kiosk.setWindowFocused(true))
      win.on('blur', () => kiosk.setWindowFocused(false))
    }

    void extensions.start().then(() => {
      const win = createMainWindow()
      attachWindowFocus?.(win)
      win.webContents.once('did-finish-load', () => {
        try {
          const appVersion = resolveAppVersion(app.getAppPath(), app.getVersion(), app.isPackaged)
          writeBootHealthyMarker(app.getPath('userData'), appVersion)
        } catch (err) {
          console.error('[main] failed to write boot health marker:', err)
        }
      })
      syncManager.start()
      kiosk.start()
      autoBrightness.start()
      updater.start()
      companion.applySettings()
    })

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) attachWindowFocus?.(createMainWindow())
    })
  })

  // A wall display should restart its UI if the renderer ever crashes
  app.on('render-process-gone', (_event, _webContents, details) => {
    console.error('[main] renderer gone:', details.reason)
    if (details.reason !== 'clean-exit') {
      for (const win of BrowserWindow.getAllWindows()) win.destroy()
      attachWindowFocus?.(createMainWindow())
    }
  })

  app.on('window-all-closed', () => {
    app.quit()
  })
}

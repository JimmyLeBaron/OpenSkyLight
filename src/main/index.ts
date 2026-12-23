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
import { createRewardsService } from './services/rewardsService'
import { createListsService } from './services/listsService'
import { createMealsService } from './services/mealsService'
import { createKiosk } from './kiosk/kiosk'
import { createUpdater } from './updater'
import { createRssService } from './services/rssService'
import { createCameraService } from './services/cameraService'
import { createBirdNetService } from './services/birdnetService'
import { createGoogleAuth } from './sync/googleAuth'
import { createGoogleSync } from './sync/googleSync'
import { createOutboxWorker } from './sync/outboxWorker'
import { createIcsSync } from './sync/icsSync'
import { createCaldavSync } from './sync/caldavSync'
import { createMealSync } from './sync/mealSync'
import { createSyncManager } from './sync/scheduler'
import { createFamilyHubService } from './services/familyHubService'
import { createGoalsService } from './services/goalsService'
import { createGratitudeService } from './services/gratitudeService'
import { createBargainsService } from './services/bargainsService'
import { createExtensionManager } from './services/extensionManager'
import { createHomeBackgroundService } from './services/homeBackgroundService'

// Test harnesses point this at a temp dir so smoke runs never touch real data
if (process.env.OSL_USER_DATA) {
  app.setPath('userData', process.env.OSL_USER_DATA)
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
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
    const kiosk = createKiosk({ settings, broadcast })
    const updater = createUpdater({ broadcast })
    const cameraService = createCameraService(settings)
    app.on('will-quit', () => cameraService.shutdown())
    const choresService = createChoresService(db, deviceTz)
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
    const familyHub = createFamilyHubService({ db, settings })
    const goals = createGoalsService({ db, familyHub, deviceTz })
    const gratitude = createGratitudeService({
      db,
      familyHub,
      settings,
      mediaDir: join(app.getPath('userData'), 'gratitude-media'),
      deviceTz
    })
    const people = createPeopleService(db)
    const bargains = createBargainsService({
      db,
      familyHub,
      mediaDir: join(app.getPath('userData'), 'bargain-media')
    })
    const extensions = createExtensionManager({
      extensionsDir: join(app.getPath('userData'), 'extensions'),
      dataRootDir: join(app.getPath('userData'), 'extensions-data'),
      settings,
      people,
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
      goals,
      gratitude,
      bargains,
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
      auth: createAuthService(settings),
      chores: choresService,
      rewards: createRewardsService(db, choresService),
      lists: createListsService(db),
      meals: createMealsService(db),
      kiosk,
      updater,
      rss: createRssService(),
      camera: cameraService,
      birdnet: createBirdNetService(),
      companion,
      familyHub,
      goals,
      gratitude,
      bargains,
      extensions,
      homeBackground
    }
    channelTable = buildChannelTable(services)
    registerIpcHandlers(services, channelTable)
    void extensions.start().then(() => {
      createMainWindow()
      syncManager.start()
      kiosk.start()
      updater.start()
      companion.applySettings()
    })

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
    })
  })

  // A wall display should restart its UI if the renderer ever crashes
  app.on('render-process-gone', (_event, _webContents, details) => {
    console.error('[main] renderer gone:', details.reason)
    if (details.reason !== 'clean-exit') {
      for (const win of BrowserWindow.getAllWindows()) win.destroy()
      createMainWindow()
    }
  })

  app.on('window-all-closed', () => {
    app.quit()
  })
}

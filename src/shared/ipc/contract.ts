import type { ExtensionUpdateInfoDto, InstalledExtensionDto } from '../extensions'
import type {
  AppSettings,
  BargainCreateInput,
  BargainFeedDto,
  BargainPhotoDto,
  BargainPostDto,
  BargainUpdateInput,
  HomeBackgroundPhotoDto,
  CalendarCreateInput,
  CalendarDto,
  CalendarUpdateInput,
  ChoreCreateInput,
  ChoreDto,
  ChoreUpdateInput,
  DayChoreDto,
  EventCreateInput,
  EventDeleteInput,
  EventDto,
  EventUpdateInput,
  FamilyHubStatusDto,
  GratitudeCreateInput,
  GratitudeHouseholdDto,
  GratitudeLeafDto,
  GratitudeTreeDto,
  ListDto,
  ListItemDto,
  ListKind,
  MealSlotDto,
  MealSlotKind,
  OccurrenceDto,
  PersonCreateInput,
  PersonDto,
  PersonUpdateInput,
  RedemptionDto,
  RewardDto,
  ScreensaverPhotoEntry,
  ScreensaverPhotoMeta,
  ScriptureMonthDto,
  ScriptureTrackDto,
  StarBalanceDto,
  TempleMonthDto
} from '../types'

/**
 * The single source of truth for renderer <-> main communication.
 * Every operation appears here once; main registers a zod-validated handler per
 * channel and the renderer gets a fully typed `ipcInvoke`.
 */
export type IpcContract = {
  'app:getInfo': {
    req: void
    /** plaintextSecrets: Linux without a keyring — secrets are stored unencrypted. */
    res: { version: string; platform: string; zone: string; plaintextSecrets: boolean }
  }
  'app:installUpdate': { req: void; res: void }

  'settings:getAll': { req: void; res: AppSettings }
  'settings:set': { req: { patch: Partial<AppSettings> }; res: AppSettings }

  'people:list': { req: void; res: PersonDto[] }
  'people:create': { req: PersonCreateInput; res: PersonDto }
  'people:update': { req: PersonUpdateInput; res: PersonDto }
  'people:delete': { req: { id: string }; res: void }

  'calendars:list': { req: void; res: CalendarDto[] }
  'calendars:create': { req: CalendarCreateInput; res: CalendarDto }
  'calendars:update': { req: CalendarUpdateInput; res: CalendarDto }
  'calendars:delete': { req: { id: string }; res: void }

  'events:getOccurrences': { req: { start: string; end: string }; res: OccurrenceDto[] }
  'events:get': { req: { id: string }; res: EventDto | null }
  'events:create': { req: EventCreateInput; res: EventDto }
  'events:update': { req: EventUpdateInput; res: void }
  'events:delete': { req: EventDeleteInput; res: void }

  'google:getStatus': {
    req: void
    res: {
      configured: boolean
      /** Why the user must re-enter credentials (e.g. a secret could not be decrypted). */
      notice: string | null
      accounts: { id: string; email: string; error: string | null }[]
    }
  }
  'google:setCredentials': { req: { clientId: string; clientSecret: string }; res: void }
  'google:connect': { req: void; res: { email: string } }
  'google:startPhoneAuth': { req: void; res: { authUrl: string } }
  'google:finishPhoneAuth': { req: { redirectUrl: string }; res: { email: string } }
  'google:disconnect': { req: { accountId: string }; res: void }
  'google:listRemoteCalendars': {
    req: { accountId: string }
    res: { id: string; name: string; color: string; primary: boolean; readOnly: boolean; selected: boolean }[]
  }
  'google:setCalendarSelected': {
    req: {
      accountId: string
      googleCalendarId: string
      name: string
      color: string
      readOnly: boolean
      selected: boolean
    }
    res: void
  }

  'ics:add': { req: { url: string; name: string; color: string }; res: CalendarDto }

  'caldav:getStatus': {
    req: void
    res: { accounts: { id: string; serverUrl: string; username: string; error: string | null }[] }
  }
  'caldav:connect': {
    req: { serverUrl?: string; username: string; password: string }
    res: { id: string; username: string }
  }
  'caldav:disconnect': { req: { accountId: string }; res: void }
  'caldav:listRemoteCalendars': {
    req: { accountId: string }
    res: { url: string; name: string; color: string; readOnly: boolean; selected: boolean }[]
  }
  'caldav:setCalendarSelected': {
    req: {
      accountId: string
      caldavUrl: string
      name: string
      color: string
      readOnly: boolean
      selected: boolean
    }
    res: void
  }

  'chores:list': { req: void; res: ChoreDto[] }
  'chores:create': { req: ChoreCreateInput; res: ChoreDto }
  'chores:update': { req: ChoreUpdateInput; res: ChoreDto }
  'chores:delete': { req: { id: string }; res: void }
  'chores:getDay': { req: { date: string }; res: DayChoreDto[] }
  'chores:complete': { req: { choreId: string; date: string }; res: { balance: number } }
  'chores:uncomplete': { req: { choreId: string; date: string }; res: { balance: number } }

  'stars:balances': { req: void; res: StarBalanceDto[] }

  'lists:getAll': { req: void; res: ListDto[] }
  'lists:create': { req: { name: string; color: string; kind: ListKind }; res: ListDto }
  'lists:update': { req: { id: string; name?: string; color?: string }; res: ListDto }
  'lists:delete': { req: { id: string }; res: void }
  'listItems:add': { req: { listId: string; text: string }; res: ListItemDto }
  'listItems:toggle': { req: { id: string }; res: void }
  'listItems:delete': { req: { id: string }; res: void }
  'listItems:clearChecked': { req: { listId: string }; res: void }

  'meals:getRange': { req: { start: string; end: string }; res: MealSlotDto[] }
  'meals:set': { req: { date: string; slot: MealSlotKind; text: string | null }; res: void }
  'meals:getSyncStatus': {
    req: void
    res: {
      recipesMode: 'paprika' | 'mealie'
      mealieConfigured: boolean
      paprikaEmail: string | null
      lastSyncedAt: string | null
      lastError: string | null
    }
  }
  'meals:setMealieToken': { req: { token: string | null }; res: void }
  'meals:connectPaprika': { req: { email: string; password: string }; res: { email: string } }
  'meals:disconnectPaprika': { req: void; res: void }

  'rewards:list': { req: void; res: RewardDto[] }
  'rewards:create': { req: { title: string; costStars: number }; res: RewardDto }
  'rewards:update': { req: { id: string; title?: string; costStars?: number; active?: boolean }; res: RewardDto }
  'rewards:delete': { req: { id: string }; res: void }
  'rewards:redeem': { req: { rewardId: string; personId: string }; res: RedemptionDto }
  'rewards:redemptions': { req: void; res: RedemptionDto[] }
  'rewards:grant': { req: { redemptionId: string }; res: void }

  'camera:list': { req: void; res: { id: string; name: string; needsUrl?: boolean }[] }
  'camera:add': { req: { name: string; url: string }; res: { id: string; name: string } }
  'camera:remove': { req: { cameraId: string }; res: void }
  /** Start (or join) the stream; returns the playable URL and a per-viewer session id. */
  'camera:start': { req: { cameraId: string }; res: { wsUrl: string; sessionId: string } }
  /** Stop must present the session id from start — stale stops can't kill newer streams. */
  'camera:stop': { req: { sessionId: string }; res: void }

  'rss:getFeed': {
    req: { feedId: string }
    res: {
      feedId: string
      label: string
      items: { title: string; link: string | null; publishedAt: string | null }[]
      fetchedAt: string
    }
  }

  'birdnet:getDetections': {
    req: { url: string }
    res: {
      /** normalized origin the tile should persist */
      url: string
      label: string
      detections: {
        id: number
        commonName: string
        scientificName: string
        confidence: number
        timestamp: string
        /** osl-bird:// proxy URL for the species photo */
        image: string
      }[]
      fetchedAt: string
    }
  }

  'weather:get': {
    req: void
    res: {
      temperature: number
      code: number
      isDay: boolean
      unit: 'f' | 'c'
      label: string
      daily: { date: string; code: number; high: number; low: number; precipProb: number | null }[]
      fetchedAt: string
    } | null
  }
  'weather:searchCity': { req: { query: string }; res: { label: string; lat: number; lon: number }[] }

  'screensaver:pickFolder': { req: void; res: { folder: string | null } }
  'screensaver:listPhotos': { req: void; res: string[] }
  'screensaver:listPhotoMeta': { req: void; res: ScreensaverPhotoMeta[] }
  'screensaver:listEntries': { req: void; res: ScreensaverPhotoEntry[] }
  'screensaver:getThumb': { req: { name: string }; res: { name: string; dataUrl: string } }
  'screensaver:uploadPhoto': { req: { dataUrl: string; filename?: string }; res: ScreensaverPhotoEntry }
  'screensaver:deletePhoto': { req: { name: string }; res: void }
  'kiosk:previewScreensaver': { req: void; res: void }
  /** Renderer-reported user activity (throttled); drives idle detection on Linux. */
  'kiosk:activity': { req: void; res: void }
  'kiosk:openRecipes': { req: void; res: void }
  'kiosk:openGnomeSettings': { req: void; res: void }
  'kiosk:setTheme': { req: { dark: boolean }; res: void }
  'kiosk:getBrightness': { req: void; res: { supported: boolean; value: number | null; error?: string } }
  'kiosk:setBrightness': { req: { value: number }; res: { value: number } }

  'companion:getStatus': {
    req: void
    res: { running: boolean; port: number; urls: string[]; pairedCount: number; lastError: string | null }
  }
  /** Mints a fresh pairing token (parent-gated); the token only ever lives in the URL fragment. */
  'companion:issueToken': { req: void; res: { url: string } }
  'companion:unpairAll': { req: void; res: void }

  'auth:getStatus': { req: void; res: { pinSet: boolean; unlocked: boolean } }
  'auth:verifyPin': { req: { pin: string }; res: { valid: boolean } }
  'auth:setPin': { req: { pin: string | null }; res: void }
  'auth:lock': { req: void; res: void }

  'familyHub:getStatus': { req: void; res: FamilyHubStatusDto }
  'familyHub:join': {
    req: { serverUrl: string; inviteCode: string; displayName: string }
    res: FamilyHubStatusDto
  }
  'familyHub:updateDisplayName': { req: { displayName: string }; res: FamilyHubStatusDto }
  'familyHub:disconnect': { req: void; res: void }

  'goals:getTempleMonth': { req: { month: string }; res: TempleMonthDto }
  'goals:setTempleGoal': { req: { month: string; targetCount: number }; res: TempleMonthDto }
  'goals:adjustTempleCount': { req: { month: string; delta: 1 | -1 }; res: TempleMonthDto }
  'goals:listScriptureTracks': { req: void; res: ScriptureTrackDto[] }
  'goals:getScriptureMonth': { req: { month: string }; res: ScriptureMonthDto }
  'goals:createScriptureTrack': {
    req: { label: string; personId?: string | null; color?: string }
    res: ScriptureTrackDto
  }
  'goals:updateScriptureTrack': {
    req: { id: string; label?: string; color?: string; active?: boolean; sortOrder?: number }
    res: ScriptureTrackDto
  }
  'goals:deleteScriptureTrack': { req: { id: string }; res: void }
  'goals:toggleScriptureLog': { req: { trackId: string; date: string }; res: { completed: boolean } }

  'gratitude:listHouseholds': { req: { year: number }; res: GratitudeHouseholdDto[] }
  'gratitude:getTree': { req: { householdId?: string | null; year: number }; res: GratitudeTreeDto }
  'gratitude:createLeaf': { req: GratitudeCreateInput; res: GratitudeLeafDto }
  'gratitude:deleteLeaf': { req: { id: string }; res: void }
  'gratitude:getMedia': { req: { leafId: string }; res: { mimeType: string; dataUrl: string } }

  'bargains:list': { req: void; res: BargainFeedDto }
  'bargains:create': { req: BargainCreateInput; res: BargainPostDto }
  'bargains:update': { req: BargainUpdateInput; res: BargainPostDto }
  'bargains:markEnded': { req: { id: string }; res: BargainPostDto }
  'bargains:delete': { req: { id: string }; res: void }
  'bargains:getPhoto': { req: { postId: string }; res: BargainPhotoDto }

  'extensions:list': { req: void; res: InstalledExtensionDto[] }
  'extensions:installGitHub': { req: { repo: string }; res: InstalledExtensionDto }
  'extensions:installLocal': { req: { dirPath: string }; res: InstalledExtensionDto }
  'extensions:setEnabled': { req: { id: string; enabled: boolean }; res: InstalledExtensionDto }
  'extensions:uninstall': { req: { id: string; purgeData?: boolean }; res: void }
  'extensions:checkUpdates': { req: void; res: ExtensionUpdateInfoDto[] }
  'extensions:getSettings': { req: { id: string }; res: Record<string, unknown> }
  'extensions:setSettings': { req: { id: string; patch: Record<string, unknown> }; res: Record<string, unknown> }
  'extensions:invoke': { req: { extensionId: string; method: string; payload?: unknown }; res: unknown }

  'homeBg:get': { req: void; res: HomeBackgroundPhotoDto | null }
  'homeBg:pickFile': { req: void; res: HomeBackgroundPhotoDto | null }
  'homeBg:upload': { req: { dataUrl: string }; res: HomeBackgroundPhotoDto }
  'homeBg:clear': { req: void; res: void }

  'sync:now': { req: void; res: void }
  'sync:getStatus': {
    req: void
    res: {
      state: 'idle' | 'syncing' | 'error'
      lastError: string | null
      calendars: {
        id: string
        name: string
        provider: string
        lastSyncedAt: string | null
        syncError: string | null
      }[]
    }
  }
}

export type IpcChannel = keyof IpcContract
export type IpcReq<K extends IpcChannel> = IpcContract[K]['req']
export type IpcRes<K extends IpcChannel> = IpcContract[K]['res']

/** Channel prefixes the preload bridge will allow through. */
export const ALLOWED_CHANNEL_PREFIXES = [
  'app:',
  'settings:',
  'people:',
  'calendars:',
  'events:',
  'google:',
  'caldav:',
  'ics:',
  'sync:',
  'weather:',
  'auth:',
  'chores:',
  'stars:',
  'rewards:',
  'lists:',
  'listItems:',
  'meals:',
  'screensaver:',
  'kiosk:',
  'rss:',
  'camera:',
  'companion:',
  'birdnet:',
  'familyHub:',
  'goals:',
  'gratitude:',
  'bargains:',
  'extensions:',
  'homeBg:'
] as const

/** Envelope used for every invoke result so errors cross the bridge cleanly. */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } }

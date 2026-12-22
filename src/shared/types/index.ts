export type PersonRole = 'parent' | 'child'

export interface PersonDto {
  id: string
  name: string
  color: string
  role: PersonRole
  sortOrder: number
}

export interface PersonCreateInput {
  name: string
  color: string
  role: PersonRole
}

export interface PersonUpdateInput {
  id: string
  name?: string
  color?: string
  role?: PersonRole
  sortOrder?: number
}

export type CalendarProvider = 'local' | 'google' | 'ics' | 'caldav'

export interface CalendarDto {
  id: string
  provider: CalendarProvider
  name: string
  color: string
  readOnly: boolean
  visible: boolean
}

export interface CalendarCreateInput {
  name: string
  color: string
}

export interface CalendarUpdateInput {
  id: string
  name?: string
  color?: string
  visible?: boolean
}

export type RecurrenceFreq = 'daily' | 'weekly' | 'monthly' | 'yearly'

/** Simplified recurrence model used by the UI; converted to/from RRULE strings. */
export interface RecurrenceInput {
  freq: RecurrenceFreq
  interval?: number
  /** 0 = Monday ... 6 = Sunday (rrule convention) */
  byWeekdays?: number[]
  /** ISO date (inclusive last day the rule applies) */
  untilDate?: string
  count?: number
}

export type EventStatus = 'confirmed' | 'cancelled'

export interface EventDto {
  id: string
  calendarId: string
  title: string
  description: string | null
  location: string | null
  /** UTC ISO instant */
  startAt: string
  endAt: string
  /** IANA zone the event was created in */
  tz: string
  allDay: boolean
  rrule: string | null
  recurrence: RecurrenceInput | null
  recurringEventId: string | null
  originalStartAt: string | null
  status: EventStatus
  readOnly: boolean
  personIds: string[]
}

export interface OccurrenceDto {
  /** Unique per occurrence: `${eventId}|${occurrenceStart}` */
  key: string
  /** Row that holds this occurrence's data (exception row id if overridden) */
  eventId: string
  /** Master series row id (= eventId when not an exception) */
  masterId: string
  calendarId: string
  title: string
  location: string | null
  /** UTC ISO instants */
  start: string
  end: string
  allDay: boolean
  isRecurring: boolean
  readOnly: boolean
  /** Original (pre-override) start; the key used for `this`/`following` edits */
  occurrenceStart: string
  personIds: string[]
}

export interface EventPatch {
  title?: string
  description?: string | null
  location?: string | null
  start?: string
  end?: string
  tz?: string
  allDay?: boolean
  personIds?: string[]
  /** undefined = leave unchanged; null = remove recurrence */
  recurrence?: RecurrenceInput | null
}

export interface EventCreateInput {
  calendarId: string
  title: string
  description?: string | null
  location?: string | null
  start: string
  end: string
  tz: string
  allDay: boolean
  personIds: string[]
  recurrence?: RecurrenceInput | null
}

export type EditScope = 'this' | 'following' | 'all'

export interface EventUpdateInput {
  id: string
  scope: EditScope
  /** Required when scope is 'this' or 'following' on a recurring event */
  occurrenceStart?: string
  changes: EventPatch
}

export interface EventDeleteInput {
  id: string
  scope: EditScope
  occurrenceStart?: string
}

export type CalendarViewKind =
  | 'home'
  | 'day'
  | 'week'
  | 'month'
  | 'agenda'
  | 'chores'
  | 'lists'
  | 'goals'
  | 'gratitude'
  | 'bargains'
  | 'recipes'
  | 'comeFollowMe'

export type OptionalNavTab = 'chores' | 'lists' | 'goals' | 'gratitude' | 'bargains' | 'recipes'

export const OPTIONAL_NAV_TABS: readonly OptionalNavTab[] = [
  'chores',
  'lists',
  'goals',
  'gratitude',
  'bargains',
  'recipes'
] as const

export type VisibleTabsSettings = Record<OptionalNavTab, boolean>

export type NavLayoutMode = 'horizontal' | 'vertical'

export type NavShortcutTarget =
  | 'calendar'
  | 'chores'
  | 'lists'
  | 'goals'
  | 'gratitude'
  | 'bargains'
  | 'recipes'
  | 'settings'

export type HomeBackgroundSetting =
  | { kind: 'default' }
  | { kind: 'solid'; color: string }
  | { kind: 'gradient'; presetId: string }
  | { kind: 'photo' }

export interface HomeBackgroundPhotoDto {
  mimeType: string
  dataUrl: string
}

export type HomeTileType =
  | 'todayEvents'
  | 'weekAgenda'
  | 'weather'
  | 'choresProgress'
  | 'starBalances'
  | 'list'
  | 'meals'
  | 'clock'
  | 'photo'
  | 'news'
  | 'camera'
  | 'birdnet'
  | 'timer'
  | 'templeGoal'
  | 'scriptureStudy'
  | 'gratitudeTree'
  | 'bargainFinds'
  | 'comeFollowMe'
  | 'verseOfTheDay'
  | 'quoteOfTheDay'
  | 'imageOfTheWeek'
  | 'navShortcut'

export interface HomeTileConfig {
  /** 'list' tiles: which list to show */
  listId?: string
  /** 'news' tiles: which preset feed (see shared/rss.ts) */
  feedId?: string
  /** 'camera' tiles: which configured camera to stream */
  cameraId?: string
  /** 'birdnet' tiles: the BirdNET-Go base URL on the LAN */
  birdnetUrl?: string
  /** 'navShortcut' tiles: which screen or modal to open */
  target?: NavShortcutTarget
  /** Optional hex accent color (#RRGGBB) for soft-tinted tile styling */
  color?: string
}

export interface CameraDto {
  id: string
  name: string
  /** The stored URL could not be decrypted and was cleared; the camera must be re-added. */
  needsUrl?: boolean
}

export interface HomeTile {
  id: string
  type: HomeTileType
  /** grid cell coords (0-based) and spans */
  x: number
  y: number
  w: number
  h: number
  config?: HomeTileConfig
}

export type ListKind = 'grocery' | 'todo' | 'custom'

export interface ListItemDto {
  id: string
  text: string
  checked: boolean
  sortOrder: number
}

export interface ListDto {
  id: string
  name: string
  color: string
  kind: ListKind
  items: ListItemDto[]
}

export type MealSlotKind = 'breakfast' | 'lunch' | 'dinner' | 'snack'

export const MEAL_SLOTS: MealSlotKind[] = ['breakfast', 'lunch', 'dinner', 'snack']

export interface MealSlotDto {
  /** YYYY-MM-DD */
  date: string
  slot: MealSlotKind
  text: string
}

export type ChoreRoutine = 'morning' | 'evening' | null

export interface ChoreDto {
  id: string
  title: string
  icon: string | null
  personId: string
  starsValue: number
  /** null = one-time chore on anchorDate */
  recurrence: RecurrenceInput | null
  /** YYYY-MM-DD; first day the chore applies (and the only day for one-offs) */
  anchorDate: string
  routine: ChoreRoutine
  active: boolean
  sortOrder: number
}

export interface ChoreCreateInput {
  title: string
  personId: string
  starsValue: number
  recurrence?: RecurrenceInput | null
  anchorDate?: string
  routine?: ChoreRoutine
}

export interface ChoreUpdateInput {
  id: string
  title?: string
  personId?: string
  starsValue?: number
  recurrence?: RecurrenceInput | null
  anchorDate?: string
  routine?: ChoreRoutine
  active?: boolean
}

export interface DayChoreDto {
  choreId: string
  title: string
  icon: string | null
  personId: string
  starsValue: number
  routine: ChoreRoutine
  completed: boolean
}

export interface StarBalanceDto {
  personId: string
  balance: number
}

export interface RewardDto {
  id: string
  title: string
  icon: string | null
  costStars: number
  active: boolean
}

export interface RedemptionDto {
  id: string
  rewardId: string
  rewardTitle: string
  personId: string
  starsSpent: number
  redeemedAt: string
  status: 'pending' | 'granted'
}

export interface FamilyHubStatusDto {
  connected: boolean
  serverUrl: string
  groupName: string | null
  householdId: string | null
  displayName: string | null
  lastSyncedAt: string | null
  lastError: string | null
}

export interface TempleMonthDto {
  month: string
  connected: boolean
  optedIn: boolean
  myTarget: number | null
  myCompleted: number
  lastMonthTarget: number | null
  pooledTarget: number | null
  pooledCompleted: number | null
  syncedAt: string | null
  offline?: boolean
}

export interface ScriptureTrackDto {
  id: string
  label: string
  personId: string | null
  color: string
  sortOrder: number
  active: boolean
}

export interface ScriptureTrackMonthDto extends ScriptureTrackDto {
  /** ISO dates (YYYY-MM-DD) logged in the requested month */
  dates: string[]
  monthCount: number
  streak: number
  completedToday: boolean
}

export interface ScriptureMonthDto {
  month: string
  today: string
  daysInMonth: number
  tracks: ScriptureTrackMonthDto[]
}

export type GratitudeLeafKind = 'text' | 'drawing' | 'voice'

export interface GratitudeLeafDto {
  id: string
  householdId: string
  year: number
  authorMemberId: string | null
  authorName: string
  authorColor: string
  kind: GratitudeLeafKind
  textBody: string | null
  caption: string | null
  mediaMime: string | null
  hasMedia: boolean
  durationMs: number | null
  createdAt: string
}

export interface GratitudeHouseholdDto {
  householdId: string
  displayName: string
  isSelf: boolean
  leafCount: number
}

export interface GratitudeTreeDto {
  householdId: string
  displayName: string
  year: number
  isSelf: boolean
  years: number[]
  leaves: GratitudeLeafDto[]
  offline?: boolean
}

export interface GratitudeCreateInput {
  year: number
  authorMemberId?: string | null
  authorName: string
  authorColor: string
  kind: GratitudeLeafKind
  textBody?: string | null
  caption?: string | null
  mediaDataUrl?: string | null
  durationMs?: number | null
}

export type BargainMode = 'structured' | 'note'

export interface BargainPostDto {
  id: string
  householdId: string
  householdName: string
  isMine: boolean
  mode: BargainMode
  itemName: string | null
  store: string | null
  price: string | null
  couponCode: string | null
  notes: string | null
  bodyText: string | null
  photoMime: string | null
  hasPhoto: boolean
  isOngoing: boolean
  expiresAt: string | null
  endedAt: string | null
  endedByName: string | null
  isExpired: boolean
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface BargainFeedDto {
  connected: boolean
  posts: BargainPostDto[]
  stores: string[]
  offline?: boolean
}

export interface BargainCreateInput {
  mode: BargainMode
  itemName?: string | null
  store?: string | null
  price?: string | null
  couponCode?: string | null
  notes?: string | null
  bodyText?: string | null
  isOngoing?: boolean
  expiresAt?: string | null
  photoDataUrl?: string | null
}

export interface BargainUpdateInput {
  id: string
  mode?: BargainMode
  itemName?: string | null
  store?: string | null
  price?: string | null
  couponCode?: string | null
  notes?: string | null
  bodyText?: string | null
  isOngoing?: boolean
  expiresAt?: string | null
  photoDataUrl?: string | null
  removePhoto?: boolean
}

export interface BargainPhotoDto {
  mimeType: string
  dataUrl: string
}

export interface ScreensaverPhotoEntry {
  name: string
  sizeBytes: number
  mtimeMs: number
}

export interface GospelComeFollowMeDto {
  title: string
  dateRange: string | null
  volume: string | null
  startDate: string | null
  endDate: string | null
  href: string | null
  imageDataUrl: string | null
}

export interface GospelVerseDto {
  date: string | null
  reference: string
  text: string
  href: string | null
}

export interface GospelQuoteDto {
  date: string | null
  author: string
  text: string
  href: string | null
  imageDataUrl: string | null
}

export interface GospelImageOfWeekDto {
  title: string
  artist: string | null
  startDate: string | null
  endDate: string | null
  scriptureUri: string | null
  imageDataUrl: string | null
}

export interface GospelDailyDto {
  connected: boolean
  date: string
  fetchedAt: string | null
  comeFollowMe: GospelComeFollowMeDto | null
  verseOfTheDay: GospelVerseDto | null
  quoteOfTheDay: GospelQuoteDto | null
  imageOfTheWeek: GospelImageOfWeekDto | null
}

export interface AppSettings {
  /** 0 = Sunday, 1 = Monday */
  weekStartsOn: 0 | 1
  defaultView: CalendarViewKind
  timeFormat: '12h' | '24h'
  temperatureUnit: 'f' | 'c'
  /** 'auto' = dark from sunset to sunrise (sun times from the weather location) */
  theme: 'light' | 'dark' | 'auto'
  /** Relative kiosk text size multiplier (0.85..1.35, default 1) */
  textScale: number
  weather: { lat: number; lon: number; label: string } | null
  sleep: { enabled: boolean; start: string; end: string }
  screensaver: { folder: string | null; idleMinutes: number }
  launchOnStartup: boolean
  homeLayout: HomeTile[]
  /** LAN companion web app (phones editing lists/meals/chores) */
  companion: { enabled: boolean; port: number }
  /** Recipes tab default mode and Mealie URL */
  recipesMode: 'paprika' | 'mealie'
  mealieUrl: string
  /** Family Gratitude Tree sharing & kid-safety preferences */
  gratitude: { shareWithFamily: boolean; pinGateAdd: boolean }
  /** Which optional app tabs appear in the kiosk top bar */
  visibleTabs: VisibleTabsSettings
  /** Top horizontal bar vs. left vertical sidebar (hidden on Home) */
  navLayout: NavLayoutMode
  /** Custom background shown on the Home screen */
  homeBackground: HomeBackgroundSetting
}

import { DEFAULT_HOME_LAYOUT } from '../home'

export const DEFAULT_SETTINGS: AppSettings = {
  weekStartsOn: 0,
  defaultView: 'home',
  timeFormat: '12h',
  temperatureUnit: 'f',
  theme: 'auto',
  textScale: 1,
  weather: null,
  sleep: { enabled: false, start: '21:30', end: '06:30' },
  screensaver: { folder: null, idleMinutes: 10 },
  launchOnStartup: false,
  homeLayout: DEFAULT_HOME_LAYOUT,
  companion: { enabled: false, port: 8420 },
  recipesMode: 'paprika',
  mealieUrl: '',
  gratitude: { shareWithFamily: true, pinGateAdd: false },
  visibleTabs: {
    chores: true,
    lists: true,
    goals: true,
    gratitude: true,
    bargains: true,
    recipes: true
  },
  navLayout: 'horizontal',
  homeBackground: { kind: 'default' }
}

/** Touch-friendly person color palette (Skylight-style) */
export const PERSON_COLORS = [
  '#E5484D', // red
  '#F76B15', // orange
  '#FFB224', // amber
  '#46A758', // green
  '#12A594', // teal
  '#0091FF', // blue
  '#6E56CF', // violet
  '#D6409F', // pink
  '#8E4EC6', // purple
  '#00749E' // deep cyan
] as const

export const CALENDAR_COLORS = PERSON_COLORS

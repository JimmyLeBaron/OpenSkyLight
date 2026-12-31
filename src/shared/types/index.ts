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

import type { ExtensionTileType, ExtensionViewKind } from '../extensions'

export type BuiltinCalendarViewKind =
  | 'home'
  | 'day'
  | 'week'
  | 'month'
  | 'agenda'
  | 'chores'
  | 'goals'
  | 'lists'
  | 'recipes'

export type CalendarViewKind = BuiltinCalendarViewKind | ExtensionViewKind

export type OptionalNavTab = 'chores' | 'goals' | 'lists' | 'recipes'

export const OPTIONAL_NAV_TABS: readonly OptionalNavTab[] = [
  'chores',
  'goals',
  'lists',
  'recipes'
] as const

export type VisibleTabsSettings = Record<OptionalNavTab, boolean>

export type NavLayoutMode = 'horizontal' | 'vertical'

export type NavShortcutTarget =
  | 'calendar'
  | 'chores'
  | 'goals'
  | 'lists'
  | 'recipes'
  | 'settings'

export type HomeBackgroundSetting =
  | { kind: 'default' }
  | { kind: 'solid'; color: string }
  | { kind: 'gradient'; presetId: string }
  | { kind: 'photo' }

export type HomeBackgroundVariant = 'light' | 'dark'

export interface HomeBackgroundPhotoDto {
  mimeType: string
  dataUrl: string
}

export interface HomeBackgroundPhotosDto {
  light: HomeBackgroundPhotoDto | null
  dark: HomeBackgroundPhotoDto | null
}

export type BuiltinHomeTileType =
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
  | 'timer'
  | 'navShortcut'
  | 'goalsOverview'
  | 'goalSpotlight'
  | 'mealieDinner'

export type HomeTileType = BuiltinHomeTileType | ExtensionTileType

export interface HomeTileConfig {
  /** 'list' tiles: which list to show */
  listId?: string
  /** 'news' tiles: which preset feed (see shared/rss.ts) */
  feedId?: string
  /** 'camera' tiles: which configured camera to stream */
  cameraId?: string
  /** 'goalSpotlight' tiles: which goal to spotlight */
  goalId?: string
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

export interface HomePage {
  id: string
  name: string
  tiles: HomeTile[]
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

export interface MealieDinnerItemDto {
  mealPlanId: number
  /** YYYY-MM-DD */
  date: string
  title: string
  text: string
  recipeId: string | null
  recipeSlug: string | null
  recipeName: string
  hasImage: boolean
  servings: string | null
  prepTime: string | null
  cookTime: string | null
  totalTime: string | null
  tags: string[]
  recipeUrl: string | null
  completed: boolean
  completedAt: string | null
}

export interface MealieDinnerDashboardDto {
  configured: boolean
  mealieUrl: string
  today: string
  tonight: MealieDinnerItemDto[]
  upcoming: MealieDinnerItemDto[]
  fetchedAt: string | null
  stale?: boolean
  error?: string | null
}

export interface MealieMovePreviewDto {
  mealPlanId: number
  recipeName: string
  currentDate: string
  proposedDate: string | null
  daysForward: number | null
  openDates: { date: string; daysForward: number }[]
  message: string
}

export interface MealieMoveResultDto {
  mealPlanId: number
  recipeName: string
  originalDate: string
  newDate: string
  message: string
}

export interface MealieHistoryItemDto {
  id: string
  kind: 'made' | 'moved'
  mealPlanId: number
  recipeName: string
  date: string
  newDate?: string | null
  timestamp: string
  status?: string
}

export type ChoreRoutine = 'morning' | 'evening' | null

export interface ChoreDto {
  id: string
  title: string
  icon: string | null
  personId: string
  personIds: string[]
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
  personId?: string
  personIds?: string[]
  starsValue: number
  recurrence?: RecurrenceInput | null
  anchorDate?: string
  routine?: ChoreRoutine
}

export interface ChoreUpdateInput {
  id: string
  title?: string
  personId?: string
  personIds?: string[]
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

export interface ScreensaverPhotoEntry {
  name: string
  sizeBytes: number
  mtimeMs: number
}

export interface ScreensaverPhotoMeta {
  url: string
  width: number
  height: number
}

import { DEFAULT_AUTO_BRIGHTNESS, type AutoBrightnessSettings } from '../autoBrightness'

export type {
  AutoBrightnessCurvePoint,
  AutoBrightnessSettings,
  AutoBrightnessState,
  AutoBrightnessStatus
} from '../autoBrightness'
export { DEFAULT_AUTO_BRIGHTNESS } from '../autoBrightness'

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
  /** Webcam-driven adaptive display brightness settings */
  autoBrightness: AutoBrightnessSettings
  weather: { lat: number; lon: number; label: string } | null
  sleep: { enabled: boolean; start: string; end: string }
  screensaver: { folder: string | null; idleMinutes: number }
  launchOnStartup: boolean
  homeLayout: HomeTile[]
  /** Named multi-page Home screens (falls back to single-page homeLayout when upgrading) */
  homePages?: HomePage[]
  /** LAN companion web app (phones editing lists/meals/chores) */
  companion: { enabled: boolean; port: number }
  /** Recipes tab default mode and Mealie URL */
  recipesMode: 'paprika' | 'mealie'
  mealieUrl: string
  /** Which optional app tabs appear in the kiosk top bar */
  visibleTabs: VisibleTabsSettings
  /** Per-extension navigation tab visibility keyed by `ext:<extId>:<pageId>` (omitted = visible) */
  extensionNavTabs: Record<string, boolean>
  /** Automatically update installed extensions in the background with rollback on load error */
  autoUpdateExtensions: boolean
  /** Top horizontal bar vs. left vertical sidebar (hidden on Home) */
  navLayout: NavLayoutMode
  /** Custom background shown on the Home screen */
  homeBackground: HomeBackgroundSetting
}

import { DEFAULT_HOME_LAYOUT, DEFAULT_HOME_PAGES } from '../home'

export const DEFAULT_SETTINGS: AppSettings = {
  weekStartsOn: 0,
  defaultView: 'home',
  timeFormat: '12h',
  temperatureUnit: 'f',
  theme: 'auto',
  textScale: 1,
  autoBrightness: DEFAULT_AUTO_BRIGHTNESS,
  weather: null,
  sleep: { enabled: false, start: '21:30', end: '06:30' },
  screensaver: { folder: null, idleMinutes: 10 },
  launchOnStartup: false,
  homeLayout: DEFAULT_HOME_LAYOUT,
  homePages: DEFAULT_HOME_PAGES,
  companion: { enabled: false, port: 8420 },
  recipesMode: 'paprika',
  mealieUrl: '',
  visibleTabs: {
    chores: true,
    goals: true,
    lists: true,
    recipes: true
  },
  extensionNavTabs: {},
  autoUpdateExtensions: true,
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

export type GoalTrackingKind = 'streak' | 'periodic' | 'numeric' | 'milestones'
export type GoalPeriodKind = 'week' | 'month'

export interface GoalMilestoneDto {
  id: string
  goalId: string
  title: string
  completed: boolean
  completedAt: string | null
  sortOrder: number
}

export interface GoalPeriodEntryDto {
  periodKey: string
  label: string
  completedCount: number
  targetCount: number
}

export interface GoalDto {
  id: string
  title: string
  description: string | null
  trackingKind: GoalTrackingKind
  personIds: string[]
  /** Live color: single assigned person's color when personIds.length === 1, else stored color */
  color: string
  periodKind: GoalPeriodKind | null
  targetValue: number | null
  currentValue: number
  unit: string | null
  stepValue: number
  targetDate: string | null
  pinned: boolean
  completedAt: string | null
  archivedAt: string | null
  sortOrder: number
  createdAt: string
  updatedAt: string
  streak: number
  longestStreak: number
  completedToday: boolean
  month: string
  monthDates: string[]
  totalLoggedDays: number
  currentPeriodKey: string | null
  currentPeriodLabel: string | null
  periodCompleted: number
  periodTarget: number
  periodHistory: GoalPeriodEntryDto[]
  milestones: GoalMilestoneDto[]
}

export interface GoalCreateInput {
  title: string
  description?: string | null
  trackingKind: GoalTrackingKind
  personIds?: string[]
  color?: string
  periodKind?: GoalPeriodKind | null
  targetValue?: number | null
  currentValue?: number
  unit?: string | null
  stepValue?: number
  targetDate?: string | null
  pinned?: boolean
  milestoneTitles?: string[]
}

export interface GoalUpdateInput {
  id: string
  title?: string
  description?: string | null
  personIds?: string[]
  color?: string
  periodKind?: GoalPeriodKind | null
  targetValue?: number | null
  currentValue?: number
  unit?: string | null
  stepValue?: number
  targetDate?: string | null
  pinned?: boolean
  completed?: boolean
  archived?: boolean
  sortOrder?: number
}

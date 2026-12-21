import type { ComponentType } from 'react'
import type { CalendarViewKind, HomeTileType } from '@shared/types'
import {
  BargainFindsTile,
  BirdNetTile,
  CameraTile,
  TimerTile,
  ChoresProgressTile,
  ClockTile,
  ComeFollowMeTile,
  GratitudeTreeTile,
  ImageOfTheWeekTile,
  ListTile,
  MealsTile,
  NavShortcutTile,
  NewsTile,
  PhotoTile,
  QuoteOfTheDayTile,
  ScriptureStudyTile,
  StarBalancesTile,
  TempleGoalTile,
  TodayEventsTile,
  VerseOfTheDayTile,
  WeatherTile,
  WeekAgendaTile,
  type TileProps
} from './tiles'

export type TileAppGroup =
  | 'calendar'
  | 'gospel'
  | 'goals'
  | 'chores'
  | 'kitchen'
  | 'media'
  | 'navigation'

export interface TileAppGroupMeta {
  id: TileAppGroup
  label: string
  subtitle: string
}

export const TILE_APP_GROUPS: readonly TileAppGroupMeta[] = [
  { id: 'calendar', label: 'Calendar', subtitle: 'Daily schedule and upcoming week' },
  { id: 'gospel', label: 'Gospel Library', subtitle: 'Come, Follow Me, daily verse, quote, and artwork' },
  { id: 'goals', label: 'Family Goals & Gratitude', subtitle: 'Temple goal, scripture study, and gratitude tree' },
  { id: 'chores', label: 'Chores, Lists & Deals', subtitle: 'Chores, star balances, lists, and bargain finds' },
  { id: 'kitchen', label: 'Meals & Kitchen', subtitle: 'Meal plan and countdown timers' },
  { id: 'media', label: 'Media & Smart Home', subtitle: 'Photos, news, cameras, and BirdNET-Go' },
  { id: 'navigation', label: 'Navigation & Utilities', subtitle: 'App shortcuts, weather, and clock' }
] as const

export interface TileMeta {
  label: string
  description: string
  group: TileAppGroup
  component: ComponentType<TileProps>
  /** view-mode tap navigates here */
  navTarget?: CalendarViewKind
  /** tile contains interactive buttons, so HomeView renders a div wrapper instead of button */
  interactive?: boolean
  /** edge-to-edge media tile with no inner padding or card border */
  fullBleed?: boolean
}

export const TILE_REGISTRY: Record<HomeTileType, TileMeta> = {
  todayEvents: {
    label: "Today's events",
    description: 'Everything on the calendar today',
    group: 'calendar',
    component: TodayEventsTile,
    navTarget: 'day'
  },
  weekAgenda: {
    label: 'This week',
    description: 'A compact 7-day agenda',
    group: 'calendar',
    component: WeekAgendaTile,
    navTarget: 'agenda'
  },
  weather: {
    label: 'Weather',
    description: 'Current conditions and forecast',
    group: 'navigation',
    component: WeatherTile
  },
  choresProgress: {
    label: 'Chores progress',
    description: "Each person's chores for today",
    group: 'chores',
    component: ChoresProgressTile,
    navTarget: 'chores'
  },
  starBalances: {
    label: 'Star balances',
    description: 'Stars earned by each child',
    group: 'chores',
    component: StarBalancesTile,
    navTarget: 'chores'
  },
  list: {
    label: 'List',
    description: 'Unchecked items from a list you pick',
    group: 'chores',
    component: ListTile,
    navTarget: 'lists'
  },
  meals: {
    label: 'Meals today',
    description: "Today's meal plan",
    group: 'kitchen',
    component: MealsTile,
    navTarget: 'week'
  },
  clock: {
    label: 'Clock',
    description: 'Time and date',
    group: 'navigation',
    component: ClockTile
  },
  photo: {
    label: 'Photo',
    description: 'Cycling photos from your screensaver folder',
    group: 'media',
    component: PhotoTile
  },
  news: {
    label: 'News headlines',
    description: 'Top stories from a news feed you pick',
    group: 'media',
    component: NewsTile
  },
  camera: {
    label: 'Camera',
    description: 'Live view from an IP camera (RTSP)',
    group: 'media',
    component: CameraTile
  },
  birdnet: {
    label: 'Birds',
    description: 'Recent detections from your BirdNET-Go',
    group: 'media',
    component: BirdNetTile
  },
  timer: {
    label: 'Timers',
    description: 'Countdown timers — set by tap or voice',
    group: 'kitchen',
    component: TimerTile,
    interactive: true
  },
  templeGoal: {
    label: 'Temple goal',
    description: 'Shared monthly family temple attendance',
    group: 'goals',
    component: TempleGoalTile,
    navTarget: 'goals',
    interactive: true
  },
  scriptureStudy: {
    label: 'Scripture study',
    description: "Today's household scripture study check-offs",
    group: 'goals',
    component: ScriptureStudyTile,
    navTarget: 'goals',
    interactive: true
  },
  gratitudeTree: {
    label: 'Gratitude tree',
    description: 'Recent family gratitude leaves and quick add',
    group: 'goals',
    component: GratitudeTreeTile,
    navTarget: 'gratitude',
    interactive: true
  },
  bargainFinds: {
    label: 'Bargain finds',
    description: 'Shared grocery deals across the family group',
    group: 'chores',
    component: BargainFindsTile,
    navTarget: 'bargains',
    interactive: true
  },
  comeFollowMe: {
    label: 'Come, Follow Me',
    description: "This week's scripture reading — tap to open lesson",
    group: 'gospel',
    component: ComeFollowMeTile,
    navTarget: 'comeFollowMe'
  },
  verseOfTheDay: {
    label: 'Verse of the Day',
    description: 'Daily scripture verse from this week’s reading',
    group: 'gospel',
    component: VerseOfTheDayTile
  },
  quoteOfTheDay: {
    label: 'Quote of the Day',
    description: 'Daily quote from General Conference',
    group: 'gospel',
    component: QuoteOfTheDayTile
  },
  imageOfTheWeek: {
    label: 'Image of the Week',
    description: 'Weekly curated artwork of Jesus Christ',
    group: 'gospel',
    component: ImageOfTheWeekTile,
    fullBleed: true
  },
  navShortcut: {
    label: 'App shortcut',
    description: 'Big navigation button to jump to any screen',
    group: 'navigation',
    component: NavShortcutTile,
    interactive: true
  }
}

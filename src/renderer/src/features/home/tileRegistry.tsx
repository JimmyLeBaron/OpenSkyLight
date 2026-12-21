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

export interface TileMeta {
  label: string
  description: string
  component: ComponentType<TileProps>
  /** view-mode tap navigates here */
  navTarget?: CalendarViewKind
  /** tile contains interactive buttons, so HomeView renders a div wrapper instead of button */
  interactive?: boolean
}

export const TILE_REGISTRY: Record<HomeTileType, TileMeta> = {
  todayEvents: {
    label: "Today's events",
    description: 'Everything on the calendar today',
    component: TodayEventsTile,
    navTarget: 'day'
  },
  weekAgenda: {
    label: 'This week',
    description: 'A compact 7-day agenda',
    component: WeekAgendaTile,
    navTarget: 'agenda'
  },
  weather: {
    label: 'Weather',
    description: 'Current conditions and forecast',
    component: WeatherTile
  },
  choresProgress: {
    label: 'Chores progress',
    description: "Each person's chores for today",
    component: ChoresProgressTile,
    navTarget: 'chores'
  },
  starBalances: {
    label: 'Star balances',
    description: 'Stars earned by each child',
    component: StarBalancesTile,
    navTarget: 'chores'
  },
  list: {
    label: 'List',
    description: 'Unchecked items from a list you pick',
    component: ListTile,
    navTarget: 'lists'
  },
  meals: {
    label: 'Meals today',
    description: "Today's meal plan",
    component: MealsTile,
    navTarget: 'week'
  },
  clock: {
    label: 'Clock',
    description: 'Time and date',
    component: ClockTile
  },
  photo: {
    label: 'Photo',
    description: 'Cycling photos from your screensaver folder',
    component: PhotoTile
  },
  news: {
    label: 'News headlines',
    description: 'Top stories from a news feed you pick',
    component: NewsTile
  },
  camera: {
    label: 'Camera',
    description: 'Live view from an IP camera (RTSP)',
    component: CameraTile
  },
  birdnet: {
    label: 'Birds',
    description: 'Recent detections from your BirdNET-Go',
    component: BirdNetTile
  },
  timer: {
    label: 'Timers',
    description: 'Countdown timers — set by tap or voice',
    component: TimerTile,
    interactive: true
  },
  templeGoal: {
    label: 'Temple goal',
    description: 'Shared monthly family temple attendance',
    component: TempleGoalTile,
    navTarget: 'goals',
    interactive: true
  },
  scriptureStudy: {
    label: 'Scripture study',
    description: "Today's household scripture study check-offs",
    component: ScriptureStudyTile,
    navTarget: 'goals',
    interactive: true
  },
  gratitudeTree: {
    label: 'Gratitude tree',
    description: 'Recent family gratitude leaves and quick add',
    component: GratitudeTreeTile,
    navTarget: 'gratitude',
    interactive: true
  },
  bargainFinds: {
    label: 'Bargain finds',
    description: 'Shared grocery deals across the family group',
    component: BargainFindsTile,
    navTarget: 'bargains',
    interactive: true
  },
  comeFollowMe: {
    label: 'Come, Follow Me',
    description: "This week's scripture reading — tap to open lesson",
    component: ComeFollowMeTile,
    navTarget: 'comeFollowMe'
  },
  verseOfTheDay: {
    label: 'Verse of the Day',
    description: 'Daily scripture verse from this week’s reading',
    component: VerseOfTheDayTile
  },
  quoteOfTheDay: {
    label: 'Quote of the Day',
    description: 'Daily quote from General Conference',
    component: QuoteOfTheDayTile
  },
  imageOfTheWeek: {
    label: 'Image of the Week',
    description: 'Weekly curated artwork of Jesus Christ',
    component: ImageOfTheWeekTile
  },
  navShortcut: {
    label: 'App shortcut',
    description: 'Big navigation button to jump to any screen',
    component: NavShortcutTile,
    interactive: true
  }
}

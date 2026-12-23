import type { ComponentType } from 'react'
import type { BuiltinHomeTileType, CalendarViewKind, HomeTileType } from '@shared/types'
import {
  extensionTileType,
  extensionViewId,
  parseExtensionTileType,
  type InstalledExtensionDto
} from '@shared/extensions'
import type { TileSpec } from '@shared/home'
import {
  BargainFindsTile,
  BirdNetTile,
  CameraTile,
  TimerTile,
  ChoresProgressTile,
  ClockTile,
  GratitudeTreeTile,
  ListTile,
  MealsTile,
  NavShortcutTile,
  NewsTile,
  PhotoTile,
  ScriptureStudyTile,
  StarBalancesTile,
  TempleGoalTile,
  TodayEventsTile,
  WeatherTile,
  WeekAgendaTile,
  type TileProps
} from './tiles'

export type TileAppGroup =
  | 'calendar'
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

export const TILE_REGISTRY: Record<BuiltinHomeTileType, TileMeta> = {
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
  navShortcut: {
    label: 'App shortcut',
    description: 'Big navigation button to jump to any screen',
    group: 'navigation',
    component: NavShortcutTile,
    interactive: true
  }
}

export interface ResolvedTileMeta {
  label: string
  description: string
  navTarget?: CalendarViewKind
  interactive?: boolean
  fullBleed?: boolean
}

export function buildExtensionTileSpecs(extensions: InstalledExtensionDto[]): Record<string, TileSpec> {
  const specs: Record<string, TileSpec> = {}
  for (const ext of extensions) {
    for (const tile of ext.manifest.tiles) {
      specs[extensionTileType(ext.id, tile.id)] = {
        minW: tile.minW,
        minH: tile.minH,
        defaultW: tile.defaultW,
        defaultH: tile.defaultH,
        allowMultiple: tile.allowMultiple,
        configKeys: ['color']
      }
    }
  }
  return specs
}

export function resolveTileMeta(type: HomeTileType, extensions: InstalledExtensionDto[]): ResolvedTileMeta {
  if (type in TILE_REGISTRY) {
    return TILE_REGISTRY[type as BuiltinHomeTileType]
  }
  const parsed = parseExtensionTileType(type)
  if (parsed) {
    const ext = extensions.find((e) => e.id === parsed.extensionId)
    const tileDef = ext?.manifest.tiles.find((t) => t.id === parsed.tileId)
    if (ext && tileDef) {
      return {
        label: tileDef.label,
        description: tileDef.description,
        navTarget: ext.enabled && tileDef.navPageId ? extensionViewId(ext.id, tileDef.navPageId) : undefined,
        interactive: tileDef.interactive,
        fullBleed: tileDef.fullBleed
      }
    }
    return {
      label: parsed.tileId,
      description: `Extension "${parsed.extensionId}"`
    }
  }
  return { label: String(type), description: '' }
}

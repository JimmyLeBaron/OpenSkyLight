import type { HomeBackgroundPhotoDto, HomeBackgroundPhotosDto, NavShortcutTarget } from './types'

export interface ColorSwatch {
  id: string
  label: string
  hex: string
}

/** Curated warm & calm accent colors for per-tile soft tinting (light & dark mode safe). */
export const TILE_COLOR_SWATCHES: readonly ColorSwatch[] = [
  { id: 'ember', label: 'Terracotta', hex: '#E06D3B' },
  { id: 'amber', label: 'Sunbeam', hex: '#D99B26' },
  { id: 'sage', label: 'Sage', hex: '#4F8A64' },
  { id: 'teal', label: 'Eucalyptus', hex: '#2B8A82' },
  { id: 'sky', label: 'Sky', hex: '#3B82C4' },
  { id: 'indigo', label: 'Indigo', hex: '#5B62C4' },
  { id: 'plum', label: 'Plum', hex: '#8E52A8' },
  { id: 'rose', label: 'Rose', hex: '#C95B82' },
  { id: 'berry', label: 'Crimson', hex: '#C44854' },
  { id: 'sand', label: 'Warm Sand', hex: '#A6845B' },
  { id: 'slate', label: 'Slate', hex: '#5A6B7C' },
  { id: 'moss', label: 'Olive', hex: '#738246' }
] as const

export interface GradientPreset {
  id: string
  label: string
  cssLight: string
  cssDark: string
  /** Whether the light-mode version of this gradient is visually dark (needs light header text). */
  darkInLightMode?: boolean
}

export const HOME_GRADIENT_PRESETS: readonly GradientPreset[] = [
  {
    id: 'sunrise-linen',
    label: 'Sunrise Linen',
    cssLight: 'linear-gradient(135deg, #FBF1E3 0%, #F5DEC9 52%, #E8D5C4 100%)',
    cssDark: 'linear-gradient(135deg, #2A201B 0%, #33251E 52%, #241C19 100%)'
  },
  {
    id: 'sage-mist',
    label: 'Sage Mist',
    cssLight: 'linear-gradient(135deg, #EBF3EC 0%, #D4E4D8 55%, #C5D9CE 100%)',
    cssDark: 'linear-gradient(135deg, #1A261F 0%, #203028 55%, #17221E 100%)'
  },
  {
    id: 'coastal-slate',
    label: 'Coastal Breeze',
    cssLight: 'linear-gradient(135deg, #E8F1F8 0%, #D1E1F0 55%, #C4D6EA 100%)',
    cssDark: 'linear-gradient(135deg, #182330 0%, #1F2E40 55%, #16202C 100%)'
  },
  {
    id: 'warm-dusk',
    label: 'Warm Dusk',
    cssLight: 'linear-gradient(135deg, #F6E6EA 0%, #EBD7E4 50%, #D9D6EB 100%)',
    cssDark: 'linear-gradient(135deg, #2B1F27 0%, #292033 50%, #1E1D2E 100%)'
  },
  {
    id: 'forest-twilight',
    label: 'Forest Twilight',
    cssLight: 'linear-gradient(135deg, #29443A 0%, #1E3530 55%, #172625 100%)',
    cssDark: 'linear-gradient(135deg, #1A2D26 0%, #142320 55%, #0F1A19 100%)',
    darkInLightMode: true
  },
  {
    id: 'midnight-sky',
    label: 'Midnight Sky',
    cssLight: 'linear-gradient(135deg, #1E293B 0%, #24344D 50%, #172033 100%)',
    cssDark: 'linear-gradient(135deg, #111827 0%, #172235 50%, #0D1321 100%)',
    darkInLightMode: true
  }
] as const

export const HOME_SOLID_SWATCHES: readonly ColorSwatch[] = [
  { id: 'linen', label: 'Warm Linen', hex: '#F3E9DC' },
  { id: 'sage-wash', label: 'Soft Sage', hex: '#DDE8DE' },
  { id: 'mist-blue', label: 'Mist Blue', hex: '#DCE7F2' },
  { id: 'blush', label: 'Soft Clay', hex: '#F0DFDB' },
  { id: 'sandstone', label: 'Sandstone', hex: '#E6DCCF' },
  { id: 'slate-deep', label: 'Deep Slate', hex: '#2A3441' },
  { id: 'pine-deep', label: 'Deep Pine', hex: '#20362F' },
  { id: 'plum-deep', label: 'Deep Plum', hex: '#312336' }
] as const

export interface NavShortcutMeta {
  target: NavShortcutTarget
  label: string
  description: string
}

export const NAV_SHORTCUT_TARGETS: readonly NavShortcutMeta[] = [
  { target: 'calendar', label: 'Calendar', description: 'Open the family calendar' },
  { target: 'chores', label: 'Chores', description: 'Daily chores and stars' },
  { target: 'goals', label: 'Goals', description: 'Personal and family goals' },
  { target: 'lists', label: 'Lists', description: 'Grocery and to-do lists' },
  { target: 'recipes', label: 'Recipes', description: 'Mealie / Paprika recipes' },
  { target: 'settings', label: 'Settings', description: 'Kiosk settings & display' }
] as const

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/

export function isValidHexColor(value: string | undefined | null): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value)
}

export function gradientPresetById(id: string): GradientPreset | undefined {
  return HOME_GRADIENT_PRESETS.find((g) => g.id === id)
}

/** Simple perceived luminance check (0..1) so headers over solid colors stay high contrast. */
export function isDarkHex(hex: string): boolean {
  if (!isValidHexColor(hex)) return false
  const r = parseInt(hex.slice(1, 3), 16) / 255
  const g = parseInt(hex.slice(3, 5), 16) / 255
  const b = parseInt(hex.slice(5, 7), 16) / 255
  const lum = 0.299 * r + 0.587 * g + 0.114 * b
  return lum < 0.48
}

/** Selects the wallpaper for the current theme, falling back to the other variant if only one is set. */
export function resolveActiveHomeBackgroundPhoto(
  photos: HomeBackgroundPhotosDto | null | undefined,
  isDarkTheme: boolean
): HomeBackgroundPhotoDto | null {
  if (!photos) return null
  if (isDarkTheme) return photos.dark ?? photos.light ?? null
  return photos.light ?? photos.dark ?? null
}

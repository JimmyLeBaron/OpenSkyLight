import { describe, expect, it } from 'vitest'
import { sanitizeLayout, TILE_SPECS } from '../../src/shared/home'
import {
  gradientPresetById,
  HOME_GRADIENT_PRESETS,
  isDarkHex,
  isValidHexColor,
  NAV_SHORTCUT_TARGETS,
  resolveActiveHomeBackgroundPhoto,
  TILE_COLOR_SWATCHES
} from '../../src/shared/homeTheme'
import { homeBgUploadSchema, homeBgVariantInputSchema, settingsPatchSchema } from '../../src/shared/ipc/schemas'

describe('homeTheme and home redesign layout rules', () => {
  it('validates hex colors and perceived darkness', () => {
    expect(isValidHexColor('#E06D3B')).toBe(true)
    expect(isValidHexColor('#1e293b')).toBe(true)
    expect(isValidHexColor('red')).toBe(false)
    expect(isValidHexColor('#123')).toBe(false)
    expect(isDarkHex('#1E293B')).toBe(true)
    expect(isDarkHex('#F3E9DC')).toBe(false)
    expect(TILE_COLOR_SWATCHES.every((s) => isValidHexColor(s.hex))).toBe(true)
    expect(HOME_GRADIENT_PRESETS.every((g) => gradientPresetById(g.id)?.id === g.id)).toBe(true)
  })

  it('allows color on every tile type and validates navShortcut targets in sanitizeLayout', () => {
    for (const spec of Object.values(TILE_SPECS)) {
      expect(spec.configKeys).toContain('color')
    }
    const sanitized = sanitizeLayout([
      { id: 't1', type: 'todayEvents', x: 0, y: 0, w: 4, h: 4, config: { color: '#4F8A64' } },
      { id: 't2', type: 'navShortcut', x: 4, y: 0, w: 2, h: 1, config: { target: 'recipes', color: '#E06D3B' } },
      { id: 't3', type: 'navShortcut', x: 6, y: 0, w: 2, h: 1, config: { target: 'not-a-screen', color: 'bad' } }
    ])
    expect(sanitized[0]?.config).toEqual({ color: '#4F8A64' })
    expect(sanitized[1]?.config).toEqual({ target: 'recipes', color: '#E06D3B' })
    expect(sanitized[2]?.config).toBeUndefined()
    expect(NAV_SHORTCUT_TARGETS.map((t) => t.target)).toContain('calendar')
  })

  it('accepts navLayout and all homeBackground variants in settingsPatchSchema', () => {
    expect(settingsPatchSchema.safeParse({ patch: { navLayout: 'vertical' } }).success).toBe(true)
    expect(settingsPatchSchema.safeParse({ patch: { homeBackground: { kind: 'default' } } }).success).toBe(true)
    expect(
      settingsPatchSchema.safeParse({ patch: { homeBackground: { kind: 'solid', color: '#DCE7F2' } } }).success
    ).toBe(true)
    expect(
      settingsPatchSchema.safeParse({ patch: { homeBackground: { kind: 'gradient', presetId: 'sage-mist' } } }).success
    ).toBe(true)
    expect(settingsPatchSchema.safeParse({ patch: { homeBackground: { kind: 'photo' } } }).success).toBe(true)
    expect(
      settingsPatchSchema.safeParse({ patch: { homeBackground: { kind: 'solid', color: 'nope' } } }).success
    ).toBe(false)
  })

  it('validates homePages constraints in settingsPatchSchema', () => {
    const onePage = { id: 'p1', name: 'Home', tiles: [] }
    expect(settingsPatchSchema.safeParse({ patch: { homePages: [onePage] } }).success).toBe(true)
    expect(
      settingsPatchSchema.safeParse({
        patch: { homePages: Array.from({ length: 8 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, tiles: [] })) }
      }).success
    ).toBe(true)
    expect(settingsPatchSchema.safeParse({ patch: { homePages: [] } }).success).toBe(false)
    expect(
      settingsPatchSchema.safeParse({
        patch: { homePages: Array.from({ length: 9 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, tiles: [] })) }
      }).success
    ).toBe(false)
    expect(
      settingsPatchSchema.safeParse({ patch: { homePages: [{ id: 'p1', name: '   ', tiles: [] }] } }).success
    ).toBe(false)
  })

  it('resolves light/dark wallpaper photos with cross-mode fallback and validates upload schemas', () => {
    const light = { mimeType: 'image/png', dataUrl: 'data:image/png;base64,LIGHT' }
    const dark = { mimeType: 'image/png', dataUrl: 'data:image/png;base64,DARK' }

    expect(resolveActiveHomeBackgroundPhoto(null, false)).toBeNull()
    expect(resolveActiveHomeBackgroundPhoto({ light: null, dark: null }, true)).toBeNull()
    expect(resolveActiveHomeBackgroundPhoto({ light, dark }, false)).toBe(light)
    expect(resolveActiveHomeBackgroundPhoto({ light, dark }, true)).toBe(dark)
    expect(resolveActiveHomeBackgroundPhoto({ light, dark: null }, true)).toBe(light)
    expect(resolveActiveHomeBackgroundPhoto({ light: null, dark }, false)).toBe(dark)

    expect(homeBgVariantInputSchema.safeParse(undefined).success).toBe(true)
    expect(homeBgVariantInputSchema.safeParse({ variant: 'light' }).success).toBe(true)
    expect(homeBgVariantInputSchema.safeParse({ variant: 'dark' }).success).toBe(true)
    expect(homeBgVariantInputSchema.safeParse({ variant: 'sepia' }).success).toBe(false)

    const sampleUrl = 'data:image/png;base64,iVBORw0KGgo='
    expect(homeBgUploadSchema.safeParse({ dataUrl: sampleUrl }).success).toBe(true)
    expect(homeBgUploadSchema.safeParse({ dataUrl: sampleUrl, variant: 'dark' }).success).toBe(true)
    expect(homeBgUploadSchema.safeParse({ dataUrl: sampleUrl, variant: 'other' }).success).toBe(false)
  })
})

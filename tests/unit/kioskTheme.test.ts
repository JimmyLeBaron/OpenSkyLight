import { describe, expect, it, vi } from 'vitest'
import { syncKioskTheme } from '../../src/main/kiosk/theme'

describe('syncKioskTheme', () => {
  it('sets GNOME color-scheme and Waydroid night mode for dark', async () => {
    const run = vi.fn().mockResolvedValue(undefined)
    const res = await syncKioskTheme(true, { platform: 'linux', run })
    expect(res).toEqual({ gnome: true, waydroid: true })
    expect(run).toHaveBeenCalledWith('gsettings', [
      'set',
      'org.gnome.desktop.interface',
      'color-scheme',
      'prefer-dark'
    ])
    expect(run).toHaveBeenCalledWith('sudo', [
      '-n',
      '/usr/bin/waydroid',
      'shell',
      '--',
      'cmd',
      'uimode',
      'night',
      'yes'
    ])
  })

  it('uses default/no for light', async () => {
    const run = vi.fn().mockResolvedValue(undefined)
    await syncKioskTheme(false, { platform: 'linux', run })
    expect(run.mock.calls[0][1]).toContain('default')
    expect(run.mock.calls[1][1]).toContain('no')
  })

  it('never throws when a step fails', async () => {
    const run = vi.fn().mockRejectedValue(new Error('nope'))
    await expect(syncKioskTheme(true, { platform: 'linux', run })).resolves.toEqual({
      gnome: false,
      waydroid: false
    })
  })

  it('is a no-op off Linux', async () => {
    const run = vi.fn()
    await syncKioskTheme(true, { platform: 'win32', run })
    expect(run).not.toHaveBeenCalled()
  })
})

import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { on: vi.fn() },
  session: { fromPartition: vi.fn() }
}))

import {
  isAllowedCallingOrigin,
  isAllowedCallingPermission,
  sanitizeChromeUserAgent
} from '../../src/main/kiosk/callingSession'

describe('callingSession helpers', () => {
  it('strips Electron and openskylight tokens from the User-Agent while preserving Chrome', () => {
    const raw =
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) openskylight/0.8.0 Chrome/132.0.6834.196 Electron/34.2.0 Safari/537.36'
    const clean = sanitizeChromeUserAgent(raw)
    expect(clean).not.toContain('Electron')
    expect(clean).not.toContain('openskylight')
    expect(clean).toContain('Chrome/132.0.6834.196')
    expect(clean).not.toMatch(/\s{2,}/)
  })

  it('allows only trusted HTTPS calling and auth origins', () => {
    expect(isAllowedCallingOrigin('https://meet.google.com/calling')).toBe(true)
    expect(isAllowedCallingOrigin('https://accounts.google.com/ServiceLogin')).toBe(true)
    expect(isAllowedCallingOrigin('https://accounts.youtube.com/accounts/CheckConnection')).toBe(true)
    expect(isAllowedCallingOrigin('https://www.messenger.com/t/12345')).toBe(true)
    expect(isAllowedCallingOrigin('https://messenger.com/')).toBe(true)
    expect(isAllowedCallingOrigin('https://www.facebook.com/login')).toBe(true)
    expect(isAllowedCallingOrigin('https://m.facebook.com/groupcall/abc')).toBe(true)

    expect(isAllowedCallingOrigin('http://meet.google.com/calling')).toBe(false)
    expect(isAllowedCallingOrigin('https://evil.example.com/meet.google.com')).toBe(false)
    expect(isAllowedCallingOrigin('https://notmessenger.com/')).toBe(false)
    expect(isAllowedCallingOrigin('file:///etc/passwd')).toBe(false)
    expect(isAllowedCallingOrigin('javascript:alert(1)')).toBe(false)
    expect(isAllowedCallingOrigin('')).toBe(false)
  })

  it('grants scoped calling permissions only for allowed origins', () => {
    expect(isAllowedCallingPermission('media', 'https://meet.google.com/abc-defg-hij')).toBe(true)
    expect(isAllowedCallingPermission('notifications', 'https://www.messenger.com/')).toBe(true)
    expect(isAllowedCallingPermission('fullscreen', 'https://www.messenger.com/t/1')).toBe(true)

    expect(isAllowedCallingPermission('geolocation', 'https://meet.google.com/')).toBe(false)
    expect(isAllowedCallingPermission('openExternal', 'https://www.messenger.com/')).toBe(false)
    expect(isAllowedCallingPermission('media', 'https://evil.example.com/')).toBe(false)
  })
})

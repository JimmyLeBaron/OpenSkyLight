import { describe, it, expect, vi, afterEach } from 'vitest'
import { hasActivePipeWireStream, parseMutterIdleMs } from '../../src/main/kiosk/externalActivity'

vi.mock('electron', () => ({
  app: {
    getPath: () => '/tmp',
    isPackaged: false,
    setLoginItemSettings: () => {}
  },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
  net: { fetch: async () => new Response('') },
  powerMonitor: { getSystemIdleTime: () => 0 },
  powerSaveBlocker: { start: () => 1, stop: () => {}, isStarted: () => false },
  protocol: { handle: () => {} }
}))

import { createKiosk } from '../../src/main/kiosk/kiosk'
import type { SettingsService } from '../../src/main/services/settingsService'

function makeSettings(idleMinutes = 2, folder: string | null = '/tmp/photos'): SettingsService {
  const value = {
    screensaver: { folder, idleMinutes },
    sleep: { enabled: false, start: '22:00', end: '07:00' }
  }
  return {
    getAll: () => value as ReturnType<SettingsService['getAll']>,
    set: () => value as ReturnType<SettingsService['getAll']>,
    get: () => undefined
  } as unknown as SettingsService
}

describe('externalActivity helpers', () => {
  it('parses Mutter IdleMonitor gdbus output', () => {
    expect(parseMutterIdleMs('(uint64 230484,)\n')).toBe(230484)
    expect(parseMutterIdleMs('(uint64 0,)')).toBe(0)
    expect(parseMutterIdleMs('unexpected output')).toBeNull()
  })

  it('detects running PipeWire audio/video streams only', () => {
    const idleDump = JSON.stringify([
      { type: 'PipeWire:Interface:Node', info: { state: 'suspended', props: { 'media.class': 'Stream/Input/Audio' } } },
      { type: 'PipeWire:Interface:Node', info: { state: 'running', props: { 'media.class': 'Audio/Sink' } } }
    ])
    expect(hasActivePipeWireStream(idleDump)).toBe(false)

    const callDump = JSON.stringify([
      { type: 'PipeWire:Interface:Node', info: { state: 'running', props: { 'media.class': 'Stream/Input/Audio' } } }
    ])
    expect(hasActivePipeWireStream(callDump)).toBe(true)

    const camDump = JSON.stringify([
      { type: 'PipeWire:Interface:Node', info: { state: 'running', props: { 'media.class': 'Stream/Input/Video' } } }
    ])
    expect(hasActivePipeWireStream(camDump)).toBe(true)

    expect(hasActivePipeWireStream('not json')).toBe(false)
  })
})

describe('kiosk external-app idle behavior', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('does not trigger screensaver while unfocused if system idle is below threshold', async () => {
    const events: unknown[] = []
    const requestReturnToApp = vi.fn()
    const kiosk = createKiosk({
      settings: makeSettings(2),
      broadcast: (ch, p) => events.push([ch, p]),
      getSystemIdleSeconds: async () => 30,
      isExternalMediaActive: async () => false,
      requestReturnToApp
    })

    kiosk.setWindowFocused(false)
    await kiosk.checkIdle()

    expect(events).toEqual([])
    expect(requestReturnToApp).not.toHaveBeenCalled()
    kiosk.stop()
  })

  it('wakes screensaver and resets idle timer on manual refocus', async () => {
    vi.useFakeTimers()
    const events: unknown[] = []
    const kiosk = createKiosk({
      settings: makeSettings(2),
      broadcast: (ch, p) => events.push([ch, p]),
      getSystemIdleSeconds: async () => 180,
      isExternalMediaActive: async () => false,
      requestReturnToApp: () => {}
    })

    kiosk.setWindowFocused(false)
    await kiosk.checkIdle()
    expect(events).toEqual([['push:kioskIdle', { state: 'screensaver' }]])

    // Advance past auto-return flag window to simulate a later manual return
    vi.advanceTimersByTime(6_000)
    kiosk.setWindowFocused(true)
    expect(events).toContainEqual(['push:kioskIdle', { state: 'active' }])
    kiosk.stop()
  })

  it('returns to OpenSkyLight screensaver when unfocused and system idle exceeds threshold', async () => {
    const events: unknown[] = []
    const requestReturnToApp = vi.fn()
    const kiosk = createKiosk({
      settings: makeSettings(2),
      broadcast: (ch, p) => events.push([ch, p]),
      getSystemIdleSeconds: async () => 125,
      isExternalMediaActive: async () => false,
      requestReturnToApp
    })

    kiosk.setWindowFocused(false)
    await kiosk.checkIdle()

    expect(events).toEqual([['push:kioskIdle', { state: 'screensaver' }]])
    expect(requestReturnToApp).toHaveBeenCalledTimes(1)

    // Focus arriving from the automatic return keeps the screensaver active
    kiosk.setWindowFocused(true)
    expect(events).toEqual([['push:kioskIdle', { state: 'screensaver' }]])
    kiosk.stop()
  })

  it('does not interrupt an active external call or media stream', async () => {
    const events: unknown[] = []
    const requestReturnToApp = vi.fn()
    const kiosk = createKiosk({
      settings: makeSettings(2),
      broadcast: (ch, p) => events.push([ch, p]),
      getSystemIdleSeconds: async () => 600,
      isExternalMediaActive: async () => true,
      requestReturnToApp
    })

    kiosk.setWindowFocused(false)
    await kiosk.checkIdle()

    expect(events).toEqual([])
    expect(requestReturnToApp).not.toHaveBeenCalled()
    kiosk.stop()
  })
})

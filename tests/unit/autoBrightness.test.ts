import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'

vi.mock('electron', () => ({
  app: { isPackaged: false },
  safeStorage: { isEncryptionAvailable: () => false }
}))

import { openDatabase } from '../../src/main/db/client'
import { settings as settingsTable } from '../../src/main/db/schema'
import { createSettingsService } from '../../src/main/services/settingsService'
import { createAutoBrightnessService, type AmbientSampleResult } from '../../src/main/kiosk/autoBrightness'
import {
  DEFAULT_AUTO_BRIGHTNESS,
  DEFAULT_AUTO_BRIGHTNESS_CURVE,
  evaluateBrightnessCurve,
  learnCurvePoint,
  lightLevelLabel,
  sampleToLightLevel,
  sanitizeCurve,
  smoothLightLevel,
  trimmedMeanLuma
} from '../../src/shared/autoBrightness'
import { DEFAULT_SETTINGS } from '../../src/shared/types'

const cleanups: (() => void)[] = []

function setupDb() {
  const dir = mkdtempSync(join(tmpdir(), 'osl-auto-bright-'))
  const { db, sqlite } = openDatabase(join(dir, 'test.db'))
  const settings = createSettingsService(db)
  cleanups.push(() => {
    sqlite.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { db, settings }
}

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
  vi.useRealTimers()
})

describe('autoBrightness pure math', () => {
  it('computes trimmedMeanLuma while ignoring extreme outlier pixels', () => {
    const arr = new Uint8Array(100).fill(100)
    for (let i = 0; i < 10; i++) arr[i] = 0
    for (let i = 90; i < 100; i++) arr[i] = 255
    expect(trimmedMeanLuma(arr, 0.1)).toBe(100)
    expect(trimmedMeanLuma(new Uint8Array(0))).toBe(0)
  })

  it('normalizes linear manual-exposure readings consistently across exposures', () => {
    const a = sampleToLightLevel({ luma: 3.1, exposure: 40, mode: 'manual' })
    const b = sampleToLightLevel({ luma: 12.4, exposure: 156, mode: 'manual' })
    const c = sampleToLightLevel({ luma: 38.9, exposure: 500, mode: 'manual' })
    expect(Math.abs(a - b)).toBeLessThan(0.5)
    expect(Math.abs(b - c)).toBeLessThan(0.5)
    expect(b).toBeGreaterThan(20)
    expect(b).toBeLessThan(30)

    const bright = sampleToLightLevel({ luma: 200, exposure: 25, mode: 'manual' })
    expect(bright).toBe(100)

    const dark = sampleToLightLevel({ luma: 0, exposure: 624, mode: 'manual' })
    expect(dark).toBe(0)

    const autoMid = sampleToLightLevel({ luma: 127.5, exposure: null, mode: 'auto' })
    expect(autoMid).toBe(50)
  })

  it('labels room light levels cleanly', () => {
    expect(lightLevelLabel(5)).toBe('Dark')
    expect(lightLevelLabel(25)).toBe('Dim')
    expect(lightLevelLabel(45)).toBe('Indoor')
    expect(lightLevelLabel(75)).toBe('Bright')
    expect(lightLevelLabel(95)).toBe('Very bright')
  })

  it('evaluates default curve endpoints and linear interpolation', () => {
    expect(evaluateBrightnessCurve(0, [])).toBe(DEFAULT_AUTO_BRIGHTNESS_CURVE[0].brightness)
    expect(evaluateBrightnessCurve(100, [])).toBe(100)
    expect(evaluateBrightnessCurve(50, [])).toBe(58)
    expect(evaluateBrightnessCurve(12.5, [])).toBe(22)
    expect(evaluateBrightnessCurve(-10, [])).toBe(12)
    expect(evaluateBrightnessCurve(150, [])).toBe(100)
  })

  it('learns manual adjustments, replaces nearby anchors, enforces monotonicity, and caps length', () => {
    const learned1 = learnCurvePoint([], 50, 75)
    expect(evaluateBrightnessCurve(50, learned1)).toBe(75)
    // Nearby anchor within ±8 replaces the existing point instead of duplicating
    const learned2 = learnCurvePoint(learned1, 53, 70)
    expect(learned2.filter((p) => Math.abs(p.light - 50) <= 8)).toHaveLength(1)
    expect(evaluateBrightnessCurve(53, learned2)).toBe(70)

    // Dragging darker at a bright level pulls higher anchors down so curve stays monotonic
    const darker = learnCurvePoint(learned2, 80, 40)
    expect(evaluateBrightnessCurve(80, darker)).toBe(40)
    for (let i = 1; i < darker.length; i++) {
      expect(darker[i].brightness).toBeGreaterThanOrEqual(darker[i - 1].brightness)
    }

    // Dragging brighter at a dim level pulls lower anchors up
    const brighter = learnCurvePoint([], 20, 90)
    expect(evaluateBrightnessCurve(20, brighter)).toBe(90)
    for (let i = 1; i < brighter.length; i++) {
      expect(brighter[i].brightness).toBeGreaterThanOrEqual(brighter[i - 1].brightness)
    }

    // Capping curve length at 12
    const many = sanitizeCurve(
      Array.from({ length: 20 }, (_, i) => ({ light: i * 5, brightness: Math.min(100, i * 5) }))
    )
    expect(many.length).toBeLessThanOrEqual(12)
  })

  it('smooths readings with faster step response on sudden jumps', () => {
    expect(smoothLightLevel(null, 42.34)).toBe(42.3)
    // Small change uses alpha = 0.4
    expect(smoothLightLevel(40, 50)).toBe(44)
    // Large jump (>= 25) uses alpha = 0.75
    expect(smoothLightLevel(20, 60)).toBe(50)
  })
})

describe('settingsService autoBrightness persistence', () => {
  it('defaults, persists, and sanitizes corrupt autoBrightness values', () => {
    const { db, settings } = setupDb()
    expect(settings.getAll().autoBrightness).toEqual(DEFAULT_AUTO_BRIGHTNESS)
    expect(DEFAULT_SETTINGS.autoBrightness).toEqual(DEFAULT_AUTO_BRIGHTNESS)

    const updated = settings.set({
      autoBrightness: {
        enabled: true,
        curve: [
          { light: 0, brightness: 15 },
          { light: 50, brightness: 60 },
          { light: 100, brightness: 95 }
        ]
      }
    })
    expect(updated.autoBrightness.enabled).toBe(true)
    expect(updated.autoBrightness.curve).toHaveLength(3)

    // Corrupt curve order / out-of-range values are sanitized
    db.update(settingsTable)
      .set({
        value: JSON.stringify({
          enabled: true,
          curve: [
            { light: 80, brightness: 40 },
            { light: 20, brightness: 120 }
          ]
        })
      })
      .where(eq(settingsTable.key, 'autoBrightness'))
      .run()
    expect(settings.getAll().autoBrightness.curve).toEqual([
      { light: 20, brightness: 100 },
      { light: 80, brightness: 100 }
    ])

    // Corrupt JSON falls back to default
    db.update(settingsTable)
      .set({ value: '{broken' })
      .where(eq(settingsTable.key, 'autoBrightness'))
      .run()
    expect(settings.getAll().autoBrightness).toEqual(DEFAULT_AUTO_BRIGHTNESS)
  })
})

describe('createAutoBrightnessService', () => {
  function makeService(opts?: {
    sleeping?: boolean
    displaySupported?: boolean
    sample?: AmbientSampleResult
  }) {
    const { settings } = setupDb()
    let sleeping = opts?.sleeping ?? false
    const sleepListeners = new Set<(s: boolean) => void>()
    const kiosk = {
      isSleeping: () => sleeping,
      onSleepChange: (fn: (s: boolean) => void) => {
        sleepListeners.add(fn)
        return () => sleepListeners.delete(fn)
      }
    }
    const broadcast = vi.fn()
    const getBrightness = vi.fn(async () => ({
      supported: opts?.displaySupported ?? true,
      value: 50
    }))
    const setBrightness = vi.fn(async (v: number) => ({ value: v }))
    const sampleAmbient = vi.fn(
      async (): Promise<AmbientSampleResult> =>
        opts?.sample ?? {
          ok: true,
          luma: 12.4,
          exposure: 156,
          mode: 'manual',
          device: '/dev/video0'
        }
    )

    const service = createAutoBrightnessService({
      settings,
      kiosk,
      broadcast,
      getBrightness,
      setBrightness,
      sampleAmbient,
      sampleIntervalMs: 60_000,
      deadband: 3
    })

    const setSleep = (next: boolean) => {
      sleeping = next
      for (const fn of sleepListeners) fn(next)
    }

    return { settings, service, broadcast, getBrightness, setBrightness, sampleAmbient, setSleep }
  }

  it('samples immediately when enabled and enforces deadband on subsequent ticks', async () => {
    const ctx = makeService()
    ctx.service.start()

    ctx.settings.set({ autoBrightness: { enabled: true, curve: [] } })
    ctx.service.applySettings()
    await vi.waitFor(() => expect(ctx.setBrightness).toHaveBeenCalledTimes(1))

    const status = ctx.service.getStatus()
    expect(status.state).toBe('active')
    expect(status.lightLabel).toBe('Dim')
    expect(status.targetBrightness).toBeGreaterThan(20)
    expect(status.targetBrightness).toBeLessThan(40)

    // Same reading is within deadband -> no second DDC write
    ctx.setBrightness.mockClear()
    await ctx.service.sampleNow(false)
    expect(ctx.setBrightness).not.toHaveBeenCalled()

    ctx.service.stop()
  })

  it('pauses during sleep and resumes with a fresh sample on wake', async () => {
    const ctx = makeService({ sleeping: true })
    ctx.settings.set({ autoBrightness: { enabled: true, curve: [] } })
    ctx.service.start()

    await ctx.service.sampleNow(false)
    expect(ctx.service.getStatus().state).toBe('sleeping')
    expect(ctx.sampleAmbient).not.toHaveBeenCalled()

    ctx.setSleep(false)
    await vi.waitFor(() => expect(ctx.sampleAmbient).toHaveBeenCalledTimes(1))
    expect(ctx.service.getStatus().state).toBe('active')

    ctx.service.stop()
  })

  it('handles camera_busy and display_unsupported gracefully without throwing', async () => {
    const busy = makeService({
      sample: { ok: false, reason: 'busy', message: 'Webcam is currently in use' }
    })
    busy.settings.set({ autoBrightness: { enabled: true, curve: [] } })
    const busyStatus = await busy.service.sampleNow(true)
    expect(busyStatus.state).toBe('camera_busy')
    expect(busy.setBrightness).not.toHaveBeenCalled()
    busy.service.stop()

    const noDdc = makeService({ displaySupported: false })
    noDdc.settings.set({ autoBrightness: { enabled: true, curve: [] } })
    const noDdcStatus = await noDdc.service.sampleNow(true)
    expect(noDdcStatus.state).toBe('display_unsupported')
    expect(noDdc.sampleAmbient).not.toHaveBeenCalled()
    noDdc.service.stop()
  })

  it('learns manual adjustments into the persisted curve and resets cleanly', async () => {
    const ctx = makeService()
    ctx.settings.set({ autoBrightness: { enabled: true, curve: [] } })
    await ctx.service.sampleNow(true)
    const defaultTarget = ctx.service.getStatus().targetBrightness!

    ctx.service.recordManualAdjustment(72)
    expect(ctx.settings.getAll().autoBrightness.curve.length).toBeGreaterThan(0)
    expect(ctx.service.getStatus().customized).toBe(true)
    expect(ctx.service.getStatus().targetBrightness).toBe(72)

    ctx.setBrightness.mockClear()
    const afterReset = await ctx.service.resetCurve()
    expect(afterReset.customized).toBe(false)
    expect(ctx.settings.getAll().autoBrightness.curve).toEqual([])
    expect(ctx.setBrightness).toHaveBeenCalledWith(defaultTarget)
    ctx.service.stop()
  })
})

import { useEffect, useRef } from 'react'
import { DateTime } from 'luxon'
import { isNightAt } from '@shared/sun'
import type { AppSettings } from '@shared/types'
import { useSettings } from '../api/hooks'
import { ipcInvoke } from '../api/client'
import { ZONE } from '../stores/uiStore'

let lastSyncedDark: boolean | null = null

function applyTheme(settings: AppSettings | undefined): void {
  // do nothing until settings load — applying the 'auto' fallback early would
  // flash the wrong theme for users with an explicit light/dark choice
  if (!settings) return
  const weather = settings.weather ? { lat: settings.weather.lat, lon: settings.weather.lon } : null
  const dark =
    settings.theme === 'dark' ||
    (settings.theme === 'auto' && isNightAt(DateTime.now().setZone(ZONE), weather))
  document.documentElement.classList.toggle('dark', dark)
  const rawScale = typeof settings.textScale === 'number' && Number.isFinite(settings.textScale) ? settings.textScale : 1
  const clampedScale = Math.min(1.35, Math.max(0.85, Math.round(rawScale * 100) / 100))
  document.documentElement.style.setProperty('--app-text-scale', String(clampedScale))
  if (lastSyncedDark !== dark) {
    lastSyncedDark = dark
    void ipcInvoke('kiosk:setTheme', { dark }).catch(() => undefined)
  }
}

/**
 * Applies the theme to <html>. 'auto' follows the sun at the configured
 * weather location (computed locally — no network). The minute re-check runs
 * outside React state so the app tree is NOT re-rendered every tick.
 */
export function useTheme(): void {
  const { data: settings } = useSettings()
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  useEffect(() => {
    applyTheme(settings)
    // only 'auto' can change with the clock; light/dark need no timer at all
    if (settings?.theme !== 'auto') return
    const timer = setInterval(() => applyTheme(settingsRef.current), 60_000)
    return () => clearInterval(timer)
  }, [settings])
}

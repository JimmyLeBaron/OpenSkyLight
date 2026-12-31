import { useEffect, useState } from 'react'
import { DEFAULT_SETTINGS } from '@shared/types'
import { gradientPresetById, isDarkHex, resolveActiveHomeBackgroundPhoto } from '@shared/homeTheme'
import { useHomeBackgroundPhotos, useSettings } from '../../api/hooks'
import { useUi } from '../../stores/uiStore'

function useIsDarkTheme(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  useEffect(() => {
    const obs = new MutationObserver(() => {
      setDark(document.documentElement.classList.contains('dark'))
    })
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => obs.disconnect()
  }, [])
  return dark
}

export interface HomeBackdropInfo {
  active: boolean
  isPhoto: boolean
  isDarkSurface: boolean
}

export function useHomeBackdropInfo(): HomeBackdropInfo {
  const view = useUi((s) => s.view)
  const { data: settings } = useSettings()
  const { data: photos } = useHomeBackgroundPhotos()
  const isDarkTheme = useIsDarkTheme()
  const photo = resolveActiveHomeBackgroundPhoto(photos, isDarkTheme)

  if (view !== 'home') {
    return { active: false, isPhoto: false, isDarkSurface: false }
  }

  const bg = settings?.homeBackground ?? DEFAULT_SETTINGS.homeBackground
  if (bg.kind === 'photo' && photo?.dataUrl) {
    return { active: true, isPhoto: true, isDarkSurface: true }
  }
  if (bg.kind === 'gradient') {
    const preset = gradientPresetById(bg.presetId)
    if (preset) {
      return { active: true, isPhoto: false, isDarkSurface: isDarkTheme || !!preset.darkInLightMode }
    }
  }
  if (bg.kind === 'solid') {
    return { active: true, isPhoto: false, isDarkSurface: isDarkHex(bg.color) }
  }
  return { active: false, isPhoto: false, isDarkSurface: false }
}

export function HomeBackdrop() {
  const view = useUi((s) => s.view)
  const { data: settings } = useSettings()
  const { data: photos } = useHomeBackgroundPhotos()
  const isDarkTheme = useIsDarkTheme()
  const photo = resolveActiveHomeBackgroundPhoto(photos, isDarkTheme)

  if (view !== 'home') return null
  const bg = settings?.homeBackground ?? DEFAULT_SETTINGS.homeBackground
  if (bg.kind === 'default') return null

  if (bg.kind === 'photo' && photo?.dataUrl) {
    return (
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        <img src={photo.dataUrl} alt="" className="h-full w-full object-cover" />
      </div>
    )
  }

  if (bg.kind === 'gradient') {
    const preset = gradientPresetById(bg.presetId)
    if (!preset) return null
    return (
      <div
        className="pointer-events-none fixed inset-0 z-0"
        aria-hidden="true"
        style={{ background: isDarkTheme ? preset.cssDark : preset.cssLight }}
      />
    )
  }

  if (bg.kind === 'solid') {
    return (
      <div
        className="pointer-events-none fixed inset-0 z-0"
        aria-hidden="true"
        style={{ backgroundColor: bg.color }}
      />
    )
  }

  return null
}

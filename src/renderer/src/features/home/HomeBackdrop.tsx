import { useEffect, useState } from 'react'
import { DEFAULT_SETTINGS } from '@shared/types'
import { gradientPresetById, isDarkHex } from '@shared/homeTheme'
import { useHomeBackgroundPhoto, useSettings } from '../../api/hooks'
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
  const { data: photo } = useHomeBackgroundPhoto()
  const isDarkTheme = useIsDarkTheme()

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
  const { data: photo } = useHomeBackgroundPhoto()
  const isDarkTheme = useIsDarkTheme()

  if (view !== 'home') return null
  const bg = settings?.homeBackground ?? DEFAULT_SETTINGS.homeBackground
  if (bg.kind === 'default') return null

  if (bg.kind === 'photo' && photo?.dataUrl) {
    return (
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
        <img src={photo.dataUrl} alt="" className="h-full w-full object-cover" />
        {/* Subtle readability scrim: slightly stronger behind the top bar so Clock & Weather stay crisp */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(15, 18, 24, 0.52) 0%, rgba(15, 18, 24, 0.16) 24%, rgba(15, 18, 24, 0.22) 100%)'
          }}
        />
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

import { useEffect, useMemo, useRef, useState } from 'react'
import { DateTime } from 'luxon'
import { useQuery } from '@tanstack/react-query'
import { buildScreensaverDeck, type ScreensaverSlide } from '@shared/screensaverSlides'
import { ipcInvoke } from '../../api/client'
import { useSettings } from '../../api/hooks'
import { ZONE } from '../../stores/uiStore'
import { useKioskState } from '../../stores/kioskStore'
import { useActivityReporter } from './activityReporter'

const WAKE_OVERRIDE_MS = 5 * 60 * 1000
const SLIDE_MS = 12_000
const WAKE_SHIELD_MS = 500

function useClock(): DateTime {
  const [now, setNow] = useState(() => DateTime.now().setZone(ZONE))
  useEffect(() => {
    const t = setInterval(() => setNow(DateTime.now().setZone(ZONE)), 10_000)
    return () => clearInterval(t)
  }, [])
  return now
}

function SlideContent({ slide }: { slide: ScreensaverSlide }) {
  if (slide.kind === 'full') {
    const p = slide.photos[0]
    return <img src={p.url} alt="" className="h-full w-full object-cover" />
  }

  if (slide.kind === 'ambientBlur') {
    const p = slide.photos[0]
    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-black">
        <img
          src={p.url}
          alt=""
          className="screensaver-blur-bg pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
        <img
          src={p.url}
          alt=""
          className="relative z-10 h-full w-auto max-w-full object-contain shadow-[0_0_50px_rgba(0,0,0,0.65)] ring-1 ring-white/15"
        />
      </div>
    )
  }

  if (slide.kind === 'galleryDiptych') {
    const [p1, p2] = slide.photos
    return (
      <div className="relative h-full w-full overflow-hidden bg-neutral-950">
        <div className="pointer-events-none absolute inset-0 grid grid-cols-2">
          <img src={p1.url} alt="" className="screensaver-blur-soft h-full w-full object-cover" />
          <img src={p2.url} alt="" className="screensaver-blur-soft h-full w-full object-cover" />
        </div>
        <div className="relative z-10 grid h-full w-full grid-cols-2 items-center gap-6 p-8">
          <div className="h-full w-full overflow-hidden rounded-2xl bg-black/20 shadow-2xl ring-1 ring-white/20">
            <img src={p1.url} alt="" className="h-full w-full object-cover object-[center_22%]" />
          </div>
          <div className="h-full w-full overflow-hidden rounded-2xl bg-black/20 shadow-2xl ring-1 ring-white/20">
            <img src={p2.url} alt="" className="h-full w-full object-cover object-[center_22%]" />
          </div>
        </div>
      </div>
    )
  }

  // Option D: 3-photo geometric mosaic (only enabled when >= 50 photos)
  if (slide.variant === 'portrait-triptych') {
    return (
      <div className="grid h-full w-full grid-cols-3 gap-3 bg-neutral-950 p-3">
        {slide.photos.map((p) => (
          <div key={p.url} className="h-full w-full overflow-hidden rounded-xl bg-black/20">
            <img src={p.url} alt="" className="h-full w-full object-cover object-[center_22%]" />
          </div>
        ))}
      </div>
    )
  }

  const [portrait, wide1, wide2] = slide.photos
  const portraitTile = (
    <div className="h-full w-full overflow-hidden rounded-xl bg-black/20">
      <img src={portrait.url} alt="" className="h-full w-full object-cover object-[center_22%]" />
    </div>
  )
  const stackedWides = (
    <div className="grid h-full min-h-0 grid-rows-2 gap-3">
      <div className="h-full w-full overflow-hidden rounded-xl bg-black/20">
        <img src={wide1.url} alt="" className="h-full w-full object-cover" />
      </div>
      <div className="h-full w-full overflow-hidden rounded-xl bg-black/20">
        <img src={wide2.url} alt="" className="h-full w-full object-cover" />
      </div>
    </div>
  )

  return (
    <div
      className="grid h-full w-full gap-3 bg-neutral-950 p-3"
      style={{ gridTemplateColumns: slide.variant === 'portrait-left' ? '44% 1fr' : '1fr 44%' }}
    >
      {slide.variant === 'portrait-left' ? (
        <>
          {portraitTile}
          {stackedWides}
        </>
      ) : (
        <>
          {stackedWides}
          {portraitTile}
        </>
      )}
    </div>
  )
}

function ScreensaverOverlay({ onDismiss }: { onDismiss: () => void }) {
  const { data: photos = [] } = useQuery({
    queryKey: ['screensaverPhotos'],
    queryFn: () => ipcInvoke('screensaver:listPhotoMeta', undefined),
    staleTime: 60_000
  })
  const { data: settings } = useSettings()
  const [seed] = useState(() => Math.floor(Math.random() * 1_000_000_000))
  const [index, setIndex] = useState(0)
  const now = useClock()
  const timeFormat = settings?.timeFormat ?? '12h'

  const slides = useMemo(() => buildScreensaverDeck(photos, { seed }), [photos, seed])

  useEffect(() => {
    if (slides.length < 2) return
    const t = setInterval(() => setIndex((i) => (i + 1) % slides.length), SLIDE_MS)
    return () => clearInterval(t)
  }, [slides.length])

  const current = slides.length > 0 ? slides[index % slides.length] : null
  const next = slides.length > 1 ? slides[(index + 1) % slides.length] : null

  return (
    <div className="fixed inset-0 z-[80] cursor-none bg-black" onPointerDown={onDismiss}>
      {current && (
        <div key={current.key} className="absolute inset-0" style={{ animation: 'fade-in 1.1s ease both' }}>
          <SlideContent slide={current} />
        </div>
      )}
      {/* preload all photos for the next slide so transitions never flash */}
      {next &&
        next.photos.map((p) => (
          <img key={p.url} src={p.url} alt="" className="hidden" />
        ))}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-2/5 bg-gradient-to-t from-black/65 via-black/20 to-transparent" />
      <div className="pointer-events-none absolute bottom-10 left-12 z-30 select-none">
        <div className="font-display text-7xl font-semibold text-white/95 drop-shadow-lg">
          {timeFormat === '24h' ? now.toFormat('HH:mm') : now.toFormat('h:mm')}
        </div>
        <div className="mt-1 text-2xl font-bold text-white/80 drop-shadow-lg">{now.toFormat('cccc, LLLL d')}</div>
      </div>
    </div>
  )
}

function SleepOverlay({ onWake }: { onWake: () => void }) {
  const now = useClock()
  return (
    <div
      className="fixed inset-0 z-[90] cursor-none bg-black"
      onPointerDown={(e) => {
        // keep the overlay up briefly so the wake tap (and any late emulated click)
        // can't land on the UI underneath
        e.preventDefault()
        window.setTimeout(onWake, WAKE_SHIELD_MS)
      }}
    >
      <div className="absolute right-8 bottom-6 text-xl font-semibold text-white/15 select-none">
        {now.toFormat('h:mm a').toLowerCase()}
      </div>
    </div>
  )
}

/** Mounts the sleep and screensaver layers based on main-process kiosk events. */
export function KioskOverlays() {
  const [screensaver, setScreensaver] = useState(false)
  const [sleeping, setSleeping] = useState(false)
  const [awakeOverride, setAwakeOverride] = useState(false)
  const overrideTimer = useRef<number | null>(null)
  const setCovered = useKioskState((s) => s.setCovered)
  useActivityReporter()

  // let expensive tiles (camera streams) pause while a layer covers them
  const covered = (sleeping && !awakeOverride) || screensaver
  useEffect(() => {
    setCovered(covered)
  }, [covered, setCovered])

  useEffect(() => {
    const offIdle = window.osl.on('push:kioskIdle', (d) => {
      setScreensaver((d as { state?: string })?.state === 'screensaver')
    })
    const offSleep = window.osl.on('push:sleepState', (d) => {
      const isSleeping = Boolean((d as { sleeping?: boolean })?.sleeping)
      setSleeping(isSleeping)
      if (!isSleeping) {
        // window ended naturally — clear any tap-to-wake override
        setAwakeOverride(false)
        if (overrideTimer.current) window.clearTimeout(overrideTimer.current)
      }
    })
    return () => {
      offIdle()
      offSleep()
    }
  }, [])

  if (sleeping && !awakeOverride) {
    return (
      <SleepOverlay
        onWake={() => {
          setAwakeOverride(true)
          if (overrideTimer.current) window.clearTimeout(overrideTimer.current)
          overrideTimer.current = window.setTimeout(() => setAwakeOverride(false), WAKE_OVERRIDE_MS)
        }}
      />
    )
  }
  if (screensaver) return <ScreensaverOverlay onDismiss={() => setScreensaver(false)} />
  return null
}

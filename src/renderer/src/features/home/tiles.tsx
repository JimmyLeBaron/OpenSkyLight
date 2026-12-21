import { useEffect, useRef, useState } from 'react'
import { DateTime } from 'luxon'
import { useQuery } from '@tanstack/react-query'
import mpegts from 'mpegts.js'
import type { HomeTile } from '@shared/types'
import { presetById } from '@shared/rss'
import { agendaRange, dayRange, eachDay } from '@shared/dates'
import { ipcInvoke } from '../../api/client'
import {
  useBalances,
  useBargains,
  useChoresDay,
  useFamilyHubStatus,
  useGospelDaily,
  useGratitudeTree,
  useLists,
  useMeals,
  usePeople,
  useScriptureMonth,
  useScriptureMutations,
  useSettings,
  useTempleMonth,
  useTempleMutations,
  useWeather
} from '../../api/hooks'
import { useCalendarData } from '../calendar/useCalendarData'
import { useKioskState } from '../../stores/kioskStore'
import { useTimers } from '../../stores/timerStore'
import { formatDuration } from '@shared/timer'
import { startAlarm, stopAlarm } from '../../lib/alarm'
import { weatherIcon } from '../weather/WeatherHeader'
import { SLOT_META } from '../meals/Meals'
import { TempleCircleGrid } from '../goals/TempleCircleGrid'
import {
  ReadableSeasonalLeaf,
  SeasonalTreeScene,
  leafDisplayText,
  useCurrentGratitudeSeason
} from '../gratitude/TreeIllustration'
import { tagColorForLeaf } from '@shared/gratitudeSeasons'
import { useUi, ZONE } from '../../stores/uiStore'
import { formatTime, initials, textOn } from '../../lib/format'
import { occurrenceColor } from '../../lib/colors'
import { CheckIcon, BookOpenIcon, CalendarIcon, CheckSquareIcon, GearIcon, ListIcon, TagIcon, TargetIcon, TreeIcon } from '../../components/icons'
import { NAV_SHORTCUT_TARGETS } from '@shared/homeTheme'
import { useToasts } from '../../stores/toastStore'

export interface TileProps {
  tile: HomeTile
  /** true when the rendered tile is physically small — show denser content */
  compact: boolean
}

function TileTitle({ children, compact }: { children: React.ReactNode; compact?: boolean }) {
  return (
    <div
      className={`mb-2 shrink-0 truncate font-display font-bold leading-tight tracking-tight ${
        compact ? 'text-base' : 'text-xl'
      }`}
      style={{ color: 'var(--tile-title-color, var(--color-ink))' }}
    >
      {children}
    </div>
  )
}

function Placeholder({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center p-2 text-center text-sm font-bold text-ink-faint">
      {children}
    </div>
  )
}

const today = (): string => DateTime.now().setZone(ZONE).toISODate()!

export function TodayEventsTile({ compact }: TileProps) {
  const range = dayRange(today(), ZONE)
  const { byDay, peopleById, calendarsById } = useCalendarData(range)
  const { data: settings } = useSettings()
  const occurrences = byDay.get(today()) ?? []
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Today</TileTitle>
      {occurrences.length === 0 ? (
        <Placeholder>Nothing on the calendar today</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-col gap-1.5 overflow-hidden">
          {occurrences.map((occ) => {
            const color = occurrenceColor(occ, peopleById, calendarsById)
            return (
              <div key={occ.key} className="flex items-center gap-2 rounded-lg bg-paper-deep/40 px-2 py-1.5">
                <span className="h-7 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                <span className="min-w-0 flex-1">
                  <span className={`block truncate font-bold ${compact ? 'text-sm' : 'text-base'}`}>{occ.title}</span>
                  <span className="block text-xs font-bold text-ink-faint">
                    {occ.allDay ? 'All day' : formatTime(occ.start, settings?.timeFormat ?? '12h')}
                  </span>
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function WeekAgendaTile({ compact }: TileProps) {
  const range = agendaRange(today(), ZONE, 7)
  const { byDay, peopleById, calendarsById } = useCalendarData(range)
  const { data: settings } = useSettings()
  const days = eachDay(range, ZONE)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>This week</TileTitle>
      <div className="flex min-h-0 flex-col gap-1 overflow-hidden">
        {days.map((day) => {
          const key = day.toISODate()!
          const occs = byDay.get(key) ?? []
          if (occs.length === 0) return null
          return (
            <div key={key} className="flex items-start gap-2">
              <span className="w-[4.5em] shrink-0 pt-0.5 text-xs font-extrabold whitespace-nowrap text-ink-faint uppercase">
                {key === today() ? 'Today' : day.toFormat('ccc d')}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                {occs.slice(0, compact ? 1 : 3).map((occ) => (
                  <span key={occ.key} className="flex min-w-0 items-center gap-1.5">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: occurrenceColor(occ, peopleById, calendarsById) }}
                    />
                    <span className={`truncate font-bold ${compact ? 'text-xs' : 'text-sm'}`}>{occ.title}</span>
                    {!occ.allDay && (
                      <span className="shrink-0 text-xs font-bold text-ink-faint">
                        {formatTime(occ.start, settings?.timeFormat ?? '12h')}
                      </span>
                    )}
                  </span>
                ))}
                {occs.length > (compact ? 1 : 3) && (
                  <span className="text-xs font-extrabold text-ink-faint">+{occs.length - (compact ? 1 : 3)} more</span>
                )}
              </span>
            </div>
          )
        })}
        {[...byDay.values()].every((v) => v.length === 0) && <Placeholder>A quiet week so far</Placeholder>}
      </div>
    </div>
  )
}

export function WeatherTile({ tile, compact }: TileProps) {
  const { data: settings } = useSettings()
  const { data: weather } = useWeather()
  if (!settings?.weather) return <Placeholder>Set a location in Settings → General</Placeholder>
  if (!weather) return <Placeholder>Loading forecast…</Placeholder>
  const Icon = weatherIcon(weather.code, weather.isDay)
  const showForecast = tile.w >= 3 && !compact
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-1 items-center justify-center gap-3">
        <Icon size={compact ? 34 : 44} className="text-ember-deep" />
        <span className={`font-display ${compact ? 'text-4xl' : 'text-5xl'}`}>{weather.temperature}°</span>
      </div>
      {showForecast && (
        <div className="flex shrink-0 justify-around pb-1">
          {weather.daily.slice(0, 4).map((d, i) => {
            const DayIcon = weatherIcon(d.code, true)
            return (
              <span key={d.date} className="flex flex-col items-center gap-0.5">
                <span className="text-xs font-extrabold text-ink-faint uppercase">
                  {i === 0 ? 'Now' : DateTime.fromISO(d.date).toFormat('ccc')}
                </span>
                <DayIcon size={16} className="text-ember-deep" />
                <span className="text-xs font-bold">{d.high}°</span>
              </span>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function ChoresProgressTile({ compact }: TileProps) {
  const { data: chores = [] } = useChoresDay(today())
  const { data: people = [] } = usePeople()
  const withChores = people.filter((p) => chores.some((c) => c.personId === p.id))
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Chores today</TileTitle>
      {withChores.length === 0 ? (
        <Placeholder>No chores today</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-2 overflow-hidden">
          {withChores.map((p) => {
            const mine = chores.filter((c) => c.personId === p.id)
            const done = mine.filter((c) => c.completed).length
            const pct = mine.length === 0 ? 0 : Math.round((done / mine.length) * 100)
            return (
              <div key={p.id} className="flex items-center gap-2">
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold"
                  style={{ backgroundColor: p.color, color: textOn(p.color) }}
                >
                  {initials(p.name)}
                </span>
                <span className="min-w-0 flex-1">
                  {!compact && <span className="block truncate text-xs font-bold">{p.name}</span>}
                  <span className="block h-2.5 overflow-hidden rounded-full bg-paper-deep">
                    <span
                      className="block h-full rounded-full transition-all"
                      style={{ width: `${pct}%`, backgroundColor: p.color }}
                    />
                  </span>
                </span>
                <span className="shrink-0 text-xs font-extrabold text-ink-soft">
                  {done === mine.length ? <CheckIcon size={16} className="text-[#46A758]" /> : `${done}/${mine.length}`}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function StarBalancesTile({ compact }: TileProps) {
  const { data: people = [] } = usePeople()
  const { data: balances = [] } = useBalances()
  const kids = people.filter((p) => p.role === 'child')
  const shown = kids.length > 0 ? kids : people
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Stars</TileTitle>
      {shown.length === 0 ? (
        <Placeholder>Add family members in Settings</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5 overflow-hidden">
          {shown.map((p) => (
            <div key={p.id} className="flex items-center gap-2">
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold"
                style={{ backgroundColor: p.color, color: textOn(p.color) }}
              >
                {initials(p.name)}
              </span>
              {!compact && <span className="min-w-0 flex-1 truncate text-sm font-bold">{p.name}</span>}
              <span className={`font-extrabold text-ember-deep ${compact ? 'ml-auto text-sm' : 'text-base'}`}>
                ★ {balances.find((b) => b.personId === p.id)?.balance ?? 0}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function ListTile({ tile, compact }: TileProps) {
  const { data: lists = [] } = useLists()
  const list = lists.find((l) => l.id === tile.config?.listId)
  if (!list) return <Placeholder>List not found — re-add this tile</Placeholder>
  const unchecked = list.items.filter((i) => !i.checked)
  const maxItems = compact ? 4 : 8
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="mb-2 flex shrink-0 items-center gap-2">
        <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ backgroundColor: list.color }} />
        <span
          className={`truncate font-display font-bold leading-tight tracking-tight ${compact ? 'text-base' : 'text-xl'}`}
          style={{ color: 'var(--tile-title-color, var(--color-ink))' }}
        >
          {list.name}
        </span>
      </div>
      {unchecked.length === 0 ? (
        <Placeholder>All done!</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-col gap-1 overflow-hidden">
          {unchecked.slice(0, maxItems).map((item) => (
            <span key={item.id} className="flex items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full border-2" style={{ borderColor: list.color }} />
              <span className={`truncate font-bold ${compact ? 'text-sm' : 'text-base'}`}>{item.text}</span>
            </span>
          ))}
          {unchecked.length > maxItems && (
            <span className="text-xs font-extrabold text-ink-faint">+{unchecked.length - maxItems} more</span>
          )}
        </div>
      )}
    </div>
  )
}

export function MealsTile({ compact }: TileProps) {
  const { data: meals = [] } = useMeals(today(), today())
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Meals today</TileTitle>
      {meals.length === 0 ? (
        <Placeholder>No meals planned</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5 overflow-hidden">
          {meals.map((m) => (
            <span key={m.slot} className="flex items-center gap-2">
              <span
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white"
                style={{ backgroundColor: SLOT_META[m.slot].color }}
              >
                {SLOT_META[m.slot].letter}
              </span>
              <span className={`truncate font-bold ${compact ? 'text-sm' : 'text-base'}`}>{m.text}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

export function ClockTile({ compact }: TileProps) {
  const { data: settings } = useSettings()
  const [now, setNow] = useState(() => DateTime.now().setZone(ZONE))
  useEffect(() => {
    const t = setInterval(() => setNow(DateTime.now().setZone(ZONE)), 10_000)
    return () => clearInterval(t)
  }, [])
  const timeFormat = settings?.timeFormat ?? '12h'
  return (
    <div className="flex h-full flex-col items-center justify-center overflow-hidden">
      <span className={`font-display leading-none ${compact ? 'text-4xl' : 'text-5xl'}`}>
        {timeFormat === '24h' ? now.toFormat('HH:mm') : now.toFormat('h:mm')}
      </span>
      <span className="mt-1 text-sm font-bold text-ink-soft">{now.toFormat('ccc, LLL d')}</span>
    </div>
  )
}

export function NewsTile({ tile, compact }: TileProps) {
  const preset = tile.config?.feedId ? presetById(tile.config.feedId) : undefined
  const { data: feed, isError } = useQuery({
    queryKey: ['rss', tile.config?.feedId],
    queryFn: () => ipcInvoke('rss:getFeed', { feedId: tile.config!.feedId! }),
    enabled: !!preset,
    refetchInterval: 15 * 60_000,
    retry: 2
  })
  if (!preset) return <Placeholder>Feed not found — re-add this tile</Placeholder>

  const maxItems = compact ? 3 : Math.max(3, tile.h * 2 - 1)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>{preset.label}</TileTitle>
      {isError && !feed ? (
        <Placeholder>Couldn't load headlines — will retry</Placeholder>
      ) : !feed ? (
        <Placeholder>Loading headlines…</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-col gap-1.5 overflow-hidden">
          {feed.items.slice(0, maxItems).map((item, i) => (
            <div key={i} className="flex items-start gap-2">
              <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-ember" />
              <span className="min-w-0 flex-1">
                <span
                  className={`block overflow-hidden font-bold text-ellipsis ${compact ? 'text-xs whitespace-nowrap' : 'line-clamp-2 text-sm'}`}
                >
                  {item.title}
                </span>
                {item.publishedAt && !compact && (
                  <span className="block text-xs font-bold text-ink-faint">
                    {DateTime.fromISO(item.publishedAt).toRelative()}
                  </span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const TIMER_PRESETS_SEC = [60, 180, 300, 600, 900]

export function TimerTile({ compact }: TileProps) {
  const timers = useTimers((s) => s.timers)
  const add = useTimers((s) => s.add)
  const cancel = useTimers((s) => s.cancel)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])

  const anyRinging = timers.some((t) => now >= t.endsAt)
  useEffect(() => {
    if (!anyRinging) return
    startAlarm()
    return () => stopAlarm()
  }, [anyRinging])

  const preset = (sec: number): string => (sec >= 60 ? `${sec / 60}m` : `${sec}s`)

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Timers</TileTitle>

      <div className="mb-2 flex shrink-0 flex-wrap gap-1.5">
        {TIMER_PRESETS_SEC.map((sec) => (
          <button
            key={sec}
            type="button"
            aria-label={`Start a ${preset(sec)} timer`}
            onClick={() => add(sec)}
            className="pressable rounded-lg bg-paper-deep px-2.5 py-1 text-sm font-extrabold text-ink-soft"
          >
            {preset(sec)}
          </button>
        ))}
      </div>

      {timers.length === 0 ? (
        <div className="flex flex-1 items-center justify-center px-2 text-center text-sm font-bold text-ink-faint">
          Tap a preset, or say “set a timer for 5 minutes”
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
          {timers.map((t) => {
            const remaining = Math.max(0, Math.ceil((t.endsAt - now) / 1000))
            const ringing = remaining <= 0
            const pct = Math.min(100, Math.max(0, (1 - remaining / t.durationSec) * 100))
            return (
              <div
                key={t.id}
                className={`flex shrink-0 items-center gap-2 rounded-xl px-2.5 py-1.5 ${
                  ringing ? 'animate-pulse bg-ember text-white' : 'bg-paper-deep/60'
                }`}
              >
                <span className="min-w-0 flex-1">
                  {t.label && (
                    <span className={`block truncate text-xs font-extrabold ${ringing ? 'text-white/90' : 'text-ink-faint'}`}>
                      {t.label}
                    </span>
                  )}
                  <span className={`block font-display tabular-nums ${compact ? 'text-xl' : 'text-2xl'} leading-none`}>
                    {ringing ? 'Done!' : formatDuration(remaining)}
                  </span>
                  {!ringing && !compact && (
                    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-paper-deep">
                      <span className="block h-full rounded-full bg-ember transition-all" style={{ width: `${pct}%` }} />
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  aria-label={ringing ? `Dismiss ${t.label ?? 'timer'}` : `Cancel ${t.label ?? 'timer'}`}
                  onClick={() => cancel(t.id)}
                  className={`pressable flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${
                    ringing ? 'bg-white/25 text-white' : 'text-ink-faint hover:bg-paper-deep'
                  }`}
                >
                  ✕
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function BirdNetTile({ tile, compact }: TileProps) {
  const url = tile.config?.birdnetUrl
  const covered = useKioskState((s) => s.covered)
  const { data, isError } = useQuery({
    queryKey: ['birdnet', url],
    queryFn: () => ipcInvoke('birdnet:getDetections', { url: url! }),
    enabled: !!url && !covered,
    refetchInterval: 20_000
  })

  if (!url) return <Placeholder>Add your BirdNET-Go URL — re-add this tile</Placeholder>

  const maxItems = compact ? 3 : Math.max(2, tile.h * 2 - 1)
  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Birds</TileTitle>
      {isError && !data ? (
        <Placeholder>Couldn&apos;t reach BirdNET — will retry</Placeholder>
      ) : !data ? (
        <Placeholder>Loading detections…</Placeholder>
      ) : data.detections.length === 0 ? (
        <Placeholder>No detections yet</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-col gap-1.5 overflow-hidden">
          {data.detections.slice(0, maxItems).map((det) => (
            <div key={`${det.id}-${det.timestamp}`} className="flex min-w-0 items-center gap-2">
              {det.image && (
                <img
                  src={det.image}
                  alt=""
                  loading="lazy"
                  onError={(e) => (e.currentTarget.style.display = 'none')}
                  className={`shrink-0 rounded-lg object-cover ${compact ? 'h-7 w-7' : 'h-9 w-9'}`}
                />
              )}
              <span className="min-w-0 flex-1">
                <span className={`block truncate font-bold ${compact ? 'text-sm' : 'text-base'}`}>
                  {det.commonName}
                </span>
                <span className="block text-xs font-bold text-ink-faint">
                  {Math.round(det.confidence * 100)}% · {DateTime.fromISO(det.timestamp).toRelative()}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const CAMERA_RETRY_MS = 10_000

export function CameraTile({ tile }: TileProps) {
  const cameraId = tile.config?.cameraId ?? null
  const { data: cameras, isPending: camerasLoading } = useQuery({
    queryKey: ['cameras'],
    queryFn: () => ipcInvoke('camera:list', undefined)
  })
  const camera = (cameras ?? []).find((c) => c.id === cameraId)
  // depend on stable scalars, not the array entry — unrelated cache refreshes
  // must not tear down a live stream
  const cameraFound = camera !== undefined && !camera.needsUrl
  const covered = useKioskState((s) => s.covered)
  const videoRef = useRef<HTMLVideoElement>(null)
  const [status, setStatus] = useState<'connecting' | 'live' | 'error'>('connecting')
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    const video = videoRef.current
    if (!cameraId || !cameraFound || !video || covered) return
    if (!mpegts.isSupported()) {
      setStatus('error')
      return
    }
    let player: mpegts.Player | null = null
    let stopped = false
    let sessionId: string | null = null
    let wentLive = false
    let retryTimer: number | undefined
    setStatus('connecting')

    const fail = (): void => {
      if (stopped || retryTimer !== undefined) return
      setStatus('error')
      retryTimer = window.setTimeout(() => setRetryKey((k) => k + 1), CAMERA_RETRY_MS)
    }
    // a stream that never produces media within 15s is dead — retry
    const watchdog = window.setTimeout(() => {
      if (!wentLive) fail()
    }, 15_000)
    // the <video> element rendering frames is the ground truth for liveness:
    // some streams (e.g. UniFi Protect) play fine without mpegts.js ever
    // emitting MEDIA_INFO, and the watchdog must not kill those
    const goLive = (): void => {
      if (stopped) return
      wentLive = true
      setStatus('live')
    }
    video.addEventListener('playing', goLive)

    ipcInvoke('camera:start', { cameraId })
      .then((res) => {
        if (stopped) {
          void ipcInvoke('camera:stop', { sessionId: res.sessionId })
          return
        }
        sessionId = res.sessionId
        player = mpegts.createPlayer(
          { type: 'mpegts', isLive: true, url: res.wsUrl },
          { enableStashBuffer: false, liveBufferLatencyChasing: true, autoCleanupSourceBuffer: true }
        )
        player.attachMediaElement(video)
        player.on(mpegts.Events.ERROR, fail)
        player.on(mpegts.Events.MEDIA_INFO, goLive)
        player.load()
        void player.play()?.catch(() => undefined)
      })
      .catch(fail)

    return () => {
      stopped = true
      video.removeEventListener('playing', goLive)
      window.clearTimeout(watchdog)
      if (retryTimer) window.clearTimeout(retryTimer)
      try {
        player?.destroy()
      } catch {
        // already torn down
      }
      if (sessionId) void ipcInvoke('camera:stop', { sessionId })
    }
  }, [cameraId, cameraFound, covered, retryKey])

  if (!cameraId || camerasLoading) return <Placeholder>Connecting…</Placeholder>
  if (!camera) return <Placeholder>Camera not found — re-add this tile</Placeholder>
  if (camera.needsUrl) return <Placeholder>Saved camera address can't be read — remove the camera and add it again</Placeholder>

  return (
    <div className="relative -m-4 h-[calc(100%+2rem)] overflow-hidden bg-black/90">
      <video ref={videoRef} muted autoPlay playsInline className="h-full w-full object-cover" />
      <span className="absolute top-2 left-2 rounded-full bg-black/55 px-2.5 py-1 text-xs font-extrabold text-white/90">
        {camera.name}
        {status === 'live' && <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-[#e5484d] align-middle" />}
      </span>
      {status !== 'live' && (
        <span className="absolute inset-0 flex items-center justify-center text-sm font-bold text-white/70">
          {status === 'connecting' ? 'Connecting…' : 'Camera unavailable — retrying'}
        </span>
      )}
    </div>
  )
}

export function PhotoTile({ tile }: TileProps) {
  const { data: photos = [] } = useQuery({
    queryKey: ['screensaverPhotos'],
    queryFn: () => ipcInvoke('screensaver:listPhotos', undefined),
    staleTime: 60_000
  })
  const [index, setIndex] = useState(0)
  useEffect(() => {
    if (photos.length < 2) return
    const t = setInterval(() => setIndex((i) => (i + 1) % photos.length), 30_000)
    return () => clearInterval(t)
  }, [photos.length])
  if (photos.length === 0) return <Placeholder>Pick a photo folder in Settings → General</Placeholder>
  const src = photos[(index + tile.id.length) % photos.length]
  return (
    <div className="-m-4 h-[calc(100%+2rem)] overflow-hidden">
      <img key={src} src={src} alt="" className="h-full w-full object-cover" style={{ animation: 'fade-in 1s ease backwards' }} />
    </div>
  )
}

export function TempleGoalTile({ compact }: TileProps) {
  const month = DateTime.now().setZone(ZONE).toFormat('yyyy-MM')
  const monthLabel = DateTime.now().setZone(ZONE).toFormat('LLLL')
  const setView = useUi((s) => s.setView)
  const { data: hub } = useFamilyHubStatus()
  const { data: temple, isPending } = useTempleMonth(month)
  const mut = useTempleMutations()
  const [goalDraft, setGoalDraft] = useState(2)

  useEffect(() => {
    if (temple && !temple.optedIn) {
      setGoalDraft(temple.lastMonthTarget ?? 2)
    }
  }, [temple?.optedIn, temple?.lastMonthTarget])

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <button
        type="button"
        onClick={() => setView('goals')}
        className="pressable mb-2 flex shrink-0 items-center justify-between gap-2 text-left"
      >
        <span
          className={`truncate font-display font-bold leading-tight tracking-tight ${compact ? 'text-base' : 'text-xl'}`}
          style={{ color: 'var(--tile-title-color, var(--color-ink))' }}
        >
          Temple Goal · {monthLabel}
        </span>
        {temple?.optedIn && (
          <span className="shrink-0 text-sm font-extrabold tabular-nums text-ember">
            {temple.pooledCompleted ?? 0}/{temple.pooledTarget ?? 0}
          </span>
        )}
      </button>

      {!hub?.connected ? (
        <button
          type="button"
          onClick={() => setView('goals')}
          className="flex flex-1 items-center justify-center rounded-xl bg-paper-deep/40 p-2 text-center text-sm font-bold text-ink-faint"
        >
          Connect Family Hub in Settings
        </button>
      ) : isPending && !temple ? (
        <div className="flex flex-1 items-center justify-center text-sm font-bold text-ink-faint">Loading…</div>
      ) : !temple?.optedIn ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl bg-paper-deep/40 p-2">
          <p className="text-center text-sm font-extrabold text-ink-soft">
            Join {monthLabel}&apos;s goal
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setGoalDraft((v) => Math.max(1, v - 1))}
              className="pressable flex h-8 w-8 items-center justify-center rounded-full border border-line bg-card text-lg font-bold"
              aria-label="Decrease goal"
            >
              −
            </button>
            <span className="min-w-7 text-center font-display text-2xl font-semibold tabular-nums">{goalDraft}</span>
            <button
              type="button"
              onClick={() => setGoalDraft((v) => Math.min(200, v + 1))}
              className="pressable flex h-8 w-8 items-center justify-center rounded-full border border-line bg-card text-lg font-bold"
              aria-label="Increase goal"
            >
              +
            </button>
          </div>
          <button
            type="button"
            onClick={() => mut.setGoal.mutate({ month, targetCount: goalDraft })}
            disabled={mut.setGoal.isPending}
            className="pressable rounded-full bg-ember px-4 py-1.5 text-sm font-extrabold text-white disabled:opacity-40"
          >
            {mut.setGoal.isPending ? 'Joining…' : 'Opt In'}
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={() => setView('goals')}
            className="flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden py-1"
          >
            <TempleCircleGrid
              target={temple.pooledTarget ?? 0}
              completed={temple.pooledCompleted ?? 0}
              compact={compact}
              tile
              centered
            />
          </button>
          <div className="mt-2 flex shrink-0 items-center justify-between gap-2 border-t border-line/70 pt-2">
            <span className="text-base font-extrabold text-ink-soft tabular-nums">
              You: <span className="text-ink">{temple.myCompleted}/{temple.myTarget ?? 0}</span>
            </span>
            <button
              type="button"
              onClick={() => mut.adjustCount.mutate({ month, delta: 1 })}
              disabled={mut.adjustCount.isPending}
              className="pressable min-h-10 rounded-full bg-ember px-5 text-base font-extrabold text-white shadow-sm disabled:opacity-40"
            >
              +1
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function ScriptureStudyTile({ compact }: TileProps) {
  const month = DateTime.now().setZone(ZONE).toFormat('yyyy-MM')
  const setView = useUi((s) => s.setView)
  const { data: scripture, isPending } = useScriptureMonth(month)
  const mut = useScriptureMutations()

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <button
        type="button"
        onClick={() => setView('goals')}
        className="pressable mb-2 flex shrink-0 items-center justify-between gap-2 text-left"
      >
        <span
          className={`truncate font-display font-bold leading-tight tracking-tight ${compact ? 'text-base' : 'text-xl'}`}
          style={{ color: 'var(--tile-title-color, var(--color-ink))' }}
        >
          Scripture Study
        </span>
        <span className="shrink-0 text-xs font-bold text-ink-faint">Today</span>
      </button>

      {isPending && !scripture ? (
        <div className="flex flex-1 items-center justify-center text-sm font-bold text-ink-faint">Loading…</div>
      ) : !scripture || scripture.tracks.length === 0 ? (
        <button
          type="button"
          onClick={() => setView('goals')}
          className="flex flex-1 items-center justify-center text-center text-sm font-bold text-ink-faint"
        >
          Tap to add study tracks
        </button>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
          {scripture.tracks.map((track) => (
            <button
              key={track.id}
              type="button"
              onClick={() => mut.toggleLog.mutate({ trackId: track.id, date: scripture.today })}
              className="pressable flex shrink-0 items-center gap-2.5 rounded-xl bg-paper-deep/45 px-2.5 py-1.5 text-left"
            >
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-colors"
                style={{
                  borderColor: track.color,
                  backgroundColor: track.completedToday ? track.color : 'transparent'
                }}
              >
                {track.completedToday && <CheckIcon size={14} style={{ color: textOn(track.color) }} />}
              </span>
              <span
                className={`min-w-0 flex-1 truncate ${compact ? 'text-base' : 'text-lg'} font-bold ${
                  track.completedToday ? 'text-ink-soft' : 'text-ink'
                }`}
              >
                {track.label}
              </span>
              {track.streak > 0 && (
                <span className="shrink-0 text-sm font-extrabold tabular-nums text-ink-faint">
                  {track.streak}d
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function GratitudeTreeTile({ compact }: TileProps) {
  const year = DateTime.now().setZone(ZONE).year
  const season = useCurrentGratitudeSeason()
  const setView = useUi((s) => s.setView)
  const { data: tree, isPending } = useGratitudeTree('local', year)
  const allLeaves = tree?.leaves ?? []
  const recent = allLeaves.slice(compact ? -1 : -2).reverse()

  // Show only 1–2 recent leaves on the miniature seasonal tree, scaled large enough to read!
  const tileSlots =
    recent.length <= 1
      ? [{ x: 500, y: season.isPine ? 305 : 235, rot: -3, scale: 2.35 }]
      : season.isPine
        ? [
            { x: 435, y: 245, rot: 0, scale: 1.85 },
            { x: 565, y: 398, rot: 0, scale: 1.85 }
          ]
        : [
            { x: 375, y: 188, rot: -7, scale: 1.85 },
            { x: 615, y: 315, rot: 6, scale: 1.85 }
          ]

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <button
        type="button"
        onClick={() => setView('gratitude')}
        className="pressable mb-2 flex shrink-0 items-center justify-between gap-2 text-left"
      >
        <span
          className={`truncate font-display font-bold leading-tight tracking-tight ${compact ? 'text-base' : 'text-xl'}`}
          style={{ color: 'var(--tile-title-color, var(--color-ink))' }}
        >
          Gratitude Tree
        </span>
        <span className="shrink-0 text-xs font-bold tabular-nums text-ink-faint">
          {allLeaves.length} {allLeaves.length === 1 ? 'note' : 'notes'}
        </span>
      </button>

      {isPending && !tree ? (
        <div className="flex flex-1 items-center justify-center text-sm font-bold text-ink-faint">Loading…</div>
      ) : (
        <button
          type="button"
          onClick={() => setView('gratitude')}
          className="pressable relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-2xl"
          aria-label="Open Gratitude Tree"
        >
          <svg
            viewBox={season.isPine ? '155 24 690 520' : '90 30 820 460'}
            preserveAspectRatio="xMidYMid meet"
            className="h-full w-full select-none"
          >
            <SeasonalTreeScene season={season} uid="home-tile" />
            {recent.map((leaf, i) => {
              const slot = tileSlots[i]!
              const pal = tagColorForLeaf(season, leaf.id, i)
              return (
                <ReadableSeasonalLeaf
                  key={leaf.id}
                  text={leafDisplayText(leaf)}
                  x={slot.x}
                  y={slot.y}
                  rot={slot.rot}
                  nodeScale={slot.scale}
                  season={season}
                  fill={pal.fill}
                  border={pal.border}
                />
              )
            })}
          </svg>
          {recent.length === 0 && (
            <span className="pointer-events-none absolute rounded-xl bg-card/90 px-3 py-1.5 text-sm font-bold text-ink-soft shadow-xs">
              Tap to add the first note
            </span>
          )}
        </button>
      )}

      <div className="mt-2 flex shrink-0 items-center justify-between gap-2 border-t border-line/70 pt-2">
        <span className="text-xs font-bold text-ink-faint">{season.label}</span>
        <button
          type="button"
          onClick={() => setView('gratitude')}
          className="pressable min-h-10 rounded-full bg-ember px-4 text-sm font-extrabold text-white shadow-sm"
        >
          + Add Leaf
        </button>
      </div>
    </div>
  )
}

export function BargainFindsTile({ compact }: TileProps) {
  const setView = useUi((s) => s.setView)
  const { data: feed, isPending } = useBargains()
  const active = (feed?.posts ?? []).filter((p) => p.isActive)
  const shown = active.slice(0, compact ? 4 : 6)

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <button
        type="button"
        onClick={() => setView('bargains')}
        className="pressable mb-2 flex shrink-0 items-center justify-between gap-2 text-left"
      >
        <span
          className={`truncate font-display font-bold leading-tight tracking-tight ${compact ? 'text-base' : 'text-xl'}`}
          style={{ color: 'var(--tile-title-color, var(--color-ink))' }}
        >
          Bargain Finds
        </span>
        <span className="shrink-0 text-xs font-bold tabular-nums text-ink-faint">
          {active.length} {active.length === 1 ? 'deal' : 'deals'}
        </span>
      </button>

      {isPending && !feed ? (
        <div className="flex flex-1 items-center justify-center text-sm font-bold text-ink-faint">Loading…</div>
      ) : shown.length === 0 ? (
        <button
          type="button"
          onClick={() => setView('bargains')}
          className="flex flex-1 items-center justify-center rounded-xl bg-paper-deep/40 p-2 text-center text-sm font-bold text-ink-faint"
        >
          No active deals yet
        </button>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto">
          {shown.map((deal) => (
            <button
              key={deal.id}
              type="button"
              onClick={() => setView('bargains')}
              className="pressable flex shrink-0 items-center justify-between gap-2 rounded-xl bg-paper-deep/45 px-2.5 py-2 text-left"
            >
              <span className="min-w-0 flex-1">
                <span className={`block truncate font-extrabold text-ink ${compact ? 'text-xs' : 'text-sm'}`}>
                  {deal.mode === 'structured' ? deal.itemName : deal.bodyText}
                </span>
                <span className={`block truncate font-semibold text-ink-faint ${compact ? 'text-[11px]' : 'text-xs'}`}>
                  {[deal.store, deal.isOngoing ? 'Everyday' : null, deal.householdName].filter(Boolean).join(' · ')}
                </span>
              </span>
              {deal.mode === 'structured' && deal.price && (
                <span className="shrink-0 rounded-full bg-ember px-2.5 py-1 text-xs font-extrabold text-white tabular-nums">
                  {deal.price}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      <div className="mt-2 flex shrink-0 justify-end border-t border-line/70 pt-2">
        <button
          type="button"
          onClick={() => setView('bargains')}
          className="pressable min-h-10 rounded-full bg-ember px-4 text-sm font-extrabold text-white shadow-sm"
        >
          + Share
        </button>
      </div>
    </div>
  )
}

export function ComeFollowMeTile({ compact }: TileProps) {
  const { data: daily, isPending } = useGospelDaily()
  const cfm = daily?.comeFollowMe
  const metaLine = [cfm?.dateRange, cfm?.volume].filter(Boolean).join(' · ')

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Come, Follow Me</TileTitle>
      {isPending && !daily ? (
        <Placeholder>Loading…</Placeholder>
      ) : daily && !daily.connected ? (
        <Placeholder>Connect Family Hub in Settings</Placeholder>
      ) : !cfm ? (
        <Placeholder>Unable to load this week’s reading</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 items-stretch gap-3 overflow-hidden">
          {cfm.imageDataUrl && !compact && (
            <div className="h-full w-24 shrink-0 overflow-hidden rounded-xl bg-paper-deep/40">
              <img src={cfm.imageDataUrl} alt={cfm.title} className="h-full w-full object-cover" />
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col justify-between overflow-hidden">
            <div className="min-h-0 overflow-hidden">
              {metaLine && (
                <div className="mb-1 truncate text-xs font-extrabold tracking-wide text-ember-deep uppercase">
                  {metaLine}
                </div>
              )}
              <div
                className={`font-display font-bold leading-snug text-ink ${compact ? 'line-clamp-3 text-base' : 'line-clamp-3 text-lg'}`}
              >
                {cfm.title}
              </div>
            </div>
            {!compact && cfm.href && (
              <div className="mt-1 shrink-0 text-xs font-extrabold text-ink-faint">Tap to open lesson →</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function VerseOfTheDayTile({ compact }: TileProps) {
  const { data: daily, isPending } = useGospelDaily()
  const verse = daily?.verseOfTheDay

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Verse of the Day</TileTitle>
      {isPending && !daily ? (
        <Placeholder>Loading…</Placeholder>
      ) : daily && !daily.connected ? (
        <Placeholder>Connect Family Hub in Settings</Placeholder>
      ) : !verse ? (
        <Placeholder>Unable to load today’s verse</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden">
          <p
            className={`min-h-0 overflow-hidden font-semibold leading-snug text-ink ${compact ? 'line-clamp-4 text-sm' : 'line-clamp-5 text-base'}`}
          >
            {verse.text}
          </p>
          <div className="mt-2 shrink-0 text-sm font-extrabold text-ember-deep">{verse.reference}</div>
        </div>
      )}
    </div>
  )
}

export function QuoteOfTheDayTile({ compact }: TileProps) {
  const { data: daily, isPending } = useGospelDaily()
  const quote = daily?.quoteOfTheDay

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Quote of the Day</TileTitle>
      {isPending && !daily ? (
        <Placeholder>Loading…</Placeholder>
      ) : daily && !daily.connected ? (
        <Placeholder>Connect Family Hub in Settings</Placeholder>
      ) : !quote ? (
        <Placeholder>Unable to load today’s quote</Placeholder>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col justify-between overflow-hidden">
          <p
            className={`min-h-0 overflow-hidden font-semibold leading-snug text-ink ${compact ? 'line-clamp-4 text-sm' : 'line-clamp-5 text-base'}`}
          >
            “{quote.text}”
          </p>
          <div className="mt-2 flex shrink-0 items-center gap-2">
            {quote.imageDataUrl && !compact && (
              <img
                src={quote.imageDataUrl}
                alt={quote.author}
                className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-line"
              />
            )}
            <span className="truncate text-sm font-extrabold text-ink-soft">— {quote.author}</span>
          </div>
        </div>
      )}
    </div>
  )
}

export function ImageOfTheWeekTile({ compact }: TileProps) {
  const { data: daily, isPending } = useGospelDaily()
  const img = daily?.imageOfTheWeek

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <TileTitle>Image of the Week</TileTitle>
      {isPending && !daily ? (
        <Placeholder>Loading…</Placeholder>
      ) : daily && !daily.connected ? (
        <Placeholder>Connect Family Hub in Settings</Placeholder>
      ) : !img || !img.imageDataUrl ? (
        <Placeholder>Unable to load this week’s image</Placeholder>
      ) : (
        <div className="relative min-h-0 flex-1 overflow-hidden rounded-2xl bg-paper-deep/40">
          <img src={img.imageDataUrl} alt={img.title} className="h-full w-full object-cover" />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/45 to-transparent px-3 pt-6 pb-2.5 text-white">
            <div className={`truncate font-display font-bold leading-tight ${compact ? 'text-xs' : 'text-sm'}`}>
              {img.title}
            </div>
            {img.artist && !compact && (
              <div className="truncate text-xs font-semibold text-white/85">{img.artist}</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

const SHORTCUT_ICONS = {
  calendar: CalendarIcon,
  chores: CheckSquareIcon,
  lists: ListIcon,
  goals: TargetIcon,
  gratitude: TreeIcon,
  bargains: TagIcon,
  recipes: BookOpenIcon,
  settings: GearIcon
} as const

export function NavShortcutTile({ tile, compact }: TileProps) {
  const { data: settings } = useSettings()
  const setView = useUi((s) => s.setView)
  const lastCalendarView = useUi((s) => s.lastCalendarView)
  const setSettingsOpen = useUi((s) => s.setSettingsOpen)
  const pushToast = useToasts((s) => s.push)

  const target = tile.config?.target ?? 'calendar'
  const meta = NAV_SHORTCUT_TARGETS.find((t) => t.target === target) ?? NAV_SHORTCUT_TARGETS[0]!
  const Icon = SHORTCUT_ICONS[target]
  const isRow = tile.h === 1 || (tile.w >= 4 && tile.h <= 2)

  const handleOpen = (): void => {
    if (target === 'calendar') {
      setView(lastCalendarView)
    } else if (target === 'settings') {
      setSettingsOpen(true)
    } else if (target === 'recipes' && (settings?.recipesMode ?? 'paprika') === 'paprika') {
      void ipcInvoke('kiosk:openRecipes', undefined).catch(() => {
        pushToast('Could not launch Paprika')
      })
    } else {
      setView(target)
    }
  }

  return (
    <button
      type="button"
      onClick={handleOpen}
      className={`pressable flex h-full w-full items-center justify-center overflow-hidden text-center ${
        isRow ? 'flex-row gap-3 px-2' : 'flex-col gap-3 p-1'
      }`}
    >
      <span
        className={`flex shrink-0 items-center justify-center rounded-2xl ${
          isRow ? 'h-11 w-11' : compact ? 'h-12 w-12' : 'h-16 w-16'
        }`}
        style={{
          backgroundColor: 'color-mix(in srgb, var(--tile-accent-color, var(--color-ember)) 16%, transparent)',
          color: 'var(--tile-title-color, var(--color-ember-deep))'
        }}
      >
        <Icon size={isRow ? 24 : compact ? 26 : 34} />
      </span>
      <span
        className={`truncate font-display font-bold leading-tight tracking-tight ${
          isRow ? 'text-xl' : compact ? 'text-lg' : 'text-2xl'
        }`}
        style={{ color: 'var(--tile-title-color, var(--color-ink))' }}
      >
        {meta.label}
      </span>
    </button>
  )
}

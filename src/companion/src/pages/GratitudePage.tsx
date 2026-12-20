import { useEffect, useRef, useState } from 'react'
import { DateTime } from 'luxon'
import { PERSON_COLORS, type GratitudeLeafDto, type GratitudeLeafKind } from '@shared/types'
import {
  useGratitudeHouseholds,
  useGratitudeMedia,
  useGratitudeMutations,
  useGratitudeTree,
  usePeople
} from '../api/hooks'
import { Card, EmptyNote, GhostButton, PrimaryButton, TextInput, textOn } from '../components/ui'

const DRAW_COLORS = [
  '#34302A',
  '#E5484D',
  '#F76B15',
  '#FFB224',
  '#46A758',
  '#12A594',
  '#0091FF',
  '#6E56CF',
  '#D6409F',
  '#8B5A2B'
]

function firstInitial(name: string): string {
  return (name.trim()[0] ?? '?').toUpperCase()
}

const LEAF_PATH = 'M17 47 C11 31 18 13 49 12 C51 39 36 52 17 47 Z'
const ACORN_STEM_PATH = 'M32 15.5 Q32.5 11.5 34 9'
const ACORN_CAP_PATH =
  'M15 27 C13 18 22 13 32 13 C42 13 51 18 49 27 C43 24.2 37.5 23.2 32 23.2 C26.5 23.2 21 24.2 15 27 Z'
const ACORN_NUT_PATH =
  'M17 30.2 C22 27.6 27 26.8 32 26.8 C37 26.8 42 27.6 47 30.2 C48 42.5 42 50.5 34.2 54.6 C32.8 55.4 31.2 55.4 29.8 54.6 C22 50.5 16 42.5 17 30.2 Z'
const BIRD_PATH = 'M8 30 C11 45 22 52 34 52 C46 52 53 42 52 29 L58 25 L52 22 C50 13 39 11 34 19 C28 28 19 32 8 30 Z'

function GratitudeBadge({
  kind,
  authorName,
  color,
  className = 'h-11 w-11',
  tiltDeg = 0
}: {
  kind: GratitudeLeafKind
  authorName: string
  color: string
  className?: string
  tiltDeg?: number
}) {
  const letter = firstInitial(authorName)
  const ink = textOn(color)
  const textPos = kind === 'text' ? { x: 34, y: 31.5 } : kind === 'drawing' ? { x: 32, y: 40.5 } : { x: 33.5, y: 37.5 }
  const fontSize = kind === 'drawing' ? 20 : 21
  const shapeTransform = tiltDeg !== 0 ? `rotate(${tiltDeg} 32 32)` : undefined

  return (
    <svg viewBox="0 0 64 64" className={`overflow-visible drop-shadow-sm ${className}`} aria-hidden="true">
      <g transform={shapeTransform}>
        {kind === 'text' && (
          <>
            <path
              d="M17 47 L11 53"
              fill="none"
              strokeWidth="10"
              strokeLinecap="round"
              className="stroke-white dark:stroke-[#F5EFE6]/85"
            />
            <path
              d={LEAF_PATH}
              strokeWidth="6"
              strokeLinejoin="round"
              className="fill-white stroke-white dark:fill-[#F5EFE6]/85 dark:stroke-[#F5EFE6]/85"
            />
            <path d="M17 47 L11 53" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round" />
            <path d={LEAF_PATH} fill={color} />
            <path
              d="M16.5 47.5 L24.5 39.5"
              fill="none"
              strokeWidth="2.8"
              strokeLinecap="round"
              className="stroke-white dark:stroke-[#F5EFE6]/85"
            />
          </>
        )}

        {kind === 'drawing' && (
          <>
            <path
              d={ACORN_STEM_PATH}
              fill="none"
              strokeWidth="10"
              strokeLinecap="round"
              className="stroke-white dark:stroke-[#F5EFE6]/85"
            />
            <path
              d={ACORN_CAP_PATH}
              strokeWidth="6.5"
              strokeLinejoin="round"
              className="fill-white stroke-white dark:fill-[#F5EFE6]/85 dark:stroke-[#F5EFE6]/85"
            />
            <path
              d={ACORN_NUT_PATH}
              strokeWidth="6.5"
              strokeLinejoin="round"
              className="fill-white stroke-white dark:fill-[#F5EFE6]/85 dark:stroke-[#F5EFE6]/85"
            />
            <path d={ACORN_STEM_PATH} fill="none" stroke={color} strokeWidth="4.8" strokeLinecap="round" />
            <path d={ACORN_CAP_PATH} fill={color} />
            <path d={ACORN_NUT_PATH} fill={color} />
          </>
        )}

        {kind === 'voice' && (
          <>
            <path
              d={BIRD_PATH}
              strokeWidth="6"
              strokeLinejoin="round"
              className="fill-white stroke-white dark:fill-[#F5EFE6]/85 dark:stroke-[#F5EFE6]/85"
            />
            <path d={BIRD_PATH} fill={color} />
            <circle cx="44.5" cy="22.5" r="2.6" className="fill-white dark:fill-[#F5EFE6]/90" />
          </>
        )}
      </g>

      <text
        x={textPos.x}
        y={textPos.y}
        textAnchor="middle"
        dominantBaseline="central"
        fill={ink}
        fontSize={fontSize}
        fontWeight="800"
        className="select-none font-sans"
      >
        {letter}
      </text>
    </svg>
  )
}

function LeafIcon({ kind, className = 'h-4 w-4' }: { kind: GratitudeLeafKind; className?: string }) {
  if (kind === 'drawing') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
        <path d="M12 5.5 Q12.3 3.5 13.2 2.5" />
        <path d="M5.5 10.5 C5 7 8 5.5 12 5.5 C16 5.5 19 7 18.5 10.5 C16 9.3 14 9 12 9 C10 9 8 9.3 5.5 10.5 Z" />
        <path d="M6.8 11.2 C6.5 16 9 19.5 12 21 C15 19.5 17.5 16 17.2 11.2" />
      </svg>
    )
  }
  if (kind === 'voice') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
        <path d="M3 11.5 C4.2 17 8.5 19.5 13 19.5 C17.5 19.5 20 15.8 19.5 11 L22 9.5 L19.5 8.3 C18.8 5 14.6 4.2 12.8 7.3 C10.6 10.8 7.2 12.3 3 11.5 Z" />
        <circle cx="16.5" cy="8.6" r="0.9" fill="currentColor" stroke="none" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M6 18 L3.5 20.5" />
      <path d="M6 18 C4 12 6.5 4.5 19.5 4 C20 14.5 14 20 6 18 Z" />
      <path d="M6 18 L9.5 14.5" />
    </svg>
  )
}

function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

function leafPos(i: number, id: string): { x: number; y: number; rot: number } {
  const golden = 2.399963229728653
  const r = Math.min(0.92, 0.25 + Math.sqrt((i + 0.6) / 14) * 0.65)
  const angle = i * golden + ((hashStr(id) % 360) * Math.PI) / 180 * 0.08
  return {
    x: Math.max(16, Math.min(84, 50 + Math.cos(angle) * 32 * r)),
    y: Math.max(14, Math.min(68, 42 + Math.sin(angle) * 26 * r)),
    rot: (hashStr(id + 'r') % 52) - 26
  }
}

export function GratitudePage() {
  const thisYear = DateTime.now().year
  const [year, setYear] = useState(thisYear)
  const [selectedHh, setSelectedHh] = useState<string>('local')
  const [viewMode, setViewMode] = useState<'tree' | 'list'>('tree')
  const [selectedLeaf, setSelectedLeaf] = useState<GratitudeLeafDto | null>(null)
  const [composerOpen, setComposerOpen] = useState(false)

  const { data: households = [] } = useGratitudeHouseholds(year)
  const { data: tree, isPending } = useGratitudeTree(selectedHh, year)

  const isOwn = tree ? tree.isSelf : selectedHh === 'local'
  const leaves = tree?.leaves ?? []

  return (
    <div className="flex flex-col gap-3.5 pb-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-xl bg-paper-deep p-1">
          <button
            type="button"
            onClick={() => setYear((y) => y - 1)}
            className="pressable rounded-lg px-2.5 py-1.5 text-sm font-extrabold text-ink-soft"
          >
            ←
          </button>
          <span className="min-w-18 text-center font-display text-lg font-semibold tabular-nums">
            {year}
          </span>
          <button
            type="button"
            onClick={() => setYear((y) => y + 1)}
            className="pressable rounded-lg px-2.5 py-1.5 text-sm font-extrabold text-ink-soft"
          >
            →
          </button>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-xl bg-paper-deep p-1">
            {(['tree', 'list'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setViewMode(m)}
                className={`pressable rounded-lg px-3 py-1.5 text-xs font-extrabold capitalize ${
                  viewMode === m ? 'bg-card text-ink shadow-sm' : 'text-ink-soft'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
          {isOwn && <PrimaryButton onClick={() => setComposerOpen(true)}>+ Leaf</PrimaryButton>}
        </div>
      </div>

      {households.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {households.map((hh) => {
            const active = hh.householdId === selectedHh
            return (
              <button
                key={hh.householdId}
                type="button"
                onClick={() => setSelectedHh(hh.householdId)}
                className={`pressable shrink-0 rounded-full border px-3 py-1.5 text-xs font-extrabold ${
                  active ? 'border-ink bg-ink text-card' : 'border-line bg-card text-ink-soft'
                }`}
              >
                {hh.isSelf ? 'Our Tree' : hh.displayName} · {hh.leafCount}
              </button>
            )
          })}
        </div>
      )}

      {!isOwn && (
        <p className="text-xs font-bold text-ink-faint">Viewing read-only family tree</p>
      )}

      {isPending && !tree ? (
        <Card><EmptyNote>Loading…</EmptyNote></Card>
      ) : viewMode === 'tree' ? (
        <Card className="p-3">
          <div className="relative aspect-[4/3] w-full overflow-hidden">
            <svg viewBox="0 0 400 300" className="h-full w-full" aria-hidden="true">
              <ellipse cx="200" cy="285" rx="150" ry="18" className="fill-paper-deep/80" />
              <g className="text-[#46A758] dark:text-[#6E9E6E]">
                <circle cx="130" cy="126" r="70" fill="currentColor" opacity="0.11" />
                <circle cx="270" cy="126" r="70" fill="currentColor" opacity="0.11" />
                <circle cx="200" cy="96" r="82" fill="currentColor" opacity="0.13" />
              </g>
              <path
                d="M184,284 C188,238 186,198 176,166 C158,142 128,132 104,130
                   C136,125 162,134 182,150 C186,122 182,98 174,76
                   C188,96 196,116 198,138 C206,114 218,90 232,70
                   C220,96 214,122 212,146 C234,128 264,122 294,128
                   C262,136 232,148 218,172 C212,202 214,240 218,284 Z"
                fill="#7B563D"
              />
            </svg>

            {leaves.slice(-28).map((leaf, i) => {
              const p = leafPos(i, leaf.id)
              const tilt = leaf.kind === 'text' ? p.rot * 0.6 : leaf.kind === 'drawing' ? p.rot * 0.25 : p.rot * 0.15
              return (
                <button
                  key={leaf.id}
                  type="button"
                  onClick={() => setSelectedLeaf(leaf)}
                  aria-label={`${leaf.authorName}'s ${leaf.kind} leaf`}
                  className="pressable absolute flex h-11 w-11 items-center justify-center"
                  style={{
                    left: `${p.x}%`,
                    top: `${p.y}%`,
                    transform: 'translate(-50%, -50%)'
                  }}
                >
                  <GratitudeBadge
                    kind={leaf.kind}
                    authorName={leaf.authorName}
                    color={leaf.authorColor}
                    tiltDeg={tilt}
                    className="h-11 w-11"
                  />
                </button>
              )
            })}

            {leaves.length === 0 && (
              <div className="pointer-events-none absolute inset-x-0 top-[36%] text-center">
                <span className="rounded-xl bg-card/90 px-4 py-2 text-sm font-bold text-ink-soft shadow-sm">
                  No leaves yet for {year}
                </span>
              </div>
            )}
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 px-1 text-xs font-bold text-ink-faint">
            <div className="flex items-center gap-2.5">
              <span className="flex items-center gap-1"><LeafIcon kind="text" className="h-3.5 w-3.5" /> Note</span>
              <span className="flex items-center gap-1"><LeafIcon kind="drawing" className="h-3.5 w-3.5" /> Draw</span>
              <span className="flex items-center gap-1"><LeafIcon kind="voice" className="h-3.5 w-3.5" /> Voice</span>
            </div>
            <span className="tabular-nums">{leaves.length} {leaves.length === 1 ? 'leaf' : 'leaves'}</span>
          </div>
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          {leaves.length === 0 ? (
            <Card><EmptyNote>No leaves yet for {year}.</EmptyNote></Card>
          ) : (
            leaves
              .slice()
              .reverse()
              .map((leaf) => (
                <button
                  key={leaf.id}
                  type="button"
                  onClick={() => setSelectedLeaf(leaf)}
                  className="pressable flex items-center gap-3 rounded-card bg-card p-3.5 text-left shadow-card"
                >
                  <GratitudeBadge
                    kind={leaf.kind}
                    authorName={leaf.authorName}
                    color={leaf.authorColor}
                    className="h-10 w-10 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-extrabold text-ink">{leaf.authorName}</span>
                      <span className="shrink-0 text-xs font-bold text-ink-faint">
                        {DateTime.fromISO(leaf.createdAt).toFormat('LLL d')}
                      </span>
                    </div>
                    <p className="truncate text-sm font-semibold text-ink-soft">
                      {leaf.kind === 'text'
                        ? leaf.textBody
                        : leaf.caption || (leaf.kind === 'drawing' ? 'Drawing' : 'Voice message')}
                    </p>
                  </div>
                </button>
              ))
          )}
        </div>
      )}

      {selectedLeaf && (
        <MobileLeafModal
          leaf={selectedLeaf}
          canDelete={isOwn}
          onClose={() => setSelectedLeaf(null)}
        />
      )}

      {composerOpen && (
        <MobileComposerModal
          year={year}
          onClose={() => setComposerOpen(false)}
        />
      )}
    </div>
  )
}

function MobileLeafModal({
  leaf,
  canDelete,
  onClose
}: {
  leaf: GratitudeLeafDto
  canDelete: boolean
  onClose: () => void
}) {
  const mut = useGratitudeMutations()
  const { data: media, isPending } = useGratitudeMedia(leaf.id, leaf.kind !== 'text')

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim p-3 backdrop-blur-[3px] sm:items-center" onClick={onClose}>
      <div
        className="flex w-full max-w-md flex-col gap-3 rounded-card bg-card p-5 shadow-float"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3">
          <GratitudeBadge
            kind={leaf.kind}
            authorName={leaf.authorName}
            color={leaf.authorColor}
            className="h-11 w-11 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <h3 className="truncate font-display text-xl font-semibold">{leaf.authorName}</h3>
            <p className="text-xs font-bold text-ink-faint">
              {DateTime.fromISO(leaf.createdAt).toFormat('LLL d, yyyy · h:mm a')}
            </p>
          </div>
        </div>

        {leaf.kind === 'text' && (
          <p className="whitespace-pre-wrap rounded-xl bg-paper-deep/50 p-4 font-display text-lg text-ink">{leaf.textBody}</p>
        )}

        {leaf.kind === 'drawing' && (
          <div className="flex flex-col gap-2">
            <div className="flex min-h-40 items-center justify-center overflow-hidden rounded-xl border border-line bg-[#FFFDF8]">
              {isPending || !media ? (
                <p className="text-sm font-bold text-ink-faint">Loading drawing…</p>
              ) : (
                <img src={media.dataUrl} alt={leaf.caption ?? 'Drawing'} className="max-h-64 w-full object-contain" />
              )}
            </div>
            {leaf.caption && <p className="whitespace-pre-wrap text-center font-display text-base font-semibold">{leaf.caption}</p>}
          </div>
        )}

        {leaf.kind === 'voice' && (
          <div className="flex flex-col gap-2 rounded-xl bg-paper-deep/50 p-4">
            {isPending || !media ? (
              <p className="text-sm font-bold text-ink-faint">Loading voice message…</p>
            ) : (
              <audio controls src={media.dataUrl} className="w-full" />
            )}
            {leaf.caption && <p className="whitespace-pre-wrap font-display text-base font-semibold">{leaf.caption}</p>}
          </div>
        )}

        <div className="flex justify-between gap-2 pt-1">
          {canDelete ? (
            <GhostButton
              onClick={() => mut.deleteLeaf.mutate({ id: leaf.id }, { onSuccess: onClose })}
            >
              Delete
            </GhostButton>
          ) : (
            <span />
          )}
          <PrimaryButton onClick={onClose}>Close</PrimaryButton>
        </div>
      </div>
    </div>
  )
}

function MobileComposerModal({ year, onClose }: { year: number; onClose: () => void }) {
  const { data: people = [] } = usePeople()
  const mut = useGratitudeMutations()
  const [kind, setKind] = useState<GratitudeLeafKind>('text')
  const [authorId, setAuthorId] = useState<string>('guest')
  const [guestName, setGuestName] = useState('')
  const [textBody, setTextBody] = useState('')
  const [caption, setCaption] = useState('')
  const [error, setError] = useState<string | null>(null)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawingRef = useRef(false)
  const lastRef = useRef<{ x: number; y: number } | null>(null)
  const [brushColor, setBrushColor] = useState(DRAW_COLORS[6])
  const [hasDrawing, setHasDrawing] = useState(false)

  const canVoice =
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    Boolean(navigator.mediaDevices?.getUserMedia)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const [recording, setRecording] = useState(false)
  const [audioDataUrl, setAudioDataUrl] = useState<string | null>(null)
  const [durationMs, setDurationMs] = useState<number | null>(null)

  useEffect(() => {
    if (people.length > 0 && authorId === 'guest') {
      setAuthorId(people[0].id)
    }
  }, [people])

  useEffect(() => {
    if (kind !== 'drawing') return
    const ctx = canvasRef.current?.getContext('2d')
    if (ctx && !hasDrawing) {
      ctx.fillStyle = '#FFFDF8'
      ctx.fillRect(0, 0, 520, 320)
    }
  }, [kind, hasDrawing])

  const getPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * 520, y: ((e.clientY - r.top) / r.height) * 320 }
  }

  const startVoice = async (): Promise<void> => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const rec = new MediaRecorder(stream)
      const chunks: Blob[] = []
      const started = Date.now()
      rec.ondataavailable = (ev) => ev.data.size > 0 && chunks.push(ev.data)
      rec.onstop = () => {
        const dur = Math.min(30_000, Date.now() - started)
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' })
        const reader = new FileReader()
        reader.onloadend = () => {
          if (typeof reader.result === 'string') {
            setAudioDataUrl(reader.result)
            setDurationMs(dur)
          }
        }
        reader.readAsDataURL(blob)
        stream.getTracks().forEach((t) => t.stop())
      }
      recorderRef.current = rec
      rec.start(250)
      setRecording(true)
      setTimeout(() => {
        if (rec.state !== 'inactive') {
          rec.stop()
          setRecording(false)
        }
      }, 30_000)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Microphone unavailable')
    }
  }

  const save = (): void => {
    setError(null)
    const person = people.find((p) => p.id === authorId)
    const authorName = person ? person.name : guestName.trim()
    const authorColor = person ? person.color : PERSON_COLORS[2]
    if (!authorName) {
      setError('Enter a name')
      return
    }
    if (kind === 'text') {
      if (!textBody.trim()) return setError('Write a message')
      mut.createLeaf.mutate(
        { year, authorMemberId: person?.id ?? null, authorName, authorColor, kind, textBody: textBody.trim() },
        { onSuccess: onClose, onError: (e) => setError(e.message) }
      )
      return
    }
    if (kind === 'drawing') {
      if (!canvasRef.current || !hasDrawing) return setError('Draw something first')
      mut.createLeaf.mutate(
        {
          year,
          authorMemberId: person?.id ?? null,
          authorName,
          authorColor,
          kind,
          caption: caption.trim() || null,
          mediaDataUrl: canvasRef.current.toDataURL('image/png')
        },
        { onSuccess: onClose, onError: (e) => setError(e.message) }
      )
      return
    }
    if (!audioDataUrl) return setError('Record a voice message first')
    mut.createLeaf.mutate(
      {
        year,
        authorMemberId: person?.id ?? null,
        authorName,
        authorColor,
        kind,
        caption: caption.trim() || null,
        mediaDataUrl: audioDataUrl,
        durationMs
      },
      { onSuccess: onClose, onError: (e) => setError(e.message) }
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-scrim p-3 backdrop-blur-[3px] sm:items-center" onClick={onClose}>
      <div
        className="flex max-h-[88vh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-card bg-card p-5 shadow-float"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="font-display text-xl font-semibold">Add {year} Gratitude Leaf</h3>

        <div className="flex flex-wrap gap-1.5">
          {people.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setAuthorId(p.id)}
              className={`pressable rounded-full border px-3 py-1 text-xs font-extrabold ${
                authorId === p.id ? 'border-ink bg-ink text-card' : 'border-line bg-paper text-ink-soft'
              }`}
            >
              {p.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setAuthorId('guest')}
            className={`pressable rounded-full border px-3 py-1 text-xs font-extrabold ${
              authorId === 'guest' ? 'border-ink bg-ink text-card' : 'border-line bg-paper text-ink-soft'
            }`}
          >
            Guest
          </button>
        </div>

        {authorId === 'guest' && (
          <TextInput value={guestName} onChange={setGuestName} placeholder="Guest name" />
        )}

        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-paper-deep p-1">
          {(
            [
              { id: 'text', label: 'Message' },
              { id: 'drawing', label: 'Draw' },
              { id: 'voice', label: 'Voice' }
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setKind(tab.id)}
              className={`pressable rounded-lg py-2 text-xs font-extrabold ${
                kind === tab.id ? 'bg-card text-ink shadow-sm' : 'text-ink-soft'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {kind === 'text' && (
          <textarea
            rows={3}
            value={textBody}
            onChange={(e) => setTextBody(e.target.value)}
            placeholder="What are you grateful for?"
            className="w-full resize-none rounded-xl border border-line bg-paper px-3 py-2.5 text-base font-semibold outline-none placeholder:text-ink-faint focus:border-ember"
          />
        )}

        {kind === 'drawing' && (
          <div className="flex flex-col gap-2">
            <canvas
              ref={canvasRef}
              width={520}
              height={320}
              style={{ touchAction: 'none' }}
              onPointerDown={(e) => {
                const ctx = canvasRef.current?.getContext('2d')
                if (!ctx) return
                canvasRef.current!.setPointerCapture(e.pointerId)
                drawingRef.current = true
                lastRef.current = getPt(e)
                setHasDrawing(true)
              }}
              onPointerMove={(e) => {
                if (!drawingRef.current || !lastRef.current) return
                const ctx = canvasRef.current?.getContext('2d')
                if (!ctx) return
                const pt = getPt(e)
                ctx.beginPath()
                ctx.moveTo(lastRef.current.x, lastRef.current.y)
                ctx.lineTo(pt.x, pt.y)
                ctx.strokeStyle = brushColor
                ctx.lineWidth = 8
                ctx.lineCap = 'round'
                ctx.stroke()
                lastRef.current = pt
              }}
              onPointerUp={() => {
                drawingRef.current = false
                lastRef.current = null
              }}
              className="w-full rounded-xl border border-line bg-[#FFFDF8]"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {DRAW_COLORS.slice(0, 8).map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setBrushColor(c)}
                  className={`h-7 w-7 rounded-full ${brushColor === c ? 'ring-2 ring-ink ring-offset-1' : ''}`}
                  style={{ backgroundColor: c }}
                />
              ))}
              <button
                type="button"
                onClick={() => {
                  const ctx = canvasRef.current?.getContext('2d')
                  if (ctx) {
                    ctx.fillStyle = '#FFFDF8'
                    ctx.fillRect(0, 0, 520, 320)
                    setHasDrawing(false)
                  }
                }}
                className="ml-auto rounded-lg bg-paper-deep px-2.5 py-1 text-xs font-extrabold text-ink-soft"
              >
                Clear
              </button>
            </div>
            <textarea
              rows={3}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Write a caption (optional)"
              className="w-full resize-none rounded-xl border border-line bg-paper px-3 py-2.5 text-base font-semibold outline-none placeholder:text-ink-faint focus:border-ember"
            />
          </div>
        )}

        {kind === 'voice' && (
          <div className="flex flex-col gap-2 rounded-xl bg-paper-deep/50 p-3 text-center">
            {!canVoice ? (
              <p className="text-sm font-semibold text-ink-soft">
                Voice recording requires HTTPS in mobile browsers. Use Message or Draw here, or record voice right on the wall calendar!
              </p>
            ) : (
              <>
                {recording ? (
                  <PrimaryButton
                    onClick={() => {
                      recorderRef.current?.stop()
                      setRecording(false)
                    }}
                  >
                    Stop Recording
                  </PrimaryButton>
                ) : (
                  <PrimaryButton onClick={() => void startVoice()}>
                    {audioDataUrl ? 'Re-record' : 'Start Recording (30s max)'}
                  </PrimaryButton>
                )}
                {audioDataUrl && !recording && <audio controls src={audioDataUrl} className="w-full" />}
                <textarea
                  rows={3}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Write a caption (optional)"
                  className="w-full resize-none rounded-xl border border-line bg-paper px-3 py-2.5 text-base font-semibold outline-none placeholder:text-ink-faint focus:border-ember"
                />
              </>
            )}
          </div>
        )}

        {error && <p className="text-sm font-bold text-ember-deep">{error}</p>}

        <div className="flex gap-2">
          <GhostButton className="flex-1" onClick={onClose}>Cancel</GhostButton>
          <PrimaryButton className="flex-1" onClick={save} disabled={mut.createLeaf.isPending || recording}>
            Save Leaf
          </PrimaryButton>
        </div>
      </div>
    </div>
  )
}

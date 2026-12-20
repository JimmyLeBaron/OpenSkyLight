import { useState } from 'react'
import type { GratitudeLeafDto, GratitudeLeafKind } from '@shared/types'
import { textOn } from '../../lib/format'

const PAGE_SIZE = 48

function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

/** Deterministic golden-angle spiral position inside an elliptical canopy. */
function leafPosition(index: number, seed: string): { x: number; y: number; rot: number } {
  const golden = 2.399963229728653
  const norm = Math.sqrt((index + 0.65) / Math.max(12, Math.min(PAGE_SIZE, 28 + (index % 14))))
  const radius = Math.min(0.95, 0.22 + norm * 0.72)
  const angle = index * golden + ((hashStr(seed) % 360) * Math.PI) / 180 * 0.08
  const cx = 500
  const cy = 235
  const rx = 315
  const ry = 165
  const jitterX = ((hashStr(seed + 'x') % 21) - 10) * 1.4
  const jitterY = ((hashStr(seed + 'y') % 21) - 10) * 1.1
  const x = cx + Math.cos(angle) * rx * radius + jitterX
  const y = cy + Math.sin(angle) * ry * radius + jitterY
  const rot = ((hashStr(seed + 'r') % 56) - 28)
  return {
    x: Math.max(145, Math.min(855, x)),
    y: Math.max(60, Math.min(395, y)),
    rot
  }
}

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

/** Style C die-cut tree icon: Leaf = Message, Acorn = Drawing, Songbird = Voice, with upright initial. */
export function GratitudeBadge({
  kind,
  authorName,
  color,
  className = 'h-12 w-12',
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
    <svg
      viewBox="0 0 64 64"
      className={`overflow-visible drop-shadow-sm ${className}`}
      aria-hidden="true"
    >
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

export function LeafMediaIcon({ kind, className = 'h-4 w-4' }: { kind: GratitudeLeafKind; className?: string }) {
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

export function TreeIllustration({
  leaves,
  onSelectLeaf,
  emptyHint
}: {
  leaves: GratitudeLeafDto[]
  onSelectLeaf: (leaf: GratitudeLeafDto) => void
  emptyHint: string
}) {
  const [page, setPage] = useState(0)
  const totalPages = Math.max(1, Math.ceil(leaves.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages - 1)
  const visibleLeaves = leaves.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE)

  // Slightly shrink leaf buttons when the canopy fills up
  const leafScale = visibleLeaves.length > 32 ? 0.84 : visibleLeaves.length > 18 ? 0.94 : 1.08

  return (
    <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden rounded-card bg-card p-3 shadow-card">
      <div className="relative aspect-[1000/560] w-full max-w-[1120px] flex-1">
        <svg viewBox="0 0 1000 560" className="h-full w-full" aria-hidden="true">
          <defs>
            <radialGradient id="canopy-glow" cx="50%" cy="46%" r="52%">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.16" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0.03" />
            </radialGradient>
            <linearGradient id="trunk-grad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#6D4C37" />
              <stop offset="50%" stopColor="#8A6247" />
              <stop offset="100%" stopColor="#5A3D2C" />
            </linearGradient>
          </defs>

          {/* Soft ground hill */}
          <ellipse cx="500" cy="542" rx="340" ry="30" className="fill-paper-deep/80" />

          {/* Soft canopy silhouettes */}
          <g className="text-[#46A758] dark:text-[#6E9E6E]">
            <ellipse cx="500" cy="235" rx="340" ry="182" fill="url(#canopy-glow)" />
            <circle cx="310" cy="245" r="145" fill="currentColor" opacity="0.10" />
            <circle cx="690" cy="245" r="145" fill="currentColor" opacity="0.10" />
            <circle cx="500" cy="175" r="165" fill="currentColor" opacity="0.12" />
            <circle cx="405" cy="195" r="120" fill="currentColor" opacity="0.08" />
            <circle cx="595" cy="195" r="120" fill="currentColor" opacity="0.08" />
          </g>

          {/* Trunk and graceful branches */}
          <path
            d="M465,535 C470,455 468,385 452,325 C432,272 365,248 295,242
               C360,235 422,250 462,285 C468,240 462,190 442,140
               C472,182 490,222 496,265 C512,215 538,168 575,128
               C548,178 532,228 530,278 C578,240 640,226 710,238
               C640,248 574,274 542,328 C530,388 532,458 542,535
               C522,528 510,536 500,536 C490,536 478,528 465,535 Z"
            fill="url(#trunk-grad)"
          />
          {/* Subtle bark highlights */}
          <path
            d="M488,520 C486,445 488,370 498,312"
            fill="none"
            stroke="#A47B5B"
            strokeWidth="4"
            strokeLinecap="round"
            opacity="0.35"
          />
          <path
            d="M518,520 C516,455 518,390 524,330"
            fill="none"
            stroke="#3E2A1E"
            strokeWidth="3.5"
            strokeLinecap="round"
            opacity="0.3"
          />
          {/* Tiny decorative foliage twigs */}
          <path d="M448,325 Q395,295 340,310" fill="none" stroke="#6D4C37" strokeWidth="8" strokeLinecap="round" />
          <path d="M548,322 Q608,290 662,308" fill="none" stroke="#6D4C37" strokeWidth="8" strokeLinecap="round" />
        </svg>

        {/* Interactive leaves positioned across the canopy */}
        <div className="absolute inset-0">
          {visibleLeaves.map((leaf, idx) => {
            const pos = leafPosition(idx, leaf.id)
            const tilt = leaf.kind === 'text' ? pos.rot * 0.6 : leaf.kind === 'drawing' ? pos.rot * 0.25 : pos.rot * 0.15
            return (
              <button
                key={leaf.id}
                type="button"
                onClick={() => onSelectLeaf(leaf)}
                title={`${leaf.authorName} — ${leaf.kind}`}
                aria-label={`${leaf.authorName}'s ${leaf.kind} gratitude leaf`}
                className="pressable group absolute flex h-14 w-14 items-center justify-center transition-transform hover:z-20 hover:scale-115"
                style={{
                  left: `${pos.x / 10}%`,
                  top: `${pos.y / 5.6}%`,
                  transform: `translate(-50%, -50%) scale(${leafScale})`
                }}
              >
                <GratitudeBadge
                  kind={leaf.kind}
                  authorName={leaf.authorName}
                  color={leaf.authorColor}
                  tiltDeg={tilt}
                  className="h-14 w-14"
                />
                <span className="pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-card/95 px-2 py-0.5 text-xs font-extrabold whitespace-nowrap text-ink opacity-0 shadow-sm transition-opacity group-hover:opacity-100">
                  {leaf.authorName}
                </span>
              </button>
            )
          })}
        </div>

        {leaves.length === 0 && (
          <div className="pointer-events-none absolute inset-x-0 top-[34%] flex justify-center px-6">
            <div className="rounded-2xl bg-card/92 px-6 py-4 text-center shadow-card">
              <p className="font-display text-2xl font-semibold text-ink">A bare tree waiting to bloom</p>
              <p className="mt-1 text-base font-semibold text-ink-soft">{emptyHint}</p>
            </div>
          </div>
        )}
      </div>

      {/* Subtle footer: legend + pagination */}
      <div className="mt-1 flex w-full flex-wrap items-center justify-between gap-2 px-3 pb-1 text-sm font-bold text-ink-faint">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <LeafMediaIcon kind="text" className="h-4 w-4" /> Message
          </span>
          <span className="flex items-center gap-1.5">
            <LeafMediaIcon kind="drawing" className="h-4 w-4" /> Drawing
          </span>
          <span className="flex items-center gap-1.5">
            <LeafMediaIcon kind="voice" className="h-4 w-4" /> Voice
          </span>
        </div>

        {totalPages > 1 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="pressable rounded-lg bg-paper-deep px-3 py-1 text-sm font-extrabold text-ink disabled:opacity-35"
            >
              ← Older
            </button>
            <span className="tabular-nums">
              Canopy {safePage + 1} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="pressable rounded-lg bg-paper-deep px-3 py-1 text-sm font-extrabold text-ink disabled:opacity-35"
            >
              Newer →
            </button>
          </div>
        )}

        <span className="tabular-nums font-extrabold text-ink-soft">
          {leaves.length} {leaves.length === 1 ? 'leaf' : 'leaves'}
        </span>
      </div>
    </div>
  )
}

import { useEffect, useMemo, useRef, useState } from 'react'
import { computeCircleGridLayout } from '@shared/goals'

type CircleKind = 'filled' | 'empty' | 'bonus'

export function GoalCircleGrid({
  target,
  completed,
  color,
  compact = false,
  tile = false,
  centered = false
}: {
  target: number
  completed: number
  color: string
  compact?: boolean
  tile?: boolean
  centered?: boolean
}) {
  const safeTarget = Math.max(0, Math.round(target))
  const safeCompleted = Math.max(0, Math.round(completed))
  const filledRegular = Math.min(safeCompleted, safeTarget)
  const bonusCount = Math.max(0, safeCompleted - safeTarget)
  const totalCircles = safeTarget + bonusCount

  const ariaLabel = `${safeCompleted} of ${safeTarget} circles filled${bonusCount > 0 ? `, plus ${bonusCount} bonus` : ''}`

  if (tile) {
    return (
      <TileCircleGrid
        filledRegular={filledRegular}
        emptyCount={Math.max(0, safeTarget - filledRegular)}
        bonusCount={bonusCount}
        color={color}
        ariaLabel={ariaLabel}
      />
    )
  }

  const sizeClass = compact
    ? totalCircles > 24
      ? 'h-3.5 w-3.5'
      : totalCircles > 14
        ? 'h-4.5 w-4.5'
        : 'h-5.5 w-5.5'
    : totalCircles > 36
      ? 'h-6 w-6'
      : totalCircles > 20
        ? 'h-7.5 w-7.5'
        : totalCircles > 10
          ? 'h-9 w-9'
          : 'h-10 w-10'

  if (totalCircles === 0) {
    return <p className="text-sm font-semibold text-ink-faint">No goal circles yet.</p>
  }

  return (
    <div
      className={`flex flex-wrap ${centered ? 'justify-center' : ''} ${compact ? 'gap-1.5' : 'gap-2'}`}
      role="img"
      aria-label={ariaLabel}
    >
      {Array.from({ length: safeTarget }).map((_, i) => {
        const filled = i < filledRegular
        return (
          <span
            key={`goal-${i}`}
            className={`${sizeClass} rounded-full transition-colors duration-200 ${
              filled ? 'shadow-xs' : 'border-2 border-line bg-paper-deep/40'
            }`}
            style={filled ? { backgroundColor: color } : undefined}
          />
        )
      })}
      {Array.from({ length: bonusCount }).map((_, i) => (
        <span
          key={`bonus-${i}`}
          className={`${sizeClass} rounded-full border-2 border-amber-500/80 bg-amber-400 shadow-xs dark:border-amber-300/80`}
        />
      ))}
    </div>
  )
}

function TileCircleGrid({
  filledRegular,
  emptyCount,
  bonusCount,
  color,
  ariaLabel
}: {
  filledRegular: number
  emptyCount: number
  bonusCount: number
  color: string
  ariaLabel: string
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const update = (w: number, h: number): void => {
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }))
    }
    const rect = el.getBoundingClientRect()
    update(Math.floor(rect.width), Math.floor(rect.height))

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      update(Math.floor(entry.contentRect.width), Math.floor(entry.contentRect.height))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const items = useMemo<CircleKind[]>(() => {
    const out: CircleKind[] = []
    for (let i = 0; i < filledRegular; i++) out.push('filled')
    for (let i = 0; i < emptyCount; i++) out.push('empty')
    for (let i = 0; i < bonusCount; i++) out.push('bonus')
    return out
  }, [filledRegular, emptyCount, bonusCount])

  const layout = useMemo(
    () => computeCircleGridLayout(size.width, size.height, items.length),
    [size.width, size.height, items.length]
  )

  if (items.length === 0) {
    return <p className="text-sm font-semibold text-ink-faint">No goal circles yet.</p>
  }

  let cursor = 0

  return (
    <div
      ref={containerRef}
      className="flex h-full w-full flex-col items-center justify-center overflow-hidden"
      style={{ gap: layout.gap }}
      role="img"
      aria-label={ariaLabel}
    >
      {layout.diameter > 0 &&
        layout.rowSizes.map((rowLen, rowIdx) => {
          const rowItems = items.slice(cursor, cursor + rowLen)
          cursor += rowLen
          return (
            <div
              key={`row-${rowIdx}`}
              className="flex shrink-0 items-center justify-center"
              style={{ gap: layout.gap }}
            >
              {rowItems.map((kind, colIdx) => (
                <span
                  key={`c-${rowIdx}-${colIdx}`}
                  className={`shrink-0 rounded-full transition-colors duration-200 ${
                    kind === 'bonus'
                      ? 'border-2 border-amber-500/80 bg-amber-400 shadow-xs dark:border-amber-300/80'
                      : kind === 'empty'
                        ? 'border-2 border-line bg-paper-deep/40'
                        : 'shadow-xs'
                  }`}
                  style={{
                    width: layout.diameter,
                    height: layout.diameter,
                    ...(kind === 'filled' ? { backgroundColor: color } : {})
                  }}
                />
              ))}
            </div>
          )
        })}
    </div>
  )
}

import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import type { BuiltinHomeTileType, HomePage, HomeTile } from '@shared/types'
import { parseExtensionTileType, type InstalledExtensionDto } from '@shared/extensions'
import { HOME_PAGE_NAME_MAX, MAX_HOME_PAGES, reorderPages, sanitizePages } from '@shared/home'
import { isValidHexColor, TILE_COLOR_SWATCHES } from '@shared/homeTheme'
import { uuidv7 } from '@shared/uuid'
import { useAuthMutations, useAuthStatus, useExtensions, useSettings, useSettingsMutation } from '../../api/hooks'
import { ExtensionErrorBoundary, useExtensionRegistry } from '../../extensions/extensionRuntime'
import { useUi } from '../../stores/uiStore'
import { BigButton, FieldLabel, Sheet } from '../../components/ui'
import { OskInput } from '../../components/Osk'
import { PinDialog } from '../../components/PinDialog'
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  GripIcon,
  ImageIcon,
  PaletteIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
  XIcon
} from '../../components/icons'
import { buildExtensionTileSpecs, resolveTileMeta, TILE_REGISTRY } from './tileRegistry'
import { useHomeGrid } from './useHomeGrid'
import {
  applyEdgeResistance,
  decideSwipeDirection,
  LONG_PRESS_MS,
  LONG_PRESS_SLOP_PX,
  LONG_PRESS_VISUAL_DELAY_MS,
  SWIPE_LOCK_DX_PX,
  SWIPE_LOCK_DY_PX,
  SWIPE_LOCK_RATIO
} from '@shared/homeGestures'
import { AddTileSheet } from './AddTileSheet'
import { useHomeBackdropInfo } from './HomeBackdrop'
import { HomeBackgroundSheet } from './HomeBackgroundSheet'

// memo matters: during a drag, HomeView re-renders at pointer-event rate and
// tile bodies (with their data hooks) must not re-execute for every move
const TileBody = memo(function TileBody({
  tile,
  compact,
  extensions
}: {
  tile: HomeTile
  compact: boolean
  extensions: InstalledExtensionDto[]
}) {
  const defs = useExtensionRegistry((s) => s.defs)
  if (tile.type in TILE_REGISTRY) {
    const Component = TILE_REGISTRY[tile.type as BuiltinHomeTileType].component
    return <Component tile={tile} compact={compact} />
  }
  const parsed = parseExtensionTileType(tile.type)
  if (!parsed) return null
  const ext = extensions.find((e) => e.id === parsed.extensionId)
  if (!ext || !ext.enabled) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-2 text-center">
        <div className="text-xs font-extrabold tracking-wide text-ink-faint uppercase">
          {ext ? ext.manifest.name : parsed.extensionId}
        </div>
        <div className="mt-1 text-sm font-bold text-ink-faint">
          {ext ? 'Extension disabled' : 'Extension not installed'}
        </div>
      </div>
    )
  }
  const Comp = defs[parsed.extensionId]?.tiles?.[parsed.tileId]
  if (!Comp) {
    return (
      <div className="flex h-full items-center justify-center p-2 text-center text-sm font-bold text-ink-faint">
        Loading {ext.manifest.name}…
      </div>
    )
  }
  return (
    <ExtensionErrorBoundary name={ext.manifest.name}>
      <Comp tile={tile} compact={compact} />
    </ExtensionErrorBoundary>
  )
})

function tileSurfaceStyle(color: string | undefined, overPhoto: boolean): CSSProperties {
  if (isValidHexColor(color)) {
    return {
      backgroundColor: overPhoto
        ? `color-mix(in srgb, ${color} 22%, color-mix(in srgb, var(--color-card) 86%, transparent))`
        : `color-mix(in srgb, ${color} 15%, var(--color-card))`,
      borderColor: `color-mix(in srgb, ${color} 44%, transparent)`,
      ['--tile-title-color' as string]: `color-mix(in srgb, ${color} 68%, var(--color-ink))`,
      ['--tile-accent-color' as string]: color
    } as CSSProperties
  }
  if (overPhoto) {
    return {
      backgroundColor: 'color-mix(in srgb, var(--color-card) 86%, transparent)',
      borderColor: 'rgba(255, 255, 255, 0.28)'
    }
  }
  return {}
}

export function HomeView() {
  const { data: settings } = useSettings()
  const { data: extensions = [] } = useExtensions()
  const extraSpecs = useMemo(() => buildExtensionTileSpecs(extensions), [extensions])
  const pages = useMemo(
    () => sanitizePages(settings?.homePages, settings?.homeLayout, extraSpecs),
    [settings?.homePages, settings?.homeLayout, extraSpecs]
  )
  const [draftPages, setDraftPages] = useState<HomePage[] | null>(null)
  const [pinPrompt, setPinPrompt] = useState(false)
  const [pinError, setPinError] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [bgOpen, setBgOpen] = useState(false)
  const [colorTileId, setColorTileId] = useState<string | null>(null)
  const [createPageOpen, setCreatePageOpen] = useState(false)
  const [editingPageId, setEditingPageId] = useState<string | null>(null)
  const [swipeOffsetX, setSwipeOffsetX] = useState(0)
  const [isSwiping, setIsSwiping] = useState(false)
  const [pressingTileId, setPressingTileId] = useState<string | null>(null)
  const editing = draftPages !== null
  const effectivePages = draftPages ?? pages
  const backdrop = useHomeBackdropInfo()

  const activeHomePageId = useUi((s) => s.activeHomePageId)
  const setActiveHomePageId = useUi((s) => s.setActiveHomePageId)
  const foundIndex = effectivePages.findIndex((p) => p.id === activeHomePageId)
  const activeIndex = foundIndex >= 0 ? foundIndex : 0
  const activePage = effectivePages[activeIndex]!
  const effective = activePage.tiles
  const showPageBar = editing || effectivePages.length > 1

  const { data: auth } = useAuthStatus()
  const authMutations = useAuthMutations()
  const mutation = useSettingsMutation()
  const setView = useUi((s) => s.setView)

  const swipeRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    lastX: number
    lastTime: number
    vx: number
    locked: 'none' | 'horizontal' | 'vertical'
    captured: boolean
  } | null>(null)
  const longPressRef = useRef<{
    tileId: string
    pointerId: number
    startX: number
    startY: number
    visualTimer: number
    fireTimer: number
  } | null>(null)
  const suppressClickRef = useRef(false)
  const suppressTimerRef = useRef<number | null>(null)
  const enterEditRef = useRef<() => void>(() => {})

  const updateActiveTiles = (nextTiles: HomeTile[]): void => {
    setDraftPages((prev) =>
      prev ? prev.map((p) => (p.id === activePage.id ? { ...p, tiles: nextTiles } : p)) : prev
    )
  }

  const clonePages = (): HomePage[] =>
    pages.map((p) => ({ ...p, tiles: p.tiles.map((t) => ({ ...t })) }))

  const containerRef = useRef<HTMLDivElement | null>(null)
  const grid = useHomeGrid({
    containerRef,
    layout: effective,
    enabled: editing,
    extraSpecs,
    onChange: (next) => updateActiveTiles(next)
  })

  const enterEdit = (): void => {
    // never edit before auth (fail-open) or settings (the draft would seed from
    // the DEFAULT layout and Done would overwrite the family's real layout)
    if (!auth || !settings) return
    if (auth.pinSet && !auth.unlocked) {
      setPinError(null)
      setPinPrompt(true)
    } else {
      setDraftPages(clonePages())
    }
  }
  enterEditRef.current = enterEdit

  const armClickSuppression = (): void => {
    suppressClickRef.current = true
    if (suppressTimerRef.current !== null) {
      window.clearTimeout(suppressTimerRef.current)
    }
    suppressTimerRef.current = window.setTimeout(() => {
      suppressClickRef.current = false
      suppressTimerRef.current = null
    }, 400)
  }

  const cancelLongPress = (): void => {
    const lp = longPressRef.current
    if (!lp) return
    window.clearTimeout(lp.visualTimer)
    window.clearTimeout(lp.fireTimer)
    longPressRef.current = null
    setPressingTileId(null)
  }

  useEffect(() => {
    cancelLongPress()
    if (editing) {
      swipeRef.current = null
      setIsSwiping(false)
      setSwipeOffsetX(0)
    }
  }, [editing, activePage.id])

  useEffect(() => {
    return () => {
      cancelLongPress()
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current)
      }
    }
  }, [])

  const handleTileLongPressDown = (tileId: string, e: ReactPointerEvent<HTMLElement>): void => {
    if (editing || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return
    cancelLongPress()
    const startX = e.clientX
    const startY = e.clientY
    const pointerId = e.pointerId
    const visualTimer = window.setTimeout(() => {
      if (longPressRef.current?.pointerId === pointerId && longPressRef.current.tileId === tileId) {
        setPressingTileId(tileId)
      }
    }, LONG_PRESS_VISUAL_DELAY_MS)
    const fireTimer = window.setTimeout(() => {
      if (longPressRef.current?.pointerId !== pointerId || longPressRef.current.tileId !== tileId) return
      longPressRef.current = null
      setPressingTileId(null)
      swipeRef.current = null
      setIsSwiping(false)
      setSwipeOffsetX(0)
      armClickSuppression()
      navigator.vibrate?.(20)
      enterEditRef.current()
    }, LONG_PRESS_MS)
    longPressRef.current = { tileId, pointerId, startX, startY, visualTimer, fireTimer }
  }

  const handleTileLongPressMove = (e: ReactPointerEvent<HTMLElement>): void => {
    const lp = longPressRef.current
    if (!lp || e.pointerId !== lp.pointerId) return
    if (Math.hypot(e.clientX - lp.startX, e.clientY - lp.startY) > LONG_PRESS_SLOP_PX) {
      cancelLongPress()
    }
  }

  const relock = (): void => {
    if (auth?.pinSet) authMutations.lock.mutate(undefined)
  }

  const save = (): void => {
    if (!draftPages) return
    mutation.mutate(
      { homePages: draftPages, homeLayout: draftPages[0]?.tiles ?? [] },
      {
        onSuccess: () => {
          setEditingPageId(null)
          setCreatePageOpen(false)
          setDraftPages(null)
          relock()
        }
      }
    )
  }

  const cancel = (): void => {
    setEditingPageId(null)
    setCreatePageOpen(false)
    setDraftPages(null)
    relock()
  }

  const handleSwipeDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (editing || effectivePages.length <= 1 || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return
    swipeRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastTime: performance.now(),
      vx: 0,
      locked: 'none',
      captured: false
    }
  }

  const handleSwipeMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    const s = swipeRef.current
    if (!s || e.pointerId !== s.pointerId || editing) return
    const now = performance.now()
    const dt = now - s.lastTime
    if (dt > 0) {
      s.vx = (e.clientX - s.lastX) / dt
      s.lastX = e.clientX
      s.lastTime = now
    }
    const dx = e.clientX - s.startX
    const dy = e.clientY - s.startY
    if (s.locked === 'none') {
      if (Math.abs(dx) > SWIPE_LOCK_DX_PX && Math.abs(dx) > Math.abs(dy) * SWIPE_LOCK_RATIO) {
        s.locked = 'horizontal'
        cancelLongPress()
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
          s.captured = true
        } catch {
          // ignore if capture is unavailable for synthetic pointers
        }
        setIsSwiping(true)
      } else if (Math.abs(dy) > SWIPE_LOCK_DY_PX) {
        s.locked = 'vertical'
        return
      } else {
        return
      }
    }
    if (s.locked !== 'horizontal') return
    setSwipeOffsetX(applyEdgeResistance(dx, activeIndex, effectivePages.length))
  }

  const finishSwipe = (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean): void => {
    const s = swipeRef.current
    if (!s || e.pointerId !== s.pointerId) return
    if (s.captured) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId)
      } catch {
        // ignore
      }
    }
    swipeRef.current = null
    setIsSwiping(false)
    setSwipeOffsetX(0)
    if (s.locked === 'horizontal') {
      armClickSuppression()
      if (!cancelled) {
        const dx = e.clientX - s.startX
        const viewportWidth = containerRef.current?.clientWidth || window.innerWidth
        const delta = decideSwipeDirection({
          dx,
          vx: s.vx,
          viewportWidth,
          activeIndex,
          pageCount: effectivePages.length
        })
        if (delta !== 0) {
          setActiveHomePageId(effectivePages[activeIndex + delta]!.id)
        }
      }
    }
  }

  const renderTileCard = (tile: HomeTile, isActivePage: boolean) => {
    const compact = tile.w * grid.cellW < 260 || tile.h * grid.cellH < 170
    const isActive = isActivePage && grid.activeTileId === tile.id
    const meta = resolveTileMeta(tile.type, extensions)
    const fullBleed = !!meta.fullBleed
    const hasColor = !fullBleed && isValidHexColor(tile.config?.color)
    const surface = fullBleed ? {} : tileSurfaceStyle(tile.config?.color, backdrop.isPhoto)
    const padClass = fullBleed ? 'p-0' : 'p-4'
    const surfaceClass = fullBleed
      ? ''
      : `${hasColor ? 'border-2' : backdrop.isPhoto ? 'border' : ''} ${
          backdrop.isPhoto ? 'backdrop-blur-md' : ''
        }`

    if (!editing || !isActivePage) {
      const isPressing = isActivePage && pressingTileId === tile.id
      const pressClass = isPressing
        ? 'scale-[0.97] ring-2 ring-ember/60 transition-transform duration-150'
        : ''
      const previewClass = isActivePage ? '' : 'pointer-events-none'
      const longPressHandlers = isActivePage
        ? {
            onPointerDown: (e: ReactPointerEvent<HTMLElement>) => handleTileLongPressDown(tile.id, e),
            onPointerMove: handleTileLongPressMove,
            onPointerUp: cancelLongPress,
            onPointerCancel: cancelLongPress,
            onContextMenu: (e: React.MouseEvent<HTMLElement>) => e.preventDefault()
          }
        : {}
      const navTarget = meta.navTarget
      if (meta.interactive) {
        return (
          <div
            key={tile.id}
            data-tile-id={tile.id}
            data-tile-type={tile.type}
            style={{ ...grid.tileStyle(tile), ...surface, touchAction: 'pan-y' }}
            {...longPressHandlers}
            className={`animate-rise rounded-card bg-card ${padClass} text-left shadow-card select-none ${surfaceClass} ${pressClass} ${previewClass} overflow-hidden`}
          >
            <TileBody tile={tile} compact={compact} extensions={extensions} />
          </div>
        )
      }
      return (
        <button
          key={tile.id}
          type="button"
          tabIndex={isActivePage ? undefined : -1}
          data-tile-id={tile.id}
          data-tile-type={tile.type}
          style={{ ...grid.tileStyle(tile), ...surface, touchAction: 'pan-y' }}
          onClick={() => isActivePage && navTarget && setView(navTarget)}
          {...longPressHandlers}
          className={`animate-rise rounded-card bg-card ${padClass} text-left shadow-card select-none ${surfaceClass} ${
            navTarget ? 'pressable' : 'cursor-default'
          } ${pressClass} ${previewClass} overflow-hidden`}
        >
          <TileBody tile={tile} compact={compact} extensions={extensions} />
        </button>
      )
    }

    return (
      <div
        key={tile.id}
        data-tile-id={tile.id}
        data-tile-type={tile.type}
        style={{ ...grid.tileStyle(tile), ...surface, touchAction: 'none' }}
        {...grid.tileHandlers(tile.id)}
        className={`rounded-card bg-card ${padClass} shadow-card select-none ${surfaceClass} ${
          isActive ? 'ring-4 ring-ember' : 'ring-2 ring-ember/50'
        } overflow-hidden`}
      >
        <TileBody tile={tile} compact={compact} extensions={extensions} />
        {/* color picker */}
        {!fullBleed && (
          <button
            type="button"
            aria-label={`Color ${meta.label}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setColorTileId(tile.id)}
            className="pressable absolute top-1.5 right-15 flex h-12 w-12 items-center justify-center rounded-full bg-card/95 text-ink shadow-card ring-1 ring-line"
            style={hasColor ? { backgroundColor: tile.config?.color, color: '#ffffff' } : undefined}
          >
            <PaletteIcon size={18} />
          </button>
        )}
        {/* remove */}
        <button
          type="button"
          aria-label={`Remove ${meta.label}`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => updateActiveTiles(effective.filter((t) => t.id !== tile.id))}
          className="pressable absolute top-1.5 right-1.5 flex h-12 w-12 items-center justify-center rounded-full bg-ink/80 text-paper"
        >
          <XIcon size={18} />
        </button>
        {/* resize grip */}
        <div
          data-resize-handle
          {...grid.resizeHandlers(tile.id)}
          style={{ touchAction: 'none' }}
          className="absolute right-0 bottom-0 flex h-14 w-14 cursor-nwse-resize items-end justify-end p-2 text-ink-faint"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-paper-deep">
            <GripIcon size={18} />
          </span>
        </div>
      </div>
    )
  }

  const editingPageIndex = editingPageId ? effectivePages.findIndex((p) => p.id === editingPageId) : -1
  const editingPage = editingPageIndex >= 0 ? effectivePages[editingPageIndex]! : null

  return (
    <div className="relative flex h-full flex-col px-6 pb-6">
      {/* Keep containerRef mounted across page switches so ResizeObserver never resets cellW */}
      <div
        ref={containerRef}
        className={`relative min-h-0 flex-1 overflow-hidden select-none ${editing && !showPageBar ? 'mb-24' : ''}`}
        data-home-grid
        data-home-page-id={activePage.id}
        style={{
          touchAction: editing ? 'none' : 'pan-y'
        }}
        onDragStart={(e) => e.preventDefault()}
        onPointerDown={handleSwipeDown}
        onPointerMove={handleSwipeMove}
        onPointerUp={(e) => finishSwipe(e, false)}
        onPointerCancel={(e) => finishSwipe(e, true)}
        onClickCapture={(e) => {
          if (suppressClickRef.current) {
            e.preventDefault()
            e.stopPropagation()
            suppressClickRef.current = false
            if (suppressTimerRef.current !== null) {
              window.clearTimeout(suppressTimerRef.current)
              suppressTimerRef.current = null
            }
          }
        }}
      >
        {/* nothing renders until settings load (the fallback default layout must
            never be mistaken for the user's) and the grid is measured */}
        {settings != null && grid.ready && (
          <div
            className="relative h-full w-full"
            style={{
              transform: `translate3d(calc(${-activeIndex * 100}% + ${swipeOffsetX}px), 0, 0)`,
              transition: isSwiping ? 'none' : 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
              willChange: 'transform'
            }}
          >
            {effectivePages.map((page, idx) => {
              const isActivePage = idx === activeIndex
              const shouldMount = Math.abs(idx - activeIndex) <= 1
              return (
                <div
                  key={page.id}
                  data-home-page-pane={page.id}
                  className="absolute inset-0"
                  style={{ transform: `translateX(${idx * 100}%)` }}
                  aria-hidden={!isActivePage || undefined}
                >
                  {shouldMount && page.tiles.map((tile) => renderTileCard(tile, isActivePage))}

                  {isActivePage && grid.ghost && (
                    <div
                      className={`pointer-events-none absolute z-10 rounded-card border-[3px] border-dashed ${
                        grid.ghost.valid ? 'border-ember bg-ember/15' : 'border-ember-deep/60 bg-ember-deep/10'
                      }`}
                      style={{
                        left: grid.ghost.left,
                        top: grid.ghost.top,
                        width: grid.ghost.width,
                        height: grid.ghost.height
                      }}
                    />
                  )}

                  {isActivePage && page.tiles.length === 0 && !editing && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
                      <div className="font-display text-3xl text-ink-faint">
                        {effectivePages.length > 1 ? `${page.name} is empty` : 'Your home screen is empty'}
                      </div>
                      <BigButton onClick={enterEdit}>Customize</BigButton>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Option 1: Bottom Named Pill Bar (hidden when only 1 page in view mode) */}
      {showPageBar && (
        <div className={`mt-3 flex shrink-0 justify-center ${editing ? 'mb-20' : ''}`}>
          <nav
            aria-label="Home screen pages"
            data-home-page-bar
            className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-line/70 bg-paper-deep/85 p-1.5 shadow-card backdrop-blur-md"
          >
            {effectivePages.map((page) => {
              const isActive = page.id === activePage.id
              return (
                <button
                  key={page.id}
                  type="button"
                  data-home-page-pill={page.id}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    if (editing && isActive) {
                      setEditingPageId(page.id)
                    } else {
                      setActiveHomePageId(page.id)
                    }
                  }}
                  className={`pressable flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-4 py-1.5 text-sm font-bold whitespace-nowrap transition-all ${
                    isActive
                      ? 'bg-card text-ink shadow-card'
                      : 'text-ink-soft hover:bg-card/50 hover:text-ink'
                  }`}
                >
                  {isActive && <span className="h-2 w-2 shrink-0 rounded-full bg-ember" aria-hidden="true" />}
                  <span>{page.name}</span>
                  {editing && isActive && (
                    <PencilIcon size={14} className="shrink-0 text-ink-faint" aria-hidden="true" />
                  )}
                </button>
              )
            })}
            {editing && effectivePages.length < MAX_HOME_PAGES && (
              <button
                type="button"
                aria-label="Add page"
                onClick={() => setCreatePageOpen(true)}
                className="pressable flex min-h-10 shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-sm font-bold text-ember-deep hover:bg-card/60"
              >
                <PlusIcon size={16} />
              </button>
            )}
          </nav>
        </div>
      )}

      {!editing ? (
        <button
          type="button"
          aria-label="Customize home screen"
          onClick={enterEdit}
          className="pressable fixed bottom-7 left-7 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-card text-ink-soft shadow-float"
        >
          <PencilIcon size={22} />
        </button>
      ) : (
        <div className="fixed inset-x-0 bottom-5 z-30 flex justify-center">
          <div className="flex items-center gap-2 rounded-3xl bg-ink/90 p-2 shadow-float backdrop-blur-sm">
            <BigButton variant="ghost" onClick={() => setAddOpen(true)}>
              <span className="flex items-center gap-2">
                <PlusIcon size={18} /> Add tile
              </span>
            </BigButton>
            <BigButton variant="ghost" onClick={() => setBgOpen(true)}>
              <span className="flex items-center gap-2">
                <ImageIcon size={18} /> Background
              </span>
            </BigButton>
            <BigButton variant="ghost" onClick={cancel}>
              Cancel
            </BigButton>
            <BigButton onClick={save} className="min-w-32">
              Done
            </BigButton>
          </div>
        </div>
      )}

      <AddTileSheet
        open={addOpen}
        layout={effective}
        onClose={() => setAddOpen(false)}
        onAdd={(tile) => updateActiveTiles([...effective, tile])}
      />

      <HomeBackgroundSheet open={bgOpen} onClose={() => setBgOpen(false)} />

      <TileColorSheet
        tile={colorTileId ? effective.find((t) => t.id === colorTileId) ?? null : null}
        onClose={() => setColorTileId(null)}
        onPick={(color) => {
          if (!colorTileId || !draftPages) return
          updateActiveTiles(
            effective.map((t) => {
              if (t.id !== colorTileId) return t
              const nextConfig = { ...(t.config ?? {}) }
              if (color) nextConfig.color = color
              else delete nextConfig.color
              return {
                ...t,
                config: Object.keys(nextConfig).length > 0 ? nextConfig : undefined
              }
            })
          )
          setColorTileId(null)
        }}
      />

      <PageEditorSheet
        mode="create"
        open={createPageOpen}
        onClose={() => setCreatePageOpen(false)}
        onCreate={(name) => {
          const newPage: HomePage = { id: uuidv7(), name, tiles: [] }
          setDraftPages((prev) => (prev ? [...prev, newPage] : [newPage]))
          setActiveHomePageId(newPage.id)
          setCreatePageOpen(false)
        }}
      />

      <PageEditorSheet
        mode="edit"
        open={editingPage !== null}
        page={editingPage}
        pageIndex={editingPageIndex}
        totalPages={effectivePages.length}
        onClose={() => setEditingPageId(null)}
        onRename={(name) => {
          if (!editingPage) return
          setDraftPages((prev) =>
            prev ? prev.map((p) => (p.id === editingPage.id ? { ...p, name } : p)) : prev
          )
          setEditingPageId(null)
        }}
        onMove={(delta) => {
          if (!editingPage) return
          setDraftPages((prev) => {
            if (!prev) return prev
            const idx = prev.findIndex((p) => p.id === editingPage.id)
            return idx >= 0 ? reorderPages(prev, idx, delta) : prev
          })
        }}
        onDelete={() => {
          if (!editingPage || !draftPages || draftPages.length <= 1) return
          const idx = draftPages.findIndex((p) => p.id === editingPage.id)
          const remaining = draftPages.filter((p) => p.id !== editingPage.id)
          const nextActive = remaining[Math.max(0, idx - 1)] ?? remaining[0]!
          setDraftPages(remaining)
          setActiveHomePageId(nextActive.id)
          setEditingPageId(null)
        }}
      />

      <PinDialog
        open={pinPrompt}
        title="Enter parent PIN"
        error={pinError}
        onClose={() => setPinPrompt(false)}
        onSubmit={(pin) =>
          authMutations.verifyPin.mutate(
            { pin },
            {
              onSuccess: (res) => {
                if (res.valid) {
                  setPinPrompt(false)
                  setDraftPages(clonePages())
                } else {
                  setPinError('Wrong PIN — try again')
                }
              }
            }
          )
        }
      />
    </div>
  )
}

function TileColorSheet({
  tile,
  onClose,
  onPick
}: {
  tile: HomeTile | null
  onClose: () => void
  onPick: (color: string | null) => void
}) {
  const { data: extensions = [] } = useExtensions()
  const current = tile?.config?.color
  const title = tile ? `${resolveTileMeta(tile.type, extensions).label} color` : 'Tile color'
  return (
    <Sheet open={tile !== null} onClose={onClose} title={title}>
      <div className="flex flex-col gap-4 pb-3">
        <button
          type="button"
          onClick={() => onPick(null)}
          className={`pressable flex items-center justify-between rounded-2xl border-2 bg-card px-4 py-3 text-left font-bold ${
            !current ? 'border-ember text-ink' : 'border-line text-ink-soft'
          }`}
        >
          <span>Default card color</span>
          {!current && <CheckIcon size={20} className="text-ember" />}
        </button>

        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
          {TILE_COLOR_SWATCHES.map((sw) => {
            const active = current?.toLowerCase() === sw.hex.toLowerCase()
            return (
              <button
                key={sw.id}
                type="button"
                onClick={() => onPick(sw.hex)}
                className={`pressable flex items-center gap-2.5 rounded-2xl border-2 px-3 py-3 text-left transition-all ${
                  active ? 'border-ember ring-2 ring-ember/40' : 'border-line/70'
                }`}
                style={{
                  backgroundColor: `color-mix(in srgb, ${sw.hex} 18%, var(--color-card))`
                }}
              >
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white"
                  style={{ backgroundColor: sw.hex }}
                >
                  {active && <CheckIcon size={15} />}
                </span>
                <span className="truncate text-sm font-extrabold text-ink">{sw.label}</span>
              </button>
            )
          })}
        </div>

        <label className="pressable flex cursor-pointer items-center justify-between rounded-2xl border-2 border-line bg-paper-deep/50 px-4 py-3 text-sm font-extrabold text-ink-soft">
          <span>Custom hex color…</span>
          <input
            type="color"
            value={isValidHexColor(current) ? current : '#E06D3B'}
            onChange={(e) => onPick(e.target.value)}
            className="h-8 w-12 cursor-pointer rounded border-0 bg-transparent"
          />
        </label>
      </div>
    </Sheet>
  )
}

function PageEditorSheet(
  props:
    | {
        mode: 'create'
        open: boolean
        onClose: () => void
        onCreate: (name: string) => void
      }
    | {
        mode: 'edit'
        open: boolean
        page: HomePage | null
        pageIndex: number
        totalPages: number
        onClose: () => void
        onRename: (name: string) => void
        onMove: (delta: -1 | 1) => void
        onDelete: () => void
      }
) {
  const [name, setName] = useState('')

  useEffect(() => {
    if (!props.open) return
    if (props.mode === 'create') {
      setName('')
    } else {
      setName(props.page?.name ?? '')
    }
  }, [props.open, props.mode, props.mode === 'edit' ? props.page?.id : null, props.mode === 'edit' ? props.page?.name : null])

  const trimmed = name.trim()

  const handleSubmit = (): void => {
    if (!trimmed) return
    if (props.mode === 'create') props.onCreate(trimmed)
    else props.onRename(trimmed)
  }

  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title={props.mode === 'create' ? 'New home page' : `Edit "${props.page?.name ?? 'Page'}"`}
    >
      <div className="flex flex-col gap-5 pb-3">
        <div>
          <FieldLabel>Page name</FieldLabel>
          <OskInput
            value={name}
            onChange={(v) => setName(v.slice(0, HOME_PAGE_NAME_MAX))}
            placeholder="e.g. Gospel, Family, Kitchen"
          />
        </div>

        {props.mode === 'edit' && props.totalPages > 1 && (
          <div>
            <FieldLabel>Order</FieldLabel>
            <div className="grid grid-cols-2 gap-2.5">
              <BigButton
                variant="ghost"
                disabled={props.pageIndex <= 0}
                onClick={() => props.onMove(-1)}
              >
                <span className="flex items-center justify-center gap-1.5">
                  <ChevronLeftIcon size={18} /> Move left
                </span>
              </BigButton>
              <BigButton
                variant="ghost"
                disabled={props.pageIndex >= props.totalPages - 1}
                onClick={() => props.onMove(1)}
              >
                <span className="flex items-center justify-center gap-1.5">
                  Move right <ChevronRightIcon size={18} />
                </span>
              </BigButton>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-4">
          {props.mode === 'edit' && props.totalPages > 1 ? (
            <BigButton variant="danger" onClick={props.onDelete}>
              <span className="flex items-center gap-1.5">
                <TrashIcon size={18} /> Delete page
              </span>
            </BigButton>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-2">
            <BigButton variant="ghost" onClick={props.onClose}>
              Cancel
            </BigButton>
            <BigButton disabled={trimmed.length === 0} onClick={handleSubmit}>
              {props.mode === 'create' ? 'Create page' : 'Save name'}
            </BigButton>
          </div>
        </div>
      </div>
    </Sheet>
  )
}

import { memo, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { BuiltinHomeTileType, HomeTile } from '@shared/types'
import { parseExtensionTileType, type InstalledExtensionDto } from '@shared/extensions'
import { sanitizeLayout } from '@shared/home'
import { isValidHexColor, TILE_COLOR_SWATCHES } from '@shared/homeTheme'
import { useAuthMutations, useAuthStatus, useExtensions, useSettings, useSettingsMutation } from '../../api/hooks'
import { ExtensionErrorBoundary, useExtensionRegistry } from '../../extensions/extensionRuntime'
import { useUi } from '../../stores/uiStore'
import { BigButton, Sheet } from '../../components/ui'
import { PinDialog } from '../../components/PinDialog'
import { CheckIcon, GripIcon, ImageIcon, PaletteIcon, PencilIcon, PlusIcon, XIcon } from '../../components/icons'
import { buildExtensionTileSpecs, resolveTileMeta, TILE_REGISTRY } from './tileRegistry'
import { useHomeGrid } from './useHomeGrid'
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
  const layout = useMemo(
    () => sanitizeLayout(settings?.homeLayout, extraSpecs),
    [settings?.homeLayout, extraSpecs]
  )
  const [draft, setDraft] = useState<HomeTile[] | null>(null)
  const [pinPrompt, setPinPrompt] = useState(false)
  const [pinError, setPinError] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [bgOpen, setBgOpen] = useState(false)
  const [colorTileId, setColorTileId] = useState<string | null>(null)
  const editing = draft !== null
  const effective = draft ?? layout
  const backdrop = useHomeBackdropInfo()

  const { data: auth } = useAuthStatus()
  const authMutations = useAuthMutations()
  const mutation = useSettingsMutation()
  const setView = useUi((s) => s.setView)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const grid = useHomeGrid({
    containerRef,
    layout: effective,
    enabled: editing,
    extraSpecs,
    onChange: (next) => setDraft(next)
  })

  const enterEdit = (): void => {
    // never edit before auth (fail-open) or settings (the draft would seed from
    // the DEFAULT layout and Done would overwrite the family's real layout)
    if (!auth || !settings) return
    if (auth.pinSet && !auth.unlocked) {
      setPinError(null)
      setPinPrompt(true)
    } else {
      setDraft(layout.map((t) => ({ ...t })))
    }
  }

  const relock = (): void => {
    if (auth?.pinSet) authMutations.lock.mutate(undefined)
  }

  const save = (): void => {
    mutation.mutate(
      { homeLayout: draft! },
      {
        onSuccess: () => {
          setDraft(null)
          relock()
        }
      }
    )
  }

  const cancel = (): void => {
    setDraft(null)
    relock()
  }

  return (
    <div className="relative flex h-full flex-col px-6 pb-6">
      {/* in edit mode the grid shrinks to keep the bottom row clear of the floating chrome bar */}
      <div ref={containerRef} className={`relative min-h-0 flex-1 ${editing ? 'mb-24' : ''}`} data-home-grid>
        {/* nothing renders until settings load (the fallback default layout must
            never be mistaken for the user's) and the grid is measured */}
        {settings != null &&
          grid.ready &&
          effective.map((tile) => {
          const compact = tile.w * grid.cellW < 260 || tile.h * grid.cellH < 170
          const isActive = grid.activeTileId === tile.id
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
          if (!editing) {
            const navTarget = meta.navTarget
            if (meta.interactive) {
              return (
                <div
                  key={tile.id}
                  data-tile-id={tile.id}
                  data-tile-type={tile.type}
                  style={{ ...grid.tileStyle(tile), ...surface }}
                  className={`animate-rise rounded-card bg-card ${padClass} text-left shadow-card ${surfaceClass} overflow-hidden`}
                >
                  <TileBody tile={tile} compact={compact} extensions={extensions} />
                </div>
              )
            }
            return (
              <button
                key={tile.id}
                type="button"
                data-tile-id={tile.id}
                data-tile-type={tile.type}
                style={{ ...grid.tileStyle(tile), ...surface }}
                onClick={() => navTarget && setView(navTarget)}
                className={`animate-rise rounded-card bg-card ${padClass} text-left shadow-card ${surfaceClass} ${navTarget ? 'pressable' : 'cursor-default'} overflow-hidden`}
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
                onClick={() => setDraft(effective.filter((t) => t.id !== tile.id))}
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
        })}

        {grid.ghost && (
          <div
            className={`pointer-events-none absolute z-10 rounded-card border-[3px] border-dashed ${
              grid.ghost.valid ? 'border-ember bg-ember/15' : 'border-ember-deep/60 bg-ember-deep/10'
            }`}
            style={{ left: grid.ghost.left, top: grid.ghost.top, width: grid.ghost.width, height: grid.ghost.height }}
          />
        )}

        {settings && effective.length === 0 && !editing && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
            <div className="font-display text-3xl text-ink-faint">Your home screen is empty</div>
            <BigButton onClick={enterEdit}>Customize</BigButton>
          </div>
        )}
      </div>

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
        onAdd={(tile) => setDraft([...effective, tile])}
      />

      <HomeBackgroundSheet open={bgOpen} onClose={() => setBgOpen(false)} />

      <TileColorSheet
        tile={colorTileId ? effective.find((t) => t.id === colorTileId) ?? null : null}
        onClose={() => setColorTileId(null)}
        onPick={(color) => {
          if (!colorTileId || !draft) return
          setDraft(
            draft.map((t) => {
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
                  setDraft(layout.map((t) => ({ ...t })))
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

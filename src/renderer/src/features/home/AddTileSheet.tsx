import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { BuiltinHomeTileType, HomeTile, HomeTileType } from '@shared/types'
import { extensionTileType } from '@shared/extensions'
import { findFreeSpot, getTileSpec, TILE_SPECS } from '@shared/home'
import { NAV_SHORTCUT_TARGETS } from '@shared/homeTheme'
import { PRESET_FEEDS } from '@shared/rss'
import { uuidv7 } from '@shared/uuid'
import { ipcInvoke } from '../../api/client'
import { useExtensions, useLists } from '../../api/hooks'
import { useToasts } from '../../stores/toastStore'
import { BigButton, FieldLabel, Sheet } from '../../components/ui'
import { OskInput } from '../../components/Osk'
import {
  BookOpenIcon,
  CalendarIcon,
  CheckSquareIcon,
  ChevronRightIcon,
  HomeIcon,
  ImageIcon,
  SunIcon,
  TargetIcon,
  XIcon
} from '../../components/icons'
import { buildExtensionTileSpecs, TILE_APP_GROUPS, TILE_REGISTRY, type TileAppGroup } from './tileRegistry'

const GROUP_ICONS: Record<TileAppGroup, typeof CalendarIcon> = {
  calendar: CalendarIcon,
  goals: TargetIcon,
  chores: CheckSquareIcon,
  kitchen: SunIcon,
  media: ImageIcon,
  navigation: HomeIcon
}

const TILE_TYPES = Object.keys(TILE_REGISTRY) as BuiltinHomeTileType[]
type PickerStep = null | 'list' | 'news' | 'camera' | 'birdnet' | 'navShortcut'

export function AddTileSheet({
  open,
  layout,
  onClose,
  onAdd
}: {
  open: boolean
  layout: HomeTile[]
  onClose: () => void
  onAdd: (tile: HomeTile) => void
}) {
  const { data: lists = [] } = useLists()
  const { data: extensions = [] } = useExtensions()
  const extraSpecs = buildExtensionTileSpecs(extensions)
  const pushToast = useToasts((s) => s.push)
  const [picker, setPicker] = useState<PickerStep>(null)
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null)

  const place = (type: HomeTileType, config?: HomeTile['config']): void => {
    const spec = getTileSpec(type, extraSpecs)
    const spot =
      findFreeSpot(layout, spec.defaultW, spec.defaultH) ?? findFreeSpot(layout, spec.minW, spec.minH)
    if (!spot) {
      pushToast('No room on the grid — remove or shrink a tile first')
      return
    }
    const fitsDefault = findFreeSpot(layout, spec.defaultW, spec.defaultH) !== null
    onAdd({
      id: uuidv7(),
      type,
      x: spot.x,
      y: spot.y,
      w: fitsDefault ? spec.defaultW : spec.minW,
      h: fitsDefault ? spec.defaultH : spec.minH,
      ...(config ? { config } : {})
    })
    setPicker(null)
    onClose()
  }

  const title =
    picker === 'list'
      ? 'Which list?'
      : picker === 'news'
        ? 'Which news feed?'
        : picker === 'camera'
          ? 'Which camera?'
          : picker === 'birdnet'
            ? 'BirdNET-Go address'
            : picker === 'navShortcut'
              ? 'Which screen?'
              : 'Add a tile'

  return (
    <Sheet
      open={open}
      onClose={() => {
        setPicker(null)
        onClose()
      }}
      title={title}
    >
      {picker === 'list' ? (
        <div className="flex flex-col gap-2 pb-2">
          {lists.length === 0 && (
            <p className="text-base font-semibold text-ink-faint">Create a list on the Lists screen first.</p>
          )}
          {lists.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => place('list', { listId: l.id })}
              className="pressable flex items-center gap-3 rounded-2xl bg-paper-deep/50 p-4 text-left"
            >
              <span className="h-5 w-5 rounded-full" style={{ backgroundColor: l.color }} />
              <span className="text-lg font-bold">{l.name}</span>
            </button>
          ))}
        </div>
      ) : picker === 'camera' ? (
        <CameraPicker onPick={(cameraId) => place('camera', { cameraId })} />
      ) : picker === 'birdnet' ? (
        <BirdNetPicker onPick={(birdnetUrl) => place('birdnet', { birdnetUrl })} />
      ) : picker === 'navShortcut' ? (
        <div className="grid grid-cols-1 gap-2 pb-2 sm:grid-cols-2">
          {NAV_SHORTCUT_TARGETS.map((item) => (
            <button
              key={item.target}
              type="button"
              onClick={() => place('navShortcut', { target: item.target })}
              className="pressable rounded-2xl bg-paper-deep/50 p-4 text-left"
            >
              <span className="block font-display text-lg font-bold text-ink">{item.label}</span>
              <span className="block text-sm font-semibold text-ink-faint">{item.description}</span>
            </button>
          ))}
        </div>
      ) : picker === 'news' ? (
        <div className="flex flex-col gap-4 pb-2">
          {(['us', 'world'] as const).map((region) => (
            <div key={region}>
              <FieldLabel>{region === 'us' ? 'United States' : 'World'}</FieldLabel>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {PRESET_FEEDS.filter((f) => f.region === region).map((feed) => (
                  <button
                    key={feed.id}
                    type="button"
                    onClick={() => place('news', { feedId: feed.id })}
                    className="pressable rounded-2xl bg-paper-deep/50 p-4 text-left text-lg font-bold"
                  >
                    {feed.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5 pb-2">
          {TILE_APP_GROUPS.map((group) => {
            const types = TILE_TYPES.filter((type) => TILE_REGISTRY[type].group === group.id)
            if (types.length === 0) return null
            const isOpen = expandedGroup === group.id
            const GroupIcon = GROUP_ICONS[group.id]
            return (
              <div
                key={group.id}
                className="overflow-hidden rounded-2xl border border-line/70 bg-paper-deep/40"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedGroup(isOpen ? null : group.id)}
                  className="pressable flex w-full items-center gap-3.5 px-4 py-3.5 text-left"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-card text-ember-deep shadow-xs">
                    <GroupIcon size={22} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-display text-lg font-bold text-ink">{group.label}</span>
                    <span className="block truncate text-xs font-semibold text-ink-faint">
                      {types.length} {types.length === 1 ? 'widget' : 'widgets'} · {group.subtitle}
                    </span>
                  </span>
                  <ChevronRightIcon
                    size={20}
                    className={`shrink-0 text-ink-faint transition-transform duration-200 ${isOpen ? 'rotate-90' : ''}`}
                  />
                </button>
                {isOpen && (
                  <div className="grid grid-cols-1 gap-2 border-t border-line/60 bg-paper/45 p-3 sm:grid-cols-2">
                    {types.map((type) => {
                      const meta = TILE_REGISTRY[type]
                      const spec = TILE_SPECS[type]
                      const alreadyPlaced = !spec.allowMultiple && layout.some((t) => t.type === type)
                      return (
                        <button
                          key={type}
                          type="button"
                          disabled={alreadyPlaced}
                          onClick={() =>
                            type === 'list' ||
                            type === 'news' ||
                            type === 'camera' ||
                            type === 'birdnet' ||
                            type === 'navShortcut'
                              ? setPicker(type)
                              : place(type)
                          }
                          className="pressable rounded-2xl bg-card p-3.5 text-left shadow-xs disabled:opacity-40"
                        >
                          <span className="block font-display text-base font-bold text-ink">{meta.label}</span>
                          <span className="block text-xs font-semibold text-ink-faint">
                            {alreadyPlaced ? 'Already added' : meta.description}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
          {extensions
            .filter((ext) => ext.enabled && ext.manifest.tiles.length > 0)
            .map((ext) => {
              const groupKey = `ext:${ext.id}`
              const isOpen = expandedGroup === groupKey
              return (
                <div
                  key={groupKey}
                  data-tile-group={groupKey}
                  className="overflow-hidden rounded-2xl border border-line/70 bg-paper-deep/40"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedGroup(isOpen ? null : groupKey)}
                    className="pressable flex w-full items-center gap-3.5 px-4 py-3.5 text-left"
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-card text-ember-deep shadow-xs">
                      <BookOpenIcon size={22} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 font-display text-lg font-bold text-ink">
                        <span className="truncate">{ext.manifest.name}</span>
                        <span className="rounded-full bg-ember/15 px-2 py-0.5 font-sans text-[11px] font-extrabold text-ember-deep">
                          Extension
                        </span>
                      </span>
                      <span className="block truncate text-xs font-semibold text-ink-faint">
                        {ext.manifest.tiles.length}{' '}
                        {ext.manifest.tiles.length === 1 ? 'widget' : 'widgets'} · {ext.manifest.description}
                      </span>
                    </span>
                    <ChevronRightIcon
                      size={20}
                      className={`shrink-0 text-ink-faint transition-transform duration-200 ${isOpen ? 'rotate-90' : ''}`}
                    />
                  </button>
                  {isOpen && (
                    <div className="grid grid-cols-1 gap-2 border-t border-line/60 bg-paper/45 p-3 sm:grid-cols-2">
                      {ext.manifest.tiles.map((t) => {
                        const type = extensionTileType(ext.id, t.id)
                        const alreadyPlaced = !t.allowMultiple && layout.some((placed) => placed.type === type)
                        return (
                          <button
                            key={type}
                            type="button"
                            disabled={alreadyPlaced}
                            onClick={() => place(type)}
                            className="pressable rounded-2xl bg-card p-3.5 text-left shadow-xs disabled:opacity-40"
                          >
                            <span className="block font-display text-base font-bold text-ink">{t.label}</span>
                            <span className="block text-xs font-semibold text-ink-faint">
                              {alreadyPlaced ? 'Already added' : t.description}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })}
        </div>
      )}
    </Sheet>
  )
}

function CameraPicker({ onPick }: { onPick: (cameraId: string) => void }) {
  const queryClient = useQueryClient()
  const pushToast = useToasts((s) => s.push)
  const { data: cameras = [] } = useQuery({ queryKey: ['cameras'], queryFn: () => ipcInvoke('camera:list', undefined) })
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')

  const addCamera = useMutation({
    mutationFn: (input: { name: string; url: string }) => ipcInvoke('camera:add', input),
    onSuccess: (camera) => {
      void queryClient.invalidateQueries({ queryKey: ['cameras'] })
      setName('')
      setUrl('')
      onPick(camera.id)
    },
    onError: (err: Error) => pushToast(err.message)
  })

  const removeCamera = useMutation({
    mutationFn: (input: { cameraId: string }) => ipcInvoke('camera:remove', input),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['cameras'] }),
    onError: (err: Error) => pushToast(err.message)
  })

  return (
    <div className="flex flex-col gap-3 pb-2">
      {cameras.map((camera) => (
        <div key={camera.id} className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onPick(camera.id)}
            className="pressable min-w-0 flex-1 rounded-2xl bg-paper-deep/50 p-4 text-left text-lg font-bold"
          >
            {camera.name}
          </button>
          <button
            type="button"
            aria-label={`Delete camera ${camera.name}`}
            onClick={() => removeCamera.mutate({ cameraId: camera.id })}
            className="pressable flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-ink-faint hover:bg-paper-deep"
          >
            <XIcon size={18} />
          </button>
        </div>
      ))}

      <div className="flex flex-col gap-2 rounded-2xl bg-paper-deep/50 p-4">
        <FieldLabel>Add a camera</FieldLabel>
        <OskInput value={name} onChange={setName} placeholder="Name (e.g. Front door)" />
        <OskInput value={url} onChange={setUrl} placeholder="rtsp://user:password@192.168.1.50:554/stream1" />
        <p className="text-sm font-semibold text-ink-faint">
          Use your camera's H.264 stream URL (check its app or manual). The URL is stored encrypted on this device.
        </p>
        <BigButton
          onClick={() => addCamera.mutate({ name: name.trim() || 'Camera', url: url.trim() })}
          disabled={!/^rtsps?:\/\/.+/i.test(url.trim()) || addCamera.isPending}
        >
          Add camera & place tile
        </BigButton>
      </div>
    </div>
  )
}

function BirdNetPicker({ onPick }: { onPick: (url: string) => void }) {
  const pushToast = useToasts((s) => s.push)
  const [url, setUrl] = useState('')
  const [testing, setTesting] = useState(false)

  const testAndAdd = async (): Promise<void> => {
    setTesting(true)
    try {
      // the service normalizes (e.g. strips /ui/dashboard) and returns the origin to persist
      const result = await ipcInvoke('birdnet:getDetections', { url: url.trim() })
      onPick(result.url)
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not reach BirdNET-Go')
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-paper-deep/50 p-4">
      <FieldLabel>BirdNET-Go address</FieldLabel>
      <OskInput value={url} onChange={setUrl} placeholder="http://192.168.0.208:8080" />
      <p className="text-sm font-semibold text-ink-faint">
        Enter your BirdNET-Go web address on the LAN. The dashboard URL is fine — we'll trim it.
      </p>
      <BigButton onClick={() => void testAndAdd()} disabled={!/^https?:\/\/.+/i.test(url.trim()) || testing}>
        {testing ? 'Testing…' : 'Test & place tile'}
      </BigButton>
    </div>
  )
}

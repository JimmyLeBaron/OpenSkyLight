import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ScreensaverPhotoEntry } from '@shared/types'
import { rpc } from '../api/client'

const IDLE_PRESETS = [2, 5, 10, 15, 30] as const
const MAX_DIMENSION = 1920
const JPEG_QUALITY = 0.86

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Could not read image'))
    }
    reader.onerror = () => reject(new Error('Could not read image'))
    reader.readAsDataURL(file)
  })
}

/** Downscale large phone photos to <=1920px JPEG before uploading so batches stay fast and light. */
async function prepareImageForUpload(file: File): Promise<{ dataUrl: string; filename: string }> {
  if (file.type === 'image/gif') {
    return { dataUrl: await readFileAsDataUrl(file), filename: file.name }
  }
  try {
    const rawUrl = await readFileAsDataUrl(file)
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('decode failed'))
      el.src = rawUrl
    })
    const { naturalWidth: w, naturalHeight: h } = img
    if (!w || !h) return { dataUrl: rawUrl, filename: file.name }
    const scale = Math.min(1, MAX_DIMENSION / Math.max(w, h))
    const targetW = Math.max(1, Math.round(w * scale))
    const targetH = Math.max(1, Math.round(h * scale))
    const canvas = document.createElement('canvas')
    canvas.width = targetW
    canvas.height = targetH
    const ctx = canvas.getContext('2d')
    if (!ctx) return { dataUrl: rawUrl, filename: file.name }
    ctx.drawImage(img, 0, 0, targetW, targetH)
    const jpegUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY)
    const stem = file.name.replace(/\.[^.]+$/, '') || 'photo'
    return { dataUrl: jpegUrl, filename: `${stem}.jpg` }
  } catch {
    return { dataUrl: await readFileAsDataUrl(file), filename: file.name }
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function PhotoThumbTile({
  entry,
  onSelect
}: {
  entry: ScreensaverPhotoEntry
  onSelect: (entry: ScreensaverPhotoEntry, dataUrl: string | null) => void
}) {
  const { data } = useQuery({
    queryKey: ['screensaverThumb', entry.name, entry.mtimeMs],
    queryFn: () => rpc('screensaver:getThumb', { name: entry.name }),
    staleTime: 10 * 60_000
  })

  return (
    <button
      type="button"
      onClick={() => onSelect(entry, data?.dataUrl ?? null)}
      className="pressable relative aspect-square overflow-hidden rounded-2xl border border-line bg-paper-deep/50"
      aria-label={`View ${entry.name}`}
    >
      {data?.dataUrl ? (
        <img src={data.dataUrl} alt={entry.name} className="h-full w-full object-cover" loading="lazy" />
      ) : (
        <div className="h-full w-full animate-pulse bg-paper-deep/70" />
      )}
    </button>
  )
}

export function PhotosPage() {
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState<{ entry: ScreensaverPhotoEntry; dataUrl: string | null } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const { data: entries = [], isPending } = useQuery({
    queryKey: ['screensaverEntries'],
    queryFn: () => rpc('screensaver:listEntries', undefined),
    staleTime: 15_000
  })

  const { data: settings } = useQuery({
    queryKey: ['settings'],
    queryFn: () => rpc('settings:getAll', undefined)
  })

  const previewMut = useMutation({
    mutationFn: () => rpc('kiosk:previewScreensaver', undefined),
    onError: (err: Error) => setError(err.message)
  })

  const idleMut = useMutation({
    mutationFn: (idleMinutes: number) =>
      rpc('settings:set', {
        patch: {
          screensaver: {
            folder: settings?.screensaver.folder ?? null,
            idleMinutes
          }
        }
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['settings'] }),
    onError: (err: Error) => setError(err.message)
  })

  const deleteMut = useMutation({
    mutationFn: (name: string) => rpc('screensaver:deletePhoto', { name }),
    onSuccess: () => {
      setSelected(null)
      setConfirmDelete(false)
      void queryClient.invalidateQueries({ queryKey: ['screensaverEntries'] })
    },
    onError: (err: Error) => setError(err.message)
  })

  const handleFilesSelected = async (files: FileList | null): Promise<void> => {
    if (!files || files.length === 0) return
    const list = Array.from(files)
    setError(null)
    setUploadProgress({ done: 0, total: list.length })

    let failed = 0
    for (let i = 0; i < list.length; i++) {
      try {
        const prepared = await prepareImageForUpload(list[i]!)
        await rpc('screensaver:uploadPhoto', prepared)
      } catch {
        failed++
      }
      setUploadProgress({ done: i + 1, total: list.length })
    }

    setUploadProgress(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
    void queryClient.invalidateQueries({ queryKey: ['screensaverEntries'] })
    void queryClient.invalidateQueries({ queryKey: ['settings'] })
    if (failed > 0) {
      setError(
        failed === list.length
          ? 'Could not upload the selected photos. Try smaller JPEG or PNG files.'
          : `${failed} of ${list.length} photos could not be uploaded.`
      )
    }
  }

  const idleMinutes = settings?.screensaver.idleMinutes ?? 10

  return (
    <div className="flex flex-col gap-4 pb-4">
      <section className="flex flex-col gap-3 rounded-card bg-card p-4 shadow-card">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold leading-tight text-ink">Slideshow Photos</h2>
            <p className="mt-0.5 text-xs font-semibold text-ink-soft">
              Photos uploaded here cycle on the wall screensaver and the Home screen Photo tile.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-paper-deep px-2.5 py-1 text-xs font-extrabold tabular-nums text-ink-soft">
            {entries.length} {entries.length === 1 ? 'photo' : 'photos'}
          </span>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => void handleFilesSelected(e.target.files)}
        />

        <div className="flex gap-2">
          <button
            type="button"
            disabled={uploadProgress !== null}
            onClick={() => fileInputRef.current?.click()}
            className="pressable min-h-12 flex-1 rounded-2xl bg-ember px-4 text-sm font-extrabold text-white shadow-sm disabled:opacity-60"
          >
            {uploadProgress
              ? `Uploading ${uploadProgress.done} of ${uploadProgress.total}…`
              : '+ Add Photos from Phone'}
          </button>
          {entries.length > 0 && (
            <button
              type="button"
              disabled={previewMut.isPending}
              onClick={() => previewMut.mutate()}
              className="pressable min-h-12 shrink-0 rounded-2xl bg-paper-deep px-3.5 text-xs font-extrabold text-ink-soft disabled:opacity-50"
            >
              Preview
            </button>
          )}
        </div>

        {error && <p className="rounded-xl bg-ember-deep/10 px-3 py-2 text-xs font-bold text-ember-deep">{error}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-3">
          <span className="text-xs font-extrabold text-ink-soft">Start slideshow after idle</span>
          <div className="flex gap-1.5">
            {IDLE_PRESETS.map((mins) => (
              <button
                key={mins}
                type="button"
                disabled={idleMut.isPending}
                onClick={() => idleMut.mutate(mins)}
                className={`pressable min-h-8 rounded-full px-2.5 text-xs font-extrabold tabular-nums ${
                  idleMinutes === mins ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
                }`}
              >
                {mins}m
              </button>
            ))}
          </div>
        </div>
      </section>

      {isPending ? (
        <div className="rounded-card bg-card p-8 text-center text-sm font-bold text-ink-faint shadow-card">
          Loading photos…
        </div>
      ) : entries.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-card bg-card p-8 text-center shadow-card">
          <p className="font-display text-lg font-semibold text-ink">No slideshow photos yet</p>
          <p className="max-w-xs text-sm font-semibold text-ink-soft">
            Tap “Add Photos from Phone” above to pick one or more family photos for your kiosk screensaver.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {entries.map((entry) => (
            <PhotoThumbTile
              key={entry.name}
              entry={entry}
              onSelect={(e, dataUrl) => {
                setSelected({ entry: e, dataUrl })
                setConfirmDelete(false)
              }}
            />
          ))}
        </div>
      )}

      {selected && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 backdrop-blur-[3px]"
          onClick={() => {
            setSelected(null)
            setConfirmDelete(false)
          }}
        >
          <div
            className="flex w-full max-w-sm flex-col gap-3 rounded-card bg-card p-4 shadow-float"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="overflow-hidden rounded-2xl bg-black/90">
              {selected.dataUrl ? (
                <img
                  src={selected.dataUrl}
                  alt={selected.entry.name}
                  className="max-h-[55vh] w-full object-contain"
                />
              ) : (
                <div className="flex h-48 items-center justify-center text-sm font-bold text-white/70">Loading…</div>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-ink-faint">
              <span className="truncate">{selected.entry.name}</span>
              <span className="shrink-0 tabular-nums">{formatBytes(selected.entry.sizeBytes)}</span>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelected(null)
                  setConfirmDelete(false)
                }}
                className="pressable min-h-11 flex-1 rounded-xl bg-paper-deep text-sm font-extrabold text-ink-soft"
              >
                Close
              </button>
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="pressable min-h-11 flex-1 rounded-xl bg-ember-deep/15 text-sm font-extrabold text-ember-deep"
                >
                  Delete
                </button>
              ) : (
                <button
                  type="button"
                  disabled={deleteMut.isPending}
                  onClick={() => deleteMut.mutate(selected.entry.name)}
                  className="pressable min-h-11 flex-1 rounded-xl bg-ember-deep text-sm font-extrabold text-white disabled:opacity-50"
                >
                  {deleteMut.isPending ? 'Deleting…' : 'Confirm Delete'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

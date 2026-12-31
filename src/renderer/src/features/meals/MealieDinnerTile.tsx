import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { DateTime } from 'luxon'
import type { HomeTile, MealieDinnerItemDto } from '@shared/types'
import {
  useMealieDinnerDashboard,
  useMealieDinnerHistory,
  useMealieDinnerMutations,
  useMealieRecipePhoto
} from '../../api/hooks'
import { ipcInvoke } from '../../api/client'
import { useToasts } from '../../stores/toastStore'
import { useUi, ZONE } from '../../stores/uiStore'
import { BigButton, Dialog } from '../../components/ui'
import { CheckIcon } from '../../components/icons'

function formatRelativeDay(isoDate: string, todayIso: string): string {
  const dt = DateTime.fromISO(isoDate, { zone: ZONE }).startOf('day')
  const today = DateTime.fromISO(todayIso, { zone: ZONE }).startOf('day')
  const diff = Math.round(dt.diff(today, 'days').days)
  if (diff === 0) return 'Tonight'
  if (diff === 1) return 'Tomorrow'
  if (diff > 1 && diff < 7) return dt.toFormat('cccc')
  return dt.toFormat('ccc, LLL d')
}

function formatShortDate(isoDate: string): string {
  const dt = DateTime.fromISO(isoDate, { zone: ZONE })
  return dt.isValid ? dt.toFormat('ccc, LLL d') : isoDate
}

function UtensilIcon({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`${className} fill-none stroke-current`}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18M20 3v18M20 3c-2.5 0-4 2.5-4 6v4h4" />
    </svg>
  )
}

function HistoryIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`${className} fill-none stroke-current`}
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}

function RefreshIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={`${className} fill-none stroke-current`}
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  )
}

function RecipePhoto({
  recipeId,
  hasImage,
  alt,
  className = '',
  iconClassName = 'h-8 w-8'
}: {
  recipeId: string | null
  hasImage: boolean
  alt: string
  className?: string
  iconClassName?: string
}) {
  const { data } = useMealieRecipePhoto(recipeId, hasImage)
  if (data?.dataUrl) {
    return <img src={data.dataUrl} alt={alt} className={`object-cover ${className}`} />
  }
  return (
    <div
      className={`flex items-center justify-center bg-paper-deep/75 text-ink-faint ${className}`}
      aria-hidden="true"
    >
      <UtensilIcon className={iconClassName} />
    </div>
  )
}

function metaChips(item: MealieDinnerItemDto): string[] {
  const out: string[] = []
  if (item.totalTime) out.push(item.totalTime)
  else {
    if (item.prepTime) out.push(`Prep ${item.prepTime}`)
    if (item.cookTime) out.push(`Cook ${item.cookTime}`)
  }
  if (item.servings) out.push(item.servings)
  return out
}

export function MealieDinnerTile({ tile, compact }: { tile: HomeTile; compact: boolean }) {
  const pushToast = useToasts((s) => s.push)
  const setSettingsOpen = useUi((s) => s.setSettingsOpen)
  const { data: dashboard, isPending, isFetching, refetch } = useMealieDinnerDashboard(14)
  const mutations = useMealieDinnerMutations()

  const [tonightIdx, setTonightIdx] = useState(0)
  const [detailItem, setDetailItem] = useState<MealieDinnerItemDto | null>(null)
  const [moveItem, setMoveItem] = useState<MealieDinnerItemDto | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)

  const tonightList = dashboard?.tonight ?? []
  const safeIdx = Math.min(tonightIdx, Math.max(0, tonightList.length - 1))
  const tonight = tonightList[safeIdx] ?? null
  const upcoming = dashboard?.upcoming ?? []
  const isWide = tile.w >= 6
  const isShort = tile.h <= 3
  const isNarrow = tile.w <= 3
  const hideUpcomingList = isShort && !isWide
  const narrowTonightCol = isNarrow || (isWide && tile.w <= 7)

  // Keep detail modal completion badge in sync when toggling from detail or tile
  const syncedDetail = detailItem
    ? [...tonightList, ...upcoming].find(
        (i) => i.mealPlanId === detailItem.mealPlanId && i.date === detailItem.date
      ) ?? detailItem
    : null

  const toggleMade = (item: MealieDinnerItemDto): void => {
    if (item.completed) {
      mutations.unmarkMade.mutate(
        { mealPlanId: item.mealPlanId, date: item.date },
        { onSuccess: () => pushToast(`Undid "${item.recipeName}"`) }
      )
    } else {
      mutations.markMade.mutate(
        {
          mealPlanId: item.mealPlanId,
          date: item.date,
          recipeId: item.recipeId,
          recipeName: item.recipeName,
          servings: item.servings
        },
        { onSuccess: () => pushToast(`Marked "${item.recipeName}" as made`) }
      )
    }
  }

  const openInMealie = (url: string | null): void => {
    void ipcInvoke('kiosk:openMealie', url ? { url } : undefined).catch((err: Error) => {
      pushToast(err?.message || 'Could not launch Mealie')
    })
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className={`${isShort ? 'mb-1.5' : 'mb-2'} flex shrink-0 items-center justify-between gap-2`}>
        <span
          className={`truncate font-display font-bold leading-tight tracking-tight ${compact ? 'text-base' : 'text-xl'}`}
          style={{ color: 'var(--tile-title-color, var(--color-ink))' }}
        >
          Dinner
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {dashboard?.configured && (
            <>
              <button
                type="button"
                aria-label="Refresh Mealie dinners"
                onClick={() => void refetch()}
                className="pressable flex h-8 w-8 items-center justify-center rounded-full bg-paper-deep/60 text-ink-soft"
              >
                <RefreshIcon className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                aria-label="Dinner history"
                onClick={() => setHistoryOpen(true)}
                className="pressable flex h-8 items-center gap-1 rounded-full bg-paper-deep/60 px-2.5 text-xs font-extrabold text-ink-soft"
              >
                <HistoryIcon className="h-3.5 w-3.5" />
                {!compact && !isNarrow && <span>History</span>}
              </button>
            </>
          )}
        </div>
      </div>

      {isPending && !dashboard ? (
        <div className="flex flex-1 items-center justify-center text-sm font-bold text-ink-faint">
          Loading dinners…
        </div>
      ) : !dashboard?.configured ? (
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="pressable flex flex-1 flex-col items-center justify-center gap-1.5 rounded-2xl bg-paper-deep/45 p-4 text-center"
        >
          <UtensilIcon className="h-8 w-8 text-ink-faint" />
          <span className="text-sm font-extrabold text-ink">Connect Mealie</span>
          <span className="text-xs font-semibold text-ink-soft">
            Add your Mealie URL &amp; API token in Settings → Recipes &amp; Meals
          </span>
        </button>
      ) : (
        <div className={`flex min-h-0 flex-1 overflow-hidden ${isShort ? 'gap-2' : 'gap-3'} ${isWide ? 'flex-row' : 'flex-col'}`}>
          {/* Tonight's Dinner Spotlight */}
          <div
            className={`flex min-h-0 flex-col gap-2 ${
              isWide ? 'min-w-0 flex-[1.15]' : hideUpcomingList ? 'min-w-0 flex-1' : 'min-w-0 flex-[1.2]'
            }`}
          >
            {tonightList.length > 1 && (
              <div className="flex shrink-0 gap-1 overflow-x-auto pb-0.5">
                {tonightList.map((entry, idx) => (
                  <button
                    key={entry.mealPlanId}
                    type="button"
                    onClick={() => setTonightIdx(idx)}
                    className={`pressable shrink-0 rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
                      idx === safeIdx ? 'bg-ink text-card' : 'bg-paper-deep/70 text-ink-soft'
                    }`}
                  >
                    {idx + 1}. {entry.recipeName.slice(0, 14)}
                    {entry.recipeName.length > 14 ? '…' : ''}
                  </button>
                ))}
              </div>
            )}

            {tonight ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-line/70 bg-paper-deep/35">
                <button
                  type="button"
                  onClick={() => setDetailItem(tonight)}
                  className="pressable relative flex min-h-0 flex-1 flex-col overflow-hidden text-left"
                >
                  <div className="relative min-h-0 w-full flex-1 overflow-hidden">
                    <RecipePhoto
                      recipeId={tonight.recipeId}
                      hasImage={tonight.hasImage}
                      alt={tonight.recipeName}
                      className="absolute inset-0 h-full w-full"
                      iconClassName="h-10 w-10"
                    />
                    <span className="absolute top-2 left-2 rounded-full bg-card/92 px-2.5 py-0.5 text-xs font-extrabold text-ink shadow-xs">
                      Tonight
                    </span>
                    {tonight.completed && (
                      <span className="absolute top-2 right-2 flex items-center gap-1 rounded-full bg-[#46A758] px-2.5 py-0.5 text-xs font-extrabold text-white shadow-xs">
                        <CheckIcon size={12} /> Made It
                      </span>
                    )}
                  </div>
                  <div className={`shrink-0 ${isShort ? 'px-2.5 pt-1.5 pb-1' : 'px-3 pt-2 pb-1.5'}`}>
                    <h3
                      className={`${isShort ? 'line-clamp-1' : 'line-clamp-2'} font-display font-bold leading-snug text-ink ${compact || isShort ? 'text-base' : 'text-xl'}`}
                    >
                      {tonight.recipeName}
                    </h3>
                    {metaChips(tonight).length > 0 && (
                      <p className="mt-0.5 truncate text-xs font-bold text-ink-soft">
                        {metaChips(tonight).join(' · ')}
                      </p>
                    )}
                  </div>
                </button>

                <div className={`flex shrink-0 ${isShort ? 'gap-1.5 px-2 pt-0.5 pb-2' : 'gap-2 px-2.5 pt-1 pb-2.5'}`}>
                  <button
                    type="button"
                    onClick={() => toggleMade(tonight)}
                    disabled={mutations.markMade.isPending || mutations.unmarkMade.isPending}
                    className={`pressable flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl font-extrabold transition-colors disabled:opacity-50 ${
                      isShort ? 'min-h-9' : 'min-h-10'
                    } ${narrowTonightCol || compact ? 'px-2 text-xs' : 'px-2.5 text-sm'} ${
                      tonight.completed
                        ? 'border border-[#46A758] bg-[#46A758]/15 text-[#2d7a3d] dark:text-[#7cd48d]'
                        : 'bg-[#46A758] text-white shadow-xs'
                    }`}
                  >
                    <CheckIcon size={15} className="shrink-0" />
                    <span className="truncate">{tonight.completed ? 'Undo' : 'Made It'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoveItem(tonight)}
                    className={`pressable flex min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-line bg-card font-extrabold text-ink shadow-xs ${
                      isShort ? 'min-h-9' : 'min-h-10'
                    } ${narrowTonightCol || compact ? 'px-2 text-xs' : 'px-2.5 text-sm'}`}
                  >
                    <span className="truncate">{narrowTonightCol || compact ? 'Skip / Move' : 'Skip / Move →'}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-2xl bg-paper-deep/40 p-4 text-center">
                <UtensilIcon className="h-8 w-8 text-ink-faint" />
                <p className="font-display text-lg font-semibold text-ink">No dinner planned tonight</p>
                {dashboard.error ? (
                  <p className="text-xs font-bold text-ember-deep">{dashboard.error}</p>
                ) : (
                  <button
                    type="button"
                    onClick={() => openInMealie(null)}
                    className="pressable mt-1 rounded-full bg-ember px-4 py-1.5 text-xs font-extrabold text-white"
                  >
                    Plan in Mealie
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Upcoming Dinners (14 days) */}
          {hideUpcomingList ? (
            upcoming.length > 0 && (
              <button
                type="button"
                onClick={() => setDetailItem(upcoming[0])}
                className="pressable flex shrink-0 items-center justify-between gap-2 rounded-xl bg-paper-deep/45 px-2.5 py-1.5 text-left"
              >
                <span className="min-w-0 truncate text-xs font-bold text-ink-soft">
                  <span className="font-extrabold uppercase tracking-wide text-ink-faint">Next:</span>{' '}
                  {formatRelativeDay(upcoming[0].date, dashboard.today)} ·{' '}
                  <span className="font-extrabold text-ink">{upcoming[0].recipeName}</span>
                </span>
                <span className="shrink-0 text-xs font-extrabold text-ink-faint" aria-hidden="true">
                  →
                </span>
              </button>
            )
          ) : (
            <div className={`flex min-h-0 flex-col ${isWide ? 'min-w-0 flex-1 border-l border-line/70 pl-3' : 'flex-1'}`}>
              <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
                <span className="text-xs font-extrabold uppercase tracking-wide text-ink-faint">Upcoming</span>
                {dashboard.stale && (
                  <span className="text-[11px] font-bold text-ember-deep">Offline cache</span>
                )}
              </div>
              {upcoming.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-xl bg-paper-deep/30 p-3 text-center text-xs font-bold text-ink-faint">
                  {dashboard.error ?? 'No upcoming dinners scheduled'}
                </div>
              ) : (
                <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5">
                  {upcoming.map((item) => (
                    <button
                      key={`${item.mealPlanId}-${item.date}`}
                      type="button"
                      onClick={() => setDetailItem(item)}
                      className="pressable flex shrink-0 items-center gap-2.5 rounded-xl bg-paper-deep/45 p-1.5 text-left"
                    >
                      <RecipePhoto
                        recipeId={item.recipeId}
                        hasImage={item.hasImage}
                        alt={item.recipeName}
                        className="h-11 w-11 shrink-0 rounded-lg"
                        iconClassName="h-5 w-5"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold text-ink-faint">
                          {formatRelativeDay(item.date, dashboard.today)}
                        </span>
                        <span className="block truncate text-sm font-extrabold text-ink">{item.recipeName}</span>
                      </span>
                      {item.completed && (
                        <span
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#46A758] text-white"
                          aria-label="Made it"
                        >
                          <CheckIcon size={13} />
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <DinnerDetailDialog
        item={syncedDetail}
        todayIso={dashboard?.today ?? DateTime.now().setZone(ZONE).toISODate()!}
        onClose={() => setDetailItem(null)}
        onToggleMade={toggleMade}
        onMove={(it) => {
          setDetailItem(null)
          setMoveItem(it)
        }}
        onOpenMealie={openInMealie}
      />

      <SkipMoveDialog
        item={moveItem}
        onClose={() => setMoveItem(null)}
        onMoved={(msg) => {
          pushToast(msg)
          setMoveItem(null)
        }}
      />

      <DinnerHistoryDialog open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </div>
  )
}

function DinnerDetailDialog({
  item,
  todayIso,
  onClose,
  onToggleMade,
  onMove,
  onOpenMealie
}: {
  item: MealieDinnerItemDto | null
  todayIso: string
  onClose: () => void
  onToggleMade: (item: MealieDinnerItemDto) => void
  onMove: (item: MealieDinnerItemDto) => void
  onOpenMealie: (url: string | null) => void
}) {
  if (!item) return null
  const chips = metaChips(item)
  return (
    <Dialog open onClose={onClose} title={formatRelativeDay(item.date, todayIso)} size="lg">
      <div className="flex w-full flex-col gap-4">
        <div className="relative h-56 w-full overflow-hidden rounded-2xl border border-line bg-paper-deep/50">
          <RecipePhoto
            recipeId={item.recipeId}
            hasImage={item.hasImage}
            alt={item.recipeName}
            className="h-full w-full"
            iconClassName="h-12 w-12"
          />
          {item.completed && (
            <span className="absolute top-3 right-3 flex items-center gap-1 rounded-full bg-[#46A758] px-3 py-1 text-sm font-extrabold text-white shadow-sm">
              <CheckIcon size={15} /> Made It
            </span>
          )}
        </div>

        <div>
          <h3 className="font-display text-2xl font-bold leading-snug text-ink">{item.recipeName}</h3>
          <p className="mt-0.5 text-sm font-bold text-ink-faint">{formatShortDate(item.date)}</p>
          {chips.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {chips.map((c, idx) => (
                <span key={idx} className="rounded-full bg-paper-deep px-3 py-1 text-xs font-extrabold text-ink-soft">
                  {c}
                </span>
              ))}
            </div>
          )}
          {item.tags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {item.tags.slice(0, 8).map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-bold text-ink-soft"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
          {item.text && (
            <p className="mt-3 whitespace-pre-wrap rounded-xl bg-paper-deep/45 p-3 text-sm font-semibold text-ink-soft">
              {item.text}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <BigButton
            variant="ghost"
            className={`flex-1 ${
              item.completed
                ? 'border border-[#46A758] bg-[#46A758]/15 text-[#2d7a3d] dark:text-[#7cd48d]'
                : 'bg-[#46A758] text-white'
            }`}
            onClick={() => onToggleMade(item)}
          >
            {item.completed ? 'Made ✓ · Undo' : 'Made It ✓'}
          </BigButton>
          <BigButton variant="ghost" className="flex-1" onClick={() => onMove(item)}>
            Skip / Move →
          </BigButton>
        </div>

        <div className="flex gap-2 border-t border-line/70 pt-2">
          <BigButton variant="ghost" className="flex-1" onClick={onClose}>
            Close
          </BigButton>
          <BigButton className="flex-1" onClick={() => onOpenMealie(item.recipeUrl)}>
            Open in Mealie
          </BigButton>
        </div>
      </div>
    </Dialog>
  )
}

function SkipMoveDialog({
  item,
  onClose,
  onMoved
}: {
  item: MealieDinnerItemDto | null
  onClose: () => void
  onMoved: (message: string) => void
}) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const mutations = useMealieDinnerMutations()

  const { data: preview, isPending, error: previewErr } = useQuery({
    queryKey: ['mealieDinner', 'previewMove', item?.mealPlanId, item?.date],
    queryFn: () =>
      ipcInvoke('meals:previewMove', {
        mealPlanId: item!.mealPlanId,
        currentDate: item!.date,
        horizonDays: 30
      }),
    enabled: item !== null
  })

  useEffect(() => {
    if (preview?.proposedDate) setSelectedDate(preview.proposedDate)
  }, [preview?.proposedDate])

  useEffect(() => {
    if (!item) {
      setSelectedDate(null)
      setError(null)
    }
  }, [item])

  if (!item) return null

  const confirmMove = (): void => {
    if (!selectedDate) return
    setError(null)
    mutations.executeMove.mutate(
      {
        mealPlanId: item.mealPlanId,
        expectedCurrentDate: item.date,
        targetDate: selectedDate
      },
      {
        onSuccess: (res) => onMoved(res.message),
        onError: (err) => setError(err.message)
      }
    )
  }

  return (
    <Dialog open onClose={onClose} title="Skip / Move Dinner" size="lg">
      <div className="flex w-full flex-col gap-4">
        <div className="rounded-2xl bg-paper-deep/45 p-3.5">
          <p className="text-xs font-extrabold uppercase tracking-wide text-ink-faint">Moving</p>
          <p className="mt-0.5 font-display text-xl font-bold text-ink">{item.recipeName}</p>
          <p className="text-sm font-semibold text-ink-soft">Currently on {formatShortDate(item.date)}</p>
        </div>

        {isPending ? (
          <p className="py-4 text-center text-sm font-bold text-ink-faint">Finding open dinner dates…</p>
        ) : previewErr ? (
          <p className="text-sm font-bold text-ember-deep">
            {previewErr instanceof Error ? previewErr.message : 'Unable to check open dates'}
          </p>
        ) : preview && preview.openDates.length === 0 ? (
          <p className="rounded-xl bg-paper-deep/45 p-3 text-sm font-semibold text-ink-soft">{preview.message}</p>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-xs font-extrabold uppercase tracking-wide text-ink-faint">Pick an open dinner date</p>
            <div className="grid grid-cols-2 gap-2">
              {preview?.openDates.map((opt) => {
                const active = selectedDate === opt.date
                return (
                  <button
                    key={opt.date}
                    type="button"
                    onClick={() => setSelectedDate(opt.date)}
                    className={`pressable flex min-h-12 min-w-0 flex-col items-start justify-center rounded-xl border-2 px-3 py-1.5 text-left transition-colors ${
                      active ? 'border-ember bg-ember/10 text-ink' : 'border-line bg-card text-ink-soft'
                    }`}
                  >
                    <span className="max-w-full truncate text-sm font-extrabold">{formatShortDate(opt.date)}</span>
                    <span className="text-[11px] font-bold text-ink-faint">
                      +{opt.daysForward} {opt.daysForward === 1 ? 'day' : 'days'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {error && <p className="text-sm font-bold text-ember-deep">{error}</p>}

        <div className="flex gap-2 pt-1">
          <BigButton variant="ghost" className="flex-1" onClick={onClose}>
            Cancel
          </BigButton>
          <BigButton
            className="flex-1"
            disabled={!selectedDate || mutations.executeMove.isPending}
            onClick={confirmMove}
          >
            {mutations.executeMove.isPending ? 'Moving…' : 'Move Dinner'}
          </BigButton>
        </div>
      </div>
    </Dialog>
  )
}

function DinnerHistoryDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: items = [], isPending } = useMealieDinnerHistory(open, 40)

  return (
    <Dialog open={open} onClose={onClose} title="Dinner History" size="lg">
      <div className="flex w-full flex-col gap-3">
        {isPending ? (
          <p className="py-6 text-center text-sm font-bold text-ink-faint">Loading history…</p>
        ) : items.length === 0 ? (
          <p className="py-6 text-center text-sm font-semibold text-ink-faint">
            No completed or moved dinners recorded yet.
          </p>
        ) : (
          <div className="flex max-h-96 flex-col gap-2 overflow-y-auto pr-1">
            {items.map((ev) => (
              <div
                key={ev.id}
                className="flex items-start gap-3 rounded-xl bg-paper-deep/45 p-3"
              >
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white ${
                    ev.kind === 'made'
                      ? 'bg-[#46A758]'
                      : ev.status === 'failed'
                        ? 'bg-ember-deep'
                        : 'bg-[#0091FF]'
                  }`}
                >
                  {ev.kind === 'made' ? '✓' : '→'}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-extrabold text-ink">{ev.recipeName}</p>
                  <p className="text-xs font-semibold text-ink-soft">
                    {ev.kind === 'made'
                      ? `Made on ${formatShortDate(ev.date)}`
                      : `Moved ${formatShortDate(ev.date)} → ${ev.newDate ? formatShortDate(ev.newDate) : '?'}${ev.status === 'failed' ? ' (failed)' : ''}`}
                  </p>
                </div>
                <span className="shrink-0 text-[11px] font-bold text-ink-faint">
                  {DateTime.fromISO(ev.timestamp).setZone(ZONE).toFormat('LLL d')}
                </span>
              </div>
            ))}
          </div>
        )}
        <BigButton className="w-full" onClick={onClose}>
          Close
        </BigButton>
      </div>
    </Dialog>
  )
}

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { DateTime } from 'luxon'
import { MEAL_SLOTS, type MealieDinnerItemDto, type MealSlotKind } from '@shared/types'
import { rpc } from '../api/client'
import {
  useMealieDinnerDashboard,
  useMealieDinnerHistory,
  useMealieDinnerMutations,
  useMealieRecipePhoto,
  useMealMutations,
  useMeals,
  useMealSyncStatus
} from '../api/hooks'
import { Card, EmptyNote, GhostButton, PrimaryButton, TextInput } from '../components/ui'

const SLOT_COLORS: Record<MealSlotKind, string> = {
  breakfast: '#FFB224',
  lunch: '#46A758',
  dinner: '#D95B3A',
  snack: '#6E56CF'
}

function relativeDayLabel(isoDate: string, todayIso: string): string {
  const dt = DateTime.fromISO(isoDate).startOf('day')
  const today = DateTime.fromISO(todayIso).startOf('day')
  const diff = Math.round(dt.diff(today, 'days').days)
  if (diff === 0) return 'Tonight'
  if (diff === 1) return 'Tomorrow'
  if (diff > 1 && diff < 7) return dt.toFormat('cccc')
  return dt.toFormat('ccc, LLL d')
}

function shortDateLabel(isoDate: string): string {
  const dt = DateTime.fromISO(isoDate)
  return dt.isValid ? dt.toFormat('ccc, LLL d') : isoDate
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

function CompanionRecipePhoto({
  recipeId,
  hasImage,
  alt,
  className = ''
}: {
  recipeId: string | null
  hasImage: boolean
  alt: string
  className?: string
}) {
  const { data } = useMealieRecipePhoto(recipeId, hasImage)
  if (data?.dataUrl) {
    return <img src={data.dataUrl} alt={alt} className={`object-cover ${className}`} />
  }
  return (
    <div className={`flex items-center justify-center bg-paper-deep/75 text-ink-faint ${className}`} aria-hidden="true">
      <UtensilIcon className="h-6 w-6" />
    </div>
  )
}

export function MealsPage() {
  const { data: syncStatus } = useMealSyncStatus()
  const mealieReady = syncStatus?.recipesMode === 'mealie' && syncStatus?.mealieConfigured === true
  const [mode, setMode] = useState<'dinners' | 'all'>('all')
  const [userPicked, setUserPicked] = useState(false)

  useEffect(() => {
    if (!userPicked && syncStatus) {
      setMode(mealieReady ? 'dinners' : 'all')
    }
  }, [syncStatus, mealieReady, userPicked])

  return (
    <div className="flex flex-col gap-3.5 pb-4">
      {mealieReady && (
        <div className="flex rounded-xl bg-paper-deep p-1">
          {([
            { id: 'dinners', label: 'Dinners (Mealie)' },
            { id: 'all', label: 'All Meals' }
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setUserPicked(true)
                setMode(opt.id)
              }}
              className={`pressable min-h-9 flex-1 rounded-lg px-3 text-xs font-extrabold ${
                mode === opt.id ? 'bg-card text-ink shadow-sm' : 'text-ink-soft'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {mode === 'dinners' && mealieReady ? <CompanionDinnerManager /> : <AllMealsWeekView />}
    </div>
  )
}

function AllMealsWeekView() {
  const today = DateTime.now().startOf('day')
  const start = today.toISODate()!
  const end = today.plus({ days: 6 }).toISODate()!
  const { data: meals = [] } = useMeals(start, end)
  const mutations = useMealMutations()
  const [editing, setEditing] = useState<{ date: string; slot: MealSlotKind; text: string } | null>(null)

  const mealFor = (date: string, slot: MealSlotKind): string | null =>
    meals.find((m) => m.date === date && m.slot === slot)?.text ?? null

  const save = (): void => {
    if (!editing) return
    const text = editing.text.trim()
    mutations.set.mutate({ date: editing.date, slot: editing.slot, text: text === '' ? null : text })
    setEditing(null)
  }

  return (
    <div className="flex flex-col gap-4">
      {Array.from({ length: 7 }, (_, i) => {
        const day = today.plus({ days: i })
        const date = day.toISODate()!
        return (
          <Card key={date}>
            <h2 className="mb-1 font-display text-xl font-semibold">
              {i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : day.toFormat('cccc')}
              <span className="ml-2 text-base font-bold text-ink-faint">{day.toFormat('LLL d')}</span>
            </h2>
            {MEAL_SLOTS.map((slot) => {
              const text = mealFor(date, slot)
              const isEditing = editing?.date === date && editing.slot === slot
              return (
                <div key={slot} className="flex min-h-11 items-center gap-3 border-b border-line/60 last:border-0">
                  <span
                    className="w-20 shrink-0 text-sm font-extrabold uppercase"
                    style={{ color: SLOT_COLORS[slot] }}
                  >
                    {slot}
                  </span>
                  {isEditing ? (
                    <form
                      className="flex min-w-0 flex-1 gap-2 py-1"
                      onSubmit={(e) => {
                        e.preventDefault()
                        save()
                      }}
                    >
                      <TextInput
                        value={editing.text}
                        onChange={(t) => setEditing({ ...editing, text: t })}
                        placeholder="What's cooking?"
                        autoFocus
                      />
                      <PrimaryButton type="submit">Save</PrimaryButton>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditing({ date, slot, text: text ?? '' })}
                      className="pressable min-w-0 flex-1 py-2 text-left text-base font-semibold"
                    >
                      {text ?? <span className="text-ink-faint">Add…</span>}
                    </button>
                  )}
                </div>
              )
            })}
          </Card>
        )
      })}
    </div>
  )
}

function CompanionDinnerManager() {
  const { data: dashboard, isPending } = useMealieDinnerDashboard(14, true)
  const mutations = useMealieDinnerMutations()
  const [detailItem, setDetailItem] = useState<MealieDinnerItemDto | null>(null)
  const [moveItem, setMoveItem] = useState<MealieDinnerItemDto | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)

  const tonightList = dashboard?.tonight ?? []
  const upcoming = dashboard?.upcoming ?? []
  const todayIso = dashboard?.today ?? DateTime.now().toISODate()!

  const syncedDetail = detailItem
    ? [...tonightList, ...upcoming].find(
        (i) => i.mealPlanId === detailItem.mealPlanId && i.date === detailItem.date
      ) ?? detailItem
    : null

  const toggleMade = (item: MealieDinnerItemDto): void => {
    if (item.completed) {
      mutations.unmarkMade.mutate({ mealPlanId: item.mealPlanId, date: item.date })
    } else {
      mutations.markMade.mutate({
        mealPlanId: item.mealPlanId,
        date: item.date,
        recipeId: item.recipeId,
        recipeName: item.recipeName,
        servings: item.servings
      })
    }
  }

  if (isPending && !dashboard) {
    return (
      <Card>
        <EmptyNote>Loading Mealie dinners…</EmptyNote>
      </Card>
    )
  }

  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2 px-1">
        <span className="text-xs font-extrabold uppercase tracking-wide text-ink-faint">
          Tonight&apos;s Dinner
        </span>
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="pressable rounded-full bg-paper-deep px-3 py-1 text-xs font-extrabold text-ink-soft"
        >
          History
        </button>
      </div>

      {dashboard?.error && (
        <Card>
          <p className="text-sm font-bold text-ember-deep">{dashboard.error}</p>
        </Card>
      )}

      {tonightList.length === 0 ? (
        <Card>
          <EmptyNote>No dinner planned tonight</EmptyNote>
        </Card>
      ) : (
        tonightList.map((tonight) => (
          <Card key={tonight.mealPlanId} className="overflow-hidden p-0">
            <button
              type="button"
              onClick={() => setDetailItem(tonight)}
              className="pressable flex w-full flex-col text-left"
            >
              <div className="relative h-44 w-full overflow-hidden">
                <CompanionRecipePhoto
                  recipeId={tonight.recipeId}
                  hasImage={tonight.hasImage}
                  alt={tonight.recipeName}
                  className="h-full w-full"
                />
                {tonight.completed && (
                  <span className="absolute top-2.5 right-2.5 rounded-full bg-[#46A758] px-2.5 py-1 text-xs font-extrabold text-white shadow-sm">
                    ✓ Made It
                  </span>
                )}
              </div>
              <div className="px-4 pt-3 pb-1">
                <h2 className="font-display text-xl font-bold leading-snug text-ink">{tonight.recipeName}</h2>
                {metaChips(tonight).length > 0 && (
                  <p className="mt-0.5 text-xs font-bold text-ink-soft">{metaChips(tonight).join(' · ')}</p>
                )}
              </div>
            </button>
            <div className="flex gap-2 p-3">
              <button
                type="button"
                onClick={() => toggleMade(tonight)}
                className={`pressable min-h-11 flex-1 rounded-xl text-sm font-extrabold ${
                  tonight.completed
                    ? 'border border-[#46A758] bg-[#46A758]/15 text-[#2d7a3d]'
                    : 'bg-[#46A758] text-white'
                }`}
              >
                {tonight.completed ? 'Made ✓ · Undo' : 'Made It ✓'}
              </button>
              <GhostButton className="flex-1" onClick={() => setMoveItem(tonight)}>
                Skip / Move →
              </GhostButton>
            </div>
          </Card>
        ))
      )}

      <div className="px-1 pt-1">
        <span className="text-xs font-extrabold uppercase tracking-wide text-ink-faint">
          Upcoming (14 days)
        </span>
      </div>

      {upcoming.length === 0 ? (
        <Card>
          <EmptyNote>No upcoming dinners scheduled</EmptyNote>
        </Card>
      ) : (
        <div className="flex flex-col gap-2">
          {upcoming.map((item) => (
            <button
              key={`${item.mealPlanId}-${item.date}`}
              type="button"
              onClick={() => setDetailItem(item)}
              className="pressable flex items-center gap-3 rounded-card bg-card p-2.5 text-left shadow-card"
            >
              <CompanionRecipePhoto
                recipeId={item.recipeId}
                hasImage={item.hasImage}
                alt={item.recipeName}
                className="h-12 w-12 shrink-0 rounded-xl"
              />
              <div className="min-w-0 flex-1">
                <span className="block text-xs font-bold text-ink-faint">
                  {relativeDayLabel(item.date, todayIso)}
                </span>
                <span className="block truncate text-base font-extrabold text-ink">{item.recipeName}</span>
              </div>
              {item.completed && (
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#46A758] text-xs font-extrabold text-white">
                  ✓
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {syncedDetail && (
        <MobileDinnerDetailModal
          item={syncedDetail}
          todayIso={todayIso}
          onClose={() => setDetailItem(null)}
          onToggleMade={toggleMade}
          onMove={(it) => {
            setDetailItem(null)
            setMoveItem(it)
          }}
        />
      )}

      {moveItem && <MobileSkipMoveModal item={moveItem} onClose={() => setMoveItem(null)} />}
      {historyOpen && <MobileHistoryModal onClose={() => setHistoryOpen(false)} />}
    </div>
  )
}

function MobileDinnerDetailModal({
  item,
  todayIso,
  onClose,
  onToggleMade,
  onMove
}: {
  item: MealieDinnerItemDto
  todayIso: string
  onClose: () => void
  onToggleMade: (item: MealieDinnerItemDto) => void
  onMove: (item: MealieDinnerItemDto) => void
}) {
  const chips = metaChips(item)
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center" onClick={onClose}>
      <div
        className="flex max-h-[88vh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-card bg-card p-4 shadow-float"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-44 w-full overflow-hidden rounded-xl border border-line bg-paper-deep/50">
          <CompanionRecipePhoto
            recipeId={item.recipeId}
            hasImage={item.hasImage}
            alt={item.recipeName}
            className="h-full w-full"
          />
        </div>
        <div>
          <span className="text-xs font-extrabold uppercase tracking-wide text-ink-faint">
            {relativeDayLabel(item.date, todayIso)} · {shortDateLabel(item.date)}
          </span>
          <h3 className="font-display text-xl font-bold text-ink">{item.recipeName}</h3>
          {chips.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {chips.map((c, idx) => (
                <span key={idx} className="rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-extrabold text-ink-soft">
                  {c}
                </span>
              ))}
            </div>
          )}
          {item.text && (
            <p className="mt-2 whitespace-pre-wrap rounded-xl bg-paper-deep/50 p-3 text-sm font-semibold text-ink-soft">
              {item.text}
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onToggleMade(item)}
            className={`pressable min-h-11 flex-1 rounded-xl text-sm font-extrabold ${
              item.completed
                ? 'border border-[#46A758] bg-[#46A758]/15 text-[#2d7a3d]'
                : 'bg-[#46A758] text-white'
            }`}
          >
            {item.completed ? 'Made ✓ · Undo' : 'Made It ✓'}
          </button>
          <GhostButton className="flex-1" onClick={() => onMove(item)}>
            Skip / Move →
          </GhostButton>
        </div>
        <div className="flex gap-2">
          <GhostButton className="flex-1" onClick={onClose}>
            Close
          </GhostButton>
          {item.recipeUrl && (
            <a
              href={item.recipeUrl}
              target="_blank"
              rel="noreferrer"
              className="pressable flex min-h-11 flex-1 items-center justify-center rounded-xl bg-ember px-4 text-sm font-extrabold text-white shadow-sm"
            >
              Open in Mealie
            </a>
          )}
        </div>
      </div>
    </div>
  )
}

function MobileSkipMoveModal({ item, onClose }: { item: MealieDinnerItemDto; onClose: () => void }) {
  const mutations = useMealieDinnerMutations()
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const { data: preview, isPending, error: previewErr } = useQuery({
    queryKey: ['mealieDinner', 'previewMove', item.mealPlanId, item.date],
    queryFn: () =>
      rpc('meals:previewMove', {
        mealPlanId: item.mealPlanId,
        currentDate: item.date,
        horizonDays: 30
      })
  })

  useEffect(() => {
    if (preview?.proposedDate) setSelectedDate(preview.proposedDate)
  }, [preview?.proposedDate])

  const confirm = (): void => {
    if (!selectedDate) return
    setError(null)
    mutations.executeMove.mutate(
      {
        mealPlanId: item.mealPlanId,
        expectedCurrentDate: item.date,
        targetDate: selectedDate
      },
      {
        onSuccess: onClose,
        onError: (err) => setError(err instanceof Error ? err.message : 'Move failed')
      }
    )
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center" onClick={onClose}>
      <div
        className="flex max-h-[88vh] w-full max-w-md flex-col gap-3 overflow-y-auto rounded-card bg-card p-5 shadow-float"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="font-display text-xl font-semibold">Skip / Move Dinner</h3>
        <p className="text-sm font-semibold text-ink-soft">
          Moving <span className="font-extrabold text-ink">{item.recipeName}</span> from {shortDateLabel(item.date)}.
        </p>

        {isPending ? (
          <EmptyNote>Finding open dinner dates…</EmptyNote>
        ) : previewErr ? (
          <p className="text-sm font-bold text-ember-deep">
            {previewErr instanceof Error ? previewErr.message : 'Unable to check open dates'}
          </p>
        ) : preview && preview.openDates.length === 0 ? (
          <p className="text-sm font-semibold text-ink-soft">{preview.message}</p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {preview?.openDates.map((opt) => (
              <button
                key={opt.date}
                type="button"
                onClick={() => setSelectedDate(opt.date)}
                className={`pressable flex min-h-12 flex-col items-start justify-center rounded-xl border-2 px-3 py-1.5 text-left ${
                  selectedDate === opt.date ? 'border-ember bg-ember/10 text-ink' : 'border-line bg-paper text-ink-soft'
                }`}
              >
                <span className="text-sm font-extrabold">{shortDateLabel(opt.date)}</span>
                <span className="text-[11px] font-bold text-ink-faint">+{opt.daysForward}d</span>
              </button>
            ))}
          </div>
        )}

        {error && <p className="text-sm font-bold text-ember-deep">{error}</p>}

        <div className="flex gap-2">
          <GhostButton className="flex-1" onClick={onClose}>
            Cancel
          </GhostButton>
          <PrimaryButton className="flex-1" disabled={!selectedDate || mutations.executeMove.isPending} onClick={confirm}>
            {mutations.executeMove.isPending ? 'Moving…' : 'Move Dinner'}
          </PrimaryButton>
        </div>
      </div>
    </div>
  )
}

function MobileHistoryModal({ onClose }: { onClose: () => void }) {
  const { data: items = [], isPending } = useMealieDinnerHistory(true, 40)
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center" onClick={onClose}>
      <div
        className="flex max-h-[84vh] w-full max-w-md flex-col gap-3 rounded-card bg-card p-5 shadow-float"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="font-display text-xl font-semibold">Dinner History</h3>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {isPending ? (
            <EmptyNote>Loading…</EmptyNote>
          ) : items.length === 0 ? (
            <EmptyNote>No activity yet</EmptyNote>
          ) : (
            <div className="flex flex-col gap-2">
              {items.map((ev) => (
                <div key={ev.id} className="flex items-start gap-2.5 rounded-xl bg-paper-deep/45 p-2.5">
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-extrabold text-white ${
                      ev.kind === 'made' ? 'bg-[#46A758]' : ev.status === 'failed' ? 'bg-ember-deep' : 'bg-[#0091FF]'
                    }`}
                  >
                    {ev.kind === 'made' ? '✓' : '→'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-extrabold text-ink">{ev.recipeName}</p>
                    <p className="text-xs font-semibold text-ink-soft">
                      {ev.kind === 'made'
                        ? `Made on ${shortDateLabel(ev.date)}`
                        : `Moved ${shortDateLabel(ev.date)} → ${ev.newDate ? shortDateLabel(ev.newDate) : '?'}`}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <PrimaryButton onClick={onClose}>Close</PrimaryButton>
      </div>
    </div>
  )
}

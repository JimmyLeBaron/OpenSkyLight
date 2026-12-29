import { useState } from 'react'
import { DateTime } from 'luxon'
import type { GoalDto, PersonDto } from '@shared/types'
import {
  daysInYearMonth,
  formatShortDate,
  shiftYearMonth,
  weekdayOfFirstOfMonth
} from '@shared/goals'
import { useGoalMutations, useGoals, usePeople, useSettings } from '../../api/hooks'
import { ZONE } from '../../stores/uiStore'
import { BigButton, IconButton } from '../../components/ui'
import { OskInput } from '../../components/Osk'
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PencilIcon,
  PlusIcon,
  TargetIcon,
  XIcon
} from '../../components/icons'
import { textOn } from '../../lib/format'
import { GoalCircleGrid } from './GoalCircleGrid'
import { GoalEditorDialog } from './GoalEditorDialog'

function currentMonthIso(): string {
  return DateTime.now().setZone(ZONE).toFormat('yyyy-MM')
}

function todayIso(): string {
  return DateTime.now().setZone(ZONE).toISODate()!
}

function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)))
}

function OwnerBadges({ goal, peopleById }: { goal: GoalDto; peopleById: ReadonlyMap<string, PersonDto> }) {
  if (goal.personIds.length === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-extrabold text-ink-soft">
        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: goal.color }} />
        Family
      </span>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-1">
      {goal.personIds.map((pid) => {
        const p = peopleById.get(pid)
        if (!p) return null
        return (
          <span
            key={pid}
            className="inline-flex items-center gap-1.5 rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-extrabold text-ink-soft"
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
            {p.name}
          </span>
        )
      })}
    </div>
  )
}

function TargetDateChip({ targetDate, today }: { targetDate: string | null; today: string }) {
  if (!targetDate) return null
  const overdue = targetDate < today
  return (
    <span
      className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold ${
        overdue
          ? 'bg-ember-soft/60 text-ember-deep'
          : 'bg-paper-deep text-ink-soft'
      }`}
    >
      Due {formatShortDate(targetDate)}
    </span>
  )
}

function StreakGoalBody({
  goal,
  month,
  today,
  weekStartsOn
}: {
  goal: GoalDto
  month: string
  today: string
  weekStartsOn: 0 | 1
}) {
  const mut = useGoalMutations()
  const dim = daysInYearMonth(month)
  const leadingBlanks = (weekdayOfFirstOfMonth(month) - weekStartsOn + 7) % 7
  const weekdayLabels =
    weekStartsOn === 1 ? ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']
  const loggedSet = new Set(goal.monthDates)
  const inkOnColor = textOn(goal.color)

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5 text-sm font-extrabold">
        <span
          className="rounded-full px-3 py-1 tabular-nums"
          style={{
            backgroundColor: goal.streak > 0 ? goal.color : '#a89f8d',
            color: goal.streak > 0 ? inkOnColor : '#ffffff'
          }}
        >
          {goal.streak}-day streak
        </span>
        <span className="rounded-full bg-paper-deep px-3 py-1 tabular-nums text-ink-soft">
          Best {goal.longestStreak}d
        </span>
        <span className="rounded-full bg-paper-deep px-3 py-1 tabular-nums text-ink-soft">
          {goal.monthDates.length}/{dim}
        </span>
      </div>

      <div className="rounded-2xl border border-line/60 bg-paper-deep/25 p-3">
        <div className="mb-2 grid grid-cols-7 gap-1 border-b border-line/60 pb-1.5 text-center">
          {weekdayLabels.map((lbl, i) => (
            <span key={`wd-${i}`} className="text-[11px] font-extrabold tracking-wide text-ink-faint uppercase">
              {lbl}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {Array.from({ length: leadingBlanks }).map((_, i) => (
            <span key={`blank-${i}`} />
          ))}
          {Array.from({ length: dim }).map((_, idx) => {
            const day = idx + 1
            const dateIso = `${month}-${String(day).padStart(2, '0')}`
            const done = loggedSet.has(dateIso)
            const isToday = dateIso === today
            const isFuture = dateIso > today
            return (
              <button
                key={dateIso}
                type="button"
                disabled={isFuture}
                onClick={() => mut.toggleStreakDate.mutate({ goalId: goal.id, date: dateIso })}
                aria-label={`${goal.title} ${dateIso}${done ? ' completed' : ''}`}
                aria-pressed={done}
                className={`pressable mx-auto flex h-9 w-9 items-center justify-center rounded-full text-xs font-extrabold transition-colors ${
                  isFuture
                    ? 'cursor-not-allowed border border-line/50 bg-paper-deep/20 text-ink-faint/40'
                    : done
                      ? 'shadow-xs'
                      : 'border-2 border-line bg-card/60 text-ink-soft'
                } ${isToday ? 'ring-2 ring-ember ring-offset-2 ring-offset-card' : ''}`}
                style={!isFuture && done ? { backgroundColor: goal.color, color: inkOnColor } : undefined}
              >
                {day}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function PeriodicGoalBody({ goal }: { goal: GoalDto }) {
  const mut = useGoalMutations()
  const [showHistory, setShowHistory] = useState(false)
  const bonus = Math.max(0, goal.periodCompleted - goal.periodTarget)

  return (
    <div className="flex flex-1 flex-col justify-between gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="rounded-full bg-paper-deep px-3 py-1 text-xs font-extrabold text-ink-soft">
          {goal.periodKind === 'week' ? 'Weekly' : 'Monthly'} · {goal.currentPeriodLabel}
        </span>
        <div className="flex items-baseline gap-1.5">
          <span className="font-display text-2xl font-semibold tabular-nums" style={{ color: goal.color }}>
            {goal.periodCompleted}
          </span>
          <span className="text-base font-bold text-ink-faint">/ {goal.periodTarget}</span>
          {bonus > 0 && (
            <span className="rounded-full bg-amber-400/25 px-2.5 py-0.5 text-xs font-extrabold text-amber-700 dark:text-amber-300">
              +{bonus} bonus
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-1 items-center justify-center rounded-2xl border border-line/60 bg-paper-deep/25 px-4 py-4">
        <GoalCircleGrid target={goal.periodTarget} completed={goal.periodCompleted} color={goal.color} centered />
      </div>

      <div className="flex items-center gap-2">
        <BigButton
          variant="ghost"
          className="flex-1"
          disabled={goal.periodCompleted <= 0 || mut.adjustPeriodCount.isPending}
          onClick={() => mut.adjustPeriodCount.mutate({ goalId: goal.id, delta: -1 })}
        >
          Undo
        </BigButton>
        <BigButton
          className="flex-[2]"
          disabled={mut.adjustPeriodCount.isPending}
          onClick={() => mut.adjustPeriodCount.mutate({ goalId: goal.id, delta: 1 })}
        >
          +1
        </BigButton>
      </div>

      {goal.periodHistory.length > 0 && (
        <div className="border-t border-line/60 pt-2">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="pressable text-xs font-extrabold text-ink-soft hover:text-ink"
          >
            {showHistory ? 'Hide past periods' : `Past periods (${goal.periodHistory.length})`}
          </button>
          {showHistory && (
            <div className="mt-2 flex flex-col gap-1.5">
              {goal.periodHistory.map((h) => {
                const met = h.completedCount >= h.targetCount
                return (
                  <div
                    key={h.periodKey}
                    className="flex items-center justify-between gap-2 rounded-xl bg-paper-deep/35 px-3 py-1.5 text-xs font-bold"
                  >
                    <span className="truncate text-ink-soft">{h.label}</span>
                    <span className={`tabular-nums ${met ? 'text-ink' : 'text-ink-faint'}`}>
                      {h.completedCount} / {h.targetCount}
                      {met ? ' ✓' : ''}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function NumericGoalBody({ goal }: { goal: GoalDto }) {
  const mut = useGoalMutations()
  const [editingSet, setEditingSet] = useState(false)
  const [setDraft, setSetDraft] = useState(String(goal.currentValue))
  const target = Math.max(0.01, goal.targetValue ?? 10)
  const pct = Math.min(100, Math.round((goal.currentValue / target) * 100))
  const reached = goal.currentValue >= target
  const step = goal.stepValue || 1

  return (
    <div className="flex flex-1 flex-col justify-between gap-3">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1.5">
            <span className="font-display text-3xl font-semibold tabular-nums" style={{ color: goal.color }}>
              {formatNum(goal.currentValue)}
            </span>
            <span className="text-lg font-bold tabular-nums text-ink-faint">
              / {formatNum(target)}
              {goal.unit ? ` ${goal.unit}` : ''}
            </span>
          </div>
          <span className="rounded-full bg-paper-deep px-2.5 py-0.5 text-sm font-extrabold tabular-nums text-ink-soft">
            {pct}%
          </span>
        </div>

        <div className="mt-3 h-4 overflow-hidden rounded-full bg-paper-deep">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{ width: `${pct}%`, backgroundColor: goal.color }}
          />
        </div>
      </div>

      {editingSet ? (
        <div className="flex items-center gap-2 rounded-2xl bg-paper-deep/35 p-2.5">
          <OskInput value={setDraft} onChange={setSetDraft} className="min-h-10 flex-1 text-base" />
          <BigButton
            variant="ghost"
            onClick={() => setEditingSet(false)}
          >
            Cancel
          </BigButton>
          <BigButton
            onClick={() => {
              const val = Number(setDraft)
              if (!Number.isNaN(val)) {
                mut.adjustNumeric.mutate({ goalId: goal.id, setValue: Math.max(0, val) })
              }
              setEditingSet(false)
            }}
          >
            Set
          </BigButton>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <BigButton
            variant="ghost"
            className="flex-1"
            disabled={goal.currentValue <= 0 || mut.adjustNumeric.isPending}
            onClick={() => mut.adjustNumeric.mutate({ goalId: goal.id, delta: -step })}
          >
            −{formatNum(step)}
          </BigButton>
          <BigButton
            variant="ghost"
            onClick={() => {
              setSetDraft(String(goal.currentValue))
              setEditingSet(true)
            }}
          >
            Set
          </BigButton>
          <BigButton
            className="flex-[1.5]"
            disabled={mut.adjustNumeric.isPending}
            onClick={() => mut.adjustNumeric.mutate({ goalId: goal.id, delta: step })}
          >
            +{formatNum(step)}
          </BigButton>
        </div>
      )}

      {reached && (
        <button
          type="button"
          onClick={() => mut.update.mutate({ id: goal.id, completed: true, archived: true })}
          className="pressable rounded-xl border border-line bg-paper-deep/45 px-3 py-2 text-sm font-extrabold text-ink hover:bg-paper-deep"
        >
          Goal reached! Archive
        </button>
      )}
    </div>
  )
}

function MilestonesGoalBody({ goal }: { goal: GoalDto }) {
  const mut = useGoalMutations()
  const [draft, setDraft] = useState('')
  const total = goal.milestones.length
  const doneCount = goal.milestones.filter((m) => m.completed).length
  const pct = total > 0 ? Math.round((doneCount / total) * 100) : 0
  const allDone = total > 0 && doneCount === total
  const inkOnColor = textOn(goal.color)

  const handleAdd = (): void => {
    const trimmed = draft.trim()
    if (!trimmed) return
    mut.addMilestone.mutate({ goalId: goal.id, title: trimmed }, { onSuccess: () => setDraft('') })
  }

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div>
        <div className="flex items-center justify-between text-sm font-extrabold text-ink-soft">
          <span className="tabular-nums">
            {doneCount} / {total} completed
          </span>
          <span className="tabular-nums">{pct}%</span>
        </div>
        <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-paper-deep">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{ width: `${pct}%`, backgroundColor: goal.color }}
          />
        </div>
      </div>

      <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-0.5">
        {goal.milestones.length === 0 ? (
          <p className="rounded-xl bg-paper-deep/30 px-3 py-3 text-center text-sm font-semibold text-ink-faint">
            Add your first step below
          </p>
        ) : (
          goal.milestones.map((ms) => (
            <div
              key={ms.id}
              className="flex items-center gap-2.5 rounded-xl bg-paper-deep/35 px-2.5 py-2"
            >
              <button
                type="button"
                onClick={() => mut.toggleMilestone.mutate({ milestoneId: ms.id })}
                className="pressable flex min-w-0 flex-1 items-center gap-2.5 text-left"
              >
                <span
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition-colors"
                  style={{
                    borderColor: goal.color,
                    backgroundColor: ms.completed ? goal.color : 'transparent'
                  }}
                >
                  {ms.completed && <CheckIcon size={13} style={{ color: inkOnColor }} />}
                </span>
                <span
                  className={`min-w-0 flex-1 text-sm font-bold ${
                    ms.completed ? 'text-ink-faint line-through' : 'text-ink'
                  }`}
                >
                  {ms.title}
                </span>
              </button>
              <button
                type="button"
                onClick={() => mut.deleteMilestone.mutate({ milestoneId: ms.id })}
                aria-label={`Delete step ${ms.title}`}
                className="pressable flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink-faint hover:bg-card"
              >
                <XIcon size={14} />
              </button>
            </div>
          ))
        )}
      </div>

      <div className="flex items-center gap-2">
        <OskInput value={draft} onChange={setDraft} placeholder="Add a step…" className="min-h-10 flex-1 text-sm" />
        <button
          type="button"
          disabled={!draft.trim() || mut.addMilestone.isPending}
          onClick={handleAdd}
          className="pressable flex h-10 shrink-0 items-center gap-1 rounded-xl bg-paper-deep px-3 text-sm font-extrabold text-ink disabled:opacity-40"
        >
          <PlusIcon size={16} /> Add
        </button>
      </div>

      {allDone && (
        <button
          type="button"
          onClick={() => mut.update.mutate({ id: goal.id, completed: true, archived: true })}
          className="pressable rounded-xl border border-line bg-paper-deep/45 px-3 py-2 text-sm font-extrabold text-ink hover:bg-paper-deep"
        >
          All done! Archive
        </button>
      )}
    </div>
  )
}

export function GoalsView() {
  const thisMonth = currentMonthIso()
  const today = todayIso()
  const [month, setMonth] = useState(thisMonth)
  const [filter, setFilter] = useState<string>('all') // 'all' | 'family' | personId
  const [showArchived, setShowArchived] = useState(false)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editingGoal, setEditingGoal] = useState<GoalDto | null>(null)

  const { data: settings } = useSettings()
  const { data: people = [] } = usePeople()
  const { data: allGoals = [], isPending } = useGoals({ month, includeArchived: true })
  const mut = useGoalMutations()

  const weekStartsOn = settings?.weekStartsOn ?? 0
  const peopleById = new Map(people.map((p) => [p.id, p]))
  const monthLabel = DateTime.fromFormat(month, 'yyyy-MM', { zone: ZONE }).toFormat('LLLL yyyy')

  const matchesFilter = (g: GoalDto): boolean => {
    if (filter === 'all') return true
    if (filter === 'family') return g.personIds.length === 0
    return g.personIds.includes(filter)
  }

  const activeGoals = allGoals.filter((g) => !g.archivedAt && matchesFilter(g))
  const archivedGoals = allGoals.filter((g) => Boolean(g.archivedAt) && matchesFilter(g))
  const hasStreakGoals = activeGoals.some((g) => g.trackingKind === 'streak')

  const openCreate = (): void => {
    setEditingGoal(null)
    setEditorOpen(true)
  }

  const openEdit = (g: GoalDto): void => {
    setEditingGoal(g)
    setEditorOpen(true)
  }

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto px-6 pb-6">
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`pressable rounded-full px-4 py-2 text-sm font-extrabold transition-colors ${
              filter === 'all' ? 'bg-ink text-card' : 'bg-paper-deep/70 text-ink-soft'
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setFilter('family')}
            className={`pressable rounded-full px-4 py-2 text-sm font-extrabold transition-colors ${
              filter === 'family' ? 'bg-ink text-card' : 'bg-paper-deep/70 text-ink-soft'
            }`}
          >
            Family
          </button>
          {people.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setFilter(p.id)}
              className={`pressable flex items-center gap-1.5 rounded-full px-3.5 py-2 text-sm font-extrabold transition-colors ${
                filter === p.id ? 'bg-ink text-card' : 'bg-paper-deep/70 text-ink-soft'
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: p.color }} />
              {p.name}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasStreakGoals && (
            <div className="flex items-center gap-0.5 rounded-2xl bg-paper-deep/70 p-1">
              <IconButton label="Previous month" onClick={() => setMonth((m) => shiftYearMonth(m, -1))}>
                <ChevronLeftIcon />
              </IconButton>
              <span className="min-w-32 text-center text-sm font-extrabold text-ink">{monthLabel}</span>
              <IconButton label="Next month" onClick={() => setMonth((m) => shiftYearMonth(m, 1))}>
                <ChevronRightIcon />
              </IconButton>
            </div>
          )}

          {archivedGoals.length > 0 && (
            <BigButton variant="ghost" onClick={() => setShowArchived((v) => !v)}>
              {showArchived ? 'Hide Archived' : `Archived (${archivedGoals.length})`}
            </BigButton>
          )}

          <BigButton onClick={openCreate}>
            <span className="flex items-center gap-1.5">
              <PlusIcon size={18} /> New Goal
            </span>
          </BigButton>
        </div>
      </div>

      {/* Active Goals Grid */}
      {isPending ? (
        <div className="flex flex-1 items-center justify-center p-12 text-lg font-bold text-ink-faint">
          Loading goals…
        </div>
      ) : activeGoals.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 rounded-card bg-card p-12 text-center shadow-card">
          <div className="flex h-16 w-16 items-center justify-center rounded-3xl bg-paper-deep/70 text-ink-soft">
            <TargetIcon size={34} />
          </div>
          <div>
            <h2 className="font-display text-2xl font-semibold text-ink">
              {allGoals.length === 0 ? 'Set your first goal' : 'No active goals here'}
            </h2>
            <p className="mt-1 max-w-md text-base font-semibold text-ink-soft">
              Track daily streaks, weekly or monthly circle grids, numeric targets, or milestone checklists for your
              whole family or individuals.
            </p>
          </div>
          <BigButton onClick={openCreate}>
            <span className="flex items-center gap-1.5">
              <PlusIcon size={18} /> Create Goal
            </span>
          </BigButton>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {activeGoals.map((goal) => (
            <article
              key={goal.id}
              className="flex flex-col gap-3 rounded-card bg-card p-5 shadow-card"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                    <OwnerBadges goal={goal} peopleById={peopleById} />
                    <TargetDateChip targetDate={goal.targetDate} today={today} />
                  </div>
                  <h3 className="truncate font-display text-xl font-semibold text-ink">{goal.title}</h3>
                  {goal.description && (
                    <p className="mt-0.5 line-clamp-2 text-sm font-semibold text-ink-faint">{goal.description}</p>
                  )}
                </div>
                <IconButton label={`Edit ${goal.title}`} onClick={() => openEdit(goal)} className="shrink-0">
                  <PencilIcon size={18} />
                </IconButton>
              </div>

              {goal.trackingKind === 'streak' && (
                <StreakGoalBody goal={goal} month={month} today={today} weekStartsOn={weekStartsOn} />
              )}
              {goal.trackingKind === 'periodic' && <PeriodicGoalBody goal={goal} />}
              {goal.trackingKind === 'numeric' && <NumericGoalBody goal={goal} />}
              {goal.trackingKind === 'milestones' && <MilestonesGoalBody goal={goal} />}
            </article>
          ))}
        </div>
      )}

      {/* Collapsible Completed / Archived Drawer */}
      {showArchived && archivedGoals.length > 0 && (
        <section className="rounded-card bg-card p-5 shadow-card">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold text-ink-soft">Completed &amp; Archived</h2>
            <span className="rounded-full bg-paper-deep px-3 py-0.5 text-xs font-extrabold text-ink-faint">
              {archivedGoals.length}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {archivedGoals.map((g) => (
              <div
                key={g.id}
                className="flex items-center justify-between gap-3 rounded-2xl bg-paper-deep/35 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: g.color }} />
                    <span className="truncate text-base font-bold text-ink">{g.title}</span>
                  </div>
                  <div className="mt-0.5 text-xs font-semibold text-ink-faint capitalize">
                    {g.trackingKind}
                    {g.completedAt ? ' · Completed' : ' · Archived'}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => mut.update.mutate({ id: g.id, archived: false })}
                    className="pressable rounded-lg border border-line bg-card px-2.5 py-1 text-xs font-extrabold text-ink-soft"
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    onClick={() => mut.remove.mutate({ id: g.id })}
                    className="pressable rounded-lg px-2 py-1 text-xs font-extrabold text-ember-deep hover:bg-paper-deep"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <GoalEditorDialog
        open={editorOpen}
        goal={editingGoal}
        onClose={() => {
          setEditorOpen(false)
          setEditingGoal(null)
        }}
      />
    </div>
  )
}

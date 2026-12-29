import { useState } from 'react'
import { DateTime } from 'luxon'
import {
  PERSON_COLORS,
  type GoalDto,
  type GoalPeriodKind,
  type GoalTrackingKind,
  type PersonDto
} from '@shared/types'
import {
  daysInYearMonth,
  formatShortDate,
  shiftYearMonth,
  weekdayOfFirstOfMonth
} from '@shared/goals'
import { useGoalMutations, useGoals, usePeople } from '../api/hooks'
import {
  Card,
  CheckCircle,
  EmptyNote,
  GhostButton,
  PrimaryButton,
  SectionLabel,
  TextInput,
  textOn
} from '../components/ui'

function formatNum(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)))
}

function GoalOwnerRow({ goal, peopleById }: { goal: GoalDto; peopleById: ReadonlyMap<string, PersonDto> }) {
  if (goal.personIds.length === 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-paper-deep px-2 py-0.5 text-[11px] font-extrabold text-ink-soft">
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
            className="inline-flex items-center gap-1 rounded-full bg-paper-deep px-2 py-0.5 text-[11px] font-extrabold text-ink-soft"
          >
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
            {p.name}
          </span>
        )
      })}
    </div>
  )
}

function GoalForm({
  goal,
  people,
  onDone
}: {
  goal: GoalDto | null
  people: PersonDto[]
  onDone: () => void
}) {
  const mut = useGoalMutations()
  const isEdit = goal !== null
  const [title, setTitle] = useState(goal?.title ?? '')
  const [description, setDescription] = useState(goal?.description ?? '')
  const [kind, setKind] = useState<GoalTrackingKind>(goal?.trackingKind ?? 'streak')
  const [personIds, setPersonIds] = useState<string[]>(goal?.personIds ?? [])
  const [color, setColor] = useState<string>(goal?.color ?? PERSON_COLORS[4])
  const [periodKind, setPeriodKind] = useState<GoalPeriodKind>(goal?.periodKind ?? 'month')
  const [target, setTarget] = useState(
    String(goal?.trackingKind === 'periodic' ? goal.periodTarget : goal?.targetValue ?? (kind === 'periodic' ? 4 : 20))
  )
  const [unit, setUnit] = useState(goal?.unit ?? '')
  const [step, setStep] = useState(String(goal?.stepValue ?? 1))
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? '')
  const [pinned, setPinned] = useState(goal?.pinned ?? true)
  const [msDraft, setMsDraft] = useState('')
  const [msTitles, setMsTitles] = useState<string[]>([])

  const singlePerson = personIds.length === 1 ? people.find((p) => p.id === personIds[0]) : undefined
  const togglePerson = (id: string) =>
    setPersonIds((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]))

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = title.trim()
    if (!trimmed) return
    const dateVal = /^\d{4}-\d{2}-\d{2}$/.test(targetDate.trim()) ? targetDate.trim() : null

    if (isEdit && goal) {
      mut.update.mutate(
        {
          id: goal.id,
          title: trimmed,
          description: description.trim() || null,
          personIds,
          color: singlePerson ? singlePerson.color : color,
          ...(goal.trackingKind === 'periodic'
            ? { periodKind, targetValue: Math.max(1, Math.min(200, Math.round(Number(target) || 4))) }
            : {}),
          ...(goal.trackingKind === 'numeric'
            ? {
                targetValue: Math.max(0.01, Number(target) || 10),
                unit: unit.trim() || null,
                stepValue: Math.max(0.01, Number(step) || 1),
                targetDate: dateVal
              }
            : {}),
          ...(goal.trackingKind === 'milestones' ? { targetDate: dateVal } : {}),
          pinned
        },
        { onSuccess: onDone }
      )
      return
    }

    mut.create.mutate(
      {
        title: trimmed,
        description: description.trim() || null,
        trackingKind: kind,
        personIds,
        color: singlePerson ? singlePerson.color : color,
        ...(kind === 'periodic'
          ? { periodKind, targetValue: Math.max(1, Math.min(200, Math.round(Number(target) || 4))) }
          : {}),
        ...(kind === 'numeric'
          ? {
              targetValue: Math.max(0.01, Number(target) || 10),
              unit: unit.trim() || null,
              stepValue: Math.max(0.01, Number(step) || 1),
              targetDate: dateVal
            }
          : {}),
        ...(kind === 'milestones'
          ? { targetDate: dateVal, milestoneTitles: msTitles.length > 0 ? msTitles : undefined }
          : {}),
        pinned
      },
      { onSuccess: onDone }
    )
  }

  return (
    <Card>
      <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold">{isEdit ? 'Edit Goal' : 'New Goal'}</h2>
          <button type="button" onClick={onDone} className="pressable text-sm font-extrabold text-ink-soft">
            Cancel
          </button>
        </div>

        <TextInput value={title} onChange={setTitle} placeholder="Goal title (e.g. Daily walk)" />
        <TextInput value={description} onChange={setDescription} placeholder="Optional note" />

        {!isEdit && (
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ['streak', 'Daily Streak'],
                ['periodic', 'Circle Grid'],
                ['numeric', 'Numeric'],
                ['milestones', 'Milestones']
              ] as [GoalTrackingKind, string][]
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setKind(k)
                  if (k === 'periodic') setTarget('4')
                  if (k === 'numeric') setTarget('20')
                }}
                className={`pressable rounded-xl border px-3 py-2 text-xs font-extrabold ${
                  kind === k ? 'border-ember bg-ember-soft/40 text-ink' : 'border-line bg-paper text-ink-soft'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}

        <div>
          <SectionLabel>Assigned to</SectionLabel>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setPersonIds([])}
              className={`pressable rounded-full border px-3 py-1 text-xs font-extrabold ${
                personIds.length === 0 ? 'border-ink bg-ink text-card' : 'border-line bg-paper text-ink-soft'
              }`}
            >
              Family
            </button>
            {people.map((p) => {
              const active = personIds.includes(p.id)
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => togglePerson(p.id)}
                  className={`pressable flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-extrabold ${
                    active ? 'border-ink bg-ink text-card' : 'border-line bg-paper text-ink-soft'
                  }`}
                >
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: p.color }} />
                  {p.name}
                </button>
              )
            })}
          </div>
        </div>

        {!singlePerson && (
          <div className="flex flex-wrap gap-1.5">
            {PERSON_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setColor(c)}
                className={`h-7 w-7 rounded-full ${color === c ? 'ring-2 ring-ink ring-offset-1' : ''}`}
                style={{ backgroundColor: c }}
                aria-label={`Color ${c}`}
              />
            ))}
          </div>
        )}

        {kind === 'periodic' && (
          <div className="grid grid-cols-2 gap-2">
            <div className="flex overflow-hidden rounded-xl border border-line bg-paper">
              {(['week', 'month'] as GoalPeriodKind[]).map((pk) => (
                <button
                  key={pk}
                  type="button"
                  onClick={() => setPeriodKind(pk)}
                  className={`flex-1 py-2 text-xs font-extrabold capitalize ${
                    periodKind === pk ? 'bg-ink text-card' : 'text-ink-soft'
                  }`}
                >
                  {pk}
                </button>
              ))}
            </div>
            <TextInput value={target} onChange={setTarget} placeholder="Times" inputMode="numeric" />
          </div>
        )}

        {kind === 'numeric' && (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-3 gap-2">
              <TextInput value={target} onChange={setTarget} placeholder="Target" inputMode="numeric" />
              <TextInput value={unit} onChange={setUnit} placeholder="Unit" />
              <TextInput value={step} onChange={setStep} placeholder="Step" inputMode="numeric" />
            </div>
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="min-h-11 rounded-xl border border-line bg-paper px-3 text-sm font-semibold text-ink"
            />
          </div>
        )}

        {kind === 'milestones' && (
          <div className="flex flex-col gap-2">
            {!isEdit && (
              <>
                <div className="flex gap-2">
                  <TextInput value={msDraft} onChange={setMsDraft} placeholder="Initial step…" />
                  <GhostButton
                    onClick={() => {
                      const t = msDraft.trim()
                      if (!t) return
                      setMsTitles((p) => [...p, t])
                      setMsDraft('')
                    }}
                  >
                    +
                  </GhostButton>
                </div>
                {msTitles.map((mt, idx) => (
                  <div key={idx} className="flex items-center justify-between rounded-xl bg-paper px-3 py-1.5 text-sm font-bold">
                    <span className="truncate">{mt}</span>
                    <button
                      type="button"
                      onClick={() => setMsTitles((p) => p.filter((_, i) => i !== idx))}
                      className="text-xs font-extrabold text-ember-deep"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </>
            )}
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="min-h-11 rounded-xl border border-line bg-paper px-3 text-sm font-semibold text-ink"
            />
          </div>
        )}

        <label className="flex items-center justify-between rounded-xl bg-paper px-3 py-2">
          <span className="text-sm font-bold text-ink">Show on Home overview</span>
          <input
            type="checkbox"
            checked={pinned}
            onChange={(e) => setPinned(e.target.checked)}
            className="h-5 w-5 accent-ember"
          />
        </label>

        <div className="flex gap-2">
          {isEdit && goal && (
            <GhostButton
              onClick={() => mut.update.mutate({ id: goal.id, archived: !goal.archivedAt }, { onSuccess: onDone })}
            >
              {goal.archivedAt ? 'Restore' : 'Archive'}
            </GhostButton>
          )}
          <PrimaryButton type="submit" className="flex-1" disabled={!title.trim()}>
            {isEdit ? 'Save' : 'Create Goal'}
          </PrimaryButton>
        </div>
        {isEdit && goal && (
          <button
            type="button"
            onClick={() => mut.remove.mutate({ id: goal.id }, { onSuccess: onDone })}
            className="pressable text-center text-sm font-extrabold text-ember-deep"
          >
            Delete Goal
          </button>
        )}
      </form>
    </Card>
  )
}

export function GoalsPage() {
  const today = DateTime.now().toISODate()!
  const [month, setMonth] = useState(today.slice(0, 7))
  const [filter, setFilter] = useState<string>('all')
  const [showArchived, setShowArchived] = useState(false)
  const [formGoal, setFormGoal] = useState<GoalDto | 'new' | null>(null)
  const [expandedStreakId, setExpandedStreakId] = useState<string | null>(null)
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null)
  const [msDrafts, setMsDrafts] = useState<Record<string, string>>({})

  const { data: people = [] } = usePeople()
  const { data: allGoals = [], isPending } = useGoals({ month, includeArchived: true })
  const mut = useGoalMutations()
  const peopleById = new Map(people.map((p) => [p.id, p]))

  const matches = (g: GoalDto) =>
    filter === 'all' ? true : filter === 'family' ? g.personIds.length === 0 : g.personIds.includes(filter)

  const activeGoals = allGoals.filter((g) => !g.archivedAt && matches(g))
  const archivedGoals = allGoals.filter((g) => Boolean(g.archivedAt) && matches(g))
  const dim = daysInYearMonth(month)
  const leadingBlanks = weekdayOfFirstOfMonth(month)

  return (
    <div className="flex flex-col gap-3 pb-4">
      <div className="flex items-center justify-between gap-2">
        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`pressable shrink-0 rounded-full px-3 py-1.5 text-xs font-extrabold ${
              filter === 'all' ? 'bg-ink text-card' : 'bg-paper-deep text-ink-soft'
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setFilter('family')}
            className={`pressable shrink-0 rounded-full px-3 py-1.5 text-xs font-extrabold ${
              filter === 'family' ? 'bg-ink text-card' : 'bg-paper-deep text-ink-soft'
            }`}
          >
            Family
          </button>
          {people.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setFilter(p.id)}
              className={`pressable flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-extrabold ${
                filter === p.id ? 'bg-ink text-card' : 'bg-paper-deep text-ink-soft'
              }`}
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.color }} />
              {p.name}
            </button>
          ))}
        </div>
        <PrimaryButton className="shrink-0 px-3.5 text-sm whitespace-nowrap" onClick={() => setFormGoal(formGoal === 'new' ? null : 'new')}>
          {formGoal === 'new' ? 'Close' : '+ Goal'}
        </PrimaryButton>
      </div>

      {formGoal !== null && (
        <GoalForm
          goal={formGoal === 'new' ? null : formGoal}
          people={people}
          onDone={() => setFormGoal(null)}
        />
      )}

      {isPending ? (
        <EmptyNote>Loading goals…</EmptyNote>
      ) : activeGoals.length === 0 ? (
        <Card>
          <EmptyNote>{allGoals.length === 0 ? 'Tap "+ Goal" to create your first goal.' : 'No active goals here.'}</EmptyNote>
        </Card>
      ) : (
        activeGoals.map((goal) => {
          const inkOnColor = textOn(goal.color)
          const overdue = goal.targetDate && goal.targetDate < today

          return (
            <Card key={goal.id}>
              <div className="mb-2.5 flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="mb-1 flex flex-wrap items-center gap-1.5">
                    <GoalOwnerRow goal={goal} peopleById={peopleById} />
                    {goal.targetDate && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold ${
                          overdue ? 'bg-ember-soft/60 text-ember-deep' : 'bg-paper-deep text-ink-soft'
                        }`}
                      >
                        Due {formatShortDate(goal.targetDate)}
                      </span>
                    )}
                  </div>
                  <h3 className="truncate font-display text-lg font-semibold text-ink">{goal.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setFormGoal(goal)}
                  className="pressable shrink-0 text-xs font-extrabold text-ember"
                >
                  Edit
                </button>
              </div>

              {goal.trackingKind === 'streak' && (() => {
                const expanded = expandedStreakId === goal.id
                const logged = new Set(goal.monthDates)
                return (
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2 rounded-xl bg-paper-deep/35 p-2">
                      <CheckCircle
                        checked={goal.completedToday}
                        color={goal.color}
                        label={`Toggle ${goal.title} today`}
                        onTap={() => mut.toggleStreakDate.mutate({ goalId: goal.id, date: today })}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-extrabold text-ink">
                          {goal.streak}-day streak · Best {goal.longestStreak}d
                        </div>
                        <div className="text-xs font-bold text-ink-faint">
                          {goal.monthDates.length}/{dim} days this month
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpandedStreakId(expanded ? null : goal.id)}
                        className="pressable px-2 py-1 text-xs font-extrabold text-ink-soft"
                      >
                        {expanded ? 'Hide' : 'Month'}
                      </button>
                    </div>
                    {expanded && (
                      <div className="rounded-xl border border-line/60 bg-paper p-2.5">
                        <div className="mb-2 flex items-center justify-between">
                          <button
                            type="button"
                            onClick={() => setMonth((m) => shiftYearMonth(m, -1))}
                            className="pressable rounded-lg bg-paper-deep px-2 py-1 text-xs font-extrabold"
                          >
                            ←
                          </button>
                          <span className="text-xs font-extrabold">
                            {DateTime.fromFormat(month, 'yyyy-MM').toFormat('LLLL yyyy')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setMonth((m) => shiftYearMonth(m, 1))}
                            className="pressable rounded-lg bg-paper-deep px-2 py-1 text-xs font-extrabold"
                          >
                            →
                          </button>
                        </div>
                        <div className="grid grid-cols-7 gap-1 text-center">
                          {Array.from({ length: leadingBlanks }).map((_, i) => (
                            <span key={`b-${i}`} />
                          ))}
                          {Array.from({ length: dim }).map((_, idx) => {
                            const d = idx + 1
                            const dateIso = `${month}-${String(d).padStart(2, '0')}`
                            const done = logged.has(dateIso)
                            const isFuture = dateIso > today
                            return (
                              <button
                                key={dateIso}
                                type="button"
                                disabled={isFuture}
                                onClick={() => mut.toggleStreakDate.mutate({ goalId: goal.id, date: dateIso })}
                                className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs font-extrabold ${
                                  isFuture
                                    ? 'text-ink-faint/40'
                                    : done
                                      ? ''
                                      : 'border border-line bg-card text-ink-soft'
                                } ${dateIso === today ? 'ring-2 ring-ember' : ''}`}
                                style={!isFuture && done ? { backgroundColor: goal.color, color: inkOnColor } : undefined}
                              >
                                {d}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })()}

              {goal.trackingKind === 'periodic' && (() => {
                const bonus = Math.max(0, goal.periodCompleted - goal.periodTarget)
                const showHist = expandedHistoryId === goal.id
                return (
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center justify-between text-sm font-extrabold">
                      <span className="text-ink-soft">
                        {goal.periodKind === 'week' ? 'Weekly' : 'Monthly'} · {goal.currentPeriodLabel}
                      </span>
                      <span className="tabular-nums" style={{ color: goal.color }}>
                        {goal.periodCompleted} / {goal.periodTarget}
                        {bonus > 0 && (
                          <span className="ml-1.5 rounded-full bg-amber-400/25 px-1.5 py-0.5 text-[11px] text-amber-700 dark:text-amber-300">
                            +{bonus}
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 rounded-xl bg-paper-deep/30 p-2.5">
                      {Array.from({ length: goal.periodTarget }).map((_, i) => {
                        const filled = i < goal.periodCompleted
                        return (
                          <span
                            key={`p-${i}`}
                            className={`h-5 w-5 rounded-full ${filled ? '' : 'border-2 border-line bg-card/60'}`}
                            style={filled ? { backgroundColor: goal.color } : undefined}
                          />
                        )
                      })}
                      {Array.from({ length: bonus }).map((_, i) => (
                        <span
                          key={`b-${i}`}
                          className="h-5 w-5 rounded-full border-2 border-amber-500/80 bg-amber-400"
                        />
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <GhostButton
                        className="flex-1"
                        disabled={goal.periodCompleted <= 0}
                        onClick={() => mut.adjustPeriodCount.mutate({ goalId: goal.id, delta: -1 })}
                      >
                        Undo
                      </GhostButton>
                      <PrimaryButton
                        className="flex-[2]"
                        onClick={() => mut.adjustPeriodCount.mutate({ goalId: goal.id, delta: 1 })}
                      >
                        +1
                      </PrimaryButton>
                    </div>
                    {goal.periodHistory.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setExpandedHistoryId(showHist ? null : goal.id)}
                          className="text-xs font-extrabold text-ink-soft"
                        >
                          {showHist ? 'Hide history' : `Past periods (${goal.periodHistory.length})`}
                        </button>
                        {showHist && (
                          <div className="mt-1.5 flex flex-col gap-1">
                            {goal.periodHistory.map((h) => (
                              <div key={h.periodKey} className="flex justify-between rounded-lg bg-paper-deep/35 px-2.5 py-1 text-xs font-bold">
                                <span>{h.label}</span>
                                <span className="tabular-nums">
                                  {h.completedCount}/{h.targetCount}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })()}

              {goal.trackingKind === 'numeric' && (() => {
                const target = Math.max(0.01, goal.targetValue ?? 10)
                const pct = Math.min(100, Math.round((goal.currentValue / target) * 100))
                const step = goal.stepValue || 1
                return (
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-baseline justify-between">
                      <div className="text-xl font-bold tabular-nums" style={{ color: goal.color }}>
                        {formatNum(goal.currentValue)}{' '}
                        <span className="text-sm font-bold text-ink-faint">
                          / {formatNum(target)}
                          {goal.unit ? ` ${goal.unit}` : ''}
                        </span>
                      </div>
                      <span className="text-xs font-extrabold text-ink-soft">{pct}%</span>
                    </div>
                    <div className="h-3 overflow-hidden rounded-full bg-paper-deep">
                      <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: goal.color }} />
                    </div>
                    <div className="flex gap-2">
                      <GhostButton
                        className="flex-1"
                        disabled={goal.currentValue <= 0}
                        onClick={() => mut.adjustNumeric.mutate({ goalId: goal.id, delta: -step })}
                      >
                        −{formatNum(step)}
                      </GhostButton>
                      <PrimaryButton
                        className="flex-[2]"
                        onClick={() => mut.adjustNumeric.mutate({ goalId: goal.id, delta: step })}
                      >
                        +{formatNum(step)}
                      </PrimaryButton>
                    </div>
                  </div>
                )
              })()}

              {goal.trackingKind === 'milestones' && (() => {
                const done = goal.milestones.filter((m) => m.completed).length
                const total = goal.milestones.length
                const pct = total > 0 ? Math.round((done / total) * 100) : 0
                const draft = msDrafts[goal.id] ?? ''
                return (
                  <div className="flex flex-col gap-2">
                    <div className="flex justify-between text-xs font-extrabold text-ink-soft tabular-nums">
                      <span>{done}/{total} done</span>
                      <span>{pct}%</span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-paper-deep">
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: goal.color }} />
                    </div>
                    {goal.milestones.map((ms) => (
                      <div key={ms.id} className="flex items-center gap-1 rounded-xl bg-paper-deep/30 pr-2">
                        <CheckCircle
                          checked={ms.completed}
                          color={goal.color}
                          label={ms.title}
                          onTap={() => mut.toggleMilestone.mutate({ milestoneId: ms.id })}
                        />
                        <span className={`min-w-0 flex-1 text-sm font-bold ${ms.completed ? 'text-ink-faint line-through' : 'text-ink'}`}>
                          {ms.title}
                        </span>
                      </div>
                    ))}
                    <form
                      className="flex gap-2"
                      onSubmit={(e) => {
                        e.preventDefault()
                        const t = draft.trim()
                        if (!t) return
                        mut.addMilestone.mutate(
                          { goalId: goal.id, title: t },
                          { onSuccess: () => setMsDrafts((p) => ({ ...p, [goal.id]: '' })) }
                        )
                      }}
                    >
                      <TextInput
                        value={draft}
                        onChange={(v) => setMsDrafts((p) => ({ ...p, [goal.id]: v }))}
                        placeholder="Add a step…"
                      />
                      <GhostButton type="submit" disabled={!draft.trim()}>
                        +
                      </GhostButton>
                    </form>
                  </div>
                )
              })()}
            </Card>
          )
        })
      )}

      {archivedGoals.length > 0 && (
        <Card>
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="flex w-full items-center justify-between text-sm font-extrabold text-ink-soft"
          >
            <span>Completed &amp; Archived ({archivedGoals.length})</span>
            <span>{showArchived ? 'Hide' : 'Show'}</span>
          </button>
          {showArchived && (
            <div className="mt-3 flex flex-col gap-2">
              {archivedGoals.map((g) => (
                <div key={g.id} className="flex items-center justify-between gap-2 rounded-xl bg-paper-deep/35 px-3 py-2">
                  <span className="truncate text-sm font-bold text-ink">{g.title}</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => mut.update.mutate({ id: g.id, archived: false })}
                      className="text-xs font-extrabold text-ember"
                    >
                      Restore
                    </button>
                    <button
                      type="button"
                      onClick={() => mut.remove.mutate({ id: g.id })}
                      className="text-xs font-extrabold text-ember-deep"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  )
}

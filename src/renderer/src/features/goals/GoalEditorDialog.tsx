import { useEffect, useState } from 'react'
import {
  PERSON_COLORS,
  type GoalDto,
  type GoalPeriodKind,
  type GoalTrackingKind
} from '@shared/types'
import { useGoalMutations, usePeople } from '../../api/hooks'
import { BigButton, Dialog, FieldLabel, SegmentedControl, Toggle } from '../../components/ui'
import { OskInput } from '../../components/Osk'
import { PlusIcon, XIcon } from '../../components/icons'

const KIND_OPTIONS: { kind: GoalTrackingKind; label: string; desc: string }[] = [
  { kind: 'streak', label: 'Daily Streak', desc: 'Check off each day with a calendar & streak' },
  { kind: 'periodic', label: 'Circle Grid', desc: 'X times per week or month with bonus dots' },
  { kind: 'numeric', label: 'Numeric Target', desc: 'Cumulative count toward a target & unit' },
  { kind: 'milestones', label: 'Milestones', desc: 'Checklist of steps toward a finish line' }
]

export function GoalEditorDialog({
  open,
  goal,
  onClose
}: {
  open: boolean
  goal: GoalDto | null
  onClose: () => void
}) {
  const { data: people = [] } = usePeople()
  const mut = useGoalMutations()
  const isEdit = goal !== null

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [trackingKind, setTrackingKind] = useState<GoalTrackingKind>('streak')
  const [personIds, setPersonIds] = useState<string[]>([])
  const [color, setColor] = useState<string>(PERSON_COLORS[4])
  const [periodKind, setPeriodKind] = useState<GoalPeriodKind>('month')
  const [periodicTarget, setPeriodicTarget] = useState('4')
  const [numericTarget, setNumericTarget] = useState('20')
  const [numericCurrent, setNumericCurrent] = useState('0')
  const [unit, setUnit] = useState('')
  const [stepValue, setStepValue] = useState('1')
  const [targetDate, setTargetDate] = useState('')
  const [pinned, setPinned] = useState(true)
  const [milestoneDraft, setMilestoneDraft] = useState('')
  const [milestoneTitles, setMilestoneTitles] = useState<string[]>([])

  useEffect(() => {
    if (!open) return
    if (goal) {
      setTitle(goal.title)
      setDescription(goal.description ?? '')
      setTrackingKind(goal.trackingKind)
      setPersonIds(goal.personIds)
      setColor(goal.color)
      setPeriodKind(goal.periodKind ?? 'month')
      setPeriodicTarget(String(goal.periodTarget || goal.targetValue || 4))
      setNumericTarget(String(goal.targetValue ?? 20))
      setNumericCurrent(String(goal.currentValue ?? 0))
      setUnit(goal.unit ?? '')
      setStepValue(String(goal.stepValue ?? 1))
      setTargetDate(goal.targetDate ?? '')
      setPinned(goal.pinned)
      setMilestoneDraft('')
      setMilestoneTitles([])
    } else {
      setTitle('')
      setDescription('')
      setTrackingKind('streak')
      setPersonIds([])
      setColor(PERSON_COLORS[4])
      setPeriodKind('month')
      setPeriodicTarget('4')
      setNumericTarget('20')
      setNumericCurrent('0')
      setUnit('')
      setStepValue('1')
      setTargetDate('')
      setPinned(true)
      setMilestoneDraft('')
      setMilestoneTitles([])
    }
  }, [open, goal])

  const singlePerson = personIds.length === 1 ? people.find((p) => p.id === personIds[0]) : undefined
  const isFamily = personIds.length === 0

  const togglePerson = (id: string): void => {
    setPersonIds((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]))
  }

  const addDraftMilestone = (): void => {
    const trimmed = milestoneDraft.trim()
    if (!trimmed) return
    setMilestoneTitles((prev) => [...prev, trimmed])
    setMilestoneDraft('')
  }

  const canSave = title.trim().length > 0 && !mut.create.isPending && !mut.update.isPending

  const handleSave = (): void => {
    const trimmedTitle = title.trim()
    if (!trimmedTitle) return

    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(targetDate.trim()) ? targetDate.trim() : null

    if (isEdit && goal) {
      mut.update.mutate(
        {
          id: goal.id,
          title: trimmedTitle,
          description: description.trim() || null,
          personIds,
          color: singlePerson ? singlePerson.color : color,
          ...(goal.trackingKind === 'periodic'
            ? {
                periodKind,
                targetValue: Math.max(1, Math.min(200, Math.round(Number(periodicTarget) || 4)))
              }
            : {}),
          ...(goal.trackingKind === 'numeric'
            ? {
                targetValue: Math.max(0.01, Number(numericTarget) || 10),
                currentValue: Math.max(0, Number(numericCurrent) || 0),
                unit: unit.trim() || null,
                stepValue: Math.max(0.01, Number(stepValue) || 1),
                targetDate: parsedDate
              }
            : {}),
          ...(goal.trackingKind === 'milestones' ? { targetDate: parsedDate } : {}),
          pinned
        },
        { onSuccess: onClose }
      )
      return
    }

    mut.create.mutate(
      {
        title: trimmedTitle,
        description: description.trim() || null,
        trackingKind,
        personIds,
        color: singlePerson ? singlePerson.color : color,
        ...(trackingKind === 'periodic'
          ? {
              periodKind,
              targetValue: Math.max(1, Math.min(200, Math.round(Number(periodicTarget) || 4)))
            }
          : {}),
        ...(trackingKind === 'numeric'
          ? {
              targetValue: Math.max(0.01, Number(numericTarget) || 10),
              currentValue: Math.max(0, Number(numericCurrent) || 0),
              unit: unit.trim() || null,
              stepValue: Math.max(0.01, Number(stepValue) || 1),
              targetDate: parsedDate
            }
          : {}),
        ...(trackingKind === 'milestones'
          ? {
              targetDate: parsedDate,
              milestoneTitles: milestoneTitles.length > 0 ? milestoneTitles : undefined
            }
          : {}),
        pinned
      },
      { onSuccess: onClose }
    )
  }

  return (
    <Dialog open={open} onClose={onClose} title={isEdit ? 'Edit Goal' : 'New Goal'} size="lg">
      <div className="flex max-h-[72vh] flex-col gap-4 overflow-y-auto pr-1">
        <div>
          <FieldLabel>Goal title</FieldLabel>
          <OskInput
            value={title}
            onChange={setTitle}
            placeholder="e.g. Daily walk, Family date nights, Read 20 books"
          />
        </div>

        <div>
          <FieldLabel>Note (optional)</FieldLabel>
          <OskInput
            value={description}
            onChange={setDescription}
            placeholder="Short reminder or motivation"
          />
        </div>

        {!isEdit && (
          <div>
            <FieldLabel>Tracking method</FieldLabel>
            <div className="mt-1.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {KIND_OPTIONS.map((opt) => {
                const selected = trackingKind === opt.kind
                return (
                  <button
                    key={opt.kind}
                    type="button"
                    onClick={() => setTrackingKind(opt.kind)}
                    className={`pressable rounded-2xl border-2 px-4 py-3 text-left transition-colors ${
                      selected
                        ? 'border-ember bg-ember-soft/35 text-ink'
                        : 'border-line bg-paper-deep/35 text-ink-soft'
                    }`}
                  >
                    <div className="text-base font-extrabold text-ink">{opt.label}</div>
                    <div className="mt-0.5 text-xs font-semibold text-ink-soft">{opt.desc}</div>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Ownership: Family or 1+ people */}
        <div>
          <FieldLabel>Assigned to</FieldLabel>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPersonIds([])}
              className={`pressable rounded-full border-2 px-4 py-2 text-sm font-extrabold ${
                isFamily ? 'border-ink bg-ink text-card' : 'border-line bg-paper-deep/40 text-ink-soft'
              }`}
            >
              Family
            </button>
            {people.map((person) => {
              const selected = personIds.includes(person.id)
              return (
                <button
                  key={person.id}
                  type="button"
                  onClick={() => togglePerson(person.id)}
                  className={`pressable flex items-center gap-2 rounded-full border-2 px-3.5 py-2 text-sm font-extrabold ${
                    selected ? 'border-ink bg-ink text-card' : 'border-line bg-paper-deep/40 text-ink-soft'
                  }`}
                >
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: person.color }} />
                  {person.name}
                </button>
              )
            })}
          </div>
        </div>

        {/* Color picker (auto-follows person color when assigned to exactly one person) */}
        <div>
          <FieldLabel>Color</FieldLabel>
          {singlePerson ? (
            <div className="mt-1.5 flex items-center gap-2.5 rounded-xl bg-paper-deep/40 px-3.5 py-2.5 text-sm font-bold text-ink-soft">
              <span className="h-4 w-4 rounded-full" style={{ backgroundColor: singlePerson.color }} />
              Matches {singlePerson.name}&apos;s color automatically
            </div>
          ) : (
            <div className="mt-1.5 flex flex-wrap gap-2.5">
              {PERSON_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`pressable h-9 w-9 rounded-full ${
                    color === c ? 'ring-3 ring-ink ring-offset-2 ring-offset-card' : ''
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={`Color ${c}`}
                />
              ))}
            </div>
          )}
        </div>

        {/* Periodic options */}
        {trackingKind === 'periodic' && (
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-line/60 bg-paper-deep/35 p-4 sm:grid-cols-2">
            <div>
              <FieldLabel>Resets every</FieldLabel>
              <div className="mt-1.5">
                <SegmentedControl<GoalPeriodKind>
                  value={periodKind}
                  onChange={setPeriodKind}
                  options={[
                    { value: 'week', label: 'Week' },
                    { value: 'month', label: 'Month' }
                  ]}
                />
              </div>
            </div>
            <div>
              <FieldLabel>Times per {periodKind}</FieldLabel>
              <OskInput value={periodicTarget} onChange={setPeriodicTarget} placeholder="4" className="mt-1.5" />
            </div>
          </div>
        )}

        {/* Numeric options */}
        {trackingKind === 'numeric' && (
          <div className="flex flex-col gap-3 rounded-2xl border border-line/60 bg-paper-deep/35 p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <FieldLabel>Target</FieldLabel>
                <OskInput value={numericTarget} onChange={setNumericTarget} placeholder="20" className="mt-1" />
              </div>
              <div>
                <FieldLabel>Unit (optional)</FieldLabel>
                <OskInput value={unit} onChange={setUnit} placeholder="books, miles, $" className="mt-1" />
              </div>
              <div>
                <FieldLabel>Step (+/-)</FieldLabel>
                <OskInput value={stepValue} onChange={setStepValue} placeholder="1" className="mt-1" />
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <FieldLabel>Starting / current value</FieldLabel>
                <OskInput value={numericCurrent} onChange={setNumericCurrent} placeholder="0" className="mt-1" />
              </div>
              <div>
                <FieldLabel>Target date (optional)</FieldLabel>
                <input
                  type="date"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  className="mt-1 min-h-12 w-full rounded-xl border border-line bg-card px-3.5 text-base font-bold text-ink"
                />
              </div>
            </div>
          </div>
        )}

        {/* Milestones options */}
        {trackingKind === 'milestones' && (
          <div className="flex flex-col gap-3 rounded-2xl border border-line/60 bg-paper-deep/35 p-4">
            {!isEdit && (
              <div>
                <FieldLabel>Initial steps (optional)</FieldLabel>
                <div className="mt-1.5 flex gap-2">
                  <OskInput
                    value={milestoneDraft}
                    onChange={setMilestoneDraft}
                    placeholder="Add a milestone step"
                    className="flex-1"
                  />
                  <BigButton variant="ghost" onClick={addDraftMilestone} disabled={!milestoneDraft.trim()}>
                    <span className="flex items-center gap-1">
                      <PlusIcon size={18} /> Add
                    </span>
                  </BigButton>
                </div>
                {milestoneTitles.length > 0 && (
                  <div className="mt-2.5 flex flex-col gap-1.5">
                    {milestoneTitles.map((mt, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 rounded-xl bg-card px-3 py-2">
                        <span className="text-sm font-bold text-ink">{mt}</span>
                        <button
                          type="button"
                          onClick={() => setMilestoneTitles((prev) => prev.filter((_, i) => i !== idx))}
                          className="pressable rounded-full p-1 text-ink-faint hover:bg-paper-deep"
                          aria-label={`Remove ${mt}`}
                        >
                          <XIcon size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <div>
              <FieldLabel>Target date (optional)</FieldLabel>
              <input
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="mt-1 min-h-12 w-full rounded-xl border border-line bg-card px-3.5 text-base font-bold text-ink"
              />
            </div>
          </div>
        )}

        {/* Pin to Home Overview */}
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-line/60 bg-paper-deep/35 px-4 py-3">
          <div>
            <p className="text-base font-extrabold text-ink">Show on Home overview</p>
            <p className="text-sm font-semibold text-ink-soft">
              Include this goal in the Goals overview tile on Home.
            </p>
          </div>
          <Toggle checked={pinned} onChange={setPinned} label="Show on Home overview" />
        </div>

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
          {isEdit && goal ? (
            <div className="flex items-center gap-2">
              <BigButton
                variant="ghost"
                onClick={() =>
                  mut.update.mutate({ id: goal.id, archived: !goal.archivedAt }, { onSuccess: onClose })
                }
              >
                {goal.archivedAt ? 'Restore' : 'Archive'}
              </BigButton>
              <BigButton
                variant="danger"
                onClick={() => mut.remove.mutate({ id: goal.id }, { onSuccess: onClose })}
              >
                Delete
              </BigButton>
            </div>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <BigButton variant="ghost" onClick={onClose}>
              Cancel
            </BigButton>
            <BigButton disabled={!canSave} onClick={handleSave}>
              {isEdit ? 'Save Goal' : 'Create Goal'}
            </BigButton>
          </div>
        </div>
      </div>
    </Dialog>
  )
}

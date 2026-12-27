import { useEffect, useState } from 'react'
import type { ChoreDto, RecurrenceInput } from '@shared/types'
import { useChoreMutations, usePeople } from '../../api/hooks'
import { textOn } from '../../lib/format'
import { CheckIcon } from '../../components/icons'
import { BigButton, Dialog, FieldLabel, SegmentedControl } from '../../components/ui'
import { OskInput } from '../../components/Osk'

export const WEEKDAY_SHORT = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
export type ScheduleKind = 'daily' | 'weekly' | 'once'

export function scheduleOf(recurrence: RecurrenceInput | null): ScheduleKind {
  if (!recurrence) return 'once'
  return recurrence.freq === 'weekly' ? 'weekly' : 'daily'
}

function StarStepper({ value, onChange, min = 0, max = 20 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        aria-label="Fewer stars"
        onClick={() => onChange(Math.max(min, value - 1))}
        className="pressable flex h-12 w-12 items-center justify-center rounded-full bg-paper-deep text-2xl font-bold"
      >
        −
      </button>
      <span className="w-12 text-center text-2xl font-extrabold">{value}</span>
      <button
        type="button"
        aria-label="More stars"
        onClick={() => onChange(Math.min(max, value + 1))}
        className="pressable flex h-12 w-12 items-center justify-center rounded-full bg-paper-deep text-2xl font-bold"
      >
        +
      </button>
    </div>
  )
}

export function ChoreEditorDialog({
  open,
  chore,
  defaultPersonId,
  onClose
}: {
  open: boolean
  chore: ChoreDto | 'new' | null
  defaultPersonId?: string | null
  onClose: () => void
}) {
  const { data: people = [] } = usePeople()
  const choreMutations = useChoreMutations()

  const [title, setTitle] = useState('')
  const [personIds, setPersonIds] = useState<string[]>([])
  const [stars, setStars] = useState(1)
  const [schedule, setSchedule] = useState<ScheduleKind>('daily')
  const [weekdays, setWeekdays] = useState<number[]>([])
  const [routine, setRoutine] = useState<'any' | 'morning' | 'evening'>('any')

  useEffect(() => {
    if (!open || chore === null) return
    if (chore === 'new') {
      setTitle('')
      const initial = defaultPersonId && people.some((p) => p.id === defaultPersonId)
        ? [defaultPersonId]
        : people[0]
          ? [people[0].id]
          : []
      setPersonIds(initial)
      setStars(1)
      setSchedule('daily')
      setWeekdays([])
      setRoutine('any')
    } else {
      setTitle(chore.title)
      const existing = chore.personIds?.length ? chore.personIds : chore.personId ? [chore.personId] : []
      setPersonIds(existing)
      setStars(chore.starsValue)
      setSchedule(scheduleOf(chore.recurrence))
      setWeekdays(chore.recurrence?.byWeekdays ?? [])
      setRoutine(chore.routine ?? 'any')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, chore, defaultPersonId])

  const togglePerson = (id: string): void => {
    setPersonIds((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]))
  }

  const allSelected = people.length > 0 && people.every((p) => personIds.includes(p.id))

  const save = (): void => {
    if (!title.trim() || personIds.length === 0) return
    const recurrence: RecurrenceInput | null =
      schedule === 'once'
        ? null
        : schedule === 'daily'
          ? { freq: 'daily' }
          : { freq: 'weekly', byWeekdays: weekdays.length > 0 ? weekdays : [0] }
    const common = {
      title: title.trim(),
      personId: personIds[0],
      personIds,
      starsValue: stars,
      recurrence,
      routine: routine === 'any' ? null : routine
    }
    if (chore === 'new') choreMutations.create.mutate(common)
    else if (chore) choreMutations.update.mutate({ id: chore.id, ...common })
    onClose()
  }

  return (
    <Dialog
      open={open && chore !== null}
      onClose={onClose}
      title={chore === 'new' ? 'Add chore' : 'Edit chore'}
      size="lg"
    >
      <div className="flex flex-col gap-5">
        <div>
          <FieldLabel>Chore</FieldLabel>
          <OskInput value={title} onChange={setTitle} placeholder="e.g. Make your bed" autoFocus={chore === 'new'} />
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <div className="text-sm font-extrabold tracking-wide text-ink-faint uppercase">Who</div>
            {people.length > 1 && (
              <button
                type="button"
                onClick={() => setPersonIds(allSelected ? [] : people.map((p) => p.id))}
                className="pressable rounded-lg px-2.5 py-1 text-sm font-bold text-ember-deep hover:bg-ember-soft/50"
              >
                {allSelected ? 'Clear' : 'Select all'}
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2.5">
            {people.map((p) => {
              const on = personIds.includes(p.id)
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => togglePerson(p.id)}
                  className={`pressable inline-flex items-center gap-1.5 rounded-full border-2 px-4 py-2.5 text-base font-bold ${
                    on ? 'border-transparent' : 'border-line bg-card text-ink-soft'
                  }`}
                  style={on ? { backgroundColor: p.color, color: textOn(p.color) } : undefined}
                >
                  {on && <CheckIcon size={16} />}
                  {p.name}
                </button>
              )
            })}
          </div>
          {personIds.length > 1 && (
            <p className="mt-2 text-sm font-semibold text-ink-faint">
              Shared chore — each person checks off their own copy.
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-6">
          <div>
            <FieldLabel>Stars</FieldLabel>
            <StarStepper value={stars} onChange={setStars} max={20} />
          </div>
          <div className="min-w-0 flex-1">
            <FieldLabel>Routine</FieldLabel>
            <SegmentedControl
              value={routine}
              onChange={setRoutine}
              options={[
                { value: 'any', label: 'Anytime' },
                { value: 'morning', label: 'Morning' },
                { value: 'evening', label: 'Evening' }
              ]}
            />
          </div>
        </div>
        <div>
          <FieldLabel>Repeats</FieldLabel>
          <SegmentedControl
            value={schedule}
            onChange={setSchedule}
            options={[
              { value: 'daily', label: 'Every day' },
              { value: 'weekly', label: 'Weekly' },
              { value: 'once', label: 'One time' }
            ]}
          />
          {schedule === 'weekly' && (
            <div className="mt-3 flex flex-wrap gap-2">
              {WEEKDAY_SHORT.map((label, i) => {
                const on = weekdays.includes(i)
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setWeekdays(on ? weekdays.filter((d) => d !== i) : [...weekdays, i])}
                    className={`pressable flex h-12 w-12 items-center justify-center rounded-full text-base font-extrabold ${
                      on ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
                    }`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          )}
        </div>
        <div className="mt-2 flex gap-3">
          {chore !== 'new' && chore && (
            <BigButton
              variant="danger"
              onClick={() => {
                choreMutations.remove.mutate({ id: chore.id })
                onClose()
              }}
            >
              Delete
            </BigButton>
          )}
          <div className="flex-1" />
          <BigButton variant="ghost" onClick={onClose}>
            Cancel
          </BigButton>
          <BigButton onClick={save} disabled={!title.trim() || personIds.length === 0}>
            Save
          </BigButton>
        </div>
      </div>
    </Dialog>
  )
}

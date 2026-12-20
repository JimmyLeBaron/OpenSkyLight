import { useMemo, useState } from 'react'
import { DateTime } from 'luxon'
import type { GratitudeLeafDto, GratitudeLeafKind } from '@shared/types'
import {
  useAuthMutations,
  useAuthStatus,
  useGratitudeHouseholds,
  useGratitudeTree,
  useSettings
} from '../../api/hooks'
import { BigButton, IconButton, SegmentedControl } from '../../components/ui'
import { ChevronLeftIcon, ChevronRightIcon, PlusIcon } from '../../components/icons'
import { PinDialog } from '../../components/PinDialog'
import { ZONE } from '../../stores/uiStore'
import { GratitudeBadge, TreeIllustration } from './TreeIllustration'
import { LeafComposerDialog } from './LeafComposerDialog'
import { LeafDetailDialog } from './LeafDetailDialog'

export function GratitudeView() {
  const thisYear = DateTime.now().setZone(ZONE).year
  const [year, setYear] = useState(thisYear)
  const [selectedHouseholdId, setSelectedHouseholdId] = useState<string>('local')
  const [viewMode, setViewMode] = useState<'tree' | 'list'>('tree')
  const [filterKind, setFilterKind] = useState<'all' | GratitudeLeafKind>('all')
  const [filterAuthor, setFilterAuthor] = useState<string>('all')

  const [composerOpen, setComposerOpen] = useState(false)
  const [selectedLeaf, setSelectedLeaf] = useState<GratitudeLeafDto | null>(null)
  const [pinPrompt, setPinPrompt] = useState(false)
  const [pinError, setPinError] = useState<string | null>(null)

  const { data: settings } = useSettings()
  const { data: auth } = useAuthStatus()
  const authMut = useAuthMutations()
  const { data: households = [] } = useGratitudeHouseholds(year)
  const { data: tree, isPending } = useGratitudeTree(selectedHouseholdId, year)

  const isOwnTree = tree ? tree.isSelf : selectedHouseholdId === 'local'
  const leaves = tree?.leaves ?? []

  const authors = useMemo(() => {
    const map = new Map<string, string>()
    for (const l of leaves) map.set(l.authorName, l.authorColor)
    return Array.from(map.entries()).map(([name, color]) => ({ name, color }))
  }, [leaves])

  const filteredLeaves = useMemo(() => {
    return leaves
      .filter((l) => (filterKind === 'all' ? true : l.kind === filterKind))
      .filter((l) => (filterAuthor === 'all' ? true : l.authorName === filterAuthor))
      .slice()
      .reverse()
  }, [leaves, filterKind, filterAuthor])

  const openAdd = (): void => {
    if (settings?.gratitude?.pinGateAdd && auth?.pinSet && !auth.unlocked) {
      setPinError(null)
      setPinPrompt(true)
      return
    }
    setComposerOpen(true)
  }

  return (
    <div className="flex h-full flex-col gap-3 px-6 pb-5">
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Year switcher */}
          <div className="flex items-center gap-1 rounded-2xl bg-paper-deep/70 p-1">
            <IconButton label="Previous year" onClick={() => setYear((y) => y - 1)}>
              <ChevronLeftIcon />
            </IconButton>
            <span className="min-w-28 text-center font-display text-lg font-semibold tabular-nums">
              {year} Tree
            </span>
            <IconButton label="Next year" onClick={() => setYear((y) => y + 1)}>
              <ChevronRightIcon />
            </IconButton>
          </div>

          {/* Extended family household switcher */}
          {households.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-paper-deep/60 p-1">
              {households.map((hh) => {
                const active = hh.householdId === selectedHouseholdId
                return (
                  <button
                    key={hh.householdId}
                    type="button"
                    onClick={() => {
                      setSelectedHouseholdId(hh.householdId)
                      setFilterAuthor('all')
                      setFilterKind('all')
                    }}
                    className={`pressable min-h-11 rounded-xl px-3.5 text-sm font-extrabold transition-colors ${
                      active ? 'bg-card text-ink shadow-card' : 'text-ink-soft'
                    }`}
                  >
                    {hh.isSelf ? 'Our Tree' : hh.displayName}
                    <span className="ml-1.5 text-ink-faint tabular-nums">{hh.leafCount}</span>
                  </button>
                )
              })}
            </div>
          )}

          {!isOwnTree && (
            <span className="rounded-full bg-paper-deep px-3 py-1 text-sm font-extrabold text-ink-soft">
              Read-only
            </span>
          )}
          {tree?.offline && (
            <span className="rounded-full bg-paper-deep px-3 py-1 text-sm font-extrabold text-ink-soft">
              Offline cache
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <SegmentedControl
            value={viewMode}
            onChange={setViewMode}
            options={[
              { value: 'tree', label: 'Tree' },
              { value: 'list', label: 'List' }
            ]}
          />
          {isOwnTree && (
            <BigButton onClick={openAdd}>
              <span className="flex items-center gap-1.5">
                <PlusIcon size={20} /> Add Leaf
              </span>
            </BigButton>
          )}
        </div>
      </div>

      {/* Body */}
      {isPending && !tree ? (
        <div className="flex flex-1 items-center justify-center rounded-card bg-card shadow-card">
          <p className="text-lg font-bold text-ink-faint">Loading Gratitude Tree…</p>
        </div>
      ) : viewMode === 'tree' ? (
        <TreeIllustration
          leaves={leaves}
          onSelectLeaf={setSelectedLeaf}
          emptyHint={
            isOwnTree
              ? 'Tap "+ Add Leaf" to share a message, drawing, or voice note!'
              : `${tree?.displayName ?? 'This family'} hasn't added leaves for ${year} yet.`
          }
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden rounded-card bg-card p-5 shadow-card">
          {/* Filter chips */}
          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'text', 'drawing', 'voice'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilterKind(k)}
                className={`pressable rounded-full border-2 px-3.5 py-1.5 text-sm font-extrabold capitalize ${
                  filterKind === k ? 'border-ink bg-ink text-card' : 'border-line bg-paper-deep/40 text-ink-soft'
                }`}
              >
                {k === 'all' ? 'All types' : k === 'text' ? 'Messages' : k === 'drawing' ? 'Drawings' : 'Voice'}
              </button>
            ))}

            {authors.length > 1 && <span className="mx-1 h-5 w-px bg-line" />}

            {authors.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setFilterAuthor('all')}
                  className={`pressable rounded-full border-2 px-3.5 py-1.5 text-sm font-extrabold ${
                    filterAuthor === 'all'
                      ? 'border-ink bg-ink text-card'
                      : 'border-line bg-paper-deep/40 text-ink-soft'
                  }`}
                >
                  Everyone
                </button>
                {authors.map((a) => (
                  <button
                    key={a.name}
                    type="button"
                    onClick={() => setFilterAuthor(a.name)}
                    className={`pressable flex items-center gap-1.5 rounded-full border-2 px-3.5 py-1.5 text-sm font-extrabold ${
                      filterAuthor === a.name
                        ? 'border-ink bg-ink text-card'
                        : 'border-line bg-paper-deep/40 text-ink-soft'
                    }`}
                  >
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: a.color }} />
                    {a.name}
                  </button>
                ))}
              </>
            )}
          </div>

          {filteredLeaves.length === 0 ? (
            <div className="flex flex-1 items-center justify-center">
              <p className="text-base font-semibold text-ink-faint">No leaves match your filters yet.</p>
            </div>
          ) : (
            <div className="grid min-h-0 flex-1 content-start grid-cols-1 gap-3 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
              {filteredLeaves.map((leaf) => (
                <button
                  key={leaf.id}
                  type="button"
                  onClick={() => setSelectedLeaf(leaf)}
                  className="pressable flex flex-col gap-2 rounded-2xl bg-paper-deep/40 p-4 text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <GratitudeBadge
                      kind={leaf.kind}
                      authorName={leaf.authorName}
                      color={leaf.authorColor}
                      className="h-11 w-11 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-base font-extrabold text-ink">{leaf.authorName}</div>
                      <div className="text-xs font-bold text-ink-faint">
                        {DateTime.fromISO(leaf.createdAt).setZone(ZONE).toFormat('LLL d')}
                      </div>
                    </div>
                  </div>
                  <p className="line-clamp-2 text-base font-semibold text-ink-soft">
                    {leaf.kind === 'text'
                      ? leaf.textBody
                      : leaf.caption || (leaf.kind === 'drawing' ? 'Tap to view drawing' : `Voice message (${Math.max(1, Math.round((leaf.durationMs ?? 0) / 1000))}s)`)}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <LeafComposerDialog open={composerOpen} year={year} onClose={() => setComposerOpen(false)} />
      <LeafDetailDialog leaf={selectedLeaf} canDelete={isOwnTree} onClose={() => setSelectedLeaf(null)} />
      <PinDialog
        open={pinPrompt}
        title="Enter parent PIN to add a leaf"
        error={pinError}
        onClose={() => {
          setPinPrompt(false)
          setPinError(null)
        }}
        onUnlocked={() => {
          setPinPrompt(false)
          setComposerOpen(true)
        }}
        onSubmit={(pin) =>
          authMut.verifyPin.mutate(
            { pin },
            {
              onSuccess: (res) => {
                if (res.valid) {
                  setPinError(null)
                  setPinPrompt(false)
                  setComposerOpen(true)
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

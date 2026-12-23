import type { ReactNode } from 'react'
import { useEffect, useState } from 'react'
import { DateTime } from 'luxon'
import { useQuery } from '@tanstack/react-query'
import { extensionViewId, isExtensionView, parseExtensionView } from '@shared/extensions'
import { DEFAULT_SETTINGS } from '@shared/types'
import {
  CompanionExtensionErrorBoundary,
  useCompanionExtensionRegistry,
  useCompanionExtensions,
  useCompanionExtensionSync
} from './extensions/companionRuntime'
import { getToken, rpc, setUnauthorizedHandler } from './api/client'
import { useAuthMutations, useAuthStatus } from './api/hooks'
import { ListsPage } from './pages/ListsPage'
import { MealsPage } from './pages/MealsPage'
import { ChoresPage } from './pages/ChoresPage'
import { AgendaPage } from './pages/AgendaPage'
import { GoalsPage } from './pages/GoalsPage'
import { GratitudePage } from './pages/GratitudePage'
import { BargainsPage } from './pages/BargainsPage'
import { PhotosPage } from './pages/PhotosPage'
import { SettingsPage } from './pages/SettingsPage'
import { PairScreen } from './pages/PairScreen'

type BuiltinTabId = 'lists' | 'meals' | 'chores' | 'goals' | 'gratitude' | 'bargains' | 'photos' | 'agenda' | 'settings'
type TabId = BuiltinTabId | `ext:${string}:${string}`

function TabIcon({ id }: { id: TabId }): ReactNode {
  const cls = 'h-5 w-5'
  switch (id) {
    case 'lists':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <path d="M9 11l3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
      )
    case 'meals':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
          <path d="M7 2v20" />
          <path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7" />
        </svg>
      )
    case 'chores':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
        </svg>
      )
    case 'goals':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="4" />
        </svg>
      )
    case 'gratitude':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
          <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
        </svg>
      )
    case 'bargains':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
          <line x1="7" y1="7" x2="7.01" y2="7" />
        </svg>
      )
    case 'photos':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="8.5" cy="9.5" r="1.5" />
          <path d="M21 15l-5-5L5 20" />
        </svg>
      )
    case 'agenda':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      )
    case 'settings':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      )
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className={cls}>
          <path d="M12 2l3 3h4v4l3 3-3 3v4h-4l-3 3-3-3H5v-4l-3-3 3-3V5h4l3-3z" />
        </svg>
      )
  }
}

const TABS: { id: TabId; label: string }[] = [
  { id: 'lists', label: 'Lists' },
  { id: 'meals', label: 'Meals' },
  { id: 'chores', label: 'Chores' },
  { id: 'goals', label: 'Goals' },
  { id: 'gratitude', label: 'Tree' },
  { id: 'bargains', label: 'Deals' },
  { id: 'photos', label: 'Photos' },
  { id: 'agenda', label: 'Agenda' },
  { id: 'settings', label: 'Settings' }
]

export default function App() {
  const [paired, setPaired] = useState(() => getToken() !== null)
  const [tab, setTab] = useState<TabId>('lists')
  const [unlockOpen, setUnlockOpen] = useState(false)
  const [pinDraft, setPinDraft] = useState('')
  const [pinErr, setPinErr] = useState<string | null>(null)
  const { data: auth } = useAuthStatus()
  const authMut = useAuthMutations()
  const { data: settings } = useQuery({
    queryKey: ['settings'],
    queryFn: () => rpc('settings:getAll', undefined),
    enabled: paired
  })
  const { data: extensions = [] } = useCompanionExtensions(paired)
  useCompanionExtensionSync(extensions)
  const extDefs = useCompanionExtensionRegistry((s) => s.defs)

  const extensionNavTabs = settings?.extensionNavTabs ?? DEFAULT_SETTINGS.extensionNavTabs
  const extTabs: { id: TabId; label: string; extName: string }[] = extensions
    .filter((ext) => ext.enabled && ext.hasCompanionBundle)
    .flatMap((ext) =>
      ext.manifest.companionPages
        .filter((p) => p.showInNav)
        .map((p) => ({
          id: extensionViewId(ext.id, p.id),
          label: p.label,
          extName: ext.manifest.name
        }))
    )
    .filter((t) => extensionNavTabs[t.id] !== false)

  const visibleTabs = settings?.visibleTabs ?? DEFAULT_SETTINGS.visibleTabs
  const visibleBuiltinTabs = TABS.filter((t) => {
    switch (t.id) {
      case 'lists':
        return visibleTabs.lists !== false
      case 'meals':
        return visibleTabs.recipes !== false
      case 'chores':
        return visibleTabs.chores !== false
      case 'goals':
        return visibleTabs.goals !== false
      case 'gratitude':
        return visibleTabs.gratitude !== false
      case 'bargains':
        return visibleTabs.bargains !== false
      case 'photos':
      case 'agenda':
      case 'settings':
        return true
      default:
        return true
    }
  })
  const visibleNavTabs: { id: TabId; label: string }[] = [
    ...visibleBuiltinTabs.filter((t) => t.id !== 'settings'),
    ...extTabs.map((t) => ({ id: t.id, label: t.label })),
    ...visibleBuiltinTabs.filter((t) => t.id === 'settings')
  ]

  useEffect(() => {
    if (!visibleNavTabs.some((t) => t.id === tab)) {
      setTab(visibleNavTabs[0]?.id ?? 'agenda')
    }
  }, [tab, visibleNavTabs])

  useEffect(() => {
    // any 401 (unpaired on the kiosk, evicted storage) drops back to pairing
    setUnauthorizedHandler(() => setPaired(false))
  }, [])

  if (!paired) return <PairScreen onRetry={() => setPaired(getToken() !== null)} />

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex shrink-0 items-center justify-between gap-2 px-5 pt-4 pb-2.5" style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}>
        <div className="min-w-0 flex flex-col">
          <h1 className="truncate font-display text-2xl font-semibold leading-tight">
            {tab === 'gratitude'
              ? 'Gratitude Tree'
              : tab === 'bargains'
                ? 'Bargain Finds'
                : extTabs.find((t) => t.id === tab)?.extName ?? TABS.find((t) => t.id === tab)?.label}
          </h1>
          <span className="whitespace-nowrap text-xs font-bold text-ink-faint">
            {DateTime.now().toFormat('ccc, LLL d')}
          </span>
        </div>
        {auth?.pinSet && (
          <button
            type="button"
            onClick={() => {
              if (auth.unlocked) {
                authMut.lock.mutate(undefined)
              } else {
                setPinDraft('')
                setPinErr(null)
                setUnlockOpen(true)
              }
            }}
            className={`pressable shrink-0 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-extrabold ${
              auth.unlocked ? 'bg-ember text-white' : 'bg-paper-deep text-ink-soft'
            }`}
          >
            {auth.unlocked ? 'Kiosk Unlocked' : 'Unlock Kiosk'}
          </button>
        )}
      </header>

      <main className="relative min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-4 pb-4">
        <div key={tab} className="animate-rise">
          {tab === 'lists' && <ListsPage />}
          {tab === 'meals' && <MealsPage />}
          {tab === 'chores' && <ChoresPage />}
          {tab === 'goals' && <GoalsPage />}
          {tab === 'gratitude' && <GratitudePage />}
          {tab === 'bargains' && <BargainsPage />}
          {tab === 'photos' && <PhotosPage />}
          {tab === 'agenda' && <AgendaPage />}
          {tab === 'settings' && <SettingsPage />}
          {isExtensionView(tab) && (() => {
            const parsed = parseExtensionView(tab)
            if (!parsed) return null
            const Comp = extDefs[parsed.extensionId]?.pages?.[parsed.pageId]
            const extTab = extTabs.find((t) => t.id === tab)
            if (!Comp) {
              return (
                <div className="rounded-2xl bg-card p-6 text-center text-sm font-bold text-ink-faint shadow-card">
                  Loading {extTab?.extName ?? 'extension'}…
                </div>
              )
            }
            return (
              <CompanionExtensionErrorBoundary name={extTab?.extName ?? parsed.extensionId}>
                <Comp />
              </CompanionExtensionErrorBoundary>
            )
          })()}
        </div>
      </main>

      <nav
        className="flex shrink-0 border-t border-line bg-card"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        {visibleNavTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`pressable flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-extrabold tracking-tight ${
              tab === t.id ? 'text-ember' : 'text-ink-faint'
            }`}
          >
            <TabIcon id={t.id} />
            <span className="truncate">{t.label}</span>
          </button>
        ))}
      </nav>

      {unlockOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-scrim p-4 backdrop-blur-[3px]"
          onClick={() => setUnlockOpen(false)}
        >
          <form
            className="flex w-full max-w-xs flex-col gap-3 rounded-card bg-card p-5 shadow-float"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault()
              if (!pinDraft.trim()) return
              authMut.verifyPin.mutate(
                { pin: pinDraft.trim() },
                {
                  onSuccess: (res) => {
                    if (res.valid) {
                      setUnlockOpen(false)
                      setPinDraft('')
                      setPinErr(null)
                    } else {
                      setPinErr('Wrong PIN — try again')
                    }
                  }
                }
              )
            }}
          >
            <h2 className="font-display text-xl font-semibold">Unlock Wall Kiosk</h2>
            <p className="text-sm font-semibold text-ink-soft">
              Enter your Parent PIN here so kids at the calendar can&apos;t watch you type it.
            </p>
            <input
              type="password"
              inputMode="numeric"
              value={pinDraft}
              onChange={(e) => setPinDraft(e.target.value)}
              placeholder="Parent PIN"
              autoFocus
              className="rounded-xl border border-line bg-paper px-3 py-2.5 text-center text-xl font-bold tracking-widest outline-none focus:border-ember"
            />
            {pinErr && <p className="text-sm font-bold text-ember-deep">{pinErr}</p>}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setUnlockOpen(false)}
                className="pressable min-h-11 flex-1 rounded-xl bg-paper-deep text-sm font-extrabold text-ink-soft"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pinDraft.length < 4 || authMut.verifyPin.isPending}
                className="pressable min-h-11 flex-1 rounded-xl bg-ember text-sm font-extrabold text-white disabled:opacity-40"
              >
                Unlock
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

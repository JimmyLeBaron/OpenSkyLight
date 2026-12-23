import { useEffect, useRef, useState } from 'react'
import { isExtensionView, parseExtensionView } from '@shared/extensions'
import { useExtensions, usePushInvalidation, useSettings } from './api/hooks'
import {
  ExtensionErrorBoundary,
  useExtensionRegistry,
  useExtensionRuntimeSync
} from './extensions/extensionRuntime'
import { useTheme } from './lib/useTheme'
import { useUi } from './stores/uiStore'
import { HomeView } from './features/home/HomeView'
import { HomeBackdrop } from './features/home/HomeBackdrop'
import { CalendarSubBar, Header, Fab } from './features/shell/Header'
import { Sidebar } from './features/shell/Sidebar'
import { Toasts } from './features/shell/Toasts'
import { UpdateBanner } from './features/shell/UpdateBanner'
import { WeekView } from './features/calendar/WeekView'
import { DayView } from './features/calendar/DayView'
import { MonthView } from './features/calendar/MonthView'
import { AgendaView } from './features/calendar/AgendaView'
import { ChoresView } from './features/chores/ChoresView'
import { ListsView } from './features/lists/ListsView'
import { GoalsView } from './features/goals/GoalsView'
import { GratitudeView } from './features/gratitude/GratitudeView'
import { BargainsView } from './features/bargains/BargainsView'
import { MealieView } from './features/recipes/MealieView'
import { EventEditor } from './features/calendar/EventEditor'
import { SettingsSheet } from './features/settings/SettingsSheet'
import { KioskOverlays } from './features/kiosk/KioskOverlays'
import { OskTray } from './components/Osk'

function ExtensionPageView({ view }: { view: string }) {
  const parsed = parseExtensionView(view)
  const { data: extensions = [] } = useExtensions()
  const defs = useExtensionRegistry((s) => s.defs)
  if (!parsed) return null

  const ext = extensions.find((e) => e.id === parsed.extensionId)
  if (!ext || !ext.enabled) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <p className="font-display text-2xl font-semibold text-ink-soft">
          This extension is currently disabled or not installed.
        </p>
      </div>
    )
  }
  const Comp = defs[parsed.extensionId]?.pages?.[parsed.pageId]
  if (!Comp) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <p className="font-display text-2xl font-semibold text-ink-soft">Loading {ext.manifest.name}…</p>
      </div>
    )
  }
  return (
    <ExtensionErrorBoundary name={ext.manifest.name}>
      <Comp />
    </ExtensionErrorBoundary>
  )
}

export default function App() {
  usePushInvalidation()
  useExtensionRuntimeSync()
  useTheme()
  const view = useUi((s) => s.view)
  const { data: settings } = useSettings()

  // Apply the configured default screen once at boot (only if the user
  // hasn't already navigated away from the initial view).
  const bootApplied = useRef(false)
  // data-app-ready: the boot signal e2e tests (and humans debugging) can trust —
  // set the frame after settings load and the boot view is applied
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!settings || bootApplied.current) return
    bootApplied.current = true
    const state = useUi.getState()
    if (settings.defaultView !== state.view && state.view === 'home') {
      state.setView(settings.defaultView)
    }
    requestAnimationFrame(() => setReady(true))
  }, [settings])

  return (
    <div className="relative flex h-full flex-col" data-app-ready={ready ? 'true' : undefined}>
      <HomeBackdrop />
      <Header />
      <div className="relative z-10 flex min-h-0 flex-1">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <CalendarSubBar />
          <main className="min-h-0 flex-1">
            {view === 'home' && <HomeView />}
            {view === 'week' && <WeekView />}
            {view === 'day' && <DayView />}
            {view === 'month' && <MonthView />}
            {view === 'agenda' && <AgendaView />}
            {view === 'chores' && <ChoresView />}
            {view === 'lists' && <ListsView />}
            {view === 'goals' && <GoalsView />}
            {view === 'gratitude' && <GratitudeView />}
            {view === 'bargains' && <BargainsView />}
            {view === 'recipes' && <MealieView />}
            {isExtensionView(view) && <ExtensionPageView view={view} />}
          </main>
        </div>
      </div>
      {view !== 'chores' &&
        view !== 'lists' &&
        view !== 'goals' &&
        view !== 'gratitude' &&
        view !== 'bargains' &&
        view !== 'home' &&
        view !== 'recipes' &&
        !isExtensionView(view) && <Fab />}
      <EventEditor />
      <SettingsSheet />
      <OskTray />
      <Toasts />
      <UpdateBanner />
      <KioskOverlays />
    </div>
  )
}

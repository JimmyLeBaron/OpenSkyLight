import { useId, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { collectExtensionNavTabs, type ExtensionUpdateInfoDto, type InstalledExtensionDto } from '@shared/extensions'
import { DEFAULT_SETTINGS, PERSON_COLORS, type HomeBackgroundSetting, type OptionalNavTab } from '@shared/types'
import { HOME_GRADIENT_PRESETS, HOME_SOLID_SWATCHES } from '@shared/homeTheme'
import { rpc } from '../api/client'

function useCompanionInvalidate() {
  const qc = useQueryClient()
  return (keys: string[]) => {
    for (const k of keys) void qc.invalidateQueries({ queryKey: [k] })
  }
}

type CompanionSettingsTab =
  | 'general'
  | 'family'
  | 'calendars'
  | 'recipes'
  | 'familyHub'
  | 'goals'
  | 'gratitude'
  | 'extensions'

const COMPANION_SETTINGS_TABS: { id: CompanionSettingsTab; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'family', label: 'Family' },
  { id: 'calendars', label: 'Calendars' },
  { id: 'recipes', label: 'Recipes' },
  { id: 'familyHub', label: 'Family Hub' },
  { id: 'goals', label: 'Goals' },
  { id: 'gratitude', label: 'Gratitude' },
  { id: 'extensions', label: 'Extensions' }
]

export function SettingsPage() {
  const invalidate = useCompanionInvalidate()
  const [tab, setTab] = useState<CompanionSettingsTab>('general')
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const idPrefix = useId()
  const tabRefs = useRef<Partial<Record<CompanionSettingsTab, HTMLButtonElement | null>>>({})

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number): void => {
    let nextIdx: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (idx + 1) % COMPANION_SETTINGS_TABS.length
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp')
      nextIdx = (idx - 1 + COMPANION_SETTINGS_TABS.length) % COMPANION_SETTINGS_TABS.length
    else if (e.key === 'Home') nextIdx = 0
    else if (e.key === 'End') nextIdx = COMPANION_SETTINGS_TABS.length - 1
    if (nextIdx === null) return
    e.preventDefault()
    const nextTab = COMPANION_SETTINGS_TABS[nextIdx].id
    setTab(nextTab)
    tabRefs.current[nextTab]?.focus()
  }

  const { data: settings } = useQuery({
    queryKey: ['settings'],
    queryFn: () => rpc('settings:getAll', undefined)
  })
  const { data: people = [] } = useQuery({
    queryKey: ['people'],
    queryFn: () => rpc('people:list', undefined)
  })
  const { data: calendars = [] } = useQuery({
    queryKey: ['calendars'],
    queryFn: () => rpc('calendars:list', undefined)
  })
  const { data: googleStatus } = useQuery({
    queryKey: ['googleStatus'],
    queryFn: () => rpc('google:getStatus', undefined)
  })
  const { data: caldavStatus } = useQuery({
    queryKey: ['caldavStatus'],
    queryFn: () => rpc('caldav:getStatus', undefined)
  })
  const { data: mealSyncStatus } = useQuery({
    queryKey: ['mealSyncStatus'],
    queryFn: () => rpc('meals:getSyncStatus', undefined)
  })
  const { data: familyHubStatus } = useQuery({
    queryKey: ['familyHubStatus'],
    queryFn: () => rpc('familyHub:getStatus', undefined)
  })
  const { data: extensions = [] } = useQuery({
    queryKey: ['companionExtensions'],
    queryFn: () => rpc('extensions:list', undefined)
  })
  const { data: brightness } = useQuery({
    queryKey: ['kioskBrightness'],
    queryFn: () => rpc('kiosk:getBrightness', undefined),
    staleTime: 10_000
  })
  const setBrightness = useMutation({
    mutationFn: (value: number) => rpc('kiosk:setBrightness', { value }),
    onSuccess: () => invalidate(['kioskBrightness'])
  })

  const patchSettings = useMutation({
    mutationFn: (patch: Parameters<typeof rpc<'settings:set'>>[1]['patch']) =>
      rpc('settings:set', { patch }),
    onSuccess: () => {
      invalidate(['settings'])
      setStatusMsg('Settings saved to kiosk.')
    }
  })

  const syncNow = useMutation({
    mutationFn: () => rpc('sync:now', undefined),
    onSuccess: () => setStatusMsg('Calendar sync started.')
  })

  const panelId = `${idPrefix}-panel`

  return (
    <div className="flex flex-col gap-4 pb-6">
      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-ink"
        >
          {statusMsg}
        </div>
      )}

      <div
        role="tablist"
        aria-label="Settings sections"
        className="flex flex-nowrap items-center gap-1 overflow-x-auto rounded-2xl bg-paper-deep/70 p-1.5"
      >
        {COMPANION_SETTINGS_TABS.map((t, idx) => {
          const active = tab === t.id
          return (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[t.id] = el
              }}
              id={`${idPrefix}-tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={panelId}
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(t.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={`pressable min-h-10 shrink-0 whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-extrabold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
                active
                  ? 'bg-card text-ink shadow-card ring-1 ring-line'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          )
        })}
      </div>

      <div
        role="tabpanel"
        id={panelId}
        aria-labelledby={`${idPrefix}-tab-${tab}`}
        className="flex flex-col gap-5"
      >
        {tab === 'general' && (
          <>
            {settings && (
              <DisplaySection
                settings={settings}
                onSave={(patch) => patchSettings.mutate(patch)}
                brightness={brightness ?? null}
                onBrightnessChange={(value) => setBrightness.mutate(value)}
              />
            )}
            {settings && (
              <NavigationTabsPhoneSection
                visibleTabs={settings.visibleTabs ?? DEFAULT_SETTINGS.visibleTabs}
                extensionNavTabs={settings.extensionNavTabs ?? DEFAULT_SETTINGS.extensionNavTabs}
                extensions={extensions}
                onSave={(patch) => patchSettings.mutate(patch)}
              />
            )}
            {settings && (
              <ClockFormatSection
                timeFormat={settings.timeFormat}
                onSave={(patch) => patchSettings.mutate(patch)}
              />
            )}
            {settings && (
              <WeatherSection
                currentLabel={settings.weather?.label ?? null}
                onSelect={(loc) => patchSettings.mutate({ weather: loc })}
              />
            )}
          </>
        )}

        {tab === 'family' && (
          <FamilyPhoneSection
            people={people}
            onRefresh={() => invalidate(['people'])}
          />
        )}

        {tab === 'calendars' && (
          <>
            {settings && (
              <CalendarPrefsSection
                weekStartsOn={settings.weekStartsOn}
                onSave={(patch) => patchSettings.mutate(patch)}
              />
            )}
            <CalendarsListSection
              calendars={calendars}
              onSyncNow={() => syncNow.mutate()}
              syncing={syncNow.isPending}
              onRefresh={() => invalidate(['calendars'])}
              onNotify={setStatusMsg}
            />
            <CaldavPhoneSection
              accounts={caldavStatus?.accounts ?? []}
              onNotify={setStatusMsg}
              onRefresh={() => invalidate(['caldavStatus', 'calendars', 'caldavRemote'])}
            />
            <GooglePhoneSection
              status={googleStatus ?? null}
              onNotify={setStatusMsg}
              onRefresh={() => invalidate(['googleStatus', 'calendars', 'googleRemote'])}
            />
          </>
        )}

        {tab === 'recipes' && (
          <>
            {settings && (
              <RecipesAppPhoneSection
                settings={settings}
                onSave={(patch) => patchSettings.mutate(patch)}
              />
            )}
            <MealSyncPhoneSection
              recipesMode={settings?.recipesMode ?? mealSyncStatus?.recipesMode ?? 'paprika'}
              status={mealSyncStatus ?? null}
              onNotify={setStatusMsg}
              onRefresh={() => invalidate(['mealSyncStatus'])}
            />
          </>
        )}

        {tab === 'familyHub' && (
          <FamilyHubPhoneSection
            status={familyHubStatus ?? null}
            onNotify={setStatusMsg}
            onRefresh={() => invalidate(['familyHubStatus', 'templeMonth', 'gratitudeHouseholds', 'gratitudeTree'])}
          />
        )}

        {tab === 'goals' && (
          <GoalsPhoneSection
            status={familyHubStatus ?? null}
            onOpenFamilyHub={() => setTab('familyHub')}
          />
        )}

        {tab === 'gratitude' && settings && (
          <>
            <GratitudePhoneSection
              gratitude={settings.gratitude ?? { shareWithFamily: true, pinGateAdd: false }}
              onSave={(gratitude) => patchSettings.mutate({ gratitude })}
            />
            {(settings.gratitude?.shareWithFamily ?? true) && familyHubStatus && !familyHubStatus.connected && (
              <section className="rounded-2xl border-2 border-ember-soft bg-card p-4 shadow-card">
                <p className="mb-3 text-sm font-bold text-ink">
                  Connect to Family Hub to share your Gratitude Tree with extended family.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('familyHub')}
                  className="pressable min-h-11 rounded-xl bg-ember px-4 text-sm font-extrabold text-white"
                >
                  Connect Family Hub
                </button>
              </section>
            )}
          </>
        )}

        {tab === 'extensions' && (
          <ExtensionsPhoneSection
            onNotify={setStatusMsg}
            onRefresh={() => invalidate(['companionExtensions', 'settings'])}
          />
        )}
      </div>
    </div>
  )
}

function DisplaySection({
  settings,
  onSave,
  brightness,
  onBrightnessChange
}: {
  settings: Awaited<ReturnType<typeof rpc<'settings:getAll'>>>
  onSave: (patch: Parameters<typeof rpc<'settings:set'>>[1]['patch']) => void
  brightness: { supported: boolean; value: number | null; error?: string } | null
  onBrightnessChange: (value: number) => void
}) {
  const [brightnessDraft, setBrightnessDraft] = useState<number | null>(null)
  const brightnessId = useId()
  const displayBrightness = brightnessDraft ?? brightness?.value ?? 50

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <h2 className="mb-3 font-display text-lg font-semibold">Display</h2>
      <div className="flex flex-col gap-4">
        <fieldset>
          <legend className="mb-1.5 text-sm font-extrabold text-ink-soft">Appearance</legend>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
                { value: 'auto', label: 'Sun Auto' }
              ] as const
            ).map((opt) => (
              <label
                key={opt.value}
                className={`relative flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 px-2 text-sm font-bold ${
                  settings.theme === opt.value
                    ? 'border-ember bg-ember/12 text-ember-deep'
                    : 'border-line bg-paper text-ink-soft'
                }`}
              >
                <input
                  type="radio"
                  name="theme"
                  value={opt.value}
                  checked={settings.theme === opt.value}
                  onChange={() => onSave({ theme: opt.value })}
                  className="sr-only"
                />
                {opt.label}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-col gap-1.5 border-t border-line/60 pt-4">
          <span className="text-sm font-extrabold text-ink-soft">Navigation Layout</span>
          <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-paper-deep p-1">
            {(
              [
                { value: 'horizontal', label: 'Horizontal (top)' },
                { value: 'vertical', label: 'Vertical (left)' }
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => onSave({ navLayout: opt.value })}
                className={`min-h-11 rounded-xl px-2 text-sm font-extrabold transition-colors ${
                  (settings.navLayout ?? 'horizontal') === opt.value
                    ? 'bg-card text-ink shadow-sm'
                    : 'text-ink-soft'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="text-xs font-semibold text-ink-faint">
            Choose whether navigation tabs sit along the top bar or in a left vertical sidebar.
          </p>
        </div>

        <CompanionHomeBackgroundControls
          current={settings.homeBackground ?? DEFAULT_SETTINGS.homeBackground}
          onSave={(homeBackground) => onSave({ homeBackground })}
        />

        <div className="flex flex-col gap-1.5 border-t border-line/60 pt-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-extrabold text-ink-soft">Kiosk Text Size</span>
            <span className="text-sm font-extrabold tabular-nums text-ink-soft">
              {Math.round((settings.textScale ?? 1) * 100)}%
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={(settings.textScale ?? 1) <= 0.85}
              onClick={() =>
                onSave({
                  textScale: Math.max(0.85, Math.round(((settings.textScale ?? 1) - 0.05) * 20) / 20)
                })
              }
              className="pressable min-h-11 flex-1 rounded-xl border border-line bg-paper text-base font-extrabold text-ink disabled:opacity-35"
            >
              A−
            </button>
            <button
              type="button"
              disabled={(settings.textScale ?? 1) >= 1.35}
              onClick={() =>
                onSave({
                  textScale: Math.min(1.35, Math.round(((settings.textScale ?? 1) + 0.05) * 20) / 20)
                })
              }
              className="pressable min-h-11 flex-1 rounded-xl border border-line bg-paper text-base font-extrabold text-ink disabled:opacity-35"
            >
              A+
            </button>
            <button
              type="button"
              disabled={Math.round((settings.textScale ?? 1) * 100) === 100}
              onClick={() => onSave({ textScale: 1 })}
              className="pressable min-h-11 rounded-xl border border-line bg-paper-deep px-3 text-sm font-extrabold text-ink-soft disabled:opacity-35"
            >
              Reset
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5 border-t border-line/60 pt-4">
          <div className="flex items-center justify-between">
            <label htmlFor={brightnessId} className="text-sm font-extrabold text-ink-soft">
              Display Brightness
            </label>
            <span className="text-sm font-extrabold tabular-nums text-ink-soft">
              {brightness?.supported ? `${displayBrightness}%` : 'Unavailable'}
            </span>
          </div>
          {brightness?.supported ? (
            <input
              id={brightnessId}
              type="range"
              min={0}
              max={100}
              step={1}
              value={displayBrightness}
              onChange={(e) => setBrightnessDraft(Number(e.target.value))}
              onPointerUp={(e) => {
                const v = Number((e.target as HTMLInputElement).value)
                setBrightnessDraft(null)
                onBrightnessChange(v)
              }}
              onKeyUp={(e) => {
                const v = Number((e.target as HTMLInputElement).value)
                setBrightnessDraft(null)
                onBrightnessChange(v)
              }}
              className="h-12 w-full cursor-pointer accent-ember"
            />
          ) : (
            <p className="text-xs font-semibold text-ink-faint">
              {brightness?.error ?? 'No DDC/CI external display detected.'}
            </p>
          )}
        </div>
      </div>
    </section>
  )
}

const COMPANION_NAV_TAB_TOGGLES: { id: OptionalNavTab; label: string; description: string }[] = [
  { id: 'chores', label: 'Chores', description: 'Daily chores and star rewards' },
  { id: 'lists', label: 'Lists', description: 'Household shopping and to-do lists' },
  { id: 'goals', label: 'Goals', description: 'Temple attendance and scripture study' },
  { id: 'gratitude', label: 'Gratitude Tree', description: 'Family gratitude leaves and recordings' },
  { id: 'bargains', label: 'Deals', description: 'Shared grocery store bargain finds' },
  { id: 'recipes', label: 'Recipes', description: 'Quick launcher for Paprika or Mealie' }
]

function NavigationTabsPhoneSection({
  visibleTabs,
  extensionNavTabs,
  extensions,
  onSave
}: {
  visibleTabs: Record<OptionalNavTab, boolean>
  extensionNavTabs: Record<string, boolean>
  extensions: InstalledExtensionDto[]
  onSave: (patch: Parameters<typeof rpc<'settings:set'>>[1]['patch']) => void
}) {
  const extNavTabs = collectExtensionNavTabs(extensions)
  const surfaceLabel = (kiosk: boolean, companion: boolean): string =>
    kiosk && companion ? 'Kiosk & Phone Companion' : kiosk ? 'Kiosk top bar' : 'Phone Companion'

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <h2 className="mb-1 font-display text-lg font-semibold">Navigation Tabs</h2>
      <p className="mb-3 text-xs font-semibold text-ink-soft">
        Choose which app tabs appear on the kiosk and Phone Companion. Home, Calendar/Agenda, and Settings are always
        shown.
      </p>
      <div className="flex flex-col gap-2">
        {COMPANION_NAV_TAB_TOGGLES.map((tab) => (
          <label
            key={tab.id}
            className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl bg-paper px-3 py-2"
          >
            <div className="min-w-0 flex-1">
              <div className="text-sm font-extrabold text-ink">{tab.label}</div>
              <div className="text-xs font-semibold text-ink-soft">{tab.description}</div>
            </div>
            <input
              type="checkbox"
              {...({ switch: '' } as Record<string, string>)}
              checked={visibleTabs[tab.id] !== false}
              onChange={(e) => onSave({ visibleTabs: { ...visibleTabs, [tab.id]: e.target.checked } })}
              aria-label={`Show ${tab.label} tab`}
              className="h-5 w-9 shrink-0 accent-ember"
            />
          </label>
        ))}
        {extNavTabs.length > 0 && (
          <>
            <div className="pt-2 text-xs font-extrabold tracking-wide text-ink-faint uppercase">
              Extension Tabs
            </div>
            {extNavTabs.map((tab) => (
              <label
                key={tab.id}
                className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl bg-paper px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-extrabold text-ink">{tab.label}</span>
                    <span className="rounded-full bg-ember/15 px-2 py-0.5 text-[10px] font-extrabold text-ember-deep">
                      Extension
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-ink-soft">
                    {tab.extensionName} · {surfaceLabel(tab.kiosk, tab.companion)}
                  </div>
                </div>
                <input
                  type="checkbox"
                  {...({ switch: '' } as Record<string, string>)}
                  checked={extensionNavTabs[tab.id] !== false}
                  onChange={(e) =>
                    onSave({ extensionNavTabs: { ...extensionNavTabs, [tab.id]: e.target.checked } })
                  }
                  aria-label={`Show ${tab.label} tab`}
                  className="h-5 w-9 shrink-0 accent-ember"
                />
              </label>
            ))}
          </>
        )}
      </div>
    </section>
  )
}

function ClockFormatSection({
  timeFormat,
  onSave
}: {
  timeFormat: '12h' | '24h'
  onSave: (patch: Parameters<typeof rpc<'settings:set'>>[1]['patch']) => void
}) {
  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <h2 className="mb-3 font-display text-lg font-semibold">Clock &amp; Format</h2>
      <fieldset>
        <legend className="mb-1.5 text-sm font-extrabold text-ink-soft">Time Format</legend>
        <div className="grid grid-cols-2 gap-2">
          {(['12h', '24h'] as const).map((fmt) => (
            <label
              key={fmt}
              className={`relative flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 text-sm font-bold ${
                timeFormat === fmt
                  ? 'border-ember bg-ember/12 text-ember-deep'
                  : 'border-line bg-paper text-ink-soft'
              }`}
            >
              <input
                type="radio"
                name="timeFormat"
                value={fmt}
                checked={timeFormat === fmt}
                onChange={() => onSave({ timeFormat: fmt })}
                className="sr-only"
              />
              {fmt}
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  )
}

function CalendarPrefsSection({
  weekStartsOn,
  onSave
}: {
  weekStartsOn: 0 | 1
  onSave: (patch: Parameters<typeof rpc<'settings:set'>>[1]['patch']) => void
}) {
  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <h2 className="mb-3 font-display text-lg font-semibold">Calendar Preferences</h2>
      <fieldset>
        <legend className="mb-1.5 text-sm font-extrabold text-ink-soft">Week Starts</legend>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { value: 0, label: 'Sun' },
              { value: 1, label: 'Mon' }
            ] as const
          ).map((opt) => (
            <label
              key={opt.value}
              className={`relative flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 text-sm font-bold ${
                weekStartsOn === opt.value
                  ? 'border-ember bg-ember/12 text-ember-deep'
                  : 'border-line bg-paper text-ink-soft'
              }`}
            >
              <input
                type="radio"
                name="weekStartsOn"
                value={opt.value}
                checked={weekStartsOn === opt.value}
                onChange={() => onSave({ weekStartsOn: opt.value })}
                className="sr-only"
              />
              {opt.label}
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  )
}

function RecipesAppPhoneSection({
  settings,
  onSave
}: {
  settings: Awaited<ReturnType<typeof rpc<'settings:getAll'>>>
  onSave: (patch: Parameters<typeof rpc<'settings:set'>>[1]['patch']) => void
}) {
  const [mealieUrl, setMealieUrl] = useState(settings.mealieUrl)
  const mealieInputId = useId()

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <h2 className="mb-3 font-display text-lg font-semibold">Recipes App</h2>
      <div className="flex flex-col gap-4">
        <fieldset>
          <legend className="mb-1.5 text-sm font-extrabold text-ink-soft">Default Recipes App</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { value: 'paprika', label: 'Paprika' },
                { value: 'mealie', label: 'Mealie' }
              ] as const
            ).map((opt) => (
              <label
                key={opt.value}
                className={`relative flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 px-3 text-sm font-bold ${
                  settings.recipesMode === opt.value
                    ? 'border-ember bg-ember/12 text-ember-deep'
                    : 'border-line bg-paper text-ink-soft'
                }`}
              >
                <input
                  type="radio"
                  name="recipesMode"
                  value={opt.value}
                  checked={settings.recipesMode === opt.value}
                  onChange={() => onSave({ recipesMode: opt.value })}
                  className="sr-only"
                />
                {opt.label}
              </label>
            ))}
          </div>
        </fieldset>

        {settings.recipesMode === 'mealie' && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (mealieUrl.trim()) onSave({ mealieUrl: mealieUrl.trim() })
            }}
            className="flex flex-col gap-2 border-t border-line/60 pt-4"
          >
            <label htmlFor={mealieInputId} className="text-sm font-extrabold text-ink-soft">
              Mealie Server URL
            </label>
            <input
              id={mealieInputId}
              name="mealieUrl"
              type="url"
              inputMode="url"
              autoComplete="url"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="done"
              required
              value={mealieUrl}
              onChange={(e) => setMealieUrl(e.target.value)}
              className="min-h-12 w-full rounded-xl border-2 border-line bg-paper px-3 text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            />
            <button
              type="submit"
              className="pressable min-h-12 rounded-xl bg-ember px-4 text-sm font-extrabold text-white"
            >
              Save Mealie URL
            </button>
          </form>
        )}
      </div>
    </section>
  )
}

function GoalsPhoneSection({
  status,
  onOpenFamilyHub
}: {
  status: {
    connected: boolean
    groupName: string | null
    displayName: string | null
  } | null
  onOpenFamilyHub: () => void
}) {
  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">Shared Temple Attendance</h2>
          <span className="rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-extrabold text-ink-soft">
            {status?.connected ? status.groupName ?? 'Connected' : 'Not connected'}
          </span>
        </div>
        <p className="mb-3 text-sm font-semibold text-ink-soft">
          {status?.connected
            ? `Household "${status.displayName}" is connected. Temple attendance stays strictly anonymous.`
            : 'Connect to Family Hub to join your extended family’s anonymous monthly Temple attendance goal.'}
        </p>
        <button
          type="button"
          onClick={onOpenFamilyHub}
          className={`pressable min-h-11 rounded-xl px-4 text-sm font-extrabold ${
            status?.connected ? 'bg-paper-deep text-ink' : 'bg-ember text-white'
          }`}
        >
          {status?.connected ? 'Manage Family Hub' : 'Connect Family Hub'}
        </button>
      </section>

      <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
        <h2 className="mb-1 font-display text-lg font-semibold">Scripture Study</h2>
        <p className="text-sm font-semibold text-ink-soft">
          Monthly Temple goals and local Scripture Study rows are managed directly in the Goals tab.
        </p>
      </section>
    </div>
  )
}

function MealSyncPhoneSection({
  recipesMode,
  status,
  onNotify,
  onRefresh
}: {
  recipesMode: 'paprika' | 'mealie'
  status: Awaited<ReturnType<typeof rpc<'meals:getSyncStatus'>>> | null
  onNotify: (msg: string) => void
  onRefresh: () => void
}) {
  const [mealieToken, setMealieToken] = useState('')
  const [paprikaEmail, setPaprikaEmail] = useState('')
  const [paprikaPassword, setPaprikaPassword] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const mealieTokenId = useId()
  const paprikaEmailId = useId()
  const paprikaPassId = useId()

  const saveMealieToken = useMutation({
    mutationFn: (token: string | null) => rpc('meals:setMealieToken', { token }),
    onSuccess: (_data, token) => {
      setMealieToken('')
      setErrorMsg(null)
      onNotify(token ? 'Mealie API token saved and sync started.' : 'Mealie API token cleared.')
      onRefresh()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to save Mealie token')
  })

  const connectPaprika = useMutation({
    mutationFn: () => rpc('meals:connectPaprika', { email: paprikaEmail.trim(), password: paprikaPassword }),
    onSuccess: (res) => {
      setPaprikaEmail('')
      setPaprikaPassword('')
      setErrorMsg(null)
      onNotify(`Connected Paprika (${res.email}) and started sync.`)
      onRefresh()
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Paprika sign-in failed')
  })

  const disconnectPaprika = useMutation({
    mutationFn: () => rpc('meals:disconnectPaprika', undefined),
    onSuccess: () => {
      setErrorMsg(null)
      onNotify('Disconnected Paprika.')
      onRefresh()
    }
  })

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-semibold">Meal Plan Sync</h2>
        <span className="rounded-full bg-paper-deep px-3 py-1 text-xs font-extrabold text-ink-soft">
          Active: {recipesMode === 'mealie' ? 'Mealie' : 'Paprika'}
        </span>
      </div>
      <p className="mb-3 text-xs font-semibold text-ink-soft">
        Syncs your meal plan for the active Recipes app into the kiosk&apos;s Meals Today card.
      </p>

      {(errorMsg || status?.lastError) && (
        <p role="status" aria-live="polite" className="mb-3 rounded-xl bg-ember/10 px-3 py-2 text-xs font-bold text-ember-deep">
          {errorMsg ?? status?.lastError}
        </p>
      )}

      <div className="flex flex-col gap-4">
        {recipesMode === 'mealie' && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (mealieToken.trim()) saveMealieToken.mutate(mealieToken.trim())
            }}
            className="flex flex-col gap-2 rounded-xl border border-line bg-paper p-3"
          >
            <div className="flex items-center justify-between">
              <label htmlFor={mealieTokenId} className="text-sm font-extrabold text-ink">
                Mealie API Token
              </label>
              <span className="text-xs font-bold text-ink-faint">
                {status?.mealieConfigured ? 'Configured' : 'Not set'}
              </span>
            </div>
            <input
              id={mealieTokenId}
              name="mealieToken"
              type="password"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={status?.mealieConfigured ? 'Enter new token to replace' : 'Paste Mealie long-lived API token'}
              value={mealieToken}
              onChange={(e) => setMealieToken(e.target.value)}
              className="min-h-12 w-full rounded-xl border-2 border-line bg-card px-3 text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                disabled={!mealieToken.trim() || saveMealieToken.isPending}
                className="pressable min-h-12 flex-1 rounded-xl bg-ember px-4 text-sm font-extrabold text-white disabled:opacity-50"
              >
                {saveMealieToken.isPending ? 'Saving…' : 'Save Mealie Token'}
              </button>
              {status?.mealieConfigured && (
                <button
                  type="button"
                  onClick={() => saveMealieToken.mutate(null)}
                  disabled={saveMealieToken.isPending}
                  className="pressable min-h-12 rounded-xl border-2 border-line bg-card px-4 text-sm font-bold text-ink-soft"
                >
                  Clear
                </button>
              )}
            </div>
          </form>
        )}

        {recipesMode === 'paprika' && (
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-paper p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-ink">Paprika Cloud Sync</span>
              <span className="text-xs font-bold text-ink-faint">
                {status?.paprikaEmail ? status.paprikaEmail : 'Not connected'}
              </span>
            </div>
            {status?.paprikaEmail ? (
              <button
                type="button"
                onClick={() => disconnectPaprika.mutate()}
                disabled={disconnectPaprika.isPending}
                className="pressable min-h-12 rounded-xl border-2 border-ember-soft bg-card px-4 text-sm font-extrabold text-ember-deep"
              >
                {disconnectPaprika.isPending ? 'Disconnecting…' : 'Disconnect Paprika'}
              </button>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (paprikaEmail.trim() && paprikaPassword) connectPaprika.mutate()
                }}
                className="flex flex-col gap-2"
              >
                <label htmlFor={paprikaEmailId} className="text-xs font-extrabold text-ink-soft">
                  Paprika Email
                </label>
                <input
                  id={paprikaEmailId}
                  name="paprikaEmail"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  value={paprikaEmail}
                  onChange={(e) => setPaprikaEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="min-h-12 w-full rounded-xl border-2 border-line bg-card px-3 text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                />
                <label htmlFor={paprikaPassId} className="text-xs font-extrabold text-ink-soft">
                  Paprika Password
                </label>
                <input
                  id={paprikaPassId}
                  name="paprikaPassword"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={paprikaPassword}
                  onChange={(e) => setPaprikaPassword(e.target.value)}
                  placeholder="Paprika Cloud Sync password"
                  className="min-h-12 w-full rounded-xl border-2 border-line bg-card px-3 text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                />
                <button
                  type="submit"
                  disabled={!paprikaEmail.trim() || !paprikaPassword || connectPaprika.isPending}
                  className="pressable min-h-12 rounded-xl bg-ember px-4 text-sm font-extrabold text-white disabled:opacity-50"
                >
                  {connectPaprika.isPending ? 'Signing in…' : 'Connect Paprika'}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function WeatherSection({
  currentLabel,
  onSelect
}: {
  currentLabel: string | null
  onSelect: (loc: { lat: number; lon: number; label: string }) => void
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<{ label: string; lat: number; lon: number }[]>([])
  const searchId = useId()

  const search = useMutation({
    mutationFn: (q: string) => rpc('weather:searchCity', { query: q }),
    onSuccess: (data) => setResults(data)
  })

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <h2 className="mb-1 font-display text-lg font-semibold">Weather Location</h2>
      <p className="mb-3 text-sm font-semibold text-ink-faint">
        Current: {currentLabel ?? 'Not set'}
      </p>
      <search>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (query.trim().length >= 2) search.mutate(query.trim())
          }}
          className="relative flex gap-2"
        >
          <label htmlFor={searchId} className="sr-only">
            City name
          </label>
          <input
            id={searchId}
            name="city"
            type="search"
            enterKeyHint="search"
            placeholder="Search city (e.g. Denver, CO)"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="min-h-12 flex-1 rounded-xl border-2 border-line bg-paper px-3 text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          />
          <button
            type="submit"
            disabled={search.isPending}
            className="pressable min-h-12 rounded-xl bg-paper-deep px-4 text-sm font-extrabold text-ink"
          >
            {search.isPending ? '…' : 'Search'}
          </button>
        </form>
      </search>
      {results.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1.5">
          {results.map((r) => (
            <li key={`${r.lat},${r.lon}`}>
              <button
                type="button"
                onClick={() => {
                  onSelect(r)
                  setResults([])
                  setQuery('')
                }}
                className="pressable flex min-h-12 w-full items-center rounded-xl border border-line bg-paper px-3 text-left text-sm font-bold text-ink"
              >
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function CaldavPhoneSection({
  accounts,
  onNotify,
  onRefresh
}: {
  accounts: { id: string; serverUrl: string; username: string; error: string | null }[]
  onNotify: (msg: string) => void
  onRefresh: () => void
}) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [serverUrl, setServerUrl] = useState('https://caldav.icloud.com/')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const userId = useId()
  const pwId = useId()
  const srvId = useId()

  const { data: remoteCals = [], isLoading: loadingRemote } = useQuery({
    queryKey: ['caldavRemote', expandedId],
    queryFn: () => rpc('caldav:listRemoteCalendars', { accountId: expandedId! }),
    enabled: expandedId !== null
  })

  const connect = useMutation({
    mutationFn: () =>
      rpc('caldav:connect', {
        serverUrl: serverUrl.trim() || undefined,
        username: username.trim(),
        password: password.trim()
      }),
    onSuccess: (res) => {
      setUsername('')
      setPassword('')
      setErr(null)
      setExpandedId(res.id)
      onRefresh()
      onNotify(`Connected iCloud (${res.username}). Choose calendars below.`)
    },
    onError: (e) => setErr(e instanceof Error ? e.message : 'Connection failed')
  })

  const disconnect = useMutation({
    mutationFn: (accountId: string) => rpc('caldav:disconnect', { accountId }),
    onSuccess: () => {
      setExpandedId(null)
      onRefresh()
    }
  })

  const toggleCal = useMutation({
    mutationFn: (input: Parameters<typeof rpc<'caldav:setCalendarSelected'>>[1]) =>
      rpc('caldav:setCalendarSelected', input),
    onSuccess: () => onRefresh()
  })

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <h2 className="mb-1 font-display text-lg font-semibold">Apple iCloud / CalDAV (Two-Way)</h2>
      <p className="mb-3 text-sm font-semibold text-ink-faint">
        Use your Apple ID and an app-specific password from account.apple.com.
      </p>

      {accounts.map((acc) => (
        <div key={acc.id} className="mb-3 rounded-xl border border-line bg-paper p-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-extrabold">{acc.username}</div>
              {acc.error && <div className="text-xs font-bold text-ember-deep">{acc.error}</div>}
            </div>
            <button
              type="button"
              onClick={() => setExpandedId(expandedId === acc.id ? null : acc.id)}
              className="pressable min-h-11 rounded-xl border border-line bg-card px-3 text-xs font-extrabold"
            >
              {expandedId === acc.id ? 'Hide' : 'Calendars'}
            </button>
            <button
              type="button"
              onClick={() => disconnect.mutate(acc.id)}
              className="pressable min-h-11 rounded-xl border border-ember-soft px-3 text-xs font-extrabold text-ember-deep"
            >
              Remove
            </button>
          </div>
          {expandedId === acc.id && (
            <div className="mt-3 flex flex-col gap-2">
              {loadingRemote && <p className="text-xs font-bold text-ink-faint">Loading calendars…</p>}
              {remoteCals.map((rc) => (
                <label
                  key={rc.url}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-card px-3 py-2"
                >
                  <span className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: rc.color }} />
                  <span className="min-w-0 flex-1 truncate text-sm font-bold">{rc.name}</span>
                  <input
                    type="checkbox"
                    {...({ switch: '' } as Record<string, string>)}
                    checked={rc.selected}
                    onChange={(e) =>
                      toggleCal.mutate({
                        accountId: acc.id,
                        caldavUrl: rc.url,
                        name: rc.name,
                        color: rc.color,
                        readOnly: rc.readOnly,
                        selected: e.target.checked
                      })
                    }
                    className="h-5 w-9 accent-ember"
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      ))}

      <form
        onSubmit={(e) => {
          e.preventDefault()
          setErr(null)
          connect.mutate()
        }}
        className="flex flex-col gap-3"
      >
        {err && (
          <p role="alert" className="text-sm font-bold text-ember-deep">
            {err}
          </p>
        )}
        <div>
          <label htmlFor={userId} className="mb-1 block text-sm font-extrabold text-ink-soft">
            Apple ID / Username
          </label>
          <input
            id={userId}
            name="username"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="next"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="min-h-12 w-full rounded-xl border-2 border-line bg-paper px-3 text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          />
        </div>

        <div>
          <div className="mb-1 flex items-center justify-between">
            <label htmlFor={pwId} className="text-sm font-extrabold text-ink-soft">
              App-Specific Password
            </label>
            <button
              type="button"
              aria-pressed={showPw}
              onClick={() => setShowPw((v) => !v)}
              className="text-xs font-extrabold text-ember-deep"
            >
              {showPw ? 'Hide' : 'Show'}
            </button>
          </div>
          <input
            id={pwId}
            name="password"
            type={showPw ? 'text' : 'password'}
            autoComplete="current-password"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="done"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="min-h-12 w-full rounded-xl border-2 border-line bg-paper px-3 text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          />
        </div>

        <div>
          <label htmlFor={srvId} className="mb-1 block text-sm font-extrabold text-ink-soft">
            Server URL
          </label>
          <input
            id={srvId}
            name="serverUrl"
            type="url"
            inputMode="url"
            autoComplete="url"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            className="min-h-12 w-full rounded-xl border-2 border-line bg-paper px-3 text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
          />
        </div>

        <button
          type="submit"
          disabled={connect.isPending}
          className="pressable min-h-12 rounded-xl bg-ember px-4 text-sm font-extrabold text-white"
        >
          {connect.isPending ? 'Connecting…' : 'Connect iCloud / CalDAV'}
        </button>
      </form>
    </section>
  )
}

function GooglePhoneSection({
  status,
  onNotify,
  onRefresh
}: {
  status: Awaited<ReturnType<typeof rpc<'google:getStatus'>>> | null
  onNotify: (msg: string) => void
  onRefresh: () => void
}) {
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [authUrl, setAuthUrl] = useState<string | null>(null)
  const [pastedUrl, setPastedUrl] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const cidId = useId()
  const csecId = useId()
  const pasteId = useId()

  const { data: remoteCals = [], isLoading: loadingRemote } = useQuery({
    queryKey: ['googleRemote', expandedId],
    queryFn: () => rpc('google:listRemoteCalendars', { accountId: expandedId! }),
    enabled: expandedId !== null
  })

  const saveCreds = useMutation({
    mutationFn: () => rpc('google:setCredentials', { clientId: clientId.trim(), clientSecret: clientSecret.trim() }),
    onSuccess: () => {
      setErr(null)
      onRefresh()
      onNotify('Google OAuth credentials saved.')
    },
    onError: (e) => setErr(e instanceof Error ? e.message : 'Invalid credentials')
  })

  const startPhone = useMutation({
    mutationFn: () => rpc('google:startPhoneAuth', undefined),
    onSuccess: (res) => {
      setErr(null)
      setAuthUrl(res.authUrl)
    },
    onError: (e) => setErr(e instanceof Error ? e.message : 'Could not start sign-in')
  })

  const finishPhone = useMutation({
    mutationFn: () => rpc('google:finishPhoneAuth', { redirectUrl: pastedUrl.trim() }),
    onSuccess: (res) => {
      setAuthUrl(null)
      setPastedUrl('')
      setErr(null)
      onRefresh()
      onNotify(`Connected Google (${res.email}). Choose calendars below.`)
    },
    onError: (e) => setErr(e instanceof Error ? e.message : 'Failed to finish sign-in')
  })

  const disconnect = useMutation({
    mutationFn: (accountId: string) => rpc('google:disconnect', { accountId }),
    onSuccess: () => {
      setExpandedId(null)
      onRefresh()
    }
  })

  const toggleCal = useMutation({
    mutationFn: (input: Parameters<typeof rpc<'google:setCalendarSelected'>>[1]) =>
      rpc('google:setCalendarSelected', input),
    onSuccess: () => onRefresh()
  })

  if (!status) return null

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <h2 className="mb-1 font-display text-lg font-semibold">Google Calendar (Two-Way)</h2>
      {err && (
        <p role="alert" className="mb-2 text-sm font-bold text-ember-deep">
          {err}
        </p>
      )}

      {!status.configured ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            saveCreds.mutate()
          }}
          className="flex flex-col gap-3"
        >
          <p className="text-sm font-semibold text-ink-faint">
            Paste your Google Cloud Desktop OAuth Client ID and Secret to sign in from your phone.
          </p>
          <div>
            <label htmlFor={cidId} className="mb-1 block text-sm font-extrabold text-ink-soft">
              OAuth Client ID
            </label>
            <input
              id={cidId}
              name="clientId"
              type="text"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className="min-h-12 w-full rounded-xl border-2 border-line bg-paper px-3 text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            />
          </div>
          <div>
            <label htmlFor={csecId} className="mb-1 block text-sm font-extrabold text-ink-soft">
              OAuth Client Secret
            </label>
            <input
              id={csecId}
              name="clientSecret"
              type="password"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              className="min-h-12 w-full rounded-xl border-2 border-line bg-paper px-3 text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            />
          </div>
          <button
            type="submit"
            disabled={saveCreds.isPending}
            className="pressable min-h-12 rounded-xl bg-ember px-4 text-sm font-extrabold text-white"
          >
            Save Credentials
          </button>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          {status.accounts.map((acc) => (
            <div key={acc.id} className="rounded-xl border border-line bg-paper p-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-extrabold">{acc.email}</div>
                  {acc.error && <div className="text-xs font-bold text-ember-deep">{acc.error}</div>}
                </div>
                <button
                  type="button"
                  onClick={() => setExpandedId(expandedId === acc.id ? null : acc.id)}
                  className="pressable min-h-11 rounded-xl border border-line bg-card px-3 text-xs font-extrabold"
                >
                  {expandedId === acc.id ? 'Hide' : 'Calendars'}
                </button>
                <button
                  type="button"
                  onClick={() => disconnect.mutate(acc.id)}
                  className="pressable min-h-11 rounded-xl border border-ember-soft px-3 text-xs font-extrabold text-ember-deep"
                >
                  Remove
                </button>
              </div>
              {expandedId === acc.id && (
                <div className="mt-3 flex flex-col gap-2">
                  {loadingRemote && <p className="text-xs font-bold text-ink-faint">Loading calendars…</p>}
                  {remoteCals.map((rc) => (
                    <label
                      key={rc.id}
                      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-card px-3 py-2"
                    >
                      <span className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: rc.color }} />
                      <span className="min-w-0 flex-1 truncate text-sm font-bold">{rc.name}</span>
                      <input
                        type="checkbox"
                        {...({ switch: '' } as Record<string, string>)}
                        checked={rc.selected}
                        onChange={(e) =>
                          toggleCal.mutate({
                            accountId: acc.id,
                            googleCalendarId: rc.id,
                            name: rc.name,
                            color: rc.color,
                            readOnly: rc.readOnly,
                            selected: e.target.checked
                          })
                        }
                        className="h-5 w-9 accent-ember"
                      />
                    </label>
                  ))}
                </div>
              )}
            </div>
          ))}

          {!authUrl ? (
            <button
              type="button"
              onClick={() => startPhone.mutate()}
              className="pressable min-h-12 rounded-xl bg-ember px-4 text-sm font-extrabold text-white"
            >
              Sign in with Google on this Phone
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                finishPhone.mutate()
              }}
              className="flex flex-col gap-2 rounded-xl border border-line bg-paper p-3"
            >
              <p className="text-xs font-semibold text-ink-soft">
                1. Tap the link below to sign into Google. When the final page says it can&apos;t connect to{' '}
                <code>127.0.0.1</code>, copy that full URL from your address bar and paste it below.
              </p>
              <a
                href={authUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="pressable flex min-h-12 items-center justify-center rounded-xl bg-paper-deep px-4 text-sm font-extrabold text-ink"
              >
                Open Google Sign-In ↗
              </a>
              <label htmlFor={pasteId} className="mt-1 text-sm font-extrabold text-ink-soft">
                Paste Redirect URL
              </label>
              <input
                id={pasteId}
                name="redirectUrl"
                type="url"
                inputMode="url"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="http://127.0.0.1:53682/?code=..."
                required
                value={pastedUrl}
                onChange={(e) => setPastedUrl(e.target.value)}
                className="min-h-12 w-full rounded-xl border-2 border-line bg-card px-3 text-base font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAuthUrl(null)}
                  className="pressable min-h-12 flex-1 rounded-xl border border-line px-3 text-sm font-extrabold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={finishPhone.isPending}
                  className="pressable min-h-12 flex-1 rounded-xl bg-ember px-3 text-sm font-extrabold text-white"
                >
                  {finishPhone.isPending ? 'Finishing…' : 'Finish Sign-In'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  )
}

function CalendarsListSection({
  calendars,
  onSyncNow,
  syncing,
  onRefresh,
  onNotify
}: {
  calendars: Awaited<ReturnType<typeof rpc<'calendars:list'>>>
  onSyncNow: () => void
  syncing: boolean
  onRefresh: () => void
  onNotify: (msg: string) => void
}) {
  const [icsName, setIcsName] = useState('')
  const [icsUrl, setIcsUrl] = useState('')
  const icsNameId = useId()
  const icsUrlId = useId()

  const toggleVis = useMutation({
    mutationFn: (input: { id: string; visible: boolean }) => rpc('calendars:update', input),
    onSuccess: () => onRefresh()
  })

  const addIcs = useMutation({
    mutationFn: () =>
      rpc('ics:add', {
        name: icsName.trim(),
        url: icsUrl.trim().replace(/^webcal:\/\//i, 'https://'),
        color: PERSON_COLORS[4]
      }),
    onSuccess: () => {
      setIcsName('')
      setIcsUrl('')
      onRefresh()
      onNotify('Subscribed to ICS calendar feed.')
    }
  })

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold">Active Calendars</h2>
        <button
          type="button"
          onClick={onSyncNow}
          disabled={syncing}
          className="pressable min-h-11 rounded-xl bg-paper-deep px-3 text-xs font-extrabold text-ink"
        >
          {syncing ? 'Syncing…' : 'Sync Now'}
        </button>
      </div>

      <div className="mb-4 flex flex-col gap-2">
        {calendars.map((c) => (
          <label key={c.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl bg-paper px-3 py-2">
            <span className="h-4 w-4 shrink-0 rounded-full" style={{ backgroundColor: c.color }} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{c.name}</span>
              <span className="block text-xs font-semibold text-ink-faint capitalize">{c.provider}</span>
            </span>
            <input
              type="checkbox"
              {...({ switch: '' } as Record<string, string>)}
              checked={c.visible}
              onChange={(e) => toggleVis.mutate({ id: c.id, visible: e.target.checked })}
              className="h-5 w-9 accent-ember"
            />
          </label>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault()
          addIcs.mutate()
        }}
        className="relative flex flex-col gap-2 border-t border-line pt-3"
      >
        <h3 className="text-sm font-extrabold text-ink-soft">Add Read-Only ICS / webcal:// Feed</h3>
        <label htmlFor={icsNameId} className="sr-only">
          Calendar Name
        </label>
        <input
          id={icsNameId}
          name="icsName"
          type="text"
          placeholder="Calendar name"
          required
          value={icsName}
          onChange={(e) => setIcsName(e.target.value)}
          className="min-h-12 w-full rounded-xl border-2 border-line bg-paper px-3 text-base font-semibold text-ink"
        />
        <label htmlFor={icsUrlId} className="sr-only">
          ICS URL
        </label>
        <input
          id={icsUrlId}
          name="icsUrl"
          type="url"
          inputMode="url"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="https://... or webcal://..."
          required
          value={icsUrl}
          onChange={(e) => setIcsUrl(e.target.value)}
          className="min-h-12 w-full rounded-xl border-2 border-line bg-paper px-3 text-base font-semibold text-ink"
        />
        <button
          type="submit"
          disabled={addIcs.isPending}
          className="pressable min-h-12 rounded-xl bg-paper-deep px-4 text-sm font-extrabold text-ink"
        >
          Add ICS Feed
        </button>
      </form>
    </section>
  )
}

function FamilyPhoneSection({
  people,
  onRefresh
}: {
  people: Awaited<ReturnType<typeof rpc<'people:list'>>>
  onRefresh: () => void
}) {
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(PERSON_COLORS[0])
  const [role, setRole] = useState<'parent' | 'child'>('child')
  const nameId = useId()

  const add = useMutation({
    mutationFn: () => rpc('people:create', { name: name.trim(), color, role }),
    onSuccess: () => {
      setName('')
      onRefresh()
    }
  })

  const remove = useMutation({
    mutationFn: (id: string) => rpc('people:delete', { id }),
    onSuccess: () => onRefresh()
  })

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <h2 className="mb-3 font-display text-lg font-semibold">Family Members</h2>
      <div className="mb-3 flex flex-col gap-2">
        {people.map((p) => (
          <div key={p.id} className="flex min-h-11 items-center gap-3 rounded-xl bg-paper px-3 py-2">
            <span className="h-5 w-5 shrink-0 rounded-full" style={{ backgroundColor: p.color }} />
            <span className="flex-1 text-sm font-bold">
              {p.name} <span className="text-xs font-semibold text-ink-faint capitalize">({p.role})</span>
            </span>
            <button
              type="button"
              onClick={() => remove.mutate(p.id)}
              className="pressable min-h-10 rounded-lg px-2.5 text-xs font-extrabold text-ember-deep"
            >
              Remove
            </button>
          </div>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) add.mutate()
        }}
        className="flex flex-col gap-3 border-t border-line pt-3"
      >
        <div>
          <label htmlFor={nameId} className="mb-1 block text-sm font-extrabold text-ink-soft">
            Add Person
          </label>
          <input
            id={nameId}
            name="personName"
            type="text"
            autoComplete="name"
            placeholder="Name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="min-h-12 w-full rounded-xl border-2 border-line bg-paper px-3 text-base font-semibold text-ink"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {PERSON_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Color ${c}`}
              onClick={() => setColor(c)}
              className={`h-9 w-9 rounded-full border-2 ${color === c ? 'border-ink scale-110' : 'border-transparent'}`}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(['parent', 'child'] as const).map((r) => (
            <label
              key={r}
              className={`relative flex min-h-11 cursor-pointer items-center justify-center rounded-xl border-2 text-sm font-bold capitalize ${
                role === r ? 'border-ember bg-ember/12 text-ember-deep' : 'border-line bg-paper text-ink-soft'
              }`}
            >
              <input
                type="radio"
                name="personRole"
                value={r}
                checked={role === r}
                onChange={() => setRole(r)}
                className="sr-only"
              />
              {r}
            </label>
          ))}
        </div>
        <button
          type="submit"
          disabled={add.isPending}
          className="pressable min-h-12 rounded-xl bg-paper-deep px-4 text-sm font-extrabold text-ink"
        >
          Add Family Member
        </button>
      </form>
    </section>
  )
}

function GratitudePhoneSection({
  gratitude,
  onSave
}: {
  gratitude: { shareWithFamily: boolean; pinGateAdd: boolean }
  onSave: (next: { shareWithFamily: boolean; pinGateAdd: boolean }) => void
}) {
  return (
    <section className="rounded-card bg-card p-4 shadow-card">
      <h2 className="mb-3 font-display text-lg font-semibold">Gratitude Tree</h2>
      <div className="flex flex-col gap-3">
        <label className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-extrabold text-ink">Share with extended family</div>
            <div className="text-xs font-semibold text-ink-soft">
              Siblings can view and listen to your tree (read-only).
            </div>
          </div>
          <input
            type="checkbox"
            checked={gratitude.shareWithFamily}
            onChange={(e) => onSave({ ...gratitude, shareWithFamily: e.target.checked })}
            className="h-6 w-6 accent-ember"
          />
        </label>
        <label className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-extrabold text-ink">Require Parent PIN to add leaves</div>
            <div className="text-xs font-semibold text-ink-soft">
              Parents can unlock the kiosk quietly from this phone.
            </div>
          </div>
          <input
            type="checkbox"
            checked={gratitude.pinGateAdd}
            onChange={(e) => onSave({ ...gratitude, pinGateAdd: e.target.checked })}
            className="h-6 w-6 accent-ember"
          />
        </label>
      </div>
    </section>
  )
}

function FamilyHubPhoneSection({
  status,
  onNotify,
  onRefresh
}: {
  status: {
    connected: boolean
    serverUrl: string
    groupName: string | null
    displayName: string | null
    lastError: string | null
  } | null
  onNotify: (msg: string) => void
  onRefresh: () => void
}) {
  const [serverUrl, setServerUrl] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [editName, setEditName] = useState('')
  const [err, setErr] = useState<string | null>(null)

  const join = useMutation({
    mutationFn: (input: { serverUrl: string; inviteCode: string; displayName: string }) =>
      rpc('familyHub:join', input),
    onSuccess: () => {
      setErr(null)
      setInviteCode('')
      setDisplayName('')
      onRefresh()
      onNotify('Joined Family Hub.')
    },
    onError: (e) => setErr(e instanceof Error ? e.message : 'Could not join Family Hub')
  })

  const rename = useMutation({
    mutationFn: (name: string) => rpc('familyHub:updateDisplayName', { displayName: name }),
    onSuccess: () => {
      setErr(null)
      setEditName('')
      onRefresh()
      onNotify('Household name updated.')
    },
    onError: (e) => setErr(e instanceof Error ? e.message : 'Rename failed')
  })

  const disconnect = useMutation({
    mutationFn: () => rpc('familyHub:disconnect', undefined),
    onSuccess: () => {
      setErr(null)
      onRefresh()
      onNotify('Disconnected from Family Hub.')
    }
  })

  return (
    <section className="rounded-card bg-card p-4 shadow-card">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-semibold">Family Hub</h2>
        <span className="rounded-full bg-paper-deep px-2.5 py-0.5 text-sm font-extrabold text-ink-soft">
          {status?.connected ? status.groupName ?? 'Connected' : 'Not connected'}
        </span>
      </div>
      <p className="mb-3 text-sm font-semibold text-ink-soft">
        Shared extended-family connection for Temple Attendance goals (strictly anonymous) and future shared features.
      </p>
      {(err || status?.lastError) && (
        <p className="mb-2 text-sm font-bold text-ember-deep">{err ?? status?.lastError}</p>
      )}

      {status?.connected ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-bold text-ink">
            Household: <span className="font-extrabold">{status.displayName}</span>
          </p>
          <p className="text-sm font-semibold text-ink-faint">{status.serverUrl}</p>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (!editName.trim()) return
              rename.mutate(editName.trim())
            }}
          >
            <input
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="New household name"
              className="min-w-0 flex-1 rounded-xl border border-line bg-paper px-3 py-2 text-sm font-semibold"
            />
            <button
              type="submit"
              disabled={!editName.trim() || rename.isPending}
              className="pressable rounded-xl bg-paper-deep px-3 py-2 text-xs font-extrabold text-ink disabled:opacity-40"
            >
              Rename
            </button>
          </form>
          <button
            type="button"
            onClick={() => disconnect.mutate()}
            disabled={disconnect.isPending}
            className="pressable mt-1 self-start rounded-xl border border-line px-3 py-1.5 text-xs font-extrabold text-ink-soft"
          >
            Disconnect
          </button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!serverUrl.trim() || !inviteCode.trim() || !displayName.trim()) return
            join.mutate({
              serverUrl: serverUrl.trim(),
              inviteCode: inviteCode.trim(),
              displayName: displayName.trim()
            })
          }}
        >
          <input
            value={serverUrl}
            onChange={(e) => setServerUrl(e.target.value)}
            placeholder="https://hub.example.com"
            className="rounded-xl border border-line bg-paper px-3 py-2.5 text-sm font-semibold"
          />
          <input
            value={inviteCode}
            onChange={(e) => setInviteCode(e.target.value)}
            placeholder="Invite code (e.g. FAMILY-2026)"
            className="rounded-xl border border-line bg-paper px-3 py-2.5 text-sm font-semibold"
          />
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Household name (e.g. The Smiths)"
            className="rounded-xl border border-line bg-paper px-3 py-2.5 text-sm font-semibold"
          />
          <button
            type="submit"
            disabled={!serverUrl.trim() || !inviteCode.trim() || !displayName.trim() || join.isPending}
            className="pressable min-h-11 rounded-xl bg-ember px-4 text-sm font-extrabold text-white disabled:opacity-40"
          >
            {join.isPending ? 'Joining…' : 'Join Family Hub'}
          </button>
        </form>
      )}
    </section>
  )
}

function CompanionHomeBackgroundControls({
  current,
  onSave
}: {
  current: HomeBackgroundSetting
  onSave: (bg: HomeBackgroundSetting) => void
}) {
  const invalidate = useCompanionInvalidate()
  const [uploadError, setUploadError] = useState<string | null>(null)
  const { data: photo } = useQuery({
    queryKey: ['homeBgPhoto'],
    queryFn: () => rpc('homeBg:get', undefined),
    staleTime: 60_000
  })

  const upload = useMutation({
    mutationFn: (dataUrl: string) => rpc('homeBg:upload', { dataUrl }),
    onSuccess: () => {
      setUploadError(null)
      invalidate(['homeBgPhoto', 'settings'])
    },
    onError: (err: Error) => setUploadError(err.message)
  })

  const clear = useMutation({
    mutationFn: () => rpc('homeBg:clear', undefined),
    onSuccess: () => {
      setUploadError(null)
      invalidate(['homeBgPhoto', 'settings'])
    }
  })

  const handleFile = (file: File | null): void => {
    if (!file) return
    if (file.size > 11 * 1024 * 1024) {
      setUploadError('Please pick an image smaller than 11 MB')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        upload.mutate(reader.result)
      }
    }
    reader.readAsDataURL(file)
  }

  return (
    <div className="flex flex-col gap-3 border-t border-line/60 pt-4">
      <div className="flex items-center justify-between">
        <span className="text-sm font-extrabold text-ink-soft">Home Screen Background</span>
        {current.kind !== 'default' && (
          <button
            type="button"
            onClick={() => onSave({ kind: 'default' })}
            className="text-xs font-extrabold text-ember-deep"
          >
            Reset to Default
          </button>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2">
        {HOME_GRADIENT_PRESETS.map((preset) => {
          const active = current.kind === 'gradient' && current.presetId === preset.id
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSave({ kind: 'gradient', presetId: preset.id })}
              className={`h-14 rounded-xl border-2 p-1.5 text-left ${
                active ? 'border-ember ring-2 ring-ember/40' : 'border-line'
              }`}
              style={{ background: preset.cssLight }}
            >
              <span
                className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                  preset.darkInLightMode ? 'bg-black/40 text-white' : 'bg-white/75 text-stone-800'
                }`}
              >
                {preset.label}
              </span>
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {HOME_SOLID_SWATCHES.map((sw) => {
          const active = current.kind === 'solid' && current.color.toLowerCase() === sw.hex.toLowerCase()
          return (
            <button
              key={sw.id}
              type="button"
              title={sw.label}
              aria-label={sw.label}
              onClick={() => onSave({ kind: 'solid', color: sw.hex })}
              className={`h-9 w-9 rounded-xl border-2 ${
                active ? 'border-ember ring-2 ring-ember/40' : 'border-line'
              }`}
              style={{ backgroundColor: sw.hex }}
            />
          )
        })}
        <label className="flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-line bg-paper px-2.5 text-xs font-bold text-ink-soft">
          <input
            type="color"
            value={current.kind === 'solid' ? current.color : '#F3E9DC'}
            onChange={(e) => onSave({ kind: 'solid', color: e.target.value })}
            className="h-5 w-5 cursor-pointer border-0 bg-transparent"
          />
          Custom
        </label>
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-line/70 bg-paper p-2.5">
        {photo?.dataUrl && (
          <button
            type="button"
            onClick={() => onSave({ kind: 'photo' })}
            className={`relative h-24 w-full overflow-hidden rounded-lg border-2 ${
              current.kind === 'photo' ? 'border-ember' : 'border-line'
            }`}
          >
            <img src={photo.dataUrl} alt="Home background" className="h-full w-full object-cover" />
          </button>
        )}
        <div className="flex items-center gap-2">
          <label className="pressable flex min-h-10 flex-1 cursor-pointer items-center justify-center rounded-xl bg-ember px-3 text-xs font-extrabold text-white">
            {upload.isPending ? 'Uploading…' : photo?.dataUrl ? 'Upload New Photo' : 'Upload Photo from Phone'}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(e) => handleFile(e.target.files?.[0] ?? null)}
            />
          </label>
          {photo?.dataUrl && (
            <button
              type="button"
              disabled={clear.isPending}
              onClick={() => clear.mutate()}
              className="min-h-10 rounded-xl border border-line px-3 text-xs font-extrabold text-ink-soft"
            >
              Remove
            </button>
          )}
        </div>
        {uploadError && <p className="text-xs font-bold text-red-600">{uploadError}</p>}
      </div>
    </div>
  )
}

function ExtensionsPhoneSection({
  onNotify,
  onRefresh
}: {
  onNotify: (msg: string | null) => void
  onRefresh: () => void
}) {
  const [repoInput, setRepoInput] = useState('')
  const [installError, setInstallError] = useState<string | null>(null)
  const [updates, setUpdates] = useState<Record<string, ExtensionUpdateInfoDto>>({})

  const { data: extensions = [], isPending } = useQuery({
    queryKey: ['companionExtensions'],
    queryFn: () => rpc('extensions:list', undefined)
  })

  const installGitHub = useMutation({
    mutationFn: (repo: string) => rpc('extensions:installGitHub', { repo }),
    onSuccess: (ext) => {
      setRepoInput('')
      setInstallError(null)
      onRefresh()
      onNotify(`Installed ${ext.manifest.name} v${ext.manifest.version}`)
    },
    onError: (err: Error) => {
      setInstallError(err.message)
    }
  })

  const setEnabled = useMutation({
    mutationFn: (input: { id: string; enabled: boolean }) => rpc('extensions:setEnabled', input),
    onSuccess: (ext) => {
      onRefresh()
      onNotify(`${ext.enabled ? 'Enabled' : 'Disabled'} ${ext.manifest.name}.`)
    },
    onError: (err: Error) => {
      onNotify(err.message)
    }
  })

  const uninstall = useMutation({
    mutationFn: (input: { id: string; name: string }) =>
      rpc('extensions:uninstall', { id: input.id, purgeData: false }),
    onSuccess: (_res, vars) => {
      setUpdates((prev) => {
        const next = { ...prev }
        delete next[vars.id]
        return next
      })
      onRefresh()
      onNotify(`Uninstalled ${vars.name}.`)
    },
    onError: (err: Error) => {
      onNotify(err.message)
    }
  })

  const checkUpdates = useMutation({
    mutationFn: () => rpc('extensions:checkUpdates', undefined),
    onSuccess: (list) => {
      const map: Record<string, ExtensionUpdateInfoDto> = {}
      let available = 0
      for (const item of list) {
        map[item.id] = item
        if (item.hasUpdate) available++
      }
      setUpdates(map)
      onNotify(available > 0 ? `${available} extension update(s) available.` : 'All extensions are up to date.')
    },
    onError: (err: Error) => {
      onNotify(err.message)
    }
  })

  const handleInstall = (e: React.FormEvent): void => {
    e.preventDefault()
    const trimmed = repoInput.trim()
    if (!trimmed) return
    setInstallError(null)
    installGitHub.mutate(trimmed)
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl bg-card p-4 shadow-card">
        <h2 className="text-xs font-extrabold tracking-wide text-ink-faint uppercase">Install from GitHub</h2>
        <p className="mt-1.5 text-sm font-semibold text-ink-soft">
          Paste a GitHub repository (e.g. <span className="font-mono text-xs">owner/openskylight-ext</span>) with a
          published Release zip. Only install extensions from authors you trust.
        </p>
        <form onSubmit={handleInstall} className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={repoInput}
            onChange={(e) => {
              setRepoInput(e.target.value)
              if (installError) setInstallError(null)
            }}
            placeholder="owner/repo or https://github.com/owner/repo"
            className="min-h-11 flex-1 rounded-xl border border-line bg-paper px-3 text-sm font-semibold text-ink outline-none focus:border-ember"
          />
          <button
            type="submit"
            disabled={!repoInput.trim() || installGitHub.isPending}
            className="pressable min-h-11 shrink-0 rounded-xl bg-ember px-4 text-sm font-extrabold text-white disabled:opacity-40"
          >
            {installGitHub.isPending ? 'Installing…' : 'Install'}
          </button>
        </form>
        {installError && <p className="mt-2 text-xs font-bold text-red-600">{installError}</p>}
      </section>

      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="text-xs font-extrabold tracking-wide text-ink-faint uppercase">
          Installed extensions ({extensions.length})
        </h2>
        {extensions.length > 0 && (
          <button
            type="button"
            disabled={checkUpdates.isPending}
            onClick={() => checkUpdates.mutate()}
            className="pressable min-h-11 rounded-xl border border-line bg-card px-3 text-xs font-extrabold text-ink-soft disabled:opacity-40"
          >
            {checkUpdates.isPending ? 'Checking…' : 'Check Updates'}
          </button>
        )}
      </div>

      {isPending ? (
        <div className="rounded-2xl bg-card p-5 text-center text-sm font-bold text-ink-faint shadow-card">
          Loading extensions…
        </div>
      ) : extensions.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-line bg-card p-5 text-center shadow-card">
          <p className="text-base font-bold text-ink-soft">No extensions installed yet</p>
          <p className="mt-1 text-sm font-semibold text-ink-faint">
            Install an extension from GitHub above to add tiles and pages to your kiosk and phone.
          </p>
        </section>
      ) : (
        <div className="flex flex-col gap-3">
          {extensions.map((ext) => {
            const upd = updates[ext.id]
            const busy = setEnabled.isPending || uninstall.isPending || installGitHub.isPending
            const metaParts = [
              ext.manifest.author ? `By ${ext.manifest.author}` : null,
              `${ext.manifest.tiles.length} ${ext.manifest.tiles.length === 1 ? 'tile' : 'tiles'}`,
              ext.manifest.pages.length > 0
                ? `${ext.manifest.pages.length} ${ext.manifest.pages.length === 1 ? 'page' : 'pages'}`
                : null,
              ext.manifest.companionPages.length > 0 ? 'Phone Companion' : null
            ].filter(Boolean)

            return (
              <section
                key={ext.id}
                data-extension-id={ext.id}
                className="flex flex-col gap-3 rounded-2xl bg-card p-4 shadow-card"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-lg font-bold text-ink">{ext.manifest.name}</span>
                    <span className="rounded-full bg-paper-deep px-2.5 py-0.5 text-xs font-extrabold text-ink-soft">
                      v{ext.manifest.version}
                    </span>
                    {upd?.hasUpdate && upd.latestVersion && (
                      <span className="rounded-full bg-ember px-2.5 py-0.5 text-xs font-extrabold text-white">
                        v{upd.latestVersion} available
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-semibold text-ink-soft">{ext.manifest.description}</p>
                  {metaParts.length > 0 && (
                    <p className="mt-1 text-xs font-semibold text-ink-faint">{metaParts.join(' · ')}</p>
                  )}
                  {ext.loadError && (
                    <p className="mt-2 rounded-xl bg-ember/15 px-3 py-1.5 text-xs font-bold text-ember-deep">
                      Load error: {ext.loadError}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-line/60 pt-3">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setEnabled.mutate({ id: ext.id, enabled: !ext.enabled })}
                    className={`pressable min-h-11 rounded-xl px-4 text-sm font-extrabold disabled:opacity-40 ${
                      ext.enabled
                        ? 'bg-paper-deep text-ink'
                        : 'bg-ember text-white'
                    }`}
                  >
                    {ext.enabled ? 'Disable' : 'Enable'}
                  </button>

                  {upd?.hasUpdate && upd.repo && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        installGitHub.mutate(upd.repo!, {
                          onSuccess: (updated) => {
                            setUpdates((prev) => {
                              const next = { ...prev }
                              delete next[ext.id]
                              return next
                            })
                            onNotify(`Updated ${updated.manifest.name} to v${updated.manifest.version}.`)
                          }
                        })
                      }}
                      className="pressable min-h-11 rounded-xl bg-ember px-4 text-sm font-extrabold text-white disabled:opacity-40"
                    >
                      Update to v{upd.latestVersion}
                    </button>
                  )}

                  <div className="flex-1" />

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => uninstall.mutate({ id: ext.id, name: ext.manifest.name })}
                    className="pressable min-h-11 rounded-xl border border-line bg-paper px-4 text-sm font-extrabold text-ink-soft disabled:opacity-40"
                  >
                    Uninstall
                  </button>
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}

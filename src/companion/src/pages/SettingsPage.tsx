import { useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PERSON_COLORS } from '@shared/types'
import { rpc } from '../api/client'

function useCompanionInvalidate() {
  const qc = useQueryClient()
  return (keys: string[]) => {
    for (const k of keys) void qc.invalidateQueries({ queryKey: [k] })
  }
}

export function SettingsPage() {
  const invalidate = useCompanionInvalidate()
  const [statusMsg, setStatusMsg] = useState<string | null>(null)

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

  return (
    <div className="flex flex-col gap-5 pb-6">
      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-ink"
        >
          {statusMsg}
        </div>
      )}

      {/* 1. Display, Theme & Recipes */}
      {settings && (
        <DisplaySection
          settings={settings}
          onSave={(patch) => patchSettings.mutate(patch)}
          brightness={brightness ?? null}
          onBrightnessChange={(value) => setBrightness.mutate(value)}
        />
      )}

      {/* 2. Weather Location */}
      {settings && (
        <WeatherSection
          currentLabel={settings.weather?.label ?? null}
          onSelect={(loc) => patchSettings.mutate({ weather: loc })}
        />
      )}

      {/* 2. Meal Plan Sync (Mealie & Paprika) */}
      <MealSyncPhoneSection
        status={mealSyncStatus ?? null}
        onNotify={setStatusMsg}
        onRefresh={() => invalidate(['mealSyncStatus'])}
      />

      {/* 3. Apple iCloud / CalDAV (Two-Way) */}
      <CaldavPhoneSection
        accounts={caldavStatus?.accounts ?? []}
        onNotify={setStatusMsg}
        onRefresh={() => invalidate(['caldavStatus', 'calendars', 'caldavRemote'])}
      />

      {/* 4. Google Calendar (Phone OAuth) */}
      <GooglePhoneSection
        status={googleStatus ?? null}
        onNotify={setStatusMsg}
        onRefresh={() => invalidate(['googleStatus', 'calendars', 'googleRemote'])}
      />

      {/* 5. ICS / Webcal Feed + Existing Calendars */}
      <CalendarsListSection
        calendars={calendars}
        onSyncNow={() => syncNow.mutate()}
        syncing={syncNow.isPending}
        onRefresh={() => invalidate(['calendars'])}
        onNotify={setStatusMsg}
      />

      {/* 6. Family Members */}
      <FamilyPhoneSection
        people={people}
        onRefresh={() => invalidate(['people'])}
      />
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
  const [mealieUrl, setMealieUrl] = useState(settings.mealieUrl)
  const [brightnessDraft, setBrightnessDraft] = useState<number | null>(null)
  const mealieInputId = useId()
  const brightnessId = useId()
  const displayBrightness = brightnessDraft ?? brightness?.value ?? 50

  return (
    <section className="rounded-2xl border border-line bg-card p-4 shadow-card">
      <h2 className="mb-3 font-display text-lg font-semibold">Display &amp; Recipes</h2>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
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

        <fieldset>
          <legend className="mb-1.5 text-sm font-extrabold text-ink-soft">Theme</legend>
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
                className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 px-2 text-sm font-bold ${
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

        <div className="flex flex-col gap-1.5">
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
                className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 px-3 text-sm font-bold ${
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

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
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

        <fieldset>
            <legend className="mb-1.5 text-sm font-extrabold text-ink-soft">Time Format</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {(['12h', '24h'] as const).map((fmt) => (
                <label
                  key={fmt}
                  className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 text-sm font-bold ${
                    settings.timeFormat === fmt
                      ? 'border-ember bg-ember/12 text-ember-deep'
                      : 'border-line bg-paper text-ink-soft'
                  }`}
                >
                  <input
                    type="radio"
                    name="timeFormat"
                    value={fmt}
                    checked={settings.timeFormat === fmt}
                    onChange={() => onSave({ timeFormat: fmt })}
                    className="sr-only"
                  />
                  {fmt}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col gap-1.5">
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

        <fieldset>
            <legend className="mb-1.5 text-sm font-extrabold text-ink-soft">Week Starts</legend>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { value: 0, label: 'Sun' },
                  { value: 1, label: 'Mon' }
                ] as const
              ).map((opt) => (
                <label
                  key={opt.value}
                  className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 text-sm font-bold ${
                    settings.weekStartsOn === opt.value
                      ? 'border-ember bg-ember/12 text-ember-deep'
                      : 'border-line bg-paper text-ink-soft'
                  }`}
                >
                  <input
                    type="radio"
                    name="weekStartsOn"
                    value={opt.value}
                    checked={settings.weekStartsOn === opt.value}
                    onChange={() => onSave({ weekStartsOn: opt.value })}
                    className="sr-only"
                  />
                  {opt.label}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (mealieUrl.trim()) onSave({ mealieUrl: mealieUrl.trim() })
          }}
          className="flex flex-col gap-2"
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
      </div>
    </section>
  )
}

function MealSyncPhoneSection({
  status,
  onNotify,
  onRefresh
}: {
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
        {status && (
          <span className="rounded-full bg-paper-deep px-3 py-1 text-xs font-extrabold text-ink-soft">
            Active: {status.recipesMode === 'mealie' ? 'Mealie' : 'Paprika'}
          </span>
        )}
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
          className="flex gap-2"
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
        className="flex flex-col gap-2 border-t border-line pt-3"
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
              className={`flex min-h-11 cursor-pointer items-center justify-center rounded-xl border-2 text-sm font-bold capitalize ${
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

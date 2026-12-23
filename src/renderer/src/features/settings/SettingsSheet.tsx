import { useId, useRef, useState } from 'react'
import type {
  CalendarDto,
  ChoreDto,
  OptionalNavTab,
  PersonDto,
  PersonRole,
  RecurrenceInput,
  RewardDto
} from '@shared/types'
import { collectExtensionNavTabs } from '@shared/extensions'
import { DEFAULT_SETTINGS, PERSON_COLORS } from '@shared/types'
import { HomeBackgroundSheet } from '../home/HomeBackgroundSheet'
import { ExtensionsTab } from './ExtensionsTab'
import { describeRecurrence } from '@shared/recurrence/build'
import {
  useAppInfo,
  useAuthMutations,
  useAuthStatus,
  useCalendarMutations,
  useCalendars,
  useCompanionMutations,
  useCompanionStatus,
  useExtensions,
  useChoreMutations,
  useChores,
  useCitySearch,
  useRedemptions,
  useRewardMutations,
  useRewards,
  useGoogleMutations,
  useGoogleStatus,
  useFamilyHubMutations,
  useFamilyHubStatus,
  useCaldavMutations,
  useCaldavRemoteCalendars,
  useCaldavStatus,
  useIcsMutations,
  useMealSyncMutations,
  useMealSyncStatus,
  usePeople,
  usePeopleMutations,
  useRemoteCalendars,
  useSettings,
  useSettingsMutation,
  useSyncNow,
  useSyncStatus,
  useBrightness,
  useSetBrightness
} from '../../api/hooks'
import { PinDialog } from '../../components/PinDialog'
import { TimeField } from '../../components/DateTimePickers'
import { ipcInvoke } from '../../api/client'
import { useUi } from '../../stores/uiStore'
import { BigButton, Dialog, FieldLabel, SegmentedControl, Sheet, Toggle } from '../../components/ui'
import { OskInput } from '../../components/Osk'
import { PlusIcon } from '../../components/icons'
import { initials, textOn } from '../../lib/format'
import QRCode from 'qrcode'

type Tab =
  | 'general'
  | 'family'
  | 'calendars'
  | 'chores'
  | 'recipes'
  | 'familyHub'
  | 'goals'
  | 'gratitude'
  | 'extensions'

const SETTINGS_TABS: { id: Tab; label: string }[] = [
  { id: 'general', label: 'General' },
  { id: 'family', label: 'Family' },
  { id: 'calendars', label: 'Calendars' },
  { id: 'chores', label: 'Chores' },
  { id: 'recipes', label: 'Recipes & Meals' },
  { id: 'familyHub', label: 'Family Hub' },
  { id: 'goals', label: 'Goals' },
  { id: 'gratitude', label: 'Gratitude Tree' },
  { id: 'extensions', label: 'Extensions' }
]

export function SettingsSheet() {
  const open = useUi((s) => s.settingsOpen)
  const setOpen = useUi((s) => s.setSettingsOpen)
  const [tab, setTab] = useState<Tab>('general')
  const [pinError, setPinError] = useState<string | null>(null)
  const { data: auth } = useAuthStatus()
  const authMutations = useAuthMutations()
  const idPrefix = useId()
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({})

  const close = (): void => {
    setOpen(false)
    setPinError(null)
    // closing settings re-arms the parental lock immediately
    if (auth?.pinSet) authMutations.lock.mutate(undefined)
  }

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number): void => {
    let nextIdx: number | null = null
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') nextIdx = (idx + 1) % SETTINGS_TABS.length
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft')
      nextIdx = (idx - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length
    else if (e.key === 'Home') nextIdx = 0
    else if (e.key === 'End') nextIdx = SETTINGS_TABS.length - 1
    if (nextIdx === null) return
    e.preventDefault()
    const nextTab = SETTINGS_TABS[nextIdx].id
    setTab(nextTab)
    tabRefs.current[nextTab]?.focus()
  }

  // The PIN gate guards EVERY way into settings (main-side IPC gating is the
  // actual security boundary; this is the matching UX).
  const locked = (auth?.pinSet ?? false) && !(auth?.unlocked ?? false)
  if (open && locked) {
    return (
      <PinDialog
        open
        title="Enter parent PIN"
        error={pinError}
        onClose={close}
        onSubmit={(pin) =>
          authMutations.verifyPin.mutate(
            { pin },
            {
              onSuccess: (res) => {
                if (!res.valid) setPinError('Wrong PIN — try again')
                else setPinError(null)
              }
            }
          )
        }
      />
    )
  }

  const activeTabId = `${idPrefix}-tab-${tab}`
  const panelId = `${idPrefix}-panel`

  return (
    <Sheet open={open} onClose={close} title="Settings" wide tall>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:gap-6">
        <div
          role="tablist"
          aria-orientation="vertical"
          aria-label="Settings sections"
          className="flex flex-wrap gap-1.5 rounded-2xl bg-paper-deep/60 p-1.5 sm:sticky sm:top-0 sm:w-52 sm:shrink-0 sm:flex-col"
        >
          {SETTINGS_TABS.map((t, idx) => {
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
                className={`pressable min-h-12 rounded-xl px-4 py-2.5 text-left text-base font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink sm:w-full ${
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
          aria-labelledby={activeTabId}
          className="min-w-0 flex-1"
        >
          {tab === 'general' && <GeneralTab />}
          {tab === 'family' && <FamilyTab />}
          {tab === 'calendars' && <CalendarsTab />}
          {tab === 'chores' && <ChoresTab />}
          {tab === 'recipes' && <RecipesTab />}
          {tab === 'familyHub' && <FamilyHubTab />}
          {tab === 'goals' && <GoalsTab onOpenFamilyHub={() => setTab('familyHub')} />}
          {tab === 'gratitude' && <GratitudeTab onOpenFamilyHub={() => setTab('familyHub')} />}
          {tab === 'extensions' && <ExtensionsTab />}
        </div>
      </div>
    </Sheet>
  )
}

function ColorGrid({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {PERSON_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          className={`pressable h-12 w-12 rounded-full ${value === c ? 'ring-4 ring-ink ring-offset-2 ring-offset-card' : ''}`}
          style={{ backgroundColor: c }}
        />
      ))}
    </div>
  )
}

function FamilyTab() {
  const { data: people = [] } = usePeople()
  const mutations = usePeopleMutations()
  const [editing, setEditing] = useState<PersonDto | 'new' | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(PERSON_COLORS[0])
  const [role, setRole] = useState<PersonRole>('child')

  const openEditor = (p: PersonDto | 'new'): void => {
    setEditing(p)
    if (p === 'new') {
      setName('')
      setColor(PERSON_COLORS[people.length % PERSON_COLORS.length])
      setRole('child')
    } else {
      setName(p.name)
      setColor(p.color)
      setRole(p.role)
    }
  }

  const save = (): void => {
    if (!name.trim()) return
    if (editing === 'new') mutations.create.mutate({ name: name.trim(), color, role })
    else if (editing) mutations.update.mutate({ id: editing.id, name: name.trim(), color, role })
    setEditing(null)
  }

  return (
    <div className="flex flex-col gap-3">
      {people.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => openEditor(p)}
          className="pressable flex items-center gap-4 rounded-2xl bg-paper-deep/50 p-3 text-left hover:bg-paper-deep"
        >
          <span
            className="flex h-14 w-14 items-center justify-center rounded-full text-lg font-extrabold"
            style={{ backgroundColor: p.color, color: textOn(p.color) }}
          >
            {initials(p.name)}
          </span>
          <span className="flex-1">
            <span className="block text-xl font-bold">{p.name}</span>
            <span className="block text-sm font-bold text-ink-faint capitalize">{p.role}</span>
          </span>
        </button>
      ))}
      <BigButton variant="ghost" onClick={() => openEditor('new')}>
        <span className="flex items-center justify-center gap-2">
          <PlusIcon size={20} /> Add family member
        </span>
      </BigButton>

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'Add family member' : 'Edit family member'}
      >
        <div className="flex flex-col gap-4">
          <div>
            <FieldLabel>Name</FieldLabel>
            <OskInput value={name} onChange={setName} placeholder="Name" autoFocus={editing === 'new'} />
          </div>
          <div>
            <FieldLabel>Color</FieldLabel>
            <ColorGrid value={color} onChange={setColor} />
          </div>
          <div>
            <FieldLabel>Role</FieldLabel>
            <SegmentedControl
              value={role}
              onChange={setRole}
              options={[
                { value: 'parent', label: 'Parent' },
                { value: 'child', label: 'Child' }
              ]}
            />
          </div>
          <div className="mt-2 flex gap-3">
            {editing !== 'new' && editing && (
              <BigButton
                variant="danger"
                onClick={() => {
                  mutations.remove.mutate({ id: editing.id })
                  setEditing(null)
                }}
              >
                Remove
              </BigButton>
            )}
            <div className="flex-1" />
            <BigButton variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </BigButton>
            <BigButton onClick={save} disabled={!name.trim()}>
              Save
            </BigButton>
          </div>
        </div>
      </Dialog>
    </div>
  )
}

function SyncStatusRow() {
  const { data: status } = useSyncStatus()
  const syncNow = useSyncNow()
  if (!status) return null
  const dot = status.state === 'error' ? 'bg-ember' : status.state === 'syncing' ? 'bg-sun' : 'bg-[#46A758]'
  const label =
    status.state === 'syncing' ? 'Syncing…' : status.state === 'error' ? (status.lastError ?? 'Sync error') : 'Up to date'
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-paper-deep/50 px-4 py-3">
      <span className={`h-3.5 w-3.5 rounded-full ${dot}`} />
      <span className="min-w-0 flex-1 truncate text-base font-bold text-ink-soft">{label}</span>
      <button
        type="button"
        onClick={() => syncNow.mutate(undefined)}
        className="pressable rounded-full border-2 border-line bg-card px-4 py-1.5 text-sm font-bold text-ink-soft"
      >
        Sync now
      </button>
    </div>
  )
}

/** Linux without a keyring: the user chose to allow unencrypted secrets, with this warning. */
function PlaintextSecretsNotice() {
  const { data: info } = useAppInfo()
  if (!info?.plaintextSecrets) return null
  return (
    <p className="rounded-2xl border-2 border-ember-soft bg-paper-deep/50 px-4 py-3 text-sm font-bold text-ember-deep">
      No system keyring found, so Google sign-ins and camera passwords are saved unencrypted on this device. Anyone
      with access to this computer's files could read them.
    </p>
  )
}

function GoogleSection() {
  const { data: status } = useGoogleStatus()
  const google = useGoogleMutations()
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [expandedAccount, setExpandedAccount] = useState<string | null>(null)
  const { data: remoteCals = [], isLoading: remoteLoading } = useRemoteCalendars(expandedAccount)

  if (!status) return null

  const saveAndConnect = (): void => {
    google.setCredentials.mutate(
      { clientId, clientSecret },
      { onSuccess: () => google.connect.mutate(undefined) }
    )
  }

  return (
    <div>
      <FieldLabel>Google Calendar</FieldLabel>
      {!status.configured ? (
        <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
          {status.notice && <p className="text-base font-bold text-ember-deep">{status.notice}</p>}
          <p className="text-base font-semibold text-ink-soft">
            Two-way sync uses your own (free) Google Cloud project. Create a{' '}
            <span className="font-extrabold">Desktop app</span> OAuth client in the Google Cloud console, enable the
            Calendar API, and paste the credentials here.
          </p>
          <OskInput value={clientId} onChange={setClientId} placeholder="OAuth client ID" />
          <OskInput value={clientSecret} onChange={setClientSecret} placeholder="OAuth client secret" />
          <BigButton onClick={saveAndConnect} disabled={clientId.trim().length < 10 || clientSecret.trim().length < 5}>
            {google.connect.isPending ? 'Waiting for browser sign-in…' : 'Save & connect Google'}
          </BigButton>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {status.accounts.map((account) => (
            <div key={account.id} className="rounded-2xl bg-paper-deep/50 p-3">
              <div className="flex items-center gap-3">
                <span className="flex-1">
                  <span className="block text-lg font-bold">{account.email}</span>
                  {account.error && <span className="block text-sm font-bold text-ember-deep">{account.error}</span>}
                </span>
                <button
                  type="button"
                  onClick={() => setExpandedAccount(expandedAccount === account.id ? null : account.id)}
                  className="pressable rounded-full border-2 border-line bg-card px-4 py-1.5 text-sm font-bold text-ink-soft"
                >
                  {expandedAccount === account.id ? 'Hide calendars' : 'Choose calendars'}
                </button>
                <button
                  type="button"
                  onClick={() => google.disconnect.mutate({ accountId: account.id })}
                  className="pressable rounded-full border-2 border-ember-soft px-4 py-1.5 text-sm font-bold text-ember-deep"
                >
                  Disconnect
                </button>
              </div>
              {expandedAccount === account.id && (
                <div className="mt-3 flex flex-col gap-2">
                  {remoteLoading && <p className="text-sm font-bold text-ink-faint">Loading calendars…</p>}
                  {remoteCals.map((rc) => (
                    <div key={rc.id} className="flex items-center gap-3 rounded-xl bg-card px-3 py-2">
                      <span className="h-5 w-5 rounded-full" style={{ backgroundColor: rc.color }} />
                      <span className="min-w-0 flex-1 truncate text-base font-bold">
                        {rc.name}
                        {rc.readOnly && <span className="ml-2 text-xs font-extrabold text-ink-faint">READ-ONLY</span>}
                      </span>
                      <Toggle
                        checked={rc.selected}
                        onChange={(selected) =>
                          google.setCalendarSelected.mutate({
                            accountId: account.id,
                            googleCalendarId: rc.id,
                            name: rc.name,
                            color: rc.color,
                            readOnly: rc.readOnly,
                            selected
                          })
                        }
                        label={`Sync ${rc.name}`}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          <BigButton variant="ghost" onClick={() => google.connect.mutate(undefined)} disabled={google.connect.isPending}>
            {google.connect.isPending ? 'Waiting for browser sign-in…' : 'Add Google account'}
          </BigButton>
        </div>
      )}
    </div>
  )
}

function CaldavSection() {
  const { data: status } = useCaldavStatus()
  const caldav = useCaldavMutations()
  const [serverUrl, setServerUrl] = useState('https://caldav.icloud.com/')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [expandedAccount, setExpandedAccount] = useState<string | null>(null)
  const { data: remoteCals = [], isLoading: remoteLoading } = useCaldavRemoteCalendars(expandedAccount)

  if (!status) return null

  const connect = (): void => {
    setErrorMsg(null)
    caldav.connect.mutate(
      { serverUrl: serverUrl.trim() || undefined, username, password },
      {
        onSuccess: (res) => {
          setUsername('')
          setPassword('')
          setExpandedAccount(res.id)
        },
        onError: (err) => {
          setErrorMsg(err instanceof Error ? err.message : 'Could not connect to CalDAV server')
        }
      }
    )
  }

  return (
    <div>
      <FieldLabel>Apple iCloud / CalDAV (Two-Way)</FieldLabel>
      <div className="flex flex-col gap-3">
        {status.accounts.map((account) => (
          <div key={account.id} className="rounded-2xl bg-paper-deep/50 p-3">
            <div className="flex items-center gap-3">
              <span className="flex-1">
                <span className="block text-lg font-bold">{account.username}</span>
                <span className="block text-xs font-semibold text-ink-faint">{account.serverUrl}</span>
                {account.error && <span className="block text-sm font-bold text-ember-deep">{account.error}</span>}
              </span>
              <button
                type="button"
                onClick={() => setExpandedAccount(expandedAccount === account.id ? null : account.id)}
                className="pressable rounded-full border-2 border-line bg-card px-4 py-1.5 text-sm font-bold text-ink-soft"
              >
                {expandedAccount === account.id ? 'Hide calendars' : 'Choose calendars'}
              </button>
              <button
                type="button"
                onClick={() => caldav.disconnect.mutate({ accountId: account.id })}
                className="pressable rounded-full border-2 border-ember-soft px-4 py-1.5 text-sm font-bold text-ember-deep"
              >
                Disconnect
              </button>
            </div>
            {expandedAccount === account.id && (
              <div className="mt-3 flex flex-col gap-2">
                {remoteLoading && <p className="text-sm font-bold text-ink-faint">Loading calendars…</p>}
                {remoteCals.map((rc) => (
                  <div key={rc.url} className="flex items-center gap-3 rounded-xl bg-card px-3 py-2">
                    <span className="h-5 w-5 rounded-full" style={{ backgroundColor: rc.color }} />
                    <span className="min-w-0 flex-1 truncate text-base font-bold">
                      {rc.name}
                      {rc.readOnly && <span className="ml-2 text-xs font-extrabold text-ink-faint">READ-ONLY</span>}
                    </span>
                    <Toggle
                      checked={rc.selected}
                      onChange={(selected) =>
                        caldav.setCalendarSelected.mutate({
                          accountId: account.id,
                          caldavUrl: rc.url,
                          name: rc.name,
                          color: rc.color,
                          readOnly: rc.readOnly,
                          selected
                        })
                      }
                      label={`Sync ${rc.name}`}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
          <p className="text-base font-semibold text-ink-soft">
            Connect Apple iCloud (or any CalDAV server). For iCloud, use your Apple ID email and an{' '}
            <span className="font-extrabold">app-specific password</span> from account.apple.com.
          </p>
          {errorMsg && <p className="text-sm font-bold text-ember-deep">{errorMsg}</p>}
          <OskInput value={username} onChange={setUsername} placeholder="Apple ID / CalDAV username" />
          <OskInput value={password} onChange={setPassword} placeholder="App-specific password" />
          <OskInput value={serverUrl} onChange={setServerUrl} placeholder="https://caldav.icloud.com/" />
          <BigButton onClick={connect} disabled={!username.trim() || !password.trim() || caldav.connect.isPending}>
            {caldav.connect.isPending ? 'Connecting…' : 'Connect iCloud / CalDAV'}
          </BigButton>
        </div>
      </div>
    </div>
  )
}

function IcsSection() {
  const { data: calendars = [] } = useCalendars()
  const calendarMutations = useCalendarMutations()
  const ics = useIcsMutations()
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const feeds = calendars.filter((c) => c.provider === 'ics')

  const add = (): void => {
    ics.add.mutate(
      { url: url.trim(), name: name.trim() || 'Subscribed calendar', color: PERSON_COLORS[9] },
      {
        onSuccess: () => {
          setUrl('')
          setName('')
        }
      }
    )
  }

  return (
    <div>
      <FieldLabel>Subscribed feeds (ICS)</FieldLabel>
      <div className="flex flex-col gap-2">
        {feeds.map((c) => (
          <div key={c.id} className="flex items-center gap-3 rounded-2xl bg-paper-deep/50 p-3">
            <span className="h-6 w-6 rounded-full" style={{ backgroundColor: c.color }} />
            <span className="min-w-0 flex-1 truncate text-lg font-bold">{c.name}</span>
            <Toggle
              checked={c.visible}
              onChange={(visible) => calendarMutations.update.mutate({ id: c.id, visible })}
              label="Visible"
            />
            <button
              type="button"
              onClick={() => calendarMutations.remove.mutate({ id: c.id })}
              className="pressable rounded-full border-2 border-ember-soft px-4 py-1.5 text-sm font-bold text-ember-deep"
            >
              Remove
            </button>
          </div>
        ))}
        <div className="flex flex-col gap-2 rounded-2xl bg-paper-deep/50 p-3 sm:flex-row">
          <OskInput value={url} onChange={setUrl} placeholder="https://… .ics feed URL" className="flex-[2]" />
          <OskInput value={name} onChange={setName} placeholder="Name" className="flex-1" />
          <BigButton variant="ghost" onClick={add} disabled={!/^https?:\/\/.+/.test(url.trim()) || ics.add.isPending}>
            Add
          </BigButton>
        </div>
      </div>
    </div>
  )
}

function CalendarsTab() {
  const { data: settings } = useSettings()
  const settingsMutation = useSettingsMutation()
  const { data: calendars = [] } = useCalendars()
  const mutations = useCalendarMutations()
  const [editing, setEditing] = useState<CalendarDto | 'new' | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState<string>(PERSON_COLORS[5])
  const manageable = calendars.filter((c) => c.provider !== 'ics')

  const openEditor = (c: CalendarDto | 'new'): void => {
    setEditing(c)
    setName(c === 'new' ? '' : c.name)
    setColor(c === 'new' ? PERSON_COLORS[5] : c.color)
  }

  const save = (): void => {
    if (!name.trim()) return
    if (editing === 'new') mutations.create.mutate({ name: name.trim(), color })
    else if (editing) mutations.update.mutate({ id: editing.id, name: name.trim(), color })
    setEditing(null)
  }

  return (
    <div className="flex flex-col gap-6">
      <SyncStatusRow />
      {settings && (
        <div className="rounded-2xl bg-paper-deep/50 p-4">
          <FieldLabel>Week starts on</FieldLabel>
          <SegmentedControl
            value={String(settings.weekStartsOn) as '0' | '1'}
            onChange={(v) => settingsMutation.mutate({ weekStartsOn: Number(v) as 0 | 1 })}
            options={[
              { value: '0', label: 'Sunday' },
              { value: '1', label: 'Monday' }
            ]}
          />
        </div>
      )}
      <PlaintextSecretsNotice />
      <GoogleSection />
      <CaldavSection />
      <IcsSection />
      <div>
        <FieldLabel>Calendars on this display</FieldLabel>
        <div className="flex flex-col gap-2">
          {manageable.map((c) => (
            <div key={c.id} className="flex items-center gap-4 rounded-2xl bg-paper-deep/50 p-3">
              <button
                type="button"
                onClick={() => openEditor(c)}
                className="pressable flex flex-1 items-center gap-4 text-left"
              >
                <span className="h-8 w-8 rounded-full" style={{ backgroundColor: c.color }} />
                <span className="flex-1">
                  <span className="block text-xl font-bold">{c.name}</span>
                  <span className="block text-sm font-bold text-ink-faint capitalize">{c.provider}</span>
                </span>
              </button>
              <Toggle
                checked={c.visible}
                onChange={(visible) => mutations.update.mutate({ id: c.id, visible })}
                label="Visible"
              />
            </div>
          ))}
          <BigButton variant="ghost" onClick={() => openEditor('new')}>
            <span className="flex items-center justify-center gap-2">
              <PlusIcon size={20} /> Add local calendar
            </span>
          </BigButton>
        </div>
      </div>

      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add calendar' : 'Edit calendar'}>
        <div className="flex flex-col gap-4">
          <div>
            <FieldLabel>Name</FieldLabel>
            <OskInput value={name} onChange={setName} placeholder="Calendar name" autoFocus={editing === 'new'} />
          </div>
          <div>
            <FieldLabel>Color</FieldLabel>
            <ColorGrid value={color} onChange={setColor} />
          </div>
          <div className="mt-2 flex gap-3">
            {editing !== 'new' && editing && (
              <BigButton
                variant="danger"
                onClick={() => {
                  mutations.remove.mutate({ id: editing.id })
                  setEditing(null)
                }}
              >
                Delete
              </BigButton>
            )}
            <div className="flex-1" />
            <BigButton variant="ghost" onClick={() => setEditing(null)}>
              Cancel
            </BigButton>
            <BigButton onClick={save} disabled={!name.trim()}>
              Save
            </BigButton>
          </div>
        </div>
      </Dialog>
    </div>
  )
}

function Stepper({ value, onChange, min = 0, max = 99 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        className="pressable flex h-12 w-12 items-center justify-center rounded-full bg-paper-deep text-2xl font-bold"
      >
        −
      </button>
      <span className="w-12 text-center text-2xl font-extrabold">{value}</span>
      <button
        type="button"
        onClick={() => onChange(Math.min(max, value + 1))}
        className="pressable flex h-12 w-12 items-center justify-center rounded-full bg-paper-deep text-2xl font-bold"
      >
        +
      </button>
    </div>
  )
}

const WEEKDAY_SHORT = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
type ScheduleKind = 'daily' | 'weekly' | 'once'

function scheduleOf(recurrence: RecurrenceInput | null): ScheduleKind {
  if (!recurrence) return 'once'
  return recurrence.freq === 'weekly' ? 'weekly' : 'daily'
}

function ChoresTab() {
  const { data: people = [] } = usePeople()
  const { data: chores = [] } = useChores()
  const { data: rewards = [] } = useRewards()
  const { data: redemptions = [] } = useRedemptions()
  const choreMutations = useChoreMutations()
  const rewardMutations = useRewardMutations()
  const peopleById = new Map(people.map((p) => [p.id, p]))

  const [editingChore, setEditingChore] = useState<ChoreDto | 'new' | null>(null)
  const [choreTitle, setChoreTitle] = useState('')
  const [chorePerson, setChorePerson] = useState<string | null>(null)
  const [choreStars, setChoreStars] = useState(1)
  const [schedule, setSchedule] = useState<ScheduleKind>('daily')
  const [weekdays, setWeekdays] = useState<number[]>([])
  const [routine, setRoutine] = useState<'any' | 'morning' | 'evening'>('any')

  const [editingReward, setEditingReward] = useState<RewardDto | 'new' | null>(null)
  const [rewardTitle, setRewardTitle] = useState('')
  const [rewardCost, setRewardCost] = useState(10)

  const openChoreEditor = (c: ChoreDto | 'new'): void => {
    setEditingChore(c)
    if (c === 'new') {
      setChoreTitle('')
      setChorePerson(people[0]?.id ?? null)
      setChoreStars(1)
      setSchedule('daily')
      setWeekdays([])
      setRoutine('any')
    } else {
      setChoreTitle(c.title)
      setChorePerson(c.personId)
      setChoreStars(c.starsValue)
      setSchedule(scheduleOf(c.recurrence))
      setWeekdays(c.recurrence?.byWeekdays ?? [])
      setRoutine(c.routine ?? 'any')
    }
  }

  const saveChore = (): void => {
    if (!choreTitle.trim() || !chorePerson) return
    const recurrence: RecurrenceInput | null =
      schedule === 'once'
        ? null
        : schedule === 'daily'
          ? { freq: 'daily' }
          : { freq: 'weekly', byWeekdays: weekdays.length > 0 ? weekdays : [0] }
    const common = {
      title: choreTitle.trim(),
      personId: chorePerson,
      starsValue: choreStars,
      recurrence,
      routine: routine === 'any' ? null : routine
    }
    if (editingChore === 'new') choreMutations.create.mutate(common)
    else if (editingChore) choreMutations.update.mutate({ id: editingChore.id, ...common })
    setEditingChore(null)
  }

  const saveReward = (): void => {
    if (!rewardTitle.trim()) return
    if (editingReward === 'new') rewardMutations.create.mutate({ title: rewardTitle.trim(), costStars: rewardCost })
    else if (editingReward) rewardMutations.update.mutate({ id: editingReward.id, title: rewardTitle.trim(), costStars: rewardCost })
    setEditingReward(null)
  }

  return (
    <div className="flex flex-col gap-6">
      {redemptions.length > 0 && (
        <div>
          <FieldLabel>Waiting for approval</FieldLabel>
          <div className="flex flex-col gap-2">
            {redemptions.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-2xl bg-sun-soft p-3">
                <span className="min-w-0 flex-1 truncate text-lg font-bold">
                  {peopleById.get(r.personId)?.name ?? 'Someone'} → {r.rewardTitle}
                </span>
                <span className="text-base font-extrabold text-ember-deep">★ {r.starsSpent}</span>
                <BigButton onClick={() => rewardMutations.grant.mutate({ redemptionId: r.id })}>Grant</BigButton>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <FieldLabel>Chores & routines</FieldLabel>
        <div className="flex flex-col gap-2">
          {chores.map((c) => {
            const person = peopleById.get(c.personId)
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => openChoreEditor(c)}
                className="pressable flex items-center gap-3 rounded-2xl bg-paper-deep/50 p-3 text-left"
              >
                <span className="h-6 w-6 shrink-0 rounded-full" style={{ backgroundColor: person?.color ?? '#999' }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-lg font-bold">{c.title}</span>
                  <span className="block text-sm font-bold text-ink-faint">
                    {person?.name ?? '—'} · {c.recurrence ? describeRecurrence(c.recurrence) : 'One time'}
                    {c.routine ? ` · ${c.routine}` : ''}
                  </span>
                </span>
                {c.starsValue > 0 && <span className="text-base font-extrabold text-ember-deep">★ {c.starsValue}</span>}
              </button>
            )
          })}
          <BigButton variant="ghost" onClick={() => openChoreEditor('new')} disabled={people.length === 0}>
            <span className="flex items-center justify-center gap-2">
              <PlusIcon size={20} /> Add chore
            </span>
          </BigButton>
          {people.length === 0 && (
            <p className="text-sm font-semibold text-ink-faint">Add family members first — chores belong to a person.</p>
          )}
        </div>
      </div>

      <div>
        <FieldLabel>Rewards</FieldLabel>
        <div className="flex flex-col gap-2">
          {rewards.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                setEditingReward(r)
                setRewardTitle(r.title)
                setRewardCost(r.costStars)
              }}
              className="pressable flex items-center gap-3 rounded-2xl bg-paper-deep/50 p-3 text-left"
            >
              <span className="min-w-0 flex-1 truncate text-lg font-bold">{r.title}</span>
              <span className="text-base font-extrabold text-ember-deep">★ {r.costStars}</span>
            </button>
          ))}
          <BigButton
            variant="ghost"
            onClick={() => {
              setEditingReward('new')
              setRewardTitle('')
              setRewardCost(10)
            }}
          >
            <span className="flex items-center justify-center gap-2">
              <PlusIcon size={20} /> Add reward
            </span>
          </BigButton>
        </div>
      </div>

      <Dialog
        open={editingChore !== null}
        onClose={() => setEditingChore(null)}
        title={editingChore === 'new' ? 'Add chore' : 'Edit chore'}
      >
        <div className="flex flex-col gap-4">
          <div>
            <FieldLabel>Chore</FieldLabel>
            <OskInput value={choreTitle} onChange={setChoreTitle} placeholder="e.g. Make your bed" autoFocus={editingChore === 'new'} />
          </div>
          <div>
            <FieldLabel>Who</FieldLabel>
            <div className="flex flex-wrap gap-2">
              {people.map((p) => {
                const on = chorePerson === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setChorePerson(p.id)}
                    className={`pressable rounded-full border-2 px-4 py-2 text-base font-bold ${
                      on ? 'border-transparent' : 'border-line bg-card text-ink-soft'
                    }`}
                    style={on ? { backgroundColor: p.color, color: textOn(p.color) } : undefined}
                  >
                    {p.name}
                  </button>
                )
              })}
            </div>
          </div>
          <div className="flex items-end gap-6">
            <div>
              <FieldLabel>Stars</FieldLabel>
              <Stepper value={choreStars} onChange={setChoreStars} max={20} />
            </div>
            <div className="flex-1">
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
              <div className="mt-3 flex gap-2">
                {WEEKDAY_SHORT.map((label, i) => {
                  const on = weekdays.includes(i)
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setWeekdays(on ? weekdays.filter((d) => d !== i) : [...weekdays, i])}
                      className={`pressable flex h-11 w-11 items-center justify-center rounded-full text-base font-extrabold ${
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
          <div className="mt-1 flex gap-3">
            {editingChore !== 'new' && editingChore && (
              <BigButton
                variant="danger"
                onClick={() => {
                  choreMutations.remove.mutate({ id: editingChore.id })
                  setEditingChore(null)
                }}
              >
                Delete
              </BigButton>
            )}
            <div className="flex-1" />
            <BigButton variant="ghost" onClick={() => setEditingChore(null)}>
              Cancel
            </BigButton>
            <BigButton onClick={saveChore} disabled={!choreTitle.trim() || !chorePerson}>
              Save
            </BigButton>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={editingReward !== null}
        onClose={() => setEditingReward(null)}
        title={editingReward === 'new' ? 'Add reward' : 'Edit reward'}
      >
        <div className="flex flex-col gap-4">
          <div>
            <FieldLabel>Reward</FieldLabel>
            <OskInput value={rewardTitle} onChange={setRewardTitle} placeholder="e.g. Movie night pick" autoFocus={editingReward === 'new'} />
          </div>
          <div>
            <FieldLabel>Cost in stars</FieldLabel>
            <Stepper value={rewardCost} onChange={setRewardCost} min={1} max={999} />
          </div>
          <div className="mt-1 flex gap-3">
            {editingReward !== 'new' && editingReward && (
              <BigButton
                variant="danger"
                onClick={() => {
                  rewardMutations.remove.mutate({ id: editingReward.id })
                  setEditingReward(null)
                }}
              >
                Delete
              </BigButton>
            )}
            <div className="flex-1" />
            <BigButton variant="ghost" onClick={() => setEditingReward(null)}>
              Cancel
            </BigButton>
            <BigButton onClick={saveReward} disabled={!rewardTitle.trim()}>
              Save
            </BigButton>
          </div>
        </div>
      </Dialog>
    </div>
  )
}

function WeatherSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const search = useCitySearch()
  const [query, setQuery] = useState('')
  if (!settings) return null

  return (
    <div>
      <FieldLabel>Weather</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        {settings.weather ? (
          <div className="flex items-center gap-3">
            <span className="flex-1 text-lg font-bold">{settings.weather.label}</span>
            <button
              type="button"
              onClick={() => mutation.mutate({ weather: null })}
              className="pressable rounded-full border-2 border-ember-soft px-4 py-1.5 text-sm font-bold text-ember-deep"
            >
              Remove
            </button>
          </div>
        ) : (
          <p className="text-base font-semibold text-ink-soft">Pick a location to show the forecast in the header.</p>
        )}
        <div className="flex gap-2">
          <OskInput value={query} onChange={setQuery} placeholder="Search city…" className="flex-1" />
          <BigButton variant="ghost" onClick={() => search.mutate(query)} disabled={query.trim().length < 2 || search.isPending}>
            Search
          </BigButton>
        </div>
        {search.data && (
          <div className="flex flex-col gap-1.5">
            {search.data.length === 0 && <p className="text-sm font-bold text-ink-faint">No places found</p>}
            {search.data.map((city) => (
              <button
                key={`${city.lat},${city.lon}`}
                type="button"
                onClick={() => {
                  mutation.mutate({ weather: city })
                  search.reset()
                  setQuery('')
                }}
                className="pressable rounded-xl bg-card px-4 py-2.5 text-left text-base font-bold hover:bg-sun-soft"
              >
                {city.label}
              </button>
            ))}
          </div>
        )}
        <div>
          <FieldLabel>Units</FieldLabel>
          <SegmentedControl
            value={settings.temperatureUnit}
            onChange={(temperatureUnit) => mutation.mutate({ temperatureUnit })}
            options={[
              { value: 'f', label: '°F' },
              { value: 'c', label: '°C' }
            ]}
          />
        </div>
      </div>
    </div>
  )
}

function ParentalLockSection() {
  const { data: auth } = useAuthStatus()
  const authMutations = useAuthMutations()
  const [step, setStep] = useState<null | 'new' | 'confirm'>(null)
  const [firstPin, setFirstPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  if (!auth) return null

  return (
    <div>
      <FieldLabel>Parental lock</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <p className="text-base font-semibold text-ink-soft">
          {auth.pinSet
            ? 'A PIN is required to open settings and manage calendars, people, and sync.'
            : 'Set a PIN so kids can use the calendar but not change settings.'}
        </p>
        <div className="flex gap-3">
          <BigButton
            variant="ghost"
            onClick={() => {
              setError(null)
              setStep('new')
            }}
          >
            {auth.pinSet ? 'Change PIN' : 'Set PIN'}
          </BigButton>
          {auth.pinSet && (
            <BigButton variant="danger" onClick={() => authMutations.setPin.mutate({ pin: null })}>
              Remove PIN
            </BigButton>
          )}
        </div>
      </div>

      <PinDialog
        open={step !== null}
        title={step === 'confirm' ? 'Enter it once more' : 'Choose a PIN (4–8 digits)'}
        error={error}
        onClose={() => setStep(null)}
        onSubmit={(pin) => {
          if (step === 'new') {
            setFirstPin(pin)
            setError(null)
            setStep('confirm')
          } else if (pin === firstPin) {
            authMutations.setPin.mutate({ pin })
            setStep(null)
          } else {
            setError("PINs didn't match — start again")
            setStep('new')
          }
        }}
      />
    </div>
  )
}

function CompanionSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const { data: status } = useCompanionStatus()
  const companionMutations = useCompanionMutations()
  const { data: appInfo } = useAppInfo()
  const [qr, setQr] = useState<{ url: string; dataUrl: string } | null>(null)
  const [portDraft, setPortDraft] = useState<string | null>(null)
  if (!settings) return null
  const companion = settings.companion

  const pair = async (): Promise<void> => {
    const { url } = await companionMutations.issueToken.mutateAsync(undefined)
    const dataUrl = await QRCode.toDataURL(url, { width: 480, margin: 1 })
    setQr({ url, dataUrl })
  }

  const draftPort = portDraft === null ? companion.port : Number(portDraft)
  const portValid = Number.isInteger(draftPort) && draftPort >= 1024 && draftPort <= 65535

  return (
    <div>
      <FieldLabel>Companion app</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <div className="flex items-center gap-3">
          <span className="flex-1 text-base font-semibold text-ink-soft">
            Let phones on your home Wi-Fi edit lists, meals, and chores
          </span>
          <Toggle
            checked={companion.enabled}
            onChange={(enabled) => mutation.mutate({ companion: { ...companion, enabled } })}
            label="Companion app"
          />
        </div>

        {companion.enabled && (
          <>
            <div className="flex items-center gap-3">
              <span className="text-base font-bold text-ink-soft">Port</span>
              <div className="w-28">
                <OskInput
                  value={portDraft ?? String(companion.port)}
                  onChange={(v) => setPortDraft(v.replace(/\D/g, '').slice(0, 5))}
                  placeholder="8420"
                />
              </div>
              {portDraft !== null && draftPort !== companion.port && (
                <BigButton
                  variant="ghost"
                  disabled={!portValid}
                  onClick={() => {
                    mutation.mutate({ companion: { ...companion, port: draftPort } })
                    setPortDraft(null)
                  }}
                >
                  Apply
                </BigButton>
              )}
              <span className="flex-1 text-right text-sm font-semibold text-ink-faint">
                {status?.running
                  ? `Serving${status.urls[0] ? ` at ${status.urls[0]}` : ''}`
                  : (status?.lastError ?? 'Starting…')}
              </span>
            </div>

            <div className="flex gap-3">
              <BigButton onClick={() => void pair()} disabled={!status?.running}>
                Pair a phone
              </BigButton>
              {(status?.pairedCount ?? 0) > 0 && (
                <BigButton variant="danger" onClick={() => companionMutations.unpairAll.mutate(undefined)}>
                  Unpair all devices ({status?.pairedCount})
                </BigButton>
              )}
            </div>
            <p className="text-sm font-semibold text-ink-faint">
              {appInfo?.platform === 'linux' ? (
                <>
                  If phones can't connect, open the port in the firewall:{' '}
                  <span className="font-mono font-bold">sudo ufw allow {companion.port}/tcp</span>
                </>
              ) : (
                "If phones can't connect, allow OpenSkyLight through Windows Firewall (Private networks)."
              )}
            </p>
          </>
        )}
      </div>

      <Dialog open={qr !== null} onClose={() => setQr(null)} title="Scan with the phone's camera">
        {qr && (
          <div className="flex flex-col items-center gap-3">
            <img src={qr.dataUrl} alt="Pairing QR code" className="h-64 w-64 rounded-xl bg-white p-2" />
            <p className="max-w-sm text-center text-sm font-semibold break-all text-ink-faint">{qr.url}</p>
            {(status?.urls.length ?? 0) > 1 && (
              <p className="max-w-sm text-center text-xs font-semibold text-ink-faint">
                Wrong network? This computer is also reachable at{' '}
                {status?.urls.slice(1).map((u) => new URL(u).hostname).join(', ')}
              </p>
            )}
            <p className="max-w-sm text-center text-sm font-semibold text-ink-soft">
              Then use the phone browser's “Add to Home Screen” to keep it like an app. Each scan pairs one
              device — close this and pair again for the next phone.
            </p>
            <BigButton onClick={() => setQr(null)}>Done</BigButton>
          </div>
        )}
      </Dialog>
    </div>
  )
}

function minutesToHhMm(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

function hhMmToMinutes(s: string): number {
  const [h, m] = s.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

function ScreensaverSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  if (!settings) return null
  const ss = settings.screensaver

  const pickFolder = async (): Promise<void> => {
    await ipcInvoke('screensaver:pickFolder', undefined)
    // folder is stored main-side; refresh settings
    mutation.mutate({})
  }

  return (
    <div>
      <FieldLabel>Photo screensaver</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <div className="flex items-center gap-3">
          <span className="min-w-0 flex-1 truncate text-base font-bold text-ink-soft">
            {ss.folder ?? 'No photo folder chosen'}
          </span>
          <button
            type="button"
            onClick={() => void pickFolder()}
            className="pressable rounded-full border-2 border-line bg-card px-4 py-1.5 text-sm font-bold text-ink-soft"
          >
            Choose folder
          </button>
        </div>
        <div className="flex items-end gap-6">
          <div>
            <FieldLabel>Starts after (minutes idle)</FieldLabel>
            <Stepper
              value={ss.idleMinutes}
              min={1}
              max={120}
              onChange={(idleMinutes) => mutation.mutate({ screensaver: { ...ss, idleMinutes } })}
            />
          </div>
          <div className="flex-1" />
          <BigButton
            variant="ghost"
            disabled={!ss.folder}
            onClick={() => void ipcInvoke('kiosk:previewScreensaver', undefined)}
          >
            Preview
          </BigButton>
        </div>
      </div>
    </div>
  )
}

function SleepSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  if (!settings) return null
  const sleep = settings.sleep
  return (
    <div>
      <FieldLabel>Sleep schedule</FieldLabel>
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <div className="flex items-center gap-3">
          <span className="flex-1 text-base font-semibold text-ink-soft">
            Turn the screen dark overnight; tap to wake.
          </span>
          <Toggle checked={sleep.enabled} onChange={(enabled) => mutation.mutate({ sleep: { ...sleep, enabled } })} label="Sleep mode" />
        </div>
        {sleep.enabled && (
          <div className="grid grid-cols-2 gap-4">
            <TimeField
              label="Sleep at"
              minutes={hhMmToMinutes(sleep.start)}
              timeFormat={settings.timeFormat}
              onChange={(m) => mutation.mutate({ sleep: { ...sleep, start: minutesToHhMm(m) } })}
            />
            <TimeField
              label="Wake at"
              minutes={hhMmToMinutes(sleep.end)}
              timeFormat={settings.timeFormat}
              onChange={(m) => mutation.mutate({ sleep: { ...sleep, end: minutesToHhMm(m) } })}
            />
          </div>
        )}
      </div>
    </div>
  )
}

function DisplaySection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const { data: brightness, isLoading: brightnessLoading, refetch: refetchBrightness } = useBrightness()
  const setBrightness = useSetBrightness()
  const [brightnessDraft, setBrightnessDraft] = useState<number | null>(null)
  const [bgOpen, setBgOpen] = useState(false)
  if (!settings) return null

  const rawScale = typeof settings.textScale === 'number' ? settings.textScale : 1
  const scale = Math.min(1.35, Math.max(0.85, Math.round(rawScale * 100) / 100))
  const pct = Math.round(scale * 100)
  const applyScale = (next: number): void => {
    const clamped = Math.min(1.35, Math.max(0.85, Math.round(next * 20) / 20))
    mutation.mutate({ textScale: clamped })
  }

  const displayBrightness = brightnessDraft ?? brightness?.value ?? 50
  const commitBrightness = (value: number): void => {
    setBrightnessDraft(value)
    setBrightness.mutate(
      { value },
      {
        onSettled: () => setBrightnessDraft(null)
      }
    )
  }

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-line/60 bg-paper-deep/50 p-4">
      <FieldLabel>Display</FieldLabel>

      <div>
        <p className="mb-2 text-sm font-extrabold text-ink-soft">Appearance</p>
        <SegmentedControl
          value={settings.theme}
          onChange={(theme) => mutation.mutate({ theme })}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'auto', label: 'Sunset to sunrise' }
          ]}
        />
        {settings.theme === 'auto' && (
          <p className="mt-2 text-sm font-semibold text-ink-faint">
            {settings.weather
              ? `Sun times computed for ${settings.weather.label}.`
              : 'No location set — using 7:00 pm to 7:00 am. Pick a weather location below for real sun times.'}
          </p>
        )}
      </div>

      <div className="border-t border-line/60 pt-4">
        <p className="mb-2 text-sm font-extrabold text-ink-soft">Navigation layout</p>
        <SegmentedControl
          value={settings.navLayout ?? DEFAULT_SETTINGS.navLayout}
          onChange={(navLayout) => mutation.mutate({ navLayout })}
          options={[
            { value: 'horizontal', label: 'Horizontal (top bar)' },
            { value: 'vertical', label: 'Vertical (left sidebar)' }
          ]}
        />
        <p className="mt-2 text-sm font-semibold text-ink-faint">
          {(settings.navLayout ?? 'horizontal') === 'vertical'
            ? 'Navigation tabs appear in a vertical rail along the left edge of the screen.'
            : 'Navigation tabs stay in the top bar on every screen.'}
        </p>
      </div>

      <div className="border-t border-line/60 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-extrabold text-ink-soft">Home screen background</p>
            <p className="text-sm font-semibold text-ink-faint">
              Solid color, gradient, or custom photo behind your Home tiles.
            </p>
          </div>
          <BigButton variant="ghost" onClick={() => setBgOpen(true)}>
            Customize…
          </BigButton>
        </div>
        <HomeBackgroundSheet open={bgOpen} onClose={() => setBgOpen(false)} />
      </div>

      <div className="border-t border-line/60 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-extrabold text-ink-soft">Text size</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => applyScale(scale - 0.05)}
              disabled={scale <= 0.85}
              aria-label="Decrease text size"
              className="pressable flex h-12 min-w-14 items-center justify-center rounded-2xl border-2 border-line bg-card px-3 text-lg font-extrabold text-ink disabled:opacity-35"
            >
              A−
            </button>
            <span className="min-w-18 text-center font-display text-2xl font-semibold tabular-nums text-ink">
              {pct}%
            </span>
            <button
              type="button"
              onClick={() => applyScale(scale + 0.05)}
              disabled={scale >= 1.35}
              aria-label="Increase text size"
              className="pressable flex h-12 min-w-14 items-center justify-center rounded-2xl border-2 border-line bg-card px-3 text-lg font-extrabold text-ink disabled:opacity-35"
            >
              A+
            </button>
            <button
              type="button"
              onClick={() => applyScale(1)}
              disabled={pct === 100}
              className="pressable min-h-12 rounded-2xl border-2 border-line bg-card px-4 text-sm font-extrabold text-ink-soft disabled:opacity-35"
            >
              Reset
            </button>
          </div>
        </div>
        <div className="mt-3 rounded-xl border border-line/60 bg-card px-4 py-3">
          <p className="font-bold text-ink">
            Preview: Family dinner at 6:00 pm · 12 / 15 temple trips
          </p>
          <p className="mt-0.5 text-sm font-semibold text-ink-soft">
            Adjusts text across the entire wall display relative to your chosen size.
          </p>
        </div>
      </div>

      <div className="border-t border-line/60 pt-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-extrabold text-ink-soft">Display brightness</p>
          <span className="text-sm font-extrabold tabular-nums text-ink-soft">
            {brightness?.supported ? `${displayBrightness}%` : brightnessLoading ? 'Checking…' : 'Unavailable'}
          </span>
        </div>
        {brightness?.supported ? (
          <div className="mt-2 flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              aria-label="Display brightness"
              value={displayBrightness}
              onChange={(e) => setBrightnessDraft(Number(e.target.value))}
              onPointerUp={(e) => commitBrightness(Number((e.target as HTMLInputElement).value))}
              onKeyUp={(e) => commitBrightness(Number((e.target as HTMLInputElement).value))}
              className="h-12 w-full cursor-pointer accent-ember"
            />
          </div>
        ) : (
          <div className="mt-2 flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-ink-soft">
              {brightnessLoading
                ? 'Detecting DDC/CI monitor…'
                : (brightness?.error ?? 'No DDC/CI external display detected.')}
            </p>
            <button
              type="button"
              onClick={() => void refetchBrightness()}
              className="pressable shrink-0 rounded-full border-2 border-line bg-card px-4 py-2 text-sm font-bold text-ink-soft"
            >
              Retry
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

const NAV_TAB_TOGGLES: { id: OptionalNavTab; label: string; description: string }[] = [
  { id: 'chores', label: 'Chores', description: 'Daily chores and star rewards' },
  { id: 'lists', label: 'Lists', description: 'Shared household shopping and to-do lists' },
  { id: 'goals', label: 'Goals', description: 'Temple attendance pool and scripture study' },
  { id: 'gratitude', label: 'Gratitude Tree', description: 'Family gratitude leaves, drawings, and voice notes' },
  { id: 'bargains', label: 'Deals', description: 'Shared grocery store bargain finds' },
  { id: 'recipes', label: 'Recipes', description: 'Quick launcher for Paprika or Mealie' }
]

function NavigationTabsSection() {
  const { data: settings } = useSettings()
  const { data: extensions = [] } = useExtensions()
  const mutation = useSettingsMutation()
  const visibleTabs = settings?.visibleTabs ?? DEFAULT_SETTINGS.visibleTabs
  const extensionNavTabs = settings?.extensionNavTabs ?? DEFAULT_SETTINGS.extensionNavTabs
  const extNavTabs = collectExtensionNavTabs(extensions)

  const toggleTab = (id: OptionalNavTab, visible: boolean): void => {
    mutation.mutate({ visibleTabs: { ...visibleTabs, [id]: visible } })
    if (!visible && useUi.getState().view === id) {
      useUi.getState().setView('home')
    }
  }

  const toggleExtensionTab = (id: string, visible: boolean): void => {
    mutation.mutate({ extensionNavTabs: { ...extensionNavTabs, [id]: visible } })
    if (!visible && useUi.getState().view === id) {
      useUi.getState().setView('home')
    }
  }

  const surfaceLabel = (kiosk: boolean, companion: boolean): string =>
    kiosk && companion ? 'Kiosk & Phone Companion' : kiosk ? 'Kiosk top bar' : 'Phone Companion'

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line/60 bg-paper-deep/50 p-4">
      <div>
        <FieldLabel>Navigation tabs</FieldLabel>
        <p className="text-sm font-semibold text-ink-soft">
          Choose which app tabs appear in the top bar and Phone Companion. Home and Calendar are always shown.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        {NAV_TAB_TOGGLES.map((tab) => (
          <div
            key={tab.id}
            className="flex items-center justify-between gap-3 rounded-xl border border-line/60 bg-card px-4 py-3"
          >
            <div className="min-w-0 flex-1">
              <p className="text-base font-extrabold text-ink">{tab.label}</p>
              <p className="text-sm font-semibold text-ink-soft">{tab.description}</p>
            </div>
            <Toggle
              checked={visibleTabs[tab.id] !== false}
              onChange={(checked) => toggleTab(tab.id, checked)}
              label={`Show ${tab.label} tab`}
            />
          </div>
        ))}
        {extNavTabs.length > 0 && (
          <>
            <div className="pt-2 text-xs font-extrabold tracking-wide text-ink-faint uppercase">
              Installed extension tabs
            </div>
            {extNavTabs.map((tab) => (
              <div
                key={tab.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-line/60 bg-card px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-base font-extrabold text-ink">{tab.label}</p>
                    <span className="rounded-full bg-ember/15 px-2 py-0.5 text-[11px] font-extrabold text-ember-deep">
                      Extension
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-ink-soft">
                    {tab.extensionName} · {surfaceLabel(tab.kiosk, tab.companion)}
                  </p>
                </div>
                <Toggle
                  checked={extensionNavTabs[tab.id] !== false}
                  onChange={(checked) => toggleExtensionTab(tab.id, checked)}
                  label={`Show ${tab.label} tab`}
                />
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  )
}

function GeneralTab() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const setSettingsOpen = useUi((s) => s.setSettingsOpen)
  if (!settings) return null
  return (
    <div className="flex flex-col gap-6">
      <DisplaySection />
      <NavigationTabsSection />
      <WeatherSection />
      <ScreensaverSection />
      <SleepSection />
      <div>
        <FieldLabel>Default screen</FieldLabel>
        <SegmentedControl
          value={settings.defaultView === 'home' ? 'home' : 'week'}
          onChange={(defaultView) => mutation.mutate({ defaultView })}
          options={[
            { value: 'home', label: 'Home' },
            { value: 'week', label: 'Week' }
          ]}
        />
      </div>
      <div>
        <FieldLabel>Time format</FieldLabel>
        <SegmentedControl
          value={settings.timeFormat}
          onChange={(timeFormat) => mutation.mutate({ timeFormat })}
          options={[
            { value: '12h', label: '12-hour' },
            { value: '24h', label: '24-hour' }
          ]}
        />
      </div>
      <div className="flex items-center gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <span className="flex-1 text-base font-semibold text-ink-soft">
          Launch OpenSkyLight when the computer starts (installed app only)
        </span>
        <Toggle
          checked={settings.launchOnStartup}
          onChange={(launchOnStartup) => mutation.mutate({ launchOnStartup })}
          label="Launch on startup"
        />
      </div>
      <ParentalLockSection />
      <CompanionSection />
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <FieldLabel>Device &amp; System Settings</FieldLabel>
        <p className="text-base font-semibold text-ink-soft">
          Configure Wi-Fi, display brightness, audio volume, and system options in GNOME Settings.
        </p>
        <BigButton
          onClick={() => {
            setSettingsOpen(false)
            void ipcInvoke('kiosk:openGnomeSettings', undefined)
          }}
        >
          Open Device Settings (Wi-Fi, Display, Audio)
        </BigButton>
      </div>
    </div>
  )
}

function RecipesTab() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const { data: mealSync } = useMealSyncStatus()
  const mealSyncMut = useMealSyncMutations()
  const [mealieDraft, setMealieDraft] = useState<string | null>(null)
  const [mealieToken, setMealieToken] = useState('')
  const [paprikaEmail, setPaprikaEmail] = useState('')
  const [paprikaPassword, setPaprikaPassword] = useState('')
  const [paprikaErr, setPaprikaErr] = useState<string | null>(null)
  if (!settings) return null

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <FieldLabel>Default Recipes App</FieldLabel>
        <SegmentedControl
          value={settings.recipesMode}
          onChange={(recipesMode) => mutation.mutate({ recipesMode })}
          options={[
            { value: 'paprika', label: 'Paprika' },
            { value: 'mealie', label: 'Mealie' }
          ]}
        />
        <p className="text-sm font-semibold text-ink-soft">
          You can also long-press the Recipes button in the header to switch between Paprika and Mealie.
        </p>
      </div>

      {settings.recipesMode === 'mealie' && (
        <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
          <FieldLabel>Mealie Server URL</FieldLabel>
          <OskInput
            value={mealieDraft ?? settings.mealieUrl}
            onChange={setMealieDraft}
            placeholder="https://mealie.example.com"
          />
          {mealieDraft !== null && mealieDraft !== settings.mealieUrl && (
            <BigButton
              onClick={() => {
                mutation.mutate({ mealieUrl: mealieDraft.trim() })
                setMealieDraft(null)
              }}
            >
              Save Mealie URL
            </BigButton>
          )}
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <div className="flex items-center justify-between gap-2">
          <FieldLabel>Meal Plan Sync (Meals Today)</FieldLabel>
          <span className="rounded-full bg-card px-3 py-1 text-xs font-extrabold text-ink-soft">
            Active: {settings.recipesMode === 'mealie' ? 'Mealie' : 'Paprika'}
          </span>
        </div>
        <p className="text-sm font-semibold text-ink-soft">
          Automatically pulls your meal plan for the active Recipes app into the Meals Today card and week strip.
        </p>
        {mealSync?.lastError && (
          <p role="status" aria-live="polite" className="text-sm font-bold text-ember-deep">
            Last sync error: {mealSync.lastError}
          </p>
        )}
        {mealSync?.lastSyncedAt && !mealSync.lastError && (
          <p className="text-xs font-bold text-ink-faint">
            Last synced: {new Date(mealSync.lastSyncedAt).toLocaleString()}
          </p>
        )}

        {settings.recipesMode === 'mealie' && (
          <div className="flex flex-col gap-2 rounded-xl bg-card p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-ink">Mealie API Token</span>
              <span className="text-xs font-bold text-ink-faint">
                {mealSync?.mealieConfigured ? 'Configured' : 'Not set'}
              </span>
            </div>
            <OskInput
              value={mealieToken}
              onChange={setMealieToken}
              placeholder={mealSync?.mealieConfigured ? 'Enter new token to replace' : 'Paste Mealie long-lived API token'}
            />
            <div className="flex flex-wrap gap-2">
              <BigButton
                onClick={() => {
                  if (!mealieToken.trim()) return
                  mealSyncMut.setMealieToken.mutate(
                    { token: mealieToken.trim() },
                    { onSuccess: () => setMealieToken('') }
                  )
                }}
                disabled={!mealieToken.trim() || mealSyncMut.setMealieToken.isPending}
              >
                {mealSyncMut.setMealieToken.isPending ? 'Saving…' : 'Save Mealie token'}
              </BigButton>
              {mealSync?.mealieConfigured && (
                <BigButton
                  variant="ghost"
                  onClick={() => mealSyncMut.setMealieToken.mutate({ token: null })}
                  disabled={mealSyncMut.setMealieToken.isPending}
                >
                  Clear token
                </BigButton>
              )}
            </div>
          </div>
        )}

        {settings.recipesMode === 'paprika' && (
          <div className="flex flex-col gap-2 rounded-xl bg-card p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-ink">Paprika Cloud Sync</span>
              <span className="text-xs font-bold text-ink-faint">
                {mealSync?.paprikaEmail ? mealSync.paprikaEmail : 'Not connected'}
              </span>
            </div>
            {mealSync?.paprikaEmail ? (
              <BigButton
                variant="ghost"
                onClick={() => mealSyncMut.disconnectPaprika.mutate(undefined)}
                disabled={mealSyncMut.disconnectPaprika.isPending}
              >
                Disconnect Paprika
              </BigButton>
            ) : (
              <>
                <OskInput
                  value={paprikaEmail}
                  onChange={setPaprikaEmail}
                  placeholder="Paprika account email"
                />
                <OskInput
                  value={paprikaPassword}
                  onChange={setPaprikaPassword}
                  placeholder="Paprika password"
                />
                {paprikaErr && <p className="text-sm font-bold text-ember-deep">{paprikaErr}</p>}
                <BigButton
                  onClick={() => {
                    setPaprikaErr(null)
                    mealSyncMut.connectPaprika.mutate(
                      { email: paprikaEmail.trim(), password: paprikaPassword },
                      {
                        onSuccess: () => {
                          setPaprikaEmail('')
                          setPaprikaPassword('')
                        },
                        onError: (err) => setPaprikaErr(err instanceof Error ? err.message : 'Sign-in failed')
                      }
                    )
                  }}
                  disabled={!paprikaEmail.trim() || !paprikaPassword || mealSyncMut.connectPaprika.isPending}
                >
                  {mealSyncMut.connectPaprika.isPending ? 'Signing in…' : 'Connect Paprika'}
                </BigButton>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function FamilyHubTab() {
  return (
    <div className="flex flex-col gap-6">
      <FamilyHubSection />
    </div>
  )
}

function GoalsTab({ onOpenFamilyHub }: { onOpenFamilyHub: () => void }) {
  const { data: hub } = useFamilyHubStatus()

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <FieldLabel>Shared Temple Attendance</FieldLabel>
          <span className="rounded-full bg-card px-3 py-1 text-sm font-extrabold text-ink-soft">
            {hub?.connected ? `Connected: ${hub.groupName ?? 'Family'}` : 'Not connected'}
          </span>
        </div>
        <p className="text-base font-semibold text-ink-soft">
          {hub?.connected
            ? `Household "${hub.displayName}" is connected to your extended family's shared Temple goal. Attendance counts stay strictly anonymous.`
            : 'Connect to your Family Hub to join your extended family’s anonymous monthly Temple attendance goal.'}
        </p>
        <div>
          <BigButton variant={hub?.connected ? 'ghost' : 'primary'} onClick={onOpenFamilyHub}>
            {hub?.connected ? 'Manage Family Hub' : 'Connect Family Hub'}
          </BigButton>
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-2xl bg-paper-deep/50 p-4">
        <FieldLabel>Scripture Study</FieldLabel>
        <p className="text-base font-semibold text-ink-soft">
          Scripture study rows (Family Study, per-member, and custom tracks) are stored locally on this display and
          can be added, edited, or archived directly on the Goals page.
        </p>
      </div>
    </div>
  )
}

function GratitudeTab({ onOpenFamilyHub }: { onOpenFamilyHub: () => void }) {
  const { data: settings } = useSettings()
  const { data: hub } = useFamilyHubStatus()
  const gratitude = settings?.gratitude ?? { shareWithFamily: true, pinGateAdd: false }

  return (
    <div className="flex flex-col gap-6">
      <GratitudeSettingsSection />
      {gratitude.shareWithFamily && hub && !hub.connected && (
        <div className="flex flex-col gap-3 rounded-2xl border-2 border-ember-soft bg-paper-deep/50 p-4">
          <p className="text-base font-bold text-ink">
            Connect to Family Hub to share your Gratitude Tree with extended family.
          </p>
          <div>
            <BigButton onClick={onOpenFamilyHub}>Connect Family Hub</BigButton>
          </div>
        </div>
      )}
    </div>
  )
}

function GratitudeSettingsSection() {
  const { data: settings } = useSettings()
  const mutation = useSettingsMutation()
  const gratitude = settings?.gratitude ?? { shareWithFamily: true, pinGateAdd: false }

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
      <FieldLabel>Gratitude Tree</FieldLabel>
      <div className="flex items-center justify-between gap-3 rounded-xl bg-card p-3">
        <div className="min-w-0 flex-1">
          <p className="text-base font-extrabold text-ink">Share tree with extended family</p>
          <p className="text-sm font-semibold text-ink-soft">
            Allows siblings in your Family Hub group to browse and listen to your tree (read-only).
          </p>
        </div>
        <Toggle
          checked={gratitude.shareWithFamily}
          onChange={(shareWithFamily) =>
            mutation.mutate({ gratitude: { ...gratitude, shareWithFamily } })
          }
          label="Share tree with extended family"
        />
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl bg-card p-3">
        <div className="min-w-0 flex-1">
          <p className="text-base font-extrabold text-ink">Require Parent PIN to add leaves</p>
          <p className="text-sm font-semibold text-ink-soft">
            When Parent PIN is enabled, prompts for PIN (or remote Phone Companion unlock) before opening the composer.
          </p>
        </div>
        <Toggle
          checked={gratitude.pinGateAdd}
          onChange={(pinGateAdd) => mutation.mutate({ gratitude: { ...gratitude, pinGateAdd } })}
          label="Require Parent PIN to add leaves"
        />
      </div>
    </div>
  )
}

function FamilyHubSection() {
  const { data: hub } = useFamilyHubStatus()
  const mut = useFamilyHubMutations()
  const [serverUrl, setServerUrl] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [editName, setEditName] = useState('')
  const [err, setErr] = useState<string | null>(null)

  const effectiveServer = serverUrl || hub?.serverUrl || ''

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-paper-deep/50 p-4">
      <div className="flex items-center justify-between gap-2">
        <FieldLabel>Family Hub (Shared Goals &amp; More)</FieldLabel>
        <span className="rounded-full bg-card px-3 py-1 text-sm font-extrabold text-ink-soft">
          {hub?.connected ? `Joined: ${hub.groupName ?? 'Family'}` : 'Not connected'}
        </span>
      </div>
      <p className="text-base font-semibold text-ink-soft">
        Connect once to unlock shared extended-family features (Temple Attendance goals, Gratitude Tree, and upcoming
        shared apps like Bargain Finds). Temple attendance stays strictly anonymous.
      </p>

      {hub?.lastError && (
        <p role="status" aria-live="polite" className="text-sm font-bold text-ember-deep">
          Last sync error: {hub.lastError}
        </p>
      )}
      {err && <p className="text-sm font-bold text-ember-deep">{err}</p>}

      {hub?.connected ? (
        <div className="flex flex-col gap-2.5 rounded-xl bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-base font-bold">
            <span className="text-ink-soft">
              Household: <span className="text-ink">{hub.displayName}</span>
            </span>
            <span className="text-sm text-ink-faint">{hub.serverUrl}</span>
          </div>
          {hub.lastSyncedAt && !hub.lastError && (
            <p className="text-sm font-bold text-ink-faint">
              Last synced: {new Date(hub.lastSyncedAt).toLocaleString()}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-44 flex-1">
              <OskInput
                value={editName}
                onChange={setEditName}
                placeholder="Rename household…"
              />
            </div>
            <BigButton
              variant="ghost"
              disabled={!editName.trim() || mut.updateDisplayName.isPending}
              onClick={() => {
                setErr(null)
                mut.updateDisplayName.mutate(
                  { displayName: editName.trim() },
                  {
                    onSuccess: () => setEditName(''),
                    onError: (e) => setErr(e instanceof Error ? e.message : 'Rename failed')
                  }
                )
              }}
            >
              Update name
            </BigButton>
            <BigButton
              variant="ghost"
              disabled={mut.disconnect.isPending}
              onClick={() => {
                setErr(null)
                mut.disconnect.mutate(undefined)
              }}
            >
              Disconnect
            </BigButton>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2 rounded-xl bg-card p-3">
          <OskInput
            value={serverUrl}
            onChange={setServerUrl}
            placeholder="https://hub.example.com"
          />
          <OskInput
            value={inviteCode}
            onChange={setInviteCode}
            placeholder="Family invite code (e.g. FAMILY-2026)"
          />
          <OskInput
            value={displayName}
            onChange={setDisplayName}
            placeholder="Household display name (e.g. The Smiths)"
          />
          <BigButton
            disabled={!effectiveServer.trim() || !inviteCode.trim() || !displayName.trim() || mut.join.isPending}
            onClick={() => {
              setErr(null)
              mut.join.mutate(
                {
                  serverUrl: effectiveServer.trim(),
                  inviteCode: inviteCode.trim(),
                  displayName: displayName.trim()
                },
                {
                  onSuccess: () => {
                    setInviteCode('')
                    setDisplayName('')
                  },
                  onError: (e) => setErr(e instanceof Error ? e.message : 'Could not join group')
                }
              )
            }}
          >
            {mut.join.isPending ? 'Joining…' : 'Join Family Hub'}
          </BigButton>
        </div>
      )}
    </div>
  )
}

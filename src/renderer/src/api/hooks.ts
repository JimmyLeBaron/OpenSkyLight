import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ipcInvoke } from './client'
import type {
  BargainCreateInput,
  BargainUpdateInput,
  CalendarCreateInput,
  CalendarUpdateInput,
  EventCreateInput,
  EventDeleteInput,
  EventUpdateInput,
  GratitudeCreateInput,
  PersonCreateInput,
  PersonUpdateInput,
  AppSettings
} from '@shared/types'
import type { DateRange } from '@shared/dates'
import { useToasts } from '../stores/toastStore'

export function useAppInfo() {
  return useQuery({ queryKey: ['appInfo'], queryFn: () => ipcInvoke('app:getInfo', undefined), staleTime: Infinity })
}

export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => ipcInvoke('settings:getAll', undefined) })
}

export function usePeople() {
  return useQuery({ queryKey: ['people'], queryFn: () => ipcInvoke('people:list', undefined) })
}

export function useCalendars() {
  return useQuery({ queryKey: ['calendars'], queryFn: () => ipcInvoke('calendars:list', undefined) })
}

export function useEventDetail(id: string | null) {
  return useQuery({
    queryKey: ['event', id],
    queryFn: () => ipcInvoke('events:get', { id: id! }),
    enabled: id !== null
  })
}

export function useOccurrences(range: DateRange) {
  return useQuery({
    queryKey: ['occurrences', range.start, range.end],
    queryFn: () => ipcInvoke('events:getOccurrences', { start: range.start, end: range.end }),
    placeholderData: (prev) => prev
  })
}

function useInvalidatingMutation<TInput, TOutput>(
  fn: (input: TInput) => Promise<TOutput>,
  keys: string[][]
) {
  const queryClient = useQueryClient()
  const pushToast = useToasts((s) => s.push)
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      for (const key of keys) void queryClient.invalidateQueries({ queryKey: key })
    },
    onError: (err: Error) => pushToast(err.message)
  })
}

export function useEventMutations() {
  const create = useInvalidatingMutation((input: EventCreateInput) => ipcInvoke('events:create', input), [
    ['occurrences']
  ])
  const update = useInvalidatingMutation((input: EventUpdateInput) => ipcInvoke('events:update', input), [
    ['occurrences']
  ])
  const remove = useInvalidatingMutation((input: EventDeleteInput) => ipcInvoke('events:delete', input), [
    ['occurrences']
  ])
  return { create, update, remove }
}

export function usePeopleMutations() {
  const keys = [['people'], ['occurrences'], ['scriptureTracks'], ['scriptureMonth']]
  return {
    create: useInvalidatingMutation((input: PersonCreateInput) => ipcInvoke('people:create', input), keys),
    update: useInvalidatingMutation((input: PersonUpdateInput) => ipcInvoke('people:update', input), keys),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('people:delete', input), keys)
  }
}

export function useCalendarMutations() {
  const keys = [['calendars'], ['occurrences']]
  return {
    create: useInvalidatingMutation((input: CalendarCreateInput) => ipcInvoke('calendars:create', input), keys),
    update: useInvalidatingMutation((input: CalendarUpdateInput) => ipcInvoke('calendars:update', input), keys),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('calendars:delete', input), keys)
  }
}

export function useSettingsMutation() {
  return useInvalidatingMutation(
    (patch: Partial<AppSettings>) => ipcInvoke('settings:set', { patch }),
    [['settings'], ['occurrences'], ['weather']]
  )
}

export function useGoogleStatus() {
  return useQuery({ queryKey: ['googleStatus'], queryFn: () => ipcInvoke('google:getStatus', undefined) })
}

export function useRemoteCalendars(accountId: string | null) {
  return useQuery({
    queryKey: ['remoteCalendars', accountId],
    queryFn: () => ipcInvoke('google:listRemoteCalendars', { accountId: accountId! }),
    enabled: accountId !== null,
    staleTime: 60_000
  })
}

export function useSyncStatus() {
  return useQuery({
    queryKey: ['syncStatus'],
    queryFn: () => ipcInvoke('sync:getStatus', undefined),
    refetchInterval: 15_000
  })
}

export function useGoogleMutations() {
  const calendarKeys = [['googleStatus'], ['remoteCalendars'], ['calendars'], ['occurrences'], ['syncStatus']]
  return {
    setCredentials: useInvalidatingMutation(
      (input: { clientId: string; clientSecret: string }) => ipcInvoke('google:setCredentials', input),
      [['googleStatus']]
    ),
    connect: useInvalidatingMutation(() => ipcInvoke('google:connect', undefined), calendarKeys),
    disconnect: useInvalidatingMutation(
      (input: { accountId: string }) => ipcInvoke('google:disconnect', input),
      calendarKeys
    ),
    setCalendarSelected: useInvalidatingMutation(
      (input: {
        accountId: string
        googleCalendarId: string
        name: string
        color: string
        readOnly: boolean
        selected: boolean
      }) => ipcInvoke('google:setCalendarSelected', input),
      calendarKeys
    )
  }
}

export function useIcsMutations() {
  return {
    add: useInvalidatingMutation(
      (input: { url: string; name: string; color: string }) => ipcInvoke('ics:add', input),
      [['calendars'], ['occurrences'], ['syncStatus']]
    )
  }
}

export function useCaldavStatus() {
  return useQuery({ queryKey: ['caldavStatus'], queryFn: () => ipcInvoke('caldav:getStatus', undefined) })
}

export function useCaldavRemoteCalendars(accountId: string | null) {
  return useQuery({
    queryKey: ['caldavRemoteCalendars', accountId],
    queryFn: () => ipcInvoke('caldav:listRemoteCalendars', { accountId: accountId! }),
    enabled: accountId !== null,
    staleTime: 60_000
  })
}

export function useCaldavMutations() {
  const calendarKeys = [['caldavStatus'], ['caldavRemoteCalendars'], ['calendars'], ['occurrences'], ['syncStatus']]
  return {
    connect: useInvalidatingMutation(
      (input: { serverUrl?: string; username: string; password: string }) => ipcInvoke('caldav:connect', input),
      calendarKeys
    ),
    disconnect: useInvalidatingMutation(
      (input: { accountId: string }) => ipcInvoke('caldav:disconnect', input),
      calendarKeys
    ),
    setCalendarSelected: useInvalidatingMutation(
      (input: {
        accountId: string
        caldavUrl: string
        name: string
        color: string
        readOnly: boolean
        selected: boolean
      }) => ipcInvoke('caldav:setCalendarSelected', input),
      calendarKeys
    )
  }
}

export function useSyncNow() {
  return useInvalidatingMutation(() => ipcInvoke('sync:now', undefined), [['syncStatus']])
}

export function useChores() {
  return useQuery({ queryKey: ['chores'], queryFn: () => ipcInvoke('chores:list', undefined) })
}

export function useChoresDay(date: string) {
  return useQuery({
    queryKey: ['choresDay', date],
    queryFn: () => ipcInvoke('chores:getDay', { date }),
    placeholderData: (prev) => prev
  })
}

export function useBalances() {
  return useQuery({ queryKey: ['balances'], queryFn: () => ipcInvoke('stars:balances', undefined) })
}

export function useChoreMutations() {
  const defKeys = [['chores'], ['choresDay']]
  const checkKeys = [['choresDay'], ['balances']]
  return {
    create: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'chores:create'>>[1]) => ipcInvoke('chores:create', input),
      defKeys
    ),
    update: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'chores:update'>>[1]) => ipcInvoke('chores:update', input),
      defKeys
    ),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('chores:delete', input), defKeys),
    complete: useInvalidatingMutation(
      (input: { choreId: string; date: string }) => ipcInvoke('chores:complete', input),
      checkKeys
    ),
    uncomplete: useInvalidatingMutation(
      (input: { choreId: string; date: string }) => ipcInvoke('chores:uncomplete', input),
      checkKeys
    )
  }
}

export function useRewards() {
  return useQuery({ queryKey: ['rewards'], queryFn: () => ipcInvoke('rewards:list', undefined) })
}

export function useRedemptions() {
  return useQuery({ queryKey: ['redemptions'], queryFn: () => ipcInvoke('rewards:redemptions', undefined) })
}

export function useRewardMutations() {
  return {
    create: useInvalidatingMutation(
      (input: { title: string; costStars: number }) => ipcInvoke('rewards:create', input),
      [['rewards']]
    ),
    update: useInvalidatingMutation(
      (input: { id: string; title?: string; costStars?: number; active?: boolean }) =>
        ipcInvoke('rewards:update', input),
      [['rewards']]
    ),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('rewards:delete', input), [['rewards']]),
    redeem: useInvalidatingMutation(
      (input: { rewardId: string; personId: string }) => ipcInvoke('rewards:redeem', input),
      [['balances'], ['redemptions']]
    ),
    grant: useInvalidatingMutation(
      (input: { redemptionId: string }) => ipcInvoke('rewards:grant', input),
      [['redemptions']]
    )
  }
}

export function useLists() {
  return useQuery({ queryKey: ['lists'], queryFn: () => ipcInvoke('lists:getAll', undefined) })
}

export function useListMutations() {
  const keys = [['lists']]
  return {
    create: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'lists:create'>>[1]) => ipcInvoke('lists:create', input),
      keys
    ),
    update: useInvalidatingMutation(
      (input: { id: string; name?: string; color?: string }) => ipcInvoke('lists:update', input),
      keys
    ),
    remove: useInvalidatingMutation((input: { id: string }) => ipcInvoke('lists:delete', input), keys),
    addItem: useInvalidatingMutation(
      (input: { listId: string; text: string }) => ipcInvoke('listItems:add', input),
      keys
    ),
    toggleItem: useInvalidatingMutation((input: { id: string }) => ipcInvoke('listItems:toggle', input), keys),
    removeItem: useInvalidatingMutation((input: { id: string }) => ipcInvoke('listItems:delete', input), keys),
    clearChecked: useInvalidatingMutation(
      (input: { listId: string }) => ipcInvoke('listItems:clearChecked', input),
      keys
    )
  }
}

export function useMeals(start: string, end: string) {
  return useQuery({
    queryKey: ['meals', start, end],
    queryFn: () => ipcInvoke('meals:getRange', { start, end }),
    placeholderData: (prev) => prev
  })
}

export function useMealMutations() {
  return {
    set: useInvalidatingMutation(
      (input: Parameters<typeof ipcInvoke<'meals:set'>>[1]) => ipcInvoke('meals:set', input),
      [['meals']]
    )
  }
}

export function useMealSyncStatus() {
  return useQuery({
    queryKey: ['mealSyncStatus'],
    queryFn: () => ipcInvoke('meals:getSyncStatus', undefined)
  })
}

export function useMealSyncMutations() {
  const keys = [['mealSyncStatus'], ['meals'], ['syncStatus']]
  return {
    setMealieToken: useInvalidatingMutation(
      (input: { token: string | null }) => ipcInvoke('meals:setMealieToken', input),
      keys
    ),
    connectPaprika: useInvalidatingMutation(
      (input: { email: string; password: string }) => ipcInvoke('meals:connectPaprika', input),
      keys
    ),
    disconnectPaprika: useInvalidatingMutation(
      () => ipcInvoke('meals:disconnectPaprika', undefined),
      keys
    )
  }
}

export function useWeather() {
  return useQuery({
    queryKey: ['weather'],
    queryFn: () => ipcInvoke('weather:get', undefined),
    refetchInterval: 10 * 60_000,
    retry: 2
  })
}

export function useCitySearch() {
  return useMutation({
    mutationFn: (query: string) => ipcInvoke('weather:searchCity', { query })
  })
}

export function useAuthStatus() {
  return useQuery({ queryKey: ['authStatus'], queryFn: () => ipcInvoke('auth:getStatus', undefined) })
}

export function useAuthMutations() {
  const keys = [['authStatus']]
  return {
    verifyPin: useInvalidatingMutation((input: { pin: string }) => ipcInvoke('auth:verifyPin', input), keys),
    setPin: useInvalidatingMutation((input: { pin: string | null }) => ipcInvoke('auth:setPin', input), keys),
    lock: useInvalidatingMutation(() => ipcInvoke('auth:lock', undefined), keys)
  }
}

export function useCompanionStatus() {
  return useQuery({
    queryKey: ['companionStatus'],
    queryFn: () => ipcInvoke('companion:getStatus', undefined),
    refetchInterval: 5_000 // cheap local IPC; tracks server start/stop + pair count
  })
}

export function useCompanionMutations() {
  const keys = [['companionStatus']]
  return {
    issueToken: useInvalidatingMutation(() => ipcInvoke('companion:issueToken', undefined), keys),
    unpairAll: useInvalidatingMutation(() => ipcInvoke('companion:unpairAll', undefined), keys)
  }
}

export function useBrightness() {
  return useQuery({
    queryKey: ['kioskBrightness'],
    queryFn: () => ipcInvoke('kiosk:getBrightness', undefined),
    staleTime: 10_000
  })
}

export function useSetBrightness() {
  return useInvalidatingMutation(
    (input: { value: number }) => ipcInvoke('kiosk:setBrightness', input),
    [['kioskBrightness']]
  )
}

export function useFamilyHubStatus() {
  return useQuery({
    queryKey: ['familyHubStatus'],
    queryFn: () => ipcInvoke('familyHub:getStatus', undefined),
    refetchInterval: 30_000
  })
}

export function useFamilyHubMutations() {
  const keys = [['familyHubStatus'], ['templeMonth']]
  return {
    join: useInvalidatingMutation(
      (input: { serverUrl: string; inviteCode: string; displayName: string }) =>
        ipcInvoke('familyHub:join', input),
      keys
    ),
    updateDisplayName: useInvalidatingMutation(
      (input: { displayName: string }) => ipcInvoke('familyHub:updateDisplayName', input),
      [['familyHubStatus']]
    ),
    disconnect: useInvalidatingMutation(() => ipcInvoke('familyHub:disconnect', undefined), keys)
  }
}

export function useTempleMonth(month: string) {
  return useQuery({
    queryKey: ['templeMonth', month],
    queryFn: () => ipcInvoke('goals:getTempleMonth', { month }),
    refetchInterval: 60_000,
    placeholderData: (prev) => prev
  })
}

export function useTempleMutations() {
  const keys = [['templeMonth'], ['familyHubStatus']]
  return {
    setGoal: useInvalidatingMutation(
      (input: { month: string; targetCount: number }) => ipcInvoke('goals:setTempleGoal', input),
      keys
    ),
    adjustCount: useInvalidatingMutation(
      (input: { month: string; delta: 1 | -1 }) => ipcInvoke('goals:adjustTempleCount', input),
      keys
    )
  }
}

export function useScriptureTracks() {
  return useQuery({
    queryKey: ['scriptureTracks'],
    queryFn: () => ipcInvoke('goals:listScriptureTracks', undefined)
  })
}

export function useScriptureMonth(month: string) {
  return useQuery({
    queryKey: ['scriptureMonth', month],
    queryFn: () => ipcInvoke('goals:getScriptureMonth', { month }),
    placeholderData: (prev) => prev
  })
}

export function useScriptureMutations() {
  const keys = [['scriptureTracks'], ['scriptureMonth']]
  return {
    createTrack: useInvalidatingMutation(
      (input: { label: string; personId?: string | null; color?: string }) =>
        ipcInvoke('goals:createScriptureTrack', input),
      keys
    ),
    updateTrack: useInvalidatingMutation(
      (input: { id: string; label?: string; color?: string; active?: boolean; sortOrder?: number }) =>
        ipcInvoke('goals:updateScriptureTrack', input),
      keys
    ),
    deleteTrack: useInvalidatingMutation(
      (input: { id: string }) => ipcInvoke('goals:deleteScriptureTrack', input),
      keys
    ),
    toggleLog: useInvalidatingMutation(
      (input: { trackId: string; date: string }) => ipcInvoke('goals:toggleScriptureLog', input),
      [['scriptureMonth']]
    )
  }
}

export function useGratitudeHouseholds(year: number) {
  return useQuery({
    queryKey: ['gratitudeHouseholds', year],
    queryFn: () => ipcInvoke('gratitude:listHouseholds', { year }),
    refetchInterval: 60_000
  })
}

export function useGratitudeTree(householdId: string | null, year: number) {
  return useQuery({
    queryKey: ['gratitudeTree', householdId ?? 'local', year],
    queryFn: () => ipcInvoke('gratitude:getTree', { householdId: householdId ?? undefined, year }),
    refetchInterval: 60_000,
    placeholderData: (prev) => prev
  })
}

export function useGratitudeMedia(leafId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['gratitudeMedia', leafId],
    queryFn: () => ipcInvoke('gratitude:getMedia', { leafId: leafId! }),
    enabled: enabled && leafId !== null,
    staleTime: 5 * 60_000
  })
}

export function useGratitudeMutations() {
  const keys = [['gratitudeTree'], ['gratitudeHouseholds']]
  return {
    createLeaf: useInvalidatingMutation(
      (input: GratitudeCreateInput) => ipcInvoke('gratitude:createLeaf', input),
      keys
    ),
    deleteLeaf: useInvalidatingMutation(
      (input: { id: string }) => ipcInvoke('gratitude:deleteLeaf', input),
      keys
    )
  }
}

export function useBargains() {
  return useQuery({
    queryKey: ['bargains'],
    queryFn: () => ipcInvoke('bargains:list', undefined),
    refetchInterval: 60_000,
    placeholderData: (prev) => prev
  })
}

export function useBargainPhoto(postId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['bargainPhoto', postId],
    queryFn: () => ipcInvoke('bargains:getPhoto', { postId: postId! }),
    enabled: enabled && postId !== null,
    staleTime: 5 * 60_000
  })
}

export function useBargainMutations() {
  const keys = [['bargains']]
  return {
    create: useInvalidatingMutation(
      (input: BargainCreateInput) => ipcInvoke('bargains:create', input),
      keys
    ),
    update: useInvalidatingMutation(
      (input: BargainUpdateInput) => ipcInvoke('bargains:update', input),
      keys
    ),
    markEnded: useInvalidatingMutation(
      (input: { id: string }) => ipcInvoke('bargains:markEnded', input),
      keys
    ),
    remove: useInvalidatingMutation(
      (input: { id: string }) => ipcInvoke('bargains:delete', input),
      keys
    )
  }
}

export function useExtensions() {
  return useQuery({
    queryKey: ['extensions'],
    queryFn: () => ipcInvoke('extensions:list', undefined),
    staleTime: 60_000
  })
}

export function useExtensionMutations() {
  const keys = [['extensions']]
  return {
    installGitHub: useInvalidatingMutation(
      (input: { repo: string }) => ipcInvoke('extensions:installGitHub', input),
      keys
    ),
    installLocal: useInvalidatingMutation(
      (input: { dirPath: string }) => ipcInvoke('extensions:installLocal', input),
      keys
    ),
    setEnabled: useInvalidatingMutation(
      (input: { id: string; enabled: boolean }) => ipcInvoke('extensions:setEnabled', input),
      keys
    ),
    uninstall: useInvalidatingMutation(
      (input: { id: string; purgeData?: boolean }) => ipcInvoke('extensions:uninstall', input),
      [['extensions'], ['settings']]
    ),
    checkUpdates: useInvalidatingMutation(() => ipcInvoke('extensions:checkUpdates', undefined), [])
  }
}

export function useHomeBackgroundPhoto() {
  return useQuery({
    queryKey: ['homeBackgroundPhoto'],
    queryFn: () => ipcInvoke('homeBg:get', undefined),
    staleTime: Infinity
  })
}

export function useHomeBackgroundMutations() {
  const keys = [['homeBackgroundPhoto'], ['settings']]
  return {
    pickFile: useInvalidatingMutation(() => ipcInvoke('homeBg:pickFile', undefined), keys),
    upload: useInvalidatingMutation((input: { dataUrl: string }) => ipcInvoke('homeBg:upload', input), keys),
    clear: useInvalidatingMutation(() => ipcInvoke('homeBg:clear', undefined), keys)
  }
}

/** Refetch when the main process announces data changes (sync engine, other windows). */
export function usePushInvalidation(): void {
  const queryClient = useQueryClient()
  const pushToast = useToasts((s) => s.push)
  useEffect(() => {
    const offData = window.osl.on('push:dataChanged', (data) => {
      const domain = (data as { domain?: string })?.domain
      if (domain === 'events') void queryClient.invalidateQueries({ queryKey: ['occurrences'] })
      else if (domain) void queryClient.invalidateQueries({ queryKey: [domain] })
      if (domain === 'settings') void queryClient.invalidateQueries({ queryKey: ['homeBackgroundPhoto'] })
      if (domain === 'calendars') void queryClient.invalidateQueries({ queryKey: ['occurrences'] })
      if (domain === 'people') {
        void queryClient.invalidateQueries({ queryKey: ['scriptureTracks'] })
        void queryClient.invalidateQueries({ queryKey: ['scriptureMonth'] })
      }
      if (domain === 'chores') {
        // chore day views and star balances key off their own roots
        void queryClient.invalidateQueries({ queryKey: ['choresDay'] })
        void queryClient.invalidateQueries({ queryKey: ['balances'] })
      }
      if (domain === 'goals') {
        void queryClient.invalidateQueries({ queryKey: ['templeMonth'] })
        void queryClient.invalidateQueries({ queryKey: ['scriptureMonth'] })
        void queryClient.invalidateQueries({ queryKey: ['scriptureTracks'] })
      }
      if (domain === 'familyHub') {
        void queryClient.invalidateQueries({ queryKey: ['familyHubStatus'] })
        void queryClient.invalidateQueries({ queryKey: ['templeMonth'] })
        void queryClient.invalidateQueries({ queryKey: ['gratitudeHouseholds'] })
        void queryClient.invalidateQueries({ queryKey: ['gratitudeTree'] })
        void queryClient.invalidateQueries({ queryKey: ['bargains'] })
      }
      if (domain === 'extensions') {
        void queryClient.invalidateQueries({ queryKey: ['extensions'] })
      }
      if (domain?.startsWith('ext:')) {
        const extId = domain.slice(4)
        if (extId) void queryClient.invalidateQueries({ queryKey: ['ext', extId] })
      }
      if (domain === 'gratitude') {
        void queryClient.invalidateQueries({ queryKey: ['gratitudeHouseholds'] })
        void queryClient.invalidateQueries({ queryKey: ['gratitudeTree'] })
      }
      if (domain === 'bargains') {
        void queryClient.invalidateQueries({ queryKey: ['bargains'] })
      }
      if (domain === 'screensaver' || domain === 'settings') {
        void queryClient.invalidateQueries({ queryKey: ['screensaverPhotos'] })
      }
    })
    const offAuth = window.osl.on('push:authChanged', () => {
      void queryClient.invalidateQueries({ queryKey: ['authStatus'] })
    })
    const offStatus = window.osl.on('push:syncStatus', () => {
      void queryClient.invalidateQueries({ queryKey: ['syncStatus'] })
    })
    const offConflict = window.osl.on('push:syncConflict', (data) => {
      const title = (data as { title?: string })?.title ?? 'An event'
      pushToast(`"${title}" was changed elsewhere — showing the latest version`)
    })
    return () => {
      offData()
      offAuth()
      offStatus()
      offConflict()
    }
  }, [queryClient, pushToast])
}

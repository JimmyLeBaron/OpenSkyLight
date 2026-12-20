import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type {
  BargainCreateInput,
  BargainUpdateInput,
  ChoreCreateInput,
  ChoreUpdateInput,
  GratitudeCreateInput
} from '@shared/types'
import { rpc } from './client'

/** Phone tabs get suspended constantly — focus/reconnect refetch is the real
 * freshness mechanism; the 20s interval covers a phone left on the counter. */
const LIVE = { refetchInterval: 20_000, refetchOnWindowFocus: true, refetchOnReconnect: true } as const

export function usePeople() {
  return useQuery({ queryKey: ['people'], queryFn: () => rpc('people:list', undefined), ...LIVE })
}

export function useLists() {
  return useQuery({ queryKey: ['lists'], queryFn: () => rpc('lists:getAll', undefined), ...LIVE })
}

export function useMeals(start: string, end: string) {
  return useQuery({
    queryKey: ['meals', start, end],
    queryFn: () => rpc('meals:getRange', { start, end }),
    ...LIVE
  })
}

export function useChoresDay(date: string) {
  return useQuery({ queryKey: ['choresDay', date], queryFn: () => rpc('chores:getDay', { date }), ...LIVE })
}

export function useChores() {
  return useQuery({ queryKey: ['chores'], queryFn: () => rpc('chores:list', undefined), ...LIVE })
}

export function useBalances() {
  return useQuery({ queryKey: ['balances'], queryFn: () => rpc('stars:balances', undefined), ...LIVE })
}

export function useOccurrences(start: string, end: string) {
  return useQuery({
    queryKey: ['occurrences', start, end],
    queryFn: () => rpc('events:getOccurrences', { start, end }),
    ...LIVE
  })
}

export function useInvalidatingMutation<TInput, TOutput>(
  fn: (input: TInput) => Promise<TOutput>,
  keys: string[][]
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      for (const key of keys) void queryClient.invalidateQueries({ queryKey: key })
    }
  })
}

export function useListMutations() {
  const keys = [['lists']]
  return {
    create: useInvalidatingMutation(
      (input: { name: string; color: string; kind: 'grocery' | 'todo' | 'custom' }) => rpc('lists:create', input),
      keys
    ),
    addItem: useInvalidatingMutation((input: { listId: string; text: string }) => rpc('listItems:add', input), keys),
    toggleItem: useInvalidatingMutation((input: { id: string }) => rpc('listItems:toggle', input), keys),
    clearChecked: useInvalidatingMutation((input: { listId: string }) => rpc('listItems:clearChecked', input), keys)
  }
}

export function useMealMutations() {
  return {
    set: useInvalidatingMutation(
      (input: { date: string; slot: 'breakfast' | 'lunch' | 'dinner' | 'snack'; text: string | null }) =>
        rpc('meals:set', input),
      [['meals']]
    )
  }
}

export function useChoreMutations() {
  const keys = [['choresDay'], ['chores'], ['balances']]
  return {
    create: useInvalidatingMutation((input: ChoreCreateInput) => rpc('chores:create', input), keys),
    update: useInvalidatingMutation((input: ChoreUpdateInput) => rpc('chores:update', input), keys),
    complete: useInvalidatingMutation((input: { choreId: string; date: string }) => rpc('chores:complete', input), keys),
    uncomplete: useInvalidatingMutation(
      (input: { choreId: string; date: string }) => rpc('chores:uncomplete', input),
      keys
    )
  }
}

export function useFamilyHubStatus() {
  return useQuery({
    queryKey: ['familyHubStatus'],
    queryFn: () => rpc('familyHub:getStatus', undefined),
    ...LIVE
  })
}

export function useFamilyHubMutations() {
  const keys = [['familyHubStatus'], ['templeMonth']]
  return {
    join: useInvalidatingMutation(
      (input: { serverUrl: string; inviteCode: string; displayName: string }) =>
        rpc('familyHub:join', input),
      keys
    ),
    updateDisplayName: useInvalidatingMutation(
      (input: { displayName: string }) => rpc('familyHub:updateDisplayName', input),
      [['familyHubStatus']]
    ),
    disconnect: useInvalidatingMutation(() => rpc('familyHub:disconnect', undefined), keys)
  }
}

export function useTempleMonth(month: string) {
  return useQuery({
    queryKey: ['templeMonth', month],
    queryFn: () => rpc('goals:getTempleMonth', { month }),
    ...LIVE
  })
}

export function useTempleMutations() {
  const keys = [['templeMonth'], ['familyHubStatus']]
  return {
    setGoal: useInvalidatingMutation(
      (input: { month: string; targetCount: number }) => rpc('goals:setTempleGoal', input),
      keys
    ),
    adjustCount: useInvalidatingMutation(
      (input: { month: string; delta: 1 | -1 }) => rpc('goals:adjustTempleCount', input),
      keys
    )
  }
}

export function useScriptureTracks() {
  return useQuery({
    queryKey: ['scriptureTracks'],
    queryFn: () => rpc('goals:listScriptureTracks', undefined),
    ...LIVE
  })
}

export function useScriptureMonth(month: string) {
  return useQuery({
    queryKey: ['scriptureMonth', month],
    queryFn: () => rpc('goals:getScriptureMonth', { month }),
    ...LIVE
  })
}

export function useScriptureMutations() {
  const keys = [['scriptureTracks'], ['scriptureMonth']]
  return {
    createTrack: useInvalidatingMutation(
      (input: { label: string; personId?: string | null; color?: string }) =>
        rpc('goals:createScriptureTrack', input),
      keys
    ),
    updateTrack: useInvalidatingMutation(
      (input: { id: string; label?: string; color?: string; active?: boolean; sortOrder?: number }) =>
        rpc('goals:updateScriptureTrack', input),
      keys
    ),
    deleteTrack: useInvalidatingMutation(
      (input: { id: string }) => rpc('goals:deleteScriptureTrack', input),
      keys
    ),
    toggleLog: useInvalidatingMutation(
      (input: { trackId: string; date: string }) => rpc('goals:toggleScriptureLog', input),
      [['scriptureMonth']]
    )
  }
}

export function useAuthStatus() {
  return useQuery({
    queryKey: ['authStatus'],
    queryFn: () => rpc('auth:getStatus', undefined),
    refetchInterval: 5_000,
    refetchOnWindowFocus: true
  })
}

export function useAuthMutations() {
  const keys = [['authStatus']]
  return {
    verifyPin: useInvalidatingMutation((input: { pin: string }) => rpc('auth:verifyPin', input), keys),
    lock: useInvalidatingMutation(() => rpc('auth:lock', undefined), keys)
  }
}

export function useGratitudeHouseholds(year: number) {
  return useQuery({
    queryKey: ['gratitudeHouseholds', year],
    queryFn: () => rpc('gratitude:listHouseholds', { year }),
    ...LIVE
  })
}

export function useGratitudeTree(householdId: string | null, year: number) {
  return useQuery({
    queryKey: ['gratitudeTree', householdId ?? 'local', year],
    queryFn: () => rpc('gratitude:getTree', { householdId: householdId ?? undefined, year }),
    ...LIVE
  })
}

export function useGratitudeMedia(leafId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['gratitudeMedia', leafId],
    queryFn: () => rpc('gratitude:getMedia', { leafId: leafId! }),
    enabled: enabled && leafId !== null,
    staleTime: 5 * 60_000
  })
}

export function useGratitudeMutations() {
  const keys = [['gratitudeTree'], ['gratitudeHouseholds']]
  return {
    createLeaf: useInvalidatingMutation(
      (input: GratitudeCreateInput) => rpc('gratitude:createLeaf', input),
      keys
    ),
    deleteLeaf: useInvalidatingMutation(
      (input: { id: string }) => rpc('gratitude:deleteLeaf', input),
      keys
    )
  }
}

export function useBargains() {
  return useQuery({
    queryKey: ['bargains'],
    queryFn: () => rpc('bargains:list', undefined),
    ...LIVE
  })
}

export function useBargainPhoto(postId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['bargainPhoto', postId],
    queryFn: () => rpc('bargains:getPhoto', { postId: postId! }),
    enabled: enabled && postId !== null,
    staleTime: 5 * 60_000
  })
}

export function useBargainMutations() {
  const keys = [['bargains']]
  return {
    create: useInvalidatingMutation(
      (input: BargainCreateInput) => rpc('bargains:create', input),
      keys
    ),
    update: useInvalidatingMutation(
      (input: BargainUpdateInput) => rpc('bargains:update', input),
      keys
    ),
    markEnded: useInvalidatingMutation(
      (input: { id: string }) => rpc('bargains:markEnded', input),
      keys
    ),
    remove: useInvalidatingMutation(
      (input: { id: string }) => rpc('bargains:delete', input),
      keys
    )
  }
}

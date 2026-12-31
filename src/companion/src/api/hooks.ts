import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ChoreCreateInput, ChoreUpdateInput, GoalCreateInput, GoalUpdateInput } from '@shared/types'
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

export function useMealSyncStatus() {
  return useQuery({
    queryKey: ['mealSyncStatus'],
    queryFn: () => rpc('meals:getSyncStatus', undefined),
    ...LIVE
  })
}

export function useMealieDinnerDashboard(days = 14, enabled = true) {
  return useQuery({
    queryKey: ['mealieDinner', 'dashboard', days],
    queryFn: () => rpc('meals:getDinnerDashboard', { days }),
    enabled,
    ...LIVE
  })
}

export function useMealieRecipePhoto(recipeId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ['mealieDinner', 'photo', recipeId ?? null],
    queryFn: () => rpc('meals:getRecipePhoto', { recipeId: recipeId! }),
    enabled: enabled && Boolean(recipeId),
    staleTime: 30 * 60_000
  })
}

export function useMealieDinnerHistory(enabled = true, limit = 40) {
  return useQuery({
    queryKey: ['mealieDinner', 'history', limit],
    queryFn: () => rpc('meals:getDinnerHistory', { limit }),
    enabled
  })
}

export function useMealieDinnerMutations() {
  const keys = [['mealieDinner'], ['meals']]
  return {
    markMade: useInvalidatingMutation(
      (input: { mealPlanId: number; date: string; recipeId?: string | null; recipeName: string; servings?: string | null }) =>
        rpc('meals:markMade', input),
      keys
    ),
    unmarkMade: useInvalidatingMutation(
      (input: { mealPlanId: number; date: string }) => rpc('meals:unmarkMade', input),
      keys
    ),
    executeMove: useInvalidatingMutation(
      (input: { mealPlanId: number; expectedCurrentDate: string; targetDate: string }) =>
        rpc('meals:executeMove', input),
      keys
    )
  }
}

export function useChoreMutations() {
  const keys = [['choresDay'], ['chores'], ['balances']]
  return {
    create: useInvalidatingMutation((input: ChoreCreateInput) => rpc('chores:create', input), keys),
    update: useInvalidatingMutation((input: ChoreUpdateInput) => rpc('chores:update', input), keys),
    complete: useInvalidatingMutation(
      (input: { choreId: string; personId?: string; date: string }) => rpc('chores:complete', input),
      keys
    ),
    uncomplete: useInvalidatingMutation(
      (input: { choreId: string; personId?: string; date: string }) => rpc('chores:uncomplete', input),
      keys
    )
  }
}

export function useGoals(opts?: { month?: string; includeArchived?: boolean }) {
  return useQuery({
    queryKey: ['goals', opts?.month ?? null, opts?.includeArchived ?? true],
    queryFn: () => rpc('goals:list', opts),
    ...LIVE
  })
}

export function useGoalMutations() {
  const keys = [['goals']]
  return {
    create: useInvalidatingMutation((input: GoalCreateInput) => rpc('goals:create', input), keys),
    update: useInvalidatingMutation((input: GoalUpdateInput) => rpc('goals:update', input), keys),
    remove: useInvalidatingMutation((input: { id: string }) => rpc('goals:delete', input), keys),
    toggleStreakDate: useInvalidatingMutation(
      (input: { goalId: string; date: string }) => rpc('goals:toggleStreakDate', input),
      keys
    ),
    adjustPeriodCount: useInvalidatingMutation(
      (input: { goalId: string; delta: 1 | -1; periodKey?: string }) => rpc('goals:adjustPeriodCount', input),
      keys
    ),
    adjustNumeric: useInvalidatingMutation(
      (input: { goalId: string; delta?: number; setValue?: number }) => rpc('goals:adjustNumeric', input),
      keys
    ),
    addMilestone: useInvalidatingMutation(
      (input: { goalId: string; title: string }) => rpc('goals:addMilestone', input),
      keys
    ),
    toggleMilestone: useInvalidatingMutation(
      (input: { milestoneId: string }) => rpc('goals:toggleMilestone', input),
      keys
    ),
    deleteMilestone: useInvalidatingMutation(
      (input: { milestoneId: string }) => rpc('goals:deleteMilestone', input),
      keys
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

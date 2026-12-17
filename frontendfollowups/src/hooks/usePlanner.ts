import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { toast } from 'sonner'
import * as api from '@/api/planner.api'

// The task calendar. Its keys live under ['board'], so the live updates that
// refresh My work and the live board (useBoard.ts) refresh it too.
const KEY = ['board', 'planner']
const FALLBACK = 30_000

export const calendarKey = (userId: string | null, q: api.RangeQuery) => [...KEY, 'cal', userId || 'me', q.from || '', q.days || 7]
export const useCalendar = (userId: string | null, q: api.RangeQuery) =>
  useQuery({
    queryKey: calendarKey(userId, q),
    queryFn: () => (userId ? api.getCalendarOf(userId, q) : api.getMyCalendar(q)),
    refetchInterval: FALLBACK,
    placeholderData: keepPreviousData,
    retry: false,
  })
export const usePlanPeople = (enabled: boolean) => useQuery({ queryKey: [...KEY, 'people'], queryFn: api.getPlanPeople, enabled, refetchInterval: 60_000, retry: false })
export const useTeamGrid = (q: api.RangeQuery, enabled: boolean) =>
  useQuery({ queryKey: [...KEY, 'team', q.from || '', q.days || 7], queryFn: () => api.getTeamGrid(q), enabled, refetchInterval: 60_000, placeholderData: keepPreviousData, retry: false })
export const usePlanItem = (id: string | null) => useQuery({ queryKey: [...KEY, 'item', id], queryFn: () => api.getPlanItem(id!), enabled: Boolean(id), retry: false })

export const errorText = (err: unknown) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'That didn’t work — try again'

// Every change refreshes the calendars, My work and the timer.
export function usePlanMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>, success?: string | ((r: TResult) => string | null)) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      const text = typeof success === 'function' ? success(r) : success
      if (text) toast.success(text)
    },
    onError: (err) => toast.error(errorText(err)),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['board'] })
      qc.invalidateQueries({ queryKey: ['work'] })
    },
  })
}

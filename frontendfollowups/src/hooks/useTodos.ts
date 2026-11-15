import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as api from '@/api/todos.api'

const KEY = ['todos']

export const useTodoLists = (archived = false) => useQuery({ queryKey: [...KEY, 'lists', archived], queryFn: () => api.listTodoLists(archived), refetchInterval: 60_000 })
export const useTodoList = (id: string | undefined) => useQuery({ queryKey: [...KEY, 'list', id], queryFn: () => api.getTodoList(id!), enabled: Boolean(id), refetchInterval: 60_000 })
export const useTodoView = (view: api.TodoView | undefined) => useQuery({ queryKey: [...KEY, 'view', view], queryFn: () => api.getTodoView(view!), enabled: Boolean(view), refetchInterval: 60_000 })
export const useTodoItem = (id: string | null) => useQuery({ queryKey: [...KEY, 'item', id], queryFn: () => api.getTodoItem(id!), enabled: Boolean(id) })
export const useTodoPeople = (enabled = true) => useQuery({ queryKey: [...KEY, 'people'], queryFn: api.listTodoPeople, enabled, staleTime: 5 * 60_000 })
// The badge on the To-do tab: items waiting for this person's check.
export const useTodoToVerify = () => useQuery({ queryKey: [...KEY, 'view', 'verify'], queryFn: () => api.getTodoView('verify'), refetchInterval: 60_000, retry: false })

// Every change refreshes every list and view.
export function useTodoMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: KEY }) })
}

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as api from '@/api/hub.api'

// The CMS's data. Every change refreshes the CMS's queries — a MOM point,
// a request or a meeting touches the client file, the lists and TAT alike.
const KEY = ['hub']

export const useClients = (q = '') => useQuery({ queryKey: [...KEY, 'clients', q], queryFn: () => api.listClients(q) })
export const useClientFile = (id: string | undefined) => useQuery({ queryKey: [...KEY, 'file', id], queryFn: () => api.getClientFile(id!), enabled: Boolean(id) })
export const useClientOptions = (id: string | undefined, enabled = true) =>
  useQuery({ queryKey: [...KEY, 'options', id], queryFn: () => api.getClientOptions(id!), enabled: Boolean(id) && enabled, staleTime: 60_000 })
export const useMeetings = (clientId: string | undefined) => useQuery({ queryKey: [...KEY, 'meetings', clientId], queryFn: () => api.listMeetings(clientId!), enabled: Boolean(clientId) })
export const useCarry = (meetingId: string | undefined, enabled = true) => useQuery({ queryKey: [...KEY, 'carry', meetingId], queryFn: () => api.getCarry(meetingId!), enabled: Boolean(meetingId) && enabled })
export const usePoints = (params: Parameters<typeof api.listPoints>[0] = {}) => useQuery({ queryKey: [...KEY, 'points', params], queryFn: () => api.listPoints(params), refetchInterval: 120_000 })
export const useRequests = (params: Parameters<typeof api.listRequests>[0] = {}) => useQuery({ queryKey: [...KEY, 'requests', params], queryFn: () => api.listRequests(params) })
export const useTat = (params: Parameters<typeof api.getTat>[0] = {}) => useQuery({ queryKey: [...KEY, 'tat', params], queryFn: () => api.getTat(params) })
export const useWork = (id: string | undefined) => useQuery({ queryKey: [...KEY, 'work', id], queryFn: () => api.getWork(id!), enabled: Boolean(id) })
export const useShoots = (id: string | undefined) => useQuery({ queryKey: [...KEY, 'shoots', id], queryFn: () => api.getShoots(id!), enabled: Boolean(id) })
export const useTimeline = (id: string | undefined) => useQuery({ queryKey: [...KEY, 'timeline', id], queryFn: () => api.getTimeline(id!), enabled: Boolean(id) })

export const useCalendar = (params: Parameters<typeof api.getCalendar>[0]) => useQuery({ queryKey: [...KEY, 'calendar', params], queryFn: () => api.getCalendar(params) })
export const useToday = (params: Parameters<typeof api.getToday>[0]) => useQuery({ queryKey: [...KEY, 'today', params], queryFn: () => api.getToday(params), refetchInterval: 120_000 })
export const useApprovals = (params: Parameters<typeof api.listApprovals>[0] = {}) => useQuery({ queryKey: [...KEY, 'approvals', params], queryFn: () => api.listApprovals(params), refetchInterval: 120_000 })
export const usePost = (id: string | undefined) => useQuery({ queryKey: [...KEY, 'post', id], queryFn: () => api.getPost(id!), enabled: Boolean(id) })

export function useHubMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient()
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: KEY }) })
}
export const useVault = (clientId: string | undefined, enabled = true) => useQuery({ queryKey: [...KEY, 'vault', clientId], queryFn: () => api.getVault(clientId!), enabled: Boolean(clientId) && enabled })
export const useOnboarding = (clientId: string | undefined) => useQuery({ queryKey: [...KEY, 'onboarding', clientId], queryFn: () => api.getOnboarding(clientId!), enabled: Boolean(clientId) })
export const useHandover = (clientId: string | undefined) => useQuery({ queryKey: [...KEY, 'handover', clientId], queryFn: () => api.getHandover(clientId!), enabled: Boolean(clientId) })
export const usePortal = (clientId: string | undefined) => useQuery({ queryKey: [...KEY, 'portal', clientId], queryFn: () => api.getPortal(clientId!), enabled: Boolean(clientId) })

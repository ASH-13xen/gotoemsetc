import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as api from '@/api/influencers.api'

const KEY = ['influencers']
const REQUESTS = ['influencers', 'price-requests']

export function useInfluencers() {
  return useQuery({ queryKey: KEY, queryFn: api.listInfluencers, refetchInterval: 60_000 })
}

export function usePriceRequests(enabled: boolean) {
  return useQuery({ queryKey: REQUESTS, queryFn: api.listPriceRequests, enabled, refetchInterval: 60_000 })
}

// Any change: the list (and the requests) load again.
export function useInfluencerMutation<TArgs>(fn: (args: TArgs) => Promise<unknown>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  })
}

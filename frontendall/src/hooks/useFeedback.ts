import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as api from '@/api/feedback.api'

const KEY = ['feedback']

export function useFeedbackPeople() {
  return useQuery({ queryKey: [...KEY, 'people'], queryFn: api.getFeedbackPeople, staleTime: 5 * 60_000 })
}

// The dashboard reminder — checked every minute so a Black Day shows when it starts.
export function useFeedbackStatus(enabled = true) {
  return useQuery({ queryKey: [...KEY, 'status'], queryFn: api.getFeedbackStatus, enabled, refetchInterval: 60_000 })
}

export function useBlackDay() {
  return useQuery({ queryKey: [...KEY, 'black-day'], queryFn: api.getBlackDay, refetchInterval: 30_000 })
}

export function useParticipation(id: string | null) {
  return useQuery({ queryKey: [...KEY, 'participation', id], queryFn: () => api.getParticipation(id!), enabled: Boolean(id), refetchInterval: 30_000 })
}

export function useBlackDayNotes(id: string | null) {
  return useQuery({ queryKey: [...KEY, 'all', id], queryFn: () => api.getBlackDayNotes(id!), enabled: Boolean(id) })
}

export function useTestimonials() {
  return useQuery({ queryKey: [...KEY, 'testimonials'], queryFn: api.getTestimonials, refetchInterval: 60_000 })
}

export function useTestimonialOverview(month: string, enabled: boolean) {
  return useQuery({ queryKey: [...KEY, 'testimonial-overview', month], queryFn: () => api.getTestimonialOverview(month), enabled })
}

// Any change: everything feedback loads again.
export function useFeedbackMutation<TArgs, TOut = unknown>(fn: (args: TArgs) => Promise<TOut>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  })
}

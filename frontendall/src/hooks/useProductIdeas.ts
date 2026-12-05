import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import * as api from '@/api/productIdeas.api'
import type { ProductIdeaInput } from '@/api/productIdeas.api'

const KEY = ['product-ideas']

export function useProductIdeas() {
  return useQuery({ queryKey: KEY, queryFn: api.listProductIdeas })
}

export function useAddProductIdea() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: ProductIdeaInput) => api.createProductIdea(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  })
}

export function useUpdateProductIdea() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: ProductIdeaInput }) => api.updateProductIdea(id, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  })
}

export function useRemoveProductIdea() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.removeProductIdea(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  })
}

import { apiClient } from './client'

// The Product ideas tab (backend routes/productIdea.routes.js).
export type ProductIdeaStatus = 'idea' | 'exploring' | 'building' | 'launched' | 'dropped'

export const PRODUCT_IDEA_STATUSES: ProductIdeaStatus[] = ['idea', 'exploring', 'building', 'launched', 'dropped']

export const PRODUCT_IDEA_STATUS_LABEL: Record<ProductIdeaStatus, string> = {
  idea: 'Just an idea',
  exploring: 'Looking into it',
  building: 'Building',
  launched: 'Launched',
  dropped: 'Dropped',
}

export interface ProductIdea {
  _id: string
  title: string
  notes: string
  tag: string
  status: ProductIdeaStatus
  createdByName: string
  createdAt: string
  updatedAt: string
}

export type ProductIdeaInput = Partial<Pick<ProductIdea, 'title' | 'notes' | 'tag' | 'status'>>

export async function listProductIdeas(): Promise<ProductIdea[]> {
  const { data } = await apiClient.get<{ ideas: ProductIdea[] }>('/product-ideas')
  return data.ideas
}

export async function createProductIdea(input: ProductIdeaInput): Promise<ProductIdea> {
  const { data } = await apiClient.post<{ idea: ProductIdea }>('/product-ideas', input)
  return data.idea
}

export async function updateProductIdea(id: string, input: ProductIdeaInput): Promise<ProductIdea> {
  const { data } = await apiClient.patch<{ idea: ProductIdea }>(`/product-ideas/${id}`, input)
  return data.idea
}

export async function removeProductIdea(id: string): Promise<void> {
  await apiClient.delete(`/product-ideas/${id}`)
}

import { apiClient } from './client'

// The Influencers tab (backend routes/influencer.routes.js). Amounts come
// back null for anyone who may not see the prices.

export interface InfluencerRate {
  label: string
  amount: number | null
}

export interface InfluencerWork {
  _id: string
  date: string
  clientName: string
  deliverable: string
  amount: number | null
  paid: boolean
  paidAt: string | null
  link: string
  note: string
  addedByName: string
  canRemove: boolean
}

export interface Influencer {
  _id: string
  name: string
  handle: string
  profileUrl: string
  platform: string
  phone: string
  city: string
  genres: string[]
  followers: number | null
  rates: InfluencerRate[]
  works: InfluencerWork[]
  lastWorked: { date: string; clientName: string; deliverable: string } | null
  payment: 'none' | 'cleared' | 'pending'
  unpaidCount: number
  unpaidAmount: number | null
  lastReelReach: number | null
  lastReelUrl: string
  lastReelCheckedAt: string | null
  notes: string
  createdByName: string
  createdAt: string
  updatedAt: string
}

export type PriceRequestStatus = 'pending' | 'approved' | 'declined' | 'revoked' | 'expired'

export interface PriceRequest {
  _id: string
  user: string
  userName: string
  reason: string
  status: PriceRequestStatus
  decidedByName: string
  decidedAt: string | null
  expiresAt: string | null
  note: string
  createdAt: string
}

export interface PriceAccess {
  // Sees every rate and amount.
  see: boolean
  // Always sees them, and answers others' requests (the CEO, Team Leads, admin).
  manage: boolean
  // Changes the list: adds, edits, logs jobs, marks paid, removes (the CEO, Team Leads, Content Managers, admin).
  edit: boolean
  until: string | null
  request: PriceRequest | null
}

export type InfluencerInput = Partial<{
  name: string
  handle: string
  profileUrl: string
  platform: string
  phone: string
  city: string
  genres: string[]
  followers: number | null
  notes: string
  lastReelReach: number | null
  lastReelUrl: string
  rates: { label: string; amount: number }[]
}>

export type WorkInput = Partial<{
  date: string
  clientName: string
  deliverable: string
  amount: number | null
  paid: boolean
  link: string
  note: string
}>

export async function listInfluencers(): Promise<{ influencers: Influencer[]; prices: PriceAccess }> {
  const { data } = await apiClient.get<{ influencers: Influencer[]; prices: PriceAccess }>('/influencers')
  return data
}

export async function createInfluencer(input: InfluencerInput): Promise<Influencer> {
  const { data } = await apiClient.post<{ influencer: Influencer }>('/influencers', input)
  return data.influencer
}

export async function updateInfluencer(id: string, input: InfluencerInput): Promise<Influencer> {
  const { data } = await apiClient.patch<{ influencer: Influencer }>(`/influencers/${id}`, input)
  return data.influencer
}

export async function removeInfluencer(id: string): Promise<void> {
  await apiClient.delete(`/influencers/${id}`)
}

export async function addWork(id: string, input: WorkInput): Promise<Influencer> {
  const { data } = await apiClient.post<{ influencer: Influencer }>(`/influencers/${id}/works`, input)
  return data.influencer
}

export async function updateWork(id: string, workId: string, input: WorkInput): Promise<Influencer> {
  const { data } = await apiClient.patch<{ influencer: Influencer }>(`/influencers/${id}/works/${workId}`, input)
  return data.influencer
}

export async function removeWork(id: string, workId: string): Promise<Influencer> {
  const { data } = await apiClient.delete<{ influencer: Influencer }>(`/influencers/${id}/works/${workId}`)
  return data.influencer
}

export async function requestPrices(reason: string): Promise<PriceRequest> {
  const { data } = await apiClient.post<{ request: PriceRequest }>('/influencers/price-requests', { reason })
  return data.request
}

export async function listPriceRequests(): Promise<PriceRequest[]> {
  const { data } = await apiClient.get<{ requests: PriceRequest[] }>('/influencers/price-requests')
  return data.requests
}

export async function decidePriceRequest(
  id: string,
  input: { decision: 'approve' | 'decline' | 'revoke'; duration?: 'day' | 'week' | 'month'; note?: string }
): Promise<PriceRequest> {
  const { data } = await apiClient.post<{ request: PriceRequest }>(`/influencers/price-requests/${id}/decide`, input)
  return data.request
}

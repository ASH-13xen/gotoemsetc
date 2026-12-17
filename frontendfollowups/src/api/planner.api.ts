import { apiClient } from './client'
import type { Piece, Timer } from './board.api'

// The task calendar — each person's days with their tasks in order, and the
// buffer. See backend services/planner.service.js.

export type PlanSection = 'changes' | 'doing' | 'todo' | 'approve' | 'client'
export interface PlanFlag {
  key: 'changes' | 'hold' | 'waiting' | 'ready_now' | 'before_prev' | 'late' | 'off_day' | 'carried'
  tone: 'red' | 'amber' | 'blue' | 'grey' | 'pink'
  text: string
}
export interface PlanItem {
  _id: string
  kind: 'step' | 'todo' | 'own'
  state: 'open' | 'done' | 'gone'
  day: string | null
  order: number
  title: string
  sub: string
  // A to-do from a list the viewer isn't on: only that there is one.
  hidden: boolean
  notes: string
  ticket: string | null
  code: string | null
  clientName: string
  step: string | null
  stepLabel: string | null
  approval: boolean
  todo: string | null
  typeColor: string | null
  current: boolean
  ready: boolean
  tied: boolean
  shootDay: string | null
  onHold: boolean
  target: string | null
  earliest: { day: string; hard: boolean; after: { label: string; day: string | null } | null } | null
  minutes: number
  usualMin: number
  estimateMin: number | null
  placedBy: 'auto' | 'self' | 'manager'
  placedByName: string
  locked: boolean
  lockedByName: string
  carried: number
  carriedFrom: string | null
  doneAt: string | null
  doneDay: string | null
  goneReason: string
  waitsFor: string[]
  timerOn: boolean
  flags: PlanFlag[]
  // My work's Start / Done / Approve, on one's own calendar for a step that can be done now.
  piece: Piece | null
  section: PlanSection | null
}
export interface PlanBlock {
  kind: 'shoot' | 'meeting'
  _id: string
  title: string
  startMin: number
  endMin: number
  when: string
  reels?: number
  location?: string
}
export interface PlanDay {
  key: string
  off: boolean
  why: 'sunday' | 'holiday' | 'leave' | null
  label: string
  half: boolean
  shiftMin: number
  capacityMin: number
  leftMin: number
  blocks: PlanBlock[]
  isToday: boolean
  past: boolean
  plannedMin: number
  doneMin: number
  items: PlanItem[]
}
export interface PlanCalendar {
  owner: { userId: string; employeeId: string | null; name: string; designation: string }
  can: { edit: boolean; manage: boolean; own: boolean; start: boolean }
  today: string
  from: string
  to: string
  days: PlanDay[]
  buffer: { ready: PlanItem[]; coming: PlanItem[]; hold: PlanItem[] }
  later: number
  timer: { ticket: string | null; note: string; since: string } | null
}
export interface PlanPerson {
  userId: string
  name: string
  designation: string
  today: { off: boolean; why: string | null; label: string; capacityMin: number; planned: number; done: number }
  carried: number
  buffer: number
  total: number
}
export interface TeamDay {
  key: string
  off: boolean
  why: string | null
  label: string
  half: boolean
  capacityMin: number
  planned: number
  plannedMin: number
  done: number
  carried: number
}
export interface TeamGrid {
  from: string
  to: string
  today: string
  people: (PlanPerson & { days: TeamDay[] })[]
}
export interface ChainStep {
  key: string
  label: string
  kind: 'work' | 'approve' | 'client'
  done: boolean
  current: boolean
  target: string | null
  doneAt: string | null
  doneBy: string
  who: string[]
  planned: { name: string; day: string | null; state: 'open' | 'done' }[]
  mine: boolean
}
export interface ItemDetail {
  item: PlanItem
  owner: { userId: string; name: string }
  chain: { ticket: string; code: string | null; title: string; postAt: string | null; dueAt: string | null; shootDay: string | null; steps: ChainStep[] } | null
  history: { at: string; by: string; action: string; from: string | null; to: string | null; note: string }[]
}

export interface RangeQuery {
  from?: string
  days?: number
}
export const getMyCalendar = async (q: RangeQuery) => (await apiClient.get<PlanCalendar>('/planner/me', { params: q })).data
export const getCalendarOf = async (userId: string, q: RangeQuery) => (await apiClient.get<PlanCalendar>(`/planner/people/${userId}`, { params: q })).data
export const getPlanPeople = async () => (await apiClient.get<{ me: { userId: string; name: string }; people: PlanPerson[] }>('/planner/people')).data
export const getTeamGrid = async (q: RangeQuery) => (await apiClient.get<TeamGrid>('/planner/team', { params: q })).data
export const getPlanItem = async (id: string) => (await apiClient.get<ItemDetail>(`/planner/items/${id}`)).data
export const placeItem = async ({ id, day, before }: { id: string; day: string | null; before?: string | null }) =>
  (await apiClient.post<{ ok: true; warning: string | null }>(`/planner/items/${id}/place`, { day, before: before ?? null })).data
export const lockItem = async ({ id, locked }: { id: string; locked: boolean }) => (await apiClient.post<{ ok: true }>(`/planner/items/${id}/lock`, { locked })).data
export const addOwnTask = async (body: { userId?: string; title: string; day?: string | null; estimateMin?: number | null; notes?: string }) =>
  (await apiClient.post<{ ok: true; id: string }>('/planner/items', body)).data
export const editItem = async ({ id, ...body }: { id: string; title?: string; notes?: string; estimateMin?: number | null; waitsFor?: string[] }) =>
  (await apiClient.patch<{ ok: true }>(`/planner/items/${id}`, body)).data
export const setItemDone = async ({ id, done }: { id: string; done: boolean }) => (await apiClient.post<{ ok: true }>(`/planner/items/${id}/done`, { done })).data
export const startItem = async (id: string) => (await apiClient.post<Timer>(`/planner/items/${id}/start`)).data
export const removeItem = async (id: string) => (await apiClient.post<{ ok: true }>(`/planner/items/${id}/remove`)).data
export const replan = async (userId?: string) => (await apiClient.post<{ ok: true; moved: number }>('/planner/replan', { userId })).data

// "45 min", "1 h 30", "3 h".
export function mins(m: number) {
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`
}
const at = (key: string) => new Date(`${key}T00:00:00.000Z`)
export const dayName = (key: string) => at(key).toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })
export const dayNum = (key: string) => at(key).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export const dayLong = (key: string) => at(key).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
export function addDays(key: string, n: number) {
  const d = at(key)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

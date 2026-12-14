import { apiClient } from './client'
import type { ContentType } from './hub.api'

// A client's month as Task Management tracks it (backend
// services/board.service.js, GET /board/clients/:id): each reel, post and
// story, the stage it is at — POA, shoot, edit, approval, posted — who has
// it, and how much of the month is done.

export type Role = 'editor' | 'designer' | 'shooter' | 'smm' | 'contentManager'
export interface Counts {
  reels: number
  posts: number
  stories: number
  festiveStories: number
}
export interface Stage {
  key: string
  label: string
  done: boolean
}
export interface Piece {
  _id: string
  code: string
  title: string
  type: ContentType | null
  typeLabel: string
  month: string | null
  extra: boolean
  carriedOver: boolean
  isTask: boolean
  status: 'open' | 'completed' | 'rejected'
  locked: boolean
  stages: Stage[]
  stageKey: string | null
  step: { key: string; label: string } | null
  // Whose part the step it waits on is (a role), or on a one-off task 'raisedFor' / 'approver'.
  moveField: Role | 'raisedFor' | 'approver' | null
  parkedIn: string | null
  who: { _id: string; name: string | null }[]
  working: { _id: string; name: string | null; since: string }[]
  dueAt: string
  isOverdue: boolean
  isSentBack: boolean
  links: { url: string; label: string }[]
  color: string
  typeColor: string | null
  statusText: string
}
export interface TypeTally {
  key: ContentType
  label: string
  plural: string
  total: number
  done: number
  notStarted: number
  stages: { key: string; label: string; done: number; total: number }[]
}
export interface ClientBoard {
  client: { _id: string; name: string; brandName: string; logoUrl: string }
  month: string
  monthLabel: string
  teamName: string
  counts: Counts | null
  types: TypeTally[]
  percent: number
  stagesDone: number
  stagesTotal: number
  posted: number
  notStarted: number
  pieces: Piece[]
  carriedOver: Piece[]
  can: { reassign: boolean; start: boolean }
  options: Partial<Record<Role, { _id: string; name: string }[]>>
}

export const getClientBoard = async (id: string, month?: string) => (await apiClient.get<ClientBoard>(`/board/clients/${id}`, { params: { month } })).data
export const reassignPiece = async ({ id, field, employeeId }: { id: string; field: Role; employeeId: string }) =>
  (await apiClient.post<{ piece: Piece & { who: { _id: string; name: string | null }[] } }>(`/board/pieces/${id}/reassign`, { field, employeeId })).data.piece

export const ROLE_FIELD_LABEL: Record<Role, string> = {
  editor: 'Video editor',
  designer: 'Graphic designer',
  shooter: 'Videographer',
  smm: 'Social media manager',
  contentManager: 'Content manager',
}

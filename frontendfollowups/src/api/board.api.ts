import { apiClient } from './client'
import type { ContentType, Counts } from './work.api'

// Work as the client tracks it — My work (Start / Done), the live team board,
// client progress and the day's report. See backend services/board.service.js.

export type Kind = 'work' | 'approve' | 'client'
export interface Stage {
  key: string
  label: string
  done: boolean
}
export interface PieceStep {
  key: string
  label: string
  // What the main button says: "Done", "Mark shot", "Approve"…
  action: string | null
  approval: boolean
  client: boolean
  needsLink: boolean
  needsDate: boolean
  viaShoot: boolean
  roleLabel: string | null
}
export interface Piece {
  _id: string
  code: string
  title: string
  client: string | null
  clientName: string
  type: ContentType | null
  typeLabel: string
  month: string | null
  extra: boolean
  carriedOver: boolean
  isTask: boolean
  pipeline: string
  status: 'open' | 'completed' | 'rejected'
  isRejected: boolean
  locked: boolean
  stages: Stage[]
  stageKey: string | null
  stageLabel: string
  step: PieceStep | null
  kind: Kind | null
  // Whose part the step it waits on is — what the live board can hand to someone else.
  moveField: MoveField | null
  ready: boolean
  parkedIn: string | null
  parkedUntil: string | null
  parkNote: string
  who: { _id: string; name: string | null }[]
  whoUsers: string[]
  working: { _id: string; name: string | null; since: string }[]
  dueAt: string
  isOverdue: boolean
  postAt: string | null
  isSentBack: boolean
  sentBack: { note: string; by: string; at: string } | null
  links: { url: string; label: string }[]
  color: string
  typeColor: string | null
  assignments: Partial<Record<'designer' | 'shooter' | 'editor' | 'contentManager' | 'smm', string>>
  completedAt: string | null
  statusText: string
}

export interface Timer {
  running: {
    _id: string
    kind: 'ticket' | 'other'
    ticket: { _id: string; code: string; title: string; clientName: string } | null
    otherLabel: string | null
    startedAt: string
    minutes: number
  } | null
  todayMinutes: number
}

export interface FinishedStep {
  ticket: string
  title: string
  typeLabel: string
  clientName: string
  step: string
  at: string
}

export interface MyWork {
  me: { employeeId: string | null; seesBoard: boolean; manages: boolean }
  timer: Timer
  sections: Record<'changes' | 'doing' | 'todo' | 'approve' | 'client' | 'waiting' | 'coming', Piece[]>
  doneToday: FinishedStep[]
  toStart: number
}

export type PersonState = 'working' | 'other' | 'idle' | 'free' | 'away'
export type Role = 'editor' | 'designer' | 'shooter' | 'smm' | 'contentManager'
// A role on a client piece, or on a one-off task the person doing it / approving it.
export type MoveField = Role | 'raisedFor' | 'approver'
export interface PersonCard {
  _id: string
  name: string
  designation: string
  roles: Role[]
  state: PersonState
  now: { kind: 'piece'; piece: Pick<Piece, '_id' | 'title' | 'clientName' | 'typeLabel' | 'stageLabel' | 'isTask'> | null; since: string } | { kind: 'other'; label: string; since: string } | null
  idleSince: string | null
  inToday: boolean
  firstScan: string | null
  worksFromHome: boolean
  onLeave: boolean
  workedMinutes: number
  queue: Piece[]
  approve: Piece[]
  waiting: Piece[]
  coming: number
  comingList: { _id: string; title: string; typeLabel: string; clientName: string; stageLabel: string; statusText: string }[]
  doneToday: FinishedStep[]
}
export interface LiveBoard {
  at: string
  groups: { key: Role; label: string; one: string; people: PersonCard[] }[]
  counts: Record<PersonState, number>
  people: number
  unassigned: Piece[]
  canReassign: boolean
}

export interface IdleRow {
  _id: string
  name: string
  roles: Role[]
  onLeave: boolean
  worksFromHome: boolean
  firstScan: string | null
  lastScan: string | null
  inFrom: string | null
  inTo: string | null
  inMinutes: number
  workedMinutes: number
  idleMinutes: number
  longestIdle: { from: string; to: string; minutes: number } | null
  worked: { from: string; to: string; label: string }[]
  idle: { from: string; to: string; minutes: number }[]
  finished: FinishedStep[]
  /** The person's task calendar for the day: tasks on it, done, left over. */
  plan: { planned: number; done: number; left: number } | null
  shift: { from: string; to: string }
}
export interface IdleReport {
  date: string
  dayStart: string
  dayEnd: string
  lunch: { from: string; to: string }
  rows: IdleRow[]
  totals: { inMinutes: number; workedMinutes: number; idleMinutes: number; finished: number; planned: number; planDone: number }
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
export interface ClientProgressRow {
  client: { _id: string; name: string; brandName: string; logoUrl: string; workPaused: boolean }
  teamName: string
  counts: Counts | null
  types: TypeTally[]
  percent: number
  stagesDone: number
  stagesTotal: number
  pieces: number
  posted: number
  notStarted: number
  late: number
  changes: number
  working: { _id: string; name: string | null; since: string }[]
  carriedOver: number
}
export interface ClientsProgress {
  month: string
  monthLabel: string
  percent: number
  types: TypeTally[]
  clients: ClientProgressRow[]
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

export const getMyWork = async () => (await apiClient.get<MyWork>('/board/me')).data
export const startPiece = async (id: string) => (await apiClient.post<{ piece: Piece }>(`/board/pieces/${id}/start`)).data.piece
export const donePiece = async ({ id, link, date, note }: { id: string; link?: string; date?: string; note?: string }) =>
  (await apiClient.post<{ piece: Piece }>(`/board/pieces/${id}/done`, { ...(link ? { link } : {}), ...(date ? { date } : {}), ...(note ? { note } : {}) })).data.piece
export const sendBackPiece = async ({ id, note }: { id: string; note: string }) => (await apiClient.post<{ piece: Piece }>(`/board/pieces/${id}/send-back`, { note })).data.piece
export const reassignPiece = async ({ id, field, employeeId }: { id: string; field: MoveField; employeeId: string }) =>
  (await apiClient.post<{ piece: Piece }>(`/board/pieces/${id}/reassign`, { field, employeeId })).data.piece
export const pauseTimer = async () => (await apiClient.post<Timer>('/board/pause')).data
export const getLiveBoard = async () => (await apiClient.get<LiveBoard>('/board/people')).data
export const getIdleReport = async (date?: string) => (await apiClient.get<IdleReport>('/board/idle', { params: { date } })).data
export const getClientsProgress = async (month?: string) => (await apiClient.get<ClientsProgress>('/board/clients', { params: { month } })).data
export const getClientBoard = async (id: string, month?: string) => (await apiClient.get<ClientBoard>(`/board/clients/${id}`, { params: { month } })).data

export const ROLE_FIELD_LABEL: Record<Role, string> = {
  editor: 'Video editor',
  designer: 'Graphic designer',
  shooter: 'Videographer',
  smm: 'Social media manager',
  contentManager: 'Content manager',
}

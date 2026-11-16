import { api, slug } from './portal'
import type { Theme } from './theme'

// The portal's API (backend services/portal/data.js) — always the signed-in
// client's own things.

export interface Look {
  name: string
  brandName: string
  theme: Theme
}
export interface Me {
  client: { name: string; brandName: string; logoUrl: string; instagramHandle: string; website: string }
  contact: { name: string; role: string } | null
  people: string[]
  team: string
  theme: Theme
  view: boolean
  slug: string
}
export interface Post {
  _id: string
  type: string | null
  label: string
  postAt: string | null
  state: 'Planned' | 'Being made' | 'Waiting for your approval' | 'Scheduled' | 'Posted' | 'Not going ahead'
  postedLink: string | null
  postedAt: string | null
  caption: string
  hashtags: string
  platforms: string[]
}
export interface Home {
  toApprove: number
  month: { key: string; label: string; types: { key: string; label: string; total: number; posted: number; scheduled: number }[]; total: number; posted: number }
  upcoming: Post[]
  recent: Post[]
  needFromYou: { _id: string; text: string; who: string; dueAt: string | null; since: string; ageDays: number | null }[]
  weAreOn: number
  nextMeeting: { _id: string; title: string; scheduledAt: string; meetingType: string; meetingLink: string; location: string } | null
  lastMom: { _id: string; title: string; scheduledAt: string; ack: { agreed: boolean; name: string; at: string } | null } | null
}
export interface MomPoint {
  _id: string
  text: string
  yours: boolean
  who: string
  state: string
  dueAt: string | null
}
export interface Meeting {
  _id: string
  title: string
  scheduledAt: string
  durationMin: number
  meetingType: 'online' | 'offline'
  meetingLink: string
  location: string
  upcoming: boolean
  mom: {
    summary: string
    decisions: string[]
    ourPeople: string[]
    yourPeople: string[]
    writtenAt: string
    points: MomPoint[]
    carried: { text: string; state: string; note: string }[]
    ack: { agreed: boolean; name: string; note: string; at: string } | null
  } | null
}
export interface Need {
  _id: string
  text: string
  who: string
  dueAt: string | null
  since: string
  done: boolean
  doneAt: string | null
  doneBy: string
  note: string
  meeting: { title: string; scheduledAt: string } | null
}
// Their first steps with us, while onboarding.
export interface Started {
  _id: string
  text: string
  done: boolean
  doneAt: string | null
  doneByName: string
  // Done by itself: we can see it (their login or brand kit is in the vault…).
  byItself: boolean
}
export interface Ask {
  _id: string
  text: string
  details: string
  by: string
  at: string
  fromPortal: boolean
  state: string
  doneAt: string | null
}
export interface Shoot {
  _id: string
  day: string
  startMin: number
  endMin: number
  location: string
  status: 'planned' | 'done'
  reels: number
}
export interface Invoice {
  _id: string
  number: string
  month: string
  amount: number
  status: 'Due' | 'Paid'
  sentAt: string | null
  paidAt: string | null
}

// Approvals: what we sent (each version) and what was said back.
export interface ThreadItem {
  kind: 'sent' | 'changes' | 'approved'
  at: string
  by: string
  fromPortal: boolean
  note: string
  link?: string | null
  version?: number
}
export interface PostSheet {
  caption: string
  hashtags: string
  audio: string
  collabs: string
  tags: string
  location: string
  platforms: string[]
  coverUrl: string
}
export interface Approval {
  _id: string
  type: string | null
  label: string
  postAt: string | null
  post: PostSheet
  latest: ThreadItem | null
  version: number
  thread: ThreadItem[]
}
export interface Answered {
  _id: string
  type: string | null
  label: string
  state: string
  answer: ThreadItem
  versions: number
}

export const getLook = async () => (await api.get<Look>(`/look/${encodeURIComponent(slug)}`)).data
export const login = async (password: string) => (await api.post<{ token: string; clientName: string }>('/auth/login', { slug, password })).data
export const getMe = async () => (await api.get<Me>('/me')).data
export const getHome = async () => (await api.get<Home>('/home')).data
export const getCalendar = async (from: string, to: string) => (await api.get<{ posts: Post[] }>('/calendar', { params: { from, to } })).data.posts
export const getWork = async () => (await api.get<{ months: { key: string; label: string; posts: Post[] }[] }>('/work')).data.months
export const getShoots = async () => (await api.get<{ shoots: Shoot[] }>('/shoots')).data.shoots
export const getMeetings = async () => (await api.get<{ meetings: Meeting[] }>('/meetings')).data.meetings
export const answerMom = async (id: string, body: { agreed: boolean; note?: string; name: string }) => (await api.post(`/meetings/${id}/ack`, body)).data
export const getNeeds = async () => (await api.get<{ points: Need[]; gettingStarted: Started[] }>('/points')).data
export const tickStarted = async (id: string, body: { done: boolean; name: string }) => (await api.post(`/getting-started/${id}`, body)).data
export const markNeed = async (id: string, body: { done: boolean; note?: string; name: string }) => (await api.post(`/points/${id}/done`, body)).data
export const getAsks = async () => (await api.get<{ requests: Ask[] }>('/requests')).data.requests
export const ask = async (body: { text: string; details?: string; name: string }) => (await api.post('/requests', body)).data
export const getApprovals = async () => (await api.get<{ waiting: Approval[]; answered: Answered[] }>('/approvals')).data
export const decide = async (id: string, body: { approved: boolean; note?: string; name: string }) => (await api.post<{ ok: true; state: string }>(`/approvals/${id}`, body)).data
// Their vault: logins and documents. Revealing a password or opening a file
// says who it is (the login is shared) and is noted.
export interface VaultSeen {
  at: string
  byName: string
  via: 'cms' | 'portal'
  what: 'password' | 'file'
}
export interface VaultItem {
  _id: string
  kind: 'login' | 'document'
  label: string
  platform: string | null
  platformLabel: string | null
  username: string
  url: string
  codesGoTo: string
  hasPassword: boolean
  passwordChangedAt: string | null
  passwordChangedByName: string
  category: 'agreement' | 'brand' | 'access' | 'other' | null
  link: string
  fileName: string
  sizeBytes: number
  hasFile: boolean
  notes: string
  addedByName: string
  fromPortal: boolean
  createdAt: string
  seen: VaultSeen[]
}
export interface Vault {
  logins: VaultItem[]
  documents: VaultItem[]
  platforms: { key: string; label: string }[]
  categories: string[]
}
export const getVault = async () => (await api.get<Vault>('/vault')).data
export const addVaultLogin = async (body: { platform?: string; username?: string; password?: string; notes?: string; label?: string; name: string }) => (await api.post<{ item: VaultItem }>('/vault/logins', body)).data.item
export const addVaultDocument = async (body: { label?: string; category?: string; link?: string; name: string }, file?: File | null) => {
  const fd = new FormData()
  for (const [k, v] of Object.entries(body)) if (v) fd.append(k, String(v))
  if (file) fd.append('file', file)
  return (await api.post<{ item: VaultItem }>('/vault/documents', fd)).data.item
}
export const changeVaultPassword = async (id: string, password: string, name: string) => (await api.patch<{ item: VaultItem }>(`/vault/${id}`, { password, name })).data.item
export const revealVaultPassword = async (id: string, name: string) => (await api.post<{ password: string }>(`/vault/${id}/reveal`, { name })).data.password
export const vaultFile = async (id: string, name: string) => (await api.post<Blob>(`/vault/${id}/file`, { name }, { responseType: 'blob' })).data
export const removeVaultItem = async (id: string, name: string) => (await api.post(`/vault/${id}/remove`, { name })).data

export const getInvoices = async () => (await api.get<{ invoices: Invoice[] }>('/invoices')).data.invoices
export const invoicePdf = async (id: string) => (await api.get<Blob>(`/invoices/${id}/pdf`, { responseType: 'blob' })).data
export const changePassword = async (current: string, next: string) => (await api.post<{ token: string }>('/auth/password', { current, next })).data

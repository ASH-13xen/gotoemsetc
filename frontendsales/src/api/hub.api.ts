import { isAxiosError } from 'axios'
import { apiClient } from './client'

// The CMS (backend services/hub): client files, meetings and MOMs, client
// requests, TAT. A MOM point of ours and a request are tickets in Task
// Management — their state comes from the ticket.

export type ItemState = 'open' | 'done' | 'dropped' | 'removed'
export type Owner = 'us' | 'client'
export type ItemKind = 'task' | 'content' | 'existing'
export type ContentType = 'reels' | 'posts' | 'stories' | 'festiveStories'
export type Via = 'whatsapp' | 'call' | 'email' | 'meeting' | 'portal' | 'other'

export interface Person {
  _id: string
  name: string
  designation?: string
}
export interface TeamRef {
  _id: string
  title: string
  source?: 'client' | 'month'
}
export interface TicketBrief {
  _id: string
  code: string
  title: string
  status: 'open' | 'completed' | 'rejected'
  pipeline: string
  stageLabel: string
  nextStepLabel: string | null
  color: string
  locked: boolean
  dueAt: string
  isOverdue: boolean
  completedAt: string | null
  rejectedAt: string | null
  owner: Person | null
}
export interface ClientRef {
  _id: string
  name: string
  logoUrl?: string
  team?: TeamRef | null
}

export interface ClientCard {
  _id: string
  name: string
  brandName: string
  logoUrl: string
  instagramHandle: string
  workPaused: boolean
  team: TeamRef | null
  pointOfContact: (Person & { set: boolean }) | null
  month: { key: string; label: string; promised: number; made: number; posted: number } | null
  open: { ours: number; theirs: number; oldestDays: number | null }
  nextMeetingAt: string | null
  lastMeetingAt: string | null
  momDue: number
}
export interface ClientList {
  clients: ClientCard[]
  seesAll: boolean
  teams: TeamRef[]
}

export interface Contact {
  _id?: string
  name: string
  role: string
  email: string
  phone: string
  isPrimary: boolean
}
export interface Point {
  _id: string
  text: string
  owner: Owner
  kind: ItemKind
  contentType: ContentType | null
  clientOwner: string
  dueAt: string | null
  agreedAt: string
  state: ItemState
  closedAt: string | null
  tatDays: number | null
  ageDays: number | null
  unlinked: boolean
  ticket: TicketBrief | null
  doneByName: string
  doneNote: string
  removeReason?: string
  meeting?: { _id: string; title: string; scheduledAt: string } | null
  client?: ClientRef | null
}
export interface ClientRequest {
  _id: string
  client: ClientRef | string | null
  text: string
  details: string
  via: Via
  viaLabel: string
  requestedBy: string
  receivedAt: string
  source: 'staff' | 'portal'
  kind: ItemKind
  contentType: ContentType | null
  state: ItemState
  closedAt: string | null
  tatDays: number | null
  ageDays: number | null
  unlinked: boolean
  ticket: TicketBrief | null
  loggedBy: Person | null
}
export interface MonthProgress {
  key: string
  label: string
  promised: number
  made: number
  posted: number
  types: { key: ContentType; label: string; promised: number; made: number; posted: number; inProgress: number; toStart: number }[]
}
export interface ClientFile {
  client: {
    _id: string
    name: string
    brandName: string
    logoUrl: string
    instagramHandle: string
    website: string
    aboutBrand: string
    aboutClient: string
    expectations: string
    location: Record<string, string> | null
    plan: string | null
    workPaused: boolean
    since: string
    contacts: Contact[]
  }
  team: TeamRef | null
  teamHeads: Person[]
  teamHistory: { team: string; startedAt: string; endedAt: string | null; by: string | null }[]
  pointOfContact: (Person & { set: boolean }) | null
  people: { role: string; label: string; people: Person[] }[]
  months: { key: string; label: string; team: string; people: { role: string; label: string; names: string[] }[]; counts: Record<string, number> }[]
  month: MonthProgress | null
  upcoming: (TicketBrief & { scheduledFor: string })[]
  recent: (TicketBrief & { postedLink: string | null })[]
  points: Point[]
  requests: ClientRequest[]
  meetings: {
    next: { _id: string; title: string; scheduledAt: string; meetingType: string } | null
    last: { _id: string; title: string; scheduledAt: string; momWritten: boolean } | null
    momDue: number
  }
  onboarding: OnboardingSummary
  // The latest handover is to me and I haven't said I've read it.
  handoverToRead: boolean
  can: { edit: boolean; setTeam: boolean; plan: boolean; assignAnyone: boolean; vault: boolean }
}
export interface ClientOptions {
  people: (Person & { inTeam: boolean })[]
  contacts: string[]
  tickets: TicketBrief[]
  teams: TeamRef[]
  canPlan: boolean
  contentTypes: { key: ContentType; label: string }[]
}

export interface Meeting {
  _id: string
  client: string
  title: string
  scheduledAt: string
  durationMin: number
  meetingType: 'online' | 'offline'
  location: string
  meetingLink: string
  status: 'scheduled' | 'completed' | 'cancelled'
  isLogged: boolean
  participants: Person[]
  clientAttendees: string[]
  onCalendar: boolean
  calendarNote: string
  cancelledAt: string | null
  momDue: boolean
  momLateDays: number
  mom: {
    summary: string
    decisions: string[]
    ourPresent: Person[]
    clientPresent: string[]
    oldActionItems: string[]
    carried: { item: string; text: string; state: string; ageDays: number; note: string }[]
    writtenBy: Person | null
    writtenAt: string
    editedBy: Person | null
    editedAt: string | null
  } | null
  items: Point[]
  createdBy: Person | null
  clientName?: string
}

export interface PointInput {
  text: string
  owner: Owner
  clientOwner?: string
  kind?: ItemKind
  contentType?: ContentType | null
  assignee?: string | null
  ticketId?: string | null
  dueAt?: string | null
}
export interface MeetingInput {
  title?: string
  scheduledAt: string
  durationMin?: number
  meetingType: 'online' | 'offline'
  location?: string
  meetingLink?: string
  participants?: string[]
  clientAttendees?: string[]
}
export interface MomInput {
  summary?: string
  decisions?: string[]
  ourPresent?: string[]
  clientPresent?: string[]
  carried?: { item: string; note?: string; done?: boolean }[]
  items?: PointInput[]
}
export interface RequestInput {
  text: string
  details?: string
  via?: Via
  requestedBy?: string
  receivedAt?: string
  kind?: ItemKind
  contentType?: ContentType | null
  assignee?: string | null
  ticketId?: string | null
  dueAt?: string | null
}
export interface TatStats {
  closed: number
  avgDays: number | null
  medianDays: number | null
  open: number
  oldestOpenDays: number | null
}
export interface TatRow extends TatStats {
  key: string
  label: string
}
export interface Tat {
  overall: { mom: TatStats; requests: TatStats; client: TatStats }
  buckets: { label: string; count: number }[]
  byPerson: TatRow[]
  byClient: TatRow[]
  byTeam: TatRow[]
  oldest: { _id: string; source: 'mom' | 'request'; text: string; owner: Owner; clientOwner: string; ageDays: number; agreedAt: string; client: ClientRef | null; ticket: TicketBrief | null; meeting: Point['meeting'] }[]
}
export interface WorkTicket extends TicketBrief {
  kind: string
  type: ContentType | null
  removed: boolean
  scheduledFor: string | null
  postedLink: string | null
  origin: 'mom' | 'request' | null
}
export interface Work {
  months: { key: string; label: string; tickets: WorkTicket[] }[]
  oldCalendar: { _id: string; label: string; scheduledDate: string; stage: string; postingLink: string | null; postingName: string; caption: string; publishedAt: string | null }[]
}
export interface Shoot {
  _id: string
  day: string
  startMin: number
  endMin: number
  location: string
  status: 'planned' | 'done' | 'cancelled'
  cancelReason: string
  people: string[]
  reels: { ticket: string; code: string; title: string; status: string; reason: string }[]
  otherClients: number
}
export interface TimelineEvent {
  at: string
  kind: string
  text: string
  by: string | null
  meeting?: string | null
  request?: string | null
  ticket?: string | null
  link?: string | null
}

export const errorMessage = (err: unknown, fallback = 'Something went wrong') =>
  (isAxiosError(err) && (err.response?.data as { message?: string } | undefined)?.message) || fallback

export const listClients = async (q = '') => (await apiClient.get<ClientList>('/hub/clients', { params: { q: q || undefined } })).data
export const getClientFile = async (id: string) => (await apiClient.get<ClientFile>(`/hub/clients/${id}`)).data
export const updateClient = async (id: string, patch: Partial<{ brandName: string; instagramHandle: string; website: string; aboutBrand: string; aboutClient: string; expectations: string; contacts: Contact[]; pointOfContact: string | null; orgTeam: string | null }>) =>
  (await apiClient.patch<ClientFile>(`/hub/clients/${id}`, patch)).data
export const getClientOptions = async (id: string) => (await apiClient.get<ClientOptions>(`/hub/clients/${id}/options`)).data
export const getWork = async (id: string) => (await apiClient.get<Work>(`/hub/clients/${id}/work`)).data
export const getShoots = async (id: string) => (await apiClient.get<{ shoots: Shoot[] }>(`/hub/clients/${id}/shoots`)).data.shoots
export const getTimeline = async (id: string) => (await apiClient.get<{ events: TimelineEvent[] }>(`/hub/clients/${id}/timeline`)).data.events

export const listMeetings = async (clientId: string) => (await apiClient.get<{ meetings: Meeting[] }>(`/hub/clients/${clientId}/meetings`)).data.meetings
export const scheduleMeeting = async (clientId: string, input: MeetingInput) => (await apiClient.post<{ meeting: Meeting }>(`/hub/clients/${clientId}/meetings`, input)).data.meeting
export const updateMeeting = async (id: string, input: Partial<MeetingInput>) => (await apiClient.patch<{ meeting: Meeting }>(`/hub/meetings/${id}`, input)).data.meeting
export const cancelMeeting = async (id: string, reason: string) => (await apiClient.post<{ meeting: Meeting }>(`/hub/meetings/${id}/cancel`, { reason })).data.meeting
export const getCarry = async (id: string) => (await apiClient.get<{ points: Point[] }>(`/hub/meetings/${id}/carry`)).data.points
export const writeMom = async (id: string, input: MomInput) => (await apiClient.put<{ meeting: Meeting; failed: { text: string; reason: string }[] }>(`/hub/meetings/${id}/mom`, input)).data
export const addPoints = async (id: string, items: PointInput[]) => (await apiClient.post<{ meeting: Meeting; failed: { text: string; reason: string }[] }>(`/hub/meetings/${id}/points`, { items })).data

export const listPoints = async (params: { clientId?: string; owner?: Owner; state?: ItemState | 'all' } = {}) => (await apiClient.get<{ points: Point[]; momDue: Meeting[] }>('/hub/points', { params })).data
export const updatePoint = async (id: string, patch: { text?: string; clientOwner?: string; dueAt?: string | null; done?: boolean; note?: string }) => (await apiClient.patch<{ point: Point }>(`/hub/points/${id}`, patch)).data.point
export const removePoint = async (id: string, reason: string) => (await apiClient.post<{ point: Point }>(`/hub/points/${id}/remove`, { reason })).data.point
export const makePointTicket = async (id: string, input: Omit<RequestInput, 'text'>) => (await apiClient.post<{ point: Point }>(`/hub/points/${id}/ticket`, input)).data.point

export const listRequests = async (params: { clientId?: string; state?: ItemState | 'all' } = {}) => (await apiClient.get<{ requests: ClientRequest[] }>('/hub/requests', { params })).data.requests
export const logRequest = async (clientId: string, input: RequestInput) => (await apiClient.post<{ request: ClientRequest }>(`/hub/clients/${clientId}/requests`, input)).data.request
export const removeRequest = async (id: string, reason: string) => (await apiClient.post<{ request: ClientRequest }>(`/hub/requests/${id}/remove`, { reason })).data.request

export const getTat = async (params: { clientId?: string; from?: string; to?: string } = {}) => (await apiClient.get<Tat>('/hub/tat', { params })).data

// ---- the content calendar (backend services/hub/calendar.js) -----------------------------------
export type Platform = 'instagram' | 'facebook'
export interface PostSheet {
  caption?: string
  hashtags?: string
  audio?: string
  collabs?: string
  tags?: string
  location?: string
  platforms?: Platform[]
  coverUrl?: string
  mediaUrl?: string
  firstComment?: string
  notes?: string
  updatedAt?: string
}
export interface CalendarPost extends TicketBrief {
  client: { _id: string; name: string; logoUrl: string; instagramHandle: string } | null
  type: ContentType | null
  typeLabel: string
  postAt: string | null
  dueSetByHand: boolean
  // Uploading it is next; ready to post once its time has come (opensAt).
  scheduled: boolean
  readyToPost: boolean
  opensAt: string | null
  posted: boolean
  postedLink: string | null
  post: PostSheet | null
}
export interface CalendarData {
  entries: CalendarPost[]
  unscheduled: CalendarPost[]
  clients: { _id: string; name: string; logoUrl: string; team: string | null }[]
  teams: TeamRef[]
  seesAll: boolean
}
export const LEAD_DAYS: Record<ContentType, number> = { reels: 3, posts: 2, stories: 1, festiveStories: 1 }

export const getCalendar = async (params: { from: string; to: string; clientId?: string; teamId?: string }) => (await apiClient.get<CalendarData>('/hub/calendar', { params })).data
export const getToday = async (params: { day?: string; clientId?: string; teamId?: string }) =>
  (await apiClient.get<{ day: string; posts: CalendarPost[]; teams: TeamRef[]; seesAll: boolean }>('/hub/today', { params })).data
export const getPost = async (id: string) => (await apiClient.get<{ post: CalendarPost }>(`/hub/posts/${id}`)).data.post
export const setPostDate = async (id: string, at: string | null, moveDue?: boolean) => (await apiClient.patch<{ post: CalendarPost; dueMoved: boolean }>(`/hub/posts/${id}/date`, { at, moveDue })).data
export const updatePostSheet = async (id: string, sheet: PostSheet) => (await apiClient.patch<{ post: CalendarPost }>(`/hub/posts/${id}`, sheet)).data.post
// Posted: the ticket's last step, with the live link (Task Management's own endpoint).
export const markPosted = async (id: string, link: string) => (await apiClient.post(`/tickets/${id}/advance`, { link })).data

// ---- a client's portal (backend services/hub/portal.js) -----------------------------------------
export interface PortalTheme {
  colors: { brand: string; accent: string; background: string; surface: string; text: string }
  fonts: { heading: string; body: string }
  radius: 'sharp' | 'soft' | 'round'
  layout: 'studio' | 'magazine' | 'dashboard'
  heroUrl: string
  logoUrl: string
  greeting: string
}
export interface PortalInfo {
  portal: {
    slug: string
    url: string
    active: boolean
    hasPassword: boolean
    passwordSetAt: string | null
    lastLoginAt: string | null
    lockedUntil: string | null
    logins: { at: string; ok: boolean; agent: string }[]
    theme: PortalTheme
    draft: PortalTheme
    draftChanged: boolean
    publishedAt: string | null
    publishedBy: string | null
    history: { index: number; at: string; by: string | null; brand: string | null; layout: string | null }[]
  } | null
  suggestedSlug: string
  domain: string
  fonts: string[]
  layouts: PortalTheme['layout'][]
  radii: PortalTheme['radius'][]
  defaults: PortalTheme
  can: { setUp: boolean }
  warnings?: string[]
}
export const getPortal = async (clientId: string) => (await apiClient.get<PortalInfo>(`/hub/clients/${clientId}/portal`)).data
export const createPortal = async (clientId: string, slug: string, password: string) => (await apiClient.post<PortalInfo>(`/hub/clients/${clientId}/portal`, { slug, password })).data
export const updatePortal = async (clientId: string, patch: { slug?: string; active?: boolean }) => (await apiClient.patch<PortalInfo>(`/hub/clients/${clientId}/portal`, patch)).data
export const resetPortalPassword = async (clientId: string, password: string) => (await apiClient.post<PortalInfo>(`/hub/clients/${clientId}/portal/password`, { password })).data
export const signOutPortal = async (clientId: string) => (await apiClient.post<PortalInfo>(`/hub/clients/${clientId}/portal/signout`)).data
export const savePortalDraft = async (clientId: string, theme: PortalTheme) => (await apiClient.put<PortalInfo>(`/hub/clients/${clientId}/portal/theme`, theme)).data
export const publishPortal = async (clientId: string) => (await apiClient.post<PortalInfo>(`/hub/clients/${clientId}/portal/theme/publish`)).data
export const restorePortal = async (clientId: string, index: number) => (await apiClient.post<PortalInfo>(`/hub/clients/${clientId}/portal/theme/restore`, { index })).data
export const viewPortal = async (clientId: string, draft = false) => (await apiClient.post<{ url: string; expiresInMin: number }>(`/hub/clients/${clientId}/portal/view`, { draft })).data
// ---- client approvals (backend services/hub/approvals.js) ---------------------------------------
export interface ApprovalStep {
  kind: 'sent' | 'changes' | 'approved'
  at: string
  by: string
  viaPortal?: boolean
  note: string
  link?: string | null
  version?: number
}
export interface ApprovalItem extends TicketBrief {
  client: { _id: string; name: string; logoUrl: string } | null
  type: ContentType | null
  typeLabel: string
  postAt: string | null
  post: PostSheet
  round: number
  waitingSince: string
  waitingDays: number | null
  lastSent: ApprovalStep | null
  lastChanges: ApprovalStep | null
  thread: ApprovalStep[]
  canAct: boolean
}
export interface ApprovalAnswer {
  _id: string
  ticket: { _id: string; code: string; typeLabel: string; stageLabel: string }
  client: { _id: string; name: string } | null
  kind: 'approved' | 'changes'
  at: string
  by: string
  viaPortal: boolean
  note: string
}
export interface ApprovalsData {
  ready: ApprovalItem[]
  waiting: ApprovalItem[]
  recent: ApprovalAnswer[]
  how: string[]
}
export const listApprovals = async (params: { clientId?: string; teamId?: string } = {}) => (await apiClient.get<ApprovalsData>('/hub/approvals', { params })).data
export const sendToClient = async (id: string, body: { link: string; note?: string }) => (await apiClient.post(`/hub/approvals/${id}/send`, body)).data
export const recordClientWord = async (id: string, body: { approved: boolean; note?: string; how?: string }) => (await apiClient.post(`/hub/approvals/${id}/record`, body)).data

// ---- the client's vault: admin and the CEO (backend services/hub/vault.js) ----------------------
export type VaultPlatform = 'instagram' | 'facebook' | 'meta_business' | 'google' | 'youtube' | 'linkedin' | 'website' | 'email' | 'other'
export type VaultCategory = 'agreement' | 'brand' | 'access' | 'other'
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
  platform: VaultPlatform | null
  platformLabel: string | null
  username: string
  url: string
  codesGoTo: string
  hasPassword: boolean
  passwordChangedAt: string | null
  passwordChangedByName: string
  category: VaultCategory | null
  link: string
  fileName: string
  mimeType: string
  sizeBytes: number
  hasFile: boolean
  notes: string
  addedByName: string
  fromPortal: boolean
  updatedByName: string
  createdAt: string
  updatedAt: string
  seen: VaultSeen[]
}
// The vault's own key: locked when the server's key has changed (admin
// unlocks it with the recovery code); the recovery code, made once and kept by admin.
export interface VaultKeyStatus {
  locked: boolean
  recoverySet: boolean
  recoverySetAt: string | null
  recoverySetByName: string
  unlockedAt: string | null
}
export interface VaultData {
  logins: VaultItem[]
  documents: VaultItem[]
  platforms: { key: VaultPlatform; label: string }[]
  categories: VaultCategory[]
  // Removed — by us or by the client — and still kept; admin can put it back.
  removed: (VaultItem & { removedAt: string; removedByName: string })[]
  key: VaultKeyStatus
}
export interface LoginInput {
  label?: string
  platform?: VaultPlatform | null
  username?: string
  password?: string
  url?: string
  codesGoTo?: string
  notes?: string
}
export const getVault = async (clientId: string) => (await apiClient.get<VaultData>(`/hub/clients/${clientId}/vault`)).data
export const addLogin = async (clientId: string, input: LoginInput) => (await apiClient.post<{ item: VaultItem }>(`/hub/clients/${clientId}/vault/logins`, input)).data.item
export const addDocument = async (clientId: string, input: { label?: string; category?: VaultCategory | null; link?: string; notes?: string }, file?: File | null) => {
  const fd = new FormData()
  for (const [k, v] of Object.entries(input)) if (v) fd.append(k, String(v))
  if (file) fd.append('file', file)
  return (await apiClient.post<{ item: VaultItem }>(`/hub/clients/${clientId}/vault/documents`, fd)).data.item
}
export const updateVaultItem = async (id: string, input: LoginInput & { category?: VaultCategory | null; link?: string }) => (await apiClient.patch<{ item: VaultItem }>(`/hub/vault/${id}`, input)).data.item
export const revealPassword = async (id: string) => (await apiClient.post<{ password: string }>(`/hub/vault/${id}/reveal`)).data.password
export const vaultFile = async (id: string) => (await apiClient.get<Blob>(`/hub/vault/${id}/file`, { responseType: 'blob' })).data
export const removeVaultItem = async (id: string) => (await apiClient.post(`/hub/vault/${id}/remove`)).data
export const restoreVaultItem = async (id: string) => (await apiClient.post(`/hub/vault/${id}/restore`)).data
export const makeRecoveryCode = async () => (await apiClient.post<{ code: string }>('/hub/vault-key/recovery-code')).data.code
export const unlockVault = async (code: string) => (await apiClient.post<VaultKeyStatus>('/hub/vault-key/unlock', { code })).data

// ---- onboarding (backend services/hub/onboarding.js) ------------------------------------------
export interface OnboardingItem {
  _id: string
  key: string | null
  text: string
  who: 'us' | 'client'
  done: boolean
  doneAt: string | null
  doneByName: string
  // Done by itself: the CMS can see it (a vault entry, a MOM, the portal…).
  byItself: boolean
  auto: boolean
  note: string
  skipped: boolean
  custom: boolean
}
export interface OnboardingSummary {
  started: boolean
  done?: number
  total?: number
  complete?: boolean
}
export interface Onboarding {
  started: boolean
  startedAt?: string
  items: OnboardingItem[]
  done: number
  total: number
  complete: boolean
}
export const getOnboarding = async (clientId: string) => (await apiClient.get<{ onboarding: Onboarding }>(`/hub/clients/${clientId}/onboarding`)).data.onboarding
export const startOnboarding = async (clientId: string) => (await apiClient.post<{ onboarding: Onboarding }>(`/hub/clients/${clientId}/onboarding`)).data.onboarding
export const addOnboardingItem = async (clientId: string, text: string, who: 'us' | 'client') => (await apiClient.post<{ onboarding: Onboarding }>(`/hub/clients/${clientId}/onboarding/items`, { text, who })).data.onboarding
export const updateOnboardingItem = async (clientId: string, itemId: string, patch: { done?: boolean; note?: string; skipped?: boolean }) =>
  (await apiClient.patch<{ onboarding: Onboarding }>(`/hub/clients/${clientId}/onboarding/items/${itemId}`, patch)).data.onboarding

// ---- handover (backend services/hub/handover.js) ----------------------------------------------
export interface Handover {
  _id: string
  at: string
  from: string | null
  to: string
  by: string
  note: string
  readAt: string | null
}
export interface HandoverSheet {
  generatedAt: string
  file: ClientFile
  moms: { _id: string; title: string; scheduledAt: string; summary: string; decisions: string[] }[]
  approvals: {
    ready: { _id: string; typeLabel: string; postAt: string | null; round: number }[]
    waiting: { _id: string; typeLabel: string; postAt: string | null; waitingDays: number | null; round: number }[]
  }
  vault: { kind: 'login' | 'document'; label: string; platform: VaultPlatform | null; category: VaultCategory | null }[]
  onboarding: OnboardingSummary
  handovers: Handover[]
  toRead: boolean
  can: { handOver: boolean }
}
export const getHandover = async (clientId: string) => (await apiClient.get<HandoverSheet>(`/hub/clients/${clientId}/handover`)).data
export const handOver = async (clientId: string, to: string, note?: string) => (await apiClient.post<HandoverSheet>(`/hub/clients/${clientId}/handover`, { to, note })).data
export const markHandoverRead = async (clientId: string) => (await apiClient.post<HandoverSheet>(`/hub/clients/${clientId}/handover/read`)).data

export const makeRequestTicket = async (id: string, input: Omit<RequestInput, 'text'>) => (await apiClient.post<{ request: ClientRequest }>(`/hub/requests/${id}/ticket`, input)).data.request

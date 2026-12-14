import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Check, ChevronRight, Loader2, Plus, Trash2, X } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DateTimePicker } from '@/components/shared/DateTimePicker'
import { errorMessage, raiseTicket, type Pipeline, type Quadrant, type RaiseInput, type Ticket, type TicketMeta, type TicketRepeatKind } from '@/api/tickets.api'
import { getClientCards, getClientMonth, monthKeyOf, type ContentType, type PlanRole } from '@/api/work.api'
import { useTicketMeta, useTicketMutation } from '@/hooks/useTickets'
import { inkOn } from '@/lib/ticketFormat'
import { cn } from '@/lib/utils'
import { PersonPicker, ROLE_LABEL, pickablePeople } from './WorkPanels'
import { QuadrantPicker } from './Quadrant'

// ---- dates ------------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0')
const toLocal = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
const at1830 = (d: Date) => {
  const x = new Date(d)
  x.setHours(18, 30, 0, 0)
  return x
}
const plusDays = (d: Date, n: number) => {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}
const short = (d: Date) => d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })

// The usual due dates, one tap each: today (until 6:30 pm), the next working
// day, this or next Friday, next Monday — all at 6:30 pm, the end of the day.
function dueChoices(now = new Date()) {
  const out: { key: string; label: string; value: string }[] = []
  const today = at1830(now)
  if (now < today && now.getDay() !== 0) out.push({ key: 'today', label: 'Today', value: toLocal(today) })
  let next = at1830(plusDays(now, 1))
  if (next.getDay() === 0) next = at1830(plusDays(now, 2))
  out.push({ key: 'next', label: next.getDate() === plusDays(now, 1).getDate() ? 'Tomorrow' : short(next), value: toLocal(next) })
  let fri = at1830(plusDays(next, 1))
  while (fri.getDay() !== 5) fri = plusDays(fri, 1)
  out.push({ key: 'fri', label: short(fri), value: toLocal(fri) })
  let mon = at1830(plusDays(next, 1))
  while (mon.getDay() !== 1) mon = plusDays(mon, 1)
  if (toLocal(mon) !== toLocal(fri)) out.push({ key: 'mon', label: short(mon), value: toLocal(mon) })
  return out.sort((a, b) => a.value.localeCompare(b.value))
}

// ---- kinds and people --------------------------------------------------------------------

type Role = PlanRole
const ROLES: Partial<Record<Pipeline, Role[]>> = {
  reel_v2: ['contentManager', 'shooter', 'editor', 'smm'],
  reel_v3: ['contentManager', 'shooter', 'editor', 'smm'],
  post_v2: ['designer', 'smm', 'contentManager'],
  story_v2: ['smm', 'contentManager'],
}
const DOES: Record<Role, string> = {
  contentManager: 'topic & script',
  shooter: 'shoot',
  editor: 'edit',
  smm: 'upload',
  designer: 'design',
}
const DOES_BY_KIND: Partial<Record<Pipeline, Partial<Record<Role, string>>>> = {
  post_v2: { smm: 'approve & upload', contentManager: 'schedule' },
  story_v2: { smm: 'make & upload', contentManager: 'approve & schedule' },
}
const KINDS: Pipeline[] = ['general', 'reel_v3', 'post_v2', 'story_v2', 'custom']
const CONTENT: Pipeline[] = ['reel_v3', 'post_v2', 'story_v2']
const TYPE_OF: Partial<Record<Pipeline, ContentType>> = { reel_v2: 'reels', reel_v3: 'reels', post_v2: 'posts', story_v2: 'stories' }

interface CustomStepDraft {
  label: string
  color: string
  assignee: string
}

// Who the team's boxes say does each role — the defaults, all changeable.
function teamDefaults(meta: TicketMeta, teamId: string): Partial<Record<Role, string>> {
  const team = meta.teams.find((t) => t._id === teamId)
  const holder = (...roles: string[]) => {
    for (const r of roles) {
      const box = team?.roles.find((x) => x.role === r && x.holders.length)
      if (box) return box.holders[0]._id
    }
    return ''
  }
  const smm = team?.smms[0]?._id || holder('social_media_manager')
  return {
    contentManager: holder('content_manager') || team?.heads[0]?._id || '',
    smm,
    designer: holder('graphic_designer') || smm,
    shooter: team?.smms[0]?.videographers[0]?._id || holder('videographer', 'videographer_editor'),
    editor: team?.smms[0]?.editors[0]?._id || holder('editor', 'videographer_editor'),
  }
}

// ---- remembered between tickets (this browser) ----------------------------------------------

const DRAFT_KEY = 'tm.composer.draft'
const LAST_KEY = 'tm.composer.last'
interface Draft {
  title?: string
  description?: string
  kind?: Pipeline
  client?: string
  quadrant?: Quadrant | null
}
const readJson = <T,>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}
const writeJson = (key: string, value: unknown) => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage unavailable — nothing to remember */
  }
}

// What a caller can fill in first — e.g. a to-do being made into a ticket, or
// a day on the calendar.
export interface ComposerDefaults {
  title?: string
  description?: string
  dueAt?: string
  quadrant?: Quadrant | null
  raisedFor?: string
  kind?: Pipeline
  // Told about the ticket once it is raised (e.g. to link a to-do to it).
  onRaised?: (t: Ticket) => void
}

// Opens the form from anywhere in Task Management: `openComposer()`, or the C key.
export const COMPOSE_EVENT = 'tm:compose'
export const openComposer = (defaults?: ComposerDefaults) => window.dispatchEvent(new CustomEvent(COMPOSE_EVENT, { detail: defaults || {} }))

const typing = (el: EventTarget | null) => {
  const n = el as HTMLElement | null
  return Boolean(n && (n.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(n.tagName)))
}

// ---- shortcuts typed in the title --------------------------------------------------------------
//   @name   who it is for (General)        #client   the client
//   today · tomorrow · fri · 25 nov       the due date (6:30 pm)
//   !!      Do first
// They fill the fields as you type, show as chips, and leave the title when it is raised.

type TokenKind = 'who' | 'client' | 'due' | 'box'
interface TitleToken {
  kind: TokenKind
  raw: string
  label: string
}
const WEEKDAY = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTH = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const DAY_WORD = /(?:^|\s)(today|tomorrow|tmrw|(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|nesday|sday|urday|rsday)?)(?=\s|$)/i
const DATE_WORD = /(?:^|\s)((\d{1,2})\s?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s?(\d{1,2}))(?=\s|$)/i
function dueFromWord(word: string, now = new Date()): Date | null {
  const w = word.toLowerCase()
  if (w === 'today') return at1830(now)
  if (w === 'tomorrow' || w === 'tmrw') return at1830(plusDays(now, 1))
  const wd = WEEKDAY.indexOf(w.slice(0, 3))
  if (wd >= 0) {
    let d = at1830(plusDays(now, 1))
    while (d.getDay() !== wd) d = plusDays(d, 1)
    return d
  }
  return null
}
function parseTitle(title: string, people: { _id: string; name: string }[], clients: { _id: string; name: string }[]) {
  const tokens: TitleToken[] = []
  let who: { _id: string; name: string } | null = null
  let client: { _id: string; name: string } | null = null
  let clientText = ''
  let due: Date | null = null
  let box: Quadrant | null = null
  const at = title.match(/(?:^|\s)(@([\p{L}.]{2,}))/u)
  if (at) {
    const q = at[2].toLowerCase()
    who = people.find((p) => p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q))) || null
    if (who) tokens.push({ kind: 'who', raw: at[1], label: `For ${who.name}` })
  }
  const hash = title.match(/(?:^|\s)(#([\p{L}\d.&'-]{2,}))/u)
  if (hash) {
    const q = hash[2].toLowerCase()
    client = clients.find((c) => c.name.toLowerCase().replace(/\s+/g, '').includes(q)) || null
    clientText = client ? client.name : hash[2]
    tokens.push({ kind: 'client', raw: hash[1], label: client ? `Client ${client.name}` : `Client “${hash[2]}”` })
  }
  const dw = title.match(DAY_WORD)
  const dd = title.match(DATE_WORD)
  if (dw) {
    due = dueFromWord(dw[1])
    if (due) tokens.push({ kind: 'due', raw: dw[1], label: `Due ${short(due)}` })
  } else if (dd) {
    const day = Number(dd[2] || dd[5])
    const mon = MONTH.indexOf((dd[3] || dd[4]).toLowerCase().slice(0, 3))
    const now = new Date()
    let d = new Date(now.getFullYear(), mon, day, 18, 30)
    if (d.getDate() === day && d < at1830(now)) d = new Date(now.getFullYear() + 1, mon, day, 18, 30)
    if (d.getDate() === day) {
      due = d
      tokens.push({ kind: 'due', raw: dd[1], label: `Due ${short(d)}` })
    }
  }
  if (/(?:^|\s)!!(?=\s|$)/.test(title)) {
    box = 'do'
    tokens.push({ kind: 'box', raw: '!!', label: 'Do first' })
  }
  let clean = title
  for (const t of tokens) clean = clean.replace(t.raw, ' ')
  return { tokens, who, client, clientText, due, box, clean: clean.replace(/\s+/g, ' ').trim() }
}

// ---- the form ------------------------------------------------------------------------------

// Raising a ticket: a title, a kind, who it is for and when — the rest is
// filled in for you. A reel, post or story is raised for a client: its team
// and people come from that client's plan, and it counts in the month.
export function RaiseTicketDialog({ trigger, listen = false, onRaised }: { trigger?: ReactNode; listen?: boolean; onRaised?: (t: Ticket) => void }) {
  const navigate = useNavigate()
  const { data: meta } = useTicketMeta()
  const [open, setOpen] = useState(false)
  const [raised, setRaised] = useState<Ticket | null>(null)
  const callback = useRef<((t: Ticket) => void) | null>(null)

  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [showDetails, setShowDetails] = useState(false)
  const [kind, setKind] = useState<Pipeline>('general')
  const [quadrant, setQuadrant] = useState<Quadrant | null>(null)
  const [due, setDue] = useState(() => dueChoices()[0].value)
  const [picking, setPicking] = useState(false)
  const [raisedFor, setRaisedFor] = useState('')
  const [approver, setApprover] = useState('')
  const [clientName, setClientName] = useState('')
  const [client, setClient] = useState('')
  const [team, setTeam] = useState('')
  const [people, setPeople] = useState<Partial<Record<Role, string>>>({})
  const [peopleOpen, setPeopleOpen] = useState(false)
  const [steps, setSteps] = useState<CustomStepDraft[]>([])
  const [repeat, setRepeat] = useState<TicketRepeatKind | 'none'>('none')
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')

  const raise = useTicketMutation(raiseTicket)
  const choices = useMemo(() => dueChoices(), [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const content = CONTENT.includes(kind)
  const roles = ROLES[kind] || []
  const pipelines = meta?.pipelines || []
  const info = pipelines.find((p) => p.key === kind)
  const palette = meta?.customPalette || []
  const dueMonth = monthKeyOf(new Date(due || Date.now()))

  // The clients this person can see, and the chosen one's plan for the due month.
  const cards = useQuery({ queryKey: ['work', 'cards', monthKeyOf()], queryFn: () => getClientCards(monthKeyOf()), enabled: open && (content || title.includes('#')), staleTime: 60_000 })
  const clients = useMemo(() => (cards.data?.cards || []).map((c) => c.client).sort((a, b) => a.name.localeCompare(b.name)), [cards.data])
  const month = useQuery({ queryKey: ['work', 'month', client, dueMonth], queryFn: () => getClientMonth(client, dueMonth), enabled: open && content && Boolean(client), staleTime: 30_000 })
  const plan = month.data?.plan || null
  const ownPlan = Boolean(plan && !plan.isSuggestion && !plan.carried)

  // Choosing a client fills the team and every role from its plan.
  useEffect(() => {
    if (!content || !client || !month.data || !meta) return
    const p = month.data.plan
    if (!p?.team) return
    const firstOf = (r: Role) => p.people?.[r]?.[0]?._id || p[r]?._id || ''
    const fromTeam = teamDefaults(meta, p.team)
    setTeam(p.team)
    setPeople(Object.fromEntries((ROLES.reel_v3 || []).concat('designer').map((r) => [r, firstOf(r) || fromTeam[r] || ''])) as Partial<Record<Role, string>>)
  }, [content, client, month.data, meta])

  const pickChoices = useMemo(() => pickablePeople(meta, content ? team : null, !content), [meta, team, content])
  const nameOf = (id: string) => meta?.everyone?.find((p) => p._id === id)?.name || meta?.raisable.find((p) => p._id === id)?.name || pickChoices.find((p) => p._id === id)?.name || ''
  const firstName = (id: string) => (nameOf(id) || '—').split(' ')[0]

  // Open: from a caller's defaults, else the draft left last time, else the last kind used.
  const begin = (defaults?: ComposerDefaults) => {
    callback.current = defaults?.onRaised || null
    const draft = defaults && Object.keys(defaults).length ? null : readJson<Draft>(DRAFT_KEY)
    const last = readJson<{ kind?: Pipeline; approver?: string; team?: string }>(LAST_KEY)
    setRaised(null)
    setError('')
    setTitle(defaults?.title ?? draft?.title ?? '')
    setDescription(defaults?.description ?? draft?.description ?? '')
    setShowDetails(Boolean(defaults?.description || draft?.description))
    setQuadrant(defaults?.quadrant ?? draft?.quadrant ?? null)
    setRaisedFor(defaults?.raisedFor ?? '')
    setDue(defaults?.dueAt ? toLocal(new Date(defaults.dueAt)) : dueChoices()[0].value)
    setPicking(false)
    const k = defaults?.kind ?? draft?.kind ?? last?.kind ?? 'general'
    setKind(k)
    setClient(draft?.client ?? '')
    setApprover(last?.approver ?? '')
    setTeam(CONTENT.includes(k) && last?.team ? last.team : '')
    setPeople({})
    setPeopleOpen(false)
    setSteps([])
    setRepeat('none')
    setMore(false)
    setClientName('')
    setOpen(true)
  }

  // The nav's form listens for "open the form" from anywhere, and for the C key.
  useEffect(() => {
    if (!listen) return
    const onCompose = (e: Event) => begin((e as CustomEvent<ComposerDefaults>).detail)
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'c' || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return
      if (document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      begin()
    }
    window.addEventListener(COMPOSE_EVENT, onCompose)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener(COMPOSE_EVENT, onCompose)
      window.removeEventListener('keydown', onKey)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listen])

  // Keep a draft while the form is open, so closing it by mistake loses nothing.
  useEffect(() => {
    if (!open || raised) return
    writeJson(DRAFT_KEY, title || description ? { title, description, kind, client, quadrant } : null)
  }, [open, raised, title, description, kind, client, quadrant])

  // What the title's shortcuts say, applied to the fields as it is typed.
  const parsed = useMemo(() => parseTitle(title, pickChoices, clients), [title, pickChoices, clients])
  function typeTitle(v: string) {
    setTitle(v)
    const p = parseTitle(v, pickChoices, clients)
    if (p.who && kind === 'general') setRaisedFor(p.who._id)
    if (p.client && content) setClient(p.client._id)
    if (p.clientText && kind === 'general') setClientName(p.clientText)
    if (p.due) {
      const value = toLocal(p.due)
      setDue(value)
      setPicking(!choices.some((c) => c.value === value))
    }
    if (p.box) setQuadrant(p.box)
  }
  // A chip's ×: the word leaves the title and its field goes back.
  function dropToken(t: TitleToken) {
    setTitle(title.replace(t.raw, ' ').replace(/\s+/g, ' ').trimStart())
    if (t.kind === 'who') setRaisedFor('')
    if (t.kind === 'client') (content ? setClient('') : setClientName(''))
    if (t.kind === 'due') {
      setPicking(false)
      setDue(dueChoices()[0].value)
    }
    if (t.kind === 'box') setQuadrant(null)
  }

  function chooseKind(k: Pipeline) {
    setKind(k)
    setError('')
    if (k === 'custom' && steps.length === 0 && palette.length) {
      setSteps([
        { label: '', color: palette[0], assignee: '' },
        { label: '', color: palette[Math.min(4, palette.length - 1)], assignee: '' },
      ])
    }
    if (CONTENT.includes(k) && !team && meta) {
      const first = meta.me.cmOf?.[0] || meta.me.teams[0] || ''
      if (first) chooseTeam(first)
    }
  }
  function chooseTeam(id: string) {
    setTeam(id)
    if (meta) setPeople(teamDefaults(meta, id))
  }

  async function submit() {
    if (!meta || raise.isPending) return
    setError('')
    const cleanTitle = parseTitle(title, pickChoices, clients).clean
    if (!cleanTitle) return setError('Give the ticket a title.')
    if (!due) return setError('Choose when it is due.')
    const body: RaiseInput = { title: cleanTitle, description: description.trim() || undefined, pipeline: kind, dueAt: new Date(due).toISOString(), quadrant, repeat }
    if (kind === 'general') {
      if (!raisedFor) return setError('Choose who it is for.')
      body.raisedFor = raisedFor
      if (approver.startsWith('login:')) body.approverUser = approver.slice(6)
      else if (approver) body.approver = approver
      if (clientName.trim()) body.clientName = clientName.trim()
    }
    if (content) {
      if (!team) return setError(client ? 'This client has no team in its plan — choose the team.' : 'Choose the client, or the team.')
      const missing = roles.find((r) => !people[r] && !(r === 'designer' && people.smm))
      if (missing) return setError(`Choose the ${ROLE_LABEL[missing].toLowerCase()}.`)
      body.team = team
      body.smm = people.smm
      body.assignments = Object.fromEntries(roles.map((r) => [r, people[r]]).filter(([, v]) => v)) as RaiseInput['assignments']
      if (client) body.client = client
    }
    if (kind === 'custom') {
      if (steps.some((s) => !s.label.trim() || !s.assignee)) return setError('Every step needs a name and a person.')
      body.customSteps = steps.map((s) => ({ ...s, label: s.label.trim() }))
    }
    try {
      const ticket = await raise.mutateAsync(body)
      writeJson(DRAFT_KEY, null)
      writeJson(LAST_KEY, { kind, approver, team: content ? team : readJson<{ team?: string }>(LAST_KEY)?.team })
      setRaised(ticket)
      onRaised?.(ticket)
      callback.current?.(ticket)
      callback.current = null
    } catch (err) {
      setError(errorMessage(err, 'Could not raise the ticket'))
    }
  }

  // Raise another: the same kind, client, team and people — a new title.
  function another() {
    setRaised(null)
    setTitle('')
    setDescription('')
    setShowDetails(false)
    setQuadrant(null)
    setError('')
  }

  const typeKey = TYPE_OF[kind]
  const madeOfType = typeKey ? (month.data?.tickets || []).filter((t) => t.type === typeKey && !t.removed).length : 0
  const committed = typeKey && plan ? plan.counts[typeKey] : 0
  const clientObj = clients.find((c) => c._id === client)
  const clientNote = !content
    ? ''
    : !client
      ? 'Choosing the client fills in the team and the people from its plan.'
      : month.isLoading
        ? 'Reading its plan…'
        : ownPlan
          ? `${plan?.teamName || 'Its team'} · counts as an extra in ${month.data?.monthLabel}: ${madeOfType + 1} of ${committed} ${typeKey === 'stories' ? 'stories' : `${typeKey}`}.`
          : `No plan saved for ${month.data?.monthLabel || 'that month'} — it is linked to ${clientObj?.name || 'the client'} but not counted in a month.`
  const stepsLine =
    kind === 'custom'
      ? [{ key: 'created', label: 'Raised', color: '#9ca3af' }, ...steps.map((s, i) => ({ key: `s${i}`, label: s.label || `Step ${i + 1}`, color: s.color }))]
      : info?.steps || []
  const dueLabel = (() => {
    const d = new Date(due)
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
  })()

  const row = 'flex flex-wrap items-center gap-x-3 gap-y-2'
  const rowLabel = 'w-16 shrink-0 text-xs font-bold text-muted-foreground'

  return (
    <Dialog open={open} onOpenChange={(v) => (v ? begin() : setOpen(false))}>
      <DialogTrigger asChild>
        {trigger || (
          <Button>
            <Plus className="size-4" />
            New task
          </Button>
        )}
      </DialogTrigger>
      <DialogContent
        className="max-w-[680px] gap-0 p-0"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !raised) {
            e.preventDefault()
            submit()
          }
        }}
      >
        {raised ? (
          <div className="grid justify-items-center gap-3 px-6 py-9 text-center sm:px-10">
            <span className="grid size-12 place-items-center rounded-full bg-emerald-500/12 text-emerald-700">
              <Check className="size-6" />
            </span>
            <DialogTitle className="text-xl font-extrabold">{raised.code} created</DialogTitle>
            <DialogDescription className="max-w-md">
              It is with {raised.raisedFor.name || raised.waitingOn[0] || 'its first person'} for “{raised.nextStepLabel || 'the next step'}”.
              {raised.deliverable ? ` Counted in ${raised.clientName}’s plan as an extra.` : ''}
            </DialogDescription>
            <div className="flex w-full max-w-md items-center gap-3 rounded-xl border border-border px-3 py-2.5 text-left">
              <span className="w-1 self-stretch rounded-full" style={{ background: raised.color }} />
              <span className="font-mono text-xs font-bold text-muted-foreground">{raised.code}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{raised.title}</span>
            </div>
            <div className="mt-2 flex flex-wrap justify-center gap-2">
              <Button
                onClick={() => {
                  setOpen(false)
                  navigate(`/tickets/${raised._id}`)
                }}
              >
                Open it
              </Button>
              <Button variant="outline" onClick={another}>
                <Plus className="size-4" />
                Add another
              </Button>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Done
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Add another keeps the kind, client and people.</p>
          </div>
        ) : (
          <div className="grid gap-4 p-5 sm:p-6">
            <DialogTitle className="text-base font-extrabold">New task</DialogTitle>
            <DialogDescription className="sr-only">Title, kind, who it is for and when it is due. Ctrl + Enter creates it.</DialogDescription>

            {!meta ? (
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            ) : (
              <>
                <div className="grid gap-1.5">
                  <input
                    autoFocus
                    value={title}
                    onChange={(e) => typeTitle(e.target.value)}
                    placeholder="What needs doing?  (@name · #client · fri · !! work here)"
                    aria-label="Title"
                    maxLength={160}
                    className="w-full border-0 border-b-2 border-border bg-transparent pb-2 text-xl font-bold tracking-tight outline-none placeholder:text-muted-foreground/60 focus:border-primary"
                  />
                  {parsed.tokens.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-muted-foreground">From the title:</span>
                      {parsed.tokens.map((t) => (
                        <span key={t.kind + t.raw} className="inline-flex items-center gap-1 rounded-full bg-primary/10 py-0.5 pr-1 pl-2 text-[11px] font-bold text-primary">
                          {t.label}
                          <button type="button" onClick={() => dropToken(t)} aria-label={`Remove ${t.label}`} className="rounded-full p-0.5 hover:bg-primary/15">
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  {showDetails ? (
                    <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Anything they need to know" rows={3} aria-label="Details" className="min-h-20" />
                  ) : (
                    <button type="button" onClick={() => setShowDetails(true)} className="justify-self-start text-xs font-semibold text-primary hover:underline">
                      + Add details
                    </button>
                  )}
                </div>

                <div className={row}>
                  <span className={rowLabel}>Kind</span>
                  <div role="radiogroup" aria-label="Kind of ticket" className="flex flex-wrap gap-1.5">
                    {KINDS.filter((k) => pipelines.some((p) => p.key === k)).map((k) => {
                      const p = pipelines.find((x) => x.key === k)!
                      const on = kind === k
                      return (
                        <button
                          key={k}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          title={p.description}
                          onClick={() => chooseKind(k)}
                          className={cn('inline-flex h-8 items-center gap-2 rounded-full border px-3 text-[13px] font-semibold transition', on ? 'border-primary bg-primary/8 text-foreground' : 'border-border hover:bg-secondary/60')}
                        >
                          <span className="size-2.5 rounded-full" style={{ background: k === 'custom' ? '#8a8e96' : p.typeColor || '#9ca3af' }} />
                          {p.name}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {kind === 'general' && (
                  <div className={row}>
                    <span className={rowLabel}>For</span>
                    <div className="min-w-[200px] flex-1">
                      <PersonPicker people={pickChoices} value={raisedFor} onChange={setRaisedFor} placeholder="Who does it?" />
                    </div>
                    <div className="min-w-[180px] flex-1">
                      <PersonPicker
                        people={[...(meta.approverLogins || []).map((l) => ({ _id: `login:${l._id}`, name: l.name, designation: '', teams: [] })), ...(meta.everyone || meta.raisable)]}
                        value={approver}
                        onChange={setApprover}
                        placeholder="Approver: you"
                      />
                    </div>
                  </div>
                )}

                {content && (
                  <div className={row}>
                    <span className={rowLabel}>Client</span>
                    <div className="min-w-[220px] flex-1">
                      <Select
                        value={client || '__none'}
                        onValueChange={(v) => {
                          setClient(v === '__none' ? '' : v)
                          setError('')
                        }}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Choose the client" />
                        </SelectTrigger>
                        <SelectContent className="max-h-72">
                          <SelectItem value="__none">No client — choose the team</SelectItem>
                          {clients.map((c) => (
                            <SelectItem key={c._id} value={c._id}>
                              {c.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <p className="basis-full pl-[76px] text-xs text-muted-foreground">{clientNote}</p>
                  </div>
                )}

                {content && (!client || (month.data && !plan?.team)) && (
                  <div className={row}>
                    <span className={rowLabel}>Team</span>
                    <div className="min-w-[220px] flex-1">
                      <Select value={team || undefined} onValueChange={chooseTeam}>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Choose the team" />
                        </SelectTrigger>
                        <SelectContent>
                          {meta.teams.map((t) => (
                            <SelectItem key={t._id} value={t._id}>
                              {t.title}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

                {content && team && (
                  <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                    <span className={cn(rowLabel, 'pt-2')}>People</span>
                    <div className="grid min-w-0 flex-1 gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-secondary/50 px-2.5 py-2">
                        {roles.map((r, i) => {
                          const id = people[r] || (r === 'designer' ? people.smm : '') || ''
                          return (
                            <span key={r} className="inline-flex items-center gap-1.5 text-xs">
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2 py-0.5">
                                <span className="font-semibold">{id ? firstName(id) : 'Nobody'}</span>
                                <span className="text-muted-foreground">{DOES_BY_KIND[kind]?.[r] || DOES[r]}</span>
                              </span>
                              {i < roles.length - 1 && <ChevronRight className="size-3 text-muted-foreground" />}
                            </span>
                          )
                        })}
                        <button type="button" onClick={() => setPeopleOpen(!peopleOpen)} className="ml-auto text-xs font-bold text-primary hover:underline">
                          {peopleOpen ? 'Done' : 'Change'}
                        </button>
                      </div>
                      {peopleOpen && (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {roles.map((r) => (
                            <div key={r} className="grid min-w-0 gap-1">
                              <Label className="text-xs">{ROLE_LABEL[r]}</Label>
                              <PersonPicker people={pickChoices} value={people[r] || ''} onChange={(v) => setPeople((p) => ({ ...p, [r]: v }))} placeholder={`Choose the ${ROLE_LABEL[r].toLowerCase()}`} />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {kind === 'custom' && (
                  <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                    <span className={cn(rowLabel, 'pt-2')}>Steps</span>
                    <div className="grid min-w-0 flex-1 gap-2">
                      {steps.map((s, i) => (
                        <div key={i} className="flex flex-wrap items-center gap-2">
                          <span className="grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-black" style={{ background: s.color, color: inkOn(s.color) }}>
                            {i + 1}
                          </span>
                          <Input className="h-9 min-w-[140px] flex-1" value={s.label} onChange={(e) => setSteps((all) => all.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} placeholder={`Step ${i + 1} name`} maxLength={60} />
                          <div className="min-w-[160px] flex-1">
                            <PersonPicker people={meta.raisable} value={s.assignee} onChange={(v) => setSteps((all) => all.map((x, j) => (j === i ? { ...x, assignee: v } : x)))} />
                          </div>
                          <div className="flex gap-1">
                            {palette.slice(0, 6).map((c) => (
                              <button key={c} type="button" aria-label={`Colour ${c}`} onClick={() => setSteps((all) => all.map((x, j) => (j === i ? { ...x, color: c } : x)))} className={cn('size-4 rounded-full ring-offset-1 ring-offset-card', s.color === c && 'ring-2 ring-foreground')} style={{ background: c }} />
                            ))}
                          </div>
                          {steps.length > 2 && (
                            <Button type="button" size="icon" variant="ghost" className="size-8" onClick={() => setSteps((all) => all.filter((_, j) => j !== i))} aria-label="Remove step">
                              <Trash2 className="size-4" />
                            </Button>
                          )}
                        </div>
                      ))}
                      {steps.length < 5 && (
                        <button type="button" className="justify-self-start text-xs font-semibold text-primary hover:underline" onClick={() => setSteps((all) => [...all, { label: '', color: palette[all.length % palette.length], assignee: '' }])}>
                          + Add a step
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className={row}>
                  <span className={rowLabel}>Due</span>
                  <div className="flex flex-1 flex-wrap items-center gap-1.5">
                    {choices.map((c) => {
                      const on = !picking && due === c.value
                      return (
                        <button
                          key={c.key}
                          type="button"
                          aria-pressed={on}
                          onClick={() => {
                            setPicking(false)
                            setDue(c.value)
                          }}
                          className={cn('h-8 rounded-full border px-3 text-[13px] font-semibold transition', on ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-secondary/60')}
                        >
                          {c.label}
                        </button>
                      )
                    })}
                    <button
                      type="button"
                      aria-pressed={picking}
                      onClick={() => setPicking(true)}
                      className={cn('h-8 rounded-full border px-3 text-[13px] font-semibold transition', picking ? 'border-foreground bg-foreground text-background' : 'border-border hover:bg-secondary/60')}
                    >
                      Pick…
                    </button>
                    <span className="text-xs text-muted-foreground">{dueLabel}</span>
                  </div>
                  {picking && (
                    <div className="basis-full pl-[76px]">
                      <DateTimePicker value={due} onChange={setDue} />
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                  <span className={cn(rowLabel, 'pt-5')}>Matrix</span>
                  <div className="grid flex-1 gap-1">
                    <QuadrantPicker value={quadrant} onChange={setQuadrant} />
                    <p className="text-[11px] text-muted-foreground">{quadrant ? 'Pick it again to clear it.' : 'Optional — left empty, it shows as Not sorted.'}</p>
                  </div>
                </div>

                <div className="grid gap-3 border-t border-border pt-3">
                  <button type="button" aria-expanded={more} onClick={() => setMore(!more)} className="inline-flex items-center gap-1 justify-self-start text-xs font-bold text-muted-foreground hover:text-foreground">
                    <ChevronRight className={cn('size-3.5 transition', more && 'rotate-90')} />
                    {kind === 'general' ? 'Client name, repeat' : 'Repeat'}
                  </button>
                  {more && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {kind === 'general' && (
                        <div className="grid gap-1">
                          <Label htmlFor="c-client" className="text-xs">
                            Client name (optional)
                          </Label>
                          <Input id="c-client" value={clientName} onChange={(e) => setClientName(e.target.value)} placeholder="Who it is for" maxLength={120} />
                        </div>
                      )}
                      <div className="grid gap-1">
                        <Label htmlFor="c-repeat" className="text-xs">
                          Repeat
                        </Label>
                        <select id="c-repeat" value={repeat} onChange={(e) => setRepeat(e.target.value as TicketRepeatKind | 'none')} className="h-10 rounded-lg border border-border bg-background px-3 text-sm">
                          <option value="none">Doesn’t repeat</option>
                          <option value="daily">Every working day</option>
                          <option value="weekly">Every week</option>
                          <option value="monthly">Every month</option>
                          <option value="yearly">Every year</option>
                        </select>
                      </div>
                      {repeat !== 'none' && (
                        <p className="text-[11px] text-muted-foreground sm:col-span-2">A fresh copy is raised for the same people at 9:00 am on each date, due as long after as this one is, until it is stopped from the ticket.</p>
                      )}
                    </div>
                  )}
                </div>

                {stepsLine.length > 0 && (
                  <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-muted-foreground">
                    {stepsLine.map((s, i) => (
                      <span key={s.key} className="inline-flex items-center gap-1.5">
                        <span className="size-2 rounded-full" style={{ background: s.color }} />
                        {s.label}
                        {i < stepsLine.length - 1 && <span className="text-muted-foreground/50">→</span>}
                      </span>
                    ))}
                  </p>
                )}

                {error && (
                  <p role="alert" className="rounded-lg bg-destructive/8 px-3 py-2 text-sm font-medium text-destructive">
                    {error}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-end gap-3">
                  <span className="text-[11px] text-muted-foreground">Kept as a draft if you close it</span>
                  <Button onClick={submit} disabled={raise.isPending}>
                    {raise.isPending && <Loader2 className="size-4 animate-spin" />}
                    Create
                    <kbd className="rounded bg-white/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold">Ctrl ↵</kbd>
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

// Shown on toasts elsewhere when a ticket is raised from outside the form.
export const raisedToast = (t: Ticket, open: () => void) => toast.success(`${t.code} raised`, { action: { label: 'Open', onClick: open } })

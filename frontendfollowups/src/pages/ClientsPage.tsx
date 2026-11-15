import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowLeft, Check, CheckSquare, ChevronLeft, ChevronRight, History, Loader2, Lock, PauseCircle, PlayCircle, Plus, Save, Search, Settings2, Unlock, X } from 'lucide-react'
import { TicketNav } from '@/components/layout/TicketNav'
import { PersonPicker, pickablePeople } from '@/components/tickets/WorkPanels'
import { TicketDrawer } from '@/components/tickets/TicketPanel'
import { DateTimePicker } from '@/components/shared/DateTimePicker'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { errorMessage, startTicketsReport, type Person, type PickPerson, type TicketMeta } from '@/api/tickets.api'
import {
  addClient,
  addExtraTicket,
  addMonth,
  hm,
  monthKeyOf,
  monthName,
  rupees,
  saveClientMonth,
  setClientPaused,
  type ClientCard,
  type ClientMonthDetail,
  type ContentType,
  type Counts,
  type MonthPlan,
  type MonthTicket,
  type PlanRole,
} from '@/api/work.api'
import { useTicketMeta, useTicketMutation } from '@/hooks/useTickets'
import { useClientCards, useClientMonth, useWorkMutation } from '@/hooks/useWork'
import { fade, fmtDate, fmtDateTime, inkOn } from '@/lib/ticketFormat'
import { cn } from '@/lib/utils'

const TYPES: ContentType[] = ['reels', 'posts', 'stories', 'festiveStories']
const TYPE_COLOR: Record<ContentType, string> = { reels: '#e1ad01', posts: '#f97316', stories: '#795548', festiveStories: '#795548' }
const TYPE_SHORT: Record<ContentType, string> = { reels: 'Reel', posts: 'Post', stories: 'Story', festiveStories: 'Festive' }
const DONE_COLOR = '#e6d9b8'

const readPref = (key: string, fallback: string) => {
  try {
    return localStorage.getItem(key) || fallback
  } catch {
    return fallback
  }
}
const writePref = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* not remembered */
  }
}

function MonthSwitch({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <Button size="icon" variant="outline" className="size-8" onClick={() => onChange(addMonth(month, -1))} aria-label="Month before">
        <ChevronLeft className="size-4" />
      </Button>
      <span className="min-w-32 text-center text-sm font-bold">{monthName(month)}</span>
      <Button size="icon" variant="outline" className="size-8" onClick={() => onChange(addMonth(month, 1))} aria-label="Month after">
        <ChevronRight className="size-4" />
      </Button>
    </div>
  )
}

// ---- adding a client (the CEO and admin) --------------------------------------------------

function AddClientDialog({ month, onClose }: { month: string; onClose: () => void }) {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [brandName, setBrandName] = useState('')
  const add = useWorkMutation(() => addClient({ name: name.trim(), brandName: brandName.trim() || undefined }))
  const submit = () =>
    add
      .mutateAsync(undefined)
      .then(({ client, restored }) => {
        toast.success(restored ? `${client.name} is back — removed before, its history is kept` : `${client.name} added — now set this month's plan`)
        onClose()
        navigate(`/clients/${client._id}?month=${month}&plan=1`)
      })
      .catch((err) => toast.error(errorMessage(err, 'Could not add the client')))
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a client</DialogTitle>
          <DialogDescription>Next, set the month's plan (reels, posts, stories and the team) to make its tickets.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim() && !add.isPending) submit()
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="client-name">Client name</Label>
            <Input id="client-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Acme Pvt Ltd" maxLength={120} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="client-brand">Brand name (optional)</Label>
            <Input id="client-brand" value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder="Acme" maxLength={120} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!name.trim() || add.isPending}>
              {add.isPending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              Add client
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---- the plan's people (the editor in the side panel) -----------------------------------------

const PEOPLE: { key: PlanRole; label: string; boxes: string[]; none: string }[] = [
  { key: 'contentManager', label: 'Content Manager', boxes: ['content_manager'], none: 'Nobody yet' },
  { key: 'smm', label: 'Social Media Manager', boxes: ['social_media_manager'], none: 'Nobody yet' },
  { key: 'designer', label: 'Graphic designer', boxes: ['graphic_designer'], none: 'None — the Social Media Manager makes the posts' },
  { key: 'shooter', label: 'Videographer', boxes: ['videographer', 'videographer_editor'], none: 'Nobody yet' },
  { key: 'editor', label: 'Video editor', boxes: ['editor', 'videographer_editor'], none: 'Nobody yet' },
]
type People = Record<PlanRole, Person[]>
const noPeople = (): People => ({ smm: [], designer: [], shooter: [], editor: [], contentManager: [] })

function teamPeople(meta: TicketMeta | undefined, teamId: string): People {
  const out = noPeople()
  const team = meta?.teams.find((t) => t._id === teamId)
  if (!team) return out
  for (const p of PEOPLE) {
    const seen = new Map<string, Person>()
    team.roles.filter((r) => p.boxes.includes(r.role)).forEach((r) => r.holders.forEach((h) => seen.set(h._id, { _id: h._id, name: h.name })))
    out[p.key] = [...seen.values()]
  }
  if (!out.contentManager.length) out.contentManager = team.heads.map((h) => ({ _id: h._id, name: h.name }))
  return out
}

function planPeople(plan: MonthPlan | null | undefined): People {
  const out = noPeople()
  if (!plan) return out
  for (const p of PEOPLE) {
    const one = plan[p.key]
    out[p.key] = plan.people?.[p.key]?.length ? plan.people[p.key] : one ? [one] : []
  }
  return out
}

function PeopleField({ label, none, people, choices, editable, onChange }: { label: string; none: string; people: Person[]; choices: PickPerson[]; editable: boolean; onChange: (next: Person[]) => void }) {
  const left = choices.filter((c) => !people.some((p) => p._id === c._id))
  const add = (id: string) => {
    const c = choices.find((x) => x._id === id)
    if (c && !people.some((p) => p._id === id)) onChange([...people, { _id: c._id, name: c.name }])
  }
  return (
    <div className="grid content-start gap-1.5">
      <div>
        <Label>{label}</Label>
        {people.length > 1 && <p className="text-[11px] text-muted-foreground">{people.length} people — tickets shared in turn</p>}
      </div>
      <div className="flex min-h-7 flex-wrap items-center gap-1.5">
        {people.length === 0 && <span className="text-xs text-muted-foreground">{none}</span>}
        {people.map((p) => (
          <span key={p._id} className="inline-flex max-w-full items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold">
            <span className="truncate">{p.name || 'Unknown'}</span>
            {editable && (
              <button type="button" aria-label={`Remove ${p.name || 'this person'}`} className="shrink-0 rounded-full text-muted-foreground hover:text-foreground" onClick={() => onChange(people.filter((x) => x._id !== p._id))}>
                <X className="size-3" />
              </button>
            )}
          </span>
        ))}
      </div>
      {editable && left.length > 0 && <PersonPicker key={people.map((p) => p._id).join()} people={left} value="" onChange={add} placeholder="Add someone" />}
    </div>
  )
}

function PlanSheet({ clientId, month, data, open, onOpenChange }: { clientId: string; month: string; data: ClientMonthDetail; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { data: meta } = useTicketMeta()
  const [counts, setCounts] = useState<Counts>({ reels: 0, posts: 0, stories: 0, festiveStories: 0 })
  const [team, setTeam] = useState('')
  const [people, setPeople] = useState<People>(noPeople)
  useEffect(() => {
    if (!open) return
    setCounts(data.plan?.counts || { reels: 0, posts: 0, stories: 0, festiveStories: 0 })
    setTeam(data.plan?.team || '')
    setPeople(planPeople(data.plan))
  }, [open, data])
  const choices = useMemo(() => pickablePeople(meta, team), [meta, team])
  const editable = Boolean(data.canPlan)
  const save = useWorkMutation(() =>
    saveClientMonth(clientId, month, { counts, team: team || null, people: Object.fromEntries(PEOPLE.map((p) => [p.key, people[p.key].map((x) => x._id)])) })
  )
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="max-w-[520px]">
        <div className="grid gap-5 p-5 sm:p-6">
          <div className="pr-8">
            <SheetTitle className="text-lg font-extrabold">{data.client.name} — {data.monthLabel}</SheetTitle>
            <SheetDescription className="text-sm text-muted-foreground">
              {data.plan?.carried
                ? `Same plan as ${monthName(data.plan.fromMonth)} — it carries on every month until you change it.`
                : data.plan?.isSuggestion
                  ? `No plan for ${data.monthLabel} — showing ${monthName(data.plan.fromMonth)}'s to start from.`
                  : data.plan
                    ? `The plan for ${data.monthLabel} — it carries on to the next months until you change it.`
                    : `No plan for ${data.monthLabel} yet.`}
            </SheetDescription>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {data.types.map((t) => (
              <div key={t.key} className="grid gap-1.5">
                <Label className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full" style={{ background: TYPE_COLOR[t.key] }} />
                  {t.plural}
                </Label>
                <Input type="number" min={0} max={200} value={counts[t.key]} disabled={!editable} onChange={(e) => setCounts((c) => ({ ...c, [t.key]: Math.max(0, parseInt(e.target.value || '0', 10)) }))} />
              </div>
            ))}
          </div>
          <div className="grid gap-1.5">
            <Label>Team</Label>
            <Select
              value={team || undefined}
              onValueChange={(id) => {
                setTeam(id)
                setPeople(teamPeople(meta, id))
              }}
              disabled={!editable}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Choose the team" />
              </SelectTrigger>
              <SelectContent>
                {meta?.teams.map((t) => (
                  <SelectItem key={t._id} value={t._id}>
                    {t.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground">Choosing the team fills in its people below — add or remove anyone.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {PEOPLE.map((p) => (
              <PeopleField key={p.key} label={p.label} none={p.none} people={people[p.key]} choices={choices} editable={editable && Boolean(team)} onChange={(next) => setPeople((x) => ({ ...x, [p.key]: next }))} />
            ))}
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            The plan stays the same every month until you change it. With more than one person in a role, the tickets are shared between them in turn. Tickets are made locked, due at the month's end until someone starts the work. Lowering a number takes off tickets nobody has worked on yet (locked ones first).
          </p>
          {editable && (
            <Button
              className="justify-self-end"
              disabled={save.isPending || !team}
              onClick={() =>
                save
                  .mutateAsync(undefined)
                  .then((r) => {
                    const made = r.result?.created || 0
                    const removed = r.result?.removed || 0
                    toast.success(made || removed ? `Saved — ${made} ticket${made === 1 ? '' : 's'} made${removed ? `, ${removed} taken off` : ''}` : 'Saved')
                    onOpenChange(false)
                  })
                  .catch((err) => toast.error(errorMessage(err, 'Could not save the plan')))
              }
            >
              {save.isPending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              Save and make the tickets
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

// ---- starting several at once ---------------------------------------------------------------

type StartMode = 'spread' | 'same' | 'each'
const pad = (n: number) => String(n).padStart(2, '0')
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const at1830 = (key: string) => new Date(`${key}T18:30:00`)
const skipSunday = (d: Date) => {
  if (d.getDay() === 0) d.setDate(d.getDate() + 1)
  return d
}
const short = (d: Date) => d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })

function StartDialog({ tickets, month, plan, open, onOpenChange, onDone }: { tickets: MonthTicket[]; month: string; plan: MonthPlan | null; open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void }) {
  const today = new Date()
  const [y, m] = month.split('-').map(Number)
  const monthEnd = new Date(y, m, 0)
  const monthStart = new Date(y, m - 1, 1)
  const firstDay = today > monthStart ? today : monthStart
  const [mode, setMode] = useState<StartMode>('spread')
  const [from, setFrom] = useState(dayKey(firstDay > monthEnd ? today : firstDay))
  const [to, setTo] = useState(dayKey(monthEnd < today ? plusDaysDate(today, 7) : monthEnd))
  const [same, setSame] = useState(`${dayKey(plusDaysDate(today, 7))}T18:30`)
  const [each, setEach] = useState<Record<string, string>>({})
  const ordered = useMemo(() => [...tickets].sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || a.index - b.index), [tickets])

  const spread = useMemo(() => {
    const a = at1830(from)
    const b = at1830(to)
    const n = ordered.length
    const span = Number.isNaN(b.getTime()) || Number.isNaN(a.getTime()) ? 0 : Math.max(0, Math.round((b.getTime() - a.getTime()) / 86_400_000))
    return ordered.map((_, i) => skipSunday(new Date(a.getTime() + Math.round(n === 1 ? 0 : (i * span) / (n - 1)) * 86_400_000)))
  }, [ordered, from, to])
  const dueFor = (t: MonthTicket, i: number): Date => {
    if (mode === 'same') return new Date(same)
    if (mode === 'each') return at1830(each[t._id] || dayKey(spread[i]))
    return spread[i]
  }
  const firstPerson = (type: ContentType) => {
    const first = (r: PlanRole) => plan?.people?.[r]?.[0]?.name || plan?.[r]?.name || ''
    if (type === 'reels') return first('contentManager') ? `${first('contentManager')} for the topic` : 'its Content Manager'
    if (type === 'posts') return first('designer') || first('smm') ? `${first('designer') || first('smm')} for the design` : 'its designer'
    return first('smm') ? `${first('smm')} to make it` : 'its Social Media Manager'
  }
  const start = useTicketMutation(() => startTicketsReport({ items: ordered.map((t, i) => ({ id: t._id, dueAt: dueFor(t, i).toISOString() })) }))
  const bad = ordered.some((t, i) => Number.isNaN(dueFor(t, i).getTime()))
  const kinds = [...new Set(ordered.map((t) => t.type))]
  const noun = kinds.length === 1 ? (ordered.length === 1 ? TYPE_SHORT[kinds[0]].toLowerCase() : `${TYPE_SHORT[kinds[0]].toLowerCase()}s`.replace('storys', 'stories')) : 'tickets'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            Start {ordered.length} {noun}
          </DialogTitle>
          <DialogDescription>They unlock, take their colour and go to their first person. Time starts counting now.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div role="radiogroup" aria-label="Due dates" className="inline-flex flex-wrap gap-0.5 justify-self-start rounded-xl bg-secondary/70 p-0.5">
            {(
              [
                ['spread', 'Spread over the month'],
                ['same', 'Same date'],
                ['each', 'One by one'],
              ] as [StartMode, string][]
            ).map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)} className={cn('rounded-[10px] px-3 py-1.5 text-xs font-bold transition', mode === k ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                {label}
              </button>
            ))}
          </div>
          {mode === 'spread' && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <label className="inline-flex items-center gap-2">
                From
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 rounded-lg border border-border bg-background px-2" />
              </label>
              <label className="inline-flex items-center gap-2">
                to
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 rounded-lg border border-border bg-background px-2" />
              </label>
              <span className="text-xs text-muted-foreground">each at 6:30 pm, Sundays moved to Monday</span>
            </div>
          )}
          {mode === 'same' && <DateTimePicker value={same} onChange={setSame} />}
          <ul className="grid max-h-72 gap-0.5 overflow-y-auto rounded-xl border border-border p-1">
            {ordered.map((t, i) => {
              const d = dueFor(t, i)
              return (
                <li key={t._id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-2.5 py-1.5 text-sm">
                  <span className="size-2.5 rounded-sm" style={{ background: TYPE_COLOR[t.type] }} />
                  <span className="min-w-20 font-semibold">
                    {TYPE_SHORT[t.type]} {t.index}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">to {firstPerson(t.type)}</span>
                  {mode === 'each' ? (
                    <input type="date" aria-label={`Due date for ${TYPE_SHORT[t.type]} ${t.index}`} value={each[t._id] || dayKey(spread[i])} onChange={(e) => setEach((x) => ({ ...x, [t._id]: e.target.value }))} className="h-8 rounded-lg border border-border bg-background px-2 text-xs" />
                  ) : (
                    <span className="text-xs font-semibold">{Number.isNaN(d.getTime()) ? '—' : mode === 'same' ? fmtDateTime(d.toISOString()) : `${short(d)}, 6:30 pm`}</span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={start.isPending || bad || !ordered.length}
            onClick={() =>
              start
                .mutateAsync(undefined)
                .then((r) => {
                  toast.success(`${r.tickets.length} started`)
                  if (r.skipped.length) toast.warning(`${r.skipped.length} not started — ${r.skipped[0].reason}`)
                  onDone()
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not start them')))
            }
          >
            {start.isPending ? <Loader2 className="size-4 animate-spin" /> : <Unlock className="size-4" />}
            Start {ordered.length}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
function plusDaysDate(d: Date, n: number) {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}

// ---- the tiles ------------------------------------------------------------------------------

const isLate = (t: MonthTicket) => t.status === 'open' && !t.locked && new Date(t.dueAt) < new Date()
const tileColor = (t: MonthTicket) => (t.removed ? '#e5e2da' : t.locked ? fade(t.color || TYPE_COLOR[t.type], 0.55) : t.status === 'completed' ? DONE_COLOR : t.color)
const tileStatus = (t: MonthTicket) => (t.removed ? 'Taken off' : t.locked ? 'Locked' : t.status === 'completed' ? 'Done' : t.status === 'rejected' ? 'Rejected' : t.stageLabel)
const tileTitle = (t: MonthTicket) => `${t.code} · ${t.title} — ${tileStatus(t)}${t.locked ? '' : ` · due ${fmtDate(t.dueAt)}`}${isLate(t) ? ' · late' : ''}`

function Tile({ t, picked, onClick, small = false }: { t: MonthTicket; picked: boolean; onClick: () => void; small?: boolean }) {
  const bg = tileColor(t)
  const ink = inkOn(bg)
  const late = isLate(t)
  return (
    <button
      type="button"
      onClick={onClick}
      title={tileTitle(t)}
      aria-label={`${TYPE_SHORT[t.type]} ${t.index}, ${tileStatus(t)}${late ? ', late' : ''}${picked ? ', selected' : ''}`}
      aria-pressed={picked}
      className={cn(
        'relative rounded-xl text-left transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        small ? 'grid h-11 place-items-center text-[13px] font-extrabold' : 'flex h-[64px] w-[112px] flex-col justify-between px-2.5 py-2',
        t.removed && 'line-through opacity-60',
        picked && 'ring-[3px] ring-primary ring-offset-2 ring-offset-card'
      )}
      style={{ background: bg, color: ink, boxShadow: t.locked ? 'inset 0 0 0 1px rgba(0,0,0,0.06)' : undefined }}
    >
      {small ? (
        <span>{t.index}</span>
      ) : (
        <>
          <span className="flex items-center justify-between gap-1 text-[13px] font-extrabold">
            {TYPE_SHORT[t.type]} {t.index}
            {t.locked ? <Lock className="size-3.5" /> : t.status === 'completed' ? <Check className="size-3.5" /> : t.parkedIn ? <PauseCircle className="size-3.5" /> : null}
          </span>
          <span className="truncate text-[11px] font-semibold">{tileStatus(t)}</span>
        </>
      )}
      {small && t.locked && <Lock className="absolute right-1 bottom-1 size-2.5 opacity-70" />}
      {late && <span className="absolute -top-1.5 -right-1.5 size-3 rounded-full border-2 border-foreground bg-[#e6ff00]" aria-hidden />}
      {t.extra && <span className="absolute right-2 -bottom-2 rounded-full bg-primary px-1.5 text-[9px] font-extrabold uppercase tracking-wide text-white">Extra</span>}
      {t.carriedOver && <History className="absolute -top-1.5 -left-1.5 size-3.5 rounded-full bg-amber-100 text-amber-700" aria-hidden />}
      {picked && (
        <span className="absolute -top-2 -left-2 grid size-5 place-items-center rounded-full bg-primary text-white shadow-sm" aria-hidden>
          <Check className="size-3" />
        </span>
      )}
    </button>
  )
}

const ring = (pct: number) => {
  const c = 2 * Math.PI * 15
  return `${(pct * c).toFixed(1)} ${c.toFixed(1)}`
}

function ClientRail({ cards, current, month, q, setQ, sort, setSort, canAdd, onAdd, className }: { cards: ClientCard[]; current?: string; month: string; q: string; setQ: (v: string) => void; sort: string; setSort: (v: string) => void; canAdd: boolean; onAdd: () => void; className?: string }) {
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase()
    const list = cards
      .filter((c) => !term || c.client.name.toLowerCase().includes(term))
      .map((c) => {
        const p = Object.values(c.progress)
        const committed = p.reduce((a, x) => a + Math.max(x.committed, x.made), 0)
        const done = p.reduce((a, x) => a + x.done, 0)
        const toStart = p.reduce((a, x) => a + x.toStart, 0)
        return { c, committed, done, toStart, attention: toStart + c.carriedOver * 3 }
      })
    return list.sort((a, b) =>
      sort === 'az' ? a.c.client.name.localeCompare(b.c.client.name) : Number(a.c.client.workPaused) - Number(b.c.client.workPaused) || b.attention - a.attention || a.c.client.name.localeCompare(b.c.client.name)
    )
  }, [cards, q, sort])
  return (
    <aside aria-label="Clients" className={cn('min-w-0 flex-col gap-2 self-start overflow-hidden rounded-2xl border border-border bg-card p-2.5 lg:sticky lg:top-20 lg:max-h-[calc(100vh-7rem)]', className)}>
      <div className="flex items-center gap-2">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search clients" aria-label="Search clients" className="h-9 pl-8" />
        </label>
        {canAdd && (
          <Button size="icon" className="size-9" onClick={onAdd} aria-label="Add a client" title="Add a client">
            <Plus className="size-4" />
          </Button>
        )}
      </div>
      <div className="flex items-center justify-between px-1.5 text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
        <span>{sort === 'az' ? 'A to Z' : 'Needs attention first'}</span>
        <button type="button" className="font-semibold tracking-normal normal-case text-primary hover:underline" onClick={() => setSort(sort === 'az' ? 'attention' : 'az')}>
          {sort === 'az' ? 'Sort by attention' : 'Sort A–Z'}
        </button>
      </div>
      <nav className="-mx-1 grid min-h-0 gap-0.5 overflow-y-auto px-1">
        {rows.length === 0 && <p className="px-2 py-4 text-center text-xs text-muted-foreground">No clients{q ? ' match' : ''}.</p>}
        {rows.map(({ c, committed, done, toStart }) => {
          const pct = committed ? done / committed : 0
          const on = c.client._id === current
          const smms = (c.smms?.length ? c.smms : c.smm ? [c.smm] : []).map((p) => p.name).filter(Boolean)
          return (
            <Link
              key={c.client._id}
              to={`/clients/${c.client._id}?month=${month}`}
              aria-current={on ? 'page' : undefined}
              className={cn('flex min-w-0 items-center gap-3 rounded-xl p-2.5 transition', on ? 'bg-primary/8 ring-1 ring-primary/25' : 'hover:bg-secondary/60', c.client.workPaused && 'opacity-60')}
            >
              <svg viewBox="0 0 40 40" className="size-9 shrink-0" role="img" aria-label={`${Math.round(pct * 100)}% done`}>
                <circle cx="20" cy="20" r="15" fill="none" stroke="currentColor" strokeOpacity="0.1" strokeWidth="5" />
                <circle cx="20" cy="20" r="15" fill="none" stroke={pct >= 1 ? '#16a34a' : 'var(--primary)'} strokeWidth="5" strokeLinecap="round" strokeDasharray={ring(pct)} transform="rotate(-90 20 20)" />
              </svg>
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex min-w-0 items-baseline justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-bold">{c.client.name}</span>
                  <span className="shrink-0 text-[11px] font-bold text-muted-foreground">{c.planned ? `${done}/${committed}` : ''}</span>
                </span>
                <span className="truncate text-[11px] text-muted-foreground">{[c.team?.title, smms.join(', ')].filter(Boolean).join(' · ') || (c.planned ? '' : 'No plan this month')}</span>
                <span className="flex flex-wrap gap-1">
                  {toStart > 0 && <span className="rounded-full bg-secondary px-1.5 text-[10px] font-bold text-foreground/75">{toStart} to start</span>}
                  {c.carriedOver > 0 && <span className="rounded-full bg-amber-500/12 px-1.5 text-[10px] font-bold text-amber-800">{c.carriedOver} carried over</span>}
                  {c.client.workPaused && <span className="rounded-full bg-secondary px-1.5 text-[10px] font-bold text-foreground/75">Paused</span>}
                </span>
              </span>
            </Link>
          )
        })}
      </nav>
    </aside>
  )
}

// ---- the page --------------------------------------------------------------------------------

// Clients: the list on the left, the chosen client's month on the right as
// small tiles — one per ticket, in its step's colour. Tap a tile to open it
// (‹ › walk through the rest); select tiles to start many at once.
function ClientWorkspace() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const month = params.get('month') || monthKeyOf()
  const { data: meta } = useTicketMeta()
  const cards = useClientCards(month)
  const detail = useClientMonth(id, month)
  const [q, setQ] = useState('')
  const [sort, setSortState] = useState(() => readPref('tm.clients.sort', 'attention'))
  const setSort = (v: string) => {
    setSortState(v)
    writePref('tm.clients.sort', v)
  }
  const [adding, setAdding] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [drawer, setDrawer] = useState<string | null>(null)
  const [startIds, setStartIds] = useState<string[] | null>(null)
  const planOpen = params.get('plan') === '1'
  const setPlanOpen = (v: boolean) => {
    const next = new URLSearchParams(params)
    if (v) next.set('plan', '1')
    else next.delete('plan')
    setParams(next, { replace: true })
  }

  // No client chosen, on a wide screen: open the one needing attention most.
  useEffect(() => {
    if (id || !cards.data?.cards.length || !window.matchMedia('(min-width: 1024px)').matches) return
    const first = [...cards.data.cards].sort((a, b) => {
      const s = (c: ClientCard) => Object.values(c.progress).reduce((x, p) => x + p.toStart, 0) + c.carriedOver * 3
      return Number(a.client.workPaused) - Number(b.client.workPaused) || s(b) - s(a)
    })[0]
    navigate(`/clients/${first.client._id}?month=${month}`, { replace: true })
  }, [id, cards.data, month, navigate])
  // A different client or month: nothing stays selected.
  useEffect(() => {
    setPicked(new Set())
    setSelecting(false)
    setDrawer(null)
  }, [id, month])

  const data = detail.data
  const plan = data?.plan || null
  const ownPlan = Boolean(plan && !plan.isSuggestion && !plan.carried)
  const tickets = useMemo(() => data?.tickets || [], [data])
  const order = useMemo(
    () => [...TYPES.flatMap((k) => tickets.filter((t) => t.type === k).sort((a, b) => a.index - b.index)), ...(data?.carriedOver || [])],
    [tickets, data]
  )
  const card = cards.data?.cards.find((c) => c.client._id === id)
  const manages = Boolean(meta && (meta.me.seesEveryone || meta.me.isTeamLead || (plan?.team && meta.me.cmOf?.includes(plan.team))))
  const pickedList = order.filter((t) => picked.has(t._id))
  const pickedLocked = pickedList.filter((t) => t.locked && !t.removed && t.status === 'open')
  const drawerIdx = drawer ? order.findIndex((t) => t._id === drawer) : -1
  const extra = useWorkMutation((type: ContentType) => addExtraTicket(id!, month, type))
  const pause = useWorkMutation((v: boolean) => setClientPaused(id!, v))
  const totalMinutes = data?.canSeeTime ? tickets.reduce((a, t) => a + (t.minutes || 0), 0) : 0
  const go = (m: string) => navigate(id ? `/clients/${id}?month=${m}` : `/clients?month=${m}`, { replace: true })

  const tap = (t: MonthTicket) => {
    if (!selecting) return setDrawer(t._id)
    setPicked((s) => {
      const n = new Set(s)
      if (n.has(t._id)) n.delete(t._id)
      else n.add(t._id)
      return n
    })
  }
  const pickLocked = (type: ContentType) => {
    setSelecting(true)
    setPicked((s) => new Set([...s, ...tickets.filter((t) => t.type === type && t.locked && !t.removed && t.status === 'open').map((t) => t._id)]))
  }

  // The stories as the month's days — Monday first.
  const firstWeekday = (() => {
    const [yy, mm] = month.split('-').map(Number)
    return (new Date(yy, mm - 1, 1).getDay() + 6) % 7
  })()

  return (
    <>
      <TicketNav />
      <main className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-start gap-4">
          <ClientRail
            cards={cards.data?.cards || []}
            current={id}
            month={month}
            q={q}
            setQ={setQ}
            sort={sort}
            setSort={setSort}
            canAdd={Boolean(cards.data?.canAddClient)}
            onAdd={() => setAdding(true)}
            className={cn('w-full lg:w-72 lg:shrink-0', id ? 'hidden lg:flex' : 'flex')}
          />

          <section className={cn('min-w-0 flex-1 basis-[560px] gap-4', id ? 'grid' : 'hidden lg:grid')}>
            {!id ? (
              cards.isLoading ? (
                <Skeleton className="h-72 rounded-2xl" />
              ) : (
                <p className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">
                  {cards.data?.cards.length ? 'Choose a client.' : `No clients yet.${cards.data?.canAddClient ? ' Add one to plan its month and make its tickets.' : ''}`}
                </p>
              )
            ) : detail.isLoading || !data ? (
              <Skeleton className="h-72 rounded-2xl" />
            ) : (
              <>
                <Link to={`/clients?month=${month}`} className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground lg:hidden">
                  <ArrowLeft className="size-3.5" />
                  All clients
                </Link>

                {/* the client and its plan, in one band */}
                <div className="grid gap-3 rounded-2xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <h1 className="text-2xl font-black tracking-tight">{data.client.name}</h1>
                    {data.client.workPaused && <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold text-foreground/75">Next months paused</span>}
                    <span className="flex-1" />
                    <MonthSwitch month={month} onChange={go} />
                    {data.canPlan && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => setPlanOpen(true)}>
                          <Settings2 className="size-4" />
                          {plan ? 'Edit plan' : 'Set the plan'}
                        </Button>
                        <Button size="sm" variant="outline" disabled={pause.isPending} onClick={() => pause.mutateAsync(!data.client.workPaused).then(() => toast.success(data.client.workPaused ? 'Resumed' : 'Paused'))}>
                          {data.client.workPaused ? <PlayCircle className="size-4" /> : <PauseCircle className="size-4" />}
                          {data.client.workPaused ? 'Resume' : 'Pause'}
                        </Button>
                      </>
                    )}
                  </div>
                  {plan ? (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {data.types
                        .filter((t) => plan.counts[t.key])
                        .map((t) => (
                          <span key={t.key} className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 font-semibold">
                            <span className="size-2 rounded-full" style={{ background: TYPE_COLOR[t.key] }} />
                            {plan.counts[t.key]} {(plan.counts[t.key] === 1 ? t.label : t.plural).toLowerCase()}
                          </span>
                        ))}
                      {plan.teamName && <span className="rounded-full bg-secondary px-2.5 py-1 font-semibold">{plan.teamName}</span>}
                      {!ownPlan && <span className="text-muted-foreground">{plan.carried ? `· same plan as ${monthName(plan.fromMonth)}` : `· ${monthName(plan.fromMonth)}'s plan, not saved for this month`}</span>}
                      {totalMinutes > 0 && <span className="text-muted-foreground">· {hm(totalMinutes)} logged</span>}
                      {card?.revenue && (
                        <span className="text-muted-foreground">
                          · {rupees(card.revenue.amount)} {card.revenue.source === 'invoice' ? 'invoiced' : 'fee'}
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No plan for {data.monthLabel} yet.{data.canPlan ? ' Set it to make its tickets.' : ''}</p>
                  )}
                  {plan && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                      {PEOPLE.map((p) => {
                        const ppl = planPeople(plan)[p.key]
                        if (!ppl.length) return null
                        return (
                          <span key={p.key}>
                            <span className="font-semibold">{ppl.map((x) => x.name).join(', ')}</span> <span className="text-muted-foreground">{p.label}</span>
                          </span>
                        )
                      })}
                    </div>
                  )}
                </div>

                {/* selecting, and what the colours mean */}
                {tickets.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {manages && (
                      <Button
                        size="sm"
                        variant={selecting ? 'secondary' : 'outline'}
                        aria-pressed={selecting}
                        onClick={() => {
                          setSelecting(!selecting)
                          if (selecting) setPicked(new Set())
                        }}
                      >
                        <CheckSquare className="size-4" />
                        {selecting ? 'Done selecting' : 'Select'}
                      </Button>
                    )}
                    <span className="text-xs text-muted-foreground">{selecting ? 'Tap tiles to pick them, then act on all of them below.' : 'Tap a tile to open it — ‹ › go through the rest.'}</span>
                    <span className="flex-1" />
                    <span className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-3 rounded" style={{ background: fade(TYPE_COLOR.reels, 0.55) }} />
                        Locked
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-3 rounded bg-[#22c55e]" />
                        In progress (its step's colour)
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-3 rounded" style={{ background: DONE_COLOR }} />
                        Done
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="size-2.5 rounded-full border-2 border-foreground bg-[#e6ff00]" />
                        Late
                      </span>
                    </span>
                  </div>
                )}

                {data.types.map((type) => {
                  const list = tickets.filter((t) => t.type === type.key).sort((a, b) => a.index - b.index)
                  if (!list.length && !(ownPlan && data.canAddExtra && plan?.counts[type.key])) return null
                  const live = list.filter((t) => !t.removed)
                  const extras = live.filter((t) => t.extra).length
                  const committed = ownPlan ? plan!.counts[type.key] : live.length - extras
                  const locked = live.filter((t) => t.locked && t.status === 'open')
                  const story = type.key === 'stories'
                  return (
                    <section key={type.key} className="grid gap-3 rounded-2xl border border-border bg-card p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="size-2.5 rounded-full" style={{ background: TYPE_COLOR[type.key] }} />
                        <h2 className="text-sm font-extrabold">{type.plural}</h2>
                        <span className="text-xs text-muted-foreground">
                          {live.filter((t) => t.status === 'completed').length} / {committed} done{extras ? ` · ${extras} extra` : ''}
                          {locked.length ? ` · ${locked.length} to start` : ''}
                        </span>
                        <span className="flex-1" />
                        {manages && locked.length > 0 && (
                          <>
                            <Button size="sm" variant="ghost" className="h-8" onClick={() => pickLocked(type.key)}>
                              Select locked
                            </Button>
                            <Button size="sm" className="h-8" onClick={() => setStartIds(locked.map((t) => t._id))}>
                              <Unlock className="size-3.5" />
                              Start all {locked.length}
                            </Button>
                          </>
                        )}
                      </div>
                      {story ? (
                        <div className="grid max-w-md grid-cols-7 gap-1.5">
                          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
                            <span key={i} className="text-center text-[10px] font-bold text-muted-foreground">
                              {d}
                            </span>
                          ))}
                          {list.length <= 31 && Array.from({ length: firstWeekday }, (_, i) => <span key={`b${i}`} />)}
                          {list.map((t) => (
                            <Tile key={t._id} t={t} small picked={picked.has(t._id)} onClick={() => tap(t)} />
                          ))}
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2.5 pb-1">
                          {list.map((t) => (
                            <Tile key={t._id} t={t} picked={picked.has(t._id)} onClick={() => tap(t)} />
                          ))}
                          {data.canAddExtra && ownPlan && (
                            <button
                              type="button"
                              aria-label={`One more ${type.label.toLowerCase()} beyond the plan`}
                              title={`One more ${type.label.toLowerCase()} beyond the plan's ${plan?.counts[type.key] ?? 0}`}
                              disabled={extra.isPending}
                              onClick={() => {
                                if (!window.confirm(`Make one more ${type.label.toLowerCase()} ticket for ${data.client.name} in ${data.monthLabel}, beyond the plan's ${plan?.counts[type.key] ?? 0}?`)) return
                                extra
                                  .mutateAsync(type.key)
                                  .then(() => toast.success(`Extra ${type.label.toLowerCase()} made`))
                                  .catch((err) => toast.error(errorMessage(err, 'Could not make the ticket')))
                              }}
                              className="grid h-[64px] w-16 place-items-center rounded-xl border-2 border-dashed border-border text-muted-foreground transition hover:border-primary/40 hover:text-primary"
                            >
                              <Plus className="size-5" />
                            </button>
                          )}
                        </div>
                      )}
                    </section>
                  )
                })}

                {tickets.length === 0 && plan && (
                  <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                    No tickets for {data.monthLabel} yet{data.canPlan ? ' — open the plan and save it to make them.' : '.'}
                  </p>
                )}

                {(data.carriedOver || []).length > 0 && (
                  <section className="grid gap-3 rounded-2xl border border-amber-500/30 bg-card p-4">
                    <div className="flex items-center gap-2">
                      <History className="size-4 text-amber-700" />
                      <h2 className="text-sm font-extrabold text-amber-800">From earlier months</h2>
                      <span className="text-xs text-muted-foreground">still open, counted against the month they were for</span>
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                      {data.carriedOver.map((t) => (
                        <Tile key={t._id} t={t} picked={picked.has(t._id)} onClick={() => tap(t)} />
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </section>
        </div>

        {picked.size > 0 && (
          <div role="region" aria-label="Selected tiles" className="sticky bottom-4 z-30 mx-auto flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-2xl bg-foreground px-3 py-2 text-background shadow-xl">
            <span className="px-2 text-sm font-bold">{picked.size} selected</span>
            <Button size="sm" className="bg-background text-foreground hover:bg-background/90" disabled={!pickedLocked.length} onClick={() => setStartIds(pickedLocked.map((t) => t._id))}>
              <Unlock className="size-4" />
              Start {pickedLocked.length}…
            </Button>
            {pickedLocked.length < picked.size && <span className="text-xs text-background/70">{picked.size - pickedLocked.length} already started</span>}
            <span className="flex-1" />
            <Button size="sm" variant="ghost" className="text-background hover:bg-background/10 hover:text-background" onClick={() => setPicked(new Set())}>
              Clear
            </Button>
          </div>
        )}
      </main>

      <TicketDrawer
        id={drawer}
        onOpenChange={(v) => !v && setDrawer(null)}
        position={drawerIdx >= 0 ? `${drawerIdx + 1} of ${order.length}` : undefined}
        onPrev={drawerIdx > 0 ? () => setDrawer(order[drawerIdx - 1]._id) : undefined}
        onNext={drawerIdx >= 0 && drawerIdx < order.length - 1 ? () => setDrawer(order[drawerIdx + 1]._id) : undefined}
      />
      {startIds && data && (
        <StartDialog
          tickets={order.filter((t) => startIds.includes(t._id))}
          month={month}
          plan={plan}
          open
          onOpenChange={(v) => !v && setStartIds(null)}
          onDone={() => {
            setPicked(new Set())
            setSelecting(false)
          }}
        />
      )}
      {data && id && <PlanSheet clientId={id} month={month} data={data} open={planOpen} onOpenChange={setPlanOpen} />}
      {adding && <AddClientDialog month={month} onClose={() => setAdding(false)} />}
    </>
  )
}

export function ClientsPage() {
  return <ClientWorkspace />
}

export function ClientMonthPage() {
  return <ClientWorkspace />
}

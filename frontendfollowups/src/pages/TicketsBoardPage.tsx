import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { CalendarClock, ChevronDown, Clock3, Columns3, Grid2x2, HelpCircle, LayoutList, Loader2, Search, Ticket as TicketIcon, X } from 'lucide-react'
import { TicketNav } from '@/components/layout/TicketNav'
import { ColorGuide } from '@/components/tickets/ColorGuide'
import { RaiseTicketDialog } from '@/components/tickets/RaiseTicketDialog'
import { TicketDrawer, TicketPanel } from '@/components/tickets/TicketPanel'
import { DUE_ORDER, TicketRow, dueBucket, dueShort, isDueSoon, type View } from '@/components/tickets/TicketRow'
import { BoardView } from '@/components/tickets/BoardView'
import { PRIMARY_EVENT } from '@/components/tickets/TicketActions'
import { BatchHandOverDialog, StartManyDialog, batchable } from '@/components/tickets/BatchDialogs'
import { BulkDialog, type BulkAction } from '@/components/tickets/BulkActions'
import { QUADRANTS, QuadrantGlyph, quadrantLabel } from '@/components/tickets/Quadrant'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { editTicket, errorMessage, type CalendarTicket, type Lineup, type Quadrant, type Ticket } from '@/api/tickets.api'
import { useCalendarTickets, useTicketMeta, useTicketMutation, useTicketRows, useTicketSummary } from '@/hooks/useTickets'
import { useClientCards, usePendingHours } from '@/hooks/useWork'
import { monthKeyOf } from '@/api/work.api'
import { calendarLink } from '@/lib/stubData'
import { fade } from '@/lib/ticketFormat'
import { cn } from '@/lib/utils'

// ---- views, filters, grouping ------------------------------------------------------------

type Group = 'due' | 'client' | 'matrix' | 'step'
type DueFilter = 'any' | 'late' | 'today' | 'week'
const STATUSES = [
  { key: 'open', label: 'Open' },
  { key: 'completed', label: 'Completed' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'all', label: 'Any status' },
]
const LINEUPS: Lineup[] = ['shoot', 'editing', 'calendar', 'posting', 'hold']
const GROUPS: { key: Group; label: string }[] = [
  { key: 'due', label: 'Due date' },
  { key: 'client', label: 'Client' },
  { key: 'matrix', label: 'Matrix box' },
  { key: 'step', label: 'Step' },
]

function useWide() {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const on = () => setWide(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return wide
}

const typing = (el: EventTarget | null) => {
  const n = el as HTMLElement | null
  return Boolean(n && (n.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(n.tagName)))
}

// ---- the matrix ------------------------------------------------------------------------------

function MatrixView({ list, onOpen }: { list: Ticket[]; onOpen: (id: string) => void }) {
  const drag = useRef<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const move = useTicketMutation(({ id, quadrant }: { id: string; quadrant: Quadrant | null }) => editTicket(id, { quadrant }))
  const drop = (q: Quadrant | null) => (e: DragEvent) => {
    e.preventDefault()
    setOver(null)
    const id = drag.current
    drag.current = null
    const t = list.find((x) => x._id === id)
    if (!t || t.quadrant === q) return
    if (!t.can.edit) return toast.error(`Only whoever raised ${t.code}, its team's Content Manager, the Team Lead, the CEO or admin can move it`)
    move
      .mutateAsync({ id: t._id, quadrant: q })
      .then(() => toast.success(`${t.code} → ${quadrantLabel(q)}`))
      .catch((err) => toast.error(errorMessage(err, 'Could not move it')))
  }
  const card = (t: Ticket) => (
    <button
      key={t._id}
      type="button"
      draggable
      onDragStart={(e) => {
        drag.current = t._id
        e.dataTransfer.setData('text/plain', t._id)
      }}
      onClick={() => onOpen(t._id)}
      className="flex w-full cursor-grab items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-left transition hover:shadow-sm active:cursor-grabbing"
    >
      <span className="w-[3px] self-stretch rounded-full" style={{ background: t.locked ? fade(t.typeColor || t.color, 0.55) : t.color }} />
      <span className="shrink-0 font-mono text-[10.5px] font-bold text-muted-foreground">{t.code}</span>
      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{t.title}</span>
      {isDueSoon(t.quadrant, t.dueAt, t.status === 'open' && !t.locked) && <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 text-[10px] font-bold text-amber-800">Due soon</span>}
      <span className={cn('shrink-0 text-[11px] font-semibold', t.isOverdue && t.status === 'open' ? 'text-red-700' : 'text-muted-foreground')}>{dueShort(t)}</span>
    </button>
  )
  const zone = (key: string, q: Quadrant | null) => ({
    onDragOver: (e: DragEvent) => {
      e.preventDefault()
      if (over !== key) setOver(key)
    },
    onDragLeave: () => setOver(null),
    onDrop: drop(q),
  })
  const unsorted = list.filter((t) => !t.quadrant)
  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {QUADRANTS.map((q) => {
          const inBox = list.filter((t) => t.quadrant === q.key)
          return (
            <section key={q.key} {...zone(q.key, q.key)} className={cn('grid min-h-44 content-start gap-1.5 rounded-2xl border bg-card p-3 transition', over === q.key ? 'border-primary bg-primary/5' : 'border-border')}>
              <div className="flex items-center gap-2">
                <QuadrantGlyph q={q.key} className="size-4" />
                <h3 className="text-sm font-extrabold">{q.label}</h3>
                <span className="text-xs text-muted-foreground">{q.hint}</span>
                <span className="ml-auto text-xs font-bold text-muted-foreground">{inBox.length}</span>
              </div>
              {inBox.map(card)}
              {inBox.length === 0 && <p className="py-4 text-center text-xs text-muted-foreground">Drag tickets here</p>}
            </section>
          )
        })}
      </div>
      <section {...zone('none', null)} className={cn('flex flex-wrap items-center gap-2 rounded-2xl border-2 border-dashed p-3 transition', over === 'none' ? 'border-primary bg-primary/5' : 'border-border')}>
        <span className="text-xs font-bold text-muted-foreground">Not sorted · {unsorted.length} — drag into a box</span>
        {unsorted.map((t) => (
          <button
            key={t._id}
            type="button"
            draggable
            onDragStart={(e) => {
              drag.current = t._id
              e.dataTransfer.setData('text/plain', t._id)
            }}
            onClick={() => onOpen(t._id)}
            className="inline-flex max-w-full cursor-grab items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-semibold"
          >
            <span className="font-mono text-[10.5px] text-muted-foreground">{t.code}</span>
            <span className="truncate">{t.title}</span>
          </button>
        ))}
      </section>
    </div>
  )
}

// ---- a small dropdown menu -------------------------------------------------------------------

function Menu<T extends string>({ label, value, options, onChange, active }: { label: React.ReactNode; value: T; options: { key: T; label: string; count?: number }[]; onChange: (v: T) => void; active?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={cn('inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition', active ? 'border-primary/40 bg-primary/8 text-foreground' : 'border-border bg-card hover:bg-secondary/60')}>
          {label}
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-1">
        {options.map((o) => (
          <button
            key={o.key}
            type="button"
            onClick={() => {
              onChange(o.key)
              setOpen(false)
            }}
            className={cn('flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm font-medium hover:bg-secondary', value === o.key && 'bg-primary/8 font-semibold text-primary')}
          >
            {o.label}
            {o.count !== undefined && <span className="text-xs text-muted-foreground">{o.count}</span>}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

// ---- the page ----------------------------------------------------------------------------------

// Tickets: one list, the ticket beside it. Choose whose tickets (Needs me,
// Raised by me…), narrow them with the filters, group them by due date,
// client, box or step. J/K or ↑/↓ move, X selects, Enter opens the full ticket.
export default function TicketsBoardPage() {
  const navigate = useNavigate()
  const wide = useWide()
  const [params, setParams] = useSearchParams()
  // ?tab= is the old board's address; lineups was its name for lineup.
  const view = ((params.get('view') || params.get('tab') || 'mine').replace('lineups', 'lineup') as View)
  const status = view === 'mine' || view === 'to_start' || view === 'lineup' ? 'open' : params.get('status') || 'open'
  const lineup = (params.get('lineup') as Lineup) || undefined
  const group = (params.get('group') as Group) || 'due'
  const layout = (['board', 'matrix'].includes(params.get('layout') || '') ? params.get('layout') : 'list') as 'list' | 'board' | 'matrix'
  const box = (params.get('box') as Quadrant | 'none' | null) || undefined
  const client = params.get('client') || ''
  const kind = params.get('kind') || ''
  const dueFilter = (params.get('due') as DueFilter) || 'any'
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  useEffect(() => {
    const id = setTimeout(() => setTerm(q.trim()), 250)
    return () => clearTimeout(id)
  }, [q])
  const [sel, setSel] = useState<string | null>(params.get('t'))
  const [drawer, setDrawer] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [dlg, setDlg] = useState<null | 'handon' | 'start' | BulkAction>(null)

  const { data: meta } = useTicketMeta()
  const { data: summary } = useTicketSummary()
  const { data: pending } = usePendingHours()
  const manages = Boolean(meta && (meta.me.seesEveryone || meta.me.isTeamLead || (meta.me.cmOf?.length ?? 0) > 0))
  // A page of 50 at a time, filtered by the server; more as you scroll.
  const source = useTicketRows({
    scope: view,
    status,
    lineup,
    q: term || undefined,
    client: client || undefined,
    kind: kind || undefined,
    due: dueFilter === 'any' ? undefined : dueFilter,
    quadrant: box,
  })
  const calendar = useCalendarTickets('mine', 'open', view === 'mine')
  const all = useMemo(() => source.data?.pages.flatMap((p) => p.tickets) || [], [source.data])
  const more = Boolean(source.hasNextPage)
  const loadMore = () => {
    if (source.hasNextPage && !source.isFetchingNextPage) source.fetchNextPage()
  }
  const sentinel = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = sentinel.current
    if (!el || !more) return
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && loadMore(), { rootMargin: '400px' })
    io.observe(el)
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [more, source.isFetchingNextPage, layout])

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    next.delete('tab')
    for (const [k, v] of Object.entries(patch)) (v === null ? next.delete(k) : next.set(k, v))
    setParams(next, { replace: true })
  }

  // The server has filtered them; here they are only grouped.
  const shown = all
  const groups = useMemo(() => {
    const keyOf = (t: Ticket) => (group === 'client' ? t.clientName || t.team?.title || 'No client' : group === 'matrix' ? quadrantLabel(t.quadrant) : group === 'step' ? (t.locked ? 'Locked' : t.stageLabel) : dueBucket(t))
    const keys = [...new Set(shown.map(keyOf))]
    const order =
      group === 'due'
        ? DUE_ORDER.filter((k) => keys.includes(k))
        : group === 'matrix'
          ? [...QUADRANTS.map((x) => x.label), 'Not sorted'].filter((k) => keys.includes(k))
          : keys.sort((a, b) => a.localeCompare(b))
    return order.map((k) => ({ key: k, rows: shown.filter((t) => keyOf(t) === k).sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime()) }))
  }, [shown, group])
  const flat = useMemo(() => groups.flatMap((g) => g.rows), [groups])

  // Keep a ticket chosen on a wide screen; drop one that has left the list.
  useEffect(() => {
    if (layout !== 'list' || !wide) return
    if (!flat.length) {
      if (sel) setSel(null)
      return
    }
    if (!sel || !flat.some((t) => t._id === sel)) setSel(flat[0]._id)
  }, [flat, sel, wide, layout])
  useEffect(() => {
    setPicked(new Set())
  }, [view, status, lineup])

  const choose = (id: string) => {
    if (wide && layout === 'list') setSel(id)
    else setDrawer(id)
  }
  const idx = sel ? flat.findIndex((t) => t._id === sel) : -1
  const dIdx = drawer ? flat.findIndex((t) => t._id === drawer) : -1
  const togglePick = (id: string) =>
    setPicked((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  // J/K, ↑/↓, X, Enter — when nothing else has the keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target) || document.querySelector('[role="dialog"]') || layout !== 'list' || !flat.length) return
      const cur = wide ? idx : -1
      const go = (i: number) => {
        const t = flat[Math.max(0, Math.min(flat.length - 1, i))]
        e.preventDefault()
        if (wide) setSel(t._id)
        else setDrawer(t._id)
        document.querySelector(`[data-row="${t._id}"]`)?.scrollIntoView({ block: 'nearest' })
      }
      if ((e.key === 'j' || e.key === 'ArrowDown') && cur >= flat.length - 1 && more) {
        e.preventDefault()
        loadMore()
      } else if (e.key === 'j' || e.key === 'ArrowDown') go(cur + 1)
      else if (e.key === 'k' || e.key === 'ArrowUp') go(cur - 1)
      else if (e.key === 'x' && sel) {
        e.preventDefault()
        togglePick(sel)
      } else if (e.key === 'a' && sel && wide) {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent(PRIMARY_EVENT, { detail: sel }))
      } else if (e.key === 'Enter' && sel && wide) {
        e.preventDefault()
        navigate(`/tickets/${sel}`)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [flat, idx, sel, wide, layout, navigate, more])

  const pickedTickets = flat.filter((t) => picked.has(t._id))
  const lockedPicked = pickedTickets.filter((t) => t.locked && t.can.start)
  const allBatchable = pickedTickets.length > 0 && pickedTickets.every(batchable)
  // Every client and team to filter by (not just those on this page).
  const cards = useClientCards(monthKeyOf())
  const clients = useMemo(() => [...new Set([...(cards.data?.cards || []).map((c) => c.client.name), ...(meta?.teams || []).map((t) => t.title)].filter(Boolean))].sort((a, b) => a.localeCompare(b)), [cards.data, meta])
  const kinds = useMemo(() => [...new Set((meta?.pipelines || []).map((p) => p.name))], [meta])
  const cal: CalendarTicket[] = view === 'mine' ? calendar.data || [] : []

  const views: { key: View; label: string; count?: number }[] = [
    { key: 'mine', label: 'Needs me', count: summary ? summary.waitingCount : undefined },
    { key: 'raised', label: 'Raised by me', count: summary?.raisedOpen },
    ...(meta?.me.hasTeam || meta?.me.seesEveryone ? [{ key: 'team' as View, label: 'My team' }] : []),
    ...(meta?.me.seesEveryone ? [{ key: 'all' as View, label: 'Everyone' }] : []),
    ...(manages ? [{ key: 'to_start' as View, label: 'Locked — to start', count: summary?.toStart }] : []),
    { key: 'lineup', label: 'Waiting in a lineup' },
  ]
  const viewLabel = views.find((v) => v.key === view)?.label || 'Needs me'
  const empty: Record<View, string> = {
    mine: 'Nothing is waiting on you. When a ticket reaches your step, it lands here.',
    raised: "You haven't raised any tickets that match.",
    team: 'No tickets for the people below you right now.',
    all: 'No tickets match.',
    to_start: 'Nothing to start. Tickets made from a client’s plan wait here, locked, until someone presses Start work.',
    lineup: 'Nothing waiting in a lineup.',
  }
  const filtersOn = Boolean(client || kind || dueFilter !== 'any' || q || box)

  return (
    <>
      <TicketNav />
      <main className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        {/* the view, the filters, the layout */}
        <div className="flex flex-wrap items-center gap-2">
          <Menu
            label={
              <span className="inline-flex items-center gap-2 text-sm font-bold">
                {viewLabel}
                {views.find((v) => v.key === view)?.count ? <span className="rounded-full bg-primary px-1.5 text-[10px] font-extrabold text-white">{views.find((v) => v.key === view)?.count}</span> : null}
              </span>
            }
            value={view}
            options={views}
            onChange={(v) => set({ view: v, status: null, lineup: null, t: null })}
            active
          />
          {(view === 'raised' || view === 'team' || view === 'all') && (
            <Menu label={STATUSES.find((s) => s.key === status)?.label} value={status} options={STATUSES} onChange={(v) => set({ status: v === 'open' ? null : v })} active={status !== 'open'} />
          )}
          {view === 'lineup' && (
            <Menu
              label={lineup ? meta?.lineups?.[lineup]?.label || lineup : 'Every lineup'}
              value={lineup || 'any'}
              options={[{ key: 'any', label: 'Every lineup' }, ...LINEUPS.map((l) => ({ key: l, label: meta?.lineups?.[l]?.label || l }))]}
              onChange={(v) => set({ lineup: v === 'any' ? null : v })}
              active={Boolean(lineup)}
            />
          )}
          <span className="mx-0.5 hidden h-5 w-px bg-border sm:block" />
          <Menu
            label={client === '__none' ? 'No client' : client || 'Client'}
            value={client || 'any'}
            options={[{ key: 'any', label: 'Every client' }, { key: '__none', label: 'No client or team' }, ...clients.map((c) => ({ key: c, label: c }))]}
            onChange={(v) => set({ client: v === 'any' ? null : v })}
            active={Boolean(client)}
          />
          <Menu label={kind || 'Kind'} value={kind || 'any'} options={[{ key: 'any', label: 'Every kind' }, ...kinds.map((k) => ({ key: k, label: k }))]} onChange={(v) => set({ kind: v === 'any' ? null : v })} active={Boolean(kind)} />
          <Menu
            label={box ? (box === 'none' ? 'Not sorted' : quadrantLabel(box)) : 'Box'}
            value={box || 'any'}
            options={[{ key: 'any', label: 'Every box' }, ...QUADRANTS.map((x) => ({ key: x.key, label: x.label })), { key: 'none', label: 'Not sorted' }]}
            onChange={(v) => set({ box: v === 'any' ? null : v })}
            active={Boolean(box)}
          />
          <Menu
            label={{ any: 'Due', late: 'Overdue', today: 'Due today', week: 'Due this week' }[dueFilter]}
            value={dueFilter}
            options={[
              { key: 'any' as DueFilter, label: 'Any due date' },
              { key: 'late' as DueFilter, label: 'Overdue' },
              { key: 'today' as DueFilter, label: 'Due today (or late)' },
              { key: 'week' as DueFilter, label: 'Due this week' },
            ]}
            onChange={(v) => set({ due: v === 'any' ? null : v })}
            active={dueFilter !== 'any'}
          />
          <label className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search title, client or TKT-…" aria-label="Search tickets" className="h-8 w-56 rounded-full pl-8 text-[13px]" />
          </label>
          {filtersOn && (
            <button type="button" onClick={() => (setQ(''), set({ client: null, kind: null, due: null, box: null }))} className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
              <X className="size-3.5" />
              Clear
            </button>
          )}
          <span className="flex-1" />
          {layout === 'list' && <Menu label={<span><span className="font-normal text-muted-foreground">Group </span>{GROUPS.find((g) => g.key === group)?.label}</span>} value={group} options={GROUPS} onChange={(v) => set({ group: v === 'due' ? null : v })} />}
          <div role="group" aria-label="Layout" className="inline-flex rounded-xl bg-secondary/70 p-0.5">
            {(
              [
                ['list', 'List', LayoutList],
                ['board', 'Board', Columns3],
                ['matrix', 'Matrix', Grid2x2],
              ] as const
            ).map(([k, label, Icon]) => (
              <button key={k} type="button" aria-pressed={layout === k} onClick={() => set({ layout: k === 'list' ? null : k })} className={cn('inline-flex h-7 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-bold transition', layout === k ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                <Icon className="size-3.5" />
                {label}
              </button>
            ))}
          </div>
          {meta && (
            <Popover>
              <PopoverTrigger asChild>
                <Button size="icon" variant="ghost" className="size-8 rounded-full" aria-label="What the colours mean">
                  <HelpCircle className="size-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="max-h-[70vh] w-[min(92vw,720px)] overflow-y-auto p-0">
                <ColorGuide meta={meta} startOpen />
                <p className="border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">Keys: J / K or ↑ / ↓ move · A does its main action · X selects · Enter opens · C new ticket · Ctrl K jump</p>
              </PopoverContent>
            </Popover>
          )}
        </div>

        {pending && pending.length > 0 && (
          <Link to="/time" className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm ring-1 ring-amber-500/25 transition hover:bg-amber-500/15">
            <Clock3 className="size-4 text-amber-600" />
            <span className="min-w-0 flex-1">
              <b>
                {pending.length} step{pending.length === 1 ? '' : 's'} of yours {pending.length === 1 ? 'was' : 'were'} handed on by someone else
              </b>{' '}
              — confirm the hours. Left alone, they stand as estimated after three days.
            </span>
            <span className="font-bold text-amber-700">Confirm →</span>
          </Link>
        )}

        {source.isLoading ? (
          <div className="grid gap-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-14 rounded-xl" />
            ))}
          </div>
        ) : layout === 'board' ? (
          <BoardView list={shown} showDone={status !== 'open'} onOpen={(id) => setDrawer(id)} />
        ) : layout === 'matrix' ? (
          <MatrixView list={shown} onOpen={(id) => setDrawer(id)} />
        ) : (
          <div className="flex items-start gap-4">
            <section aria-label="Tickets" className={cn('min-w-0 flex-1 lg:max-w-[560px]')}>
              {flat.length === 0 && cal.length === 0 ? (
                <div className="grid place-items-center gap-3 rounded-2xl border-2 border-dashed border-border px-6 py-14 text-center">
                  <TicketIcon className="size-9 -rotate-12 text-muted-foreground/25" />
                  <p className="max-w-sm text-sm text-muted-foreground">{filtersOn ? 'No tickets match these filters.' : empty[view]}</p>
                  {view === 'raised' && !filtersOn && <RaiseTicketDialog />}
                </div>
              ) : (
                <div className="grid gap-4">
                  {groups.map((g) => (
                    <div key={g.key}>
                      <h2 className={cn('mb-1 px-2 text-[11px] font-extrabold tracking-[0.12em] uppercase', g.key === 'Overdue' ? 'text-red-700' : 'text-muted-foreground')}>
                        {g.key} · {g.rows.length}
                      </h2>
                      <div className="grid gap-0.5 rounded-2xl border border-border bg-card p-1">
                        {g.rows.map((t) => (
                          <TicketRow key={t._id} t={t} view={view} selected={wide && sel === t._id} picked={picked.has(t._id)} onSelect={() => choose(t._id)} onPick={() => togglePick(t._id)} />
                        ))}
                      </div>
                    </div>
                  ))}
                  {cal.length > 0 && (
                    <div>
                      <h2 className="mb-1 px-2 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">From the content calendar · {cal.length}</h2>
                      <div className="grid gap-0.5 rounded-2xl border border-border bg-card p-1">
                        {cal.map((c) => (
                          <Link key={`${c.kind}-${c._id}`} to={calendarLink(c)} className="flex items-center gap-2.5 rounded-xl px-3 py-2 hover:bg-secondary/50">
                            <span className="w-[3px] self-stretch rounded-full" style={{ background: c.color }} />
                            <span className="font-mono text-[11px] font-bold text-muted-foreground">{c.code}</span>
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{c.title}</span>
                            <span className="text-xs text-muted-foreground">{c.kind === 'stories' ? `${c.doneCount}/${c.total} days` : c.stageLabel}</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {wide && (
              <aside aria-label="The ticket" className="sticky top-20 hidden max-h-[calc(100vh-6.5rem)] min-w-0 flex-1 overflow-y-auto rounded-2xl border border-border bg-card lg:block">
                {sel ? (
                  <TicketPanel
                    key={sel}
                    id={sel}
                    position={idx >= 0 ? `${idx + 1} of ${flat.length}` : undefined}
                    onPrev={idx > 0 ? () => setSel(flat[idx - 1]._id) : undefined}
                    onNext={idx >= 0 && idx < flat.length - 1 ? () => setSel(flat[idx + 1]._id) : undefined}
                  />
                ) : (
                  <p className="grid h-64 place-items-center p-6 text-center text-sm text-muted-foreground">
                    <span className="grid justify-items-center gap-2">
                      <CalendarClock className="size-6 text-muted-foreground/40" />
                      Choose a ticket to see it here.
                    </span>
                  </p>
                )}
              </aside>
            )}
          </div>
        )}

        {!source.isLoading && (more || source.isFetchingNextPage) && (
          <div ref={sentinel} className="flex justify-center">
            <Button variant="outline" size="sm" onClick={loadMore} disabled={source.isFetchingNextPage}>
              {source.isFetchingNextPage && <Loader2 className="size-4 animate-spin" />}
              {source.isFetchingNextPage ? 'Loading more…' : `Showing ${all.length} — load more`}
            </Button>
          </div>
        )}

        {picked.size > 0 && (
          <div role="region" aria-label="Selected tickets" className="sticky bottom-4 z-30 mx-auto flex w-full max-w-4xl flex-wrap items-center gap-1.5 rounded-2xl bg-foreground px-3 py-2 text-background shadow-xl">
            <span className="px-2 text-sm font-bold">{picked.size} selected</span>
            {lockedPicked.length > 0 && (
              <Button size="sm" className="bg-background text-foreground hover:bg-background/90" onClick={() => setDlg('start')}>
                Start {lockedPicked.length}
              </Button>
            )}
            <Button size="sm" variant="ghost" className="text-background hover:bg-background/10 hover:text-background" disabled={!allBatchable} title={allBatchable ? undefined : 'Only tickets on your own step, where the next step needs no date, link or shoot'} onClick={() => setDlg('handon')}>
              Hand on
            </Button>
            {(
              [
                ['due', 'Due date'],
                ['matrix', 'Matrix box'],
                ['reassign', 'Reassign'],
                ['hold', 'Hold'],
              ] as [BulkAction, string][]
            ).map(([k, label]) => (
              <Button key={k} size="sm" variant="ghost" className="text-background hover:bg-background/10 hover:text-background" onClick={() => setDlg(k)}>
                {label}
              </Button>
            ))}
            <span className="flex-1" />
            <Button size="sm" variant="ghost" className="text-background/80 hover:bg-background/10 hover:text-background" onClick={() => setPicked(new Set())}>
              Clear
            </Button>
          </div>
        )}
      </main>

      <TicketDrawer
        id={drawer}
        onOpenChange={(v) => !v && setDrawer(null)}
        position={dIdx >= 0 ? `${dIdx + 1} of ${flat.length}` : undefined}
        onPrev={dIdx > 0 ? () => setDrawer(flat[dIdx - 1]._id) : undefined}
        onNext={dIdx >= 0 && dIdx < flat.length - 1 ? () => setDrawer(flat[dIdx + 1]._id) : undefined}
      />
      {dlg === 'handon' && <BatchHandOverDialog tickets={pickedTickets} open onOpenChange={(v) => !v && setDlg(null)} onDone={() => setPicked(new Set())} />}
      {dlg === 'start' && <StartManyDialog tickets={lockedPicked} open onOpenChange={(v) => !v && setDlg(null)} onDone={() => setPicked(new Set())} />}
      {(dlg === 'due' || dlg === 'matrix' || dlg === 'reassign' || dlg === 'hold') && <BulkDialog action={dlg} tickets={pickedTickets} onOpenChange={(v) => !v && setDlg(null)} onDone={() => setPicked(new Set())} />}
    </>
  )
}

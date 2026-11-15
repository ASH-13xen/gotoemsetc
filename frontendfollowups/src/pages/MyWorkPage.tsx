import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, CheckCheck, Clock3, Grid2x2, LayoutList, ListChecks, Lock, Ticket as TicketIcon } from 'lucide-react'
import { TicketNav } from '@/components/layout/TicketNav'
import { TicketDrawer } from '@/components/tickets/TicketPanel'
import { TicketRow, dueShort } from '@/components/tickets/TicketRow'
import { QUADRANTS, QuadrantGlyph } from '@/components/tickets/Quadrant'
import { Skeleton } from '@/components/ui/skeleton'
import type { Quadrant, Ticket } from '@/api/tickets.api'
import type { TodoItem } from '@/api/todos.api'
import { useTicketMeta, useTicketRows, useTicketSummary } from '@/hooks/useTickets'
import { usePendingHours } from '@/hooks/useWork'
import { useTodoView } from '@/hooks/useTodos'
import { useWeek } from '@/hooks/useWeeklyCalendar'
import { mondayOf, nowIst } from '@/components/weeklyCalendar/calendarUtils'
import { cn } from '@/lib/utils'

type Entry = { kind: 'ticket'; t: Ticket; quadrant: Quadrant | null; due: number } | { kind: 'todo'; i: TodoItem; quadrant: Quadrant | null; due: number }
const BOXES: { key: Quadrant | 'none'; label: string }[] = [...QUADRANTS.map((q) => ({ key: q.key, label: q.label })), { key: 'none', label: 'Not sorted' }]
const hm = (min: number) => {
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}
const todoDue = (iso: string | null) => {
  if (!iso) return ''
  const d = new Date(iso)
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(new Date().toDateString()).getTime()) / 86_400_000)
  return days < 0 ? `${-days} d late` : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

function TodoRow({ i }: { i: TodoItem }) {
  const late = Boolean(i.dueAt && new Date(i.dueAt) < new Date(new Date().toDateString()))
  return (
    <Link to={`/todos?list=${i.list}`} className="flex min-w-0 items-center gap-2.5 rounded-xl py-2 pr-3 pl-2.5 transition-colors hover:bg-secondary/50">
      <span className={cn('size-[18px] shrink-0 rounded-full border-2', i.state === 'done' ? 'border-amber-500 bg-amber-100' : 'border-muted-foreground/45')} />
      <span className="grid min-w-0 flex-1 gap-0.5">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 rounded bg-secondary px-1 text-[10px] font-bold text-muted-foreground uppercase">To-do</span>
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{i.text}</span>
          {i.dueAt && <span className={cn('shrink-0 text-xs font-semibold', late ? 'text-red-700' : 'text-muted-foreground')}>{todoDue(i.dueAt)}</span>}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span className="size-2 shrink-0 rounded-sm" style={{ background: i.listColor }} />
          <span className="min-w-0 flex-1 truncate">
            {i.listTitle}
            {i.state === 'done' ? ' · waiting for the host’s check' : i.sentBackNote ? ` · sent back: ${i.sentBackNote}` : ''}
          </span>
          <QuadrantGlyph q={i.quadrant} className="text-foreground/70" />
        </span>
      </span>
    </Link>
  )
}

function SideCard({ to, icon: Icon, title, n, tone, children }: { to: string; icon: typeof Clock3; title: string; n?: number; tone?: string; children?: React.ReactNode }) {
  return (
    <Link to={to} className="grid gap-1 rounded-2xl border border-border bg-card p-3.5 transition hover:border-primary/30 hover:shadow-sm">
      <span className="flex items-center gap-2 text-sm font-bold">
        <Icon className={cn('size-4', tone)} />
        <span className="flex-1">{title}</span>
        {n !== undefined && <span className={cn('rounded-full px-2 text-xs font-extrabold', n ? 'bg-foreground text-background' : 'bg-secondary text-muted-foreground')}>{n}</span>}
      </span>
      {children}
    </Link>
  )
}

// My work — the landing page of Task Management: every ticket waiting on you
// and every to-do for you, in one list, most important first (the matrix box,
// then the due date); today's meetings and what is waiting on you beside it.
export default function MyWorkPage() {
  const [layout, setLayout] = useState<'list' | 'matrix'>('list')
  const [drawer, setDrawer] = useState<string | null>(null)
  const { data: meta } = useTicketMeta()
  const { data: summary } = useTicketSummary()
  const { data: pending } = usePendingHours()
  const rows = useTicketRows({ scope: 'mine', limit: 100 })
  const tickets = { data: rows.data?.pages.flatMap((p) => p.tickets), isLoading: rows.isLoading }
  const assigned = useTodoView('assigned')
  const today = useTodoView('today')
  const verify = useTodoView('verify')
  const week = useWeek(mondayOf(nowIst().day))
  const manages = Boolean(meta && (meta.me.seesEveryone || meta.me.isTeamLead || (meta.me.cmOf?.length ?? 0) > 0))

  const entries = useMemo(() => {
    const out: Entry[] = []
    // Only tickets whose next step is theirs — the rest wait on others.
    for (const t of tickets.data || []) if (t.can.act || t.can.pickUp || t.can.start) out.push({ kind: 'ticket', t, quadrant: t.quadrant, due: new Date(t.dueAt).getTime() })
    const seen = new Set<string>()
    for (const i of [...(assigned.data?.items || []), ...(today.data?.items || [])]) {
      if (seen.has(i._id) || i.state === 'verified') continue
      seen.add(i._id)
      out.push({ kind: 'todo', i, quadrant: i.quadrant, due: i.dueAt ? new Date(i.dueAt).getTime() : Number.MAX_SAFE_INTEGER })
    }
    const rank = (q: Quadrant | null) => (q ? QUADRANTS.findIndex((x) => x.key === q) : 4)
    return out.sort((a, b) => rank(a.quadrant) - rank(b.quadrant) || a.due - b.due)
  }, [tickets.data, assigned.data, today.data])
  const ticketOrder = entries.filter((e): e is Extract<Entry, { kind: 'ticket' }> => e.kind === 'ticket').map((e) => e.t)
  const dIdx = drawer ? ticketOrder.findIndex((t) => t._id === drawer) : -1

  const agenda = useMemo(() => {
    const w = week.data
    if (!w) return []
    // The week comes as one entry per meeting per day.
    return w.events
      .filter((ev) => ev.day === w.today && !(ev as { cancelledAt?: string | null }).cancelledAt)
      .map((ev) => ({ id: `${ev._id}-${ev.startMin}`, title: ev.title || 'Busy', start: ev.startMin, end: ev.endMin }))
      .sort((a, b) => a.start - b.start)
  }, [week.data])
  const loading = tickets.isLoading || assigned.isLoading
  const late = entries.filter((e) => (e.kind === 'ticket' ? e.t.isOverdue : e.i.dueAt && new Date(e.i.dueAt) < new Date(new Date().toDateString()))).length

  const row = (e: Entry) =>
    e.kind === 'ticket' ? <TicketRow key={e.t._id} t={e.t} view="mine" selected={false} picked={false} onSelect={() => setDrawer(e.t._id)} onPick={() => setDrawer(e.t._id)} /> : <TodoRow key={e.i._id} i={e.i} />

  return (
    <>
      <TicketNav />
      <main className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <h1 className="text-2xl font-black tracking-tight">My work</h1>
            <p className="text-sm text-muted-foreground">
              {loading ? 'Gathering what is on you…' : entries.length ? `${entries.length} thing${entries.length === 1 ? '' : 's'} on you${late ? ` · ${late} late` : ''} — most important first.` : 'Nothing is waiting on you right now.'}
            </p>
          </div>
          <div role="group" aria-label="Layout" className="inline-flex rounded-xl bg-secondary/70 p-0.5">
            {(
              [
                ['list', 'List', LayoutList],
                ['matrix', 'Matrix', Grid2x2],
              ] as const
            ).map(([k, label, Icon]) => (
              <button key={k} type="button" aria-pressed={layout === k} onClick={() => setLayout(k)} className={cn('inline-flex h-7 items-center gap-1.5 rounded-[10px] px-2.5 text-xs font-bold transition', layout === k ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                <Icon className="size-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-start gap-4">
          <section aria-label="On you" className="grid min-w-0 flex-[999_1_520px] gap-4">
            {loading ? (
              <Skeleton className="h-64 rounded-2xl" />
            ) : !entries.length ? (
              <div className="grid place-items-center gap-2 rounded-2xl border-2 border-dashed border-border px-6 py-14 text-center text-sm text-muted-foreground">
                <TicketIcon className="size-8 -rotate-12 text-muted-foreground/30" />
                Nothing is waiting on you. Tickets reach you at your step; to-dos when someone gives you one.
              </div>
            ) : layout === 'list' ? (
              BOXES.map((b) => {
                const list = entries.filter((e) => (e.quadrant || 'none') === b.key)
                if (!list.length) return null
                return (
                  <div key={b.key}>
                    <h2 className="mb-1 flex items-center gap-2 px-2 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">
                      <QuadrantGlyph q={b.key === 'none' ? null : b.key} />
                      {b.label} · {list.length}
                    </h2>
                    <div className="grid gap-0.5 rounded-2xl border border-border bg-card p-1">{list.map(row)}</div>
                  </div>
                )
              })
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {QUADRANTS.map((q) => {
                  const list = entries.filter((e) => e.quadrant === q.key)
                  return (
                    <section key={q.key} className="grid min-h-40 content-start gap-1 rounded-2xl border border-border bg-card p-2.5">
                      <div className="flex items-center gap-2 px-1">
                        <QuadrantGlyph q={q.key} className="size-4" />
                        <h3 className="text-sm font-extrabold">{q.label}</h3>
                        <span className="text-xs text-muted-foreground">{q.hint}</span>
                        <span className="ml-auto text-xs font-bold text-muted-foreground">{list.length}</span>
                      </div>
                      {list.map((e) =>
                        e.kind === 'ticket' ? (
                          <button key={e.t._id} type="button" onClick={() => setDrawer(e.t._id)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-secondary/60">
                            <span className="w-[3px] self-stretch rounded-full" style={{ background: e.t.color }} />
                            <span className="font-mono text-[10.5px] font-bold text-muted-foreground">{e.t.code}</span>
                            <span className="min-w-0 flex-1 truncate font-semibold">{e.t.title}</span>
                            <span className="text-[11px] text-muted-foreground">{dueShort(e.t)}</span>
                          </button>
                        ) : (
                          <Link key={e.i._id} to={`/todos?list=${e.i.list}`} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-secondary/60">
                            <span className="size-3 shrink-0 rounded-full border-2 border-muted-foreground/45" />
                            <span className="min-w-0 flex-1 truncate font-semibold">{e.i.text}</span>
                            <span className="text-[11px] text-muted-foreground">{todoDue(e.i.dueAt)}</span>
                          </Link>
                        )
                      )}
                    </section>
                  )
                })}
                {entries.some((e) => !e.quadrant) && (
                  <p className="text-xs text-muted-foreground md:col-span-2">{entries.filter((e) => !e.quadrant).length} not sorted into a box — see them in the list.</p>
                )}
              </div>
            )}
          </section>

          <aside aria-label="Today" className="grid min-w-0 flex-[1_1_280px] gap-3 lg:max-w-[340px]">
            <div className="grid gap-2 rounded-2xl border border-border bg-card p-3.5">
              <Link to="/calendar" className="flex items-center gap-2 text-sm font-bold hover:text-primary">
                <CalendarDays className="size-4 text-primary" />
                <span className="flex-1">Today on your calendar</span>
              </Link>
              {week.isLoading ? (
                <Skeleton className="h-16 rounded-lg" />
              ) : agenda.length ? (
                <ul className="grid gap-1">
                  {agenda.map((a) => (
                    <li key={a.id} className="flex items-baseline gap-2 text-sm">
                      <span className="w-[4.5rem] shrink-0 text-xs font-semibold text-muted-foreground">{hm(a.start)}</span>
                      <span className="min-w-0 flex-1 truncate">{a.title}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">Nothing booked today.</p>
              )}
            </div>
            {(verify.data?.counts.verify ?? 0) > 0 && (
              <SideCard to="/todos?view=verify" icon={CheckCheck} tone="text-amber-600" title="To-dos to verify" n={verify.data?.counts.verify}>
                <span className="text-xs text-muted-foreground">Ticked by people on your lists — check and verify them.</span>
              </SideCard>
            )}
            {manages && (summary?.toStart ?? 0) > 0 && (
              <SideCard to="/tickets?view=to_start" icon={Lock} title="Client tickets to start" n={summary?.toStart}>
                <span className="text-xs text-muted-foreground">Locked until someone starts them — start many at once from Clients.</span>
              </SideCard>
            )}
            {pending && pending.length > 0 && (
              <SideCard to="/time" icon={Clock3} tone="text-amber-600" title="Hours to confirm" n={pending.length}>
                <span className="text-xs text-muted-foreground">Steps of yours someone else handed on.</span>
              </SideCard>
            )}
            <SideCard to="/todos" icon={ListChecks} title="Your to-do lists" />
          </aside>
        </div>
      </main>
      <TicketDrawer
        id={drawer}
        onOpenChange={(v) => !v && setDrawer(null)}
        position={dIdx >= 0 ? `${dIdx + 1} of ${ticketOrder.length}` : undefined}
        onPrev={dIdx > 0 ? () => setDrawer(ticketOrder[dIdx - 1]._id) : undefined}
        onNext={dIdx >= 0 && dIdx < ticketOrder.length - 1 ? () => setDrawer(ticketOrder[dIdx + 1]._id) : undefined}
      />
    </>
  )
}

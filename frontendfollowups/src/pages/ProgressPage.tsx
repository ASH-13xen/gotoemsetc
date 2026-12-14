import { useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRightLeft, ChevronLeft, ChevronRight, Lock, Search, TrendingUp } from 'lucide-react'
import { TicketNav } from '@/components/layout/TicketNav'
import { TicketDrawer } from '@/components/tickets/TicketPanel'
import { Skeleton } from '@/components/ui/skeleton'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { LiveDot } from '@/pages/MyWorkPage'
import { StageTrail, TypeDot, dueText } from '@/components/board/PieceRow'
import { reassignPiece, ROLE_FIELD_LABEL, type ClientBoard, type Piece, type Role, type TypeTally } from '@/api/board.api'
import type { Counts } from '@/api/work.api'
import { useBoardMutation, useClientBoard, useClientsProgress } from '@/hooks/useBoard'
import { cn } from '@/lib/utils'

const TYPE_COLOR: Record<string, string> = { reels: '#e1ad01', posts: '#f97316', stories: '#795548', festiveStories: '#795548' }
const istMonth = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7)
const shiftMonth = (key: string, n: number) => {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function countsText(c: Counts | null) {
  if (!c) return ''
  const parts: string[] = []
  if (c.reels) parts.push(`${c.reels} reel${c.reels === 1 ? '' : 's'}`)
  if (c.posts) parts.push(`${c.posts} post${c.posts === 1 ? '' : 's'}`)
  if (c.stories) parts.push(`${c.stories} stor${c.stories === 1 ? 'y' : 'ies'}`)
  if (c.festiveStories) parts.push(`${c.festiveStories} festive stor${c.festiveStories === 1 ? 'y' : 'ies'}`)
  return parts.join(' · ')
}

export function PercentBar({ percent, className, big = false }: { percent: number; className?: string; big?: boolean }) {
  const tone = percent >= 100 ? 'bg-emerald-500' : percent >= 60 ? 'bg-emerald-500' : percent >= 30 ? 'bg-amber-500' : 'bg-orange-500'
  return (
    <div className={cn('flex items-center gap-2', className)} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={`${percent}% done`}>
      <div className={cn('relative flex-1 overflow-hidden rounded-full bg-secondary', big ? 'h-3.5' : 'h-2')}>
        <span className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-500', tone)} style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
      <span className={cn('w-11 shrink-0 text-right font-black tabular-nums', big ? 'text-lg' : 'text-sm')}>{percent}%</span>
    </div>
  )
}

export function TypeStages({ t, compact = false }: { t: TypeTally; compact?: boolean }) {
  return (
    <div className={cn('grid grid-cols-1 content-start gap-1.5', !compact && 'rounded-2xl border border-border bg-card p-3')}>
      <div className="flex items-baseline gap-2">
        <span className="size-2.5 rounded-full" style={{ background: TYPE_COLOR[t.key] }} />
        <span className="text-sm font-extrabold">
          {t.total} {t.total === 1 ? t.label.toLowerCase() : t.plural.toLowerCase()}
        </span>
        <span className="text-xs text-muted-foreground">
          {t.done} posted{t.notStarted ? ` · ${t.notStarted} not started` : ''}
        </span>
      </div>
      <div className={cn('grid gap-1.5', compact ? 'grid-cols-[repeat(auto-fill,minmax(min(100%,96px),1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(min(100%,108px),1fr))]')}>
        {t.stages.map((s) => {
          const pct = s.total ? Math.round((s.done / s.total) * 100) : 0
          const left = s.total - s.done
          return (
            <div key={s.key} className="grid min-w-0 grid-cols-1 gap-1 rounded-xl bg-secondary/50 px-2 py-1.5" title={`${s.label}: ${s.done} done, ${left} left`}>
              <span className="flex min-w-0 items-baseline justify-between gap-1 text-[11px] font-bold">
                <span className="min-w-0 truncate">{s.label}</span>
                <span className="shrink-0 tabular-nums">
                  {s.done}/{s.total}
                </span>
              </span>
              <span className="relative h-1.5 overflow-hidden rounded-full bg-background">
                <span className={cn('absolute inset-y-0 left-0 rounded-full', pct >= 100 ? 'bg-emerald-500' : 'bg-primary')} style={{ width: `${pct}%` }} />
              </span>
              {!compact && <span className="text-[10.5px] text-muted-foreground">{left ? `${left} left` : 'all done'}</span>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function MonthSwitch({ month, label, onChange }: { month: string; label?: string; onChange: (m: string) => void }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" aria-label="Month before" onClick={() => onChange(shiftMonth(month, -1))} className="grid size-9 place-items-center rounded-lg border border-border bg-card hover:bg-secondary">
        <ChevronLeft className="size-4" />
      </button>
      <span className="min-w-28 text-center text-sm font-bold">{label || month}</span>
      <button type="button" aria-label="Month after" onClick={() => onChange(shiftMonth(month, 1))} className="grid size-9 place-items-center rounded-lg border border-border bg-card hover:bg-secondary">
        <ChevronRight className="size-4" />
      </button>
    </div>
  )
}

// The role whose person can be changed for the step a piece waits on (the server says).
function roleFor(p: Piece): Role | null {
  const f = p.moveField
  return f && f !== 'raisedFor' && f !== 'approver' ? f : null
}

function GiveTo({ piece, options }: { piece: Piece; options: ClientBoard['options'] }) {
  const [open, setOpen] = useState(false)
  const role = roleFor(piece)
  const m = useBoardMutation(reassignPiece, (p) => `${p.typeLabel} — ${p.who.map((w) => w.name).join(', ')} now`)
  if (!role || piece.status !== 'open') return null
  const list = (options[role] || []).filter((o) => !piece.who.some((w) => w._id === o._id))
  if (!list.length) return null
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex h-7 items-center gap-1 rounded-lg border border-border px-2 text-[11px] font-bold text-muted-foreground hover:bg-secondary hover:text-foreground" aria-label={`Give the ${ROLE_FIELD_LABEL[role].toLowerCase()}’s part to someone else`}>
          <ArrowRightLeft className="size-3" /> Give to…
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-1">
        <p className="px-2 py-1 text-[11px] font-bold text-muted-foreground">{ROLE_FIELD_LABEL[role]}</p>
        {list.map((o) => (
          <button
            key={o._id}
            type="button"
            disabled={m.isPending}
            onClick={() => m.mutate({ id: piece._id, field: role, employeeId: o._id }, { onSuccess: () => setOpen(false) })}
            className="flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary"
          >
            {o.name}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

export function PieceLine({ p, onOpen, options, canReassign }: { p: Piece; onOpen: (id: string) => void; options: ClientBoard['options']; canReassign: boolean }) {
  return (
    // A phone stacks it — name and due date, the stages, who has it, Give to; from md up it is one line.
    <li className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2', p.status === 'completed' && 'opacity-70')}>
      <TypeDot color={p.typeColor || p.color} />
      <button type="button" onClick={() => onOpen(p._id)} className="min-w-0 flex-1 text-left text-sm font-extrabold hover:underline md:w-28 md:flex-none md:shrink-0">
        {p.typeLabel}
        {p.extra && <span className="ml-1 rounded bg-amber-500/12 px-1 text-[10px] font-bold text-amber-700">extra</span>}
      </button>
      {p.status === 'open' && !p.locked && !p.parkedIn && <span className={cn('order-1 text-[11px] font-semibold whitespace-nowrap md:order-4', p.isOverdue ? 'text-red-700' : 'text-muted-foreground')}>{dueText(p)}</span>}
      <StageTrail stages={p.stages} current={p.stageKey} className="order-2 min-w-0 basis-full pl-[22px] md:basis-auto md:pl-0" />
      <span title={p.statusText} className={cn('order-3 min-w-0 basis-full pl-[22px] text-xs md:flex-1 md:basis-0 md:truncate md:pl-0', p.working.length ? 'font-bold text-emerald-700' : p.isSentBack ? 'font-semibold text-pink-700' : 'text-muted-foreground')}>
        {p.statusText}
      </span>
      {canReassign && (
        <span className="order-5 pl-[22px] md:pl-0">
          <GiveTo piece={p} options={options} />
        </span>
      )}
    </li>
  )
}

export function ClientBoardView({ data, onOpen, startHref }: { data: ClientBoard; onOpen: (id: string) => void; startHref?: string }) {
  const groups = useMemo(() => {
    const out: { key: string; label: string; pieces: Piece[] }[] = []
    for (const p of data.pieces) {
      const k = p.type || 'other'
      let g = out.find((x) => x.key === k)
      if (!g) {
        g = { key: k, label: data.types.find((t) => t.key === p.type)?.plural || 'Other', pieces: [] }
        out.push(g)
      }
      g.pieces.push(p)
    }
    return out
  }, [data])
  return (
    <div className="grid grid-cols-1 gap-4">
      <section className="grid grid-cols-1 gap-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">
              {data.monthLabel}
              {data.teamName ? ` · ${data.teamName}` : ''}
            </p>
            <p className="text-lg font-black">{countsText(data.counts) || 'No plan for this month'}</p>
          </div>
          <p className="text-sm text-muted-foreground">
            {data.posted} of {data.pieces.length} posted · {data.stagesDone} of {data.stagesTotal} stages done
          </p>
        </div>
        <PercentBar percent={data.percent} big />
        {data.notStarted > 0 && (
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Lock className="size-4" /> {data.notStarted} not started yet.
            {data.can.start && startHref && (
              <Link to={startHref} className="font-semibold text-primary hover:underline">
                Start them →
              </Link>
            )}
          </p>
        )}
      </section>
      {data.types.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {data.types.map((t) => (
            <TypeStages key={t.key} t={t} />
          ))}
        </div>
      )}
      {groups.map((g) => (
        <section key={g.key} aria-label={g.label} className="grid grid-cols-1 gap-1">
          <h2 className="px-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">
            {g.label} · {g.pieces.length}
          </h2>
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
            {g.pieces.map((p) => (
              <PieceLine key={p._id} p={p} onOpen={onOpen} options={data.options} canReassign={data.can.reassign} />
            ))}
          </ul>
        </section>
      ))}
      {data.carriedOver.length > 0 && (
        <section aria-label="Still open from earlier months" className="grid grid-cols-1 gap-1">
          <h2 className="px-1 text-[11px] font-extrabold tracking-[0.12em] text-orange-700 uppercase">Still open from earlier months · {data.carriedOver.length}</h2>
          <ul className="divide-y divide-border rounded-2xl border border-orange-200 bg-card">
            {data.carriedOver.map((p) => (
              <PieceLine key={p._id} p={p} onOpen={onOpen} options={data.options} canReassign={data.can.reassign} />
            ))}
          </ul>
        </section>
      )}
      {!data.pieces.length && !data.carriedOver.length && <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">Nothing for this client in {data.monthLabel}.</p>}
    </div>
  )
}

// Client progress — every client's month at a glance: how much is done (by
// stage, as a percentage), what is late, who is on it right now.
export function ProgressPage() {
  const [params, setParams] = useSearchParams()
  const month = params.get('month') || istMonth()
  const [q, setQ] = useState('')
  const { data, isLoading, isError } = useClientsProgress(month)
  const rows = (data?.clients || []).filter((c) => !q.trim() || c.client.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <>
      <TicketNav />
      <main className="mx-auto grid grid-cols-1 w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight">
              <TrendingUp className="size-6 text-primary" /> Client progress <LiveDot />
            </h1>
            <p className="text-sm text-muted-foreground">Each client’s month: how much is done at every stage, least done first.</p>
          </div>
          <MonthSwitch month={month} label={data?.monthLabel} onChange={(m) => setParams({ month: m }, { replace: true })} />
        </div>
        {isLoading ? (
          <Skeleton className="h-80 rounded-2xl" />
        ) : isError || !data ? (
          <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">Progress couldn’t be loaded — refresh the page.</p>
        ) : (
          <>
            <section className="grid grid-cols-1 gap-3 rounded-2xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-extrabold">All clients · {data.monthLabel}</p>
                <label className="flex h-9 items-center gap-2 rounded-lg border border-border bg-background px-2.5 text-sm">
                  <Search className="size-3.5 text-muted-foreground" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a client" className="w-40 bg-transparent outline-none" />
                </label>
              </div>
              <PercentBar percent={data.percent} big />
              {data.types.length > 0 && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {data.types.map((t) => (
                    <TypeStages key={t.key} t={t} compact />
                  ))}
                </div>
              )}
            </section>
            <ul className="grid grid-cols-1 gap-2">
              {rows.map((c) => (
                <li key={c.client._id}>
                  <Link to={`/progress/${c.client._id}?month=${month}`} className="grid grid-cols-1 gap-2 rounded-2xl border border-border bg-card p-3.5 transition hover:border-primary/30 hover:shadow-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <span className="flex items-center gap-2">
                        {c.client.logoUrl ? <img src={c.client.logoUrl} alt="" className="size-7 rounded-lg object-cover" /> : <span className="grid size-7 place-items-center rounded-lg bg-secondary text-xs font-black">{c.client.name[0]}</span>}
                        <span className="text-[15px] font-extrabold">{c.client.name}</span>
                        {c.teamName && <span className="text-xs text-muted-foreground">{c.teamName}</span>}
                      </span>
                      <span className="text-xs text-muted-foreground">{countsText(c.counts)}</span>
                    </div>
                    <PercentBar percent={c.percent} />
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {c.types.map((t) => (
                        <span key={t.key} className="inline-flex items-center gap-1">
                          <span className="size-2 rounded-full" style={{ background: TYPE_COLOR[t.key] }} />
                          <b className="text-foreground/80">{t.plural}</b> {t.stages.map((s) => `${s.label} ${s.done}/${s.total}`).join(' · ')}
                        </span>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                      {c.working.length > 0 && <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-emerald-800">● {c.working.map((w) => w.name).join(', ')} working now</span>}
                      {c.late > 0 && <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-red-700">{c.late} late</span>}
                      {c.changes > 0 && <span className="rounded-full bg-pink-500/10 px-2 py-0.5 text-pink-700">{c.changes} sent back</span>}
                      {c.notStarted > 0 && <span className="rounded-full bg-secondary px-2 py-0.5 text-muted-foreground">{c.notStarted} not started</span>}
                      {c.carriedOver > 0 && <span className="rounded-full bg-orange-500/10 px-2 py-0.5 text-orange-700">{c.carriedOver} from earlier months</span>}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
            {!rows.length && <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">No client has work in {data.monthLabel}{q ? ' matching that' : ''}.</p>}
          </>
        )}
      </main>
    </>
  )
}

export function ProgressClientPage() {
  const { id } = useParams()
  const [params, setParams] = useSearchParams()
  const month = params.get('month') || istMonth()
  const [drawer, setDrawer] = useState<string | null>(null)
  const { data, isLoading, isError } = useClientBoard(id, month)
  return (
    <>
      <TicketNav />
      <main className="mx-auto grid grid-cols-1 w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        <Link to={`/progress?month=${month}`} className="inline-flex w-fit items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> All clients
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight">
            {data?.client.name || 'Client'} <LiveDot />
          </h1>
          <MonthSwitch month={month} label={data?.monthLabel} onChange={(m) => setParams({ month: m }, { replace: true })} />
        </div>
        {isLoading ? (
          <Skeleton className="h-96 rounded-2xl" />
        ) : isError || !data ? (
          <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">This client isn’t one of yours, or it no longer exists.</p>
        ) : (
          <ClientBoardView data={data} onOpen={setDrawer} startHref={`/clients/${data.client._id}?month=${month}`} />
        )}
      </main>
      <TicketDrawer id={drawer} onOpenChange={(v) => !v && setDrawer(null)} />
    </>
  )
}

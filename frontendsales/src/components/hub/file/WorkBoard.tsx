import { useMemo, useState, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowRightLeft, Check, ChevronLeft, ChevronRight, ExternalLink, Lock } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { getClientBoard, reassignPiece, ROLE_FIELD_LABEL, type ClientBoard, type Counts, type Piece, type Role, type Stage, type TypeTally } from '@/api/board.api'
import { errorMessage } from '@/api/hub.api'
import { cn } from '@/lib/utils'
import { HostLink, ticketPath } from '../bits'

// The client file's Work tab: the month's reels, posts and stories as Task
// Management tracks them — what was promised at the top, how far each stage
// has got (POA, shoot, edit, approval, posted), the percentage, and each
// piece with who has it now. The same view as Task Management → Progress.

const TYPE_COLOR: Record<string, string> = { reels: '#e1ad01', posts: '#f97316', stories: '#795548', festiveStories: '#795548' }
export const istMonth = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 7)
const shiftMonth = (key: string, n: number) => {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
const dayShort = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
function dueText(p: Pick<Piece, 'dueAt' | 'isOverdue'>) {
  const d = new Date(p.dueAt)
  const today = new Date(new Date().toDateString()).getTime()
  const days = Math.round((new Date(d.toDateString()).getTime() - today) / 86_400_000)
  if (p.isOverdue) return days === 0 ? 'Due today' : `${-days} d late`
  if (days === 0) return 'Due today'
  if (days === 1) return 'Due tomorrow'
  return `Due ${dayShort(p.dueAt)}`
}
function countsText(c: Counts | null) {
  if (!c) return ''
  const parts: string[] = []
  if (c.reels) parts.push(`${c.reels} reel${c.reels === 1 ? '' : 's'}`)
  if (c.posts) parts.push(`${c.posts} post${c.posts === 1 ? '' : 's'}`)
  if (c.stories) parts.push(`${c.stories} stor${c.stories === 1 ? 'y' : 'ies'}`)
  if (c.festiveStories) parts.push(`${c.festiveStories} festive stor${c.festiveStories === 1 ? 'y' : 'ies'}`)
  return parts.join(' · ')
}

export function PercentBar({ percent, big = false, className }: { percent: number; big?: boolean; className?: string }) {
  const tone = percent >= 60 ? 'bg-emerald-500' : percent >= 30 ? 'bg-amber-500' : 'bg-orange-500'
  return (
    <div className={cn('flex items-center gap-2', className)} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={`${percent}% done`}>
      <div className={cn('relative flex-1 overflow-hidden rounded-full bg-secondary', big ? 'h-3.5' : 'h-2')}>
        <span className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-500', tone)} style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
      <span className={cn('w-11 shrink-0 text-right font-black tabular-nums', big ? 'text-lg' : 'text-sm')}>{percent}%</span>
    </div>
  )
}

function TypeStages({ t }: { t: TypeTally }) {
  return (
    <div className="grid grid-cols-1 content-start gap-1.5 rounded-2xl border border-border bg-card p-3">
      <div className="flex items-baseline gap-2">
        <span className="size-2.5 rounded-full" style={{ background: TYPE_COLOR[t.key] }} />
        <span className="text-sm font-extrabold">
          {t.total} {t.total === 1 ? t.label.toLowerCase() : t.plural.toLowerCase()}
        </span>
        <span className="text-xs text-muted-foreground">
          {t.done} posted{t.notStarted ? ` · ${t.notStarted} not started` : ''}
        </span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,108px),1fr))] gap-1.5">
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
              <span className="text-[10.5px] text-muted-foreground">{left ? `${left} left` : 'all done'}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function StageTrail({ stages, current, className }: { stages: Stage[]; current: string | null; className?: string }) {
  if (!stages.length) return null
  return (
    <span className={cn('inline-flex min-w-0 flex-wrap items-center gap-1', className)} aria-label={`Stages: ${stages.map((s) => `${s.label} ${s.done ? 'done' : 'to do'}`).join(', ')}`}>
      {stages.map((s) => (
        <span
          key={s.key}
          className={cn(
            'inline-flex h-5 items-center gap-0.5 rounded-full px-1.5 text-[10.5px] font-bold',
            s.done ? 'bg-emerald-500/12 text-emerald-700' : s.key === current ? 'bg-primary/12 text-primary ring-1 ring-primary/30' : 'bg-secondary text-muted-foreground'
          )}
        >
          {s.done && <Check className="size-2.5" strokeWidth={3} />}
          {s.label}
        </span>
      ))}
    </span>
  )
}

// The role whose person can be changed for the step a piece waits on (the server says).
function roleFor(p: Piece): Role | null {
  const f = p.moveField
  return f && f !== 'raisedFor' && f !== 'approver' ? f : null
}

function GiveTo({ piece, options }: { piece: Piece; options: ClientBoard['options'] }) {
  const [open, setOpen] = useState(false)
  const qc = useQueryClient()
  const role = roleFor(piece)
  const m = useMutation({
    mutationFn: reassignPiece,
    onSuccess: (p) => {
      qc.invalidateQueries({ queryKey: ['board'] })
      qc.invalidateQueries({ queryKey: ['hub'] })
      toast.success(`${p.typeLabel} — ${p.who.map((w) => w.name).join(', ')} now`)
      setOpen(false)
    },
    onError: (err) => toast.error(errorMessage(err, 'That didn’t work — try again')),
  })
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
            onClick={() => m.mutate({ id: piece._id, field: role, employeeId: o._id })}
            className="flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary"
          >
            {o.name}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  )
}

function PieceLine({ p, data }: { p: Piece; data: ClientBoard }) {
  return (
    // A phone (or the narrow CMS panel) stacks it — name and due date, the stages, who has it; from lg up it is one line.
    <li className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2', p.status === 'completed' && 'opacity-70')}>
      <span className="size-2.5 shrink-0 rounded-full" style={{ background: p.typeColor || p.color || '#9ca3af' }} />
      <HostLink to={ticketPath(p._id)} title={`${p.code} · ${p.title} — open in Task Management`} className="min-w-0 flex-1 text-sm font-extrabold hover:underline lg:w-28 lg:flex-none lg:shrink-0">
        {p.typeLabel}
        {p.extra && <span className="ml-1 rounded bg-amber-500/12 px-1 text-[10px] font-bold text-amber-700">extra</span>}
      </HostLink>
      {p.status === 'open' && !p.locked && !p.parkedIn && <span className={cn('order-1 text-[11px] font-semibold whitespace-nowrap lg:order-5', p.isOverdue ? 'text-red-700' : 'text-muted-foreground')}>{dueText(p)}</span>}
      <StageTrail stages={p.stages} current={p.stageKey} className="order-2 min-w-0 basis-full pl-[22px] lg:basis-auto lg:pl-0" />
      <span title={p.statusText} className={cn('order-3 min-w-0 basis-full pl-[22px] text-xs lg:flex-1 lg:basis-0 lg:truncate lg:pl-0', p.working.length ? 'font-bold text-emerald-700' : p.isSentBack ? 'font-semibold text-pink-700' : 'text-muted-foreground')}>
        {p.statusText}
      </span>
      {(p.links[0] || data.can.reassign) && (
        <span className="order-6 flex flex-wrap items-center gap-3 pl-[22px] lg:order-4 lg:contents lg:pl-0">
          {p.links[0] && (
            <a href={p.links[0].url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:underline lg:order-4">
              {p.links[0].label || 'Link'} <ExternalLink className="size-3" />
            </a>
          )}
          {data.can.reassign && (
            <span className="lg:order-6">
              <GiveTo piece={p} options={data.options} />
            </span>
          )}
        </span>
      )}
    </li>
  )
}

export function WorkBoard({ clientId, month, onMonth, children }: { clientId: string; month: string; onMonth: (m: string) => void; children?: ReactNode }) {
  const q = useQuery({ queryKey: ['board', 'client', clientId, month], queryFn: () => getClientBoard(clientId, month), refetchInterval: 15_000, retry: false })
  const data = q.data
  const groups = useMemo(() => {
    const out: { key: string; label: string; pieces: Piece[] }[] = []
    for (const p of data?.pieces || []) {
      const k = p.type || 'other'
      let g = out.find((x) => x.key === k)
      if (!g) {
        g = { key: k, label: data?.types.find((t) => t.key === p.type)?.plural || 'Other', pieces: [] }
        out.push(g)
      }
      g.pieces.push(p)
    }
    return out
  }, [data])

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Month before" onClick={() => onMonth(shiftMonth(month, -1))} className="grid size-9 place-items-center rounded-lg border border-border bg-card hover:bg-secondary">
            <ChevronLeft className="size-4" />
          </button>
          <span className="min-w-28 text-center text-sm font-bold">{data?.monthLabel || month}</span>
          <button type="button" aria-label="Month after" onClick={() => onMonth(shiftMonth(month, 1))} className="grid size-9 place-items-center rounded-lg border border-border bg-card hover:bg-secondary">
            <ChevronRight className="size-4" />
          </button>
        </div>
        <HostLink to={`/tasks/progress/${clientId}?month=${month}`} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
          Open in Task Management <ExternalLink className="size-3" />
        </HostLink>
      </div>

      {q.isLoading ? (
        <Skeleton className="h-48 rounded-2xl" />
      ) : q.isError || !data ? (
        <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">{errorMessage(q.error, 'Couldn’t load the work — try again.')}</p>
      ) : (
        <>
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
                {data.can.start && (
                  <HostLink to={`/tasks/clients/${clientId}?month=${month}`} className="font-semibold text-primary hover:underline">
                    Start them in Task Management →
                  </HostLink>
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
              <h3 className="px-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">
                {g.label} · {g.pieces.length}
              </h3>
              <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
                {g.pieces.map((p) => (
                  <PieceLine key={p._id} p={p} data={data} />
                ))}
              </ul>
            </section>
          ))}
          {data.carriedOver.length > 0 && (
            <section aria-label="Still open from earlier months" className="grid grid-cols-1 gap-1">
              <h3 className="px-1 text-[11px] font-extrabold tracking-[0.12em] text-orange-700 uppercase">Still open from earlier months · {data.carriedOver.length}</h3>
              <ul className="divide-y divide-border rounded-2xl border border-orange-200 bg-card">
                {data.carriedOver.map((p) => (
                  <PieceLine key={p._id} p={p} data={data} />
                ))}
              </ul>
            </section>
          )}
          {children}
          {!data.pieces.length && !data.carriedOver.length && !children && <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">Nothing for this client in {data.monthLabel}.</p>}
        </>
      )}
    </div>
  )
}

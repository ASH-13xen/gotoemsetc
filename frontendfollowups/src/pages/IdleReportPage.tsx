import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, BarChart3, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { TicketNav } from '@/components/layout/TicketNav'
import { Skeleton } from '@/components/ui/skeleton'
import { clock, hm } from '@/components/board/PieceRow'
import type { IdleReport, IdleRow } from '@/api/board.api'
import { useIdleReport } from '@/hooks/useBoard'
import { useAuth } from '@/hooks/useAuth'
import { hasRole } from '@/lib/access'
import { cn } from '@/lib/utils'

const ROLE_SHORT: Record<string, string> = { editor: 'Editor', designer: 'Designer', shooter: 'Videographer', smm: 'SMM', contentManager: 'CM' }
const istKey = (d: Date) => {
  const ist = new Date(d.getTime() + 330 * 60000)
  return ist.toISOString().slice(0, 10)
}
const addDays = (key: string, n: number) => istKey(new Date(new Date(`${key}T12:00:00+05:30`).getTime() + n * 86400000))

function Timeline({ row, report }: { row: IdleRow; report: IdleReport }) {
  const from = new Date(report.dayStart).getTime()
  const to = new Date(report.dayEnd).getTime()
  const span = to - from
  const pos = (iso: string) => Math.min(100, Math.max(0, ((new Date(iso).getTime() - from) / span) * 100))
  const width = (a: string, b: string) => Math.max(0.4, pos(b) - pos(a))
  return (
    <div className="relative h-6 w-full overflow-hidden rounded-md bg-secondary/60" aria-hidden>
      {row.inFrom && row.inTo && <span className="absolute inset-y-0 bg-amber-200/70" style={{ left: `${pos(row.inFrom)}%`, width: `${width(row.inFrom, row.inTo)}%` }} />}
      <span className="absolute inset-y-0 bg-[repeating-linear-gradient(45deg,rgba(0,0,0,.08)_0_4px,transparent_4px_8px)]" style={{ left: `${pos(report.lunch.from)}%`, width: `${width(report.lunch.from, report.lunch.to)}%` }} />
      {row.worked.map((w, i) => (
        <span key={i} title={`${clock(w.from)}–${clock(w.to)} · ${w.label}`} className="absolute inset-y-1 rounded-sm bg-emerald-500" style={{ left: `${pos(w.from)}%`, width: `${width(w.from, w.to)}%` }} />
      ))}
    </div>
  )
}

type Hour = { label: string; left: number }

// The hour scale over a timeline: every other hour, so the labels never run into each other.
function Axis({ hours, className }: { hours: Hour[]; className?: string }) {
  return (
    <div className={cn('relative h-4 text-[10.5px] font-semibold whitespace-nowrap text-muted-foreground normal-case', className)} aria-hidden>
      {hours
        .filter((_, i) => i % 2 === 0)
        .map((h) => (
          <span key={h.left} className={cn('absolute', h.left <= 0 ? '' : h.left >= 100 ? '-translate-x-full' : '-translate-x-1/2')} style={{ left: `${h.left}%` }}>
            {h.label}
          </span>
        ))}
    </div>
  )
}

// One line per person from lg up (the columns line up with the header); a card below that.
const COLS = 'lg:grid-cols-[11rem_8rem_minmax(0,1fr)_4.5rem_4.5rem_9rem_5rem]'

function ReportRow({ r, report, hours }: { r: IdleRow; report: IdleReport; hours: Hour[] }) {
  const [open, setOpen] = useState(false)
  const idleTone = r.idleMinutes >= 120 ? 'text-red-700' : r.idleMinutes >= 60 ? 'text-amber-700' : ''
  const label = 'text-[10px] font-extrabold tracking-wider text-muted-foreground uppercase lg:hidden'
  return (
    <li className="border-b border-border/70 px-3 py-2.5 last:border-0">
      <div className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 lg:items-center', COLS)}>
        <div className="min-w-0">
          <span className="block font-bold break-words">{r.name}</span>
          <span className="text-[11px] text-muted-foreground">{r.roles.map((x) => ROLE_SHORT[x] || x).join(' · ')}</span>
        </div>
        <div className="text-right text-xs whitespace-nowrap lg:text-left">
          {r.onLeave ? <span className="font-semibold text-muted-foreground">On leave</span> : r.inFrom ? `${clock(r.inFrom)} – ${r.inTo ? clock(r.inTo) : '…'}` : <span className="text-muted-foreground">No scan</span>}
          {r.worksFromHome && <span className="block text-[10px] text-muted-foreground">works from home</span>}
        </div>
        <div className="col-span-2 grid grid-cols-1 gap-0.5 lg:col-span-1">
          <Timeline row={r} report={report} />
          <Axis hours={hours} className="lg:hidden" />
        </div>
        <div className="col-span-2 grid grid-cols-3 gap-x-3 gap-y-1.5 text-sm lg:contents">
          <div className="grid lg:block lg:text-right">
            <span className={label}>Timer</span>
            <span className="font-semibold whitespace-nowrap">{hm(r.workedMinutes)}</span>
          </div>
          <div className="grid lg:block lg:text-right">
            <span className={label}>Idle</span>
            <span className={cn('font-semibold whitespace-nowrap', idleTone)}>{r.inMinutes ? hm(r.idleMinutes) : '—'}</span>
          </div>
          <div className="order-last col-span-3 grid text-xs lg:order-none lg:col-span-1 lg:block">
            <span className={label}>Longest idle</span>
            {r.longestIdle ? (
              <span>
                <span className="font-semibold">{hm(r.longestIdle.minutes)}</span>{' '}
                <span className="whitespace-nowrap text-muted-foreground lg:block">
                  {clock(r.longestIdle.from)}–{clock(r.longestIdle.to)}
                </span>
              </span>
            ) : (
              <span>—</span>
            )}
          </div>
          <div className="grid lg:block lg:text-right">
            <span className={label}>Done</span>
            {r.finished.length ? (
              <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="inline-flex w-fit items-center gap-0.5 font-bold text-primary hover:underline lg:ml-auto">
                {r.finished.length}
                <ChevronDown className={cn('size-3.5 transition', open && 'rotate-180')} />
              </button>
            ) : (
              <span>0</span>
            )}
            {r.plan && (
              <span
                title={`On their task calendar for the day: ${r.plan.planned} task${r.plan.planned === 1 ? '' : 's'}, ${r.plan.done} done${r.plan.left ? `, ${r.plan.left} left over` : ''}`}
                className={cn('block text-[10.5px] whitespace-nowrap', r.plan.left && report.date < istKey(new Date()) ? 'font-semibold text-amber-700' : 'text-muted-foreground')}
              >
                {r.plan.done}/{r.plan.planned} planned
              </span>
            )}
          </div>
        </div>
        {open && r.finished.length > 0 && (
          <ul className="col-span-full grid grid-cols-1 gap-0.5 rounded-xl bg-secondary/50 px-3 py-2 text-xs">
            {r.finished.map((f, i) => (
              <li key={i} className="grid grid-cols-[4.25rem_minmax(0,1fr)] gap-x-2">
                <span className="text-muted-foreground">{clock(f.at)}</span>
                <span className="min-w-0 break-words">
                  <b>
                    {f.clientName ? `${f.clientName} · ` : ''}
                    {f.typeLabel}
                  </b>{' '}
                  — {f.step}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  )
}

// The day's report — admin, the CEO and the Team Lead: each person's day from
// their scans and their timer. In (first to last scan), on the timer, idle
// (in, not on anything; lunch left out), their longest idle stretch, and what
// they finished.
export default function IdleReportPage() {
  const { user } = useAuth()
  const allowed = hasRole(user, 'admin', 'ceo', 'team_lead')
  const [date, setDate] = useState(() => istKey(new Date()))
  const [sort, setSort] = useState<'idle' | 'worked' | 'name'>('idle')
  const { data, isLoading, isError } = useIdleReport(date, allowed)
  const rows = useMemo(() => {
    const list = [...(data?.rows || [])]
    if (sort === 'idle') list.sort((a, b) => b.idleMinutes - a.idleMinutes)
    if (sort === 'worked') list.sort((a, b) => b.workedMinutes - a.workedMinutes)
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name))
    return list
  }, [data, sort])
  const today = istKey(new Date())
  const hours = useMemo(() => {
    if (!data) return []
    const out: Hour[] = []
    const from = new Date(data.dayStart).getTime()
    const to = new Date(data.dayEnd).getTime()
    for (let t = from; t <= to; t += 3600000) out.push({ label: clock(new Date(t)).replace(':00', ''), left: ((t - from) / (to - from)) * 100 })
    return out
  }, [data])

  return (
    <>
      <TicketNav />
      <main className="mx-auto grid grid-cols-1 w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        <Link to="/live" className="inline-flex w-fit items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> Live team board
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight">
              <BarChart3 className="size-6 text-primary" /> The day’s report
            </h1>
            <p className="text-sm text-muted-foreground">When each person was in, how long their timer ran, how long they were idle (lunch left out), and what they finished.</p>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" aria-label="Day before" onClick={() => setDate(addDays(date, -1))} className="grid size-9 place-items-center rounded-lg border border-border bg-card hover:bg-secondary">
              <ChevronLeft className="size-4" />
            </button>
            <input type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} className="h-9 rounded-lg border border-border bg-card px-2 text-sm font-semibold" aria-label="Day" />
            <button type="button" aria-label="Day after" disabled={date >= today} onClick={() => setDate(addDays(date, 1))} className="grid size-9 place-items-center rounded-lg border border-border bg-card hover:bg-secondary disabled:opacity-40">
              <ChevronRight className="size-4" />
            </button>
          </div>
        </div>
        {!allowed ? (
          <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">The day’s report is for admin, the CEO and the Team Lead.</p>
        ) : isLoading ? (
          <Skeleton className="h-96 rounded-2xl" />
        ) : isError || !data ? (
          <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">The report couldn’t be loaded — refresh the page.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ['In, all together', hm(data.totals.inMinutes)],
                ['On the timer', hm(data.totals.workedMinutes)],
                ['Idle', hm(data.totals.idleMinutes)],
                ['Steps finished', String(data.totals.finished), data.totals.planned ? `${data.totals.planDone} of ${data.totals.planned} planned tasks done` : ''],
              ].map(([k, v, sub]) => (
                <div key={k} className="rounded-2xl border border-border bg-card p-3">
                  <p className="text-xs font-semibold text-muted-foreground">{k}</p>
                  <p className="text-xl font-black">{v}</p>
                  {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="size-3 rounded-sm bg-emerald-500" /> on the timer
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-3 rounded-sm bg-amber-200" /> in, idle
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-3 rounded-sm bg-[repeating-linear-gradient(45deg,rgba(0,0,0,.15)_0_3px,transparent_3px_6px)]" /> lunch
                </span>
              </span>
              <span role="group" aria-label="Sort" className="inline-flex rounded-xl bg-secondary/70 p-0.5">
                {(
                  [
                    ['idle', 'Most idle'],
                    ['worked', 'Most worked'],
                    ['name', 'Name'],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} type="button" aria-pressed={sort === k} onClick={() => setSort(k)} className={cn('h-7 rounded-[10px] px-2.5 font-bold', sort === k ? 'bg-card text-foreground shadow-sm' : 'hover:text-foreground')}>
                    {l}
                  </button>
                ))}
              </span>
            </div>
            <div className="rounded-2xl border border-border bg-card">
              <div className={cn('hidden gap-x-3 border-b border-border px-3 py-2 text-left text-[11px] font-extrabold tracking-wider text-muted-foreground uppercase lg:grid', COLS)}>
                <span>Person</span>
                <span>In</span>
                <Axis hours={hours} />
                <span className="text-right">Timer</span>
                <span className="text-right">Idle</span>
                <span>Longest idle</span>
                <span className="text-right">Done</span>
              </div>
              <ul>
                {rows.map((r) => (
                  <ReportRow key={r._id} r={r} report={data} hours={hours} />
                ))}
              </ul>
              {!rows.length && <p className="px-6 py-10 text-center text-sm text-muted-foreground">Nobody is on client work yet.</p>}
            </div>
            <p className="text-xs text-muted-foreground">Idle is the time between someone’s first and last scan when their timer wasn’t running. It is only as good as people pressing Start — someone who works without it shows as idle.</p>
          </>
        )}
      </main>
    </>
  )
}

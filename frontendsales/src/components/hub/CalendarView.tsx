import { useMemo, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, Inbox, Upload } from 'lucide-react'
import { errorMessage, setPostDate, type CalendarPost } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { useCalendar, useHubMutation } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { ClientAvatar, clientColor, fmtDate, initialsOf } from './bits'
import { PostSheetPanel, dueFor } from './PostSheet'

const TZ = 'Asia/Kolkata'
const DAY = 86_400_000
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const keyOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d)
const atIst = (key: string, min: number) => new Date(`${key}T${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}:00+05:30`)
const minuteOf = (iso: string) => {
  const [h, m] = new Date(iso).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number)
  return h * 60 + m
}
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true })
const monthKey = (d: Date) => keyOf(d).slice(0, 7)
const addMonth = (key: string, n: number) => {
  const [y, m] = key.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + n, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
const monthLabel = (key: string) => new Date(`${key}-01T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: TZ, month: 'long', year: 'numeric' })

// The six weeks shown for a month, Monday first.
function gridDays(key: string) {
  const first = new Date(`${key}-01T12:00:00+05:30`)
  const dow = Math.max(0, WEEKDAYS.indexOf(first.toLocaleDateString('en-US', { timeZone: TZ, weekday: 'short' })))
  const start = new Date(first.getTime() - dow * DAY)
  return Array.from({ length: 42 }, (_, i) => keyOf(new Date(start.getTime() + i * DAY)))
}

type Tone = 'posted' | 'ready' | 'late' | 'risk' | 'plain'
function toneOf(p: CalendarPost, now = Date.now()): Tone {
  if (p.posted) return 'posted'
  if (!p.postAt) return 'plain'
  if (new Date(p.postAt).getTime() < now) return 'late'
  if (p.scheduled) return 'ready'
  if (dueFor(p.type, new Date(p.postAt)).getTime() < now) return 'risk'
  return 'plain'
}
const TONE: Record<Tone, string> = {
  posted: 'opacity-60',
  ready: 'ring-1 ring-emerald-500/60',
  late: 'ring-1 ring-red-500/70 bg-red-50',
  risk: 'ring-1 ring-amber-500/70 bg-amber-50',
  plain: '',
}

function Chip({ p, showClient, onOpen, onDragStart }: { p: CalendarPost; showClient: boolean; onOpen: () => void; onDragStart: (e: DragEvent) => void }) {
  const tone = toneOf(p)
  return (
    <button
      type="button"
      draggable={!p.posted}
      onDragStart={onDragStart}
      onClick={onOpen}
      title={`${p.client?.name} · ${p.typeLabel} — ${p.title}`}
      className={cn('flex w-full min-w-0 items-center gap-1 rounded-md border border-border bg-card px-1.5 py-1 text-left text-[11px] leading-tight shadow-[0_1px_0_rgba(0,0,0,0.03)] hover:border-foreground/30', !p.posted && 'cursor-grab active:cursor-grabbing', TONE[tone])}
      style={{ borderLeft: `3px solid ${p.color}` }}
    >
      {showClient && (
        <span className="shrink-0 rounded px-1 text-[9px] leading-4 font-black text-white" style={{ background: clientColor(p.client?.name || '') }}>
          {initialsOf(p.client?.name || '')}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate font-semibold">{p.typeLabel}</span>
      {p.postAt && <span className="shrink-0 text-[10px] text-muted-foreground">{timeOf(p.postAt).replace(':00', '')}</span>}
      {tone === 'posted' && <CheckCircle2 className="size-3 shrink-0 text-emerald-600" />}
      {tone === 'ready' && <Upload className="size-3 shrink-0 text-emerald-600" />}
      {(tone === 'late' || tone === 'risk') && <CircleAlert className={cn('size-3 shrink-0', tone === 'late' ? 'text-red-600' : 'text-amber-600')} />}
    </button>
  )
}

// The month of what goes out — one client's, a team's, or every client this
// person sees. Drag a post onto a day to schedule or move it; its ticket in
// Task Management moves with it.
export function CalendarView({ clientId }: { clientId?: string }) {
  const [month, setMonth] = useState(() => monthKey(new Date()))
  const [teamId, setTeamId] = useState('')
  const [client, setClient] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [ask, setAsk] = useState<null | { p: CalendarPost; at: Date }>(null)
  const days = useMemo(() => gridDays(month), [month])
  const from = new Date(`${days[0]}T00:00:00+05:30`).toISOString()
  const to = new Date(`${days[41]}T23:59:59+05:30`).toISOString()
  const { data, isLoading } = useCalendar({ from, to, clientId: clientId || client || undefined, teamId: clientId ? undefined : teamId || undefined })
  const move = useHubMutation(({ id, at, moveDue }: { id: string; at: string; moveDue?: boolean }) => setPostDate(id, at, moveDue))
  const all = useMemo(() => [...(data?.entries || []), ...(data?.unscheduled || [])], [data])
  const byDay = useMemo(() => {
    const m = new Map<string, CalendarPost[]>()
    for (const p of data?.entries || []) {
      if (!p.postAt) continue
      const k = keyOf(new Date(p.postAt))
      m.set(k, [...(m.get(k) || []), p])
    }
    return m
  }, [data])
  const today = keyOf(new Date())
  const multi = !clientId && new Set(all.map((p) => p.client?._id)).size > 1

  const doMove = (p: CalendarPost, at: Date, moveDue?: boolean) =>
    move
      .mutateAsync({ id: p._id, at: at.toISOString(), moveDue })
      .then((r) => toast.success(`${p.typeLabel} → ${fmtDate(at.toISOString())}${r.dueMoved ? ' · due date moved with it' : ''}`))
      .catch((err) => toast.error(errorMessage(err, 'Could not move it')))
  const drop = (key: string) => (e: DragEvent) => {
    e.preventDefault()
    setOver(null)
    const id = e.dataTransfer.getData('text/plain')
    const p = all.find((x) => x._id === id)
    if (!p || p.posted) return
    if (p.postAt && keyOf(new Date(p.postAt)) === key) return
    const at = atIst(key, p.postAt ? minuteOf(p.postAt) : 19 * 60)
    // A due date set by hand: ask before moving it.
    if (!p.locked && p.dueSetByHand) return setAsk({ p, at })
    doMove(p, at)
  }
  const dragStart = (p: CalendarPost) => (e: DragEvent) => {
    e.dataTransfer.setData('text/plain', p._id)
    e.dataTransfer.effectAllowed = 'move'
  }

  const unscheduled = data?.unscheduled || []
  const listDays = days.filter((k) => k.startsWith(month) && byDay.get(k)?.length)

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" className="size-8" onClick={() => setMonth((m) => addMonth(m, -1))} aria-label="Month before">
            <ChevronLeft className="size-4" />
          </Button>
          <span className="min-w-36 text-center text-sm font-extrabold">{monthLabel(month)}</span>
          <Button size="icon" variant="outline" className="size-8" onClick={() => setMonth((m) => addMonth(m, 1))} aria-label="Month after">
            <ChevronRight className="size-4" />
          </Button>
          {month !== monthKey(new Date()) && (
            <Button size="sm" variant="ghost" className="h-8" onClick={() => setMonth(monthKey(new Date()))}>
              Today
            </Button>
          )}
        </div>
        {!clientId && (
          <>
            <select value={teamId} onChange={(e) => (setTeamId(e.target.value), setClient(''))} className="h-8 rounded-lg border border-border bg-card px-2 text-xs font-semibold" aria-label="Team">
              <option value="">{data?.seesAll ? 'Every team' : 'All my clients'}</option>
              {(data?.teams || []).map((t) => (
                <option key={t._id} value={t._id}>
                  {t.title}
                </option>
              ))}
            </select>
            <select value={client} onChange={(e) => setClient(e.target.value)} className="h-8 max-w-[14rem] rounded-lg border border-border bg-card px-2 text-xs font-semibold" aria-label="Client">
              <option value="">Every client</option>
              {(data?.clients || [])
                .filter((c) => !teamId || c.team === teamId)
                .map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </>
        )}
        <span className="ml-auto hidden flex-wrap items-center gap-3 text-[11px] text-muted-foreground lg:flex">
          <span className="inline-flex items-center gap-1"><Upload className="size-3 text-emerald-600" /> ready to post</span>
          <span className="inline-flex items-center gap-1"><CircleAlert className="size-3 text-amber-600" /> past its due date</span>
          <span className="inline-flex items-center gap-1"><CircleAlert className="size-3 text-red-600" /> day passed, not posted</span>
          <span className="inline-flex items-center gap-1"><CheckCircle2 className="size-3 text-emerald-600" /> posted</span>
        </span>
      </div>

      {isLoading ? (
        <Skeleton className="h-[32rem] rounded-2xl" />
      ) : (
        <div className="flex flex-wrap items-start gap-3">
          {/* the month — on a computer */}
          <div className="hidden min-w-0 flex-[999_1_640px] overflow-hidden rounded-2xl border border-border bg-card md:block">
            <div className="grid grid-cols-7 border-b border-border bg-secondary/40">
              {WEEKDAYS.map((w) => (
                <div key={w} className="px-2 py-1.5 text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                  {w}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {days.map((k) => {
                const list = byDay.get(k) || []
                const inMonth = k.startsWith(month)
                return (
                  <div
                    key={k}
                    data-day={k}
                    onDragOver={(e) => {
                      e.preventDefault()
                      if (over !== k) setOver(k)
                    }}
                    onDragLeave={() => setOver((o) => (o === k ? null : o))}
                    onDrop={drop(k)}
                    className={cn('grid min-h-28 content-start gap-1 border-r border-b border-border p-1.5 [&:nth-child(7n)]:border-r-0', !inMonth && 'bg-secondary/30', over === k && 'bg-primary/8 ring-2 ring-primary ring-inset')}
                  >
                    <span className={cn('mb-0.5 justify-self-start rounded-full px-1.5 text-[11px] font-bold', k === today ? 'bg-primary text-primary-foreground' : inMonth ? 'text-foreground/80' : 'text-muted-foreground/60')}>{Number(k.slice(8))}</span>
                    {list.map((p) => (
                      <Chip key={p._id} p={p} showClient={multi} onOpen={() => setOpen(p._id)} onDragStart={dragStart(p)} />
                    ))}
                  </div>
                )
              })}
            </div>
          </div>
          {/* the month — on a phone */}
          <div className="grid w-full gap-2 md:hidden">
            {!listDays.length && <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">Nothing dated this month yet.</p>}
            {listDays.map((k) => (
              <section key={k} className="grid gap-1.5 rounded-xl border border-border bg-card p-2.5">
                <h3 className={cn('text-xs font-extrabold', k === today && 'text-primary')}>{new Date(`${k}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'short' })}</h3>
                {(byDay.get(k) || []).map((p) => (
                  <Chip key={p._id} p={p} showClient={multi} onOpen={() => setOpen(p._id)} onDragStart={dragStart(p)} />
                ))}
              </section>
            ))}
          </div>
          {/* not scheduled yet */}
          <aside className="grid w-full min-w-0 flex-[1_1_220px] content-start gap-2 rounded-2xl border border-dashed border-border bg-card/60 p-3 md:max-w-[17rem]">
            <h3 className="flex items-center gap-1.5 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">
              <Inbox className="size-3.5" /> Not scheduled yet · {unscheduled.length}
            </h3>
            {!unscheduled.length ? (
              <p className="text-xs text-muted-foreground">Everything this month has its day.</p>
            ) : (
              <>
                <p className="text-[11px] text-muted-foreground">Drag one onto a day — or open it to pick the day.</p>
                {[...new Map(unscheduled.map((p) => [p.client?._id, p.client])).values()].map((c) => (
                  <div key={c?._id} className="grid gap-1">
                    {multi && (
                      <p className="flex items-center gap-1.5 pt-1 text-[11px] font-bold">
                        <ClientAvatar name={c?.name || ''} logoUrl={c?.logoUrl} size="sm" />
                        {c?.name}
                      </p>
                    )}
                    {unscheduled
                      .filter((p) => p.client?._id === c?._id)
                      .map((p) => (
                        <Chip key={p._id} p={p} showClient={false} onOpen={() => setOpen(p._id)} onDragStart={dragStart(p)} />
                      ))}
                  </div>
                ))}
              </>
            )}
          </aside>
        </div>
      )}
      {open && <PostSheetPanel id={open} open onOpenChange={(v) => !v && setOpen(null)} />}
      <Dialog open={Boolean(ask)} onOpenChange={(v) => !v && setAsk(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Move its due date too?</DialogTitle>
            <DialogDescription>
              {ask && `${ask.p.typeLabel}'s due date was set by hand. Moving it to ${fmtDate(ask.at.toISOString())} would make it due ${fmtDate(dueFor(ask.p.type, ask.at).toISOString())}.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => ask && (doMove(ask.p, ask.at, false), setAsk(null))}>
              Keep the due date
            </Button>
            <Button onClick={() => ask && (doMove(ask.p, ask.at, true), setAsk(null))}>Move it too</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

import { useState } from 'react'
import { Camera, CheckCircle2, ExternalLink, FileClock, Flag, MessageSquare, NotebookPen, Plus, Ticket, UserCog, Users, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useMeetings, useRequests, useShoots, useTimeline, useWork } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { Card, Empty, TicketChip, clock, fmtDate, fmtDay, fmtWhen } from '../bits'
import { MeetingCard } from '../MeetingCard'
import { PointList, rowsOf } from '../PointList'

const Loading = () => <Skeleton className="h-48 rounded-2xl" />

// ---- meetings and their MOMs ------------------------------------------------------------------
export function MeetingsTab({ clientId, clientName, onBook }: { clientId: string; clientName: string; onBook: () => void }) {
  const { data, isLoading } = useMeetings(clientId)
  if (isLoading) return <Loading />
  const now = Date.now()
  const ahead = (data || []).filter((m) => new Date(m.scheduledAt).getTime() > now && m.status !== 'cancelled').reverse()
  const past = (data || []).filter((m) => !ahead.includes(m))
  const firstWithMom = past.find((m) => m.mom)?._id
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Every MOM opens with what is still open from the ones before it, so nothing agreed is forgotten.</p>
        <Button size="sm" onClick={onBook}>
          <Plus className="size-4" /> Book or record a meeting
        </Button>
      </div>
      {!data?.length ? (
        <Empty icon={<NotebookPen className="size-8 text-muted-foreground/30" />}>No meetings yet. Book the next one, or record one already held to write its MOM.</Empty>
      ) : (
        <>
          {ahead.length > 0 && (
            <section className="grid gap-2">
              <h2 className="px-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">Coming up</h2>
              {ahead.map((m) => (
                <MeetingCard key={m._id} meeting={m} clientName={clientName} />
              ))}
            </section>
          )}
          {past.length > 0 && (
            <section className="grid gap-2">
              <h2 className="px-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">Held</h2>
              {past.map((m) => (
                <MeetingCard key={m._id} meeting={m} clientName={clientName} startOpen={m._id === firstWithMom} />
              ))}
            </section>
          )}
        </>
      )}
    </div>
  )
}

// ---- requests --------------------------------------------------------------------------------
export function RequestsTab({ clientId, onRequest }: { clientId: string; onRequest: () => void }) {
  const [state, setState] = useState<'open' | 'done' | 'all'>('open')
  const { data, isLoading } = useRequests({ clientId, state })
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-secondary/70 p-0.5">
          {(['open', 'done', 'all'] as const).map((s) => (
            <button key={s} type="button" onClick={() => setState(s)} className={cn('rounded-md px-3 py-1 text-xs font-bold capitalize', state === s ? 'bg-card shadow-sm' : 'text-muted-foreground')}>
              {s}
            </button>
          ))}
        </div>
        <Button size="sm" onClick={onRequest}>
          <Plus className="size-4" /> Log a request
        </Button>
      </div>
      {isLoading ? (
        <Loading />
      ) : (
        <Card>
          <div className="-mx-3">
            <PointList rows={rowsOf([], data || [])} empty={state === 'open' ? 'No open requests.' : 'None.'} />
          </div>
        </Card>
      )}
    </div>
  )
}

// ---- everything made, month by month --------------------------------------------------------------
export function WorkTab({ clientId }: { clientId: string }) {
  const { data, isLoading } = useWork(clientId)
  const [old, setOld] = useState(false)
  if (isLoading) return <Loading />
  if (!data?.months.length && !data?.oldCalendar.length) return <Empty>Nothing made for them yet.</Empty>
  return (
    <div className="grid gap-4">
      {data.months.map((m) => {
        const done = m.tickets.filter((t) => t.status === 'completed').length
        return (
          <Card key={m.key} title={`${m.label} · ${done} of ${m.tickets.length} done`}>
            <ul className="divide-y divide-border">
              {m.tickets.map((t) => (
                <li key={t._id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm', t.removed && 'opacity-50')}>
                  <span className="w-28 shrink-0 text-xs font-bold text-muted-foreground">{t.kind}</span>
                  <span className="min-w-0 flex-1 truncate font-medium">{t.title}</span>
                  {t.origin && <span className="rounded bg-primary/10 px-1.5 text-[10px] font-bold text-primary">{t.origin === 'mom' ? 'from a MOM' : 'requested'}</span>}
                  <TicketChip t={t} />
                  {t.postedLink && (
                    <a href={t.postedLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:underline">
                      Posted <ExternalLink className="size-3" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        )
      })}
      {data.oldCalendar.length > 0 && (
        <Card title={`From the old calendar · ${data.oldCalendar.length}`} action={<button type="button" onClick={() => setOld((v) => !v)} className="text-xs font-semibold text-primary hover:underline">{old ? 'Hide' : 'Show'}</button>}>
          {old ? (
            <ul className="divide-y divide-border">
              {data.oldCalendar.map((o) => (
                <li key={o._id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                  <span className="w-24 shrink-0 text-xs text-muted-foreground">{fmtDate(o.scheduledDate)}</span>
                  <span className="w-28 shrink-0 font-semibold">{o.label}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{o.postingName || o.caption || '—'}</span>
                  <span className="text-xs">{o.stage}</span>
                  {o.postingLink && (
                    <a href={o.postingLink} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary hover:underline">
                      Link
                    </a>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">What the old Client Management calendar held for them — kept as it was, read-only.</p>
          )}
        </Card>
      )}
    </div>
  )
}

// ---- shoots -----------------------------------------------------------------------------------
export function ShootsTab({ clientId }: { clientId: string }) {
  const { data, isLoading } = useShoots(clientId)
  if (isLoading) return <Loading />
  if (!data?.length) return <Empty icon={<Camera className="size-8 text-muted-foreground/30" />}>No shoots for them yet. Shoots are planned in Task Management → Shoots.</Empty>
  return (
    <ul className="grid gap-2">
      {data.map((s) => (
        <li key={s._id} className={cn('flex flex-wrap gap-3 rounded-2xl border border-border bg-card p-3.5', s.status === 'cancelled' && 'opacity-60')}>
          <div className="grid w-24 shrink-0 content-start text-sm">
            <span className="font-extrabold">{fmtDay(`${s.day}T12:00:00+05:30`)}</span>
            <span className="text-xs text-muted-foreground">
              {clock(s.startMin)} – {clock(s.endMin)}
            </span>
          </div>
          <div className="grid min-w-0 flex-1 gap-1 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold uppercase', s.status === 'done' ? 'bg-emerald-500/12 text-emerald-700' : s.status === 'planned' ? 'bg-blue-500/12 text-blue-700' : 'bg-slate-500/12 text-slate-600')}>{s.status}</span>
              {s.location && <span className="text-xs text-muted-foreground">{s.location}</span>}
              {s.otherClients > 0 && <span className="text-xs text-muted-foreground">+ {s.otherClients} reel{s.otherClients === 1 ? '' : 's'} of other clients</span>}
            </div>
            <ul className="grid gap-0.5">
              {s.reels.map((r) => (
                <li key={r.ticket} className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-muted-foreground">{r.code}</span>
                  <span className="min-w-0 flex-1 truncate">{r.title}</span>
                  {r.status === 'shot' && <CheckCircle2 className="size-3.5 text-emerald-600" />}
                  {r.status === 'not_shot' && <XCircle className="size-3.5 text-pink-600" />}
                </li>
              ))}
            </ul>
            {s.people.length > 0 && (
              <p className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Users className="size-3" /> {s.people.join(', ')}
              </p>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

// ---- the timeline -------------------------------------------------------------------------------
const ICON: Record<string, typeof Flag> = { meeting: NotebookPen, mom: NotebookPen, point: Flag, request: MessageSquare, team: UserCog, contact: UserCog, profile: FileClock, posted: CheckCircle2, done: CheckCircle2, rejected: XCircle }
export function TimelineTab({ clientId }: { clientId: string }) {
  const { data, isLoading } = useTimeline(clientId)
  if (isLoading) return <Loading />
  if (!data?.length) return <Empty>Nothing recorded yet.</Empty>
  return (
    <ol className="relative grid gap-0 border-l-2 border-border pl-5">
      {data.map((e, i) => {
        const Icon = ICON[e.kind] || Ticket
        return (
          <li key={i} className="relative py-2">
            <span className={cn('absolute top-2.5 -left-[1.95rem] grid size-6 place-items-center rounded-full border-2 border-card', e.kind === 'posted' || e.kind === 'done' ? 'bg-emerald-500 text-white' : e.kind === 'rejected' ? 'bg-red-500 text-white' : 'bg-secondary text-foreground/70')}>
              <Icon className="size-3" />
            </span>
            <p className="text-sm">
              {e.text}
              {e.link && (
                <a href={e.link} target="_blank" rel="noreferrer" className="ml-1.5 inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:underline">
                  View <ExternalLink className="size-3" />
                </a>
              )}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {fmtWhen(e.at)}
              {e.by ? ` · ${e.by}` : ''}
            </p>
          </li>
        )
      })}
    </ol>
  )
}

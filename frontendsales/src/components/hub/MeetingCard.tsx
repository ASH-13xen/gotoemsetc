import { useState } from 'react'
import { toast } from 'sonner'
import { CalendarX2, ChevronDown, ExternalLink, MapPin, PenLine, Users, Video } from 'lucide-react'
import { cancelMeeting, errorMessage, type Meeting } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { useHubMutation } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { MeetingDialog } from './MeetingDialog'
import { MomSheet } from './MomSheet'
import { PointList, rowsOf } from './PointList'
import { fmtDate, fmtTime, relDay } from './bits'

const TZ = 'Asia/Kolkata'

function DateBlock({ iso, muted }: { iso: string; muted?: boolean }) {
  const d = new Date(iso)
  return (
    <div className={cn('grid w-14 shrink-0 place-items-center rounded-xl py-1.5 text-center', muted ? 'bg-secondary text-muted-foreground' : 'bg-primary/10 text-primary')}>
      <span className="text-[10px] font-bold uppercase">{d.toLocaleDateString('en-IN', { timeZone: TZ, month: 'short' })}</span>
      <span className="text-xl leading-none font-black">{d.toLocaleDateString('en-IN', { timeZone: TZ, day: 'numeric' })}</span>
      <span className="text-[10px] font-semibold">{d.toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'short' })}</span>
    </div>
  )
}

export function MeetingCard({ meeting: m, clientName, startOpen = false }: { meeting: Meeting; clientName: string; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen)
  const [dlg, setDlg] = useState<null | 'mom' | 'edit'>(null)
  const cancel = useHubMutation(() => cancelMeeting(m._id, ''))
  const cancelled = m.status === 'cancelled'
  const ahead = new Date(m.scheduledAt) > new Date()
  const late = m.momDue && m.momLateDays > 0
  return (
    <article className={cn('rounded-2xl border bg-card', m.momDue ? (late ? 'border-red-300' : 'border-amber-300') : 'border-border', cancelled && 'opacity-60')}>
      <div className="flex gap-3 p-3.5">
        <DateBlock iso={m.scheduledAt} muted={!ahead} />
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-[15px] font-extrabold">{m.title || 'Meeting'}</h3>
            {cancelled ? (
              <span className="rounded-full bg-slate-500/12 px-2 py-0.5 text-[10px] font-bold tracking-wider text-slate-600 uppercase">Cancelled</span>
            ) : m.mom ? (
              <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold tracking-wider text-emerald-700 uppercase">MOM written</span>
            ) : m.momDue ? (
              <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider uppercase', late ? 'bg-red-500/12 text-red-700' : 'bg-amber-500/15 text-amber-800')}>
                MOM due{late ? ` · ${m.momLateDays} day${m.momLateDays === 1 ? '' : 's'} late` : ''}
              </span>
            ) : ahead ? (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold tracking-wider text-primary uppercase">{relDay(m.scheduledAt)}</span>
            ) : null}
          </div>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            <span>
              {fmtTime(m.scheduledAt)} · {m.durationMin < 60 ? `${m.durationMin} min` : `${m.durationMin / 60} h`}
            </span>
            <span className="inline-flex items-center gap-1">
              {m.meetingType === 'online' ? <Video className="size-3" /> : <MapPin className="size-3" />}
              {m.meetingType === 'online' ? (
                m.meetingLink ? (
                  <a href={m.meetingLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-primary hover:underline">
                    Join link <ExternalLink className="size-3" />
                  </a>
                ) : (
                  'Online'
                )
              ) : (
                m.location || 'In person'
              )}
            </span>
            {(m.participants.length > 0 || m.clientAttendees.length > 0) && (
              <span className="inline-flex min-w-0 items-center gap-1">
                <Users className="size-3 shrink-0" />
                <span className="truncate">{[...m.participants.map((p) => p.name), ...m.clientAttendees].join(', ')}</span>
              </span>
            )}
          </p>
          {m.calendarNote && !cancelled && <p className="text-[11px] text-amber-700">{m.calendarNote}</p>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {!cancelled && !ahead && (
            <Button size="sm" variant={m.mom ? 'outline' : 'default'} onClick={() => setDlg('mom')}>
              <PenLine className="size-3.5" />
              {m.mom ? 'Update MOM' : 'Write MOM'}
            </Button>
          )}
          {!cancelled && ahead && (
            <div className="flex gap-1">
              <Button size="sm" variant="outline" onClick={() => setDlg('edit')}>
                Change
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-red-600"
                disabled={cancel.isPending}
                onClick={() => {
                  if (window.confirm('Cancel this meeting? It comes off everyone’s calendar.')) cancel.mutateAsync(undefined).then(() => toast.success('Cancelled')).catch((err) => toast.error(errorMessage(err, 'Could not cancel it')))
                }}
              >
                <CalendarX2 className="size-3.5" />
              </Button>
            </div>
          )}
          {m.mom && (
            <button type="button" onClick={() => setOpen((v) => !v)} className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground" aria-expanded={open}>
              {open ? 'Hide' : 'Show'} MOM
              <ChevronDown className={cn('size-3.5 transition', open && 'rotate-180')} />
            </button>
          )}
        </div>
      </div>
      {m.mom && open && (
        <div className="grid gap-4 border-t border-border px-4 py-4 sm:pl-[5.25rem]">
          {m.mom.summary && <p className="text-sm leading-relaxed whitespace-pre-wrap">{m.mom.summary}</p>}
          {m.mom.decisions.length > 0 && (
            <div>
              <h4 className="mb-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">Decisions</h4>
              <ul className="grid list-disc gap-0.5 pl-5 text-sm">
                {m.mom.decisions.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            </div>
          )}
          {m.mom.carried.length > 0 && (
            <div>
              <h4 className="mb-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">Gone over from earlier · {m.mom.carried.length}</h4>
              <ul className="grid gap-0.5 text-sm">
                {m.mom.carried.map((c) => (
                  <li key={c.item} className="flex flex-wrap items-baseline gap-x-2">
                    <span className={cn('size-1.5 shrink-0 translate-y-[-2px] rounded-full', c.state === 'done' ? 'bg-emerald-500' : 'bg-amber-500')} />
                    <span className="font-medium">{c.text}</span>
                    <span className="text-xs text-muted-foreground">
                      {c.state === 'done' ? 'done then' : `open ${Math.floor(c.ageDays)} d`}
                      {c.note ? ` — ${c.note}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {m.mom.oldActionItems.length > 0 && (
            <ul className="grid list-disc gap-0.5 pl-5 text-sm">
              {m.mom.oldActionItems.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          )}
          <div>
            <h4 className="mb-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">Action points · {m.items.filter((i) => i.state !== 'removed').length}</h4>
            <div className="-mx-3">
              <PointList rows={rowsOf(m.items.filter((i) => i.state !== 'removed'))} empty="No action points." />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Written by {m.mom.writtenBy?.name || 'someone'} on {fmtDate(m.mom.writtenAt)}
            {m.mom.editedAt ? ` · updated by ${m.mom.editedBy?.name || 'someone'} on ${fmtDate(m.mom.editedAt)}` : ''}
          </p>
        </div>
      )}
      {dlg === 'mom' && <MomSheet meeting={m} clientName={clientName} open onOpenChange={(v) => !v && setDlg(null)} />}
      {dlg === 'edit' && <MeetingDialog clientId={m.client} meeting={m} open onOpenChange={(v) => !v && setDlg(null)} />}
    </article>
  )
}

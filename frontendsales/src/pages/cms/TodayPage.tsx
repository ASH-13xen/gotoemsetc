import { useState } from 'react'
import { toast } from 'sonner'
import { CalendarCheck2, CheckCircle2, ChevronLeft, ChevronRight, Copy, ExternalLink, Loader2, MapPin, Music2, PenLine, Tag, Users } from 'lucide-react'
import { errorMessage, markPosted, type CalendarPost } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { CmsNav } from '@/components/hub/CmsNav'
import { ClientAvatar, Empty, TicketChip } from '@/components/hub/bits'
import { PostSheetPanel, copy, fullCaption } from '@/components/hub/PostSheet'
import { useHubMutation, useToday } from '@/hooks/useHub'
import { cn } from '@/lib/utils'

const TZ = 'Asia/Kolkata'
const keyOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d)
const shift = (key: string, n: number) => keyOf(new Date(new Date(`${key}T12:00:00+05:30`).getTime() + n * 86_400_000))
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true })

function PostedDialog({ p, open, onOpenChange }: { p: CalendarPost; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [link, setLink] = useState('')
  const save = useHubMutation(() => markPosted(p._id, link.trim()))
  const valid = /^https?:\/\/\S+$/i.test(link.trim())
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Posted — {p.typeLabel}</DialogTitle>
          <DialogDescription>Paste the live link. Its ticket is finished in Task Management; your time on it waits under Time → Hours to confirm.</DialogDescription>
        </DialogHeader>
        <Input autoFocus value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://instagram.com/p/…" />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!valid || save.isPending}
            onClick={() =>
              save
                .mutateAsync(undefined)
                .then(() => {
                  toast.success('Marked posted')
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not mark it posted')))
            }
          >
            {save.isPending && <Loader2 className="size-4 animate-spin" />}
            Mark posted
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Field({ icon: Icon, label, value }: { icon: typeof Tag; label: string; value?: string }) {
  if (!value) return null
  return (
    <button type="button" onClick={() => copy(value, `${label} copied`)} className="group flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left text-xs hover:bg-secondary" title={`Copy ${label.toLowerCase()}`}>
      <Icon className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="shrink-0 font-semibold text-muted-foreground">{label}</span>
      <span className="min-w-0 flex-1 truncate">{value}</span>
      <Copy className="size-3 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
    </button>
  )
}

function PostCard({ p }: { p: CalendarPost }) {
  const [dlg, setDlg] = useState<null | 'posted' | 'edit'>(null)
  const s = p.post || {}
  const caption = fullCaption(s)
  return (
    <article className={cn('grid gap-3 rounded-2xl border bg-card p-4', p.posted ? 'border-emerald-300/60' : p.readyToPost ? 'border-primary/40' : 'border-border')}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="grid w-16 shrink-0 text-center">
          <span className="text-lg font-black tabular-nums">{p.postAt ? timeOf(p.postAt).replace(' ', '') : '—'}</span>
        </div>
        <ClientAvatar name={p.client?.name || ''} logoUrl={p.client?.logoUrl} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-extrabold">{p.client?.name}</p>
          <p className="text-xs text-muted-foreground">
            {p.typeLabel}
            {(s.platforms || []).length ? ` · ${(s.platforms || []).map((x) => x[0].toUpperCase() + x.slice(1)).join(' + ')}` : ''}
          </p>
        </div>
        {p.posted ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/12 px-2.5 py-1 text-xs font-bold text-emerald-700">
            <CheckCircle2 className="size-3.5" /> Posted
          </span>
        ) : p.readyToPost ? (
          <Button size="sm" onClick={() => setDlg('posted')}>
            <CalendarCheck2 className="size-4" /> Mark posted
          </Button>
        ) : p.scheduled ? (
          <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary" title="Task Management holds a scheduled post until its time">
            Scheduled — opens {p.opensAt ? timeOf(p.opensAt) : 'soon'}
          </span>
        ) : (
          <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-800">Waiting: {p.nextStepLabel || p.stageLabel}</span>
        )}
      </div>
      {caption ? (
        <div className="rounded-xl bg-secondary/50 p-3">
          <p className="line-clamp-4 text-sm whitespace-pre-wrap">{caption}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => copy(caption, 'Caption and hashtags copied')}>
              <Copy className="size-3.5" /> Caption + hashtags
            </Button>
            {s.hashtags && (
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => copy(s.hashtags || '', 'Hashtags copied')}>
                <Copy className="size-3.5" /> Hashtags
              </Button>
            )}
          </div>
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-amber-400 px-3 py-2 text-xs font-semibold text-amber-800">No caption yet — add it before it goes out.</p>
      )}
      <div className="grid gap-0.5">
        <Field icon={Music2} label="Audio" value={s.audio} />
        <Field icon={Users} label="Collab" value={s.collabs} />
        <Field icon={Tag} label="Tags" value={s.tags} />
        <Field icon={MapPin} label="Location" value={s.location} />
      </div>
      {s.notes && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-900">{s.notes}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <TicketChip t={p} />
        {s.mediaUrl && (
          <a href={s.mediaUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-semibold hover:bg-secondary">
            The file <ExternalLink className="size-3" />
          </a>
        )}
        {p.postedLink && (
          <a href={p.postedLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
            Live post <ExternalLink className="size-3" />
          </a>
        )}
        <Button size="sm" variant="ghost" className="ml-auto h-7 text-xs" onClick={() => setDlg('edit')}>
          <PenLine className="size-3.5" /> Details
        </Button>
      </div>
      {dlg === 'posted' && <PostedDialog p={p} open onOpenChange={(v) => !v && setDlg(null)} />}
      {dlg === 'edit' && <PostSheetPanel id={p._id} open onOpenChange={(v) => !v && setDlg(null)} />}
    </article>
  )
}

// What goes out today across the clients you look after — with everything
// needed to post it, one tap to copy each part, and "Mark posted".
export default function TodayPage() {
  const [day, setDay] = useState(() => keyOf(new Date()))
  const [teamId, setTeamId] = useState('')
  const { data, isLoading } = useToday({ day, teamId: teamId || undefined })
  const posts = data?.posts || []
  const ready = posts.filter((p) => !p.posted && p.scheduled)
  const waiting = posts.filter((p) => !p.posted && !p.scheduled)
  const done = posts.filter((p) => p.posted)
  const isToday = day === keyOf(new Date())
  return (
    <>
      <CmsNav />
      <main className="mx-auto grid w-full max-w-3xl gap-4 px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">{new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <h1 className="text-2xl font-black tracking-tight">{isToday ? 'Posting today' : 'Posting'}</h1>
            <p className="text-sm text-muted-foreground">{isLoading ? 'Loading…' : posts.length ? `${posts.length} to go out · ${done.length} posted` : 'Nothing goes out this day.'}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <Button size="icon" variant="outline" className="size-8" onClick={() => setDay((d) => shift(d, -1))} aria-label="Day before">
              <ChevronLeft className="size-4" />
            </Button>
            {!isToday && (
              <Button size="sm" variant="ghost" className="h-8" onClick={() => setDay(keyOf(new Date()))}>
                Today
              </Button>
            )}
            <Button size="icon" variant="outline" className="size-8" onClick={() => setDay((d) => shift(d, 1))} aria-label="Day after">
              <ChevronRight className="size-4" />
            </Button>
            {(data?.teams.length || 0) > 1 && (
              <select value={teamId} onChange={(e) => setTeamId(e.target.value)} className="ml-1 h-8 rounded-lg border border-border bg-card px-2 text-xs font-semibold" aria-label="Team">
                <option value="">{data?.seesAll ? 'Every team' : 'All my clients'}</option>
                {data?.teams.map((t) => (
                  <option key={t._id} value={t._id}>
                    {t.title}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
        {isLoading ? (
          <Skeleton className="h-64 rounded-2xl" />
        ) : !posts.length ? (
          <Empty icon={<CalendarCheck2 className="size-8 text-muted-foreground/30" />}>Nothing is set to go out {isToday ? 'today' : 'this day'}. Posts get their day on the Calendar.</Empty>
        ) : (
          <>
            {[
              ['Scheduled', ready],
              ['Not ready yet', waiting],
              ['Posted', done],
            ].map(([title, list]) =>
              (list as CalendarPost[]).length ? (
                <section key={title as string} className="grid gap-2">
                  <h2 className="px-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">
                    {title as string} · {(list as CalendarPost[]).length}
                  </h2>
                  {(list as CalendarPost[]).map((p) => (
                    <PostCard key={p._id} p={p} />
                  ))}
                </section>
              ) : null
            )}
          </>
        )}
      </main>
    </>
  )
}

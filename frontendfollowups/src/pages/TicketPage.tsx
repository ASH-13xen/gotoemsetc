import { useState, type ReactNode } from 'react'
import { ClientName, CmsLink, CmsOrigin } from '@/components/tickets/CmsLinks'
import { Link, useParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ArrowLeft, ExternalLink, Link2, Loader2, Pencil, Repeat2, Send, ShieldCheck, UserRoundCog } from 'lucide-react'
import { TicketNav } from '@/components/layout/TicketNav'
import { TicketStub } from '@/components/tickets/TicketStub'
import { StepTrail } from '@/components/tickets/StepTrail'
import { StepDurations } from '@/components/tickets/StepDurations'
import { TicketRecord } from '@/components/tickets/TicketRecord'
import { MoveButtons, NoteDialog } from '@/components/tickets/TicketActions'
import { HoldButton, PeoplePanel, TicketHours, TimerButton, WorkReassignDialog, WorkStatus } from '@/components/tickets/WorkPanels'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DateTimePicker } from '@/components/shared/DateTimePicker'
import {
  addTicketLink,
  advanceTicket,
  commentTicket,
  editTicket,
  errorMessage,
  reassignTicket,
  rejectTicket,
  reviewTicket,
  sendBackTicket,
  stopTicketRepeat,
  REPEAT_LABEL,
  type Quadrant,
  type Ticket,
  type TicketRepeatInfo,
} from '@/api/tickets.api'
import { useTicket, useTicketMeta, useTicketMutation } from '@/hooks/useTickets'
import { fmtDateTime, fmtDuration } from '@/lib/ticketFormat'
import { QuadrantPicker, quadrantLabel } from '@/components/tickets/Quadrant'
import { ticketStub } from '@/lib/stubData'
import { cn } from '@/lib/utils'

function Panel({ title, children, action, className }: { title: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <section className={cn('min-w-0 rounded-2xl bg-card p-5 ring-1 ring-border', className)}>
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-xs font-black uppercase tracking-[0.2em] text-muted-foreground">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

const toLocal = (iso: string) => {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

function EditDialog({ t, open, onOpenChange }: { t: Ticket; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [title, setTitle] = useState(t.title)
  const [description, setDescription] = useState(t.description)
  const [quadrant, setQuadrant] = useState<Quadrant | null>(t.quadrant)
  const [clientName, setClientName] = useState(t.clientName)
  const [due, setDue] = useState(toLocal(t.dueAt))
  const [note, setNote] = useState('')
  const save = useTicketMutation((input: Parameters<typeof editTicket>[1]) => editTicket(t._id, input))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit {t.code}</DialogTitle>
          <DialogDescription>Every change is kept in the record with its old and new value.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label>Details</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label>Due</Label>
              <DateTimePicker value={due} onChange={setDue} />
            </div>
            <div className="grid gap-1.5">
              <Label>Client name</Label>
              <Input value={clientName} onChange={(e) => setClientName(e.target.value)} />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label>Matrix — important × urgent</Label>
            <QuadrantPicker value={quadrant} onChange={setQuadrant} compact />
          </div>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why the change? (optional, kept in the record)" rows={2} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={save.isPending || !title.trim()}
            onClick={async () => {
              try {
                await save.mutateAsync({ title, description, quadrant, clientName, dueAt: new Date(due).toISOString(), note: note || undefined })
                toast.success('Saved')
                onOpenChange(false)
              } catch (err) {
                toast.error(errorMessage(err, 'Could not save'))
              }
            }}
          >
            {save.isPending && <Loader2 className="size-4 animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ReassignDialog({ t, open, onOpenChange }: { t: Ticket; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { data: meta } = useTicketMeta()
  const reached = t.trail.findIndex((s) => s.current)
  // The roles/steps still ahead that someone was picked for.
  const options: { value: string; label: string }[] =
    t.pipeline === 'simple'
      ? reached < 1
        ? [{ value: 'raisedFor', label: 'Assignee' }]
        : []
      : t.pipeline === 'custom'
        ? t.customSteps.filter((s) => t.trail.findIndex((x) => x.key === s.key) > reached).map((s) => ({ value: `step:${s.key}`, label: s.label }))
        : t.pipeline === 'post'
          ? [{ value: 'designer', label: 'Social Media Manager' }]
          : t.pipeline === 'reel'
            ? [
                { value: 'shooter', label: 'Videographer' },
                { value: 'editor', label: 'Video Editor' },
                { value: 'contentManager', label: 'Content Manager' },
              ]
            : []
  const [which, setWhich] = useState(options[0]?.value || '')
  const [person, setPerson] = useState('')
  const [note, setNote] = useState('')
  const save = useTicketMutation((input: Parameters<typeof reassignTicket>[1]) => reassignTicket(t._id, input))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Hand a step to someone else</DialogTitle>
          <DialogDescription>Only steps not reached yet, and only people in your box or below.</DialogDescription>
        </DialogHeader>
        {options.length === 0 ? (
          <p className="text-sm text-muted-foreground">There's nothing left to reassign on this ticket.</p>
        ) : (
          <div className="grid gap-3">
            <Select value={which} onValueChange={setWhich}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {options.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={person || undefined} onValueChange={setPerson}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Choose the person" />
              </SelectTrigger>
              <SelectContent>
                {meta?.raisable.map((p) => (
                  <SelectItem key={p._id} value={p._id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why? (optional, kept in the record)" rows={2} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {options.length > 0 && (
            <Button
              disabled={!person || save.isPending}
              onClick={async () => {
                try {
                  await save.mutateAsync({
                    employeeId: person,
                    note: note || undefined,
                    ...(which.startsWith('step:') ? { stepKey: which.slice(5) } : which === 'raisedFor' ? {} : { field: which }),
                  })
                  toast.success('Reassigned')
                  onOpenChange(false)
                } catch (err) {
                  toast.error(errorMessage(err, 'Could not reassign'))
                }
              }}
            >
              Reassign
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function TicketPage() {
  const { id } = useParams()
  const { data: t, isLoading, error } = useTicket(id)
  const { data: meta } = useTicketMeta()
  const [dialog, setDialog] = useState<null | 'edit' | 'reassign' | 'review'>(null)
  const [comment, setComment] = useState('')
  const [linkUrl, setLinkUrl] = useState('')
  const [linkLabel, setLinkLabel] = useState('')
  const advance = useTicketMutation((note: string) => advanceTicket(id!, note || undefined))
  const back = useTicketMutation((note: string) => sendBackTicket(id!, note))
  const reject = useTicketMutation((reason: string) => rejectTicket(id!, reason))
  const review = useTicketMutation((note: string) => reviewTicket(id!, note || undefined))
  const addComment = useTicketMutation((text: string) => commentTicket(id!, text))
  const addLink = useTicketMutation(({ url, label }: { url: string; label: string }) => addTicketLink(id!, url, label || undefined))

  if (isLoading)
    return (
      <>
        <TicketNav />
        <main className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6">
          <Skeleton className="h-64 rounded-2xl bg-secondary/50" />
        </main>
      </>
    )
  if (!t)
    return (
      <>
        <TicketNav />
        <main className="mx-auto max-w-7xl px-4 py-10 text-center text-sm text-muted-foreground">{errorMessage(error, 'Ticket not found')}</main>
      </>
    )

  const nextIdx = t.trail.findIndex((s) => s.current) + 1
  const nextColor = t.trail[nextIdx]?.color

  return (
    <>
      <TicketNav />
      <main className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6">
        <Link to="/tickets" className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" />
          All tickets
        </Link>

        <TicketStub d={ticketStub(t)} hero />

        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-[280px] flex-1">
            {t.isWork && <WorkStatus t={t} />}
            <MoveButtons
              ticket={t}
              can={t.can}
              nextStepLabel={t.nextStepLabel}
              nextColor={nextColor}
              actingAs={t.actingAs}
              onAdvance={async (n) => {
                await advance.mutateAsync(n)
                toast.success('Moved on')
              }}
              onSendBack={async (n) => {
                await back.mutateAsync(n)
                toast.success('Sent back')
              }}
              onReject={async (r) => {
                await reject.mutateAsync(r)
                toast.success('Rejected')
              }}
            />
            {!t.can.act && t.status === 'open' && !t.locked && !t.parkedIn && (
              <div className="rounded-2xl bg-secondary/40 p-4 text-sm ring-1 ring-border">
                Waiting on <span className="font-bold">{t.waitingOn.length ? t.waitingOn.join(', ') : t.waitingOnLabel}</span> for “{t.nextStepLabel}”.
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {t.can.edit && (
              <Button variant="outline" onClick={() => setDialog('edit')}>
                <Pencil className="size-4" />
                Edit
              </Button>
            )}
            {t.isWork && <TimerButton t={t} />}
            {t.isWork && <HoldButton t={t} />}
            {(t.isWork ? t.can.reassign : t.can.edit) && (
              <Button variant="outline" onClick={() => setDialog('reassign')}>
                <UserRoundCog className="size-4" />
                Reassign
              </Button>
            )}
            {t.can.review && (
              <Button onClick={() => setDialog('review')}>
                <ShieldCheck className="size-4" />
                Mark reviewed
              </Button>
            )}
          </div>
          {t.repeat && <RepeatStrip repeat={t.repeat} />}
        </div>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
          <div className="grid min-w-0 grid-cols-1 gap-6">
            {t.post && (t.post.caption || t.post.hashtags) && (
              <Panel title="What goes out with it">
                {t.post.caption && <p className="text-sm whitespace-pre-wrap">{t.post.caption}</p>}
                {t.post.hashtags && <p className="mt-2 text-sm text-primary">{t.post.hashtags}</p>}
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                  {(
                    [
                      ['Audio', t.post.audio],
                      ['Collaborators', t.post.collabs],
                      ['Tagged', t.post.tags],
                      ['Location', t.post.location],
                      ['Platforms', (t.post.platforms || []).join(', ')],
                    ] as [string, string | undefined][]
                  )
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k}>
                        <dt className="font-semibold tracking-wider text-muted-foreground uppercase">{k}</dt>
                        <dd className="mt-0.5 font-medium">{v}</dd>
                      </div>
                    ))}
                </dl>
                {t.client && (
                  <CmsLink to={`/cms/clients/${t.client}?tab=calendar`} className="mt-3 inline-flex text-xs font-semibold text-primary hover:underline">
                    Edit it in the CMS →
                  </CmsLink>
                )}
              </Panel>
            )}
            <Panel title="Details">
              <CmsOrigin t={t} className="mb-3" />
              {t.description ? <p className="whitespace-pre-wrap text-sm leading-relaxed">{t.description}</p> : <p className="text-sm text-muted-foreground">No details given.</p>}
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                {([
                  ['Raised by', t.raisedBy.name],
                  ['For', `${t.raisedFor.name || '—'}${t.raisedFor.designation ? ` · ${t.raisedFor.designation}` : ''}`],
                  ['Raised', fmtDateTime(t.createdAt)],
                  ['Due', fmtDateTime(t.dueAt)],
                  ['Pipeline', t.pipelineName],
                  ['Matrix', quadrantLabel(t.quadrant)],
                  ['Team', t.team?.title || '—'],
                  ['Client', t.clientName ? <ClientName t={t} /> : '—'],
                  ...(t.pipeline === 'general' ? [['Approver', t.approver?.name || t.raisedBy.name || '—']] : []),
                  ...(t.postAt || t.scheduledFor ? [['Posting', fmtDateTime((t.postAt || t.scheduledFor)!)]] : []),
                  ...(t.carriedOver ? [['Carried over', `From ${t.deliverable?.month || 'last month'}`]] : []),
                  ...(t.completedAt ? [['Completed', fmtDateTime(t.completedAt)]] : []),
                  ...(t.rejectedAt ? [['Rejected', fmtDateTime(t.rejectedAt)]] : []),
                  ['Times sent back', String(t.metrics.reverts)],
                ] as [string, ReactNode][]).map(([k, v]) => (
                  <div key={k}>
                    <dt className="font-semibold uppercase tracking-wider text-muted-foreground">{k}</dt>
                    <dd className="mt-0.5 font-medium text-foreground">{v}</dd>
                  </div>
                ))}
              </dl>
            </Panel>

            <Panel title="Pipeline">
              <StepTrail trail={t.trail} labels />
            </Panel>

            {t.isWork && (
              <Panel title="People">
                <PeoplePanel t={t} />
              </Panel>
            )}

            {/* Hours on a ticket: the CEO and admin only. */}
            {t.isWork && meta?.me.seesEveryone && (
              <Panel title="Hours worked" action={<span className="text-[11px] text-muted-foreground">confirmed at each hand-over</span>}>
                <TicketHours t={t} />
              </Panel>
            )}

            <Panel title="Time at each step">
              <StepDurations trail={t.trail} stepMs={t.metrics.stepMs} />
              {t.completedAt && <p className="mt-3 text-xs text-muted-foreground">Raised to completed in {fmtDuration(new Date(t.completedAt).getTime() - new Date(t.createdAt).getTime())}.</p>}
            </Panel>

            <Panel title="Links">
              {t.links.length === 0 ? (
                <p className="text-xs text-muted-foreground">No links yet — add where the work lives.</p>
              ) : (
                <ul className="grid gap-2">
                  {t.links.map((l) => (
                    <li key={l._id} className="flex items-center gap-2 text-sm">
                      <Link2 className="size-4 shrink-0 text-muted-foreground" />
                      <a href={l.url} target="_blank" rel="noreferrer" className="min-w-0 truncate font-medium text-primary hover:underline">
                        {l.label || l.url}
                      </a>
                      <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
                      <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{l.by}</span>
                    </li>
                  ))}
                </ul>
              )}
              <form
                className="mt-3 flex flex-wrap gap-2"
                onSubmit={async (e) => {
                  e.preventDefault()
                  try {
                    await addLink.mutateAsync({ url: linkUrl, label: linkLabel })
                    setLinkUrl('')
                    setLinkLabel('')
                  } catch (err) {
                    toast.error(errorMessage(err, 'Could not add the link'))
                  }
                }}
              >
                <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://…" className="min-w-0 flex-[2]" />
                <Input value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} placeholder="Label" className="min-w-0 flex-1" />
                <Button type="submit" variant="outline" disabled={!linkUrl || addLink.isPending}>
                  Add
                </Button>
              </form>
            </Panel>

            {t.ceoReviewedAt && (
              <Panel title="CEO review">
                <p className="text-sm">
                  Reviewed by <span className="font-bold">{t.ceoReviewedBy}</span> on {fmtDateTime(t.ceoReviewedAt)}.
                </p>
                {t.ceoReviewNote && <p className="mt-2 rounded-lg bg-secondary/50 px-3 py-2 text-sm italic">{t.ceoReviewNote}</p>}
              </Panel>
            )}
          </div>

          <Panel title="The record" action={<span className="text-[11px] text-muted-foreground">{t.record?.length || 0} entries · nothing here can be changed</span>}>
            <form
              className="mb-6 grid gap-2"
              onSubmit={async (e) => {
                e.preventDefault()
                if (!comment.trim()) return
                try {
                  await addComment.mutateAsync(comment.trim())
                  setComment('')
                } catch (err) {
                  toast.error(errorMessage(err, 'Could not add the comment'))
                }
              }}
            >
              <Textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Add a comment to the record…" rows={2} />
              <Button type="submit" size="sm" className="justify-self-end" disabled={!comment.trim() || addComment.isPending}>
                <Send className="size-3.5" />
                Add comment
              </Button>
            </form>
            <TicketRecord record={t.record || []} />
          </Panel>
        </div>
      </main>

      {dialog === 'edit' && <EditDialog t={t} open onOpenChange={(v) => !v && setDialog(null)} />}
      {dialog === 'reassign' &&
        (t.isWork ? <WorkReassignDialog t={t} open onOpenChange={(v) => !v && setDialog(null)} /> : <ReassignDialog t={t} open onOpenChange={(v) => !v && setDialog(null)} />)}
      <NoteDialog
        open={dialog === 'review'}
        onOpenChange={(v) => setDialog(v ? 'review' : null)}
        title={`Review ${t.code}`}
        description="Marks this submitted ticket as reviewed. Your note is kept in the record."
        confirmLabel="Mark reviewed"
        onConfirm={async (n) => {
          await review.mutateAsync(n)
          toast.success('Reviewed')
        }}
      />
    </>
  )
}

// A repeating ticket: how it repeats, when the next copy comes, and — for the
// person who set it up, the CEO or admin — a way to stop it.
function RepeatStrip({ repeat }: { repeat: TicketRepeatInfo }) {
  const stop = useTicketMutation(() => stopTicketRepeat(repeat._id))
  const [confirming, setConfirming] = useState(false)
  return (
    <div className={cn('flex flex-wrap items-center gap-3 rounded-2xl p-3 text-sm ring-1', repeat.active ? 'bg-violet-500/8 ring-violet-500/30' : 'bg-secondary/40 ring-border')}>
      <Repeat2 className={cn('size-4', repeat.active ? 'text-violet-600' : 'text-muted-foreground')} />
      <span className="min-w-0 flex-1">
        <b>{REPEAT_LABEL[repeat.repeat]}</b>
        {repeat.active
          ? ` · next copy ${repeat.nextAt ? fmtDateTime(repeat.nextAt) : 'soon'} · ${repeat.raisedCount} raised so far`
          : ` · stopped${repeat.stoppedAt ? ` ${fmtDateTime(repeat.stoppedAt)}` : ''} after ${repeat.raisedCount}`}
      </span>
      {repeat.canStop &&
        (confirming ? (
          <span className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
              Keep it
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={stop.isPending}
              onClick={() =>
                stop
                  .mutateAsync(undefined)
                  .then(() => toast.success('Stopped — no more copies will be raised'))
                  .catch(() => toast.error('Could not stop it'))
              }
            >
              {stop.isPending && <Loader2 className="size-4 animate-spin" />}
              Stop repeating
            </Button>
          </span>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setConfirming(true)}>
            Stop repeating
          </Button>
        ))}
    </div>
  )
}

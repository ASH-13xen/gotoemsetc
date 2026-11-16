import { useState } from 'react'
import { toast } from 'sonner'
import { BadgeCheck, Clock, ExternalLink, History, Loader2, MessageSquareReply, Send, Undo2 } from 'lucide-react'
import { errorMessage, recordClientWord, sendToClient, type ApprovalItem, type ApprovalStep } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { useApprovals, useHubMutation } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { AgeBadge, ClientAvatar, Empty, TicketChip, fmtDay, fmtWhen } from './bits'

// Client approvals: what the TL/CEO approved, waiting to be sent; what the
// client has, waiting on their answer (in their portal — or told to us, and
// recorded here); and what clients answered lately. The ticket's own steps:
// Task Management shows the same.

function Thread({ steps }: { steps: ApprovalStep[] }) {
  if (!steps.length) return null
  return (
    <ol className="grid gap-1.5 border-l-2 border-border pl-3 text-xs">
      {steps.map((s, i) => (
        <li key={i}>
          {s.kind === 'sent' ? (
            <>
              <b>Version {s.version}</b> sent by {s.by} · {fmtDay(s.at)}
              {s.link && (
                <a href={s.link} target="_blank" rel="noreferrer" className="ml-1.5 inline-flex items-center gap-0.5 font-semibold text-primary hover:underline">
                  open <ExternalLink className="size-3" />
                </a>
              )}
            </>
          ) : (
            <>
              <b className={s.kind === 'approved' ? 'text-emerald-700' : 'text-amber-700'}>{s.kind === 'approved' ? 'Approved' : 'Changes asked'}</b> by {s.by}
              {s.viaPortal ? ' in the portal' : ''} · {fmtDay(s.at)}
            </>
          )}
          {s.note && <span className="block text-muted-foreground">“{s.note}”</span>}
        </li>
      ))}
    </ol>
  )
}

function SendDialog({ a, onOpenChange }: { a: ApprovalItem; onOpenChange: (v: boolean) => void }) {
  const [link, setLink] = useState(a.post.mediaUrl || '')
  const [note, setNote] = useState('')
  const save = useHubMutation(() => sendToClient(a._id, { link: link.trim(), note: note.trim() || undefined }))
  const valid = /^https?:\/\/\S+$/i.test(link.trim())
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Send to {a.client?.name} — {a.typeLabel}
          </DialogTitle>
          <DialogDescription>They see it in their portal, with the caption and what goes out with it, and approve it or ask for changes.</DialogDescription>
        </DialogHeader>
        {a.lastChanges && (
          <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-900">
            Last time {a.lastChanges.by} asked: “{a.lastChanges.note}”
          </p>
        )}
        <div className="grid gap-1.5">
          <label className="text-xs font-semibold" htmlFor="send-link">
            The link to what they see
          </label>
          <Input id="send-link" autoFocus value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://drive.google.com/file/d/…" />
          <p className="text-[11px] text-muted-foreground">A Drive file, a YouTube link or a picture or video link shows right in their portal. Share a Drive file as “anyone with the link”.</p>
        </div>
        <div className="grid gap-1.5">
          <label className="text-xs font-semibold" htmlFor="send-note">
            A note for the client <span className="font-normal text-muted-foreground">(they see it)</span>
          </label>
          <Textarea id="send-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={a.lastChanges ? 'What changed since last time' : 'Anything they should know'} maxLength={2000} />
        </div>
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
                  toast.success(`Sent to ${a.client?.name || 'the client'}`)
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not send it')))
            }
          >
            {save.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            Send for approval
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function RecordDialog({ a, how, onOpenChange }: { a: ApprovalItem; how: string[]; onOpenChange: (v: boolean) => void }) {
  const [approved, setApproved] = useState<boolean | null>(null)
  const [via, setVia] = useState(how[0] || '')
  const [note, setNote] = useState('')
  const save = useHubMutation(() => recordClientWord(a._id, { approved: Boolean(approved), how: via || undefined, note: note.trim() || undefined }))
  const valid = approved === true || (approved === false && note.trim())
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>The client’s answer — {a.typeLabel}</DialogTitle>
          <DialogDescription>When {a.client?.name} answers outside their portal — on a call, on WhatsApp. It is noted as their word, given to you.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setApproved(true)} className={cn('rounded-xl border px-3 py-3 text-sm font-bold', approved === true ? 'border-emerald-500 bg-emerald-500/10 text-emerald-800' : 'border-border hover:bg-secondary')}>
            <BadgeCheck className="mx-auto mb-1 size-5" /> They approved it
          </button>
          <button type="button" onClick={() => setApproved(false)} className={cn('rounded-xl border px-3 py-3 text-sm font-bold', approved === false ? 'border-amber-500 bg-amber-500/10 text-amber-800' : 'border-border hover:bg-secondary')}>
            <Undo2 className="mx-auto mb-1 size-5" /> They want changes
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold">Said on</span>
          {how.map((h) => (
            <button key={h} type="button" onClick={() => setVia(h)} className={cn('rounded-full border px-2.5 py-1 text-xs font-semibold', via === h ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-secondary')}>
              {h}
            </button>
          ))}
        </div>
        <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={approved === false ? 'The changes they asked for (goes to the maker)' : 'Anything they said (optional)'} maxLength={2000} />
        {approved === false && <p className="text-[11px] text-muted-foreground">It goes back to its maker; the CM and the TL approve it again before it is sent again.</p>}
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
                  toast.success(approved ? 'Noted — it’s ready to schedule' : 'Noted — back to its maker')
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not record it')))
            }
          >
            {save.isPending && <Loader2 className="size-4 animate-spin" />}
            Record
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Row({ a, mode, how, showClient }: { a: ApprovalItem; mode: 'ready' | 'waiting'; how: string[]; showClient: boolean }) {
  const [dlg, setDlg] = useState<null | 'send' | 'record'>(null)
  const [open, setOpen] = useState(false)
  return (
    <article className="grid gap-2 rounded-2xl border border-border bg-card p-3.5" data-approval={a._id}>
      <div className="flex flex-wrap items-center gap-3">
        {showClient && <ClientAvatar name={a.client?.name || ''} logoUrl={a.client?.logoUrl} size="sm" />}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-extrabold">
            {showClient && <span>{a.client?.name} · </span>}
            {a.typeLabel}
            {a.round > 1 && <span className="ml-1.5 rounded-full bg-secondary px-1.5 py-px text-[10px] font-bold">round {a.round}</span>}
          </p>
          <p className="text-xs text-muted-foreground">{a.postAt ? `Goes out ${fmtWhen(a.postAt)}` : 'No posting date yet'}</p>
        </div>
        {mode === 'waiting' && <AgeBadge days={a.waitingDays} label="with them" />}
        {mode === 'ready' ? (
          a.canAct ? (
            <Button size="sm" onClick={() => setDlg('send')}>
              <Send className="size-4" /> Send to client
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">The SMM or CM sends it</span>
          )
        ) : a.canAct ? (
          <Button size="sm" variant="outline" onClick={() => setDlg('record')}>
            <MessageSquareReply className="size-4" /> They answered
          </Button>
        ) : null}
      </div>
      {a.post.caption && <p className="line-clamp-2 text-xs text-muted-foreground">{a.post.caption}</p>}
      {mode === 'ready' && a.lastChanges && (
        <p className="rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-900">
          They asked: “{a.lastChanges.note}” — {a.lastChanges.by}, {fmtDay(a.lastChanges.at)}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <TicketChip t={a} compact />
        {mode === 'waiting' && a.lastSent?.link && (
          <a href={a.lastSent.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-0.5 text-xs font-semibold hover:bg-secondary">
            What they have <ExternalLink className="size-3" />
          </a>
        )}
        {a.thread.length > 0 && (
          <button type="button" onClick={() => setOpen((v) => !v)} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground" aria-expanded={open}>
            <History className="size-3.5" /> {open ? 'Hide' : 'Back and forth'} ({a.thread.length})
          </button>
        )}
      </div>
      {open && <Thread steps={a.thread} />}
      {dlg === 'send' && <SendDialog a={a} onOpenChange={(v) => !v && setDlg(null)} />}
      {dlg === 'record' && <RecordDialog a={a} how={how} onOpenChange={(v) => !v && setDlg(null)} />}
    </article>
  )
}

const H = ({ children }: { children: React.ReactNode }) => <h2 className="px-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">{children}</h2>

export function ApprovalsBoard({ clientId, teamId }: { clientId?: string; teamId?: string }) {
  const { data, isLoading } = useApprovals({ clientId, teamId })
  if (isLoading || !data) return <Skeleton className="h-64 rounded-2xl" />
  const showClient = !clientId
  const nothing = !data.ready.length && !data.waiting.length
  return (
    <div className="grid gap-5">
      {nothing && <Empty icon={<BadgeCheck className="size-8 text-muted-foreground/30" />}>Nothing to send or waiting on {clientId ? 'this client' : 'a client'}. Reels, posts and festive stories come here once the TL/CEO approves them.</Empty>}
      {data.ready.length > 0 && (
        <section className="grid gap-2">
          <H>Ready to send · {data.ready.length}</H>
          {data.ready.map((a) => (
            <Row key={a._id} a={a} mode="ready" how={data.how} showClient={showClient} />
          ))}
        </section>
      )}
      {data.waiting.length > 0 && (
        <section className="grid gap-2">
          <H>
            <Clock className="mr-1 inline size-3" />
            With the client · {data.waiting.length}
          </H>
          {data.waiting.map((a) => (
            <Row key={a._id} a={a} mode="waiting" how={data.how} showClient={showClient} />
          ))}
        </section>
      )}
      {data.recent.length > 0 && (
        <section className="grid gap-2">
          <H>Answered in the last 30 days</H>
          <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
            {data.recent.map((x) => (
              <li key={x._id} className="flex flex-wrap items-start gap-2 px-3.5 py-2.5 text-sm">
                <span className={cn('mt-0.5 rounded-full px-2 py-px text-[10px] font-extrabold', x.kind === 'approved' ? 'bg-emerald-500/12 text-emerald-700' : 'bg-amber-500/15 text-amber-800')}>{x.kind === 'approved' ? 'Approved' : 'Changes'}</span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {showClient && x.client ? `${x.client.name} · ` : ''}
                    {x.ticket.typeLabel} <span className="text-xs font-normal text-muted-foreground">({x.ticket.code} — now {x.ticket.stageLabel.toLowerCase()})</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {x.by}
                    {x.viaPortal ? ' in the portal' : ''} · {fmtDay(x.at)}
                  </p>
                  {x.note && <p className="text-xs">“{x.note}”</p>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

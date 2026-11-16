import { useState } from 'react'
import { toast } from 'sonner'
import { Building2, CalendarDays, CircleDashed, Loader2, MessageSquare, MoreHorizontal, Ticket as TicketIcon } from 'lucide-react'
import { errorMessage, makePointTicket, makeRequestTicket, removePoint, removeRequest, updatePoint, type ClientRef, type ClientRequest, type Point, type TicketBrief } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { useClientOptions, useHubMutation } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { Link } from 'react-router-dom'
import { AgeBadge, ClientAvatar, TicketChip, VIA_LABEL, fmtDay } from './bits'
import { TicketFields, choiceBody, choiceReady, emptyChoice } from './TicketFields'

// MOM points and client requests as one list — each with how long it has
// been open (or how long it took), whose it is, and its ticket.

export interface Row {
  id: string
  source: 'mom' | 'request'
  text: string
  owner: 'us' | 'client'
  who: string
  ageDays: number | null
  tatDays: number | null
  state: string
  ticket: TicketBrief | null
  client: ClientRef | null
  from: string
  fromAt: string | null
  unlinked: boolean
  clientId: string
}

export function rowsOf(points: Point[] = [], requests: ClientRequest[] = []): Row[] {
  const client = (c: unknown): ClientRef | null => (c && typeof c === 'object' ? (c as ClientRef) : null)
  return [
    ...points.map((p) => ({
      id: p._id,
      source: 'mom' as const,
      text: p.text,
      owner: p.owner,
      who: p.owner === 'client' ? p.clientOwner || 'The client' : p.ticket?.owner?.name || (p.unlinked ? 'No ticket yet' : ''),
      ageDays: p.ageDays,
      tatDays: p.tatDays,
      state: p.state,
      ticket: p.ticket,
      client: client(p.client),
      from: p.meeting ? `MOM · ${p.meeting.title || 'meeting'} ${fmtDay(p.meeting.scheduledAt)}` : '',
      fromAt: p.agreedAt,
      unlinked: p.unlinked,
      clientId: client(p.client)?._id || '',
    })),
    ...requests.map((r) => ({
      id: r._id,
      source: 'request' as const,
      text: r.text,
      owner: 'us' as const,
      who: r.ticket?.owner?.name || '',
      ageDays: r.ageDays,
      tatDays: r.tatDays,
      state: r.state,
      ticket: r.ticket,
      client: client(r.client),
      from: `Request · ${VIA_LABEL[r.via] || r.via}${r.requestedBy ? ` from ${r.requestedBy}` : ''} ${fmtDay(r.receivedAt)}`,
      fromAt: r.receivedAt,
      unlinked: r.unlinked,
      clientId: client(r.client)?._id || (typeof r.client === 'string' ? r.client : ''),
    })),
  ].sort((a, b) => (b.ageDays ?? -1) - (a.ageDays ?? -1))
}

function RemoveDialog({ row, open, onOpenChange }: { row: Row; open: boolean; onOpenChange: (v: boolean) => void }) {
  const [why, setWhy] = useState('')
  const save = useHubMutation((): Promise<unknown> => (row.source === 'mom' ? removePoint(row.id, why.trim()) : removeRequest(row.id, why.trim())))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Take it off the list?</DialogTitle>
          <DialogDescription>It stays on record with why. {row.ticket ? 'Its ticket is left as it is — finish or reject it in Task Management.' : ''}</DialogDescription>
        </DialogHeader>
        <Textarea value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why? (required)" rows={2} maxLength={500} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Keep it
          </Button>
          <Button
            variant="destructive"
            disabled={!why.trim() || save.isPending}
            onClick={() =>
              save
                .mutateAsync(undefined)
                .then(() => {
                  toast.success('Taken off')
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not do that')))
            }
          >
            Take it off
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function MakeTicketDialog({ row, open, onOpenChange }: { row: Row; open: boolean; onOpenChange: (v: boolean) => void }) {
  const options = useClientOptions(row.clientId, open)
  const [choice, setChoice] = useState(emptyChoice)
  const save = useHubMutation((): Promise<unknown> => (row.source === 'mom' ? makePointTicket(row.id, choiceBody(choice)) : makeRequestTicket(row.id, choiceBody(choice))))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Make its ticket</DialogTitle>
          <DialogDescription>“{row.text}”</DialogDescription>
        </DialogHeader>
        <TicketFields options={options.data} value={choice} onChange={setChoice} />
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!choiceReady(choice) || save.isPending}
            onClick={() =>
              save
                .mutateAsync(undefined)
                .then(() => {
                  toast.success('Ticket made')
                  onOpenChange(false)
                })
                .catch((err) => toast.error(errorMessage(err, 'Could not make it')))
            }
          >
            {save.isPending && <Loader2 className="size-4 animate-spin" />}
            Make ticket
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function PointRow({ row, showClient = false }: { row: Row; showClient?: boolean }) {
  const [dlg, setDlg] = useState<null | 'remove' | 'ticket'>(null)
  const tick = useHubMutation((done: boolean) => updatePoint(row.id, { done }))
  const theirs = row.owner === 'client'
  const done = row.state === 'done'
  return (
    <li className={cn('group grid grid-cols-1 gap-1.5 rounded-xl px-3 py-2.5 transition-colors hover:bg-secondary/40', theirs && 'bg-amber-50/50')}>
      <div className="flex min-w-0 items-start gap-2.5">
        {theirs ? (
          <Checkbox
            className="mt-0.5 border-2 border-amber-600/60 bg-card data-[state=checked]:border-emerald-600 data-[state=checked]:bg-emerald-600"
            checked={done}
            disabled={tick.isPending}
            onCheckedChange={(v) => tick.mutateAsync(Boolean(v)).then(() => toast.success(v ? 'Marked done' : 'Reopened')).catch((err) => toast.error(errorMessage(err, 'Could not do that')))}
            aria-label={done ? 'Reopen' : 'Mark done'}
          />
        ) : row.source === 'request' ? (
          <MessageSquare className="mt-0.5 size-4 shrink-0 text-sky-600" aria-label="Request" />
        ) : (
          <CircleDashed className="mt-0.5 size-4 shrink-0 text-primary" aria-label="MOM point" />
        )}
        <div className="min-w-0 flex-1">
          <p className={cn('text-sm leading-snug font-semibold', done && 'text-muted-foreground line-through')}>{row.text}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-muted-foreground">
            {showClient && row.client && (
              <Link to={`/clients/${row.client._id}`} className="inline-flex items-center gap-1 font-semibold text-foreground/80 hover:underline">
                <ClientAvatar name={row.client.name} logoUrl={row.client.logoUrl} size="sm" />
                {row.client.name}
              </Link>
            )}
            <span className={cn('inline-flex items-center gap-1', theirs && 'font-semibold text-amber-800')}>
              {theirs ? <Building2 className="size-3" /> : null}
              {row.who}
            </span>
            {row.from && (
              <span className="inline-flex items-center gap-1">
                <CalendarDays className="size-3" />
                {row.from}
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {row.state === 'open' ? <AgeBadge days={row.ageDays} /> : row.tatDays != null ? <span className="rounded-md bg-emerald-500/12 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700">{Math.round(row.tatDays * 10) / 10} d</span> : null}
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" aria-label="More" className="rounded-md p-1 text-muted-foreground opacity-60 hover:bg-secondary hover:opacity-100">
                <MoreHorizontal className="size-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-48 p-1">
              {row.unlinked && (
                <button type="button" onClick={() => setDlg('ticket')} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary">
                  <TicketIcon className="size-3.5" /> Make its ticket
                </button>
              )}
              <button type="button" onClick={() => setDlg('remove')} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-red-600 hover:bg-secondary">
                Take it off…
              </button>
            </PopoverContent>
          </Popover>
        </div>
      </div>
      {(row.ticket || row.unlinked) && (
        <div className="pl-6.5">
          {row.ticket ? (
            <TicketChip t={row.ticket} />
          ) : (
            <button type="button" onClick={() => setDlg('ticket')} className="rounded-lg border border-dashed border-amber-400 px-2 py-1 text-[11.5px] font-semibold text-amber-800 hover:bg-amber-50">
              No ticket yet — make it
            </button>
          )}
        </div>
      )}
      {dlg === 'remove' && <RemoveDialog row={row} open onOpenChange={(v) => !v && setDlg(null)} />}
      {dlg === 'ticket' && <MakeTicketDialog row={row} open onOpenChange={(v) => !v && setDlg(null)} />}
    </li>
  )
}

export function PointList({ rows, showClient = false, empty }: { rows: Row[]; showClient?: boolean; empty?: string }) {
  if (!rows.length) return <p className="px-3 py-4 text-sm text-muted-foreground">{empty || 'Nothing open.'}</p>
  return (
    <ul className="grid gap-0.5">
      {rows.map((r) => (
        <PointRow key={`${r.source}-${r.id}`} row={r} showClient={showClient} />
      ))}
    </ul>
  )
}

import type { ReactNode } from 'react'
import { ClientName, CmsOrigin } from './CmsLinks'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { ChevronLeft, ChevronRight, ExternalLink, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { advanceTicket, editTicket, errorMessage, rejectTicket, sendBackTicket } from '@/api/tickets.api'
import { useTicket, useTicketMutation } from '@/hooks/useTickets'
import { dueText, fmtDateTime, tint } from '@/lib/ticketFormat'
import { cn } from '@/lib/utils'
import { MoveButtons } from './TicketActions'
import { StepTrail } from './StepTrail'
import { HoldButton, TimerButton, WorkStatus } from './WorkPanels'
import { QuadrantBadge, isDueSoon } from './Quadrant'

// One ticket, compact: where it is, what's next and the buttons to move it —
// shown beside a list or in a drawer, so you can go through tickets without
// leaving the page. ‹ › step to the previous / next one in that list.
export function TicketPanel({
  id,
  position,
  onPrev,
  onNext,
  footer,
}: {
  id: string
  position?: string
  onPrev?: () => void
  onNext?: () => void
  footer?: ReactNode
}) {
  const { data: t, isLoading, error } = useTicket(id)
  const advance = useTicketMutation((note: string) => advanceTicket(id, note || undefined))
  const back = useTicketMutation((note: string) => sendBackTicket(id, note))
  const reject = useTicketMutation((reason: string) => rejectTicket(id, reason))
  const toDoFirst = useTicketMutation(() => editTicket(id, { quadrant: 'do' }))

  const nav = (onPrev || onNext) && (
    <div className="flex items-center gap-1">
      <Button size="icon" variant="outline" className="size-8" onClick={onPrev} disabled={!onPrev} aria-label="Previous">
        <ChevronLeft className="size-4" />
      </Button>
      {position && <span className="min-w-14 text-center text-xs font-semibold text-muted-foreground">{position}</span>}
      <Button size="icon" variant="outline" className="size-8" onClick={onNext} disabled={!onNext} aria-label="Next">
        <ChevronRight className="size-4" />
      </Button>
    </div>
  )

  if (isLoading || !t) {
    return (
      <div className="grid gap-4 p-5">
        <div className="flex items-center justify-between gap-2 pr-8">{nav}</div>
        {isLoading ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : <p className="text-sm text-muted-foreground">{errorMessage(error, 'Ticket not found')}</p>}
      </div>
    )
  }

  const nextIdx = t.trail.findIndex((s) => s.current) + 1
  const nextColor = t.trail[nextIdx]?.color
  const color = t.locked ? t.typeColor || t.color : t.color

  return (
    <div className="grid content-start gap-4 p-5">
      <div className="flex flex-wrap items-center gap-2 pr-8 text-xs text-muted-foreground">
        <span className="font-mono text-[13px] font-bold text-foreground">{t.code}</span>
        <span>·</span>
        <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider">
          <span className="size-2 rounded-full" style={{ background: t.typeColor || t.color }} />
          {t.pipelineName}
        </span>
        {t.clientName && (
          <>
            <span>·</span>
            <ClientName t={t} className="font-semibold text-foreground/80" />
          </>
        )}
        <span className="ml-auto">{nav}</span>
      </div>

      <div>
        <SheetTitleText>{t.title}</SheetTitleText>
        <p className={cn('mt-1 text-sm text-muted-foreground', t.isOverdue && t.status === 'open' && 'font-semibold text-red-700')}>
          {t.status === 'open' ? (t.locked ? 'Due at the month’s end until it is started' : dueText(t.dueAt)) : t.status === 'completed' ? `Completed ${t.completedAt ? fmtDateTime(t.completedAt) : ''}` : 'Rejected'}
        </p>
        <CmsOrigin t={t} className="mt-2" />
      </div>

      <div className="grid gap-2">
        <StepTrail trail={t.trail} />
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: tint(color, 0.18) }}>
            <span className="size-2 rounded-full" style={{ background: color }} />
            {t.locked ? 'Locked' : t.stageLabel}
          </span>
          {t.quadrant && <QuadrantBadge q={t.quadrant} />}
        </div>
      </div>

      {isDueSoon(t.quadrant, t.dueAt, t.status === 'open' && !t.locked) && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-900">
          <span className="min-w-0 flex-1">In Schedule, but due {dueText(t.dueAt).toLowerCase()} — urgent now?</span>
          {t.can.edit && (
            <Button size="sm" variant="outline" className="h-7 border-amber-500/40 bg-card text-xs" disabled={toDoFirst.isPending} onClick={() => toDoFirst.mutateAsync(undefined).then(() => toast.success('Moved to Do first')).catch((err) => toast.error(errorMessage(err, 'Could not move it')))}>
              Move to Do first
            </Button>
          )}
        </div>
      )}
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
        <div className="rounded-xl bg-secondary/50 p-3 text-sm">
          Waiting on <span className="font-bold">{t.waitingOn.length ? t.waitingOn.slice(0, 3).join(', ') : t.waitingOnLabel}</span> for “{t.nextStepLabel}”.
        </div>
      )}

      {t.isWork && t.status === 'open' && !t.locked && (
        <div className="flex flex-wrap gap-2">
          <TimerButton t={t} />
          <HoldButton t={t} />
        </div>
      )}

      <dl className="grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted-foreground">For</dt>
        <dd>{t.raisedFor.name || '—'}</dd>
        <dt className="text-muted-foreground">Raised by</dt>
        <dd>{t.raisedBy.name || '—'}</dd>
        {t.team && (
          <>
            <dt className="text-muted-foreground">Team</dt>
            <dd>{t.team.title}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Due</dt>
        <dd>{fmtDateTime(t.dueAt)}</dd>
      </dl>
      {t.description && <p className="whitespace-pre-line text-sm leading-relaxed text-foreground/90">{t.description}</p>}

      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-3">
        <Link to={`/tickets/${t._id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
          Open the full ticket
          <ExternalLink className="size-3.5" />
        </Link>
        {footer}
      </div>
    </div>
  )
}

// The title, as the drawer's accessible name when it is in one.
function SheetTitleText({ children }: { children: ReactNode }) {
  return <h2 className="text-xl leading-tight font-extrabold tracking-tight">{children}</h2>
}

// The same, in a drawer from the right.
export function TicketDrawer({
  id,
  onOpenChange,
  position,
  onPrev,
  onNext,
}: {
  id: string | null
  onOpenChange: (open: boolean) => void
  position?: string
  onPrev?: () => void
  onNext?: () => void
}) {
  return (
    <Sheet open={Boolean(id)} onOpenChange={onOpenChange}>
      <SheetContent
        onKeyDown={(e) => {
          const el = e.target as HTMLElement
          if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return
          if ((e.key === 'ArrowLeft' || e.key === 'k') && onPrev) onPrev()
          if ((e.key === 'ArrowRight' || e.key === 'j') && onNext) onNext()
        }}
      >
        <SheetTitle className="sr-only">Ticket</SheetTitle>
        <SheetDescription className="sr-only">The ticket's step, what comes next and its details. Use the arrow keys to move between tickets.</SheetDescription>
        {id && <TicketPanel key={id} id={id} position={position} onPrev={onPrev} onNext={onNext} />}
      </SheetContent>
    </Sheet>
  )
}

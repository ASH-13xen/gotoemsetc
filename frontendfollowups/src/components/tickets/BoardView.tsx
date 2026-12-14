import { useMemo, useRef, useState, type DragEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Camera, Lock } from 'lucide-react'
import { advanceTicket, errorMessage, getTicket, sendBackTicket, type Ticket } from '@/api/tickets.api'
import { useTicketMutation } from '@/hooks/useTickets'
import { fade, tint } from '@/lib/ticketFormat'
import { cn } from '@/lib/utils'
import { HandOverDialog } from './HandOverDialog'
import { NoteDialog } from './TicketActions'
import { StartWorkDialog } from './WorkPanels'
import { QuadrantGlyph } from './Quadrant'
import { dueShort, isDueSoon } from './TicketRow'

// The board: one column per phase, left to right in the order every pipeline
// runs — so finishing a step only ever moves a card along or to the right.
// A card sits in the column of the step it is waiting for.
export type ColumnKey = 'locked' | 'plan' | 'shoot' | 'make' | 'review' | 'post' | 'done'
export const COLUMNS: { key: ColumnKey; label: string; hint: string }[] = [
  { key: 'locked', label: 'To start', hint: 'Locked — waiting for Start work' },
  { key: 'plan', label: 'Plan', hint: 'Topic and script, and their approvals' },
  { key: 'shoot', label: 'Shoot', hint: 'Planned, shot, data transferred' },
  { key: 'make', label: 'Make', hint: 'Designing, editing, the work itself' },
  { key: 'review', label: 'Review', hint: 'Approvals' },
  { key: 'post', label: 'Schedule & post', hint: 'Scheduled, uploaded' },
  { key: 'done', label: 'Done', hint: 'Completed or rejected' },
]
const PLAN = new Set(['topic', 'topic_approved', 'script', 'script_approved', 'poa', 'poa_approved'])
const SHOOT = new Set(['shoot_planned', 'shot', 'data_transferred'])
const POST = new Set(['scheduled', 'uploaded'])

export function columnOf(t: Ticket): ColumnKey {
  if (t.status !== 'open') return 'done'
  if (t.locked) return 'locked'
  const key = t.next?.key
  if (!key) return 'make'
  if (PLAN.has(key)) return 'plan'
  if (SHOOT.has(key) || t.next?.viaShoot) return 'shoot'
  if (POST.has(key)) return 'post'
  // Approvals — the client's too (sending it to them, and their answer).
  if (t.next?.approval || t.next?.client) return 'review'
  return 'make'
}
const order = (k: ColumnKey) => COLUMNS.findIndex((c) => c.key === k)

type Pending = { kind: 'advance' | 'back' | 'start'; t: Ticket } | null

// What dropping `t` on column `to` would do — or why it can't.
function dropAction(t: Ticket, to: ColumnKey): { kind: 'advance' | 'back' | 'start' } | { refuse: string } | null {
  const from = columnOf(t)
  if (from === to) return null
  if (from === 'locked') return t.can.start ? { kind: 'start' } : { refuse: 'Only the team’s Content Manager, the Team Lead, the CEO or admin start work on it.' }
  if (to === 'locked') return { refuse: 'A started ticket can’t be locked again.' }
  if (order(to) > order(from)) {
    if (!t.can.act) return { refuse: `${t.code} is waiting on ${t.waitingOn[0] || t.waitingOnLabel || 'someone else'} for “${t.nextStepLabel}”.` }
    if (t.next?.viaShoot) return { refuse: `${t.code} moves through Shoots — plan or finish the shoot there.` }
    return { kind: 'advance' }
  }
  return t.can.sendBack ? { kind: 'back' } : { refuse: 'Only the person on its current step can send it back.' }
}

const canDrop = (t: Ticket, to: ColumnKey) => {
  const a = dropAction(t, to)
  return Boolean(a) && !('refuse' in (a as object))
}

export function BoardView({ list, showDone, onOpen }: { list: Ticket[]; showDone: boolean; onOpen: (id: string) => void }) {
  const qc = useQueryClient()
  const drag = useRef<Ticket | null>(null)
  const [over, setOver] = useState<ColumnKey | null>(null)
  const [allowed, setAllowed] = useState<Set<ColumnKey>>(new Set())
  const [pending, setPending] = useState<Pending>(null)
  const advance = useTicketMutation(({ id, note }: { id: string; note: string }) => advanceTicket(id, note || undefined))
  const back = useTicketMutation(({ id, note }: { id: string; note: string }) => sendBackTicket(id, note))
  const columns = COLUMNS.filter((c) => c.key !== 'done' || showDone)
  const byCol = useMemo(() => {
    const m = new Map<ColumnKey, Ticket[]>()
    for (const t of list) {
      const k = columnOf(t)
      m.set(k, [...(m.get(k) || []), t])
    }
    return m
  }, [list])

  // The prompt needs the whole ticket (its trail, its step's colour).
  const open = async (kind: 'advance' | 'back' | 'start', t: Ticket) => {
    try {
      const full = await qc.fetchQuery({ queryKey: ['tickets', 'one', t._id], queryFn: () => getTicket(t._id) })
      setPending({ kind, t: full })
    } catch (err) {
      toast.error(errorMessage(err, 'Could not open the ticket'))
    }
  }
  const onDrop = (to: ColumnKey) => (e: DragEvent) => {
    e.preventDefault()
    setOver(null)
    setAllowed(new Set())
    const t = drag.current
    drag.current = null
    if (!t) return
    const what = dropAction(t, to)
    if (!what) return
    if ('refuse' in what) return toast.error(what.refuse)
    open(what.kind, t)
  }

  return (
    <>
      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6">
        <div className="flex min-w-max items-start gap-3">
          {columns.map((c) => {
            const cards = byCol.get(c.key) || []
            const ok = allowed.has(c.key)
            return (
              <section
                key={c.key}
                aria-label={c.label}
                onDragOver={(e) => {
                  e.preventDefault()
                  if (over !== c.key) setOver(c.key)
                }}
                onDragLeave={() => setOver(null)}
                onDrop={onDrop(c.key)}
                className={cn(
                  'grid w-[264px] shrink-0 content-start gap-2 rounded-2xl border bg-secondary/35 p-2 transition',
                  over === c.key ? (ok ? 'border-primary bg-primary/8' : 'border-red-300 bg-red-50/60') : drag.current && ok ? 'border-primary/40 border-dashed' : 'border-border'
                )}
              >
                <div className="px-1.5 pt-1">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[13px] font-extrabold">{c.label}</h3>
                    <span className="rounded-full bg-card px-1.5 text-[11px] font-bold text-muted-foreground">{cards.length}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">{c.hint}</p>
                </div>
                {cards.map((t) => {
                  const color = t.locked ? fade(t.typeColor || t.color, 0.55) : t.color
                  return (
                    <button
                      key={t._id}
                      type="button"
                      draggable
                      onDragStart={(e) => {
                        drag.current = t
                        e.dataTransfer.setData('text/plain', t._id)
                        setAllowed(new Set(COLUMNS.filter((x) => canDrop(t, x.key)).map((x) => x.key)))
                      }}
                      onDragEnd={() => {
                        setAllowed(new Set())
                        setOver(null)
                      }}
                      onClick={() => onOpen(t._id)}
                      className="grid cursor-grab gap-1.5 rounded-xl border border-border bg-card p-2.5 text-left shadow-[0_1px_0_rgba(0,0,0,0.02)] transition hover:shadow-md active:cursor-grabbing"
                      style={{ borderLeft: `3px solid ${t.isSentBack ? '#ff4fbf' : color}` }}
                    >
                      <span className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                        <span className="font-mono font-bold">{t.code}</span>
                        <span className="truncate">{t.clientName || t.team?.title || t.pipelineName}</span>
                        <QuadrantGlyph q={t.quadrant} className="ml-auto text-foreground/70" />
                      </span>
                      <span className="line-clamp-2 text-[13px] leading-snug font-semibold">{t.title}</span>
                      <span className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="inline-flex max-w-full items-center gap-1 truncate rounded-full px-1.5 py-px font-semibold" style={{ background: tint(color, 0.2) }}>
                          {t.locked && <Lock className="size-2.5" />}
                          {t.locked ? 'Locked' : t.status !== 'open' ? t.stageLabel : `next: ${t.nextStepLabel}`}
                        </span>
                        {t.next?.viaShoot && <Camera className="size-3 text-muted-foreground" aria-label="Through Shoots" />}
                        <span className={cn('ml-auto font-semibold', t.isOverdue && !t.locked ? 'text-red-700' : 'text-muted-foreground')}>{dueShort(t)}</span>
                      </span>
                      {isDueSoon(t.quadrant, t.dueAt, t.status === 'open' && !t.locked) && <span className="justify-self-start rounded-full bg-amber-500/15 px-1.5 text-[10px] font-bold text-amber-800">Due soon</span>}
                      {t.status === 'open' && !t.locked && (
                        <span className="truncate text-[11px] text-muted-foreground">{t.can.act ? 'Your step' : `With ${t.waitingOn[0] || t.waitingOnLabel || '—'}`}</span>
                      )}
                    </button>
                  )
                })}
                {cards.length === 0 && <p className="px-1.5 py-6 text-center text-[11px] text-muted-foreground">Nothing here</p>}
              </section>
            )
          })}
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Drag a card right to finish your step (it asks for what the step needs — hours, a date, a link), left to send it back (with a reason), a locked card to start it. Nothing moves until you confirm. Shoot steps move in{' '}
        <Link to="/shoots" className="font-semibold text-primary hover:underline">
          Shoots
        </Link>
        .
      </p>

      {pending?.kind === 'start' && <StartWorkDialog t={pending.t} open onOpenChange={(v) => !v && setPending(null)} />}
      {pending?.kind === 'advance' &&
        (pending.t.isWork ? (
          <HandOverDialog t={pending.t} open onOpenChange={(v) => !v && setPending(null)} />
        ) : (
          <NoteDialog
            open
            onOpenChange={(v) => !v && setPending(null)}
            title={`Mark “${pending.t.nextStepLabel}”`}
            description="It moves on to its next step, in that step's colour. Your note is kept in the record."
            confirmLabel="Move it on"
            onConfirm={async (note) => {
              await advance.mutateAsync({ id: pending.t._id, note })
              toast.success('Moved on')
            }}
          />
        ))}
      {pending?.kind === 'back' && (
        <NoteDialog
          open
          onOpenChange={(v) => !v && setPending(null)}
          title={`Send ${pending.t.code} back a step`}
          description="It turns pink and goes back to whoever did the last step. The reason stays in the record."
          required
          placeholder="What needs redoing?"
          confirmLabel="Send back"
          onConfirm={async (note) => {
            await back.mutateAsync({ id: pending.t._id, note })
            toast.success('Sent back')
          }}
        />
      )}
    </>
  )
}

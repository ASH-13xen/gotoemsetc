import { Check, PauseCircle } from 'lucide-react'
import type { Ticket } from '@/api/tickets.api'
import { fade, tint } from '@/lib/ticketFormat'
import { cn } from '@/lib/utils'
import { QuadrantGlyph, isDueSoon } from './Quadrant'

export { isDueSoon }

// One ticket as a compact row — the Tickets list and My work.
export type View = 'mine' | 'raised' | 'team' | 'all' | 'to_start' | 'lineup'

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
export const DAY = 86_400_000
export function dueBucket(t: Ticket): string {
  if (t.status === 'completed') return 'Completed'
  if (t.status === 'rejected') return 'Rejected'
  if (t.locked) return 'Locked — to start'
  const due = new Date(t.dueAt)
  const today = startOfDay(new Date())
  if (t.isOverdue) return 'Overdue'
  if (due < new Date(today.getTime() + DAY)) return 'Today'
  if (due < new Date(today.getTime() + 2 * DAY)) return 'Tomorrow'
  if (due < new Date(today.getTime() + 7 * DAY)) return 'This week'
  return 'Later'
}
export const DUE_ORDER = ['Overdue', 'Today', 'Tomorrow', 'This week', 'Later', 'Locked — to start', 'Completed', 'Rejected']

// "6:30 pm", "Tomorrow", "Fri", "3 d late", "28 Nov".
export function dueShort(t: Ticket) {
  if (t.status !== 'open') return t.status === 'completed' ? 'Done' : 'Rejected'
  if (t.locked) return 'Locked'
  const due = new Date(t.dueAt)
  const now = new Date()
  if (t.isOverdue) {
    const days = Math.floor((startOfDay(now).getTime() - startOfDay(due).getTime()) / DAY)
    return days <= 0 ? 'Late today' : `${days} d late`
  }
  const b = dueBucket(t)
  if (b === 'Today') return due.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })
  if (b === 'Tomorrow') return 'Tomorrow'
  if (b === 'This week') return due.toLocaleDateString('en-IN', { weekday: 'short' })
  return due.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

// ---- one row -------------------------------------------------------------------------------

export function TicketRow({ t, view, selected, picked, onSelect, onPick }: { t: Ticket; view: View; selected: boolean; picked: boolean; onSelect: () => void; onPick: () => void }) {
  const color = t.locked ? fade(t.typeColor || t.color, 0.55) : t.color
  const who = t.waitingOn[0] || t.waitingOnLabel
  const sub = t.locked
    ? 'Locked — waiting for Start work'
    : t.status !== 'open'
      ? `${t.stageLabel}${t.completedAt ? '' : ''}`
      : t.parkedIn
        ? t.parkedIn === 'posting' && t.scheduledFor
          ? `Scheduled · ${new Date(t.scheduledFor).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
          : `In the ${(t.lineupLabel || 'lineup').toLowerCase()}`
        : t.nextStepLabel
          ? view === 'mine' && t.can.act
            ? `your step: ${t.nextStepLabel}`
            : `next: ${t.nextStepLabel}${who ? ` · ${who}` : ''}`
          : ''
  return (
    <div
      data-row={t._id}
      className={cn('group flex items-stretch rounded-xl transition-colors', selected ? 'bg-primary/8 ring-1 ring-primary/25' : 'hover:bg-secondary/50')}
    >
      <button type="button" onClick={onPick} aria-label={`Select ${t.code}`} aria-pressed={picked} className="grid w-9 shrink-0 place-items-center">
        <span className={cn('grid size-4 place-items-center rounded-[5px] border-[1.5px] transition', picked ? 'border-primary bg-primary text-white' : 'border-muted-foreground/40 bg-card group-hover:border-muted-foreground/70')}>
          {picked && <Check className="size-3" strokeWidth={3.5} />}
        </span>
      </button>
      <button type="button" onClick={onSelect} className="flex min-w-0 flex-1 gap-2.5 py-2 pr-3 text-left">
        <span className="w-[3px] shrink-0 self-stretch rounded-full" style={{ background: t.isSentBack ? '#ff4fbf' : color }} />
        <span className="grid min-w-0 flex-1 gap-1">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 font-mono text-[11px] font-bold text-muted-foreground">{t.code}</span>
            <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{t.title}</span>
            {isDueSoon(t.quadrant, t.dueAt, t.status === 'open' && !t.locked) && (
              <span className="shrink-0 rounded-full bg-amber-500/15 px-1.5 text-[10px] font-bold text-amber-800" title="In Schedule but due within two days — move it to Do first?">
                Due soon
              </span>
            )}
            <span className={cn('shrink-0 text-xs font-semibold', t.isOverdue && t.status === 'open' && !t.locked ? 'text-red-700' : 'text-muted-foreground')}>{dueShort(t)}</span>
          </span>
          <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex max-w-[45%] shrink-0 items-center gap-1.5 truncate rounded-full px-2 py-px text-[11px] font-semibold text-foreground" style={{ background: tint(color, 0.18) }}>
              <span className="size-1.5 shrink-0 rounded-full" style={{ background: color }} />
              <span className="truncate">{t.locked ? 'Locked' : t.isSentBack ? `${t.stageLabel} · sent back` : t.stageLabel}</span>
            </span>
            <span className="min-w-0 flex-1 truncate">{[t.clientName || t.team?.title, sub].filter(Boolean).join(' · ')}</span>
            {t.parkedIn && <PauseCircle className="size-3.5 shrink-0" />}
            <QuadrantGlyph q={t.quadrant} className="text-foreground/70" />
          </span>
        </span>
      </button>
    </div>
  )
}


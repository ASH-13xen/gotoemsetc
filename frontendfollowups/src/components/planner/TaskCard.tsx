import { useState } from 'react'
import { ArrowDown, ArrowUp, Camera, Check, Inbox, Info, Loader2, Lock, MoreHorizontal, Pause, Play, Trash2, Undo2, Unlock } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { PieceActions } from '@/components/board/PieceRow'
import { pauseTimer } from '@/api/board.api'
import { dayName, dayNum, lockItem, mins, removeItem, setItemDone, startItem, type PlanCalendar, type PlanFlag, type PlanItem } from '@/api/planner.api'
import { usePlanMutation } from '@/hooks/usePlanner'
import { cn } from '@/lib/utils'

// One task on the task calendar: what it is, how long it takes, why it needs
// a look (late, before the step it waits for, carried over…), and — on one's
// own calendar — the buttons to do it. A piece's step uses My work's buttons
// (Start, Done, Approve), so doing it here moves the piece on as there.

const TONE: Record<PlanFlag['tone'], string> = {
  red: 'bg-red-500/10 text-red-700',
  amber: 'bg-amber-500/12 text-amber-800',
  blue: 'bg-sky-500/12 text-sky-800',
  grey: 'bg-foreground/[0.06] text-foreground/70',
  pink: 'bg-pink-500/12 text-pink-800',
}

export function FlagChips({ flags, className }: { flags: PlanFlag[]; className?: string }) {
  if (!flags.length) return null
  return (
    <span className={cn('flex min-w-0 flex-wrap gap-1', className)}>
      {flags.map((f) => (
        <span key={f.key} className={cn('max-w-full rounded-md px-1.5 py-0.5 text-[10.5px] font-bold break-words', TONE[f.tone])}>
          {f.text}
        </span>
      ))}
    </span>
  )
}

export const colorOf = (it: PlanItem) => it.typeColor || (it.kind === 'todo' ? '#8b5cf6' : it.kind === 'own' ? '#64748b' : '#9ca3af')

// The open tasks of a day, in order (what a move up / down steps over).
const openOf = (cal: PlanCalendar, day: string | null) => (day ? cal.days.find((d) => d.key === day)?.items.filter((i) => i.state === 'open') ?? [] : [])

export type MoveTo = (item: PlanItem, day: string | null, before: string | null) => void

// Move to another day, the buffer, up or down in the day; details; lock; remove.
function TaskMenu({ item, cal, onMove, onOpen }: { item: PlanItem; cal: PlanCalendar; onMove: MoveTo; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const lock = usePlanMutation(lockItem)
  const remove = usePlanMutation(removeItem, 'Removed')
  const can = cal.can
  const fixedDay = item.tied || (item.locked && !can.manage)
  const list = openOf(cal, item.day)
  const at = list.findIndex((i) => i._id === item._id)
  const go = (day: string | null, before: string | null) => {
    setOpen(false)
    onMove(item, day, before)
  }
  const days = cal.days.filter((d) => !d.past)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Task options" className="-mt-0.5 shrink-0 rounded-md p-1 text-muted-foreground transition hover:bg-secondary hover:text-foreground">
          <MoreHorizontal className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-1.5">
        <button type="button" onClick={() => (setOpen(false), onOpen(item._id))} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm font-semibold hover:bg-secondary">
          <Info className="size-4 text-muted-foreground" /> Details and links
        </button>
        {can.edit && item.state === 'open' && (
          <>
            {item.day && at > 0 && (
              <button type="button" onClick={() => go(item.day, list[at - 1]._id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary">
                <ArrowUp className="size-4 text-muted-foreground" /> Move up
              </button>
            )}
            {item.day && at >= 0 && at < list.length - 1 && (
              <button type="button" onClick={() => go(item.day, list[at + 2]?._id ?? null)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary">
                <ArrowDown className="size-4 text-muted-foreground" /> Move down
              </button>
            )}
            <p className="mt-1 px-2 pb-0.5 pt-1 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Move to</p>
            {fixedDay ? (
              <p className="px-2 pb-1.5 text-xs text-muted-foreground">{item.tied ? 'Part of a shoot — change the shoot day in Shoots.' : `Locked to ${dayNum(item.day!)}${item.lockedByName ? ` by ${item.lockedByName}` : ''}.`}</p>
            ) : (
              <div className="grid max-h-56 grid-cols-2 gap-0.5 overflow-y-auto">
                {days.map((d) => (
                  <button
                    key={d.key}
                    type="button"
                    disabled={d.key === item.day}
                    onClick={() => go(d.key, null)}
                    className={cn('rounded-md px-2 py-1.5 text-left text-xs hover:bg-secondary disabled:opacity-40', d.off && 'text-muted-foreground')}
                  >
                    <b>{d.isToday ? 'Today' : dayName(d.key)}</b> {dayNum(d.key)}
                    {d.off && <span className="block text-[10px]">{d.why === 'sunday' ? 'Sunday' : d.label}</span>}
                  </button>
                ))}
                <button type="button" disabled={!item.day} onClick={() => go(null, null)} className="col-span-2 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs font-semibold hover:bg-secondary disabled:opacity-40">
                  <Inbox className="size-3.5" /> The buffer
                </button>
              </div>
            )}
            {can.manage && item.day && (
              <button
                type="button"
                onClick={() => lock.mutate({ id: item._id, locked: !item.locked }, { onSuccess: () => setOpen(false) })}
                className="mt-1 flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary"
              >
                {item.locked ? <Unlock className="size-4 text-muted-foreground" /> : <Lock className="size-4 text-muted-foreground" />}
                {item.locked ? 'Unlock it' : `Lock it to ${dayNum(item.day)}`}
              </button>
            )}
            {item.kind === 'own' && (
              <button type="button" onClick={() => remove.mutate(item._id, { onSuccess: () => setOpen(false) })} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-red-700 hover:bg-red-50">
                <Trash2 className="size-4" /> Remove
              </button>
            )}
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}

// Start / Pause and the tick, for a task written on the calendar or a to-do.
function OwnActions({ item, cal }: { item: PlanItem; cal: PlanCalendar }) {
  const start = usePlanMutation(startItem, 'Started — the timer is running')
  const pause = usePlanMutation(pauseTimer, 'Paused')
  const done = usePlanMutation(setItemDone)
  if (!cal.can.own) return null
  if (item.state === 'done')
    return (
      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => done.mutate({ id: item._id, done: false })} disabled={done.isPending}>
        <Undo2 className="size-3.5" /> Not done
      </Button>
    )
  if (item.hidden) return null
  const busy = start.isPending || pause.isPending || done.isPending
  return (
    <>
      {cal.can.start &&
        (item.timerOn ? (
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => pause.mutate(undefined)} disabled={busy}>
            <Pause className="size-3.5" /> Pause
          </Button>
        ) : (
          <Button size="sm" variant="outline" className="h-7 border-emerald-600/40 px-2 text-xs text-emerald-700 hover:bg-emerald-50" onClick={() => start.mutate(item._id)} disabled={busy}>
            {start.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Play className="size-3.5" />} Start
          </Button>
        ))}
      <Button size="sm" className="h-7 px-2 text-xs" onClick={() => done.mutate({ id: item._id, done: true })} disabled={busy}>
        {done.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />} Done
      </Button>
    </>
  )
}

export function TaskCard({
  item,
  cal,
  me,
  onOpen,
  onMove,
  draggable = false,
  onDragStart,
  onDragEnd,
  dragging = false,
}: {
  item: PlanItem
  cal: PlanCalendar
  me: string | null
  onOpen: (id: string) => void
  onMove: MoveTo
  draggable?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragEnd?: () => void
  dragging?: boolean
}) {
  const done = item.state === 'done'
  const pieceButtons = item.piece && item.section && !done
  const ownButtons = item.kind !== 'step' && cal.can.own
  return (
    <div
      data-task={item._id}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      className={cn(
        'group grid grid-cols-1 gap-1.5 rounded-xl border border-border bg-card p-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition',
        draggable && 'cursor-grab active:cursor-grabbing',
        dragging && 'opacity-40',
        done && 'bg-secondary/40 shadow-none',
        item.timerOn && 'ring-1 ring-emerald-500/40',
        item.flags.some((f) => f.tone === 'red') && !done && 'border-red-300'
      )}
    >
      <div className="flex min-w-0 items-start gap-2">
        {done ? <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600" strokeWidth={3} /> : <span className="mt-1.5 size-2 shrink-0 rounded-full" style={{ background: colorOf(item) }} />}
        <button type="button" onClick={() => onOpen(item._id)} className="grid min-w-0 flex-1 grid-cols-1 text-left">
          <span className={cn('text-[13px] font-bold leading-snug break-words', done && 'text-muted-foreground line-through decoration-foreground/30')}>{item.title}</span>
          {item.sub && <span className="truncate text-[11.5px] text-muted-foreground">{item.sub}</span>}
        </button>
        <TaskMenu item={item} cal={cal} onMove={onMove} onOpen={onOpen} />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1 text-[10.5px]">
        <span className="font-semibold text-muted-foreground">{item.minutes ? mins(item.minutes) : item.tied ? 'At the shoot' : '—'}</span>
        {item.timerOn && <span className="font-bold text-emerald-700">● Working</span>}
        {item.locked && (
          <span className="inline-flex items-center gap-0.5 rounded-md bg-indigo-500/10 px-1.5 py-0.5 font-bold text-indigo-800" title={item.lockedByName ? `Locked by ${item.lockedByName}` : 'Locked'}>
            <Lock className="size-2.5" /> Locked
          </span>
        )}
        {item.tied && (
          <span className="inline-flex items-center gap-0.5 rounded-md bg-orange-500/12 px-1.5 py-0.5 font-bold text-orange-800">
            <Camera className="size-2.5" /> Shoot day
          </span>
        )}
        {item.placedBy === 'manager' && item.placedByName && !item.locked && <span className="rounded-md bg-foreground/[0.06] px-1.5 py-0.5 font-semibold text-foreground/70">By {item.placedByName}</span>}
        {!done && <FlagChips flags={item.flags} />}
      </div>
      {(pieceButtons || ownButtons) && (
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
          {pieceButtons ? <PieceActions piece={item.piece!} section={item.section!} me={me} /> : <OwnActions item={item} cal={cal} />}
        </div>
      )}
    </div>
  )
}

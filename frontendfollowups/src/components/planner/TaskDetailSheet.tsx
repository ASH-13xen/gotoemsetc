import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Camera, Check, CircleDot, Circle, ExternalLink, Loader2, Lock, Users } from 'lucide-react'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { PieceActions } from '@/components/board/PieceRow'
import { dayName, dayNum, editItem, lockItem, mins, placeItem, type ChainStep, type ItemDetail, type PlanCalendar, type PlanItem } from '@/api/planner.api'
import { usePlanItem, usePlanMutation } from '@/hooks/usePlanner'
import { FlagChips, colorOf } from './TaskCard'
import { cn } from '@/lib/utils'
import { toast } from 'sonner'

// A task in full: its piece's whole chain (who has each step, the day it is
// planned for on their calendar, done when and by whom), the day it is on and
// how long it takes, the tasks it waits for, and everything that happened to it.

const ACTION: Record<string, string> = {
  added: 'Added',
  placed: 'Placed',
  moved: 'Moved',
  buffered: 'Put in the buffer',
  reordered: 'Order changed',
  locked: 'Locked',
  unlocked: 'Unlocked',
  carried: 'Carried over',
  done: 'Done',
  reopened: 'Opened again',
  gone: 'Left the calendar',
  estimate: 'Time changed',
  linked: 'Links changed',
}
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })
const dayText = (key: string | null) => (key ? `${dayName(key)} ${dayNum(key)}` : 'the buffer')

function Chain({ chain }: { chain: NonNullable<ItemDetail['chain']> }) {
  return (
    <ol className="grid grid-cols-1 gap-0">
      {chain.steps.map((s: ChainStep, i) => {
        const last = i === chain.steps.length - 1
        return (
          <li key={s.key} className="relative flex gap-3 pb-3">
            {!last && <span className={cn('absolute left-[9px] top-5 bottom-0 w-px', s.done ? 'bg-emerald-400' : 'bg-border')} />}
            <span className="relative z-[1] mt-0.5 grid size-[19px] shrink-0 place-items-center rounded-full bg-card">
              {s.done ? <Check className="size-4 rounded-full bg-emerald-500 p-0.5 text-white" strokeWidth={3} /> : s.current ? <CircleDot className="size-[18px] text-primary" /> : <Circle className="size-[18px] text-muted-foreground/50" />}
            </span>
            <div className={cn('grid min-w-0 flex-1 grid-cols-1 gap-0.5 rounded-lg px-2 py-1', s.mine && 'bg-primary/[0.07] ring-1 ring-primary/20')}>
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-[13px]">
                <b className={cn(s.kind === 'client' && 'text-purple-700')}>{s.label}</b>
                {s.mine && <span className="text-[10.5px] font-bold text-primary">this task</span>}
                {s.kind === 'approve' && <span className="text-[10.5px] font-semibold text-muted-foreground">approval</span>}
              </span>
              <span className="text-xs text-muted-foreground break-words">
                {s.done ? (
                  <>Done{s.doneBy ? ` by ${s.doneBy}` : ''}{s.doneAt ? ` · ${when(s.doneAt)}` : ''}</>
                ) : (
                  <>
                    {s.who.length ? s.who.join(', ') : 'Nobody named yet'}
                    {s.target ? ` · due ${dayText(s.target)}` : ''}
                  </>
                )}
              </span>
              {!s.done && s.planned.length > 0 && (
                <span className="flex flex-wrap gap-1">
                  {s.planned.map((p, j) => (
                    <span key={j} className={cn('rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold', p.day ? 'bg-foreground/[0.06] text-foreground/80' : 'bg-amber-500/12 text-amber-800')}>
                      {p.name.split(' ')[0]}: {p.day ? dayText(p.day) : 'in the buffer'}
                    </span>
                  ))}
                </span>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function Body({ detail, cal, me }: { detail: ItemDetail; cal: PlanCalendar; me: string | null }) {
  const it = detail.item
  const open = it.state === 'open'
  const [est, setEst] = useState(it.estimateMin === null ? '' : String(it.estimateMin))
  const [notes, setNotes] = useState(it.notes)
  const [waits, setWaits] = useState<string[]>(it.waitsFor)
  const place = usePlanMutation(placeItem)
  const lock = usePlanMutation(lockItem)
  const edit = usePlanMutation(editItem, 'Saved')
  const fixedDay = it.tied || (it.locked && !cal.can.manage)
  const days = cal.days.filter((d) => !d.past)
  const others: PlanItem[] = [...cal.days.flatMap((d) => d.items), ...cal.buffer.ready, ...cal.buffer.coming, ...cal.buffer.hold].filter((x) => x._id !== it._id && x.state === 'open')
  const canLink = cal.can.edit && open && it.kind !== 'step'
  const estChanged = est !== (it.estimateMin === null ? '' : String(it.estimateMin))
  return (
    <div className="grid grid-cols-1 gap-5 px-5 pb-8 pt-1">
      {open && it.flags.length > 0 && <FlagChips flags={it.flags} />}
      {it.state === 'done' && <p className="rounded-lg bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-800">Done{it.doneDay ? ` on ${dayText(it.doneDay)}` : ''}</p>}

      {it.piece && it.section ? (
        <div className="flex flex-wrap justify-end gap-1.5">
          <PieceActions piece={it.piece!} section={it.section!} me={me} big />
        </div>
      ) : null}

      <section className="grid grid-cols-1 gap-3 rounded-xl border border-border p-3">
        <label className="grid grid-cols-1 gap-1 text-xs font-bold text-muted-foreground">
          Day
          {fixedDay || !cal.can.edit || !open ? (
            <span className="text-sm font-semibold text-foreground">
              {dayText(it.day)}
              {it.tied && ' — the shoot day (change it in Shoots)'}
              {it.locked && ` — locked${it.lockedByName ? ` by ${it.lockedByName}` : ''}`}
            </span>
          ) : (
            <select
              className="h-9 rounded-lg border border-border bg-card px-2 text-sm font-semibold text-foreground"
              value={it.day ?? ''}
              onChange={(e) => place.mutate({ id: it._id, day: e.target.value || null }, { onSuccess: (r) => r.warning && toast.warning(r.warning) })}
              disabled={place.isPending}
            >
              <option value="">The buffer</option>
              {it.day && !days.some((d) => d.key === it.day) && <option value={it.day}>{dayText(it.day)}</option>}
              {days.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.isToday ? 'Today' : dayName(d.key)} {dayNum(d.key)}
                  {d.off ? ` — ${d.why === 'sunday' ? 'Sunday' : d.label}` : ''}
                </option>
              ))}
            </select>
          )}
        </label>
        {it.earliest?.after && open && (
          <p className="text-xs text-muted-foreground">
            Comes after <b className="text-foreground">{it.earliest.after.label}</b>
            {it.earliest.after.day ? `, planned for ${dayText(it.earliest.after.day)}` : ', which isn’t on a day yet'}.
          </p>
        )}
        {it.target && <p className="text-xs text-muted-foreground">Due {dayText(it.target)} to keep the piece on time.</p>}
        {cal.can.manage && it.day && open && (
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-4 accent-primary" checked={it.locked} onChange={(e) => lock.mutate({ id: it._id, locked: e.target.checked })} disabled={lock.isPending} />
            <Lock className="size-3.5 text-muted-foreground" /> Lock it to this day
          </label>
        )}
        <div className="grid grid-cols-1 gap-1 text-xs font-bold text-muted-foreground">
          Time it takes
          {cal.can.edit && open ? (
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                const n = est.trim() === '' ? null : Math.round(Number(est))
                if (n !== null && (!Number.isFinite(n) || n < 0 || n > 1440)) return toast.error('Minutes, from 0 to 1440')
                edit.mutate({ id: it._id, estimateMin: n })
              }}
            >
              <Input value={est} onChange={(e) => setEst(e.target.value.replace(/[^0-9]/g, ''))} inputMode="numeric" placeholder={String(it.usualMin)} className="h-9 w-24" aria-label="Minutes" />
              <span className="text-xs font-normal">min · usually {mins(it.usualMin)}</span>
              {estChanged && (
                <Button size="sm" type="submit" disabled={edit.isPending}>
                  Save
                </Button>
              )}
            </form>
          ) : (
            <span className="text-sm font-semibold text-foreground">{mins(it.minutes)}</span>
          )}
        </div>
      </section>

      {it.kind === 'own' && cal.can.edit && open && (
        <section className="grid grid-cols-1 gap-1.5">
          <h3 className="text-xs font-bold text-muted-foreground">Notes</h3>
          <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything to remember for it" />
          {notes !== it.notes && (
            <Button size="sm" className="justify-self-end" onClick={() => edit.mutate({ id: it._id, notes })} disabled={edit.isPending}>
              Save notes
            </Button>
          )}
        </section>
      )}
      {it.kind === 'own' && !(cal.can.edit && open) && it.notes && <p className="whitespace-pre-wrap text-sm">{it.notes}</p>}

      {canLink && others.length > 0 && (
        <section className="grid grid-cols-1 gap-1.5">
          <h3 className="text-xs font-bold text-muted-foreground">Waits for</h3>
          <p className="text-xs text-muted-foreground">It can’t go on a day before the tasks it waits for.</p>
          <div className="grid max-h-48 grid-cols-1 gap-0.5 overflow-y-auto rounded-lg border border-border p-1">
            {others.map((o) => (
              <label key={o._id} className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-[13px] hover:bg-secondary/60">
                <input type="checkbox" className="size-4 shrink-0" checked={waits.includes(o._id)} onChange={(e) => setWaits((w) => (e.target.checked ? [...w, o._id] : w.filter((x) => x !== o._id)))} />
                <span className="size-2 shrink-0 rounded-full" style={{ background: colorOf(o) }} />
                <span className="min-w-0 flex-1 truncate">{o.title}</span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{o.day ? dayNum(o.day) : 'buffer'}</span>
              </label>
            ))}
          </div>
          {waits.join() !== it.waitsFor.join() && (
            <Button size="sm" className="justify-self-end" onClick={() => edit.mutate({ id: it._id, waitsFor: waits })} disabled={edit.isPending}>
              Save links
            </Button>
          )}
        </section>
      )}

      {detail.chain && (
        <section className="grid grid-cols-1 gap-2">
          <h3 className="flex flex-wrap items-baseline gap-x-2 text-xs font-bold text-muted-foreground">
            The piece, step by step
            {detail.chain.shootDay && (
              <span className="inline-flex items-center gap-1 font-semibold text-orange-800">
                <Camera className="size-3" /> shoot {dayText(detail.chain.shootDay)}
              </span>
            )}
          </h3>
          <Chain chain={detail.chain} />
          <Link to={`/tickets/${detail.chain.ticket}`} className="inline-flex items-center gap-1 justify-self-start text-xs font-bold text-primary hover:underline">
            <ExternalLink className="size-3" /> Open {detail.chain.code || 'the piece'}
          </Link>
        </section>
      )}

      {detail.history.length > 0 && (
        <section className="grid grid-cols-1 gap-1.5">
          <h3 className="text-xs font-bold text-muted-foreground">What happened</h3>
          <ul className="grid grid-cols-1 gap-1.5">
            {detail.history.map((h, i) => (
              <li key={i} className="grid grid-cols-1 text-[12.5px]">
                <span className="break-words">
                  <b>{ACTION[h.action] || h.action}</b>
                  {(h.action === 'moved' || h.action === 'placed' || h.action === 'carried') && h.to ? ` → ${dayText(h.to)}` : ''}
                  {h.note ? ` — ${h.note}` : ''}
                </span>
                <span className="text-[11px] text-muted-foreground">
                  {h.by} · {when(h.at)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

export function TaskDetailSheet({ id, cal, me, onClose }: { id: string | null; cal: PlanCalendar; me: string | null; onClose: () => void }) {
  const q = usePlanItem(id)
  const d = q.data
  return (
    <Sheet open={Boolean(id)} onOpenChange={(v) => !v && onClose()}>
      <SheetContent className="max-w-[460px]">
        <div className="grid grid-cols-1 gap-1 px-5 pb-3 pt-5 pr-12">
          <SheetTitle className="text-base font-extrabold leading-snug break-words">{d?.item.title || 'Task'}</SheetTitle>
          <SheetDescription className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
            {d?.item.sub}
            {d && d.owner.userId !== cal.owner.userId ? null : d && !cal.can.own ? (
              <span className="inline-flex items-center gap-1">
                <Users className="size-3" /> {d.owner.name}’s calendar
              </span>
            ) : null}
          </SheetDescription>
        </div>
        {q.isLoading ? (
          <div className="grid grid-cols-1 gap-3 px-5">
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
          </div>
        ) : q.isError ? (
          <p className="px-5 text-sm text-muted-foreground">This task can’t be opened — it may have left the calendar.</p>
        ) : d ? (
          <Body key={`${d.item._id}-${d.item.estimateMin}-${d.item.notes}-${d.item.waitsFor.join()}`} detail={d} cal={cal} me={me} />
        ) : (
          <div className="grid place-items-center py-10">
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}

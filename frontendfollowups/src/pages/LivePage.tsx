import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRightLeft, BarChart3, CheckCheck, Coffee, GripVertical, Hourglass, Inbox, Loader2, Moon, Radio, Timer } from 'lucide-react'
import { TicketNav } from '@/components/layout/TicketNav'
import { TicketDrawer } from '@/components/tickets/TicketPanel'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { LiveDot } from '@/pages/MyWorkPage'
import { clock, dueText, hm, minutesSince, useNow } from '@/components/board/PieceRow'
import { reassignPiece, type LiveBoard, type MoveField, type PersonCard, type PersonState, type Piece } from '@/api/board.api'
import { useBoardMutation, useLiveBoard } from '@/hooks/useBoard'
import { useAuth } from '@/hooks/useAuth'
import { hasRole } from '@/lib/access'
import { cn } from '@/lib/utils'

const STATE: Record<PersonState, { label: string; bar: string; chip: string }> = {
  working: { label: 'Working', bar: 'bg-emerald-500', chip: 'bg-emerald-500/12 text-emerald-800' },
  other: { label: 'Other work', bar: 'bg-sky-500', chip: 'bg-sky-500/12 text-sky-800' },
  idle: { label: 'Idle', bar: 'bg-amber-500', chip: 'bg-amber-500/15 text-amber-800' },
  free: { label: 'Free', bar: 'bg-slate-300', chip: 'bg-slate-500/10 text-slate-700' },
  away: { label: 'Away', bar: 'bg-slate-200', chip: 'bg-slate-500/10 text-slate-500' },
}
const FILTERS: { key: 'all' | PersonState; label: string }[] = [
  { key: 'all', label: 'Everyone' },
  { key: 'working', label: 'Working' },
  { key: 'idle', label: 'Idle' },
  { key: 'free', label: 'Free' },
  { key: 'away', label: 'Away' },
]

type Move = { piece: Piece; field: MoveField; from: PersonCard | null; to: { _id: string; name: string } }

// Who a piece can go to: for a client piece, someone who does that role (an
// editor's edit to another editor); a one-off task, to anyone.
function fits(piece: Piece, person: PersonCard) {
  const f = piece.moveField
  if (!f) return false
  return f === 'raisedFor' || f === 'approver' || person.roles.includes(f)
}

function PieceChip({ piece, from, people, onMove, onOpen }: { piece: Piece; from: PersonCard | null; people: PersonCard[]; onMove: (m: Move) => void; onOpen: (id: string) => void }) {
  const [menu, setMenu] = useState(false)
  const field = piece.moveField
  const others = field ? people.filter((p) => p._id !== from?._id && fits(piece, p)) : []
  const movable = others.length > 0
  return (
    <div
      draggable={movable}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-piece', JSON.stringify({ id: piece._id, from: from?._id ?? null }))
        e.dataTransfer.effectAllowed = 'move'
      }}
      className={cn('group flex items-center gap-1.5 rounded-lg border border-border bg-background px-1.5 py-1 text-[12px]', movable && 'cursor-grab active:cursor-grabbing', piece.isOverdue && 'border-red-300 bg-red-50/60', piece.isSentBack && 'border-pink-300 bg-pink-50/60')}
      title={movable ? 'Drag onto someone else to give it to them' : undefined}
    >
      {movable && <GripVertical className="size-3 shrink-0 text-muted-foreground/60" />}
      <span className="size-2 shrink-0 rounded-full" style={{ background: piece.typeColor || piece.color }} />
      <button type="button" onClick={() => onOpen(piece._id)} className="grid min-w-0 flex-1 grid-cols-1 text-left leading-tight" title={[piece.clientName, piece.isTask ? piece.title : `${piece.typeLabel} · ${piece.stageLabel}`].filter(Boolean).join(' · ')}>
        <span className="truncate font-bold">{piece.isTask ? piece.title : `${piece.typeLabel} · ${piece.stageLabel}`}</span>
        <span className="truncate text-[10.5px] text-muted-foreground">{piece.clientName || 'Task'}</span>
      </button>
      <span className={cn('shrink-0 text-[10.5px] font-semibold', piece.isOverdue ? 'text-red-700' : 'text-muted-foreground')}>{dueText(piece).replace('Due ', '')}</span>
      {movable && field && (
        <Popover open={menu} onOpenChange={setMenu}>
          <PopoverTrigger asChild>
            <button type="button" aria-label="Give it to someone else" className="grid size-5 shrink-0 place-items-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground">
              <ArrowRightLeft className="size-3" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-56 p-1">
            <p className="px-2 py-1 text-[11px] font-bold text-muted-foreground">Give it to</p>
            {others.map((p) => (
              <button
                key={p._id}
                type="button"
                onClick={() => {
                  setMenu(false)
                  onMove({ piece, field, from, to: { _id: p._id, name: p.name } })
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary"
              >
                <span className={cn('size-2 rounded-full', STATE[p.state].bar)} />
                <span className="flex-1 truncate">{p.name}</span>
                <span className="text-[10px] text-muted-foreground">{STATE[p.state].label}</span>
              </button>
            ))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}

function Person({ p, everyone, now, onMove, onOpen, canMove }: { p: PersonCard; everyone: PersonCard[]; now: number; onMove: (m: Move) => void; onOpen: (id: string) => void; canMove: boolean }) {
  const [over, setOver] = useState(false)
  const st = STATE[p.state]
  const since = p.now ? minutesSince(p.now.since, now) : p.idleSince ? minutesSince(p.idleSince, now) : null
  return (
    <article
      aria-label={`${p.name} — ${st.label}`}
      onDragOver={(e) => {
        if (!canMove || !e.dataTransfer.types.includes('application/x-piece')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        setOver(false)
        const raw = e.dataTransfer.getData('application/x-piece')
        if (!raw) return
        const d = JSON.parse(raw) as { id: string; from: string | null }
        if (d.from === p._id) return
        const from = everyone.find((x) => x._id === d.from) || null
        const piece = from ? [...from.queue, ...from.approve].find((x) => x._id === d.id) : null
        if (piece?.moveField && fits(piece, p)) onMove({ piece, field: piece.moveField, from, to: { _id: p._id, name: p.name } })
      }}
      className={cn('relative grid grid-cols-1 content-start gap-2 overflow-hidden rounded-2xl border border-border bg-card p-3 pt-3.5 transition', over && 'ring-2 ring-primary', p.state === 'away' && 'opacity-60')}
    >
      <span className={cn('absolute inset-x-0 top-0 h-1', st.bar)} />
      <header className="flex items-start gap-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-secondary text-xs font-black text-foreground/70">
          {p.name
            .split(/\s+/)
            .slice(0, 2)
            .map((x) => x[0])
            .join('')
            .toUpperCase()}
        </span>
        <div className="grid min-w-0 flex-1 grid-cols-1 gap-0.5">
          <span className="truncate text-sm font-extrabold" title={p.name}>
            {p.name}
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <span className={cn('shrink-0 rounded-full px-2 py-px text-[10.5px] font-extrabold whitespace-nowrap', st.chip)}>
              {p.onLeave ? 'On leave' : st.label}
              {since !== null && p.state !== 'away' ? ` · ${hm(since)}` : ''}
            </span>
            <span className="truncate text-[11px] text-muted-foreground">{p.designation || p.roles.join(', ')}</span>
          </span>
        </div>
      </header>

      {p.now?.kind === 'piece' && p.now.piece ? (
        <button type="button" onClick={() => p.now?.kind === 'piece' && p.now.piece && onOpen(p.now.piece._id)} className="grid grid-cols-1 gap-0.5 rounded-xl bg-emerald-500/[0.08] px-2.5 py-2 text-left ring-1 ring-emerald-500/25">
          <span className="text-[10px] font-extrabold tracking-wider text-emerald-800 uppercase">Now · since {clock(p.now.since)}</span>
          <span className="truncate text-[13px] font-bold">
            {p.now.piece.clientName ? `${p.now.piece.clientName} · ` : ''}
            {p.now.piece.isTask ? p.now.piece.title : p.now.piece.typeLabel || p.now.piece.title}
          </span>
          {p.now.piece.stageLabel && !p.now.piece.isTask && <span className="text-[11px] text-muted-foreground">{p.now.piece.stageLabel}</span>}
        </button>
      ) : p.now?.kind === 'other' ? (
        <div className="rounded-xl bg-sky-500/[0.08] px-2.5 py-2 text-[13px] font-bold ring-1 ring-sky-500/25">
          <span className="block text-[10px] font-extrabold tracking-wider text-sky-800 uppercase">Now · since {clock(p.now.since)}</span>
          {p.now.label}
        </div>
      ) : p.state === 'away' ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Moon className="size-3.5" /> On leave today
        </p>
      ) : (
        <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
          <Coffee className="mt-px size-3.5 shrink-0" />
          <span className="min-w-0">
            {p.state === 'idle' ? `Not on anything${p.idleSince ? ` since ${clock(p.idleSince)}` : ''} — ${p.queue.length + p.approve.length} waiting on them` : 'Nothing waiting on them'}
            {!p.inToday && ' · no scan yet today'}
          </span>
        </p>
      )}

      {p.queue.length > 0 && (
        <div className="grid grid-cols-1 gap-1">
          <span className="flex items-center gap-1 text-[10.5px] font-extrabold tracking-wider text-muted-foreground uppercase">
            <Inbox className="size-3" /> To do · {p.queue.length}
          </span>
          {p.queue.slice(0, 6).map((x) => (
            <PieceChip key={x._id} piece={x} from={p} people={canMove ? everyone : []} onMove={onMove} onOpen={onOpen} />
          ))}
          {p.queue.length > 6 && <span className="text-[11px] text-muted-foreground">+{p.queue.length - 6} more</span>}
        </div>
      )}
      {p.approve.length > 0 && (
        <div className="grid grid-cols-1 gap-1">
          <span className="flex items-center gap-1 text-[10.5px] font-extrabold tracking-wider text-muted-foreground uppercase">
            <CheckCheck className="size-3" /> To approve · {p.approve.length}
          </span>
          {p.approve.slice(0, 3).map((x) => (
            <PieceChip key={x._id} piece={x} from={p} people={canMove ? everyone : []} onMove={onMove} onOpen={onOpen} />
          ))}
        </div>
      )}
      <footer className="flex flex-wrap gap-x-3 gap-y-0.5 border-t border-border pt-2 text-[11px] text-muted-foreground">
        <span title="Time on the timer today">
          <Timer className="mr-0.5 inline size-3" />
          {hm(p.workedMinutes)}
        </span>
        <span title="Finished today">
          <CheckCheck className="mr-0.5 inline size-3" />
          {p.doneToday.length} done
        </span>
        {p.waiting.length > 0 && (
          <span title="With approvers">
            <Hourglass className="mr-0.5 inline size-3" />
            {p.waiting.length} with approvers
          </span>
        )}
        {p.coming > 0 && <span title="Theirs once earlier steps are done">{p.coming} coming</span>}
      </footer>
    </article>
  )
}

function MoveDialog({ move, onClose }: { move: Move; onClose: () => void }) {
  const m = useBoardMutation(reassignPiece, (p) => `${p.clientName ? `${p.clientName} · ` : ''}${p.typeLabel} is now ${move.to.name}’s`)
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Give it to {move.to.name}?</DialogTitle>
          <DialogDescription>
            {move.piece.clientName ? `${move.piece.clientName} · ` : ''}
            {move.piece.isTask ? move.piece.title : `${move.piece.typeLabel} (${move.piece.stageLabel})`}
            {move.from ? ` — now ${move.from.name}’s.` : '.'} It moves off {move.from ? `${move.from.name}’s` : 'the'} list onto {move.to.name}’s, and they are told.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => m.mutate({ id: move.piece._id, field: move.field, employeeId: move.to._id }, { onSuccess: onClose })} disabled={m.isPending}>
            {m.isPending && <Loader2 className="size-4 animate-spin" />} Give it to {move.to.name.split(' ')[0]}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Counts({ data }: { data: LiveBoard }) {
  const c = data.counts
  return (
    <div className="flex flex-wrap gap-2">
      {(['working', 'idle', 'free', 'other', 'away'] as PersonState[]).map((k) =>
        c[k] || k === 'working' || k === 'idle' || k === 'free' ? (
          <span key={k} className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-extrabold', STATE[k].chip)}>
            <span className={cn('size-2 rounded-full', STATE[k].bar)} />
            {c[k]} {STATE[k].label.toLowerCase()}
          </span>
        ) : null
      )}
    </div>
  )
}

// The live team board — admin, the CEO and the Team Lead. Every editor,
// designer, videographer, Social Media Manager and Content Manager: what they
// are on right now and since when, what is waiting on them, who is free, who
// is away. Drag a piece from someone's list onto someone else (or use the
// arrows) to give it to them. Updates the moment anything changes.
export default function LivePage() {
  const { user } = useAuth()
  const allowed = hasRole(user, 'admin', 'ceo', 'team_lead')
  const { data, isLoading, isError } = useLiveBoard(allowed)
  const [filter, setFilter] = useState<'all' | PersonState>('all')
  const [move, setMove] = useState<Move | null>(null)
  const [drawer, setDrawer] = useState<string | null>(null)
  const now = useNow(20_000)
  const groups = useMemo(() => (data ? data.groups.map((g) => ({ ...g, shown: g.people.filter((p) => filter === 'all' || p.state === filter) })) : []), [data, filter])
  // Everyone once (someone who edits and shoots is in both groups).
  const everyone = useMemo(() => [...new Map((data?.groups || []).flatMap((g) => g.people).map((p) => [p._id, p])).values()], [data])

  return (
    <>
      <TicketNav />
      <main className="mx-auto grid grid-cols-1 w-full max-w-[1500px] gap-4 px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight">
              <Radio className="size-6 text-emerald-600" /> Live team board <LiveDot />
            </h1>
            <p className="text-sm text-muted-foreground">Who is working on what, who has work waiting, who is free. Drag a piece onto someone to give it to them.</p>
          </div>
          <Link to="/live/report" className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold hover:bg-secondary/60">
            <BarChart3 className="size-4" /> Today’s report
          </Link>
        </div>
        {!allowed ? (
          <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">The live team board is for admin, the CEO and the Team Lead.</p>
        ) : isLoading ? (
          <Skeleton className="h-96 rounded-2xl" />
        ) : isError || !data ? (
          <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">The board couldn’t be loaded — refresh the page.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Counts data={data} />
              <div role="group" aria-label="Show" className="inline-flex rounded-xl bg-secondary/70 p-0.5">
                {FILTERS.map((f) => (
                  <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)} className={cn('h-7 rounded-[10px] px-2.5 text-xs font-bold transition', filter === f.key ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            {data.unassigned.length > 0 && (
              <section className="grid grid-cols-1 gap-1.5 rounded-2xl border border-amber-300 bg-amber-50/60 p-3">
                <h2 className="text-sm font-extrabold text-amber-900">Waiting on nobody — {data.unassigned.length} piece{data.unassigned.length === 1 ? '' : 's'} with no one named for the step</h2>
                <ul className="grid grid-cols-1 gap-1 text-sm">
                  {data.unassigned.slice(0, 8).map((p) => (
                    <li key={p._id}>
                      <button type="button" onClick={() => setDrawer(p._id)} className="hover:underline">
                        <b>{p.clientName}</b> · {p.typeLabel} · {p.step?.label} ({p.step?.roleLabel})
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {!data.people && <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">Nobody is on client work yet — name people on the clients’ month plans (Clients) or place them in the Organisation chart.</p>}
            {groups.map((g) =>
              g.shown.length ? (
                <section key={g.key} aria-label={g.label} className="grid grid-cols-1 gap-2">
                  <h2 className="flex items-center gap-2 text-[12px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">
                    {g.label} · {g.people.length}
                    <span className="font-semibold tracking-normal normal-case">
                      {g.people.filter((p) => p.state === 'working').length} working · {g.people.filter((p) => p.state === 'idle').length} idle · {g.people.filter((p) => p.state === 'free').length} free
                    </span>
                  </h2>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-3">
                    {g.shown.map((p) => (
                      <Person key={`${g.key}-${p._id}`} p={p} everyone={everyone} now={now} onMove={setMove} onOpen={setDrawer} canMove={data.canReassign} />
                    ))}
                  </div>
                </section>
              ) : null
            )}
          </>
        )}
      </main>
      {move && <MoveDialog move={move} onClose={() => setMove(null)} />}
      <TicketDrawer id={drawer} onOpenChange={(v) => !v && setDrawer(null)} />
    </>
  )
}

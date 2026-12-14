import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, CheckCheck, ChevronDown, Clock3, Hourglass, Inbox, ListChecks, Lock, Pause, Radio, Sparkles, UsersRound } from 'lucide-react'
import { TicketNav } from '@/components/layout/TicketNav'
import { TicketDrawer } from '@/components/tickets/TicketPanel'
import { PieceActions, PieceRow, StageTrail, clock, hm, minutesSince, useNow } from '@/components/board/PieceRow'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import type { Piece } from '@/api/board.api'
import { pauseTimer } from '@/api/board.api'
import type { TodoItem } from '@/api/todos.api'
import { useBoardMutation, useLiveConnected, useMyWork } from '@/hooks/useBoard'
import { usePendingHours } from '@/hooks/useWork'
import { useTodoView } from '@/hooks/useTodos'
import { useWeek } from '@/hooks/useWeeklyCalendar'
import { mondayOf, nowIst } from '@/components/weeklyCalendar/calendarUtils'
import { cn } from '@/lib/utils'

const clockMin = (min: number) => {
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

function TodoRow({ i }: { i: TodoItem }) {
  const late = Boolean(i.dueAt && new Date(i.dueAt) < new Date(new Date().toDateString()))
  return (
    <Link to={`/todos?list=${i.list}`} className="flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] hover:bg-secondary/60">
      <span className={cn('size-3.5 shrink-0 rounded-full border-2', i.state === 'done' ? 'border-amber-500 bg-amber-100' : 'border-muted-foreground/45')} />
      <span className="min-w-0 flex-1 truncate font-semibold">{i.text}</span>
      {i.dueAt && <span className={cn('shrink-0 text-[11px] font-semibold', late ? 'text-red-700' : 'text-muted-foreground')}>{new Date(i.dueAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>}
    </Link>
  )
}

export function LiveDot() {
  const live = useLiveConnected()
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold', live ? 'bg-emerald-500/12 text-emerald-700' : 'bg-secondary text-muted-foreground')} title={live ? 'Updates the moment anything changes' : 'Reconnecting — refreshing every 15 seconds meanwhile'}>
      <span className={cn('size-1.5 rounded-full', live ? 'bg-emerald-500' : 'bg-muted-foreground/50')} />
      {live ? 'Live' : 'Connecting…'}
    </span>
  )
}

function Section({ title, hint, icon: Icon, tone, pieces, section, me, onOpen, empty }: { title: string; hint?: string; icon: typeof Clock3; tone?: string; pieces: Piece[]; section: 'changes' | 'todo' | 'approve' | 'client' | 'waiting' | 'coming'; me: string | null; onOpen: (id: string) => void; empty?: string }) {
  if (!pieces.length && !empty) return null
  return (
    <section aria-label={title} className="grid grid-cols-1 gap-1">
      <h2 className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">
        <span className="flex items-center gap-2 whitespace-nowrap">
          <Icon className={cn('size-3.5', tone)} />
          {title} · {pieces.length}
        </span>
        {hint && <span className="font-semibold tracking-normal normal-case">— {hint}</span>}
      </h2>
      {pieces.length ? (
        <div className="grid grid-cols-1 gap-0.5 rounded-2xl border border-border bg-card p-1">
          {pieces.map((p) => (
            <PieceRow key={p._id} piece={p} section={section} me={me} onOpen={onOpen} />
          ))}
        </div>
      ) : (
        <p className="rounded-2xl border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">{empty}</p>
      )}
    </section>
  )
}

// My work — the landing page of Task Management. What is on you now, as
// to-dos: Start when you begin (your managers see it live), Done when it is
// finished (it goes on to whoever approves it). Approvals have Approve and
// Send back. Then what you sent for approval, what is coming to you, and what
// you finished today.
export default function MyWorkPage() {
  const [drawer, setDrawer] = useState<string | null>(null)
  const [showComing, setShowComing] = useState(false)
  const now = useNow()
  const { data, isLoading, isError } = useMyWork()
  const { data: pending } = usePendingHours()
  const assigned = useTodoView('assigned')
  const today = useTodoView('today')
  const verify = useTodoView('verify')
  const week = useWeek(mondayOf(nowIst().day))
  const pause = useBoardMutation(pauseTimer, 'Paused')
  const me = data?.me.employeeId ?? null
  const s = data?.sections
  const order = useMemo(() => (s ? [...s.doing, ...s.changes, ...s.todo, ...s.approve, ...s.client, ...s.waiting, ...s.coming].map((p) => p._id) : []), [s])
  const dIdx = drawer ? order.indexOf(drawer) : -1

  const todos = useMemo(() => {
    const seen = new Set<string>()
    const out: TodoItem[] = []
    for (const i of [...(assigned.data?.items || []), ...(today.data?.items || [])]) {
      if (seen.has(i._id) || i.state === 'verified') continue
      seen.add(i._id)
      out.push(i)
    }
    return out
  }, [assigned.data, today.data])
  const agenda = useMemo(() => {
    const w = week.data
    if (!w) return []
    return w.events
      .filter((ev) => ev.day === w.today && !(ev as { cancelledAt?: string | null }).cancelledAt)
      .map((ev) => ({ id: `${ev._id}-${ev.startMin}`, title: ev.title || 'Busy', start: ev.startMin }))
      .sort((a, b) => a.start - b.start)
  }, [week.data])

  const running = data?.timer.running
  const doing = s?.doing[0]
  // The same count as the menu's badge and the dashboard card: everything on you, what you are doing included.
  const onYou = s ? s.doing.length + s.changes.length + s.todo.length + s.approve.length + s.client.length : 0
  const late = s ? [...s.changes, ...s.todo, ...s.approve].filter((p) => p.isOverdue).length : 0

  return (
    <>
      <TicketNav />
      <main className="mx-auto grid grid-cols-1 w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <h1 className="flex items-center gap-2 text-2xl font-black tracking-tight">
              My work <LiveDot />
            </h1>
            <p className="text-sm text-muted-foreground">
              {isLoading
                ? 'Gathering what is on you…'
                : onYou
                  ? `${onYou} thing${onYou === 1 ? '' : 's'} on you${late ? ` · ${late} late` : ''}. Press Start when you begin, Done when it’s finished.`
                  : 'Nothing is waiting on you right now.'}
            </p>
          </div>
          {data && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Clock3 className="size-3.5" /> Worked today: <b className="text-foreground">{hm(data.timer.todayMinutes)}</b>
            </div>
          )}
        </div>

        {/* Doing now */}
        {running ? (
          <section aria-label="Doing now" className="grid grid-cols-1 gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="grid grid-cols-1 min-w-0 gap-1">
                <span className="flex items-center gap-2 text-[11px] font-extrabold tracking-[0.12em] text-emerald-800 uppercase">
                  <span className="relative flex size-2">
                    <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
                  </span>
                  Doing now · since {clock(running.startedAt)} · {hm(minutesSince(running.startedAt, now))}
                </span>
                {doing ? (
                  <button type="button" onClick={() => setDrawer(doing._id)} className="grid grid-cols-1 gap-1 text-left">
                    <span className="text-lg font-black">
                      {doing.clientName ? `${doing.clientName} · ` : ''}
                      {doing.isTask ? doing.title : doing.typeLabel}
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      {/* Client work: the trail shows the step it is on; a task has no trail, so it says what it is. */}
                      {doing.isTask || !doing.stages.length ? <span className="font-bold text-foreground/80">{doing.isTask ? (doing.step?.approval ? 'To approve' : 'Task') : doing.stageLabel}</span> : <StageTrail stages={doing.stages} current={doing.stageKey} />}
                    </span>
                  </button>
                ) : (
                  <span className="text-lg font-black">{running.ticket ? running.ticket.title : running.otherLabel}</span>
                )}
              </div>
              {doing ? (
                <PieceActions piece={doing} section="doing" me={me} big />
              ) : (
                <Button variant="outline" onClick={() => pause.mutate(undefined)}>
                  <Pause className="size-4" /> Pause
                </Button>
              )}
            </div>
          </section>
        ) : (
          data && onYou > 0 && (
            <p className="flex items-start gap-2 rounded-2xl border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>
                Press <b className="text-foreground">Start</b> on what you pick up — the team board shows what you’re on, live.
              </span>
            </p>
          )
        )}

        <div className="flex flex-wrap items-start gap-4">
          <div className="grid grid-cols-1 min-w-0 flex-[999_1_520px] gap-4">
            {isLoading ? (
              <Skeleton className="h-64 rounded-2xl" />
            ) : isError || !s ? (
              <p className="rounded-2xl border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">Your work couldn’t be loaded — refresh the page.</p>
            ) : (
              <>
                <Section title="Changes asked" hint="sent back to you" icon={CheckCheck} tone="text-pink-600" pieces={s.changes} section="changes" me={me} onOpen={setDrawer} />
                <Section title="To do" icon={ListChecks} tone="text-primary" pieces={s.todo} section="todo" me={me} onOpen={setDrawer} empty={!onYou ? 'Nothing to do right now. New work shows up here the moment it reaches you.' : undefined} />
                <Section title="To approve" icon={CheckCheck} tone="text-emerald-600" pieces={s.approve} section="approve" me={me} onOpen={setDrawer} />
                <Section title="With the client" hint="record their answer when they give it to you" icon={UsersRound} tone="text-purple-600" pieces={s.client} section="client" me={me} onOpen={setDrawer} />
                <Section title="Sent for approval" icon={Hourglass} tone="text-amber-600" pieces={s.waiting} section="waiting" me={me} onOpen={setDrawer} />
                {s.coming.length > 0 && (
                  <section aria-label="Coming up" className="grid grid-cols-1 gap-1">
                    <button type="button" aria-expanded={showComing} onClick={() => setShowComing((v) => !v)} className="flex w-fit max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 px-1 text-left text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase hover:text-foreground">
                      <span className="flex items-center gap-2 whitespace-nowrap">
                        <Inbox className="size-3.5" /> Coming up · {s.coming.length}
                        <ChevronDown className={cn('size-3.5 transition', showComing && 'rotate-180')} />
                      </span>
                      <span className="font-semibold tracking-normal normal-case">— yours once the steps before are done</span>
                    </button>
                    {showComing && (
                      <div className="grid grid-cols-1 gap-0.5 rounded-2xl border border-border bg-card p-1">
                        {s.coming.map((p) => (
                          <PieceRow key={p._id} piece={p} section="coming" me={me} onOpen={setDrawer} />
                        ))}
                      </div>
                    )}
                  </section>
                )}
                {data.doneToday.length > 0 && (
                  <section aria-label="Done today" className="grid grid-cols-1 gap-1">
                    <h2 className="flex items-center gap-2 px-1 text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">
                      <CheckCheck className="size-3.5 text-emerald-600" /> Done today · {data.doneToday.length}
                    </h2>
                    <ul className="grid grid-cols-1 gap-0.5 rounded-2xl border border-border bg-card p-2 text-sm">
                      {data.doneToday.map((d, i) => (
                        <li key={`${d.ticket}-${i}`} className="grid grid-cols-[4rem_minmax(0,1fr)] items-baseline gap-x-2 px-1 py-0.5">
                          <span className="text-xs text-muted-foreground">{clock(d.at)}</span>
                          <span className="min-w-0 break-words">
                            <span className="font-semibold">
                              {d.clientName ? `${d.clientName} · ` : ''}
                              {d.typeLabel}
                            </span>{' '}
                            <span className="text-muted-foreground">{d.step}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}
          </div>

          <aside aria-label="Today" className="grid grid-cols-1 min-w-0 flex-[1_1_280px] gap-3 lg:max-w-[340px]">
            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-border bg-card p-3.5">
              <Link to="/calendar" className="flex items-center gap-2 text-sm font-bold hover:text-primary">
                <CalendarDays className="size-4 text-primary" />
                <span className="flex-1">Today on your calendar</span>
              </Link>
              {week.isLoading ? (
                <Skeleton className="h-12 rounded-lg" />
              ) : agenda.length ? (
                <ul className="grid grid-cols-1 gap-1">
                  {agenda.map((a) => (
                    <li key={a.id} className="flex items-baseline gap-2 text-sm">
                      <span className="w-[4.5rem] shrink-0 text-xs font-semibold text-muted-foreground">{clockMin(a.start)}</span>
                      <span className="min-w-0 flex-1 truncate">{a.title}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted-foreground">Nothing booked today.</p>
              )}
            </div>
            {data?.me.seesBoard && (
              <Link to="/live" className="grid grid-cols-1 gap-1 rounded-2xl border border-border bg-card p-3.5 transition hover:border-primary/30 hover:shadow-sm">
                <span className="flex items-center gap-2 text-sm font-bold">
                  <Radio className="size-4 text-emerald-600" />
                  <span className="flex-1">Live team board</span>
                </span>
                <span className="text-xs text-muted-foreground">Who is working on what, who has work waiting, who is free.</span>
              </Link>
            )}
            {(data?.toStart ?? 0) > 0 && (
              <Link to="/progress" className="grid grid-cols-1 gap-1 rounded-2xl border border-border bg-card p-3.5 transition hover:border-primary/30 hover:shadow-sm">
                <span className="flex items-center gap-2 text-sm font-bold">
                  <Lock className="size-4" />
                  <span className="flex-1">Not started yet</span>
                  <span className="rounded-full bg-foreground px-2 text-xs font-extrabold text-background">{data?.toStart}</span>
                </span>
                <span className="text-xs text-muted-foreground">This month’s pieces nobody has started — start them from a client’s progress.</span>
              </Link>
            )}
            <div className="grid grid-cols-1 gap-1 rounded-2xl border border-border bg-card p-3">
              <Link to="/todos" className="flex items-center gap-2 px-1 text-sm font-bold hover:text-primary">
                <ListChecks className="size-4 text-primary" />
                <span className="flex-1">Your to-dos</span>
                {(verify.data?.counts.verify ?? 0) > 0 && <span className="rounded-full bg-amber-500 px-2 text-[10px] font-extrabold text-white">{verify.data?.counts.verify} to verify</span>}
              </Link>
              {todos.length ? todos.slice(0, 8).map((i) => <TodoRow key={i._id} i={i} />) : <p className="px-1 text-xs text-muted-foreground">No to-dos for you.</p>}
              {todos.length > 8 && (
                <Link to="/todos" className="px-1 text-xs font-semibold text-primary hover:underline">
                  {todos.length - 8} more
                </Link>
              )}
            </div>
            {pending && pending.length > 0 && (
              <Link to="/time" className="grid grid-cols-1 gap-1 rounded-2xl border border-border bg-card p-3.5 transition hover:border-primary/30">
                <span className="flex items-center gap-2 text-sm font-bold">
                  <Clock3 className="size-4 text-amber-600" />
                  <span className="flex-1">Hours to confirm</span>
                  <span className="rounded-full bg-foreground px-2 text-xs font-extrabold text-background">{pending.length}</span>
                </span>
                <span className="text-xs text-muted-foreground">Steps of yours someone else handed on.</span>
              </Link>
            )}
          </aside>
        </div>
      </main>
      <TicketDrawer
        id={drawer}
        onOpenChange={(v) => !v && setDrawer(null)}
        position={dIdx >= 0 ? `${dIdx + 1} of ${order.length}` : undefined}
        onPrev={dIdx > 0 ? () => setDrawer(order[dIdx - 1]) : undefined}
        onNext={dIdx >= 0 && dIdx < order.length - 1 ? () => setDrawer(order[dIdx + 1]) : undefined}
      />
    </>
  )
}

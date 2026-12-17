import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Camera, ChevronDown, ChevronLeft, ChevronRight, Inbox, Maximize2, Minimize2, Plus, RotateCcw, Search, Users, Video } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { CalendarSwitch } from '@/components/calendar/CalendarSwitch'
import { TaskCard, type MoveTo } from '@/components/planner/TaskCard'
import { TaskDetailSheet } from '@/components/planner/TaskDetailSheet'
import { NewTaskDialog } from '@/components/planner/NewTaskDialog'
import { TeamWeek } from '@/components/planner/TeamWeek'
import { addDays, dayLong, dayName, dayNum, mins, placeItem, replan, type PlanCalendar, type PlanDay, type PlanItem } from '@/api/planner.api'
import { calendarKey, errorText, useCalendar, usePlanMutation, usePlanPeople, useTeamGrid } from '@/hooks/usePlanner'
import { useAuth } from '@/hooks/useAuth'
import { hasRole } from '@/lib/access'
import { cn } from '@/lib/utils'

// The task calendar (Calendar → Tasks, the default view): the days across,
// each with its tasks in the order they'll be done, and the buffer below —
// tasks on no day yet, to pull in when a day's work is done. Drag a task to
// another day, within a day, or to the buffer; on a phone, a task's menu
// moves it. A piece's steps keep their order across people: a step can't go
// before the one it comes after. Team Lead, CEO and admin open anyone's
// calendar (or everyone's week) and can lock a task to a day. Full screen
// hides everything else.

const DAYS = 7
type Lane = 'ready' | 'coming' | 'hold'
const LANES: { key: Lane; label: string; hint: string }[] = [
  { key: 'ready', label: 'Ready', hint: 'Can be done now — pull one in when a day’s work is done' },
  { key: 'coming', label: 'Coming', hint: 'Waits for a step before it' },
  { key: 'hold', label: 'On hold', hint: 'Held, or waiting in a lineup' },
]

function useMedia(query: string) {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches)
  useEffect(() => {
    const mq = window.matchMedia(query)
    const f = () => setM(mq.matches)
    mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [query])
  return m
}

const laneOf = (it: PlanItem): Lane => {
  if (it.kind === 'step') {
    if (it.onHold) return 'hold'
    if (it.current && it.ready) return 'ready'
    if (it.current) return 'hold'
    return 'coming'
  }
  return 'ready'
}
const openItems = (d: PlanDay) => d.items.filter((i) => i.state === 'open')
const doneItems = (d: PlanDay) => d.items.filter((i) => i.state === 'done')

// The calendar with a task moved, shown at once while the server saves it.
function moveLocal(cal: PlanCalendar, id: string, day: string | null, before: string | null): PlanCalendar {
  let item: PlanItem | undefined
  const strip = (list: PlanItem[]) =>
    list.filter((i) => {
      if (i._id !== id) return true
      item = i
      return false
    })
  const days = cal.days.map((d) => ({ ...d, items: strip(d.items) }))
  const buffer = { ready: strip(cal.buffer.ready), coming: strip(cal.buffer.coming), hold: strip(cal.buffer.hold) }
  if (!item) return cal
  const moved: PlanItem = { ...item, day, placedBy: item.day === day ? item.placedBy : cal.can.own ? 'self' : 'manager' }
  if (day) {
    const d = days.find((x) => x.key === day)
    if (d) {
      const open = openItems(d)
      const at = before ? open.findIndex((i) => i._id === before) : -1
      open.splice(at >= 0 ? at : open.length, 0, moved)
      d.items = [...open, ...doneItems(d)]
    }
  } else buffer[laneOf(moved)] = [moved, ...buffer[laneOf(moved)]]
  for (const d of days) d.plannedMin = openItems(d).reduce((n, i) => n + i.minutes, 0)
  return { ...cal, days, buffer }
}

function PersonPicker({ cal, person, onPick }: { cal: PlanCalendar | undefined; person: string | null; onPick: (userId: string | null) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const people = usePlanPeople(open || Boolean(person))
  const list = (people.data?.people ?? []).filter((p) => !q.trim() || `${p.name} ${p.designation}`.toLowerCase().includes(q.trim().toLowerCase()))
  const name = person ? cal?.owner.name || people.data?.people.find((p) => p.userId === person)?.name || '…' : 'My tasks'
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 max-w-[14rem] gap-1.5">
          <Users className="size-3.5" />
          <span className="truncate">{name}</span>
          <ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-1.5">
        <div className="relative mb-1.5">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find someone" className="h-8 pl-8 text-sm" autoFocus />
        </div>
        <div className="grid max-h-80 grid-cols-1 gap-0.5 overflow-y-auto">
          <button type="button" onClick={() => (setOpen(false), onPick(null))} className={cn('rounded-md px-2 py-1.5 text-left text-sm font-bold hover:bg-secondary', !person && 'bg-primary/10 text-primary')}>
            My tasks
          </button>
          {people.isLoading && <Skeleton className="h-24 rounded-md" />}
          {list.map((p) => (
            <button key={p.userId} type="button" onClick={() => (setOpen(false), onPick(p.userId))} className={cn('grid grid-cols-1 rounded-md px-2 py-1.5 text-left hover:bg-secondary', person === p.userId && 'bg-primary/10')}>
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="truncate text-sm font-semibold">{p.name}</span>
                <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{p.today.off ? (p.today.why === 'sunday' ? 'Sunday' : p.today.label) : `${p.today.planned} today${p.today.done ? ` · ✓${p.today.done}` : ''}`}</span>
              </span>
              {p.designation && <span className="truncate text-[11px] text-muted-foreground">{p.designation}</span>}
            </button>
          ))}
          {!people.isLoading && !list.length && <p className="px-2 py-3 text-center text-xs text-muted-foreground">Nobody found</p>}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export default function TaskDaysView() {
  const [params, setParams] = useSearchParams()
  const { user } = useAuth()
  const qc = useQueryClient()
  const manager = hasRole(user, 'admin', 'ceo', 'team_lead')
  const person = manager ? params.get('person') : null
  const team = manager && params.get('team') === '1'
  const fromParam = params.get('from') || undefined
  const q = { from: fromParam, days: DAYS }
  const calQ = useCalendar(person, q)
  const cal = calQ.data
  const grid = useTeamGrid(q, team)
  const phone = useMedia('(max-width: 639px)')
  const canDrag = useMedia('(hover: hover) and (pointer: fine)')
  const me = user?.employeeLink ?? null
  const [openId, setOpenId] = useState<string | null>(null)
  const [adding, setAdding] = useState<{ day: string | null } | null>(null)
  const [drag, setDrag] = useState<{ id: string; day: string | null } | null>(null)
  const [over, setOver] = useState<{ day: string | null; before: string | null } | null>(null)
  const [pick, setPick] = useState<string | null>(null)
  const [lane, setLane] = useState<Lane>('ready')
  const [full, setFull] = useState(false)
  const place = usePlanMutation(placeItem)
  const again = usePlanMutation(replan, (r) => (r.moved ? `${r.moved} task${r.moved === 1 ? '' : 's'} planned again` : 'Planned again — nothing needed to move'))
  const [replanOpen, setReplanOpen] = useState(false)

  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    next.set('view', 'tasks')
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) next.delete(k)
      else next.set(k, v)
    }
    setParams(next, { replace: true })
  }

  // Full screen: the calendar over everything (and the browser's own full
  // screen where it has one). Esc, or the browser leaving it, ends it.
  const toggleFull = () => {
    const on = !full
    setFull(on)
    const doc = document as Document & { webkitExitFullscreen?: () => void }
    if (on) document.documentElement.requestFullscreen?.().catch(() => {})
    else if (document.fullscreenElement) (document.exitFullscreen?.() ?? doc.webkitExitFullscreen?.())
  }
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFull(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.fullscreenElement) setFull(false)
    }
    document.addEventListener('fullscreenchange', onChange)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
  useEffect(() => {
    if (!full) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [full])

  const key = calendarKey(person, q)
  const move: MoveTo = (item, day, before) => {
    if (!cal) return
    if (day !== item.day && item.tied) return toast.error('This is part of a shoot — change the shoot day in Shoots')
    if (day !== item.day && item.locked && !cal.can.manage) return toast.error(`Locked to ${dayNum(item.day!)}${item.lockedByName ? ` by ${item.lockedByName}` : ''} — you can change its order in the day`)
    if (day && cal.days.find((d) => d.key === day)?.past) return toast.error('Choose today or a later day')
    if (day && item.earliest?.hard && day < item.earliest.day && item.earliest.after)
      return toast.error(`This comes after ${item.earliest.after.label}, planned for ${dayNum(item.earliest.after.day!)} — put it on ${dayNum(item.earliest.day)} or later`)
    qc.setQueryData<PlanCalendar>(key, (old) => (old ? moveLocal(old, item._id, day, before) : old))
    place.mutate({ id: item._id, day, before }, { onSuccess: (r) => r.warning && toast.warning(r.warning), onError: (err) => toast.error(errorText(err)) })
  }

  const all = cal ? [...cal.days.flatMap((d) => d.items), ...cal.buffer.ready, ...cal.buffer.coming, ...cal.buffer.hold] : []
  const find = (id: string) => all.find((i) => i._id === id)
  const dropOn = (day: string | null, before: string | null) => {
    const d = drag
    setDrag(null)
    setOver(null)
    if (!d) return
    const item = find(d.id)
    if (!item || before === item._id) return
    if (day === item.day && day) {
      const list = cal!.days.find((x) => x.key === day)!.items.filter((i) => i.state === 'open')
      const at = list.findIndex((i) => i._id === item._id)
      const nextId = list[at + 1]?._id ?? null
      if (before === nextId) return
    }
    if (day === null && item.day === null) return
    move(item, day, before)
  }

  const start = fromParam || cal?.today
  const range = cal ? `${dayNum(cal.from)} – ${dayNum(cal.to)}` : ''
  const viewing = Boolean(person && cal && !cal.can.own)

  // ---- one task, draggable where a mouse is
  const card = (it: PlanItem, day: string | null) => (
    <TaskCard
      key={it._id}
      item={it}
      cal={cal!}
      me={me}
      onOpen={setOpenId}
      onMove={move}
      draggable={canDrag && cal!.can.edit && it.state === 'open'}
      dragging={drag?.id === it._id}
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-plan', it._id)
        e.dataTransfer.effectAllowed = 'move'
        setDrag({ id: it._id, day })
      }}
      onDragEnd={() => {
        setDrag(null)
        setOver(null)
      }}
    />
  )
  const line = <div className="h-0.5 rounded-full bg-primary" />

  // ---- a day: its header, how full it is, its shoots and meetings, its tasks in order
  const dayColumn = (d: PlanDay, wide = false) => {
    const open = openItems(d)
    const done = doneItems(d)
    const room = d.isToday ? d.leftMin : d.capacityMin
    const over_ = !d.off && room >= 0 && d.plannedMin > room
    const pct = room ? Math.min(100, Math.round((d.plannedMin / room) * 100)) : d.plannedMin ? 100 : 0
    const droppable = Boolean(drag) && !d.past && cal!.can.edit
    const isOver = droppable && over?.day === d.key
    return (
      <section
        key={d.key}
        data-day={d.key}
        aria-label={dayLong(d.key)}
        onDragOver={(e) => {
          if (!droppable) return
          e.preventDefault()
          if (over?.day !== d.key || over.before !== null) setOver({ day: d.key, before: null })
        }}
        onDrop={(e) => {
          e.preventDefault()
          if (droppable) dropOn(d.key, over?.day === d.key ? over.before : null)
        }}
        className={cn(
          'flex min-w-0 flex-col gap-2 rounded-2xl border p-2.5 transition-colors',
          wide ? 'min-h-[50vh]' : 'min-h-[22rem]',
          d.isToday ? 'border-primary/40 bg-primary/[0.03]' : 'border-border bg-card/60',
          d.off && 'bg-[repeating-linear-gradient(135deg,transparent,transparent_6px,rgba(0,0,0,0.025)_6px,rgba(0,0,0,0.025)_12px)]',
          d.past && 'opacity-70',
          isOver && 'border-primary bg-primary/[0.06]'
        )}
      >
        <header className="grid grid-cols-1 gap-1.5 px-0.5">
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className={cn('text-[13px] font-extrabold', d.isToday && 'text-primary')}>{d.isToday ? 'Today' : dayName(d.key)}</span>
            <span className="text-xs font-semibold text-muted-foreground">{dayNum(d.key)}</span>
            {d.half && !d.off && <span className="rounded bg-amber-500/12 px-1 text-[10px] font-bold text-amber-800">Half day</span>}
            {cal!.can.edit && !d.past && (
              <button type="button" onClick={() => setAdding({ day: d.key })} className="ml-auto rounded-md p-0.5 text-muted-foreground hover:bg-secondary hover:text-foreground" aria-label={`Add a task on ${dayLong(d.key)}`}>
                <Plus className="size-3.5" />
              </button>
            )}
          </div>
          {d.off ? (
            <span className="truncate text-[11px] font-bold text-muted-foreground">{d.why === 'sunday' ? 'Sunday — not a working day' : d.why === 'holiday' ? `${d.label} — holiday` : `${d.label}`}</span>
          ) : d.past ? (
            <span className="text-[11px] text-muted-foreground">{done.length ? `${done.length} done · ${mins(d.doneMin)}` : 'Nothing ticked off'}</span>
          ) : (
            <div className="grid grid-cols-1 gap-1">
              <span className="h-1.5 overflow-hidden rounded-full bg-secondary">
                <span className={cn('block h-full rounded-full transition-all', over_ ? 'bg-red-500' : 'bg-primary/70')} style={{ width: `${pct}%` }} />
              </span>
              <span className={cn('text-[10.5px]', over_ ? 'font-bold text-red-700' : 'text-muted-foreground')}>
                {over_ ? `${mins(d.plannedMin - room)} more than ${d.isToday ? 'is left today' : 'the day has'}` : d.isToday ? `${mins(d.plannedMin)} planned · ${mins(room)} left today` : `${mins(d.plannedMin)} of ${mins(room)}`}
              </span>
            </div>
          )}
          {d.blocks.length > 0 && (
            <div className="grid grid-cols-1 gap-1">
              {d.blocks.map((b) => (
                <span key={`${b.kind}-${b._id}`} className={cn('flex min-w-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px]', b.kind === 'shoot' ? 'bg-orange-500/10 text-orange-900' : 'bg-foreground/[0.05] text-foreground/80')}>
                  {b.kind === 'shoot' ? <Camera className="size-3 shrink-0" /> : <Video className="size-3 shrink-0" />}
                  <span className="min-w-0 flex-1 truncate font-semibold">{b.title}</span>
                  <span className="shrink-0">{b.when}</span>
                </span>
              ))}
            </div>
          )}
        </header>
        <div className="grid grid-cols-1 gap-1.5">
          {open.map((it, i) => (
            <div
              key={it._id}
              className="grid grid-cols-1 gap-1.5"
              onDragOver={(e) => {
                if (!droppable) return
                e.preventDefault()
                e.stopPropagation()
                const r = e.currentTarget.getBoundingClientRect()
                const before = e.clientY < r.top + r.height / 2 ? it._id : (open[i + 1]?._id ?? null)
                if (over?.day !== d.key || over.before !== before) setOver({ day: d.key, before })
              }}
              onDrop={(e) => {
                e.preventDefault()
                e.stopPropagation()
                if (droppable) dropOn(d.key, over?.day === d.key ? over.before : null)
              }}
            >
              {isOver && over?.before === it._id && line}
              {card(it, d.key)}
            </div>
          ))}
          {isOver && over?.before === null && line}
          {!open.length && !d.past && (
            <p className="rounded-xl border border-dashed border-border px-2 py-4 text-center text-[11.5px] text-muted-foreground">
              {d.off ? 'Free — drop a task here to work anyway' : drag ? 'Drop it here' : 'Nothing planned'}
            </p>
          )}
          {done.length > 0 && (
            <>
              {!d.past && <p className="mt-1 text-[10.5px] font-bold uppercase tracking-wide text-muted-foreground">Done · {done.length}</p>}
              {done.map((it) => card(it, d.key))}
            </>
          )}
        </div>
      </section>
    )
  }

  // ---- the buffer: tasks on no day, by whether they can be done now
  const bufferDroppable = Boolean(drag) && cal?.can.edit
  const buffer = cal && (
    <section
      aria-label="Buffer"
      data-buffer=""
      onDragOver={(e) => {
        if (!bufferDroppable) return
        e.preventDefault()
        if (over?.day !== null || over === null) setOver({ day: null, before: null })
      }}
      onDrop={(e) => {
        e.preventDefault()
        if (bufferDroppable) dropOn(null, null)
      }}
      className={cn('grid grid-cols-1 gap-3 rounded-2xl border border-border bg-card p-3 transition-colors sm:p-4', bufferDroppable && over && over.day === null && 'border-primary bg-primary/[0.05]')}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="flex items-center gap-2 text-base font-extrabold">
          <Inbox className="size-4 text-primary" /> Buffer
        </h2>
        <p className="min-w-0 text-xs text-muted-foreground">Tasks on no day yet. Done with a day’s work? Drag one onto today.{cal.later > 0 ? ` ${cal.later} more are planned after ${dayNum(cal.to)}.` : ''}</p>
      </div>
      {phone ? (
        <>
          <div role="tablist" className="flex gap-1 overflow-x-auto">
            {LANES.map((l) => (
              <button key={l.key} type="button" role="tab" aria-selected={lane === l.key} onClick={() => setLane(l.key)} className={cn('shrink-0 rounded-full px-3 py-1 text-xs font-bold', lane === l.key ? 'bg-primary text-primary-foreground' : 'bg-secondary text-muted-foreground')}>
                {l.label} · {cal.buffer[l.key].length}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-muted-foreground">{LANES.find((l) => l.key === lane)!.hint}</p>
          <div className="grid grid-cols-1 gap-1.5">{cal.buffer[lane].length ? cal.buffer[lane].map((it) => card(it, null)) : <p className="py-3 text-center text-xs text-muted-foreground">Nothing here</p>}</div>
        </>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {LANES.map((l) => (
            <div key={l.key} className="grid min-w-0 grid-cols-1 content-start gap-1.5">
              <h3 className="flex items-baseline gap-2 text-xs font-bold">
                {l.label} <span className="text-muted-foreground">{cal.buffer[l.key].length}</span>
              </h3>
              <p className="-mt-1 text-[11px] text-muted-foreground">{l.hint}</p>
              {cal.buffer[l.key].length ? (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-1">{cal.buffer[l.key].map((it) => card(it, null))}</div>
              ) : (
                <p className="rounded-xl border border-dashed border-border px-2 py-3 text-center text-[11.5px] text-muted-foreground">Nothing here</p>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  )

  const phoneDay = cal ? cal.days.find((d) => d.key === pick) || cal.days.find((d) => d.isToday) || cal.days[0] : null
  const scroller = useRef<HTMLDivElement>(null)

  return (
    <div className={cn(full && 'fixed inset-0 z-[45] overflow-y-auto bg-background')}>
      <div className={cn('grid grid-cols-1 gap-4', full ? 'px-3 py-3 sm:px-5' : 'px-4 py-5 sm:px-6')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:gap-3">
            <h1 className="text-2xl font-black tracking-tight">Calendar</h1>
            {!full && <CalendarSwitch />}
            {manager && <PersonPicker cal={cal} person={person} onPick={(id) => set({ person: id, team: null })} />}
            {manager && (
              <Button size="sm" variant={team ? 'default' : 'outline'} className="h-8" onClick={() => set({ team: team ? null : '1' })}>
                Team week
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button size="icon" variant="outline" className="size-8" onClick={() => start && set({ from: addDays(start, -DAYS) })} aria-label="A week before">
              <ChevronLeft className="size-4" />
            </Button>
            <Button size="sm" variant="outline" className="h-8" onClick={() => set({ from: null })} disabled={!fromParam}>
              Today
            </Button>
            <Button size="icon" variant="outline" className="size-8" onClick={() => start && set({ from: addDays(start, DAYS) })} aria-label="A week after">
              <ChevronRight className="size-4" />
            </Button>
            <span className="min-w-[7.5rem] px-1 text-center text-sm font-bold">{range}</span>
            {cal?.can.edit && !team && (
              <Button size="sm" className="h-8" onClick={() => setAdding({ day: null })}>
                <Plus className="size-3.5" /> Task
              </Button>
            )}
            {cal?.can.edit && !team && (
              <Popover open={replanOpen} onOpenChange={setReplanOpen}>
                <PopoverTrigger asChild>
                  <Button size="sm" variant="outline" className="h-8" aria-label="Plan again">
                    <RotateCcw className="size-3.5" /> <span className="hidden sm:inline">Plan again</span>
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="end" className="grid w-72 grid-cols-1 gap-2 text-sm">
                  <p>The tasks the calendar placed are placed again from scratch, by their due days and the room in each day. What {viewing ? 'was placed by hand' : 'you placed yourself'}, locked tasks and shoot days stay.</p>
                  <Button size="sm" onClick={() => again.mutate(person ?? undefined, { onSettled: () => setReplanOpen(false) })} disabled={again.isPending}>
                    Plan again
                  </Button>
                </PopoverContent>
              </Popover>
            )}
            <Button size="icon" variant="outline" className="size-8" onClick={toggleFull} aria-label={full ? 'Leave full screen' : 'Full screen'} title={full ? 'Leave full screen (Esc)' : 'Full screen'}>
              {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
            </Button>
          </div>
        </div>

        {viewing && cal && (
          <p className="-mt-1 text-sm text-muted-foreground">
            <b className="text-foreground">{cal.owner.name}</b>
            {cal.owner.designation ? ` · ${cal.owner.designation}` : ''} — you can move their tasks and lock one to a day; they’re told when you do.
          </p>
        )}

        {team ? (
          <TeamWeek data={grid.data} loading={grid.isLoading} onOpen={(id) => set({ person: id, team: null })} />
        ) : calQ.isError ? (
          <p className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{errorText(calQ.error)}</p>
        ) : !cal ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-7">
            {Array.from({ length: phone ? 1 : 7 }).map((_, i) => (
              <Skeleton key={i} className="h-72 rounded-2xl" />
            ))}
          </div>
        ) : phone ? (
          <>
            <div role="tablist" aria-label="Days" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
              {cal.days.map((d) => {
                const n = openItems(d).length
                const sel = phoneDay?.key === d.key
                return (
                  <button
                    key={d.key}
                    type="button"
                    role="tab"
                    aria-selected={sel}
                    onClick={() => setPick(d.key)}
                    className={cn('grid min-w-[3.4rem] shrink-0 grid-cols-1 rounded-xl border px-2 py-1.5 text-center', sel ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card', d.off && !sel && 'text-muted-foreground')}
                  >
                    <span className="text-[11px] font-bold">{d.isToday ? 'Today' : dayName(d.key)}</span>
                    <span className="text-[13px] font-extrabold">{dayNum(d.key).split(' ')[0]}</span>
                    <span className={cn('text-[10px]', sel ? 'text-primary-foreground/80' : 'text-muted-foreground')}>{d.off ? 'off' : n ? `${n} task${n === 1 ? '' : 's'}` : '—'}</span>
                  </button>
                )
              })}
            </div>
            {phoneDay && dayColumn(phoneDay, true)}
            {buffer}
          </>
        ) : (
          <>
            <div ref={scroller} className="grid snap-x auto-cols-[minmax(11.1rem,1fr)] grid-flow-col gap-2.5 overflow-x-auto pb-2">
              {cal.days.map((d) => (
                <div key={d.key} className="min-w-0 snap-start">
                  {dayColumn(d)}
                </div>
              ))}
            </div>
            {buffer}
          </>
        )}
      </div>
      {cal && <TaskDetailSheet id={openId} cal={cal} me={me} onClose={() => setOpenId(null)} />}
      {cal && adding && <NewTaskDialog cal={cal} day={adding.day} onClose={() => setAdding(null)} />}
    </div>
  )
}

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueries, useQuery } from '@tanstack/react-query'
import { CalendarClock, ChevronLeft, ChevronRight, Clock3, ListChecks, Ticket } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { CalendarSwitch } from '@/components/calendar/CalendarSwitch'
import { dayKeyOf, useDueEntries, type Layers } from '@/components/calendar/layers'
import { getWeek } from '@/api/weeklyCalendar.api'
import { listPlans } from '@/api/ticketPlans.api'
import { addDays, fmtDayLong, fmtRange, mondayOf, nowIst } from '@/components/weeklyCalendar/calendarUtils'
import { cn } from '@/lib/utils'

const SPAN = 14
const short = (key: string, opts: Intl.DateTimeFormatOptions) => new Date(`${key}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', ...opts })

interface Item {
  key: string
  time: number // minutes from midnight, for ordering; all-day first
  when: string
  title: string
  sub?: string
  color: string
  icon: 'meeting' | 'plan' | 'ticket' | 'todo'
  link: string
  late?: boolean
  faded?: boolean
}

// Agenda: the next two weeks as one list, day by day — meetings, planned
// ticket time, tickets and content due, to-dos due and holidays, as the
// switches say.
export default function AgendaView({ layers }: { layers: Layers }) {
  const [start, setStart] = useState(() => nowIst().day)
  const days = useMemo(() => Array.from({ length: SPAN }, (_, i) => addDays(start, i)), [start])
  const mondays = useMemo(() => [...new Set(days.map(mondayOf))], [days])
  const weeks = useQueries({ queries: mondays.map((m) => ({ queryKey: ['weekly', 'week', m, 'me'], queryFn: () => getWeek(m), enabled: layers.meetings || layers.holidays })) })
  const plans = useQuery({ queryKey: ['ticket-plans', 'agenda', days[0], days[SPAN - 1]], queryFn: () => listPlans(days[0], days[SPAN - 1]), enabled: layers.plans, retry: false })
  const due = useDueEntries(new Date(`${days[0]}T00:00:00+05:30`), new Date(`${days[SPAN - 1]}T23:59:59+05:30`), layers)

  const byDay = useMemo(() => {
    const m = new Map<string, Item[]>()
    const add = (day: string, it: Item) => m.set(day, [...(m.get(day) || []), it])
    const holidays = new Map<string, string>()
    for (const w of weeks.map((q) => q.data).filter(Boolean)) {
      if (layers.holidays) {
        for (const h of w!.holidays) holidays.set(h.day, h.label)
        for (const d of w!.leaveDays) holidays.set(d, holidays.get(d) ? `${holidays.get(d)} · on leave` : 'On leave')
      }
      if (layers.meetings)
        for (const e of w!.events) {
          if (!days.includes(e.day)) continue
          add(e.day, { key: `m-${e._id}-${e.day}-${e.startMin}`, time: e.startMin, when: fmtRange(e.startMin, e.endMin), title: e.title || 'Busy', sub: e.location || undefined, color: '#111827', icon: 'meeting', link: `/calendar?view=week&week=${mondayOf(e.day)}&event=${e._id}` })
        }
    }
    if (layers.plans)
      for (const p of plans.data || []) {
        if (!days.includes(p.day)) continue
        add(p.day, { key: `p-${p._id}`, time: p.startMin, when: fmtRange(p.startMin, p.endMin), title: p.title, sub: `${p.code} · planned time`, color: '#6366f1', icon: 'plan', link: `/calendar?view=week&week=${mondayOf(p.day)}` })
      }
    for (const e of due.entries) {
      const d = new Date(e.at)
      const day = dayKeyOf(d)
      const [hh, mm] = d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).split(':').map(Number)
      const min = hh * 60 + mm
      add(day, {
        key: `d-${e.kind}-${e._id}`,
        time: min,
        when: `due ${d.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true })}`,
        title: e.title,
        sub: [e.code, e.stageLabel, e.sub].filter(Boolean).join(' · '),
        color: e.color,
        icon: e.kind === 'todo' ? 'todo' : 'ticket',
        link: e.link,
        late: e.isOverdue && e.status === 'open',
        faded: e.status !== 'open',
      })
    }
    for (const [k, list] of m) m.set(k, list.sort((a, b) => a.time - b.time))
    return { items: m, holidays }
  }, [weeks, plans.data, due.entries, layers, days])

  const loading = weeks.some((q) => q.isLoading) || due.isLoading
  const today = nowIst().day
  const Icon = { meeting: Clock3, plan: CalendarClock, ticket: Ticket, todo: ListChecks }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-black tracking-tight">Calendar</h1>
          <CalendarSwitch />
        </div>
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" className="size-8" onClick={() => setStart(addDays(start, -SPAN))} aria-label="Two weeks before">
            <ChevronLeft className="size-4" />
          </Button>
          <span className="min-w-44 text-center text-sm font-bold">
            {short(days[0], { day: 'numeric', month: 'short' })} – {short(days[SPAN - 1], { day: 'numeric', month: 'short', year: 'numeric' })}
          </span>
          <Button size="icon" variant="outline" className="size-8" onClick={() => setStart(addDays(start, SPAN))} aria-label="Two weeks after">
            <ChevronRight className="size-4" />
          </Button>
          <Button size="sm" variant="outline" className="h-8" onClick={() => setStart(today)}>
            Today
          </Button>
        </div>
      </div>
      {loading ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : (
        <ol className="grid gap-2">
          {days.map((d) => {
            const list = byDay.items.get(d) || []
            const holiday = byDay.holidays.get(d)
            const isToday = d === today
            if (!list.length && !holiday && !isToday) return null
            return (
              <li key={d} className={cn('grid grid-cols-1 gap-1.5 rounded-2xl border bg-card p-3 sm:grid-cols-[132px_minmax(0,1fr)] sm:gap-4', isToday ? 'border-primary/40' : 'border-border')} aria-label={fmtDayLong(d)}>
                <div className="flex items-baseline gap-2 sm:block">
                  <p className={cn('text-sm font-extrabold', isToday && 'text-primary')}>{isToday ? 'Today' : short(d, { weekday: 'long' })}</p>
                  <p className="text-xs text-muted-foreground">{short(d, { day: 'numeric', month: 'long' })}</p>
                  {holiday && <span className="mt-1 inline-block rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-800">{holiday}</span>}
                </div>
                {list.length ? (
                  <ul className="grid gap-1">
                    {list.map((it) => {
                      const I = Icon[it.icon]
                      return (
                        <li key={it.key}>
                          <Link to={it.link} className={cn('flex min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-secondary/60', it.faded && 'opacity-60')}>
                            <span className="w-[3px] self-stretch rounded-full" style={{ background: it.color }} />
                            <I className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className={cn('w-28 shrink-0 text-xs font-semibold', it.late ? 'text-red-700' : 'text-muted-foreground')}>{it.when}</span>
                            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{it.title}</span>
                            {it.sub && <span className="hidden max-w-[40%] truncate text-xs text-muted-foreground md:inline">{it.sub}</span>}
                          </Link>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">Nothing on this day.</p>
                )}
              </li>
            )
          })}
        </ol>
      )}
      <p className="text-[11px] text-muted-foreground">Days with nothing on them are left out. Change what shows with the switches above.</p>
    </div>
  )
}

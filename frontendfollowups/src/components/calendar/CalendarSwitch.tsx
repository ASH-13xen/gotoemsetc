import { useSearchParams } from 'react-router-dom'
import { cn } from '@/lib/utils'

export type CalendarView = 'tasks' | 'day' | 'week' | 'month' | 'agenda'
const VIEWS: { key: CalendarView; label: string }[] = [
  { key: 'tasks', label: 'Tasks' },
  { key: 'day', label: 'Day' },
  { key: 'week', label: 'Week' },
  { key: 'month', label: 'Month' },
  { key: 'agenda', label: 'Agenda' },
]

export const calendarViewOf = (params: URLSearchParams): CalendarView => (VIEWS.find((v) => v.key === params.get('view'))?.key ?? 'tasks')

// Tasks (each person's days with their tasks in order and the buffer — the
// task calendar, shown first), Day and Week (meetings, events, blocked time
// and planned ticket time — the old Weekly Calendar), Month (every ticket on
// its due day — the old Task Calendar) or Agenda (the next two weeks as a
// list). The choice lives in the address (?view=), so links can open any of them.
export function CalendarSwitch() {
  const [params, setParams] = useSearchParams()
  const view = calendarViewOf(params)
  const go = (v: CalendarView) => {
    if (v === view) return
    const next = new URLSearchParams()
    next.set('view', v)
    // Day ↔ week keep the week you were looking at.
    if ((v === 'day' || v === 'week') && params.get('week')) next.set('week', params.get('week')!)
    setParams(next, { replace: true })
  }
  return (
    <div role="radiogroup" aria-label="Calendar view" className="inline-flex rounded-xl bg-secondary/70 p-0.5">
      {VIEWS.map(({ key: v, label }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={view === v}
          onClick={() => go(v)}
          className={cn(
            'rounded-[10px] px-3 py-1 text-xs font-bold transition',
            view === v ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

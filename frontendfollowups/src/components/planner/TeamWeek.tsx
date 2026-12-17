import { Skeleton } from '@/components/ui/skeleton'
import { dayName, dayNum, mins, type TeamGrid } from '@/api/planner.api'
import { cn } from '@/lib/utils'

// Everyone's week at a glance (Team Lead, CEO, admin): a row per person, a
// cell per day — how many tasks, how full the day is, days off. A click opens
// that person's calendar.
export function TeamWeek({ data, loading, onOpen }: { data: TeamGrid | undefined; loading: boolean; onOpen: (userId: string) => void }) {
  if (loading && !data) return <Skeleton className="h-72 rounded-2xl" />
  if (!data?.people.length) return <p className="rounded-2xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Nobody’s calendar to show yet.</p>
  const days = data.people[0].days.map((d) => d.key)
  return (
    <div className="overflow-x-auto rounded-2xl border border-border bg-card">
      <table className="w-full min-w-[940px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-border text-left text-[11px] uppercase tracking-wide text-muted-foreground">
            <th className="sticky left-0 z-[1] w-36 bg-card px-3 py-2 font-bold sm:w-48">Person</th>
            {days.map((k) => (
              <th key={k} className={cn('whitespace-nowrap px-2 py-2 font-bold', k === data.today && 'text-primary')}>
                {k === data.today ? 'Today' : dayName(k)} <span className="font-semibold normal-case">{dayNum(k)}</span>
              </th>
            ))}
            <th className="px-2 py-2 font-bold">Buffer</th>
          </tr>
        </thead>
        <tbody>
          {data.people.map((p) => (
            <tr key={p.userId} className="border-b border-border/60 last:border-0">
              <th scope="row" className="sticky left-0 z-[1] bg-card px-3 py-2 text-left align-top font-normal">
                <button type="button" onClick={() => onOpen(p.userId)} className="grid max-w-[8.5rem] grid-cols-1 text-left hover:text-primary sm:max-w-[11rem]">
                  <span className="truncate text-[13px] font-bold">{p.name}</span>
                  {p.designation && <span className="truncate text-[11px] text-muted-foreground">{p.designation}</span>}
                </button>
              </th>
              {p.days.map((d) => {
                const room = d.capacityMin
                const pct = room ? Math.min(100, Math.round((d.plannedMin / room) * 100)) : 0
                const over = room > 0 && d.plannedMin > room
                return (
                  <td key={d.key} className={cn('min-w-[6.5rem] px-1.5 py-1.5 align-top', d.key === data.today && 'bg-primary/[0.04]')}>
                    <button
                      type="button"
                      onClick={() => onOpen(p.userId)}
                      title={d.off ? d.label || 'Not a working day' : `${d.planned} task${d.planned === 1 ? '' : 's'} · ${mins(d.plannedMin)} of ${mins(room)}`}
                      className={cn('grid w-full grid-cols-1 gap-1 rounded-lg px-2 py-1.5 text-left transition hover:bg-secondary/70', d.off && 'bg-[repeating-linear-gradient(135deg,transparent,transparent_5px,rgba(0,0,0,0.035)_5px,rgba(0,0,0,0.035)_10px)]')}
                    >
                      {d.off ? (
                        <span className="truncate text-[11px] font-semibold text-muted-foreground">{d.why === 'sunday' ? 'Sunday' : d.label || 'Off'}</span>
                      ) : (
                        <>
                          <span className="flex min-w-0 items-baseline gap-1 whitespace-nowrap text-[12px]">
                            <b>{d.planned}</b>
                            <span className="text-muted-foreground">{d.planned === 1 ? 'task' : 'tasks'}</span>
                            {d.done > 0 && <span className="ml-auto text-[10.5px] font-bold text-emerald-700">✓{d.done}</span>}
                          </span>
                          <span className="h-1.5 overflow-hidden rounded-full bg-secondary">
                            <span className={cn('block h-full rounded-full', over ? 'bg-red-500' : 'bg-primary/70')} style={{ width: `${over ? 100 : pct}%` }} />
                          </span>
                          <span className={cn('truncate whitespace-nowrap text-[10.5px]', over ? 'font-bold text-red-700' : 'text-muted-foreground')}>{over ? `${mins(d.plannedMin - room)} over` : `${mins(d.plannedMin)} / ${mins(room)}`}</span>
                        </>
                      )}
                      {d.half && !d.off && <span className="text-[10px] font-semibold text-amber-700">Half day</span>}
                    </button>
                  </td>
                )
              })}
              <td className="px-2 py-2 align-top text-[12px] font-semibold text-muted-foreground">{p.buffer}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

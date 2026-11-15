import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ListChecks, Ticket } from 'lucide-react'
import { cn } from '@/lib/utils'
import { dayKeyOf, useDueEntries, type Layers } from './layers'

// Above the week (or the day): what is due on each day — tickets, content and
// to-dos, as the switches say — like an all-day row.
export function DueStrip({ days, layers, gutter = 64 }: { days: string[]; layers: Layers; gutter?: number }) {
  const from = new Date(`${days[0]}T00:00:00+05:30`)
  const to = new Date(`${days[days.length - 1]}T23:59:59+05:30`)
  const { entries } = useDueEntries(from, to, layers, layers.tickets || layers.content || layers.todos)
  const [open, setOpen] = useState(false)
  const byDay = useMemo(() => {
    const m = new Map<string, typeof entries>()
    for (const e of entries) {
      const k = dayKeyOf(e.at)
      m.set(k, [...(m.get(k) || []), e])
    }
    return m
  }, [entries])
  if (!(layers.tickets || layers.content || layers.todos)) return null
  const most = Math.max(0, ...days.map((d) => byDay.get(d)?.length || 0))
  const cap = open ? 99 : 3
  return (
    <div className="mb-2 overflow-hidden rounded-2xl border border-border bg-card">
      <div className="grid" style={{ gridTemplateColumns: `${gutter}px repeat(${days.length}, minmax(0, 1fr))` }}>
        <div className="flex flex-col justify-center border-r border-border px-2 py-1.5 text-[10px] font-black tracking-wider text-muted-foreground uppercase">
          Due
          {most > 3 && (
            <button type="button" onClick={() => setOpen(!open)} className="mt-1 text-left text-[10px] font-bold tracking-normal text-primary normal-case hover:underline">
              {open ? 'Less' : 'All'}
            </button>
          )}
        </div>
        {days.map((d) => {
          const list = byDay.get(d) || []
          return (
            <div key={d} className="grid min-w-0 content-start gap-0.5 border-r border-border p-1 last:border-r-0">
              {list.length === 0 && <span className="py-1 text-center text-[10px] text-muted-foreground/50">—</span>}
              {list.slice(0, cap).map((e) => (
                <Link
                  key={`${e.kind}-${e._id}`}
                  to={e.link}
                  title={`${e.code} · ${e.title} — ${e.stageLabel}${e.sub ? ` · ${e.sub}` : ''}`}
                  className={cn('flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] leading-tight hover:brightness-95', e.status !== 'open' && 'opacity-60')}
                  style={{ background: `${e.color}26` }}
                >
                  {e.kind === 'todo' ? <ListChecks className="size-3 shrink-0" /> : <Ticket className="size-3 shrink-0" />}
                  <span className={cn('truncate font-semibold', e.isOverdue && e.status === 'open' && 'text-red-700')}>{e.title}</span>
                </Link>
              ))}
              {list.length > cap && (
                <button type="button" onClick={() => setOpen(true)} className="px-1.5 text-left text-[10.5px] font-bold text-primary">
                  +{list.length - cap} more
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

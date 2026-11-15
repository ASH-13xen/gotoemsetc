import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { apiClient } from '@/api/client'
import { listTodosDue } from '@/api/todos.api'
import { cn } from '@/lib/utils'

// What the calendar shows — one switch each, the same in every view, kept
// in this browser. Meetings, planned ticket time and holidays come from the
// week; tickets due and the content calendar from the task calendar; to-dos
// from the lists you are on.
export type Layer = 'meetings' | 'plans' | 'tickets' | 'content' | 'todos' | 'holidays'
export type Layers = Record<Layer, boolean>
export const LAYERS: { key: Layer; label: string; color: string; hint: string }[] = [
  { key: 'meetings', label: 'Meetings', color: '#111827', hint: 'Meetings, events and blocked time' },
  { key: 'plans', label: 'Planned time', color: '#6366f1', hint: 'Time you set aside for a ticket (week and day)' },
  { key: 'tickets', label: 'Tickets due', color: '#3f5bc8', hint: 'Tickets on the day they are due' },
  { key: 'content', label: 'Content', color: '#e1ad01', hint: 'The content calendar’s posts, reels and stories' },
  { key: 'todos', label: 'To-dos', color: '#16a34a', hint: 'To-dos with a due date' },
  { key: 'holidays', label: 'Holidays & leave', color: '#d97706', hint: 'Company holidays, half days and your leave' },
]
const ALL_ON: Layers = { meetings: true, plans: true, tickets: true, content: true, todos: true, holidays: true }
const KEY = 'tm.calendar.layers'

export function useLayers() {
  const [layers, setLayers] = useState<Layers>(() => {
    try {
      return { ...ALL_ON, ...(JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Layers>) }
    } catch {
      return ALL_ON
    }
  })
  const toggle = (k: Layer) =>
    setLayers((l) => {
      const next = { ...l, [k]: !l[k] }
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {
        /* not remembered */
      }
      return next
    })
  return { layers, toggle }
}

export function LayerChips({ layers, onToggle, className }: { layers: Layers; onToggle: (k: Layer) => void; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)} role="group" aria-label="Show on the calendar">
      <span className="mr-1 text-[11px] font-bold tracking-[0.1em] text-muted-foreground uppercase">Show</span>
      {LAYERS.map((l) => (
        <button
          key={l.key}
          type="button"
          aria-pressed={layers[l.key]}
          title={l.hint}
          onClick={() => onToggle(l.key)}
          className={cn(
            'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition',
            layers[l.key] ? 'border-foreground/15 bg-card text-foreground shadow-sm' : 'border-dashed border-border text-muted-foreground line-through decoration-muted-foreground/40'
          )}
        >
          <span className={cn('size-2 rounded-full', !layers[l.key] && 'opacity-40')} style={{ background: l.color }} />
          {l.label}
        </button>
      ))}
    </div>
  )
}

// ---- things due on a day ----------------------------------------------------------------------

export interface DueEntry {
  kind: 'ticket' | 'calendar' | 'story' | 'todo'
  _id: string
  code: string
  title: string
  at: string
  color: string
  stageLabel: string
  status: 'open' | 'completed' | 'rejected'
  isOverdue: boolean
  link: string
  sub?: string
}
interface TaskCalendarEntry {
  kind: 'ticket' | 'calendar' | 'story'
  _id: string
  code: string
  title: string
  at: string
  color: string
  stageLabel: string
  status: 'open' | 'completed' | 'rejected'
  isOverdue: boolean
  clientName: string | null
  team: string | null
  link: string
}
// The server still writes the old main-app address (/followups/…).
export const inApp = (link: string) => link.replace(/^\/(followups|tasks)(?=\/)/, '')
export const TZ = 'Asia/Kolkata'
export const dayKeyOf = (d: Date | string) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ })

// Tickets, content and to-dos due between two instants, as the layers say.
export function useDueEntries(from: Date, to: Date, layers: Layers, enabled = true) {
  const f = from.toISOString()
  const t = to.toISOString()
  const tickets = useQuery({
    queryKey: ['tickets', 'task-calendar', f, t],
    queryFn: async () => (await apiClient.get<{ entries: TaskCalendarEntry[] }>('/tickets/task-calendar', { params: { from: f, to: t } })).data.entries,
    enabled: enabled && (layers.tickets || layers.content),
    refetchInterval: 60_000,
  })
  const todos = useQuery({ queryKey: ['todos', 'due', f, t], queryFn: () => listTodosDue(f, t), enabled: enabled && layers.todos, refetchInterval: 60_000 })
  const out: DueEntry[] = []
  for (const e of tickets.data || []) {
    if (e.kind === 'ticket' ? !layers.tickets : !layers.content) continue
    out.push({ kind: e.kind, _id: e._id, code: e.code, title: e.title, at: e.at, color: e.color, stageLabel: e.stageLabel, status: e.status, isOverdue: e.isOverdue, link: inApp(e.link), sub: [e.clientName, e.team].filter(Boolean).join(' · ') })
  }
  if (layers.todos)
    for (const i of todos.data || [])
      out.push({
        kind: 'todo',
        _id: i._id,
        code: 'To-do',
        title: i.text,
        at: i.dueAt as string,
        color: i.listColor,
        stageLabel: i.state === 'done' ? 'waiting for a check' : 'to do',
        status: 'open',
        isOverdue: new Date(i.dueAt as string) < new Date(),
        link: `/todos?list=${i.list}`,
        sub: i.listTitle,
      })
  out.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
  return { entries: out, isLoading: tickets.isLoading || todos.isLoading }
}

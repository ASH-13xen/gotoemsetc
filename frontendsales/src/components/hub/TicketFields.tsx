import { useMemo, useState } from 'react'
import { Check, ChevronsUpDown, Search } from 'lucide-react'
import type { ClientOptions, ContentType, ItemKind, Person } from '@/api/hub.api'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { CONTENT_LABEL } from './bits'

// Picking one of our people — the client's team first.
export function PersonSelect({
  people,
  value,
  onChange,
  placeholder = 'Who does it?',
  className,
}: {
  people: (Person & { inTeam?: boolean })[]
  value: string
  onChange: (id: string) => void
  placeholder?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const picked = people.find((p) => p._id === value)
  const shown = useMemo(() => {
    const n = q.trim().toLowerCase()
    return (n ? people.filter((p) => `${p.name} ${p.designation || ''}`.toLowerCase().includes(n)) : people).slice(0, 60)
  }, [people, q])
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn('flex h-9 w-full min-w-0 items-center gap-2 rounded-lg border border-border bg-background px-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
        >
          <span className={cn('min-w-0 flex-1 truncate', !picked && 'text-muted-foreground')}>{picked ? picked.name : placeholder}</span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-1.5">
        <label className="mb-1 flex items-center gap-2 rounded-lg bg-secondary/60 px-2">
          <Search className="size-3.5 text-muted-foreground" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
        <ul className="max-h-64 overflow-y-auto">
          {shown.map((p, i) => (
            <li key={p._id}>
              {i > 0 && people[0]?.inTeam !== undefined && shown[i - 1].inTeam && !p.inTeam && <p className="px-2 pt-2 pb-1 text-[10px] font-bold tracking-wider text-muted-foreground uppercase">Everyone else</p>}
              <button
                type="button"
                onClick={() => {
                  onChange(p._id)
                  setOpen(false)
                  setQ('')
                }}
                className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-secondary', p._id === value && 'bg-primary/10')}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{p.name}</span>
                  {p.designation && <span className="block truncate text-[11px] text-muted-foreground">{p.designation}</span>}
                </span>
                {p._id === value && <Check className="size-4 text-primary" />}
              </button>
            </li>
          ))}
          {!shown.length && <li className="px-2 py-3 text-center text-xs text-muted-foreground">Nobody by that name</li>}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

// What a MOM point of ours, or a request, becomes in Task Management.
export interface TicketChoice {
  kind: ItemKind
  assignee: string
  dueAt: string // yyyy-mm-dd, empty = a week on
  contentType: ContentType | ''
  ticketId: string
}
export const emptyChoice = (): TicketChoice => ({ kind: 'task', assignee: '', dueAt: '', contentType: '', ticketId: '' })
export const choiceReady = (c: TicketChoice) => (c.kind === 'task' ? Boolean(c.assignee) : c.kind === 'content' ? Boolean(c.contentType) : Boolean(c.ticketId))
export const choiceBody = (c: TicketChoice) => ({
  kind: c.kind,
  ...(c.kind === 'task' ? { assignee: c.assignee, dueAt: c.dueAt ? new Date(`${c.dueAt}T18:30:00+05:30`).toISOString() : null } : {}),
  ...(c.kind === 'content' ? { contentType: (c.contentType || null) as ContentType | null } : {}),
  ...(c.kind === 'existing' ? { ticketId: c.ticketId } : {}),
})

const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())

export function TicketFields({ options, value, onChange, dense = false }: { options: ClientOptions | undefined; value: TicketChoice; onChange: (v: TicketChoice) => void; dense?: boolean }) {
  const kinds: { key: ItemKind; label: string; show: boolean }[] = [
    { key: 'task', label: 'A task', show: true },
    { key: 'content', label: 'Extra content', show: Boolean(options?.canPlan) },
    { key: 'existing', label: 'An open ticket', show: Boolean(options?.tickets.length) },
  ]
  const set = (patch: Partial<TicketChoice>) => onChange({ ...value, ...patch })
  return (
    <div className={cn('grid gap-2', !dense && 'gap-3')}>
      <div role="radiogroup" aria-label="It becomes" className="inline-flex w-fit rounded-lg bg-secondary/70 p-0.5">
        {kinds
          .filter((k) => k.show)
          .map((k) => (
            <button
              key={k.key}
              type="button"
              role="radio"
              aria-checked={value.kind === k.key}
              onClick={() => set({ kind: k.key })}
              className={cn('rounded-md px-2.5 py-1 text-xs font-bold transition', value.kind === k.key ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
            >
              {k.label}
            </button>
          ))}
      </div>
      {value.kind === 'task' && (
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem]">
          <PersonSelect people={options?.people || []} value={value.assignee} onChange={(assignee) => set({ assignee })} />
          <input
            type="date"
            value={value.dueAt}
            min={todayKey()}
            onChange={(e) => set({ dueAt: e.target.value })}
            aria-label="Due"
            title="Due — a week from now if left empty"
            className="h-9 rounded-lg border border-border bg-background px-2 text-sm"
          />
        </div>
      )}
      {value.kind === 'content' && (
        <div className="flex flex-wrap gap-1.5">
          {(options?.contentTypes || []).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => set({ contentType: t.key })}
              className={cn('rounded-full border px-3 py-1 text-xs font-bold', value.contentType === t.key ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:border-foreground/30')}
            >
              {CONTENT_LABEL[t.key] || t.label}
            </button>
          ))}
          <span className="self-center text-[11px] text-muted-foreground">an extra in this month, made by the team's plan</span>
        </div>
      )}
      {value.kind === 'existing' && (
        <select value={value.ticketId} onChange={(e) => set({ ticketId: e.target.value })} className="h-9 w-full rounded-lg border border-border bg-background px-2 text-sm">
          <option value="">Choose the ticket it is about…</option>
          {(options?.tickets || []).map((t) => (
            <option key={t._id} value={t._id}>
              {t.code} · {t.title}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Building2, CornerDownLeft, FileText, ListChecks, Search, Ticket as TicketIcon } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { listTicketRows, type TicketMeta } from '@/api/tickets.api'
import { getClientCards, monthKeyOf } from '@/api/work.api'
import { useTodoLists } from '@/hooks/useTodos'
import { cn } from '@/lib/utils'

interface Hit {
  key: string
  group: string
  label: string
  hint?: string
  to: string
  icon: typeof Search
  color?: string
}

const PAGES: { label: string; to: string; words: string }[] = [
  { label: 'My work', to: '/my-work', words: 'home landing mine start done approve' },
  { label: 'Live team board', to: '/live', words: 'who working idle free editors designers videographers' },
  { label: 'The day’s report', to: '/live/report', words: 'idle report timer scans' },
  { label: 'Client progress', to: '/progress', words: 'percentage stages poa shoot edit approval' },
  { label: 'Clients — month plans', to: '/clients', words: 'plan month start counts' },
  { label: 'All tickets (old view)', to: '/tickets', words: 'board list tickets' },
  { label: 'Shoots', to: '/shoots', words: 'shoot lineup' },
  { label: 'Calendar — tasks', to: '/calendar?view=tasks', words: 'task calendar plan days buffer order' },
  { label: 'Calendar — week', to: '/calendar?view=week', words: 'meetings weekly' },
  { label: 'Calendar — month', to: '/calendar?view=month', words: 'due dates task calendar' },
  { label: 'To-do lists', to: '/todos', words: 'todo tasks list' },
  { label: 'Time', to: '/time', words: 'hours timer' },
]

// Ctrl K — jump to a piece of work (by title or code), a client's progress, a to-do list or a page.
export function CommandPalette({ meta, open, onOpenChange }: { meta: TicketMeta | undefined; open: boolean; onOpenChange: (v: boolean) => void }) {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [at, setAt] = useState(0)
  useEffect(() => {
    const id = setTimeout(() => setTerm(q.trim()), 220)
    return () => clearTimeout(id)
  }, [q])
  useEffect(() => {
    if (open) {
      setQ('')
      setTerm('')
      setAt(0)
    }
  }, [open])
  const scope = meta?.me.seesEveryone ? 'all' : 'raised'
  const tickets = useQuery({ queryKey: ['tickets', 'palette', scope, term], queryFn: async () => (await listTicketRows({ scope, status: 'all', q: term, limit: 15 })).tickets, enabled: open && term.length >= 2, staleTime: 30_000 })
  const mine = useQuery({ queryKey: ['tickets', 'palette', 'mine', term], queryFn: async () => (await listTicketRows({ scope: 'mine', q: term, limit: 15 })).tickets, enabled: open && term.length >= 2 && scope !== 'all', staleTime: 30_000 })
  const cards = useQuery({ queryKey: ['work', 'cards', monthKeyOf()], queryFn: () => getClientCards(monthKeyOf()), enabled: open, staleTime: 60_000 })
  const lists = useTodoLists()

  const hits = useMemo(() => {
    const t = q.trim().toLowerCase()
    const out: Hit[] = []
    const has = (s: string) => !t || s.toLowerCase().includes(t)
    // A client whose name matches comes first: typing a client's name means that client, not one of its pieces.
    if (t) for (const c of cards.data?.cards || []) if (has(c.client.name)) out.push({ key: `c${c.client._id}`, group: 'Clients', label: c.client.name, hint: c.team?.title, to: `/progress/${c.client._id}`, icon: Building2 })
    const seen = new Set<string>()
    for (const x of [...(mine.data || []), ...(tickets.data || [])]) {
      if (seen.has(x._id) || !t) continue
      seen.add(x._id)
      out.push({ key: `t${x._id}`, group: 'Work', label: x.title, hint: `${x.code} · ${x.stageLabel}`, to: `/tickets/${x._id}`, icon: TicketIcon, color: x.color })
    }
    for (const l of lists.data || []) if (has(l.title)) out.push({ key: `l${l._id}`, group: 'To-do lists', label: l.title, hint: l.role === 'host' ? 'Your list' : `Hosted by ${l.host?.name}`, to: `/todos?list=${l._id}`, icon: ListChecks, color: l.color })
    for (const p of PAGES) if (has(`${p.label} ${p.words}`)) out.push({ key: `p${p.to}`, group: 'Pages', label: p.label, to: p.to, icon: FileText })
    return out.slice(0, 40)
  }, [q, tickets.data, mine.data, cards.data, lists.data])
  useEffect(() => setAt(0), [hits.length])

  const go = (h: Hit | undefined) => {
    if (!h) return
    onOpenChange(false)
    navigate(h.to)
  }
  let lastGroup = ''
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className="top-[18%] max-w-xl translate-y-0 gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Jump to</DialogTitle>
        <DialogDescription className="sr-only">Type a piece of work (its title or code), a client, a list or a page. Arrow keys choose, Enter opens.</DialogDescription>
        <label className="flex items-center gap-2.5 border-b border-border px-4">
          <Search className="size-4 text-muted-foreground" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setAt((i) => Math.min(hits.length - 1, i + 1))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setAt((i) => Math.max(0, i - 1))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                go(hits[at])
              }
            }}
            placeholder="Jump to a piece of work, a client, a list…"
            aria-label="Jump to"
            className="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none"
          />
          {(tickets.isFetching || mine.isFetching) && <span className="text-xs text-muted-foreground">Searching…</span>}
        </label>
        <div className="max-h-[50vh] overflow-y-auto p-1.5" role="listbox" aria-label="Results">
          {hits.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">{q.trim().length < 2 ? 'Type at least two letters.' : 'Nothing found.'}</p>}
          {hits.map((h, i) => {
            const header = h.group !== lastGroup ? h.group : null
            lastGroup = h.group
            return (
              <div key={h.key}>
                {header && <p className="px-2.5 pt-2 pb-1 text-[10.5px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">{header}</p>}
                <button
                  type="button"
                  role="option"
                  aria-selected={i === at}
                  onMouseMove={() => setAt(i)}
                  onClick={() => go(h)}
                  className={cn('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm', i === at ? 'bg-primary/10' : 'hover:bg-secondary/60')}
                >
                  {h.color ? <span className="size-2.5 shrink-0 rounded-full" style={{ background: h.color }} /> : <h.icon className="size-4 shrink-0 text-muted-foreground" />}
                  <span className="min-w-0 flex-1 truncate font-medium">{h.label}</span>
                  {h.hint && <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{h.hint}</span>}
                  {i === at && <CornerDownLeft className="size-3.5 shrink-0 text-muted-foreground" />}
                </button>
              </div>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}

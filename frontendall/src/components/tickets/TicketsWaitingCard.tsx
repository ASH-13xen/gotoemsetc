import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ListTodo, Lock } from 'lucide-react'
import { apiClient } from '@/api/client'
import { Skeleton } from '@/components/ui/skeleton'
import { DashboardCard, DashboardCardEmpty } from '@/components/dashboard/DashboardCard'
import { cn } from '@/lib/utils'

// "Work waiting on you" — the dashboard's glance at Task Management's My work
// (backend GET /board/me): changes asked, what is yours to do, what you
// approve, what you hear back from the client. Start and Done are on My work.

interface Piece {
  _id: string
  title: string
  clientName: string
  typeLabel: string
  isTask: boolean
  stageLabel: string
  step: { label: string } | null
  dueAt: string
  isOverdue: boolean
  color: string
  typeColor: string | null
  working: { _id: string }[]
}
type Section = 'changes' | 'doing' | 'todo' | 'approve' | 'client' | 'waiting' | 'coming'
interface MyWork {
  sections: Record<Section, Piece[]>
  timer: { running: { ticket: { title: string; clientName: string } | null; otherLabel: string | null; minutes: number } | null }
  toStart: number
  me: { manages: boolean }
}

const TAG: Partial<Record<Section, { label: string; cls: string }>> = {
  changes: { label: 'Changes asked', cls: 'bg-pink-500/12 text-pink-700' },
  doing: { label: 'Doing now', cls: 'bg-emerald-500/12 text-emerald-700' },
  todo: { label: 'To do', cls: 'bg-primary/10 text-primary' },
  approve: { label: 'To approve', cls: 'bg-amber-500/14 text-amber-800' },
  client: { label: 'Client’s word', cls: 'bg-sky-500/12 text-sky-700' },
}
const ORDER: Section[] = ['doing', 'changes', 'todo', 'approve', 'client']

export function TicketsWaitingCard() {
  const { data, isLoading } = useQuery({
    queryKey: ['board', 'me'],
    queryFn: async () => (await apiClient.get<MyWork>('/board/me')).data,
    refetchInterval: 60_000,
  })
  const rows = data ? ORDER.flatMap((s) => (data.sections[s] || []).map((p) => ({ s, p }))) : []
  // Everything on you, what you are doing included — the same count as My work and its menu badge.
  const total = rows.length
  const shown = rows.slice(0, 5)

  return (
    <DashboardCard
      icon={<ListTodo className="size-4" />}
      // Short enough that the count still shows on a 360px phone.
      title={total ? `Waiting on you (${total})` : 'Waiting on you'}
      viewAllHref="/tasks/my-work"
      viewAllLabel="My work"
    >
      {isLoading ? (
        <div className="grid grid-cols-1 gap-2">
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      ) : !data || rows.length === 0 ? (
        <div className="grid grid-cols-1 gap-2">
          <DashboardCardEmpty icon={<ListTodo className="size-4" />} message="Nothing is waiting on you." />
          {data && data.me.manages && data.toStart > 0 && <ToStart n={data.toStart} />}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2">
          {shown.map(({ s, p }) => (
            <Link
              key={`${s}-${p._id}`}
              to="/tasks/my-work"
              className="relative flex items-center gap-3 overflow-hidden rounded-xl bg-secondary/30 p-3 pl-4 transition-colors hover:bg-secondary/60"
            >
              <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: p.typeColor || p.color }} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-foreground">{p.isTask ? p.title : `${p.clientName} · ${p.typeLabel}`}</p>
                <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className={cn('rounded-full px-1.5 py-px text-[10px] font-bold', TAG[s]?.cls)}>{TAG[s]?.label}</span>
                  {/* A task's step is named after its button ("Done"), which reads as finished: show its client, if any. */}
                  <span className="truncate">{p.isTask ? p.clientName : p.stageLabel}</span>
                </p>
              </div>
              <span className={cn('shrink-0 text-xs font-bold', p.isOverdue ? 'text-red-700' : 'text-primary')}>
                {p.isOverdue ? 'Late' : new Date(p.dueAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}
              </span>
            </Link>
          ))}
          {rows.length > shown.length && <p className="text-xs text-muted-foreground">+{rows.length - shown.length} more on My work</p>}
          {data.me.manages && data.toStart > 0 && <ToStart n={data.toStart} />}
        </div>
      )}
    </DashboardCard>
  )
}

function ToStart({ n }: { n: number }) {
  return (
    <Link to="/tasks/progress" className="flex items-center gap-2 rounded-xl bg-secondary/30 p-3 text-xs font-semibold text-foreground hover:bg-secondary/60">
      <Lock className="size-4 text-muted-foreground" />
      {n} piece{n === 1 ? '' : 's'} of this month’s plans not started yet
    </Link>
  )
}

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Building2, CalendarClock, Search } from 'lucide-react'
import { toast } from 'sonner'
import { errorMessage, updateClient, type ClientCard, type TeamRef } from '@/api/hub.api'
import { Skeleton } from '@/components/ui/skeleton'
import { CmsNav } from '@/components/hub/CmsNav'
import { ClientAvatar, Empty, ageTone, fmtDay, relDay } from '@/components/hub/bits'
import { useClients, useHubMutation } from '@/hooks/useHub'
import { cn } from '@/lib/utils'

// How much a client needs looking at: MOMs not written, then the oldest open point.
const attention = (c: ClientCard) => c.momDue * 1000 + (c.open.oldestDays || 0) + c.open.ours + c.open.theirs

function Tile({ c }: { c: ClientCard }) {
  const pct = c.month && c.month.promised ? Math.min(100, Math.round((c.month.posted / c.month.promised) * 100)) : 0
  const open = c.open.ours + c.open.theirs
  return (
    <Link to={`/clients/${c._id}`} className={cn('group grid grid-cols-1 content-start gap-3 rounded-2xl border bg-card p-4 transition hover:-translate-y-0.5 hover:shadow-md', c.momDue ? 'border-amber-300' : 'border-border', c.workPaused && 'opacity-70')}>
      <div className="flex items-start gap-3">
        <ClientAvatar name={c.name} logoUrl={c.logoUrl} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-extrabold group-hover:underline">{c.name}</h3>
          <p className="truncate text-xs text-muted-foreground">
            {c.team ? c.team.title : <span className="text-amber-700">No team</span>}
            {c.pointOfContact ? ` · ${c.pointOfContact.name}` : ''}
          </p>
        </div>
        {c.workPaused && <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-muted-foreground">Paused</span>}
      </div>
      <div className="grid gap-1">
        <div className="flex items-baseline justify-between text-xs">
          <span className="font-semibold text-muted-foreground">{c.month ? c.month.label : 'This month'}</span>
          <span className="font-bold tabular-nums">{c.month ? `${c.month.posted} / ${c.month.promised} posted` : <span className="font-normal text-muted-foreground">no plan</span>}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
        {open ? (
          <span className={cn('rounded-md px-1.5 py-0.5 font-bold', ageTone(c.open.oldestDays))} title="Open MOM points and requests — oldest">
            {c.open.ours ? `${c.open.ours} ours` : ''}
            {c.open.ours && c.open.theirs ? ' · ' : ''}
            {c.open.theirs ? `${c.open.theirs} theirs` : ''}
            {c.open.oldestDays != null ? ` · oldest ${Math.floor(c.open.oldestDays)} d` : ''}
          </span>
        ) : (
          <span className="rounded-md bg-emerald-500/10 px-1.5 py-0.5 font-bold text-emerald-700">Nothing open</span>
        )}
        {c.momDue > 0 && (
          <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-1.5 py-0.5 font-bold text-amber-800">
            <AlertTriangle className="size-3" />
            {c.momDue} MOM{c.momDue === 1 ? '' : 's'} to write
          </span>
        )}
        {c.nextMeetingAt && (
          <span className="inline-flex items-center gap-1 text-muted-foreground" title={fmtDay(c.nextMeetingAt)}>
            <CalendarClock className="size-3" />
            Meeting {relDay(c.nextMeetingAt)}
          </span>
        )}
      </div>
    </Link>
  )
}

// Clients with no team yet, each with a team to pick — for the CEO, admin
// and the Team Lead to set teams quickly. A client's team decides who sees it.
function NoTeamList({ clients, teams }: { clients: ClientCard[]; teams: TeamRef[] }) {
  const save = useHubMutation(({ id, team }: { id: string; team: string }) => updateClient(id, { orgTeam: team }))
  return (
    <div className="rounded-2xl border border-amber-300/70 bg-card">
      <p className="border-b border-border px-4 py-3 text-sm text-muted-foreground">A client's team decides who sees its file. Pick one for each — it saves at once.</p>
      <ul className="divide-y divide-border">
        {clients.map((c) => (
          <li key={c._id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
            <ClientAvatar name={c.name} logoUrl={c.logoUrl} size="sm" />
            <Link to={`/clients/${c._id}`} className="min-w-0 flex-1 truncate text-sm font-semibold hover:underline">
              {c.name}
            </Link>
            <select
              defaultValue=""
              disabled={save.isPending}
              onChange={(e) => {
                const team = e.target.value
                if (!team) return
                save
                  .mutateAsync({ id: c._id, team })
                  .then(() => toast.success(`${c.name} → ${teams.find((t) => t._id === team)?.title}`))
                  .catch((err) => toast.error(errorMessage(err, 'Could not set the team')))
              }}
              className="h-8 w-44 rounded-lg border border-border bg-background px-2 text-sm"
              aria-label={`Team for ${c.name}`}
            >
              <option value="">Choose a team…</option>
              {teams.map((t) => (
                <option key={t._id} value={t._id}>
                  {t.title}
                </option>
              ))}
            </select>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function ClientsPage() {
  const [q, setQ] = useState('')
  const [team, setTeam] = useState<string>('all')
  const [sort, setSort] = useState<'attention' | 'name'>('attention')
  const { data, isLoading } = useClients()
  const clients = useMemo(() => {
    const n = q.trim().toLowerCase()
    let list = (data?.clients || []).filter((c) => !n || `${c.name} ${c.brandName}`.toLowerCase().includes(n))
    if (team === 'none') list = list.filter((c) => !c.team)
    else if (team !== 'all') list = list.filter((c) => c.team?._id === team)
    return [...list].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : attention(b) - attention(a) || a.name.localeCompare(b.name)))
  }, [data, q, team, sort])
  const all = data?.clients || []
  const due = all.reduce((s, c) => s + c.momDue, 0)
  const ours = all.reduce((s, c) => s + c.open.ours, 0)
  const theirs = all.reduce((s, c) => s + c.open.theirs, 0)
  const noTeam = all.filter((c) => !c.team).length
  return (
    <>
      <CmsNav />
      <main className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">CMS</p>
            <h1 className="text-2xl font-black tracking-tight">Clients</h1>
            <p className="text-sm text-muted-foreground">
              {isLoading
                ? 'Loading your clients…'
                : `${all.length} client${all.length === 1 ? '' : 's'}${data?.seesAll ? '' : ' in your team'} · ${ours} open point${ours === 1 ? '' : 's'} ours, ${theirs} theirs${due ? ` · ${due} MOM${due === 1 ? '' : 's'} to write` : ''}`}
            </p>
          </div>
          <label className="flex h-9 w-full items-center gap-2 rounded-lg border border-border bg-card px-2.5 sm:w-64">
            <Search className="size-4 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a client" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {data?.seesAll && (
            <>
              {[{ _id: 'all', title: 'All teams' }, ...(data.teams || []), ...(noTeam ? [{ _id: 'none', title: `No team · ${noTeam}` }] : [])].map((t) => (
                <button
                  key={t._id}
                  type="button"
                  onClick={() => setTeam(t._id)}
                  className={cn('rounded-full border px-3 py-1 text-xs font-bold transition', team === t._id ? 'border-foreground bg-foreground text-background' : 'border-border text-muted-foreground hover:text-foreground', t._id === 'none' && team !== 'none' && 'border-amber-300 text-amber-800')}
                >
                  {t.title}
                </button>
              ))}
              <span className="mx-1 h-5 w-px bg-border" />
            </>
          )}
          {(
            [
              ['attention', 'Needs attention first'],
              ['name', 'A–Z'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" onClick={() => setSort(k)} className={cn('rounded-full px-3 py-1 text-xs font-bold', sort === k ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground')}>
              {label}
            </button>
          ))}
        </div>
        {isLoading ? (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-40 rounded-2xl" />
            ))}
          </div>
        ) : !all.length ? (
          <Empty icon={<Building2 className="size-8 text-muted-foreground/30" />}>
            You don't look after any clients yet. A client shows here once you're in its team in the Organisation chart, or named on its month plan.
          </Empty>
        ) : !clients.length ? (
          <Empty>{team === 'none' ? 'Every client has a team.' : 'No client matches.'}</Empty>
        ) : team === 'none' && data?.seesAll ? (
          <NoTeamList clients={clients} teams={data.teams} />
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
            {clients.map((c) => (
              <Tile key={c._id} c={c} />
            ))}
          </div>
        )}
      </main>
    </>
  )
}

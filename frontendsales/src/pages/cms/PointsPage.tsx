import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, PenLine, Target } from 'lucide-react'
import type { Meeting } from '@/api/hub.api'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { CmsNav } from '@/components/hub/CmsNav'
import { Card, ClientAvatar, Empty, fmtWhen } from '@/components/hub/bits'
import { MomSheet } from '@/components/hub/MomSheet'
import { PointList, rowsOf } from '@/components/hub/PointList'
import { usePoints, useRequests } from '@/hooks/useHub'
import { cn } from '@/lib/utils'

type Filter = 'all' | 'ours' | 'theirs' | 'requests'

// Everything agreed with a client and not done yet — MOM points (ours and
// theirs) and requests — across the clients you look after, oldest first.
// MOMs still to be written come first: points can't be tracked until they are.
export default function PointsPage() {
  const points = usePoints({ state: 'open' })
  const requests = useRequests({ state: 'open' })
  const [filter, setFilter] = useState<Filter>('all')
  const [client, setClient] = useState('')
  const [writing, setWriting] = useState<Meeting | null>(null)
  const rows = useMemo(() => rowsOf(points.data?.points, requests.data), [points.data, requests.data])
  const clients = useMemo(() => [...new Map(rows.filter((r) => r.client).map((r) => [r.client!._id, r.client!])).values()].sort((a, b) => a.name.localeCompare(b.name)), [rows])
  const shown = rows.filter(
    (r) => (!client || r.client?._id === client) && (filter === 'all' || (filter === 'ours' && r.owner === 'us' && r.source === 'mom') || (filter === 'theirs' && r.owner === 'client') || (filter === 'requests' && r.source === 'request'))
  )
  const count = (f: Filter) => rows.filter((r) => f === 'all' || (f === 'ours' && r.owner === 'us' && r.source === 'mom') || (f === 'theirs' && r.owner === 'client') || (f === 'requests' && r.source === 'request')).length
  const over30 = rows.filter((r) => (r.ageDays || 0) > 30).length
  const due = points.data?.momDue || []
  const loading = points.isLoading || requests.isLoading

  return (
    <>
      <CmsNav />
      <main className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        <div>
          <p className="text-xs font-semibold text-muted-foreground">CMS</p>
          <h1 className="text-2xl font-black tracking-tight">Open points</h1>
          <p className="text-sm text-muted-foreground">
            {loading ? 'Gathering…' : `${rows.length} open — MOM points and requests, oldest first${over30 ? ` · ${over30} open for over 30 days` : ''}.`}
          </p>
        </div>

        {due.length > 0 && (
          <Card title={`MOMs to write · ${due.length}`} tone="#f59e0b">
            <ul className="grid gap-1.5">
              {due.map((m) => (
                <li key={m._id} className="flex flex-wrap items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-secondary/40">
                  <AlertTriangle className={cn('size-4 shrink-0', m.momLateDays > 0 ? 'text-red-600' : 'text-amber-600')} />
                  <Link to={`/clients/${m.client}?tab=meetings`} className="min-w-0 flex-1 text-sm">
                    <span className="font-bold hover:underline">{m.clientName}</span>
                    <span className="text-muted-foreground">
                      {' '}
                      · {m.title || 'meeting'} · {fmtWhen(m.scheduledAt)}
                    </span>
                  </Link>
                  {m.momLateDays > 0 && <span className="rounded-md bg-red-500/12 px-1.5 py-0.5 text-[11px] font-bold text-red-700">{m.momLateDays} d late</span>}
                  <Button size="sm" onClick={() => setWriting(m)}>
                    <PenLine className="size-3.5" /> Write MOM
                  </Button>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-secondary/70 p-0.5">
            {(
              [
                ['all', 'All'],
                ['ours', 'Our MOM points'],
                ['theirs', "Client's points"],
                ['requests', 'Requests'],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" onClick={() => setFilter(k)} className={cn('rounded-md px-3 py-1 text-xs font-bold', filter === k ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
                {label} <span className="text-muted-foreground">{count(k)}</span>
              </button>
            ))}
          </div>
          {clients.length > 1 && (
            <select value={client} onChange={(e) => setClient(e.target.value)} className="h-8 rounded-lg border border-border bg-card px-2 text-xs font-semibold">
              <option value="">Every client</option>
              {clients.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          {client && (
            <span className="inline-flex items-center gap-1.5 text-xs">
              <ClientAvatar name={clients.find((c) => c._id === client)?.name || ''} size="sm" />
            </span>
          )}
        </div>

        {loading ? (
          <Skeleton className="h-64 rounded-2xl" />
        ) : !rows.length ? (
          <Empty icon={<Target className="size-8 text-muted-foreground/30" />}>Nothing open. Points from MOMs and client requests show here until they're done.</Empty>
        ) : (
          <div className="rounded-2xl border border-border bg-card p-1">
            <PointList rows={shown} showClient empty="Nothing open here." />
          </div>
        )}
      </main>
      {writing && <MomSheet meeting={writing} clientName={writing.clientName || ''} open onOpenChange={(v) => !v && setWriting(null)} />}
    </>
  )
}

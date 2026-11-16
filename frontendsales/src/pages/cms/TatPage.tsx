import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BarChart3 } from 'lucide-react'
import type { TatRow, TatStats } from '@/api/hub.api'
import { Skeleton } from '@/components/ui/skeleton'
import { CmsNav } from '@/components/hub/CmsNav'
import { AgeBadge, Card, ClientAvatar, Empty, TicketChip, fmtDay } from '@/components/hub/bits'
import { useTat } from '@/hooks/useHub'
import { cn } from '@/lib/utils'

const PERIODS = [
  { key: '30', label: 'Last 30 days', days: 30 },
  { key: '90', label: 'Last 90 days', days: 90 },
  { key: 'all', label: 'All time', days: 0 },
] as const

const d1 = (n: number | null) => (n == null ? '—' : `${Math.round(n * 10) / 10} d`)

function Tile({ title, s, note }: { title: string; s: TatStats; note: string }) {
  return (
    <div className="grid gap-2 rounded-2xl border border-border bg-card p-4">
      <h2 className="text-[11px] font-extrabold tracking-[0.12em] text-muted-foreground uppercase">{title}</h2>
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-black tracking-tight tabular-nums">{d1(s.avgDays)}</span>
        <span className="text-xs text-muted-foreground">average to close · median {d1(s.medianDays)}</span>
      </div>
      <p className="text-xs text-muted-foreground">
        {s.closed} closed · {s.open} open{s.oldestOpenDays != null ? ` · oldest ${Math.floor(s.oldestOpenDays)} d` : ''}
      </p>
      <p className="text-[11px] text-muted-foreground">{note}</p>
    </div>
  )
}

function Table({ title, rows, link }: { title: string; rows: TatRow[]; link?: (r: TatRow) => string | null }) {
  if (!rows.length) return null
  return (
    <Card title={title}>
      <div className="-mx-2 overflow-x-auto">
        <table className="w-full min-w-[30rem] text-sm">
          <thead>
            <tr className="text-left text-[11px] font-bold tracking-wide text-muted-foreground uppercase">
              <th className="px-2 py-1.5">Name</th>
              <th className="px-2 py-1.5 text-right">Closed</th>
              <th className="px-2 py-1.5 text-right">Average</th>
              <th className="px-2 py-1.5 text-right">Median</th>
              <th className="px-2 py-1.5 text-right">Open</th>
              <th className="px-2 py-1.5 text-right">Oldest open</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => {
              const to = link?.(r)
              return (
                <tr key={r.key} className="hover:bg-secondary/40">
                  <td className="px-2 py-2 font-semibold">{to ? <Link to={to} className="hover:underline">{r.label}</Link> : r.label}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{r.closed}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{d1(r.avgDays)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{d1(r.medianDays)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{r.open}</td>
                  <td className="px-2 py-2 text-right">{r.oldestOpenDays != null ? <AgeBadge days={r.oldestOpenDays} /> : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

// TAT — how long what was agreed with clients takes to get done: MOM points
// from the meeting, requests from when they reached us, to their ticket being
// finished. No targets yet; the numbers and the oldest open points.
export default function TatPage() {
  const [period, setPeriod] = useState<(typeof PERIODS)[number]['key']>('90')
  const from = useMemo(() => {
    const p = PERIODS.find((x) => x.key === period)!
    return p.days ? new Date(Date.now() - p.days * 86_400_000).toISOString() : undefined
  }, [period])
  const { data, isLoading } = useTat({ from })
  const totalOpen = data?.buckets.reduce((s, b) => s + b.count, 0) || 0
  return (
    <>
      <CmsNav />
      <main className="mx-auto grid w-full max-w-7xl gap-4 px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">CMS</p>
            <h1 className="text-2xl font-black tracking-tight">TAT</h1>
            <p className="text-sm text-muted-foreground">Turnaround time: from the meeting (or the request reaching us) to the work being done.</p>
          </div>
          <div className="inline-flex rounded-lg bg-secondary/70 p-0.5">
            {PERIODS.map((p) => (
              <button key={p.key} type="button" onClick={() => setPeriod(p.key)} className={cn('rounded-md px-3 py-1 text-xs font-bold', period === p.key ? 'bg-card shadow-sm' : 'text-muted-foreground')}>
                {p.label}
              </button>
            ))}
          </div>
        </div>
        {isLoading || !data ? (
          <Skeleton className="h-64 rounded-2xl" />
        ) : !data.overall.mom.closed && !data.overall.requests.closed && !totalOpen ? (
          <Empty icon={<BarChart3 className="size-8 text-muted-foreground/30" />}>No MOM points or requests yet. TAT appears as points are agreed and closed.</Empty>
        ) : (
          <>
            <div className="grid gap-3 md:grid-cols-3">
              <Tile title="MOM points (ours)" s={data.overall.mom} note="From the meeting to the ticket being done." />
              <Tile title="Client requests" s={data.overall.requests} note="From reaching us to the ticket being done." />
              <Tile title="Client's own points" s={data.overall.client} note="What they promised us — from the meeting to done." />
            </div>
            <Card title={`Open now · ${totalOpen}`}>
              <div className="flex h-3 overflow-hidden rounded-full bg-secondary">
                {data.buckets.map((b, i) => (
                  <span key={b.label} className={cn('h-full', ['bg-emerald-500', 'bg-amber-500', 'bg-red-500'][i])} style={{ width: `${totalOpen ? (b.count / totalOpen) * 100 : 0}%` }} title={`${b.label}: ${b.count}`} />
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-4 text-xs">
                {data.buckets.map((b, i) => (
                  <span key={b.label} className="inline-flex items-center gap-1.5">
                    <span className={cn('size-2.5 rounded-full', ['bg-emerald-500', 'bg-amber-500', 'bg-red-500'][i])} />
                    {b.label}: <b>{b.count}</b>
                  </span>
                ))}
              </div>
            </Card>
            {data.oldest.length > 0 && (
              <Card title="Oldest open">
                <ul className="divide-y divide-border">
                  {data.oldest.map((o) => (
                    <li key={`${o.source}-${o._id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                      <AgeBadge days={o.ageDays} />
                      {o.client && (
                        <Link to={`/clients/${o.client._id}`} className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline">
                          <ClientAvatar name={o.client.name} size="sm" />
                          {o.client.name}
                        </Link>
                      )}
                      <span className="min-w-0 flex-1 truncate font-medium">{o.text}</span>
                      <span className="text-xs text-muted-foreground">
                        {o.source === 'request' ? 'request' : o.owner === 'client' ? `theirs${o.clientOwner ? ` — ${o.clientOwner}` : ''}` : `MOM ${o.meeting ? fmtDay(o.meeting.scheduledAt) : ''}`}
                      </span>
                      {o.ticket && <TicketChip t={o.ticket} />}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            <div className="grid gap-4 lg:grid-cols-2">
              <Table title="By person" rows={data.byPerson} />
              <Table title="By team" rows={data.byTeam} />
            </div>
            <Table title="By client" rows={data.byClient} link={(r) => `/clients/${r.key}`} />
          </>
        )}
      </main>
    </>
  )
}

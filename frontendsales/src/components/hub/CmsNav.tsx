import { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { BadgeCheck, BarChart3, Briefcase, Building2, CalendarCheck2, CalendarDays, MessageSquarePlus, Target } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useApprovals, usePoints, useToday } from '@/hooks/useHub'
import { cn } from '@/lib/utils'
import { RequestDialog } from './RequestDialog'

const tabClass = (active: boolean) =>
  cn(
    'inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground',
    active && 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary'
  )

// The CMS's bar: Clients, the open points (with how many MOMs are still to be
// written), TAT — and logging a client request from anywhere.
export function CmsNav() {
  const { pathname } = useLocation()
  const points = usePoints({ state: 'open' })
  const due = points.data?.momDue.length ?? 0
  // What still has to go out today.
  const today = useToday({})
  const toPost = (today.data?.posts || []).filter((p) => !p.posted).length
  // Approved by the TL/CEO and not yet sent to the client.
  const approvals = useApprovals({})
  const toSend = (approvals.data?.ready || []).filter((a) => a.canAct).length
  const [asking, setAsking] = useState(false)
  // On a client's file, the request starts as theirs.
  const here = pathname.match(/^\/clients\/([a-f0-9]{24})/i)?.[1]
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-card/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <span className="inline-flex items-center gap-2 text-[15px] font-extrabold tracking-tight select-none" title="CMS — clients, MOMs and requests">
            <span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Briefcase className="size-4" />
            </span>
            <span className="hidden sm:inline">CMS</span>
          </span>
          <nav aria-label="CMS" className="flex flex-wrap items-center gap-0.5">
            <NavLink to="/" end className={() => tabClass(pathname === '/' || pathname.startsWith('/clients'))}>
              <Building2 className="size-3.5" />
              Clients
            </NavLink>
            <NavLink to="/calendar" className={({ isActive }) => tabClass(isActive)}>
              <CalendarDays className="size-3.5" />
              Calendar
            </NavLink>
            <NavLink to="/today" className={({ isActive }) => tabClass(isActive)}>
              <CalendarCheck2 className="size-3.5" />
              Posting today
              {toPost > 0 && <span className="min-w-[18px] rounded-full bg-primary px-1.5 py-px text-center text-[10px] font-extrabold text-white">{toPost}</span>}
            </NavLink>
            <NavLink to="/approvals" className={({ isActive }) => tabClass(isActive)}>
              <BadgeCheck className="size-3.5" />
              Approvals
              {toSend > 0 && <span className="min-w-[18px] rounded-full bg-primary px-1.5 py-px text-center text-[10px] font-extrabold text-white" title={`${toSend} to send to the client`}>{toSend}</span>}
            </NavLink>
            <NavLink to="/points" className={({ isActive }) => tabClass(isActive)}>
              <Target className="size-3.5" />
              Open points
              {due > 0 && (
                <span className="min-w-[18px] rounded-full bg-amber-500 px-1.5 py-px text-center text-[10px] font-extrabold text-white" title={`${due} MOM${due === 1 ? '' : 's'} to write`}>
                  {due}
                </span>
              )}
            </NavLink>
            <NavLink to="/tat" className={({ isActive }) => tabClass(isActive)}>
              <BarChart3 className="size-3.5" />
              TAT
            </NavLink>
          </nav>
        </div>
        <Button size="sm" variant="outline" onClick={() => setAsking(true)}>
          <MessageSquarePlus className="size-4" />
          Log a request
        </Button>
      </div>
      {asking && <RequestDialog defaultClientId={here} open onOpenChange={setAsking} />}
    </header>
  )
}

import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { Activity, BarChart3, Building2, CalendarDays, Camera, ChevronDown, Clock3, Hourglass, Home, Inbox, IndianRupee, LayoutList, ListChecks, PieChart, Plus, Search, Ticket, TrendingUp } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTicketMeta, useTicketSummary } from '@/hooks/useTickets'
import { usePendingHours, useTimer } from '@/hooks/useWork'
import { useTodoToVerify } from '@/hooks/useTodos'
import { useOnYouCount } from '@/hooks/useBoard'
import { hm } from '@/api/work.api'
import { RaiseTicketDialog } from '@/components/tickets/RaiseTicketDialog'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'
import { hasRole } from '@/lib/access'
import { cn } from '@/lib/utils'
import { CommandPalette } from './CommandPalette'

const tabClass = (active: boolean) =>
  cn(
    'inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:bg-secondary/70 hover:text-foreground',
    active && 'bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary'
  )

function Badge({ n, tone = 'primary' }: { n: number; tone?: 'primary' | 'amber' }) {
  if (!n) return null
  return (
    <span className={cn('min-w-[18px] rounded-full px-1.5 py-px text-center text-[10px] font-extrabold text-white', tone === 'amber' ? 'bg-amber-500' : 'bg-primary')}>
      {n}
    </span>
  )
}

// The bar across the top of Task Management: one row of tabs — My work (what
// is on you, with Start and Done), the live team board (admin, CEO and Team
// Lead), each client's progress, the month plans, shoots, the calendar, to-do
// lists, time — and the reports. The old tickets list is kept under Reports.
export function TicketNav() {
  const { data: meta } = useTicketMeta()
  const { data: summary } = useTicketSummary()
  const { data: timer } = useTimer()
  const { data: pending } = usePendingHours()
  const { pathname } = useLocation()
  const { user } = useAuth()
  const seesBoard = hasRole(user, 'admin', 'ceo', 'team_lead')
  const toVerify = useTodoToVerify().data?.counts.verify ?? 0
  const [reportsOpen, setReportsOpen] = useState(false)
  const [palette, setPalette] = useState(false)
  // Ctrl K (⌘K) — jump anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const top = meta?.me.seesEveryone
  const running = timer?.running
  const waiting = useOnYouCount()
  const onCalendar = pathname === '/calendar'
  const onLive = pathname === '/live'
  const reports = [
    ...(seesBoard ? [{ to: '/live/report', label: 'The day’s report', icon: Hourglass, badge: 0 }] : []),
    ...(top
      ? [
          { to: '/submitted', label: 'Submitted', icon: Inbox, badge: summary?.unreviewed ?? 0 },
          { to: '/analysis', label: 'Analysis', icon: BarChart3, badge: 0 },
          { to: '/value', label: 'Client value', icon: IndianRupee, badge: 0 },
        ]
      : []),
    { to: '/tickets', label: 'All tickets (old view)', icon: Ticket, badge: 0 },
  ]
  const onReports = reports.some((r) => pathname.startsWith(r.to)) || pathname.startsWith('/calendar/items') || pathname.startsWith('/calendar/stories')
  // On a phone or tablet the tabs sit in one row that scrolls sideways: keep the open one in view.
  const navRef = useRef<HTMLElement>(null)
  useEffect(() => {
    const nav = navRef.current
    const el = nav?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!nav || !el || nav.scrollWidth <= nav.clientWidth) return
    nav.scrollLeft = el.offsetLeft - (nav.clientWidth - el.offsetWidth) / 2
  }, [pathname])

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-card/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6">
        {/* Below lg the logo and the buttons share the first row and the tabs get a row of their own. */}
        <div className="contents lg:flex lg:min-w-0 lg:flex-wrap lg:items-center lg:gap-x-3 lg:gap-y-2">
          <span className="inline-flex select-none items-center gap-2 text-[15px] font-extrabold tracking-tight text-foreground" title="Task Management">
            <span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground">
              <LayoutList className="size-4" />
            </span>
            <span className="hidden 2xl:inline">Task Management</span>
          </span>
          <nav ref={navRef} aria-label="Task Management" className="relative order-last flex w-full flex-nowrap items-center gap-0.5 overflow-x-auto [scrollbar-width:none] lg:order-none lg:w-auto lg:flex-wrap lg:overflow-visible">
            <NavLink to="/my-work" className={({ isActive }) => tabClass(isActive)}>
              <Home className="size-3.5" />
              My work
              <Badge n={waiting} />
            </NavLink>
            {seesBoard && (
              <Link to="/live" className={tabClass(onLive)} aria-current={onLive ? 'page' : undefined}>
                <Activity className="size-3.5" />
                Live
              </Link>
            )}
            <NavLink to="/progress" className={({ isActive }) => tabClass(isActive)}>
              <TrendingUp className="size-3.5" />
              Progress
            </NavLink>
            <NavLink to="/clients" className={({ isActive }) => tabClass(isActive)}>
              <Building2 className="size-3.5" />
              Plans
            </NavLink>
            <NavLink to="/shoots" className={({ isActive }) => tabClass(isActive)}>
              <Camera className="size-3.5" />
              Shoots
            </NavLink>
            <Link to="/calendar" className={tabClass(onCalendar)} aria-current={onCalendar ? 'page' : undefined}>
              <CalendarDays className="size-3.5" />
              Calendar
            </Link>
            <NavLink to="/todos" className={({ isActive }) => tabClass(isActive)}>
              <ListChecks className="size-3.5" />
              To-do
              <Badge n={toVerify} tone="amber" />
            </NavLink>
            <NavLink to="/time" className={({ isActive }) => tabClass(isActive)}>
              <Clock3 className="size-3.5" />
              Time
              <Badge n={pending?.length ?? 0} tone="amber" />
            </NavLink>
            {reports.length > 0 && (
              <Popover open={reportsOpen} onOpenChange={setReportsOpen}>
                <PopoverTrigger asChild>
                  <button type="button" className={tabClass(onReports)} aria-current={onReports ? 'page' : undefined}>
                    <PieChart className="size-3.5" />
                    Reports
                    <Badge n={summary?.unreviewed ?? 0} tone="amber" />
                    <ChevronDown className="size-3.5" />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-56 p-1.5">
                  {reports.map((r) => (
                    <Link
                      key={r.to}
                      to={r.to}
                      onClick={() => setReportsOpen(false)}
                      className={cn('flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-semibold hover:bg-secondary', pathname.startsWith(r.to) && 'bg-primary/10 text-primary')}
                    >
                      <r.icon className="size-4" />
                      <span className="flex-1">{r.label}</span>
                      <Badge n={r.badge} tone="amber" />
                    </Link>
                  ))}
                </PopoverContent>
              </Popover>
            )}
          </nav>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setPalette(true)} className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-2.5 text-[13px] text-muted-foreground transition hover:bg-secondary/60" aria-label="Jump to (Ctrl K)" title="Jump to — Ctrl K">
            <Search className="size-3.5" />
            <span className="hidden 2xl:inline">Jump to</span>
            <kbd className="hidden rounded border border-border px-1 font-mono text-[10px] 2xl:inline">Ctrl K</kbd>
          </button>
          {running && (
            <Link to={running.ticket ? '/my-work' : '/time'} className="inline-flex max-w-44 items-center gap-2 rounded-full bg-emerald-500/12 px-3 py-1.5 text-xs font-bold text-emerald-800 ring-1 ring-emerald-500/30" title="Timer running">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
              </span>
              {/* "Demo Cafe · Post 5" — the month the title ends with left off. */}
              <span className="truncate">{running.ticket ? running.ticket.title.replace(/ · [A-Z][a-z]+ \d{4}$/, '') : running.otherLabel}</span>
              <span className="font-mono">{hm(running.minutes)}</span>
            </Link>
          )}
          {/* A one-off task for someone (or for yourself); it shows in their My work. */}
          <RaiseTicketDialog
            listen
            trigger={
              <Button size="sm" className="h-9" aria-label="New task" title="New task (C)">
                <Plus className="size-4" />
                <span className="hidden 2xl:inline">New task</span>
              </Button>
            }
          />
        </div>
      </div>
      <CommandPalette meta={meta} open={palette} onOpenChange={setPalette} />
    </header>
  )
}

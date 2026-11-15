import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { BarChart3, Building2, CalendarDays, Camera, ChevronDown, Clock3, Home, Inbox, IndianRupee, LayoutList, ListChecks, PieChart, Search, Ticket } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTicketMeta, useTicketSummary } from '@/hooks/useTickets'
import { usePendingHours, useTimer } from '@/hooks/useWork'
import { useTodoToVerify } from '@/hooks/useTodos'
import { hm } from '@/api/work.api'
import { RaiseTicketDialog } from '@/components/tickets/RaiseTicketDialog'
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

// The bar across the top of Task Management: one row of tabs for everything
// in it — tickets, client work, shoots, the calendar (meetings and due
// dates), to-do lists, time — and, for the CEO and admin, the reports.
export function TicketNav() {
  const { data: meta } = useTicketMeta()
  const { data: summary } = useTicketSummary()
  const { data: timer } = useTimer()
  const { data: pending } = usePendingHours()
  const { pathname } = useLocation()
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
  const waiting = summary ? summary.waitingCount + summary.calendarWaiting : 0
  const onTickets = pathname.startsWith('/tickets') || pathname.startsWith('/calendar/items') || pathname.startsWith('/calendar/stories')
  const onCalendar = pathname === '/calendar'
  const reports = [
    { to: '/submitted', label: 'Submitted', icon: Inbox, badge: summary?.unreviewed ?? 0 },
    { to: '/analysis', label: 'Analysis', icon: BarChart3, badge: 0 },
    { to: '/value', label: 'Client value', icon: IndianRupee, badge: 0 },
  ]
  const onReports = reports.some((r) => pathname.startsWith(r.to))

  return (
    <header className="sticky top-0 z-40 border-b border-border bg-card/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <span className="inline-flex select-none items-center gap-2 text-[15px] font-extrabold tracking-tight text-foreground" title="Task Management">
            <span className="grid size-7 place-items-center rounded-lg bg-primary text-primary-foreground">
              <LayoutList className="size-4" />
            </span>
            <span className="hidden 2xl:inline">Task Management</span>
          </span>
          <nav aria-label="Task Management" className="flex flex-wrap items-center gap-0.5">
            <NavLink to="/my-work" className={({ isActive }) => tabClass(isActive)}>
              <Home className="size-3.5" />
              My work
            </NavLink>
            <Link to="/tickets" className={tabClass(onTickets)} aria-current={onTickets ? 'page' : undefined}>
              <Ticket className="size-3.5" />
              Tickets
              <Badge n={waiting} />
            </Link>
            <NavLink to="/clients" className={({ isActive }) => tabClass(isActive)}>
              <Building2 className="size-3.5" />
              Clients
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
            {top && (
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
            <kbd className="hidden rounded border border-border px-1 font-mono text-[10px] xl:inline">Ctrl K</kbd>
          </button>
          {running && (
            <Link to={running.ticket ? `/tickets/${running.ticket._id}` : '/time'} className="inline-flex max-w-56 items-center gap-2 rounded-full bg-emerald-500/12 px-3 py-1.5 text-xs font-bold text-emerald-800 ring-1 ring-emerald-500/30" title="Timer running">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
              </span>
              <span className="truncate">{running.ticket ? running.ticket.code : running.otherLabel}</span>
              <span className="font-mono">{hm(running.minutes)}</span>
            </Link>
          )}
          <RaiseTicketDialog listen />
        </div>
      </div>
      <CommandPalette meta={meta} open={palette} onOpenChange={setPalette} />
    </header>
  )
}

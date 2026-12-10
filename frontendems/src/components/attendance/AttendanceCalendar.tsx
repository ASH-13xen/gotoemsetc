import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { CalendarOff, ChevronLeft, ChevronRight, Clock3, Hourglass, Loader2, Sparkles, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useAttendance, useAttendanceEditRequests, useCreateAttendanceEditRequest, useMarkAttendance } from '@/hooks/useAttendance'
import { useCreateHoliday, useDeleteHoliday, useHolidays } from '@/hooks/useHolidays'
import { useAuth } from '@/hooks/useAuth'
import { hasPermission } from '@/lib/permissions'
import { can, hasRole } from '@/lib/access'
import { useDevicePunches } from '@/hooks/useDevicePunches'
import { STATUS_CONFIG } from './statusConfig'
import type { AttendanceEditRequest, AttendanceRecord, AttendanceStatus, OvertimeDaySummary } from '@/api/attendance.api'
import type { Holiday, HolidayType } from '@/api/holidays.api'

// Weeks start on Monday.
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const NO_STATUS = '__none__'

function pad(n: number) {
  return String(n).padStart(2, '0')
}

function offDayTypeLabel(type: HolidayType): string {
  if (type === 'half_day') return 'Half Day'
  if (type === 'sl_day') return 'SL Day'
  return 'Holiday'
}

// Raw biometric scans for one employee on one day — shown inside the
// day-popover so an admin can see exactly what the classifier (or they
// themselves) is working from, not just the resulting status.
function DayScans({ employeeId, date }: { employeeId: string; date: string }) {
  const { data, isLoading } = useDevicePunches({ employeeId, date })
  const punches = data?.punches ?? []

  if (isLoading) return <p className="text-xs text-muted-foreground">Loading scans…</p>
  if (punches.length === 0) {
    return <p className="text-xs text-muted-foreground">No scans this day</p>
  }

  // API returns newest-first; show chronologically (arrival first).
  const chronological = [...punches].reverse()
  return (
    <div className="grid gap-1">
      <p className="text-xs text-muted-foreground">Scans</p>
      <div className="flex flex-wrap gap-1.5">
        {chronological.map((punch) => (
          <span key={punch._id} className="rounded-md bg-secondary/60 px-2 py-1 text-xs font-medium text-foreground">
            {new Date(punch.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          </span>
        ))}
      </div>
    </div>
  )
}

// Backend normalizes attendance dates to UTC midnight and compares "today"
// in UTC too, so the calendar grid and today/future checks stay in UTC —
// otherwise a browser west of UTC could see "today" shift by a day.
function todayKey() {
  return new Date().toISOString().slice(0, 10)
}

// HR can change the last 2 days directly; anything older goes to the CEO or
// admin as a change request (see backend attendanceEditRequest.service.js).
const HR_EDIT_CUTOFF_DAYS = 2
function daysAgo(dateKey: string) {
  return Math.round((Date.parse(todayKey()) - Date.parse(dateKey)) / 86_400_000)
}

function apiMessage(err: unknown, fallback: string) {
  return (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback
}

// `month` / `onMonthChange`: the month shown, when the page shares it (the
// attendance summary beside it follows the same month).
export function AttendanceCalendar({
  employeeId,
  compact = false,
  month: shownMonth,
  onMonthChange,
}: {
  employeeId: string
  compact?: boolean
  month?: Date
  onMonthChange?: (month: Date) => void
}) {
  const { user } = useAuth()
  // Marking holidays / half days / SL days is part of HR Work.
  const isAdmin = can(user, 'hrms')
  const canMark = hasPermission(user, 'mark_attendance')
  // HR must justify every manual edit with a reason; admin doesn't need to
  // (see attendance.service.js#assertReasonProvidedForHr).
  // HR — by login or post — without CEO/admin-level access: needs a reason,
  // and can't change days older than 2 directly (the less restricted rule wins).
  const isHr = hasRole(user, 'hr') && !can(user, 'attendance_no_time_limit')
  const reasonRequired = isHr

  const [ownMonth, setOwnMonth] = useState(() => {
    const now = new Date()
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  })
  const monthDate = shownMonth ?? ownMonth
  const setMonthDate = (next: (d: Date) => Date) => {
    const value = next(monthDate)
    if (onMonthChange) onMonthChange(value)
    else setOwnMonth(value)
  }
  // The day open in the side panel (see DayPanel below).
  const [openDay, setOpenDay] = useState<string | null>(null)

  const month = monthDate.getUTCMonth() + 1
  const year = monthDate.getUTCFullYear()
  const { data, isLoading } = useAttendance(employeeId, month, year)
  const { data: holidaysData } = useHolidays(month, year)
  const { data: editRequestsData } = useAttendanceEditRequests(employeeId, isHr && canMark)
  const pendingRequestByDate = new Map(
    (editRequestsData?.requests ?? []).filter((r) => r.status === 'pending').map((r) => [r.date.slice(0, 10), r])
  )
  const recordByDate = new Map((data?.records ?? []).map((r) => [r.date.slice(0, 10), r]))
  // Overtime being decided (or turned down) — not on the records until HR approves.
  const overtimeByDate = new Map((data?.overtimeRequests ?? []).map((r) => [r.date.slice(0, 10), r]))
  const holidayByDate = new Map((holidaysData?.holidays ?? []).map((h) => [h.date.slice(0, 10), h]))
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  // Blank cells before the 1st, counting Monday as the week's first day.
  const firstWeekday = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7
  const today = todayKey()

  const cells: (string | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${year}-${pad(month)}-${pad(i + 1)}`),
  ]

  // Future days open only for someone who can mark — to give paid leave
  // ahead of time; nothing else is markable there.
  const opens = (dateKey: string) => !(dateKey > today && !canMark)
  const openable = cells.filter((d): d is string => Boolean(d && opens(d)))
  const step = (dir: -1 | 1) => {
    const i = openDay ? openable.indexOf(openDay) : -1
    const next = openable[i + dir]
    if (next) setOpenDay(next)
  }
  const openAt = openDay ? openable.indexOf(openDay) : -1

  return (
    <div className="h-full overflow-hidden rounded-xl border border-border bg-card">
      <div
        className={cn(
          'flex items-center justify-between border-b border-border',
          compact ? 'p-3' : 'p-5'
        )}
      >
        <h3 className={cn('font-semibold text-foreground', compact ? 'text-sm' : 'text-base')}>Calendar</h3>
        <div className={cn('flex items-center', compact ? 'gap-1.5' : 'gap-3')}>
          <Button
            variant="outline"
            size="icon"
            className={compact ? 'size-6' : 'size-8'}
            onClick={() =>
              setMonthDate((d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1)))
            }
          >
            <ChevronLeft className={compact ? 'size-3' : 'size-4'} />
          </Button>
          <span
            className={cn(
              'text-center font-medium text-foreground',
              compact ? 'min-w-20 text-xs' : 'min-w-32 text-sm'
            )}
          >
            {monthDate.toLocaleDateString('en-US', {
              month: compact ? 'short' : 'long',
              year: 'numeric',
              timeZone: 'UTC',
            })}
          </span>
          <Button
            variant="outline"
            size="icon"
            className={compact ? 'size-6' : 'size-8'}
            onClick={() =>
              setMonthDate((d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)))
            }
          >
            <ChevronRight className={compact ? 'size-3' : 'size-4'} />
          </Button>
        </div>
      </div>
      <div className={compact ? 'p-3' : 'p-5'}>
        {isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : (
          <>
            <div
              className={cn(
                'grid grid-cols-7 border-b border-border text-center font-semibold text-muted-foreground',
                compact ? 'gap-1 pb-1 text-[9px]' : 'gap-2 pb-2 text-xs'
              )}
            >
              {WEEKDAYS.map((d) => (
                <div key={d} className="py-1">
                  {compact ? d.slice(0, 1) : d}
                </div>
              ))}
            </div>
            <div className={cn('mt-2 grid grid-cols-7', compact ? 'gap-1' : 'gap-2')}>
              {cells.map((dateKey, i) => {
                if (!dateKey) return <div key={`blank-${i}`} />
                const record = recordByDate.get(dateKey)
                const holiday = holidayByDate.get(dateKey)
                const isFuture = dateKey > today
                // Future days open only for someone who can mark — to give
                // paid leave ahead of time; nothing else is markable there.
                const futureLocked = isFuture && !canMark
                const pendingRequest = pendingRequestByDate.get(dateKey)
                const overtime = overtimeByDate.get(dateKey)
                const overtimeAsked = overtime ? (overtime.cmMinutes ?? overtime.appliedMinutes ?? overtime.biometricMinutes) : 0
                // Scanned, above the 60-minute limit, and not yet sent for approval (that happens once the day is closed).
                const overtimeHeld = !overtime && !record?.overtimeMinutes && (record?.biometricOvertimeMinutes ?? 0) > 60
                const dayNum = Number(dateKey.slice(8, 10))
                const isSunday = new Date(dateKey).getUTCDay() === 0
                const isOffDay = isSunday || Boolean(holiday)
                const config = record?.status ? STATUS_CONFIG[record.status] : null

                return (
                  <button
                    key={dateKey}
                    type="button"
                    disabled={futureLocked}
                    onClick={() => setOpenDay(openDay === dateKey ? null : dateKey)}
                    aria-pressed={openDay === dateKey}
                    className={cn(
                      'relative flex aspect-square flex-col items-center justify-center rounded-xl border font-semibold transition-colors duration-150',
                      compact ? 'gap-0 text-[10px]' : 'gap-0.5 text-sm',
                      futureLocked
                        ? 'cursor-not-allowed border-border/40 bg-secondary/10 text-muted-foreground/40'
                        : isFuture
                          ? 'border-dashed border-border/60 bg-secondary/10 text-muted-foreground/60 hover:bg-secondary/40'
                          : 'border-border bg-card text-foreground hover:bg-secondary/60',
                      !config && isOffDay && 'border-border bg-secondary/30 text-muted-foreground/60',
                      config && cn(config.box, 'hover:brightness-95'),
                      dateKey === today && 'ring-2 ring-inset ring-primary',
                      openDay === dateKey && 'ring-2 ring-foreground/70 ring-offset-1 ring-offset-card'
                    )}
                  >
                    <span className={compact ? 'text-[11px]' : 'text-base'}>{dayNum}</span>
                    {config && !compact && (
                      <span className="text-[9px] font-bold tracking-wide uppercase opacity-80">
                        {config.code}
                        {record?.status === 'O' && record.autoPaidOffNote ? '*' : ''}
                      </span>
                    )}
                    {record?.status === 'O' && record.autoPaidOffNote && (
                      <Sparkles
                        className={cn('absolute top-1 right-1 text-sky-600', compact ? 'size-2' : 'size-3')}
                        aria-label="Absent converted to paid off automatically"
                      />
                    )}
                    {pendingRequest && (
                      <Hourglass
                        className={cn('absolute bottom-1 left-1/2 -translate-x-1/2 text-amber-600', compact ? 'size-2' : 'size-3')}
                        aria-label="Change request waiting for approval"
                      />
                    )}
                    {record?.overtimeMinutes && !compact ? (
                      <span className="text-[9px] font-medium opacity-70">+{record.overtimeMinutes}min</span>
                    ) : null}
                    {!compact && overtime?.status === 'pending' && (
                      <span className="text-[9px] font-semibold text-amber-700">OT {overtimeAsked}m pending</span>
                    )}
                    {!compact && overtimeHeld && (
                      <span className="text-[9px] font-semibold text-amber-700">OT {record?.biometricOvertimeMinutes}m held</span>
                    )}
                    {record?.isLate && (
                      <span
                        className={cn(
                          'absolute bottom-1 right-1 flex items-center justify-center rounded-full bg-amber-500 font-bold text-white',
                          compact ? 'size-2' : 'size-3.5 text-[8px]'
                        )}
                      >
                        {!compact && 'L'}
                      </span>
                    )}
                    {record?.earlyDeparture && (
                      <span
                        className={cn(
                          'absolute bottom-1 left-1 flex items-center justify-center rounded-full bg-red-500 font-bold text-white',
                          compact ? 'size-2' : 'size-3.5 text-[8px]'
                        )}
                      >
                        {!compact && 'E'}
                      </span>
                    )}
                    {record && !record.isSettled && (
                      <span className="absolute top-1 left-1 size-1.5 rounded-full bg-yellow-500" title="Pending" />
                    )}
                    {record?.isBackdated && !compact && (
                      <Clock3 className="absolute top-1 right-1 size-3 opacity-70" />
                    )}
                    {holiday && <CalendarOff className={cn('absolute top-1 left-1 opacity-70', compact ? 'size-2' : 'size-3')} />}
                  </button>
                )
              })}
            </div>
            {/* The chosen day, in a panel from the right: roomy, scrolls, the
                Save button always in view, and ‹ › to step through the month.
                Not modal — click another day on the calendar to switch. */}
            <Sheet open={Boolean(openDay)} onOpenChange={(open) => !open && setOpenDay(null)} modal={false}>
              <SheetContent
                showCloseButton={false}
                className="max-w-[440px] sm:w-[440px]"
                onInteractOutside={(e) => e.preventDefault()}
                onOpenAutoFocus={(e) => e.preventDefault()}
              >
                <SheetTitle className="sr-only">Attendance for the day</SheetTitle>
                <SheetDescription className="sr-only">What happened on this day, and changing it.</SheetDescription>
                {openDay && (
                  <DayPanel
                    key={openDay}
                    employeeId={employeeId}
                    dateKey={openDay}
                    today={today}
                    record={recordByDate.get(openDay)}
                    holiday={holidayByDate.get(openDay)}
                    overtime={overtimeByDate.get(openDay)}
                    pendingRequest={pendingRequestByDate.get(openDay)}
                    canMark={canMark}
                    isAdmin={isAdmin}
                    isHr={isHr}
                    reasonRequired={reasonRequired}
                    onClose={() => setOpenDay(null)}
                    onStep={step}
                    hasPrev={openAt > 0}
                    hasNext={openAt >= 0 && openAt < openable.length - 1}
                  />
                )}
              </SheetContent>
            </Sheet>
            {compact ? (
              <div className="mt-3 flex flex-wrap gap-1 border-t border-border pt-3">
                {Object.entries(STATUS_CONFIG).map(([key, cfg]) => (
                  <span key={key} className={cn('size-2 shrink-0 rounded-full', cfg.dot)} title={cfg.label} />
                ))}
              </div>
            ) : (
              <div className="mt-6 flex flex-wrap gap-2 border-t border-border pt-4">
                {Object.entries(STATUS_CONFIG).map(([key, cfg]) => (
                  <div
                    key={key}
                    className={cn('flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium', cfg.box)}
                  >
                    <span className={cn('size-1.5 shrink-0 rounded-full', cfg.dot)} />
                    {cfg.code} — {cfg.label}
                  </div>
                ))}
                <div className="flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground">
                  <Clock3 className="size-3" />
                  Backdated
                </div>
                <div className="flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground">
                  <CalendarOff className="size-3" />
                  Sunday / Holiday
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function Block({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="grid gap-2.5">
      {title && <h4 className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">{title}</h4>}
      {children}
    </section>
  )
}

function Note({ tone = 'muted', children }: { tone?: 'muted' | 'amber' | 'sky' | 'red' | 'emerald'; children: ReactNode }) {
  const tones = {
    muted: 'bg-secondary/50 text-muted-foreground',
    amber: 'bg-amber-500/10 text-amber-800 dark:text-amber-300',
    sky: 'bg-sky-500/10 text-sky-800 dark:text-sky-300',
    red: 'bg-red-500/10 text-red-700',
    emerald: 'bg-emerald-500/10 text-emerald-800',
  }
  return <div className={cn('rounded-lg px-3 py-2 text-xs', tones[tone])}>{children}</div>
}

// One day of the calendar, in the side panel: what happened (status, scans,
// anything waiting), then — for whoever can mark attendance — changing it,
// and for HR Work marking the day off for everyone. Opens fresh for each day
// (keyed by date), so nothing typed carries over to the next one.
function DayPanel({
  employeeId,
  dateKey,
  today,
  record,
  holiday,
  overtime,
  pendingRequest,
  canMark,
  isAdmin,
  isHr,
  reasonRequired,
  onClose,
  onStep,
  hasPrev,
  hasNext,
}: {
  employeeId: string
  dateKey: string
  today: string
  record: AttendanceRecord | undefined
  holiday: Holiday | undefined
  overtime: OvertimeDaySummary | undefined
  pendingRequest: AttendanceEditRequest | undefined
  canMark: boolean
  isAdmin: boolean
  isHr: boolean
  reasonRequired: boolean
  onClose: () => void
  onStep: (dir: -1 | 1) => void
  hasPrev: boolean
  hasNext: boolean
}) {
  const isFuture = dateKey > today
  const isSunday = new Date(dateKey).getUTCDay() === 0
  const asRequest = isHr && daysAgo(dateKey) > HR_EDIT_CUTOFF_DAYS
  const config = record?.status ? STATUS_CONFIG[record.status] : null
  const overtimeAsked = overtime ? (overtime.cmMinutes ?? overtime.appliedMinutes ?? overtime.biometricMinutes) : 0
  // Scanned, above the 60-minute limit, and not yet sent for approval (that happens once the day is closed).
  const overtimeHeld = !overtime && !record?.overtimeMinutes && (record?.biometricOvertimeMinutes ?? 0) > 60
  const editable = canMark && !(asRequest && pendingRequest)

  const [status, setStatus] = useState<string>(isFuture && record?.status !== 'O' ? 'O' : (record?.status ?? NO_STATUS))
  const [overtimeMinutes, setOvertimeMinutes] = useState(record?.overtimeMinutes ? String(record.overtimeMinutes) : '')
  const [isLate, setIsLate] = useState(record?.isLate ?? false)
  const [earlyDeparture, setEarlyDeparture] = useState(record?.earlyDeparture ?? false)
  const [notes, setNotes] = useState(record?.notes ?? '')

  const markAttendance = useMarkAttendance(employeeId)
  const createEditRequest = useCreateAttendanceEditRequest()
  const createHoliday = useCreateHoliday()
  const deleteHoliday = useDeleteHoliday()
  const saving = markAttendance.isPending || createEditRequest.isPending

  const onSave = () => {
    const minutes = overtimeMinutes.trim() ? Number(overtimeMinutes) : undefined
    const chosen = status === NO_STATUS ? undefined : (status as AttendanceStatus)
    if (chosen === undefined && minutes === undefined && !isLate && !earlyDeparture) {
      toast.error('Set a status, overtime minutes, late flag, or early-departure flag (or a combination)')
      return
    }
    if (reasonRequired && !notes.trim()) {
      toast.error('Reason is required when HR marks or changes attendance')
      return
    }
    const change = { status: chosen, overtimeMinutes: minutes, isLate, earlyDeparture }
    // Older than 2 days: HR can't change it directly — it goes to the CEO
    // or admin for approval instead.
    if (asRequest) {
      createEditRequest.mutate(
        { employeeId, date: dateKey, reason: notes.trim(), ...change },
        {
          onSuccess: () => toast.success('Change request sent — the CEO or admin will approve it'),
          onError: (err) => toast.error(apiMessage(err, 'Could not send the change request')),
        }
      )
      return
    }
    markAttendance.mutate(
      { date: dateKey, ...change, notes: notes.trim() || undefined },
      {
        onSuccess: () => toast.success('Attendance saved'),
        onError: (err) => toast.error(apiMessage(err, 'Could not save attendance')),
      }
    )
  }

  const onMarkOffDay = (type: HolidayType) => {
    const typeLabel = offDayTypeLabel(type)
    const label = window.prompt(`Label for this ${typeLabel.toLowerCase()}?`, typeLabel)
    if (label === null) return
    createHoliday.mutate(
      { date: dateKey, label: label || typeLabel, type },
      {
        onSuccess: () => {
          if (type === 'half_day') toast.success('Half day marked — arriving within grace still gets full-day credit')
          else if (type === 'sl_day') toast.success('SL day marked — minor lateness gets forgiven up to Short Leave')
          else toast.success('Holiday marked')
        },
        onError: () => toast.error(`Could not mark ${typeLabel.toLowerCase()}`),
      }
    )
  }

  const onRemoveOffDay = () => {
    if (!holiday) return
    deleteHoliday.mutate(holiday._id, {
      onSuccess: () => toast.success(`${offDayTypeLabel(holiday.type)} removed`),
      onError: () => toast.error('Could not remove'),
    })
  }

  const date = new Date(dateKey)
  return (
    <div className="flex min-h-full flex-col">
      {/* Header: the day, its status, and stepping through the month. */}
      <header className="sticky top-0 z-10 grid gap-3 border-b border-border bg-card px-5 pt-4 pb-3">
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="icon" className="size-8" onClick={() => onStep(-1)} disabled={!hasPrev} aria-label="Previous day">
            <ChevronLeft className="size-4" />
          </Button>
          <Button variant="outline" size="icon" className="size-8" onClick={() => onStep(1)} disabled={!hasNext} aria-label="Next day">
            <ChevronRight className="size-4" />
          </Button>
          <div className="ml-1.5 min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-muted-foreground">
              {date.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}
              {dateKey === today ? ' · Today' : ''}
            </p>
            <p className="truncate text-base font-bold text-foreground">
              {date.toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}
            </p>
          </div>
          <Button variant="ghost" size="icon" className="size-8" onClick={onClose} aria-label="Close">
            <X className="size-4" />
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {config ? (
            <span className={cn('inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold', config.box)}>
              <span className={cn('size-1.5 rounded-full', config.dot)} />
              {config.code} — {config.label}
            </span>
          ) : (
            <span className="rounded-full border border-border px-2.5 py-1 text-xs font-medium text-muted-foreground">
              {isSunday ? 'Sunday — off' : holiday ? offDayTypeLabel(holiday.type) : isFuture ? 'Upcoming' : 'No status'}
            </span>
          )}
          {record?.isLate && <span className="rounded-full bg-amber-500/15 px-2 py-1 text-xs font-semibold text-amber-800">Late</span>}
          {record?.earlyDeparture && <span className="rounded-full bg-red-500/10 px-2 py-1 text-xs font-semibold text-red-700">Left early</span>}
          {record?.overtimeMinutes ? (
            <span className="rounded-full bg-secondary px-2 py-1 text-xs font-semibold text-foreground">+{record.overtimeMinutes} min overtime</span>
          ) : null}
          {record && !record.isSettled && <span className="rounded-full bg-yellow-500/15 px-2 py-1 text-xs font-semibold text-yellow-800">May still change today</span>}
        </div>
      </header>

      <div className="grid flex-1 content-start gap-5 px-5 py-4">
        <Block>
          <DayScans employeeId={employeeId} date={dateKey} />
          {holiday && (
            <Note>
              {offDayTypeLabel(holiday.type)}: {holiday.label}
            </Note>
          )}
          {record?.isAutoMarked && <p className="text-xs text-primary">Auto-marked from biometric scans</p>}
          {record?.modifiedByRequest && <p className="text-xs text-amber-600">Modified by HR</p>}
          {record?.status === 'O' && <Note tone="sky">{record.autoPaidOffNote ?? "This month's paid off (one a month, after probation)."}</Note>}
          {pendingRequest && (
            <Note tone="amber">
              <p className="font-semibold">Change request waiting for the CEO/admin</p>
              <p>
                Asked: {pendingRequest.change.status ?? 'no status change'} — “{pendingRequest.reason}”
              </p>
            </Note>
          )}
          {overtime?.status === 'pending' && (
            <Note tone="amber">
              <p className="font-semibold">
                Overtime waiting for {overtime.stage === 'hr' ? 'HR' : 'the content manager / Team Leader'} — {overtimeAsked} min
              </p>
              <p>
                {[
                  overtime.biometricMinutes ? `Biometric ${overtime.biometricMinutes} min` : null,
                  overtime.appliedMinutes !== null ? `applied for ${overtime.appliedMinutes} min` : null,
                  overtime.cmMinutes !== null ? `content manager says ${overtime.cmMinutes} min` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                . Not counted until HR approves it.
              </p>
            </Note>
          )}
          {overtime?.status === 'approved' && <Note tone="emerald">Overtime approved by HR: {overtime.approvedMinutes} min</Note>}
          {overtime?.status === 'rejected' && (
            <Note tone="red">
              Overtime not approved by {overtime.rejectedStage === 'hr' ? 'HR' : 'the content manager / Team Leader'}
              {overtime.rejectionReason ? ` — ${overtime.rejectionReason}` : ''}
            </Note>
          )}
          {overtimeHeld && (
            <Note tone="amber">
              Biometric overtime of {record?.biometricOvertimeMinutes} min — above 60 minutes, so it is sent for approval once the day is closed and
              counts only after HR approves it.
            </Note>
          )}
          {canMark && record?.notes && (
            <Note>
              <p className="text-[10px]">Reason on file</p>
              <p className="font-medium text-foreground">{record.notes}</p>
            </Note>
          )}
        </Block>

        {canMark && (
          <Block title="Change this day">
            {isFuture && <p className="text-xs text-muted-foreground">Upcoming day — only a paid off can be given ahead of time.</p>}
            {isSunday && <p className="text-xs text-muted-foreground">Sundays don't take a status — record any time worked as overtime minutes.</p>}
            {asRequest && !pendingRequest && (
              <Note>
                This day is more than {HR_EDIT_CUTOFF_DAYS} days old, so your change goes to the <b>CEO or admin</b> for approval.
              </Note>
            )}
            {editable && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  {!isSunday && (
                    <div className={cn('grid gap-1.5', isFuture && 'col-span-2')}>
                      <Label className="text-xs text-muted-foreground">Status</Label>
                      <Select
                        value={status}
                        onValueChange={(value) => {
                          setStatus(value)
                          // The L status already means "arrived late" — leaving the
                          // checkbox on too would double-count this one day in the
                          // Late→Short-Leave payroll pool (see attendancePenalties.js).
                          if (value === 'L') setIsLate(false)
                        }}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {!isFuture && <SelectItem value={NO_STATUS}>— No status —</SelectItem>}
                          {Object.entries(STATUS_CONFIG)
                            .filter(([key]) => !isFuture || key === 'O')
                            .map(([key, cfg]) => (
                              <SelectItem key={key} value={key}>
                                {cfg.code} — {cfg.label}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                  {!isFuture && (
                    <div className={cn('grid gap-1.5', isSunday && 'col-span-2')}>
                      <Label htmlFor={`ot-${dateKey}`} className="text-xs text-muted-foreground">
                        Overtime minutes
                      </Label>
                      <Input
                        id={`ot-${dateKey}`}
                        type="number"
                        inputMode="numeric"
                        min="0"
                        step="1"
                        value={overtimeMinutes}
                        // Overtime and an early departure can share a day — e.g. arriving
                        // well before shift start (morning overtime) and still leaving early.
                        onChange={(e) => setOvertimeMinutes(e.target.value)}
                      />
                    </div>
                  )}
                </div>
                {!isFuture && (
                  <div className="flex flex-wrap gap-x-5 gap-y-2">
                    <label
                      className={cn(
                        'flex items-center gap-2 text-sm text-foreground select-none',
                        status === 'L' ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                      )}
                      title={status === 'L' ? 'Already covered by the L status' : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={isLate}
                        disabled={status === 'L'}
                        onChange={(e) => setIsLate(e.target.checked)}
                        className="size-4 cursor-pointer rounded border-border accent-primary disabled:cursor-not-allowed"
                      />
                      Late arrival
                    </label>
                    <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground select-none">
                      <input
                        type="checkbox"
                        checked={earlyDeparture}
                        onChange={(e) => setEarlyDeparture(e.target.checked)}
                        className="size-4 cursor-pointer rounded border-border accent-primary"
                      />
                      Early departure
                    </label>
                  </div>
                )}
                <div className="grid gap-1.5">
                  <Label htmlFor={`notes-${dateKey}`} className="text-xs text-muted-foreground">
                    Reason{reasonRequired ? ' (required)' : ' (optional)'}
                  </Label>
                  <Textarea
                    id={`notes-${dateKey}`}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={reasonRequired ? 'Why are you marking/changing this day?' : 'Optional note'}
                    className="min-h-16"
                    rows={2}
                  />
                </div>
              </>
            )}
          </Block>
        )}

        {isAdmin && (
          <Block title="Off day for everyone">
            {holiday ? (
              <Button size="sm" variant="outline" className="justify-self-start" onClick={onRemoveOffDay} disabled={deleteHoliday.isPending}>
                <CalendarOff className="size-4" />
                Remove {offDayTypeLabel(holiday.type).toLowerCase()}
              </Button>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {(['holiday', 'half_day', 'sl_day'] as const).map((type) => (
                  <Button key={type} size="sm" variant="outline" className="px-2" onClick={() => onMarkOffDay(type)} disabled={createHoliday.isPending}>
                    {offDayTypeLabel(type)}
                  </Button>
                ))}
              </div>
            )}
          </Block>
        )}
      </div>

      {/* Save stays in view, however long the day's details are. */}
      {editable && (
        <footer className="sticky bottom-0 border-t border-border bg-card px-5 py-3">
          <Button className="w-full" onClick={onSave} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {asRequest ? 'Send for approval' : 'Save'}
          </Button>
        </footer>
      )}
    </div>
  )
}

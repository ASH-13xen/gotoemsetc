import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CalendarDays, CheckCircle2, Users } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { PageHeader } from '@/components/layout/PageHeader'
import { EmployeePickerList } from '@/components/employees/EmployeePickerList'
import { AttendancePair } from '@/components/attendance/AttendancePair'
import { DevicePunchFeed } from '@/components/attendance/DevicePunchFeed'
import { RequestModificationDialog } from '@/components/attendance/RequestModificationDialog'
import { AttendanceRequestsPanel } from '@/components/attendance/AttendanceRequestsPanel'
import { useEmployee, useEmployees } from '@/hooks/useEmployees'
import { useAttendanceMarkedToday, useTeamAttendancePeople } from '@/hooks/useAttendance'
import { useAuth } from '@/hooks/useAuth'
import { hasPermission } from '@/lib/permissions'
import { cn } from '@/lib/utils'
import type { TeamAttendancePerson } from '@/api/attendance.api'

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value)
  useEffect(() => {
    const timeout = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(timeout)
  }, [value, delayMs])
  return debounced
}

export default function AttendancePage() {
  const { employeeId } = useParams<{ employeeId?: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()
  const canManage = hasPermission(user, 'mark_attendance')
  const isSelf = Boolean(employeeId) && employeeId === user?.employeeLink
  // A Team Leader or Content Manager also sees the attendance of the people
  // below them in the chart — the attendance only, not the rest of their record.
  const { data: teamData } = useTeamAttendancePeople({ enabled: !canManage && Boolean(user?.employeeLink) })
  const team = teamData?.people ?? []
  const leadsTeam = !canManage && team.length > 0
  const teamPerson = team.find((p) => p._id === employeeId)
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 300)

  const { data: employeesData, isLoading: employeesLoading } = useEmployees(
    { search: debouncedSearch || undefined, limit: 100 },
    { enabled: canManage }
  )
  // Someone else's record is read only by those who may see it (not a Team Leader).
  const { data: selectedEmployeeData } = useEmployee(canManage || isSelf ? employeeId : undefined)
  const { data: markedTodayData } = useAttendanceMarkedToday({ enabled: canManage })

  const markedTodayIds = useMemo(() => new Set(markedTodayData?.employeeIds ?? []), [markedTodayData])

  // Unmarked employees first (who still needs marking today), marked ones
  // sink to the bottom — stable within each group (server order preserved).
  const employees = useMemo(() => {
    const items = employeesData?.items ?? []
    const unmarked = items.filter((e) => !markedTodayIds.has(e._id))
    const marked = items.filter((e) => markedTodayIds.has(e._id))
    return [...unmarked, ...marked]
  }, [employeesData, markedTodayIds])

  const selectedEmployee = selectedEmployeeData?.employee

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-8 py-8">
      <PageHeader
        eyebrow="Workforce tracking"
        title="Attendance"
        actions={
          <Button variant="outline" onClick={() => navigate('/')}>
            Back to dashboard
          </Button>
        }
      />

      {!canManage && isSelf && (
        <div className="flex justify-end">
          <RequestModificationDialog />
        </div>
      )}

      {canManage && <DevicePunchFeed />}

      {canManage ? (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="lg:col-span-1">
            <EmployeePickerList
              search={search}
              onSearchChange={setSearch}
              isLoading={employeesLoading}
              items={employees}
              activeId={employeeId}
              onSelect={(employee) => navigate(`/attendance/${employee._id}`)}
              itemClassName={(employee) => (markedTodayIds.has(employee._id) ? 'opacity-60' : '')}
              renderTrailing={(employee) =>
                markedTodayIds.has(employee._id) ? (
                  <Badge variant="success" className="shrink-0">
                    <CheckCircle2 className="size-3" />
                    Marked
                  </Badge>
                ) : null
              }
            />
          </div>

          <div className="space-y-8 lg:col-span-2">
            {!employeeId ? (
              <Card className="flex flex-col items-center justify-center gap-3 py-24 text-center">
                <CalendarDays className="size-10 text-muted-foreground/40" />
                <p className="text-base font-semibold text-foreground">Select an employee</p>
                <p className="text-sm text-muted-foreground">
                  Choose someone from the list to view or mark attendance.
                </p>
              </Card>
            ) : (
              <div className="space-y-6">
                <Card className="flex flex-wrap items-center justify-between gap-4 p-5">
                  <div>
                    <p className="text-xs text-muted-foreground">Viewing attendance for</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-foreground">
                        {selectedEmployee ? `${selectedEmployee.firstName} ${selectedEmployee.lastName}` : '…'}
                      </h2>
                      {selectedEmployee?.worksFromHome && <Badge variant="outline">Works from home</Badge>}
                    </div>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => navigate(`/employees/${employeeId}`)}>
                    View profile
                  </Button>
                </Card>
                <AttendancePair employeeId={employeeId} showViewFullButton={false} />
              </div>
            )}
            <AttendanceRequestsPanel />
          </div>
        </div>
      ) : leadsTeam ? (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="lg:col-span-1">
            <TeamList meId={user?.employeeLink ?? ''} meName={user?.displayName} people={team} activeId={employeeId} onSelect={(id) => navigate(`/attendance/${id}`)} />
          </div>
          <div className="space-y-6 lg:col-span-2">
            {isSelf ? (
              <OwnAttendance employeeId={employeeId!} worksFromHome={Boolean(selectedEmployee?.worksFromHome)} />
            ) : (
              employeeId && (
                <>
                  <Card className="p-5">
                    <p className="text-xs text-muted-foreground">Viewing attendance for</p>
                    <h2 className="text-lg font-semibold text-foreground">{teamPerson ? `${teamPerson.firstName} ${teamPerson.lastName}`.trim() : '…'}</h2>
                    {teamPerson?.posts.length ? <p className="text-xs text-muted-foreground">{teamPerson.posts.join(' · ')}</p> : null}
                  </Card>
                  <AttendancePair employeeId={employeeId} showViewFullButton={false} />
                </>
              )
            )}
          </div>
        </div>
      ) : (
        employeeId && <OwnAttendance employeeId={employeeId} worksFromHome={Boolean(selectedEmployee?.worksFromHome)} />
      )}
    </div>
  )
}

// Your own calendar and totals.
function OwnAttendance({ employeeId, worksFromHome }: { employeeId: string; worksFromHome: boolean }) {
  return (
    <div className="space-y-6">
      {worksFromHome && (
        <p className="rounded-xl bg-violet-500/10 px-4 py-3 text-sm text-violet-700">
          You work from home: a working day with no scans is marked Work From Home. If you scan in, the day is marked from your
          scans as usual. Apply for leave for any day you're off.
        </p>
      )}
      <AttendancePair employeeId={employeeId} showViewFullButton={false} />
    </div>
  )
}

// A Team Leader's or Content Manager's list: themself, then everyone below
// them in the organisation chart.
function TeamList({
  meId,
  meName,
  people,
  activeId,
  onSelect,
}: {
  meId: string
  meName?: string
  people: TeamAttendancePerson[]
  activeId?: string
  onSelect: (employeeId: string) => void
}) {
  const row = (id: string, name: string, detail: string) => (
    <button
      key={id}
      type="button"
      onClick={() => onSelect(id)}
      className={cn(
        'w-full border-l-2 border-transparent p-3.5 text-left transition-colors hover:bg-secondary/40',
        activeId === id && 'border-primary bg-secondary/40'
      )}
    >
      <p className="text-sm font-medium uppercase text-foreground">{name}</p>
      {detail && <p className="mt-0.5 text-xs uppercase text-muted-foreground">{detail}</p>}
    </button>
  )
  return (
    <div className="flex max-h-[calc(100vh-260px)] flex-col overflow-hidden rounded-xl border border-border">
      <div className="flex items-start gap-2.5 border-b border-border p-3.5">
        <Users className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div>
          <p className="text-sm font-semibold text-foreground">My team · {people.length}</p>
          <p className="text-xs text-muted-foreground">Everyone below you in the organisation chart. You see their attendance only.</p>
        </div>
      </div>
      <div className="divide-y divide-border overflow-y-auto">
        {row(meId, meName ? `${meName} (you)` : 'You', 'Your own attendance')}
        {people.map((p) => row(p._id, `${p.firstName} ${p.lastName}`.trim(), p.posts.join(' · ')))}
      </div>
    </div>
  )
}

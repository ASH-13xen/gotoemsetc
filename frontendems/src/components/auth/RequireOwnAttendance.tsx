import type { ReactNode } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { useTeamAttendancePeople } from '@/hooks/useAttendance'
import { hasPermission } from '@/lib/permissions'

// Admins and mark_attendance holders can browse anyone's attendance and use
// the employee picker. A Team Leader or Content Manager can also open the
// attendance of anyone below them in the Organisation chart. Anyone else is
// always sent straight to their own — matches the backend's
// requireAttendanceViewAccess.
export function RequireOwnAttendance({ children }: { children: ReactNode }) {
  const { user, isReady } = useAuth()
  const { employeeId } = useParams<{ employeeId?: string }>()
  const canManage = hasPermission(user, 'mark_attendance')
  const lookAtTeam = isReady && !canManage && Boolean(user?.employeeLink) && Boolean(employeeId) && employeeId !== user?.employeeLink
  const { data: team, isLoading } = useTeamAttendancePeople({ enabled: lookAtTeam })

  if (!isReady) return null
  if (canManage) return <>{children}</>
  if (!user?.employeeLink) return <Navigate to="/" replace />
  if (employeeId === user.employeeLink) return <>{children}</>
  if (lookAtTeam && isLoading) return null
  if (lookAtTeam && team?.people.some((p) => p._id === employeeId)) return <>{children}</>
  return <Navigate to={`/attendance/${user.employeeLink}`} replace />
}

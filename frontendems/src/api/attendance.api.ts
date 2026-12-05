import { apiClient } from './client'

export type AttendanceStatus = 'P' | 'O' | 'H' | 'L' | 'SL' | 'W' | 'A' | 'HL'

// A day's overtime that has to be approved before it counts (content
// manager, then HR) — see backend overtimeRequest.service.js.
export interface OvertimeDaySummary {
  _id: string
  date: string
  status: 'pending' | 'approved' | 'rejected'
  stage: 'content_manager' | 'hr'
  biometricMinutes: number
  appliedMinutes: number | null
  cmMinutes: number | null
  approvedMinutes: number | null
  rejectedStage?: 'content_manager' | 'hr' | null
  rejectionReason?: string
}

export interface AttendanceRecord {
  _id: string
  employee: string
  date: string
  status?: AttendanceStatus
  // Overtime that counts. What the scans worked out is biometricOvertimeMinutes
  // — more than 60 minutes of it only counts once HR approves it.
  overtimeMinutes: number
  biometricOvertimeMinutes?: number
  isBackdated: boolean
  // True when the daily biometric classifier wrote this record rather than
  // an admin — an admin save always flips this back to false.
  isAutoMarked: boolean
  // Independent of status — arrival past the grace cutoff, can coexist with
  // any status (e.g. Short Leave AND late on the same day).
  isLate: boolean
  // True when this record was last updated via an attendance modification
  // request resolution.
  modifiedByRequest: boolean
  // Departure-side Short Leave (left early) — independent of status, can
  // coexist with an arrival-side status: 'SL'/'H' (two short leaves in one day).
  earlyDeparture: boolean
  // False while the day is still provisional (real-time classification
  // could still revise it later today); true once finalized.
  isSettled: boolean
  // Only on a Paid Off (O) day a salary slip created by converting the
  // month's first Absent — the sentence saying exactly what happened.
  autoPaidOffNote?: string | null
  notes?: string
}

export interface MarkAttendanceInput {
  status?: AttendanceStatus
  overtimeMinutes?: number
  isLate?: boolean
  earlyDeparture?: boolean
  notes?: string
}

export async function markAttendance(employeeId: string, date: string, input: MarkAttendanceInput): Promise<{ record: AttendanceRecord }> {
  const { data } = await apiClient.post(`/employees/${employeeId}/attendance`, {
    date,
    ...input,
  })
  return data
}

export async function listAttendance(
  employeeId: string,
  month: number,
  year: number
): Promise<{ records: AttendanceRecord[]; overtimeRequests?: OvertimeDaySummary[] }> {
  const { data } = await apiClient.get(`/employees/${employeeId}/attendance`, {
    params: { month, year },
  })
  return data
}

// Every working day in [from, to] (or, with neither given, date of joining
// through today), split into unmarked vs. each status — plus the Late/SL/
// Half-Day conversion breakdown so a stacked day's true payroll impact is
// visible, not just its arrival-side status.
export interface AttendanceSummary {
  dateOfJoining: string | null
  asOfDate: string
  // The actual start of the counted range — equals date of joining for
  // "Overall", but for Current/Previous Month this is clamped forward to
  // date of joining if the calendar month started before they were hired
  // (so a pre-employment period never gets counted as unmarked working days).
  periodStart: string
  totalWorkingDays: number
  unmarkedDays: number
  counts: Record<AttendanceStatus, number>
  lateFlagCount: number
  earlyDepartureCount: number
  lateToSLUnits: number
  effectiveSLUnits: number
  halfDayPenaltyUnits: number
  totalOvertimeMinutes: number
}

export async function getAttendanceSummary(
  employeeId: string,
  range?: { from?: string; to?: string }
): Promise<{ summary: AttendanceSummary }> {
  const { data } = await apiClient.get(`/employees/${employeeId}/attendance/summary`, {
    params: range,
  })
  return data
}

// A Team Leader's or Content Manager's people: everyone below them in the
// Organisation chart, whose attendance (and nothing else) they may see.
// Empty for everyone else. See backend teamAttendance.service.js.
export interface TeamAttendancePerson {
  _id: string
  firstName: string
  lastName: string
  // The boxes they hold under this person, e.g. "Social Media Manager 1".
  posts: string[]
}

export async function getTeamAttendancePeople(): Promise<{ people: TeamAttendancePerson[] }> {
  const { data } = await apiClient.get('/team-attendance/people')
  return data
}

// Employee ids that already have today's attendance marked — drives the
// Attendance page's "already marked" badge and bottom-of-list sort.
export async function getAttendanceMarkedToday(): Promise<{ employeeIds: string[] }> {
  const { data } = await apiClient.get('/employees/attendance-today')
  return data
}

// ---------------------------------------------------------------------------
// HR's requests to change attendance older than 2 days — decided by the CEO
// or admin (see backend attendanceEditRequest.service.js).
// ---------------------------------------------------------------------------

export type AttendanceEditRequestStatus = 'pending' | 'approved' | 'rejected'

export interface AttendanceEditRequest {
  _id: string
  employee: { _id: string; firstName: string; lastName?: string; employeeCode?: string; designation?: string }
  date: string
  change: Omit<MarkAttendanceInput, 'notes'>
  reason: string
  previous: { status: AttendanceStatus | null; overtimeMinutes: number; isLate: boolean; earlyDeparture: boolean } | null
  requestedBy: { _id: string; username: string; role: string }
  status: AttendanceEditRequestStatus
  decidedBy?: { _id: string; username: string; role: string }
  decidedAt?: string
  decisionNote?: string
  createdAt: string
}

export async function createAttendanceEditRequest(
  input: { employeeId: string; date: string; reason: string } & Omit<MarkAttendanceInput, 'notes'>
): Promise<{ request: AttendanceEditRequest }> {
  const { data } = await apiClient.post('/attendance-edit-requests', input)
  return data
}

export async function listAttendanceEditRequests(params: { status?: AttendanceEditRequestStatus; employeeId?: string } = {}): Promise<{
  requests: AttendanceEditRequest[]
}> {
  const { data } = await apiClient.get('/attendance-edit-requests', { params })
  return data
}

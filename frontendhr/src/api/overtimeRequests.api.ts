import { apiClient } from './client'
import type { HalfDayPeriod, LeaveApplicationStatus } from './attendanceRequests.api'

// Overtime has to be approved before it counts — the content manager first
// (when the person has one who can act), then HR. See backend
// overtimeRequest.service.js and approvalRouting.service.js.

export type OvertimeStatus = 'pending' | 'approved' | 'rejected'
export type OvertimeStage = 'content_manager' | 'hr'

export interface OvertimeRequestItem {
  _id: string
  employee: { _id: string; firstName: string; lastName?: string; employeeCode?: string; designation?: string }
  date: string
  // What the scans worked out, and what the employee applied for (if they did).
  biometricMinutes: number
  appliedMinutes: number | null
  employeeReason?: string
  stage: OvertimeStage
  status: OvertimeStatus
  cmMinutes: number | null
  cmReason?: string
  cmApprovedAt?: string
  cmApprovedByName: string | null
  approvedMinutes: number | null
  hrNote?: string
  rejectedStage?: OvertimeStage | null
  rejectionReason?: string
  decidedAt?: string
  // Who decided — only when this viewer may see it.
  decidedByInfo?: { name: string; asLabel: string | null }
  // Their own overtime — someone else has to decide it.
  isOwn: boolean
  suggestedMinutes: number
  // Every scan that day, oldest first. Not there from a server that doesn't send them yet.
  scans?: string[]
  // The attendance request for the same day, if there is one — decided on its own.
  dayRequest?: {
    _id: string
    status: 'pending' | 'resolved'
    approvalStage: 'content_manager' | 'hr' | 'ceo'
    requestedStatus?: LeaveApplicationStatus
    requestedHalfDayPeriod?: HalfDayPeriod
    requestedEarlyDeparture?: boolean
    requestedMultiDayLeave?: boolean
  }
  createdAt: string
}

// The day's scans in a line — "1 scan: 9:44 am", or that there were none.
export function scansText(scans: string[]) {
  if (scans.length === 0) return 'No scans that day'
  const times = scans.map((s) =>
    new Date(s).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).toLowerCase()
  )
  return `${scans.length} scan${scans.length === 1 ? '' : 's'}: ${times.join(', ')}`
}

export async function listOvertimeRequests(params: { status?: OvertimeStatus; month?: number; year?: number }) {
  const { data } = await apiClient.get<{ requests: OvertimeRequestItem[] }>('/overtime-requests/all', { params })
  return data.requests
}

export async function approveOvertime(id: string, input: { minutes: number; note?: string }) {
  const { data } = await apiClient.post(`/overtime-requests/${id}/approve`, input)
  return data
}

export async function rejectOvertime(id: string, reason: string) {
  const { data } = await apiClient.post(`/overtime-requests/${id}/reject`, { reason })
  return data
}

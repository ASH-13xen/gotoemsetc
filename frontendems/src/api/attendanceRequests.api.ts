import { apiClient } from './client'
import type { AttendanceStatus } from './attendance.api'

export type AttendanceRequestStatus = 'pending' | 'resolved' | 'rejected' | 'revoked'

// Overtime asked for on the same day — its own request, decided on its own.
export interface SameDayOvertime {
  _id: string
  status: 'pending' | 'approved' | 'rejected'
  stage: 'content_manager' | 'hr'
  minutes: number
}
export function sameDayOvertimeText(o: SameDayOvertime) {
  if (o.status === 'approved') return `${o.minutes} min approved`
  if (o.status === 'rejected') return `${o.minutes} min — not approved`
  return `${o.minutes} min asked for — with ${o.stage === 'hr' ? 'HR' : 'the content manager'}`
}

export interface AttendanceModificationRequest {
  _id: string
  employee: { _id: string; firstName: string; lastName?: string } | string
  date: string
  // Inclusive end of a multi-day leave application (same as date otherwise).
  endDate?: string
  reason: string
  // What they applied for — from frontendall's "apply for leave" or the
  // correction form here ('P' = a correction to Present). Only requests made
  // before every request had a type lack it.
  requestedStatus?: RequestedStatus
  // Set only when requestedStatus is 'H' — which half of the day.
  requestedHalfDayPeriod?: HalfDayPeriod
  // The "Multiple Days" type — a general, uncapped multi-day leave request
  // with no requestedStatus set at all.
  requestedMultiDayLeave?: boolean
  // Evening "Short Leave (2nd half)" — see frontendall's ApplyLeaveDialog.
  requestedEarlyDeparture?: boolean
  // Which tier must act next while pending — Unpaid Leave ends at 'ceo'.
  approvalStage?: 'content_manager' | 'hr' | 'ceo'
  status: AttendanceRequestStatus
  overtime?: SameDayOvertime
  rejectionReason?: string
  resolvedBy?: string
  resolvedAt?: string
  revokedBy?: string
  revokedAt?: string
  createdAt: string
}

export type RequestedStatus = 'SL' | 'L' | 'H' | 'O' | 'W' | 'P'
export type HalfDayPeriod = 'first_half' | 'second_half'

export interface CreateAttendanceRequestInput {
  date: string
  reason: string
  requestedStatus?: RequestedStatus
  requestedHalfDayPeriod?: HalfDayPeriod
  requestedEarlyDeparture?: boolean
  // Overtime worked on the same day, sent with it.
  overtime?: { minutes: number; reason?: string }
}

// `overtimeError`: the correction went, the overtime didn't (and why).
export async function createAttendanceRequest(
  input: CreateAttendanceRequestInput
): Promise<{ request: AttendanceModificationRequest; overtimeError?: string }> {
  const { data } = await apiClient.post('/attendance-requests', input)
  return data
}

export async function listAttendanceRequests(params?: {
  status?: AttendanceRequestStatus
}): Promise<{ requests: AttendanceModificationRequest[] }> {
  const { data } = await apiClient.get('/attendance-requests', { params })
  return data
}

export async function resolveAttendanceRequest(
  id: string,
  input: { status?: AttendanceStatus; overtimeMinutes?: number; isLate?: boolean }
): Promise<{ request: AttendanceModificationRequest }> {
  const { data } = await apiClient.post(`/attendance-requests/${id}/resolve`, input)
  return data
}

const ApiError = require('../utils/ApiError');
const attendanceRequestRepository = require('../repositories/attendanceRequest.repository');
const attendanceRepository = require('../repositories/attendance.repository');
const employeeRepository = require('../repositories/employee.repository');
const userRepository = require('../repositories/user.repository');
const notificationService = require('./notification.service');
const notifyRecipients = require('./notifyRecipients.service');
const attendanceService = require('./attendance.service');
const orgTeams = require('./orgTeams.service');
const approvalRouting = require('./approvalRouting.service');
const sameDay = require('./sameDayRequests.service');
const {
  ATTENDANCE_REQUEST_STATUS,
  ATTENDANCE_REQUEST_APPROVAL_STAGE,
  ATTENDANCE_STATUS,
  NOTIFICATION_TYPES,
  OVERTIME_REQUEST_STATUS,
  USER_ROLES,
} = require('../config/constants');
const { isPastProbation } = require('../utils/probation');
const { can, isSelf } = require('../utils/roles');
const { ACCESS, GRANTS } = require('../config/access');
const accessService = require('./access.service');
const holidayRepository = require('../repositories/holiday.repository');
const AttendanceModificationRequest = require('../models/AttendanceModificationRequest');
const AttendanceRecord = require('../models/AttendanceRecord');
const OvertimeRequest = require('../models/OvertimeRequest');
const { dateKey, isOffDay } = require('../utils/attendanceDays');

// Nobody approves, rejects or undoes their own leave or attendance request —
// it passes to the next person up (HR → CEO → admin).
function assertNotOwnRequest(actor, request) {
  if (isSelf(actor, request.employee)) {
    throw ApiError.forbidden('This is your own request — someone else has to decide it');
  }
}
const asHr = (actor) => accessService.actingRole(actor, GRANTS[ACCESS.HRMS]);
const asFinal = (actor) => accessService.actingRole(actor, GRANTS[ACCESS.ATTENDANCE_FINAL_APPROVAL]);

const kindOf = (request) => (approvalRouting.isLeave(request) ? 'leave application' : 'modification request');
const dayOf = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const spanOf = (r) => {
  const a = dayOf(r.date);
  const b = r.endDate ? dayOf(r.endDate) : a;
  return a === b ? a : `${a} – ${b}`;
};

// Tells the applicant how their request moved — every step, so a rejection
// by the content manager (or anyone after) is never silent.
async function tellApplicant(request, type, title, message) {
  const user = await userRepository.findByEmployeeId(request.employee?._id || request.employee);
  if (!user) return;
  await notificationService.createForUsers([user._id], { type, title, message, employee: request.employee?._id || request.employee });
}

// The chart may have changed since the request was made: put it where it
// belongs now before anyone acts, and stop the action if it had to move.
async function assertRouted(request) {
  const moved = await approvalRouting.rerouteAttendanceRequest(request);
  if (moved === ATTENDANCE_REQUEST_APPROVAL_STAGE.CONTENT_MANAGER) {
    throw ApiError.conflict("This needs the content manager's approval first — it has been sent to them");
  }
  if (moved === ATTENDANCE_REQUEST_APPROVAL_STAGE.HR) {
    throw ApiError.conflict('There is no content manager to review this any more — it is now with HR');
  }
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const REQUEST_SUBMISSION_CUTOFF_DAYS = 2;
// Sanity cap on how many days a single "apply for leave" span can cover —
// prevents an accidental huge range from writing a huge number of
// AttendanceRecords in one request.
const MAX_LEAVE_SPAN_DAYS = 31;

function todayUTCMidnight() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

// Every UTC-midnight day from `start` to `end`, inclusive.
function enumerateDates(start, end) {
  const dates = [];
  for (let t = start.getTime(); t <= end.getTime(); t += MS_PER_DAY) {
    dates.push(new Date(t));
  }
  return dates;
}

function monthBounds(date) {
  return {
    from: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)),
    to: new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)),
  };
}

const PAID_LEAVE_INELIGIBLE_REASON = {
  PROBATION: 'probation',
  ALREADY_USED: 'already_used',
};

// One paid leave (status O) of their own per employee per calendar month,
// and only once past probation (joining date + 3 months, or earlier if HR
// ticked "Probation completed" — see utils/probation.js). Paid days HR
// awarded (paidLeaveAwarded) never count. The monthly
// limit is checked against both the month's actual AttendanceRecords
// (covers a paid leave applied directly by HR/admin, not just one that went
// through this request flow) and any pending/resolved leave-application
// request already targeting that month (so an employee can't queue up a
// second one before the first is decided). Only the month containing `date`
// is checked — a span that crosses a month boundary is not specially
// handled beyond that. Returns { eligible, reason } — reason is null when
// eligible.
async function paidLeaveEligibility(employeeId, date) {
  const employee = await employeeRepository.findById(employeeId);
  if (!employee || !isPastProbation(employee)) {
    return { eligible: false, reason: PAID_LEAVE_INELIGIBLE_REASON.PROBATION };
  }

  const { from, to } = monthBounds(date);
  const records = await attendanceRepository.listForEmployee(employeeId, { from, to });
  if (records.some((r) => r.status === ATTENDANCE_STATUS.PAID_LEAVE)) {
    return { eligible: false, reason: PAID_LEAVE_INELIGIBLE_REASON.ALREADY_USED };
  }

  const existingRequests = await attendanceRequestRepository.list({ employeeId });
  const alreadyApplied = existingRequests.some((r) => {
    if (r.requestedStatus !== ATTENDANCE_STATUS.PAID_LEAVE) return false;
    if (![ATTENDANCE_REQUEST_STATUS.PENDING, ATTENDANCE_REQUEST_STATUS.RESOLVED].includes(r.status)) return false;
    return r.date.getTime() >= from.getTime() && r.date.getTime() <= to.getTime();
  });
  if (alreadyApplied) return { eligible: false, reason: PAID_LEAVE_INELIGIBLE_REASON.ALREADY_USED };

  return { eligible: true, reason: null };
}

async function checkPaidLeaveEligibility(employeeId, dateStr) {
  const date = dateStr ? new Date(dateStr) : todayUTCMidnight();
  if (Number.isNaN(date.getTime())) throw ApiError.badRequest('Invalid date');
  return paidLeaveEligibility(employeeId, date);
}

// The calendar month containing `date`, tallied exactly the way payroll
// does (salaryCalculation.service.js): Late = Late-status days plus days
// flagged isLate; Short Leave = Short-Leave-status days plus early
// departures (an evening "Short Leave (2nd half)"), with the early
// departures also broken out on their own. `pending` counts leave
// applications for the same month that haven't been decided yet, so an
// approver can see what's already queued up.
async function computeMonthlyCounts(employeeId, date) {
  const { from, to } = monthBounds(date);
  const records = await attendanceRepository.listForEmployee(employeeId, { from, to });

  let late = 0;
  let shortLeave = 0;
  let earlyDeparture = 0;
  let halfDay = 0;
  for (const record of records) {
    if (record.status === ATTENDANCE_STATUS.LATE) late += 1;
    if (record.isLate) late += 1;
    if (record.status === ATTENDANCE_STATUS.SHORT_LEAVE) shortLeave += 1;
    if (record.earlyDeparture) {
      shortLeave += 1;
      earlyDeparture += 1;
    }
    if (record.status === ATTENDANCE_STATUS.HALF_DAY) halfDay += 1;
  }

  const employeeRequests = await attendanceRequestRepository.list({ employeeId });
  const pending = { late: 0, shortLeave: 0, halfDay: 0 };
  for (const r of employeeRequests) {
    if (r.status !== ATTENDANCE_REQUEST_STATUS.PENDING) continue;
    if (r.date.getTime() < from.getTime() || r.date.getTime() > to.getTime()) continue;
    if (r.requestedStatus === ATTENDANCE_STATUS.LATE) pending.late += 1;
    if (r.requestedStatus === ATTENDANCE_STATUS.SHORT_LEAVE || r.requestedEarlyDeparture) pending.shortLeave += 1;
    if (r.requestedStatus === ATTENDANCE_STATUS.HALF_DAY) pending.halfDay += 1;
  }

  return { late, shortLeave, earlyDeparture, halfDay, pending };
}

async function getMonthlyCounts(employeeId, dateStr) {
  const date = dateStr ? new Date(dateStr) : todayUTCMidnight();
  if (Number.isNaN(date.getTime())) throw ApiError.badRequest('Invalid date');
  return computeMonthlyCounts(employeeId, date);
}

// Attaches `monthlyCounts` (for the month of each request's start date) to
// every structured leave application in the list, so approvers see the
// employee's month-to-date tally right on the request. Free-text
// modification requests are left as-is. One attendance + request lookup per
// employee-month, however many of their requests are in the list.
async function withMonthlyCounts(requests) {
  const cache = new Map();
  return Promise.all(
    requests.map(async (request) => {
      const json = request.toObject ? request.toObject() : request;
      const isLeaveApplication =
        request.requestedStatus || request.requestedEarlyDeparture || request.requestedMultiDayLeave;
      const employeeId = request.employee?._id || request.employee;
      if (!isLeaveApplication || !employeeId) return json;

      const key = `${employeeId}-${request.date.getUTCFullYear()}-${request.date.getUTCMonth()}`;
      if (!cache.has(key)) cache.set(key, computeMonthlyCounts(employeeId, request.date));
      const counts = await cache.get(key);
      // The cached tally includes this request itself if it's pending —
      // take it back out so "already this month" never counts the ask
      // currently being reviewed.
      const pending = { ...counts.pending };
      if (request.status === ATTENDANCE_REQUEST_STATUS.PENDING) {
        if (request.requestedStatus === ATTENDANCE_STATUS.LATE) pending.late -= 1;
        if (request.requestedStatus === ATTENDANCE_STATUS.SHORT_LEAVE || request.requestedEarlyDeparture) {
          pending.shortLeave -= 1;
        }
        if (request.requestedStatus === ATTENDANCE_STATUS.HALF_DAY) pending.halfDay -= 1;
      }
      return { ...json, monthlyCounts: { ...counts, pending } };
    })
  );
}

// Which tier reviews a request first — leave applications and free-text
// modification requests alike. The teams are the Organisation chart's team
// boxes (orgTeams.service.js). The first step is the team's Content Manager
// — or, for a team with none who can act, whoever leads the team (the Team
// Leader). It is skipped straight to HR when the employee holds no box in any
// team, is themself a Content Manager (self-review makes no sense), or nobody
// above the team can act (so a request is never stuck). An employee on
// several teams can be approved from ANY of them. If the chart changes later,
// approvalRouting.service.js moves the request to match.
async function resolveApprovalStage(employeeId) {
  const cmIds = await orgTeams.firstStepReviewersFor(employeeId);
  if (cmIds.length === 0) return { stage: ATTENDANCE_REQUEST_APPROVAL_STAGE.HR, cmIds: [] };

  return { stage: ATTENDANCE_REQUEST_APPROVAL_STAGE.CONTENT_MANAGER, cmIds };
}

// Requests now go to HR (not admin) to review — HR is the day-to-day
// attendance handler; admin retains full unrestricted edit access separately
// and doesn't need to be paged for every request. A hard cutoff: once a date
// is more than 2 days old, an employee can no longer request a correction
// for it through this flow at all (must be handled outside the system).
//
// `requestedStatus`/`requestedEarlyDeparture`, when present, are what turns
// this into a structured "apply for leave" request (frontendall) instead of
// the free-text ask (frontendems) — and route it through
// resolveApprovalStage above. The two have opposite date directions: the
// free-text flow only ever corrects a day that's already happened, so a
// future date makes no sense there — but applying for leave *in advance* is
// the entire point of the structured flow, so future dates are only
// rejected for the free-text case (neither field set). Both still share the
// same 2-day backdating cutoff.
// What a request asks for, applied exactly as asked: the type is chosen by
// the employee when applying and nobody changes it afterwards. Unpaid Leave
// marks its working days Absent, so it shows ahead on their calendar. Each
// day is then checked against its scans once it is over: if they came in,
// the scans decide it (attendanceClassifier.service.js#checkRequestDay).
// Null for an old free-text request, which carries no type.
const isTyped = (request) => Boolean(request.requestedStatus || request.requestedEarlyDeparture || request.requestedMultiDayLeave);
function requestedUpdate(request) {
  if (request.requestedMultiDayLeave) return { status: ATTENDANCE_STATUS.ABSENT };
  const update = {};
  if (request.requestedStatus) update.status = request.requestedStatus;
  if (request.requestedEarlyDeparture) update.earlyDeparture = true;
  return Object.keys(update).length ? update : undefined;
}

// Days Unpaid Leave doesn't mark Absent: ones they worked after all, or
// already have as a Paid Off.
const KEPT_ON_UNPAID_LEAVE = [
  ATTENDANCE_STATUS.PRESENT,
  ATTENDANCE_STATUS.LATE,
  ATTENDANCE_STATUS.SHORT_LEAVE,
  ATTENDANCE_STATUS.HALF_DAY,
  ATTENDANCE_STATUS.WORK_FROM_HOME,
  ATTENDANCE_STATUS.PAID_LEAVE,
];

// One active request per person per day: another request (pending or
// approved) covering any of these days — rejected and revoked ones don't
// count. `statuses` narrows which count.
async function overlappingRequest(employeeId, from, to, { excludeId = null, statuses = [ATTENDANCE_REQUEST_STATUS.PENDING, ATTENDANCE_REQUEST_STATUS.RESOLVED] } = {}) {
  const filter = { employee: employeeId, status: { $in: statuses }, date: { $lte: to }, $or: [{ endDate: { $gte: from } }, { endDate: null, date: { $gte: from } }] };
  if (excludeId) filter._id = { $ne: excludeId };
  return AttendanceModificationRequest.findOne(filter).sort({ date: 1 });
}
const dayText = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// Whether applying `update` to a day would change anything on it.
function changesDay(update, existing) {
  if (update.status) return true;
  if (update.overtimeMinutes !== undefined && update.overtimeMinutes !== null && Number(update.overtimeMinutes) !== Number(existing?.overtimeMinutes || 0)) return true;
  if (update.isLate !== undefined && Boolean(update.isLate) !== Boolean(existing?.isLate)) return true;
  if (update.earlyDeparture !== undefined && Boolean(update.earlyDeparture) !== Boolean(existing?.earlyDeparture)) return true;
  return false;
}

// Sundays (and company holidays) take no attendance status — time worked
// on one is overtime only. Null when the span has a working day in it.
async function offDaysOnlyMessage(from, to) {
  const holidays = await holidayRepository.list({ from, to });
  const holidayKeys = new Set(holidays.filter((h) => h.type === 'holiday').map((h) => dateKey(h.date)));
  let anyHoliday = false;
  for (let t = from.getTime(); t <= to.getTime(); t += MS_PER_DAY) {
    const day = new Date(t);
    if (!isOffDay(day, holidayKeys)) return null;
    if (holidayKeys.has(dateKey(day))) anyHoliday = true;
  }
  return anyHoliday
    ? 'Sundays and company holidays can only have overtime — apply for overtime instead'
    : 'Sundays can only have overtime — apply for overtime instead';
}

async function createRequest(
  employeeId,
  { date, endDate, reason, requestedStatus, requestedEarlyDeparture, requestedHalfDayPeriod, requestedMultiDayLeave }
) {
  const employee = await employeeRepository.findById(employeeId);
  if (!employee) throw ApiError.notFound('Employee not found');

  const normalizedDate = new Date(date);
  if (Number.isNaN(normalizedDate.getTime())) throw ApiError.badRequest('Invalid date');

  // endDate only ever comes from the structured "apply for leave" flow — a
  // multi-day span, applied uniformly to every day on resolution (see
  // resolveRequest below). Missing/absent means a plain single-day request,
  // same as before this field existed.
  let normalizedEndDate = normalizedDate;
  if (endDate) {
    normalizedEndDate = new Date(endDate);
    if (Number.isNaN(normalizedEndDate.getTime())) throw ApiError.badRequest('Invalid end date');
    if (normalizedEndDate.getTime() < normalizedDate.getTime()) {
      throw ApiError.badRequest('End date cannot be before the start date');
    }
    const spanDays = (normalizedEndDate.getTime() - normalizedDate.getTime()) / MS_PER_DAY + 1;
    if (spanDays > MAX_LEAVE_SPAN_DAYS) {
      throw ApiError.badRequest(`Cannot apply for more than ${MAX_LEAVE_SPAN_DAYS} days at once`);
    }
  }

  // The employee says what the day should be — nobody picks it for them later.
  if (!isTyped({ requestedStatus, requestedEarlyDeparture, requestedMultiDayLeave })) {
    throw ApiError.badRequest('Choose what this day should be');
  }
  // A correction to Present is worded as a correction, not a leave.
  const isLeaveApplication = approvalRouting.isLeave({ requestedStatus, requestedEarlyDeparture, requestedMultiDayLeave });
  const offDaysOnly = await offDaysOnlyMessage(normalizedDate, normalizedEndDate);
  if (offDaysOnly) throw ApiError.badRequest(offDaysOnly);
  const today = todayUTCMidnight();
  if (!isLeaveApplication && normalizedDate.getTime() > today.getTime()) {
    throw ApiError.badRequest('A correction to Present is only for a day that has already happened');
  }
  const ageDays = (today.getTime() - normalizedDate.getTime()) / MS_PER_DAY;
  if (ageDays > REQUEST_SUBMISSION_CUTOFF_DAYS) {
    throw ApiError.badRequest('Cannot request a modification for a date more than 2 days old');
  }
  // One request per day: one already waiting or approved for any of these
  // days has to be rejected first.
  const clash = await overlappingRequest(employeeId, normalizedDate, normalizedEndDate);
  if (clash) {
    const span = clash.endDate && clash.endDate.getTime() !== clash.date.getTime() ? `${dayText(clash.date)} – ${dayText(clash.endDate)}` : dayText(clash.date);
    const state = clash.status === ATTENDANCE_REQUEST_STATUS.PENDING ? 'still waiting for a decision' : 'already approved';
    throw ApiError.conflict(`You already have a request for ${span} (${state}) — only one request per day`);
  }

  if (requestedStatus === ATTENDANCE_STATUS.PAID_LEAVE) {
    const { eligible, reason: ineligibleReason } = await paidLeaveEligibility(employeeId, normalizedDate);
    if (!eligible) {
      throw ApiError.conflict(
        ineligibleReason === PAID_LEAVE_INELIGIBLE_REASON.PROBATION
          ? 'Paid leave is available only once your probation period is completed'
          : 'Only one paid leave is allowed per month, and it has already been used or applied for this month'
      );
    }
  }

  const { stage, cmIds } = await resolveApprovalStage(employeeId);

  const request = await attendanceRequestRepository.create({
    employee: employeeId,
    date: normalizedDate,
    endDate: normalizedEndDate,
    reason,
    requestedStatus,
    requestedEarlyDeparture,
    requestedHalfDayPeriod: requestedStatus === ATTENDANCE_STATUS.HALF_DAY ? requestedHalfDayPeriod : undefined,
    requestedMultiDayLeave: Boolean(requestedMultiDayLeave),
    approvalStage: stage,
  });

  const employeeName = `${employee.firstName} ${employee.lastName || ''}`.trim();

  if (stage === ATTENDANCE_REQUEST_APPROVAL_STAGE.CONTENT_MANAGER) {
    const { employeeIds: reviewers, covering } = await orgTeams.firstStepRecipients(employeeId, cmIds);
    const cmUserIds = await notifyRecipients.resolveUserIdsForEmployees(reviewers);
    await notificationService.createForUsers(cmUserIds, {
      type: NOTIFICATION_TYPES.LEAVE_APPLICATION_PENDING_CM_REVIEW,
      title: isLeaveApplication ? 'Leave application needs your review' : 'Modification request needs your review',
      message:
        (isLeaveApplication
          ? `${employeeName} applied for leave starting ${date}: ${reason}`
          : `${employeeName} asked to correct their attendance on ${date}: ${reason}`) +
        (covering ? ` — ${covering.replace(/^Their/, 'their')} is on leave today, so you can approve it.` : ''),
      employee: employeeId,
    });
  } else {
    const hrUsers = await userRepository.findHr();
    await notificationService.createForUsers(
      hrUsers.map((u) => u._id),
      {
        type: NOTIFICATION_TYPES.ATTENDANCE_MODIFICATION_REQUESTED,
        title: isLeaveApplication ? 'Leave application needs HR review' : 'Attendance modification requested',
        message: isLeaveApplication
          ? `${employeeName} applied for leave starting ${date} (no content manager to review it first): ${reason}`
          : `${employeeName} requested a change to their attendance on ${date}: ${reason}`,
        employee: employeeId,
      }
    );
  }

  return request;
}

// An attendance request, with overtime worked on the same day if they added
// it — sent in one go, kept as two requests (each is decided on its own: the
// minutes can be changed by a reviewer, the day's status can't). The overtime
// is checked before anything is saved, so neither goes in alone.
async function createWithOvertime(user, { overtime, ...input }) {
  if (!overtime) return { request: await createRequest(user.employeeLink, input) };
  const overtimeService = require('./overtimeRequest.service');
  const ask = { date: input.date, minutes: overtime.minutes, reason: overtime.reason || input.reason };
  await overtimeService.checkApply(user, ask);
  const request = await createRequest(user.employeeLink, input);
  try {
    return { request, overtime: await overtimeService.apply(user, ask) };
  } catch (err) {
    // Only if the day's overtime was raised or decided in that instant: the
    // request stands, and they are told about the overtime.
    return { request, overtime: null, overtimeError: err.statusCode && err.statusCode < 500 ? err.message : 'The overtime could not be sent — apply for it again' };
  }
}

// Before any list is read, pending requests are put where the Organisation
// chart says they belong now (throttled — see approvalRouting.service.js).
const keepRouted = () => approvalRouting.rerouteAll().catch(() => {});

async function listRequests({ employeeId, status } = {}) {
  await keepRouted();
  const requests = await attendanceRequestRepository.list({ employeeId, status });
  return sameDay.withOvertime(await withMonthlyCounts(requests));
}

async function notifyCeosOfUnpaidLeave(request) {
  const employee = await employeeRepository.findById(request.employee);
  const employeeName = employee ? `${employee.firstName} ${employee.lastName || ''}`.trim() : 'An employee';
  const ceoUsers = await userRepository.findCeos();
  await notificationService.createForUsers(
    ceoUsers.map((u) => u._id),
    {
      type: NOTIFICATION_TYPES.LEAVE_APPLICATION_PENDING_CEO_REVIEW,
      title: 'Unpaid leave needs your approval',
      message: `${employeeName}'s unpaid leave application was approved by HR and now needs your final approval.`,
      employee: request.employee,
    }
  );
}

// Resolving is the actual correction — attendanceUpdate is optional
// (status/overtimeMinutes/isLate), applied to every day from request.date to
// request.endDate (inclusive — the same single day for a plain correction
// request, since endDate defaults to date) and tagged modifiedByRequest:
// true on each, which is what makes the calendar show "Modified by HR" on
// that day. HR's 2-day cutoff for direct marking
// (attendance.service.js#markAttendance) does not apply: the employee asked
// within their own 2-day window, and the request may then have waited on
// their content manager. Every day is checked before any is touched, so a
// failure partway through a multi-day span never leaves a partial edit.
//
// Before applying any change, each date's current AttendanceRecord (if any)
// is snapshotted onto the request as a {date, snapshot} array — this is the
// only thing that makes revokeRequest below able to undo this
// non-destructively later, one day at a time.
async function resolveRequest(id, resolvedByUserId, attendanceUpdate, actor) {
  const request = await attendanceRequestRepository.findById(id);
  if (!request) throw ApiError.notFound('Attendance modification request not found');
  if (request.status !== ATTENDANCE_REQUEST_STATUS.PENDING) {
    throw ApiError.conflict('This request has already been handled');
  }
  if (request.approvalStage === ATTENDANCE_REQUEST_APPROVAL_STAGE.CONTENT_MANAGER) {
    throw ApiError.conflict('This request is still awaiting content manager review');
  }
  await assertRouted(request);
  // Only one request per day — if another is already approved for any of
  // these days, this one can only be rejected.
  const approvedClash = await overlappingRequest(request.employee, request.date, request.endDate || request.date, { excludeId: request._id, statuses: [ATTENDANCE_REQUEST_STATUS.RESOLVED] });
  if (approvedClash) throw ApiError.conflict(`Another request for ${dayText(approvedClash.date)} is already approved — this one can only be rejected`);

  // Unpaid Leave goes CM -> HR -> CEO. HR's approval only forwards it, with
  // HR's chosen per-day change parked on the request; the CEO's approval is
  // what actually applies that change. The CEO or admin approving at the HR
  // stage finalizes it directly, since they'd be the final approver anyway.
  assertNotOwnRequest(actor, request);
  const canGiveFinalApproval = can(actor, ACCESS.ATTENDANCE_FINAL_APPROVAL);
  if (request.approvalStage === ATTENDANCE_REQUEST_APPROVAL_STAGE.CEO) {
    if (!canGiveFinalApproval) throw ApiError.forbidden('Only the CEO can give the final approval for unpaid leave');
    attendanceUpdate = request.pendingAttendanceUpdate || undefined;
  }

  // What was applied for is what's applied — whatever an approver sends.
  // (Only an old free-text request, with no type, still takes the approver's choice.)
  if (isTyped(request)) attendanceUpdate = requestedUpdate(request);

  // A Sunday (or holiday) takes overtime minutes only, never a status.
  if (attendanceUpdate?.status) {
    const offDaysOnly = await offDaysOnlyMessage(request.date, request.endDate || request.date);
    if (offDaysOnly) throw ApiError.badRequest(offDaysOnly.replace('apply for overtime instead', 'enter the minutes worked as overtime instead of a status'));
  }

  // An early departure already counts as one short leave — marking the day
  // Short Leave as well would count it twice.
  if (request.requestedEarlyDeparture && attendanceUpdate?.status === ATTENDANCE_STATUS.SHORT_LEAVE) {
    throw ApiError.badRequest("An early departure already counts as a short leave — don't also mark the day Short Leave");
  }

  // Approving as Paid Leave makes it the employee's own paid leave — one a
  // month, after probation. Extra paid days are awarded from the calendar.
  if (attendanceUpdate?.status === ATTENDANCE_STATUS.PAID_LEAVE) {
    const employee = await employeeRepository.findById(request.employee);
    await attendanceService.assertPaidOffAllowed(employee, enumerateDates(request.date, request.endDate || request.date));
  }

  // HR's 2-day limit is for changing old attendance directly. Approving an
  // employee's own request — made within its window, then waiting on the
  // content manager — is not held to it.
  if (request.approvalStage !== ATTENDANCE_REQUEST_APPROVAL_STAGE.CEO && request.requestedMultiDayLeave && !canGiveFinalApproval) {
    for (const date of enumerateDates(request.date, request.endDate || request.date)) {
      // eslint-disable-next-line no-await-in-loop
      await attendanceService.assertStatusForOvertime(request.employee, date, attendanceUpdate);
    }
    const forwarded = await attendanceRequestRepository.advanceToCeoStage(id, resolvedByUserId, attendanceUpdate || null, asHr(actor));
    await notifyCeosOfUnpaidLeave(request);
    await tellApplicant(
      request,
      NOTIFICATION_TYPES.ATTENDANCE_REQUEST_FORWARDED,
      'Unpaid leave approved by HR',
      `Your unpaid leave for ${spanOf(request)} was approved by HR and now needs the CEO's final approval.`
    );
    return forwarded;
  }

  const hasChange =
    attendanceUpdate &&
    (attendanceUpdate.status ||
      attendanceUpdate.overtimeMinutes !== undefined ||
      attendanceUpdate.isLate !== undefined ||
      attendanceUpdate.earlyDeparture !== undefined);

  let previousRecordSnapshot = null;
  if (hasChange) {
    const dates = enumerateDates(request.date, request.endDate || request.date);
    for (const date of dates) {
      // eslint-disable-next-line no-await-in-loop
      await attendanceService.assertStatusForOvertime(request.employee, date, attendanceUpdate);
    }

    // A leave never lands on a Sunday or a company holiday — those keep
    // what they have (Holiday, or nothing). Overtime worked on one still counts.
    const holidays = await holidayRepository.list({ from: dates[0], to: dates[dates.length - 1] });
    const holidayKeys = new Set(holidays.filter((h) => h.type === 'holiday').map((h) => dateKey(h.date)));
    previousRecordSnapshot = [];
    for (const date of dates) {
      const offDay = isOffDay(date, holidayKeys);
      if (offDay && !attendanceUpdate.overtimeMinutes) continue;
      // eslint-disable-next-line no-await-in-loop
      const existing = await attendanceRepository.findForDate(request.employee, date);
      if (request.requestedMultiDayLeave && KEPT_ON_UNPAID_LEAVE.includes(existing?.status)) continue;
      // An approved early departure on a day with no status yet (approved
      // ahead of the day) is a day at work, leaving early — Present. The
      // scans never fill in a day an approval has set, so leaving it blank
      // would make it an unpaid day.
      const dayUpdate =
        request.requestedEarlyDeparture && !attendanceUpdate.status && !existing?.status
          ? { ...attendanceUpdate, status: ATTENDANCE_STATUS.PRESENT }
          : attendanceUpdate;
      // An approval that changes nothing on this day (no status, no overtime,
      // flags as they already are) leaves the day alone — it stays the
      // biometric's: marked from the scans if they come, Absent if not.
      // Otherwise "No change" would still lock the day as a blank record.
      if (!changesDay(offDay ? { overtimeMinutes: attendanceUpdate.overtimeMinutes } : dayUpdate, existing)) continue;
      previousRecordSnapshot.push({
        date,
        snapshot: existing
          ? {
              status: existing.status,
              overtimeMinutes: existing.overtimeMinutes,
              isLate: existing.isLate,
              earlyDeparture: existing.earlyDeparture,
              notes: existing.notes,
            }
          : null,
      });
      // eslint-disable-next-line no-await-in-loop
      await attendanceRepository.upsertForDate(
        request.employee,
        date,
        {
          ...(offDay ? { overtimeMinutes: attendanceUpdate.overtimeMinutes } : dayUpdate),
          markedBy: actor?.id,
          markedAs: canGiveFinalApproval ? asFinal(actor) : asHr(actor),
        },
        false,
        false,
        true
      );
    }
  }

  const resolved = await attendanceRequestRepository.resolve(id, resolvedByUserId, {
    attendanceWasModified: Boolean(previousRecordSnapshot?.length),
    previousRecordSnapshot,
    resolvedAs: canGiveFinalApproval ? asFinal(actor) : asHr(actor),
  });
  const by = request.approvalStage === ATTENDANCE_REQUEST_APPROVAL_STAGE.CEO ? 'the CEO' : 'HR';
  await tellApplicant(
    request,
    NOTIFICATION_TYPES.ATTENDANCE_REQUEST_DECIDED,
    `Your ${kindOf(request)} was approved`,
    `Your ${kindOf(request)} for ${spanOf(request)} was approved by ${by}.`
  );
  // Days already over are checked against their scans now; the rest at the
  // end of each day. Required lazily, as in revokeRequest.
  if (previousRecordSnapshot?.length) {
    await require('./attendanceClassifier.service').checkRequestDays(request.employee, previousRecordSnapshot.map((s) => s.date));
  }
  return resolved;
}

// May this person take the first step (the content manager's) of
// `applicantEmployeeId`'s request — their content manager, or anyone above
// them in the Organisation chart (orgTeams.service.js#canReviewFirstStep), so
// a request never waits on a content manager who is away. Backs the
// route-level access check on cm-approve/reject.
function canReviewFirstStep(applicantEmployeeId, actor) {
  return orgTeams.canReviewFirstStep(applicantEmployeeId, actor);
}

// Advances a request out of the Content Manager stage — the request stays
// 'pending' throughout (it's still awaiting a decision, just from a
// different tier now), and this is the only thing that changes. HR is
// notified fresh here, exactly the same notification the flat single-tier
// flow already sends, just deferred until now instead of firing at
// submission time.
async function approveAtContentManagerStage(id, actingUserId, actor) {
  const request = await attendanceRequestRepository.findById(id);
  if (!request) throw ApiError.notFound('Attendance modification request not found');
  if (actor) assertNotOwnRequest(actor, request);
  if (request.status !== ATTENDANCE_REQUEST_STATUS.PENDING) {
    throw ApiError.conflict('This request has already been handled');
  }
  if (request.approvalStage !== ATTENDANCE_REQUEST_APPROVAL_STAGE.CONTENT_MANAGER) {
    throw ApiError.conflict('This request is not awaiting content manager review');
  }
  const approvedClash = await overlappingRequest(request.employee, request.date, request.endDate || request.date, { excludeId: request._id, statuses: [ATTENDANCE_REQUEST_STATUS.RESOLVED] });
  if (approvedClash) throw ApiError.conflict(`Another request for ${dayText(approvedClash.date)} is already approved — this one can only be rejected`);
  if (!actor || !(await canReviewFirstStep(request.employee, actor))) {
    throw ApiError.forbidden("Only this person's content manager, or someone above them in the organisation chart, can approve this step");
  }
  const by = await orgTeams.firstStepActorLabel(request.employee, actor);

  const updated = await attendanceRequestRepository.advanceToHrStage(id, actingUserId);

  const employee = await employeeRepository.findById(request.employee);
  const employeeName = employee ? `${employee.firstName} ${employee.lastName || ''}`.trim() : 'An employee';
  const hrUsers = await userRepository.findHr();
  await notificationService.createForUsers(
    hrUsers.map((u) => u._id),
    {
      type: NOTIFICATION_TYPES.ATTENDANCE_MODIFICATION_REQUESTED,
      title: approvalRouting.isLeave(request) ? 'Leave application needs HR review' : 'Modification request needs HR review',
      message: `${employeeName}'s ${kindOf(request)} for ${spanOf(request)} was approved by ${by.their} and now needs HR review.`,
      employee: request.employee,
    }
  );
  await tellApplicant(
    request,
    NOTIFICATION_TYPES.ATTENDANCE_REQUEST_FORWARDED,
    `Approved by ${by.your}`,
    `Your ${kindOf(request)} for ${spanOf(request)} was approved by ${by.your} and is now with HR.`
  );

  return updated;
}

// Every request at the first step that this person may take — their teams'
// as a content manager, and everyone's below them in the Organisation chart
// (all of them for admin and the CEO). The dashboard's "pending my review"
// queue. [] for anyone with nobody below them, rather than an error.
async function listPendingForContentManager(actor) {
  await keepRouted();
  const { all, employeeIds } = await orgTeams.firstStepReviewees(actor);
  if (!all && employeeIds.length === 0) return [];
  const requests = (
    await attendanceRequestRepository.list({
      status: ATTENDANCE_REQUEST_STATUS.PENDING,
      approvalStage: ATTENDANCE_REQUEST_APPROVAL_STAGE.CONTENT_MANAGER,
      ...(all ? {} : { employeeIds }),
    })
  ).filter((r) => !isSelf(actor, r.employee?._id || r.employee));
  return sameDay.withOvertime(await withMonthlyCounts(requests));
}

// A request denied outright — no AttendanceRecord is ever touched, so there
// is nothing for revokeRequest to act on later (it only accepts requests
// currently in the 'resolved' state).
async function rejectRequest(id, resolvedByUserId, reason, actor) {
  const request = await attendanceRequestRepository.findById(id);
  if (!request) throw ApiError.notFound('Attendance modification request not found');
  if (request.status !== ATTENDANCE_REQUEST_STATUS.PENDING) {
    throw ApiError.conflict('This request has already been handled');
  }
  assertNotOwnRequest(actor, request);
  const isFinal = can(actor, ACCESS.ATTENDANCE_FINAL_APPROVAL);
  const stage = request.approvalStage;
  // Each step is decided by whoever it is with: the content manager first —
  // HR can't turn a request down before the content manager has seen it.
  let firstStepBy = null;
  if (stage === ATTENDANCE_REQUEST_APPROVAL_STAGE.CONTENT_MANAGER) {
    if (!(await canReviewFirstStep(request.employee, actor))) {
      throw ApiError.forbidden("This is still with the employee's content manager");
    }
    firstStepBy = await orgTeams.firstStepActorLabel(request.employee, actor);
  } else if (stage === ATTENDANCE_REQUEST_APPROVAL_STAGE.CEO) {
    if (!isFinal) throw ApiError.forbidden('This request is awaiting the CEO');
  } else {
    await assertRouted(request);
  }
  const rejectedAs =
    stage === ATTENDANCE_REQUEST_APPROVAL_STAGE.CEO ? asFinal(actor) : stage === ATTENDANCE_REQUEST_APPROVAL_STAGE.HR ? asHr(actor) : null;
  const rejected = await attendanceRequestRepository.reject(id, resolvedByUserId, reason, rejectedAs);
  const by = firstStepBy ? firstStepBy.your : stage === ATTENDANCE_REQUEST_APPROVAL_STAGE.CEO ? 'the CEO' : 'HR';
  await tellApplicant(
    request,
    NOTIFICATION_TYPES.ATTENDANCE_REQUEST_DECIDED,
    `Your ${kindOf(request)} was not approved`,
    `Your ${kindOf(request)} for ${spanOf(request)} was not approved by ${by}.${reason ? ` Reason: ${reason}` : ''}`
  );
  return rejected;
}

// Closes a pending request that duplicates an already-approved one for the
// same day(s) — rejected by the system (no person's name on it), with the
// reason, and the employee is told.
async function closeAsDuplicate(id, reason) {
  const request = await attendanceRequestRepository.findById(id);
  if (!request || request.status !== ATTENDANCE_REQUEST_STATUS.PENDING) return null;
  const closed = await attendanceRequestRepository.reject(id, null, reason, 'system');
  await tellApplicant(request, NOTIFICATION_TYPES.ATTENDANCE_REQUEST_DECIDED, `Your ${kindOf(request)} was not approved`, `Your ${kindOf(request)} for ${spanOf(request)} was closed: ${reason}`);
  return closed;
}

// previousRecordSnapshot is an array of {date, snapshot} for any request
// resolved after multi-day support was added — but requests resolved before
// that (already sitting in the database as 'resolved', not yet revoked)
// stored a single snapshot object tied to request.date. Normalizing here
// keeps revoke working for both without a migration.
function snapshotEntries(request) {
  if (Array.isArray(request.previousRecordSnapshot)) return request.previousRecordSnapshot;
  return [{ date: request.date, snapshot: request.previousRecordSnapshot }];
}

// `before` is the day just before it was restored: only the approved minutes
// as they stood then are kept — not ones a person has since changed by hand.
async function keepApprovedOvertime(employeeId, date, before, record) {
  const approved = await OvertimeRequest.findOne({ employee: employeeId, date, status: OVERTIME_REQUEST_STATUS.APPROVED }).lean();
  if (!approved || !record || (before?.overtimeMinutes || 0) !== approved.approvedMinutes) return;
  if (!record.status) {
    const holidays = await holidayRepository.list({ from: date, to: date });
    if (!isOffDay(date, new Set(holidays.filter((h) => h.type === 'holiday').map((h) => dateKey(h.date))))) return;
  }
  await AttendanceRecord.updateOne({ _id: record._id }, { $set: { overtimeMinutes: approved.approvedMinutes } });
}

// Undoes an approval non-destructively: restores each day's AttendanceRecord
// to exactly the snapshot captured at resolution time (or, if that snapshot
// was null, brings the record back to that same unmarked shell) — never
// deletes the AttendanceRecord or the request document itself. Only valid
// from 'resolved', so a rejected or already-revoked request can't be
// revoked again.
async function revokeRequest(id, revokedByUserId, actor) {
  const request = await attendanceRequestRepository.findById(id);
  if (!request) throw ApiError.notFound('Attendance modification request not found');
  assertNotOwnRequest(actor, request);
  if (request.status !== ATTENDANCE_REQUEST_STATUS.RESOLVED) {
    throw ApiError.conflict('Only an approved request can be revoked');
  }
  if (request.attendanceWasModified) {
    const entries = snapshotEntries(request);
    for (const { date } of entries) {
      attendanceService.assertCanEditAttendanceDate(actor, date);
    }
    // Required lazily: the classifier is a big module with its own graph.
    const classifier = require('./attendanceClassifier.service');
    const today = todayUTCMidnight();
    for (const { date, snapshot } of entries) {
      // A day a holiday has since taken over keeps its Holiday — the leave
      // is only dropped from what would come back if the holiday is removed.
      // eslint-disable-next-line no-await-in-loop
      const current = await attendanceRepository.findForDate(request.employee, date);
      if (current?.beforeHoliday?.modifiedByRequest) {
        // eslint-disable-next-line no-await-in-loop
        await AttendanceRecord.updateOne({ _id: current._id }, { $unset: { beforeHoliday: '' } });
        continue;
      }
      // eslint-disable-next-line no-await-in-loop
      const restored = await attendanceRepository.applySnapshot(request.employee, date, snapshot);
      // Overtime HR approved for the day is a decision of its own — undoing
      // this one doesn't take it away. (A working day left with no status
      // carries none until it has one again.)
      // eslint-disable-next-line no-await-in-loop
      await keepApprovedOvertime(request.employee, new Date(date), current, restored);
      // A day that had no record before goes back to the biometric: a past
      // day is worked out from its scans now (a holiday becomes Holiday);
      // today and later days are marked by the scans as usual.
      // eslint-disable-next-line no-await-in-loop
      if (!snapshot && new Date(date).getTime() < today.getTime()) await classifier.settleDay(String(request.employee), new Date(date));
    }
  }
  return attendanceRequestRepository.revoke(id, revokedByUserId, can(actor, ACCESS.ATTENDANCE_FINAL_APPROVAL) ? asFinal(actor) : asHr(actor));
}

// Self-only — verified against the request's own employee, not trusted from
// the client, same reasoning as every other self-scoped endpoint.
async function acknowledgeRequest(id, employeeId) {
  const request = await attendanceRequestRepository.findById(id);
  if (!request) throw ApiError.notFound('Attendance modification request not found');
  if (request.employee.toString() !== employeeId) throw ApiError.forbidden();
  return attendanceRequestRepository.markSeen(id);
}

// Self-only, and only once it has been decided (approved, denied or
// revoked) — takes it off the employee's dashboard card, nothing else.
async function acknowledgeOnDashboard(id, employeeId) {
  const request = await attendanceRequestRepository.findById(id);
  if (!request) throw ApiError.notFound('Attendance modification request not found');
  if (request.employee.toString() !== employeeId) throw ApiError.forbidden();
  if (request.status === ATTENDANCE_REQUEST_STATUS.PENDING) {
    throw ApiError.conflict('This application has not been decided yet');
  }
  if (request.dashboardAcknowledgedAt) return request;
  return attendanceRequestRepository.acknowledgeOnDashboard(id);
}

async function listUnseenForEmployee(employeeId) {
  return attendanceRequestRepository.listUnseenForEmployee(employeeId);
}

module.exports = {
  createRequest,
  createWithOvertime,
  listRequests,
  resolveRequest,
  rejectRequest,
  revokeRequest,
  acknowledgeRequest,
  acknowledgeOnDashboard,
  listUnseenForEmployee,
  checkPaidLeaveEligibility,
  getMonthlyCounts,
  canReviewFirstStep,
  approveAtContentManagerStage,
  listPendingForContentManager,
  closeAsDuplicate,
};

const { z } = require('zod');
const {
  ATTENDANCE_STATUS,
  ATTENDANCE_REQUEST_STATUS,
  LEAVE_APPLICATION_STATUSES,
  ATTENDANCE_REQUEST_HALF_DAY_PERIOD,
} = require('../config/constants');

const idParam = { params: z.object({ id: z.string().min(1) }) };
const dateStringSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

// Only Work From Home may span multiple days — Short Leave, Late, Half Day
// and a plain Paid Leave are each a single-day ask, and Early Departure
// (independent of requestedStatus) is as well. Checked here rather than
// left to the service so a mismatched endDate is rejected before any
// eligibility/routing logic runs.
const SINGLE_DAY_ONLY_STATUSES = ['SL', 'L', 'H', 'O'];

const create = {
  body: z
    .object({
      date: dateStringSchema,
      // Inclusive end of a multi-day span — only ever sent by the structured
      // "apply for leave" flow (frontendall); the free-text flow omits it, and
      // the service treats a missing endDate as a single-day request (endDate
      // === date).
      endDate: dateStringSchema.optional(),
      reason: z.string().min(1, 'Please describe what needs to change'),
      // Only ever sent by the structured "apply for leave" flow — the
      // free-text flow omits it entirely. Mutually exclusive with
      // requestedEarlyDeparture in practice (the frontend Type dropdown only
      // ever sends one), but nothing here enforces that — both being present
      // is harmless, requestedStatus just also gets stored alongside the flag.
      // 'P' only from the correction form (a day that has happened) — see createRequest.
      requestedStatus: z.enum([...LEAVE_APPLICATION_STATUSES, 'P']).optional(),
      requestedEarlyDeparture: z.boolean().optional(),
      // The "Multiple Days" type — a general, uncapped multi-day leave
      // request with no specific requestedStatus. See
      // AttendanceModificationRequest.js.
      requestedMultiDayLeave: z.boolean().optional(),
      // Required only when requestedStatus is 'H' — see below.
      requestedHalfDayPeriod: z.enum(Object.values(ATTENDANCE_REQUEST_HALF_DAY_PERIOD)).optional(),
      // Overtime worked on the same day, sent in one go — it becomes its own
      // overtime request. `reason` falls back to the request's own.
      overtime: z
        .object({
          minutes: z.coerce.number().int('Whole minutes only').min(1, 'Enter the overtime minutes').max(1440),
          reason: z.string().trim().max(1000).optional(),
        })
        .optional(),
    })
    .refine((body) => !body.overtime || !body.endDate || body.endDate === body.date, {
      message: 'Overtime can only be added for a single day',
      path: ['overtime'],
    })
    .refine((body) => !body.overtime || (!body.requestedMultiDayLeave && body.requestedStatus !== 'O'), {
      message: "A day off can't also have overtime",
      path: ['overtime'],
    })
    .refine((body) => body.requestedStatus !== 'H' || Boolean(body.requestedHalfDayPeriod), {
      message: 'Choose which half of the day',
      path: ['requestedHalfDayPeriod'],
    })
    .refine(
      (body) =>
        !SINGLE_DAY_ONLY_STATUSES.includes(body.requestedStatus) || !body.endDate || body.endDate === body.date,
      { message: 'This leave type can only be applied for a single day', path: ['endDate'] }
    )
    .refine(
      (body) =>
        body.requestedStatus === 'W' ||
        body.requestedMultiDayLeave ||
        !body.requestedEarlyDeparture ||
        !body.endDate ||
        body.endDate === body.date,
      { message: 'Early departure can only be applied for a single day', path: ['endDate'] }
    ),
};

const cmApprove = { params: idParam.params };

const list = {
  query: z.object({
    status: z.enum(Object.values(ATTENDANCE_REQUEST_STATUS)).optional(),
    // 'true' = only the caller's own, even when they could see everyone's.
    mine: z.enum(['true', 'false']).optional(),
  }),
};

const paidLeaveEligibility = {
  query: z.object({
    date: dateStringSchema.optional(),
  }),
};

const monthlyCounts = paidLeaveEligibility;

const resolve = {
  params: idParam.params,
  body: z.object({
    status: z.enum(Object.values(ATTENDANCE_STATUS)).optional(),
    overtimeMinutes: z.coerce.number().min(0).optional(),
    isLate: z.coerce.boolean().optional(),
    earlyDeparture: z.coerce.boolean().optional(),
  }),
};

const reject = {
  params: idParam.params,
  body: z.object({
    reason: z.string().optional(),
  }),
};

const revoke = {
  params: idParam.params,
};

const acknowledge = {
  params: idParam.params,
};

module.exports = { create, list, resolve, reject, revoke, acknowledge, paidLeaveEligibility, monthlyCounts, cmApprove };

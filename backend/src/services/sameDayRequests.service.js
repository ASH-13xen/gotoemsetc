const OvertimeRequest = require('../models/OvertimeRequest');
const AttendanceModificationRequest = require('../models/AttendanceModificationRequest');
const devicePunchRepository = require('../repositories/devicePunch.repository');
const { istDateKey, istInstant } = require('../utils/istDate');
const { ATTENDANCE_REQUEST_STATUS } = require('../config/constants');

// A person can ask for a day's attendance (a correction or leave) and for
// overtime on the same day. They stay two requests, each decided on its own
// — this finds one from the other, so whoever decides either sees both.

const idOf = (x) => String(x?._id || x);
const dayOf = (d) => new Date(d).toISOString().slice(0, 10);
const keyOf = (employee, date) => `${idOf(employee)}:${dayOf(date)}`;
const isOneDay = (r) => !r.endDate || dayOf(r.endDate) === dayOf(r.date);

const among = (list) => ({
  employee: { $in: [...new Set(list.map((r) => idOf(r.employee)))] },
  date: { $in: [...new Set(list.map((r) => dayOf(r.date)))].map((d) => new Date(`${d}T00:00:00.000Z`)) },
});

// Attendance requests, each with the overtime asked for on its day (single
// days only — overtime belongs to one day).
async function withOvertime(requests) {
  const oneDay = requests.filter((r) => r.employee && isOneDay(r));
  if (oneDay.length === 0) return requests;
  const list = await OvertimeRequest.find(among(oneDay))
    .select('employee date status stage biometricMinutes appliedMinutes cmMinutes approvedMinutes')
    .lean();
  const byDay = new Map(list.map((o) => [keyOf(o.employee, o.date), o]));
  return requests.map((r) => {
    const o = r.employee && isOneDay(r) ? byDay.get(keyOf(r.employee, r.date)) : null;
    if (!o) return r;
    return {
      ...r,
      overtime: { _id: idOf(o._id), status: o.status, stage: o.stage, minutes: o.approvedMinutes ?? o.cmMinutes ?? o.appliedMinutes ?? o.biometricMinutes ?? 0 },
    };
  });
}

// Overtime requests, each with the attendance request for the same day — the
// one still being decided, else the one that was approved.
async function withDayRequest(overtimes) {
  const list = overtimes.filter((o) => o.employee);
  if (list.length === 0) return overtimes;
  const found = await AttendanceModificationRequest.find({
    ...among(list),
    status: { $in: [ATTENDANCE_REQUEST_STATUS.PENDING, ATTENDANCE_REQUEST_STATUS.RESOLVED] },
  })
    .select('employee date endDate status approvalStage requestedStatus requestedHalfDayPeriod requestedEarlyDeparture requestedMultiDayLeave')
    .lean();
  const byDay = new Map();
  for (const r of found.filter(isOneDay)) {
    const key = keyOf(r.employee, r.date);
    if (!byDay.has(key) || r.status === ATTENDANCE_REQUEST_STATUS.PENDING) byDay.set(key, r);
  }
  return overtimes.map((o) => {
    const r = o.employee ? byDay.get(keyOf(o.employee, o.date)) : null;
    if (!r) return o;
    const { employee, date, endDate, ...rest } = r;
    return { ...o, dayRequest: { ...rest, _id: idOf(r._id) } };
  });
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const istDayStartOf = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return istInstant(y, m, d);
};

// Overtime requests, each with every scan the device took that day (IST),
// oldest first — so whoever decides it can see there was one scan, or none.
// Nothing is worked out from them here; overtime off-site has no scans.
async function withScans(overtimes) {
  const list = overtimes.filter((o) => o.employee);
  if (list.length === 0) return overtimes;
  const days = new Map();
  for (const o of list) {
    const key = dayOf(o.date);
    if (!days.has(key)) days.set(key, new Set());
    days.get(key).add(idOf(o.employee));
  }
  const punches = await devicePunchRepository.listForDays(
    [...days].map(([key, ids]) => {
      const start = istDayStartOf(key);
      return { employeeIds: [...ids], start, end: new Date(start.getTime() + MS_PER_DAY) };
    })
  );
  const byDay = new Map();
  for (const p of punches) {
    const key = `${idOf(p.employee)}:${istDateKey(p.timestamp)}`;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(p.timestamp);
  }
  return overtimes.map((o) => (o.employee ? { ...o, scans: byDay.get(keyOf(o.employee, o.date)) || [] } : o));
}

// The attendance request still being decided for one day, if there is one.
function pendingFor(employeeId, date) {
  return AttendanceModificationRequest.findOne({
    employee: employeeId,
    status: ATTENDANCE_REQUEST_STATUS.PENDING,
    date: { $lte: date },
    $or: [{ endDate: { $gte: date } }, { endDate: null, date }],
  }).lean();
}

module.exports = { withOvertime, withDayRequest, withScans, pendingFor };

const DevicePunch = require('../models/DevicePunch');

function create(data) {
  return DevicePunch.create(data);
}

function listRecent({ limit = 100, employeeId, from, to } = {}) {
  const query = {};
  if (employeeId) query.employee = employeeId;
  if (from || to) {
    query.timestamp = {};
    if (from) query.timestamp.$gte = from;
    if (to) query.timestamp.$lte = to;
  }
  return DevicePunch.find(query)
    .sort({ timestamp: -1 })
    .limit(limit)
    .populate('employee', 'firstName lastName employeeCode designation workingHoursStart workingHoursEnd');
}

// Every scan for one employee on one calendar day, oldest first — this is
// what the classifier treats as "arrival" (first) and "departure" (last).
function listForEmployeeOnDay(employeeId, dayStart, dayEnd) {
  return DevicePunch.find({
    employee: employeeId,
    timestamp: { $gte: dayStart, $lte: dayEnd },
  }).sort({ timestamp: 1 });
}

// Same as above, batched across many employees at once (one query instead
// of one per row) — backs the daily attendance report's "time of
// biometric" column. See attendanceWarning.service.js#computeDailyReport.
function listForEmployeesOnDay(employeeIds, dayStart, dayEnd) {
  return DevicePunch.find({
    employee: { $in: employeeIds },
    timestamp: { $gte: dayStart, $lte: dayEnd },
  }).sort({ timestamp: 1 });
}

// Scans for several days at once, each day with its own people — one query.
// `end` is the start of the next day, so it is left out.
function listForDays(days) {
  if (days.length === 0) return Promise.resolve([]);
  return DevicePunch.find({
    $or: days.map(({ employeeIds, start, end }) => ({ timestamp: { $gte: start, $lt: end }, employee: { $in: employeeIds } })),
  })
    .select('employee timestamp')
    .sort({ timestamp: 1 })
    .lean();
}

module.exports = { create, listRecent, listForEmployeeOnDay, listForEmployeesOnDay, listForDays };

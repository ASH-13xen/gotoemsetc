const OrgNode = require('../models/OrgNode');
const Employee = require('../models/Employee');
const { EMPLOYEE_STATUS } = require('../config/constants');
const accessService = require('./access.service');

// ---------------------------------------------------------------------------
// A Team Leader or Content Manager sees the attendance of everyone below
// their box in the Organisation chart — the calendar, the month's totals and
// the day's scans, nothing else of their record. "Below" = anyone holding a
// box anywhere under a Team Lead post (grantsRole team_lead) or a Content
// Manager box that they hold. Holding a Social Media Manager box gives no one.
// Worked out from the chart on every check (cached 30 s with the rest of
// access — see access.service.js#orgMap).
// ---------------------------------------------------------------------------

const idOf = (v) => (v?._id ?? v)?.toString();

// Employee ids whose attendance this person may see (themself not included).
async function teamOf(user) {
  if (!user?.employeeLink) return [];
  const { attendanceTeams } = await accessService.orgMap();
  return [...(attendanceTeams.get(idOf(user.employeeLink)) || [])];
}

async function canSee(user, employeeId) {
  if (!employeeId) return false;
  return (await teamOf(user)).includes(idOf(employeeId));
}

// The people for the "My team" list: name and the boxes they hold under this
// person — no other detail of their record.
async function people(user) {
  const ids = await teamOf(user);
  if (!ids.length) return [];
  const { attendanceBoxes } = await accessService.orgMap();
  const boxIds = [...(attendanceBoxes.get(idOf(user.employeeLink)) || [])];
  const [employees, boxes] = await Promise.all([
    Employee.find({ _id: { $in: ids }, status: EMPLOYEE_STATUS.ACTIVE, isDeleted: { $ne: true } })
      .select('firstName lastName')
      .sort({ firstName: 1, lastName: 1 })
      .lean(),
    OrgNode.find({ _id: { $in: boxIds } }).select('title assignees').lean(),
  ]);
  return employees.map((e) => ({
    _id: idOf(e._id),
    firstName: e.firstName,
    lastName: e.lastName || '',
    posts: [...new Set(boxes.filter((b) => b.assignees.some((a) => idOf(a) === idOf(e._id))).map((b) => b.title))],
  }));
}

module.exports = { teamOf, canSee, people };

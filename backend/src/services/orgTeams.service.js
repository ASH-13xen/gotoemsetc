const OrgNode = require('../models/OrgNode');
const Employee = require('../models/Employee');
const User = require('../models/User');
const AttendanceRecord = require('../models/AttendanceRecord');
const { ORG_NODE_KIND, TEAM_MEMBER_ROLE, EMPLOYEE_STATUS, USER_ROLES, ATTENDANCE_STATUS } = require('../config/constants');
const { hasRole } = require('../utils/roles');

// Who is on which team, read straight from the Organisation chart: someone
// is on a team when they hold one of the role boxes inside that team's box
// (Content Manager, Social Media Manager, Videographer, …, at any depth), and
// that team's content managers are whoever holds a Content Manager box
// there. Leave applications and overtime go to these content managers first
// — or, for a team with no content manager, to whoever leads the team (the
// Team Leader) — and anyone in no team box goes straight to HR. The old Task
// Management team lists are not consulted.

const idOf = (value) => (value ? String(value._id || value) : null);

// Every team box with its members and content managers. A role box can sit
// directly under its team or deeper (Content Manager → SMM → Videographer),
// so each one is traced up to its team.
async function allTeams() {
  const nodes = await OrgNode.find({ kind: { $in: [ORG_NODE_KIND.TEAM, ORG_NODE_KIND.TEAM_ROLE] } })
    .select('kind parent teamRole assignees')
    .lean();
  const byId = new Map(nodes.map((n) => [idOf(n._id), n]));
  const teamOf = (box) => {
    let current = byId.get(idOf(box.parent));
    while (current && current.kind === ORG_NODE_KIND.TEAM_ROLE) current = byId.get(idOf(current.parent));
    return current?.kind === ORG_NODE_KIND.TEAM ? idOf(current._id) : null;
  };
  const roleBoxes = nodes.filter((n) => n.kind === ORG_NODE_KIND.TEAM_ROLE);
  const teams = new Map();
  for (const box of roleBoxes) {
    const teamId = teamOf(box);
    if (!teamId) continue;
    if (!teams.has(teamId)) teams.set(teamId, { id: teamId, members: new Set(), contentManagers: new Set() });
    const team = teams.get(teamId);
    for (const employeeId of (box.assignees || []).map(idOf)) {
      team.members.add(employeeId);
      if (box.teamRole === TEAM_MEMBER_ROLE.CONTENT_MANAGER) team.contentManagers.add(employeeId);
    }
  }
  return [...teams.values()];
}

// The teams this employee is on.
async function teamsOf(employeeId) {
  const id = idOf(employeeId);
  return (await allTeams()).filter((t) => t.members.has(id));
}

// Of these employees, the ones who can actually act: still active, with an
// active login. Someone who has left (or has no login) never holds up a
// request — it moves on to HR instead.
async function ableToAct(employeeIds) {
  if (!employeeIds.length) return [];
  const [employees, users] = await Promise.all([
    Employee.find({ _id: { $in: employeeIds }, status: EMPLOYEE_STATUS.ACTIVE, isDeleted: { $ne: true } }).select('_id').lean(),
    User.find({ employeeLink: { $in: employeeIds }, isActive: true }).select('employeeLink').lean(),
  ]);
  const active = new Set(employees.map((e) => idOf(e._id)));
  const withLogin = new Set(users.map((u) => idOf(u.employeeLink)));
  return employeeIds.filter((id) => active.has(id) && withLogin.has(id));
}

// The content managers of this employee's teams who can act. Empty when they
// are on no team, are a content manager themself, or their teams have none.
async function contentManagersFor(employeeId) {
  const id = idOf(employeeId);
  const teams = await teamsOf(id);
  if (teams.some((t) => t.contentManagers.has(id))) return [];
  return ableToAct([...new Set(teams.flatMap((t) => [...t.contentManagers]))]);
}

// Whoever leads a team box: the people in the nearest post (position box)
// above it who can act — the Team Leader; when that post is empty, the next
// one up. `exclude` (the applicant) never leads their own request.
async function teamLeads(teamId, byId, exclude) {
  for (let up = byId.get(idOf(byId.get(teamId)?.parent)); up; up = byId.get(idOf(up.parent))) {
    if (up.kind !== ORG_NODE_KIND.POSITION) continue;
    // eslint-disable-next-line no-await-in-loop
    const able = await ableToAct((up.assignees || []).map(idOf).filter((id) => id !== exclude));
    if (able.length) return { ids: able, title: up.grantsRole === USER_ROLES.TEAM_LEAD ? 'Team Leader' : up.title };
  }
  return { ids: [], title: null };
}

// Who takes the first step on this employee's leave, modification requests
// and overtime, before HR — per team they're on: its content managers who can
// act, or, when it has none, whoever leads the team (teamLeads). `who` names
// them for messages. Empty (so straight to HR) when they are on no team or are
// a content manager themself.
async function firstStepFor(employeeId) {
  const id = idOf(employeeId);
  const teams = await teamsOf(id);
  if (!teams.length || teams.some((t) => t.contentManagers.has(id))) return { ids: [], who: null };
  const ids = new Set();
  let who = null;
  let byId = null;
  for (const team of teams) {
    // eslint-disable-next-line no-await-in-loop
    const cms = await ableToAct([...team.contentManagers]);
    if (cms.length) {
      cms.forEach((x) => ids.add(x));
      who = 'content manager';
      continue;
    }
    // eslint-disable-next-line no-await-in-loop
    if (!byId) byId = (await readChart()).byId;
    // eslint-disable-next-line no-await-in-loop
    const lead = await teamLeads(team.id, byId, id);
    lead.ids.forEach((x) => ids.add(x));
    if (lead.ids.length && !who) who = lead.title;
  }
  return { ids: [...ids], who };
}

async function firstStepReviewersFor(employeeId) {
  return (await firstStepFor(employeeId)).ids;
}

async function isContentManagerOf(applicantEmployeeId, cmEmployeeId) {
  if (!cmEmployeeId) return false;
  return (await contentManagersFor(applicantEmployeeId)).includes(idOf(cmEmployeeId));
}

// Everyone whose requests this content manager reviews (themself excluded).
// Empty when they hold no Content Manager box.
async function reviewedBy(cmEmployeeId) {
  const id = idOf(cmEmployeeId);
  const teams = (await allTeams()).filter((t) => t.contentManagers.has(id));
  const ids = new Set(teams.flatMap((t) => [...t.members]));
  ids.delete(id);
  return { isContentManager: teams.length > 0, employeeIds: [...ids] };
}

// ---------------------------------------------------------------------------
// The first approval step, when the content manager is away. Leave
// applications, modification requests and overtime go to the person's content
// manager first — and anyone above them in the Organisation chart can take
// that step too: whoever holds a post (a position box — Team Lead, CEO …) or a
// Content Manager box above any box they hold, plus admin and the CEO (by login
// or post), who are at the top of every chain. Social Media Manager and the
// other team-role boxes don't count. HR's and the CEO's own steps are unchanged.
// ---------------------------------------------------------------------------

const isLeadBox = (box) => box.kind === ORG_NODE_KIND.POSITION || box.teamRole === TEAM_MEMBER_ROLE.CONTENT_MANAGER;
const holds = (box, employeeId) => (box.assignees || []).some((a) => idOf(a) === employeeId);

async function readChart() {
  const nodes = await OrgNode.find({}).select('kind parent teamRole assignees title grantsRole').lean();
  const byId = new Map(nodes.map((n) => [idOf(n._id), n]));
  const children = new Map();
  for (const n of nodes) children.set(idOf(n.parent), [...(children.get(idOf(n.parent)) || []), n]);
  return { nodes, byId, children };
}

// Whose first step this person may take: `all` for admin and the CEO, else
// everyone below a post or Content Manager box they hold, plus their own
// teams' members when they are a content manager (themself never included).
async function firstStepReviewees(actor) {
  if (!actor) return { all: false, employeeIds: [] };
  if (hasRole(actor, USER_ROLES.ADMIN, USER_ROLES.CEO)) return { all: true, employeeIds: [] };
  const me = idOf(actor.employeeLink);
  if (!me) return { all: false, employeeIds: [] };
  const { nodes, children } = await readChart();
  const below = new Set((await reviewedBy(me)).employeeIds);
  for (const box of nodes.filter((n) => isLeadBox(n) && holds(n, me))) {
    const stack = [...(children.get(idOf(box._id)) || [])];
    while (stack.length) {
      const next = stack.pop();
      (next.assignees || []).forEach((a) => below.add(idOf(a)));
      stack.push(...(children.get(idOf(next._id)) || []));
    }
  }
  below.delete(me);
  return { all: false, employeeIds: [...below] };
}

async function canReviewFirstStep(applicantEmployeeId, actor) {
  const { all, employeeIds } = await firstStepReviewees(actor);
  return all || employeeIds.includes(idOf(applicantEmployeeId));
}

// How the applicant is told who took the step.
async function firstStepActorLabel(applicantEmployeeId, actor) {
  if (actor?.employeeLink && (await isContentManagerOf(applicantEmployeeId, actor.employeeLink))) return { your: 'your content manager', their: 'their content manager' };
  if (hasRole(actor, USER_ROLES.TEAM_LEAD)) return { your: 'your Team Leader', their: 'their Team Leader' };
  if (hasRole(actor, USER_ROLES.CEO)) return { your: 'the CEO', their: 'the CEO' };
  if (hasRole(actor, USER_ROLES.ADMIN)) return { your: 'admin', their: 'admin' };
  return { your: 'your senior', their: 'their senior' };
}

// Today's date as attendance stores it (the India calendar day, at UTC midnight).
function todayKey() {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}

// Of these employees, the ones on leave today (a paid off or unpaid leave on today's attendance).
async function onLeaveToday(employeeIds) {
  if (!employeeIds.length) return new Set();
  const records = await AttendanceRecord.find({
    employee: { $in: employeeIds },
    date: todayKey(),
    status: { $in: [ATTENDANCE_STATUS.PAID_LEAVE, ATTENDANCE_STATUS.ABSENT] },
  })
    .select('employee')
    .lean();
  return new Set(records.map((r) => idOf(r.employee)));
}

// Who to tell about a request waiting at the first step: its reviewers (the
// content managers, or the Team Leader of a team with none) — and, when every
// one of them is on leave today, also the nearest people above who are in.
// `covering` names who is away ('Their content manager', 'Their Team Leader')
// when anyone was added for that reason, else null.
async function firstStepRecipients(applicantEmployeeId, cmIds) {
  const away = await onLeaveToday(cmIds);
  if (!cmIds.length || cmIds.some((id) => !away.has(id))) return { employeeIds: cmIds, covering: null };
  const { who } = await firstStepFor(applicantEmployeeId);
  const covering = `Their ${who || 'content manager'}`;
  const me = idOf(applicantEmployeeId);
  const { nodes, byId } = await readChart();
  // Every lead box above the applicant's boxes, nearest first (Content Manager boxes are the ones away).
  const above = [];
  for (const box of nodes.filter((n) => holds(n, me))) {
    let distance = 0;
    for (let up = byId.get(idOf(box.parent)); up; up = byId.get(idOf(up.parent))) {
      distance += 1;
      if (isLeadBox(up) && up.teamRole !== TEAM_MEMBER_ROLE.CONTENT_MANAGER) above.push({ box: up, distance });
    }
  }
  above.sort((a, b) => a.distance - b.distance);
  const seen = new Set();
  for (const { box } of above) {
    if (seen.has(idOf(box._id))) continue;
    seen.add(idOf(box._id));
    const people = (box.assignees || []).map(idOf).filter((id) => id !== me && !cmIds.includes(id));
    // eslint-disable-next-line no-await-in-loop
    const able = await ableToAct(people);
    // eslint-disable-next-line no-await-in-loop
    const awayToo = await onLeaveToday(able);
    const inToday = able.filter((id) => !awayToo.has(id));
    if (inToday.length) return { employeeIds: [...cmIds, ...inToday], covering };
  }
  return { employeeIds: cmIds, covering: null };
}

module.exports = {
  teamsOf,
  contentManagersFor,
  firstStepFor,
  firstStepReviewersFor,
  isContentManagerOf,
  reviewedBy,
  firstStepReviewees,
  canReviewFirstStep,
  firstStepActorLabel,
  firstStepRecipients,
};

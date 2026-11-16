const TaskClient = require('../../models/TaskClient');
const ClientMonth = require('../../models/ClientMonth');
const org = require('../orgHierarchy.service');
const cw = require('../../utils/clientWork');
const ApiError = require('../../utils/ApiError');
const { hasRole } = require('../../utils/roles');
const { USER_ROLES } = require('../../config/constants');

// Who sees which client in the CMS.
//
// The CEO, admin and the Team Lead (who approves every team's work) see every
// client. Everyone else sees the clients of the teams they are in — the
// client's team (TaskClient.orgTeam), or the team on its latest month plan —
// and any client whose month plan names them.

const idOf = org.idOf;
const seesAll = (user) => org.seesEveryone(user) || hasRole(user, USER_ROLES.TEAM_LEAD);
// Who sets a client's team.
const managesTeams = seesAll;

const ROLES = ['smm', 'designer', 'shooter', 'editor', 'contentManager'];

// Everyone a month plan names, in any role.
function namedOn(cm) {
  const out = new Set();
  if (!cm) return out;
  for (const r of ROLES) {
    if (cm[r]) out.add(idOf(cm[r]));
    for (const p of cm.people?.[r] || []) out.add(idOf(p));
  }
  return out;
}

// Each client's month plan that stands for "now": this month's, else the
// latest before it, else the first one ahead.
async function latestMonths(clientIds) {
  const key = cw.currentMonthKey();
  const rows = await ClientMonth.find({ client: { $in: clientIds } })
    .select('client month team teamName smm designer shooter editor contentManager people counts')
    .sort({ month: 1 })
    .lean();
  const out = new Map();
  for (const cm of rows) {
    const id = idOf(cm.client);
    const have = out.get(id);
    if (cm.month <= key) out.set(id, cm);
    else if (!have) out.set(id, cm);
  }
  return out;
}

const teamOf = (client, cm) => idOf(client?.orgTeam) || idOf(cm?.team) || null;

// The clients this person may see, with each one's month plan and the chart.
async function scope(user, { chart: given = null, includePaused = true } = {}) {
  const chart = given || (await org.loadChart());
  const filter = { isDeleted: { $ne: true } };
  if (!includePaused) filter.workPaused = { $ne: true };
  const clients = await TaskClient.find(filter).sort({ name: 1 }).lean();
  const months = await latestMonths(clients.map((c) => c._id));
  if (seesAll(user)) return { chart, clients, months, all: true };
  const me = idOf(user.employeeLink);
  const myTeams = new Set(me ? org.teamsOfEmployee(chart, me).map((t) => idOf(t._id)) : []);
  const visible = clients.filter((c) => {
    const cm = months.get(idOf(c._id));
    if ([idOf(c.orgTeam), idOf(cm?.team)].some((t) => t && myTeams.has(t))) return true;
    return Boolean(me && namedOn(cm).has(me));
  });
  return { chart, clients: visible, months, all: false };
}

// One client this person may see — not found otherwise (never "forbidden",
// so a client's name isn't given away).
async function client(user, id, opts = {}) {
  const s = await scope(user, opts);
  const c = s.clients.find((x) => idOf(x._id) === idOf(id));
  if (!c) throw ApiError.notFound('Client not found');
  return { ...s, client: c, month: s.months.get(idOf(c._id)) || null };
}

// Who can be given a MOM point or a request for this client: everyone in its
// team and on its month plan — anyone at all for those who see every client.
function assignableIds(user, chart, c, cm) {
  const team = teamOf(c, cm);
  const ids = new Set([...(team ? org.teamMembers(chart, team) : []), ...namedOn(cm)]);
  return { ids, anyone: seesAll(user) };
}

module.exports = { idOf, seesAll, managesTeams, namedOn, latestMonths, teamOf, scope, client, assignableIds, ROLES };

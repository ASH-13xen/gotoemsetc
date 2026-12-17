const Ticket = require('../../models/Ticket');
const TodoItem = require('../../models/TodoItem');
const TodoList = require('../../models/TodoList');
const ShootSession = require('../../models/ShootSession');
const Holiday = require('../../models/Holiday');
const User = require('../../models/User');
const org = require('../orgHierarchy.service');
const ticketService = require('../ticket.service');
const pipe = require('../../utils/ticketPipeline');
const cw = require('../../utils/clientWork');
const wp = require('../../config/workPipelines');
const cfg = require('../../config/planner');
const D = require('./days');
const { istDateKey } = require('../../utils/istDate');
const { TICKET_STATUS, TEAM_MEMBER_ROLE } = require('../../config/constants');

// Everything that can be on a task calendar, from where it lives: each step
// still ahead on every open piece (whose it is, its target day, the shoot day
// it is tied to), and every open to-do with someone on it. Read only.

const idOf = (v) => (v ? String(v._id || v) : null);
const uniq = (list) => [...new Set(list.filter(Boolean).map(idOf))];

const OPEN_WORK = { status: TICKET_STATUS.OPEN, isRejected: { $ne: true }, locked: { $ne: true }, 'deliverable.removed': { $ne: true } };
const SELECT =
  'number title status pipeline stage customSteps isSentBack isRejected locked dueAt postAt raisedFor raisedBy raisedByEmployee approver approverUser client clientName deliverable team smm assignments parkedIn parkedUntil parkNote links updatedAt';

const daysOf = (key) => (cfg.STEP_DAYS[key] ?? 1);

// Whose calendar a step goes on. Like My work, but one owner where one is
// named: the piece's own Content Manager writes its plan, its SMM sends it to
// the client. Approvals by "the Team Lead or CEO" go on both their calendars;
// the client's own word goes on nobody's (it shows as a wait in the chain).
async function ownerResolver(chart) {
  const leads = await org.teamLeads(chart);
  const ceo = await org.ceoAndAdmin(chart, { includeAdmin: false });
  const top = { employeeIds: uniq([...leads.employeeIds, ...ceo.employeeIds]), userIds: uniq([...leads.userIds, ...ceo.userIds]) };
  const none = { employeeIds: [], userIds: [] };
  const cmsOf = (t) => (t.assignments?.contentManager ? [idOf(t.assignments.contentManager)] : uniq(t.team ? org.roleHolders(chart, t.team, TEAM_MEMBER_ROLE.CONTENT_MANAGER) : []));
  return async (t, step) => {
    const a = step?.actor;
    if (!a || a.type === 'client') return none;
    if (a.type === 'tl_ceo') return top;
    if (a.type === 'planner') {
      const cms = cmsOf(t);
      return cms.length ? { employeeIds: cms, userIds: [] } : top;
    }
    if (a.type === 'smm_or_cm') {
      const smm = uniq([t.smm, t.assignments?.smm]);
      return { employeeIds: smm.length ? smm : cmsOf(t), userIds: [] };
    }
    const r = await ticketService.actorsFor(t, step, chart);
    return { employeeIds: uniq(r.employeeIds), userIds: uniq(r.userIds) };
  };
}

const stepKind = (step) => (step.actor?.type === 'client' ? 'client' : step.approval || step.key === 'closed' ? 'approve' : 'work');

// Sundays and company holidays, for working out target days.
async function companyDays(from, to) {
  const hol = await Holiday.find({ date: { $gte: D.utc(from), $lte: D.utc(to) }, type: 'holiday' }).select('date').lean();
  const off = new Set(hol.map((h) => D.keyOfUtc(h.date)));
  const map = new Map();
  for (const k of D.range(from, to)) map.set(k, { off: D.weekday(k) === 0 || off.has(k) });
  return map;
}

// The target day of each step of a piece: the last on its posting date (or due
// date), each one before it as many working days earlier as the next one
// takes; the shoot steps on the shoot day. Never earlier than the step before.
function targetsOf(t, steps, company, tie) {
  const n = steps.length;
  const target = new Array(n).fill(null);
  if (n < 2) return target;
  const anchor = istDateKey(t.postAt || t.dueAt);
  target[n - 1] = D.prevWorking(company, anchor);
  for (let i = n - 2; i >= 1; i -= 1) target[i] = D.backWorking(company, target[i + 1], daysOf(steps[i + 1].key));
  if (tie) {
    const shootIdx = steps.map((s, i) => (s.viaShoot || s.key === 'data_transferred' ? i : -1)).filter((i) => i >= 0);
    if (shootIdx.length) {
      for (const i of shootIdx) target[i] = tie.day;
      for (let i = shootIdx[0] - 1; i >= 1; i -= 1) {
        const back = D.backWorking(company, target[i + 1], daysOf(steps[i + 1].key));
        if (back < target[i]) target[i] = back;
      }
    }
  }
  for (let i = 2; i < n; i += 1) if (target[i] < target[i - 1]) target[i] = target[i - 1];
  return target;
}

// ticketIds: only these (and only when given); else every open piece.
async function loadWork(chart, { ticketIds = null } = {}) {
  const today = D.todayKey();
  const filter = { ...OPEN_WORK };
  if (ticketIds) filter._id = { $in: ticketIds };
  const tickets = await Ticket.find(filter).select(SELECT).lean();
  const ids = tickets.map((t) => t._id);
  const [company, sessions] = await Promise.all([
    companyDays(D.addDays(today, -120), D.addDays(today, 240)),
    ids.length ? ShootSession.find({ status: 'planned', 'reels.ticket': { $in: ids } }).select('day startMin endMin location reels').lean() : [],
  ]);
  const tieOf = new Map();
  for (const s of sessions) {
    for (const r of s.reels || []) if (r.status === 'planned') tieOf.set(idOf(r.ticket), { day: s.day, session: idOf(s._id), location: s.location || '' });
  }
  const owners = await ownerResolver(chart);
  const tasks = [];
  const chains = new Map();
  const employeeIds = new Set();
  for (const t of tickets) {
    const steps = pipe.stepsFor(t);
    const cur = pipe.currentIndex(t);
    const tie = tieOf.get(idOf(t._id)) || null;
    const target = targetsOf(t, steps, company, tie);
    const chain = [];
    for (let i = 1; i < steps.length; i += 1) {
      const step = steps[i];
      const done = i <= cur;
      // eslint-disable-next-line no-await-in-loop
      const who = done ? { employeeIds: [], userIds: [] } : await owners(t, step);
      who.employeeIds.forEach((e) => employeeIds.add(e));
      // "Shoot planned" and "Shot" are one task for the videographer (Start, then Mark shot):
      // only "Shot" goes on the calendar, and it is up next while either is.
      const current = i === cur + 1 || (step.key === 'shot' && steps[cur + 1]?.key === 'shoot_planned');
      chain.push({ index: i, key: step.key, label: pipe.stepLabel(t, step.key), kind: stepKind(step), days: daysOf(step.key), done, current, skip: step.key === 'shoot_planned', target: target[i], tied: Boolean(tie && (step.viaShoot || step.key === 'data_transferred')), who });
    }
    chains.set(idOf(t._id), { ticket: t, cur, steps, chain, tie });
  }
  // Employees → their logins.
  const users = employeeIds.size ? await User.find({ employeeLink: { $in: [...employeeIds] }, isActive: true }).select('_id employeeLink').lean() : [];
  const loginOf = new Map();
  for (const u of users) {
    const e = idOf(u.employeeLink);
    if (!loginOf.has(e)) loginOf.set(e, []);
    loginOf.get(e).push(idOf(u._id));
  }
  for (const [tid, c] of chains) {
    for (const s of c.chain) {
      if (s.done || s.kind === 'client' || s.skip) continue;
      const userIds = uniq([...s.who.userIds, ...s.who.employeeIds.flatMap((e) => loginOf.get(e) || [])]);
      s.userIds = userIds;
      if (!userIds.length) continue;
      tasks.push({ key: `${tid}:${s.key}`, kind: 'step', ticket: tid, step: s.key, index: s.index, current: s.current, approval: s.kind === 'approve', target: s.target, tied: s.tied, userIds });
    }
  }
  return { today, tickets, chains, tasks, company, tieOf };
}

// Open to-dos with these people on them (null: everyone), lists not archived.
async function loadTodos(userIds = null) {
  if (userIds && !userIds.length) return [];
  const items = await TodoItem.find({ state: 'open', removedAt: null, assignee: userIds ? { $in: userIds } : { $ne: null } }).select('list text dueAt assignee ticket').lean();
  if (!items.length) return [];
  const lists = await TodoList.find({ _id: { $in: uniq(items.map((i) => i.list)) }, archivedAt: null }).select('title').lean();
  const listOf = new Map(lists.map((l) => [idOf(l._id), l]));
  return items
    .filter((i) => listOf.has(idOf(i.list)))
    .map((i) => ({ key: `todo:${idOf(i._id)}`, kind: 'todo', todo: idOf(i._id), title: i.text, listTitle: listOf.get(idOf(i.list)).title, target: i.dueAt ? istDateKey(i.dueAt) : null, userIds: [idOf(i.assignee)], ticket: i.ticket ? idOf(i.ticket) : null }));
}

const typeLabelOf = (t) => {
  const type = cw.typeOf(t.deliverable?.type);
  if (type) return `${type.label} ${t.deliverable.index || ''}`.trim();
  if (wp.isReel(t.pipeline)) return 'Reel';
  return wp.PIPELINES[t.pipeline]?.name || 'Task';
};
const isTaskTicket = (t) => ['general', 'simple', 'custom'].includes(t.pipeline) || !wp.STAGES[t.pipeline];

module.exports = { loadWork, loadTodos, companyDays, typeLabelOf, isTaskTicket, OPEN_WORK, SELECT, daysOf };

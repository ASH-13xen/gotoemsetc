const ApiError = require('../utils/ApiError');
const Ticket = require('../models/Ticket');
const TicketEvent = require('../models/TicketEvent');
const WorkLog = require('../models/WorkLog');
const PlanItem = require('../models/PlanItem');
const Employee = require('../models/Employee');
const ClientMonth = require('../models/ClientMonth');
const TaskClient = require('../models/TaskClient');
const DevicePunch = require('../models/DevicePunch');
const AttendanceRecord = require('../models/AttendanceRecord');
const org = require('./orgHierarchy.service');
const ticketService = require('./ticket.service');
const workLog = require('./workLog.service');
const hours = require('./ticketHours.service');
const hubAccess = require('./hub/access');
const pipe = require('../utils/ticketPipeline');
const wp = require('../config/workPipelines');
const cw = require('../utils/clientWork');
const { istInstant, istParts, istDateKey } = require('../utils/istDate');
const { hasRole } = require('../utils/roles');
const { TICKET_STATUS, TICKET_EVENT: EV, USER_ROLES, ATTENDANCE_STATUS, TEAM_MEMBER_ROLE, EMPLOYEE_STATUS } = require('../config/constants');

// Work as the client tracks it — in place of tickets on the screens. Every
// reel, post and story of a client's month (still a Ticket underneath, so the
// CMS calendar, the client's approvals in their portal, shoots and hours all
// keep working on the same record) is shown as a to-do with two buttons:
// Start (the work timer runs on it — one thing at a time) and Done (it moves
// on to whoever approves it, with the timer's hours, no questions asked).
// Approvers get Approve and Send back. The steps are grouped into the stages
// the client counts (config/workPipelines.js STAGES): POA, Shoot, Edit,
// Approval, Posted for a reel; Design (Make), Approval, Posted for a post or
// story.
//
//   - My work (mine): what is on me now, what I sent for approval, what is
//     coming to me later, what I finished today.
//   - The live team board (people): every editor, designer, videographer,
//     Social Media Manager and Content Manager — working (on what, since
//     when), idle with work waiting, free, or away — for admin, the CEO and
//     the Team Lead, who can also hand a piece to someone else.
//   - Client progress (clients, client): each client's month — "6 reels, 6
//     posts, 2 festive stories" — with each stage's done/total and the
//     percentage done, for whoever sees the client in the CMS.
//   - The day's report (idle): when each person was in, how long their timer
//     ran, how long they were idle, what they finished.

const idOf = org.idOf;
const nameOf = (e) => (e ? `${e.firstName} ${e.lastName || ''}`.trim() : null);
const MIN = 60000;
const uniq = (list) => [...new Set(list.filter(Boolean).map(idOf))];
const isTeamLead = (user) => hasRole(user, USER_ROLES.TEAM_LEAD);
// The live board and the day's report: admin, the CEO and the Team Lead.
const seesBoard = (user) => org.seesEveryone(user) || isTeamLead(user);

// The roles people hold on client work, as the board groups them.
const GROUPS = [
  { key: 'editor', label: 'Video editors', one: 'Video editor' },
  { key: 'designer', label: 'Graphic designers', one: 'Graphic designer' },
  { key: 'shooter', label: 'Videographers', one: 'Videographer' },
  { key: 'smm', label: 'Social media managers', one: 'Social media manager' },
  { key: 'contentManager', label: 'Content managers', one: 'Content manager' },
];
// Chart boxes → those roles (a Videographer + Video Editor box is both).
const BOX_ROLES = {
  [TEAM_MEMBER_ROLE.EDITOR]: ['editor'],
  [TEAM_MEMBER_ROLE.VIDEOGRAPHER]: ['shooter'],
  [TEAM_MEMBER_ROLE.VIDEOGRAPHER_EDITOR]: ['shooter', 'editor'],
  [TEAM_MEMBER_ROLE.GRAPHIC_DESIGNER]: ['designer'],
  [TEAM_MEMBER_ROLE.SOCIAL_MEDIA_MANAGER]: ['smm'],
  [TEAM_MEMBER_ROLE.CONTENT_MANAGER]: ['contentManager'],
};
// The role a step's own person is in, for the board's groups.
const STEP_ROLE = { shooter: 'shooter', editor: 'editor', designer: 'designer', smm: 'smm', contentManager: 'contentManager' };

const TASK_PIPELINES = ['general', 'simple', 'custom'];
const TICKET_SELECT =
  'number title status pipeline stage customSteps isSentBack isRejected locked dueAt completedAt raisedFor raisedBy raisedByEmployee approver approverUser client clientName deliverable carriedOver team teamName smm assignments parkedIn parkedUntil parkNote scheduledFor postAt links updatedAt createdAt';

// ---------------------------------------------------------------- days and clocks

function dayStart(key) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
  if (!m) throw ApiError.badRequest('Choose a day');
  return istInstant(Number(m[1]), Number(m[2]), Number(m[3]));
}
const todayKey = () => istDateKey(new Date());
// Attendance keeps a day as its India date at UTC midnight.
const attendanceDate = (key) => new Date(`${key}T00:00:00.000Z`);
function lunchOf(key) {
  const [y, m, d] = key.split('-').map(Number);
  return { from: istInstant(y, m, d, cw.LUNCH.start.hour, cw.LUNCH.start.minute).getTime(), to: istInstant(y, m, d, cw.LUNCH.end.hour, cw.LUNCH.end.minute).getTime() };
}
function shiftOf(employee, key) {
  const [y, m, d] = key.split('-').map(Number);
  const s = cw.hm(employee?.workingHoursStart, cw.DEFAULT_SHIFT.start);
  const e = cw.hm(employee?.workingHoursEnd, cw.DEFAULT_SHIFT.end);
  return { from: istInstant(y, m, d, s.hour, s.minute).getTime(), to: istInstant(y, m, d, e.hour, e.minute).getTime() };
}

// ---------------------------------------------------------------- stages

// The stages of a piece and whether each is done.
function stagesOf(t) {
  const table = wp.STAGES[t.pipeline];
  if (!table) return [];
  const keys = wp.stepsOf(t).map((s) => s.key);
  const idx = t.status === TICKET_STATUS.COMPLETED ? keys.length - 1 : pipe.currentIndex(t);
  const out = [];
  for (const st of table) {
    const at = st.steps.map((k) => keys.indexOf(k)).filter((i) => i >= 0);
    if (!at.length) continue;
    out.push({ key: st.key, label: st.label, done: idx >= Math.max(...at) });
  }
  return out;
}

// ---------------------------------------------------------------- who a step is for

// The people a step is for, by name — the ones it shows to on My work and on
// the board. Like ticket.service.js#actorsFor, but a plan of action written
// by "the Content Manager, Team Lead or CEO" is the named Content Manager's
// (the Team Lead and CEO only when no Content Manager is named), and the
// client's word is recorded by the SMM or Content Manager. Team Lead and CEO
// lookups are made once for a whole list.
async function whoResolver(chart) {
  const leads = await org.teamLeads(chart);
  const ceo = await org.ceoAndAdmin(chart, { includeAdmin: false });
  const top = { employeeIds: uniq([...leads.employeeIds, ...ceo.employeeIds]), userIds: uniq([...leads.userIds, ...ceo.userIds]) };
  const cmsOf = (t) => uniq([...(t.team ? org.roleHolders(chart, t.team, TEAM_MEMBER_ROLE.CONTENT_MANAGER) : []), t.assignments?.contentManager]);
  return async (t, step) => {
    const a = step?.actor;
    if (!a) return { employeeIds: [], userIds: [] };
    if (a.type === 'planner') {
      const cms = cmsOf(t);
      return cms.length ? { employeeIds: cms, userIds: [] } : top;
    }
    if (a.type === 'tl_ceo') return top;
    if (a.type === 'smm_or_cm' || a.type === 'client') {
      return { employeeIds: uniq([t.smm, t.assignments?.smm, ...cmsOf(t)]), userIds: [] };
    }
    const r = await ticketService.actorsFor(t, step, chart);
    return { employeeIds: uniq(r.employeeIds), userIds: uniq(r.userIds) };
  };
}

// Which person on a piece the step it waits on belongs to — the one the live
// board can hand to someone else: a role on a client piece (the POA is the
// content manager's, sending to the client the social media manager's), or
// on a one-off task the person doing it or approving it. Null when the step is
// the Team Lead's or CEO's, or the client's.
const MOVABLE = ['raisedFor', 'approver', ...Object.keys(STEP_ROLE)];
function moveFieldOf(t, step) {
  const a = step?.actor;
  if (!a || !wp.isWorkPipeline(t.pipeline)) return null;
  if (a.type === 'assignment') return STEP_ROLE[a.field] || null;
  if (a.type === 'planner') return 'contentManager';
  if (a.type === 'smm_or_cm') return 'smm';
  if (a.type === 'raised_for') return 'raisedFor';
  if (a.type === 'approver') return 'approver';
  return null;
}

// What a piece waiting at a step is: someone's work, an approval, or the
// client's word.
function kindOf(step) {
  if (!step) return null;
  if (step.actor?.type === 'client') return 'client';
  if (step.approval || step.key === 'closed') return 'approve';
  return 'work';
}

// Whether the piece can be worked on now (nobody holds a lineup piece, but the
// person whose step comes next can take it from there): the shoot lineup by
// its videographer, the editing lineup by its editor, the calendar lineup by
// whoever schedules it or sends it to the client.
function readyNow(t, step, parked) {
  if (!step || t.locked || t.status !== TICKET_STATUS.OPEN || t.isRejected) return false;
  if (!parked) return true;
  if (parked === 'shoot') return Boolean(step.viaShoot);
  if (parked === 'editing') return step.key === 'edited';
  if (parked === 'calendar') return Boolean(step.needsDate) || step.key === 'sent_to_client';
  return false;
}

// ---------------------------------------------------------------- one piece, shaped

function typeLabelOf(t) {
  const type = cw.typeOf(t.deliverable?.type);
  if (type) return `${type.label} ${t.deliverable.index || ''}`.trim();
  if (wp.isReel(t.pipeline)) return 'Reel';
  return wp.PIPELINES[t.pipeline]?.name || 'Task';
}
const isTaskTicket = (t) => TASK_PIPELINES.includes(t.pipeline) || !wp.STAGES[t.pipeline];
// How a finished or running piece is named in a list: a task by its title, client work by its kind ("Reel 3").
const shownAs = (t) => (isTaskTicket(t) && t.title ? t.title : typeLabelOf(t));

const fmtDay = (d) => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

// Where it is, in words.
function statusText(p) {
  if (p.status === TICKET_STATUS.COMPLETED) return wp.isWorkPipeline(p.pipeline) && !TASK_PIPELINES.includes(p.pipeline) ? 'Posted' : 'Done';
  if (p.isRejected) return 'Rejected';
  if (p.locked) return 'Not started yet';
  if (p.parkedIn === 'hold') return `On hold${p.parkNote ? ` — ${p.parkNote.replace(/^On hold:\s*/, '')}` : ''}`;
  if (p.parkedIn === 'shoot_day') return `Shoot on ${fmtDay(p.parkedUntil)}`;
  if (p.parkedIn === 'posting') return `Goes out on ${fmtDay(p.parkedUntil)}`;
  const who = p.who.map((x) => x.name).filter(Boolean);
  const names = who.length ? who.slice(0, 2).join(', ') + (who.length > 2 ? ` +${who.length - 2}` : '') : '';
  if (p.working.length) return `${p.working.map((w) => w.name).join(', ')} working on it`;
  if (p.parkedIn === 'shoot') return `Waiting for its shoot${names ? ` · ${names}` : ''}`;
  if (p.parkedIn === 'editing') return `Ready to edit${names ? ` · ${names}` : ''}`;
  if (p.parkedIn === 'calendar') return p.step?.key === 'sent_to_client' ? `Ready to send to the client${names ? ` · ${names}` : ''}` : `Ready to schedule${names ? ` · ${names}` : ''}`;
  if (p.kind === 'client') return 'With the client';
  if (p.kind === 'approve') return `Waiting for approval${names ? ` · ${names}` : ''}`;
  if (p.isSentBack) return `Changes asked${names ? ` · ${names}` : ''}`;
  return names ? `To do · ${names}` : 'Nobody named for it yet';
}

// What the button does, in words: "Mark edited", "Approve the POA".
function actionLabel(t, step) {
  if (!step) return null;
  const k = step.key;
  if (k === 'closed') return 'Approve and close';
  if (step.actor?.type === 'client') return 'The client approved it';
  if (step.approval) return 'Approve';
  if (step.viaShoot) return 'Mark shot';
  if (k === 'data_transferred') return 'Footage handed over';
  if (k === 'sent_to_client') return 'Sent to the client';
  if (k === 'scheduled') return 'Schedule it';
  if (k === 'uploaded') return 'Mark posted';
  return 'Done';
}

// The pieces given, shaped for the screens — each with its stages, where it
// is, who it is for and who is working on it right now.
async function shapeAll(tickets, chart, { who: givenWho = null, running = null, people = null } = {}) {
  const now = new Date();
  const who = givenWho || (await whoResolver(chart));
  const runningList = running || (await WorkLog.find({ ticket: { $in: tickets.map((t) => t._id) }, endedAt: null, deleted: false }).select('ticket employee startedAt').lean());
  const runningBy = new Map();
  for (const r of runningList) {
    if (!r.ticket) continue;
    const k = idOf(r.ticket);
    if (!runningBy.has(k)) runningBy.set(k, []);
    runningBy.get(k).push(r);
  }
  const prepared = [];
  for (const t of tickets) {
    const open = t.status === TICKET_STATUS.OPEN && !t.isRejected;
    const step = open ? pipe.nextStep(t) : null;
    const parked = open ? ticketService.parkedNow(t, now) : null;
    // eslint-disable-next-line no-await-in-loop
    const actors = step ? await who(t, step) : { employeeIds: [], userIds: [] };
    prepared.push({ t, step, parked, actors });
  }
  const names = people || new Map((await Employee.find({ _id: { $in: uniq([...prepared.flatMap((p) => p.actors.employeeIds), ...runningList.map((r) => r.employee)]) } }).select('firstName lastName').lean()).map((e) => [idOf(e._id), e]));
  // Why it was sent back, for the pieces that were.
  const back = prepared.filter((p) => p.t.isSentBack).map((p) => p.t._id);
  const notes = new Map();
  if (back.length) {
    const evs = await TicketEvent.find({ ticket: { $in: back }, type: EV.SENT_BACK }).sort({ at: -1 }).select('ticket note byName at').lean();
    for (const e of evs) if (!notes.has(idOf(e.ticket))) notes.set(idOf(e.ticket), e);
  }
  return prepared.map(({ t, step, parked, actors }) => {
    const stages = stagesOf(t);
    const current = stages.find((s) => !s.done) || null;
    const working = (runningBy.get(idOf(t._id)) || []).map((r) => ({ _id: idOf(r.employee), name: nameOf(names.get(idOf(r.employee))), since: r.startedAt }));
    const type = cw.typeOf(t.deliverable?.type);
    const piece = {
      _id: idOf(t._id),
      code: ticketService.codeOf(t.number),
      title: t.title,
      client: t.client ? idOf(t.client) : null,
      clientName: t.clientName || '',
      type: type ? type.key : null,
      typeLabel: typeLabelOf(t),
      month: t.deliverable?.month || null,
      extra: Boolean(t.deliverable?.extra),
      carriedOver: Boolean(t.carriedOver),
      isTask: isTaskTicket(t),
      pipeline: t.pipeline,
      status: t.status,
      isRejected: Boolean(t.isRejected),
      locked: Boolean(t.locked),
      stages,
      stageKey: t.status === TICKET_STATUS.COMPLETED ? 'done' : current?.key || null,
      stageLabel: t.status === TICKET_STATUS.COMPLETED ? 'Done' : current?.label || pipe.stepLabel(t, step?.key) || '',
      step: step
        ? {
            key: step.key,
            label: pipe.stepLabel(t, step.key),
            action: actionLabel(t, step),
            approval: Boolean(step.approval) || step.key === 'closed',
            client: Boolean(step.client),
            needsLink: Boolean(step.needsLink),
            needsDate: Boolean(step.needsDate),
            viaShoot: Boolean(step.viaShoot),
            roleLabel: pipe.actorLabel(step.actor, t),
          }
        : null,
      kind: kindOf(step),
      // step is null once the piece is closed or rejected.
      moveField: moveFieldOf(t, step),
      ready: readyNow(t, step, parked),
      parkedIn: parked,
      parkedUntil: parked ? t.parkedUntil || null : null,
      parkNote: t.parkNote || '',
      who: actors.employeeIds.map((id) => ({ _id: id, name: nameOf(names.get(id)) })),
      whoUsers: actors.userIds,
      working,
      dueAt: t.dueAt,
      isOverdue: t.status === TICKET_STATUS.OPEN && !t.locked && !parked && new Date(t.dueAt) < now,
      postAt: t.postAt || null,
      isSentBack: Boolean(t.isSentBack),
      sentBack: notes.get(idOf(t._id)) ? { note: notes.get(idOf(t._id)).note || '', by: notes.get(idOf(t._id)).byName || '', at: notes.get(idOf(t._id)).at } : null,
      links: (t.links || []).slice(-3).map((l) => ({ url: l.url, label: l.label || '' })),
      color: pipe.colorFor(t, now),
      typeColor: wp.PIPELINES[t.pipeline]?.typeColor || null,
      assignments: Object.fromEntries(Object.entries(t.assignments || {}).filter(([, v]) => v).map(([k, v]) => [k, idOf(v)])),
      completedAt: t.completedAt || null,
    };
    piece.statusText = statusText({ ...piece, parkNote: t.parkNote });
    return piece;
  });
}

// ---------------------------------------------------------------- my work

const OPEN_WORK = { status: TICKET_STATUS.OPEN, isRejected: { $ne: true }, 'deliverable.removed': { $ne: true } };

// Open pieces this person may appear on: named on one, raised for them, or —
// for anyone who approves (Team Lead, CEO) — every one.
async function openPiecesFor(user, chart) {
  const me = idOf(user.employeeLink);
  const broad = seesBoard(user) || (me && (await org.teamLeads(chart)).employeeIds.includes(me));
  if (broad) return Ticket.find(OPEN_WORK).select(TICKET_SELECT).lean();
  const or = [{ raisedBy: user.id }, { approverUser: user.id }];
  if (me) {
    or.push({ raisedFor: me }, { raisedByEmployee: me }, { approver: me }, { smm: me }, { 'customSteps.assignee': me });
    for (const f of ['designer', 'shooter', 'editor', 'contentManager', 'smm']) or.push({ [`assignments.${f}`]: me });
    // A team's Content Manager writes its plans of action and records the client's word.
    const myTeams = org.teamsOfEmployee(chart, me).filter((t) => org.roleHolders(chart, t._id, TEAM_MEMBER_ROLE.CONTENT_MANAGER).includes(me));
    if (myTeams.length) or.push({ team: { $in: myTeams.map((t) => t._id) } });
  }
  return Ticket.find({ ...OPEN_WORK, $or: or }).select(TICKET_SELECT).lean();
}

const isFor = (user, piece) => (user.employeeLink && piece.who.some((w) => w._id === idOf(user.employeeLink))) || piece.whoUsers.includes(idOf(user.id));

// The steps of a piece still ahead that are this person's own (by role), after
// the one it is waiting on.
function laterMine(t, employeeId) {
  if (!employeeId) return [];
  const steps = pipe.stepsFor(t);
  const from = t.locked ? 0 : pipe.currentIndex(t) + 1;
  const out = [];
  for (let i = from + (t.locked ? 0 : 1); i < steps.length; i += 1) {
    const a = steps[i].actor;
    if (a?.type === 'assignment' && idOf(t.assignments?.[a.field]) === employeeId) out.push(steps[i]);
  }
  // Locked: its first step counts too.
  return out;
}

// The last piece of work this person did on it, when the piece now waits on
// someone approving it (theirs is with the approvers).
function withApprovers(t, employeeId) {
  if (!employeeId || t.locked) return false;
  const steps = pipe.stepsFor(t);
  const idx = pipe.currentIndex(t);
  const next = steps[idx + 1];
  if (!next || !(next.approval || next.client || next.key === 'sent_to_client')) return false;
  for (let i = idx; i > 0; i -= 1) {
    const s = steps[i];
    if (s.approval || s.client) continue;
    const a = s.actor;
    if (a?.type === 'assignment') return idOf(t.assignments?.[a.field]) === employeeId;
    if (a?.type === 'raised_for') return idOf(t.raisedFor) === employeeId;
    if (a?.type === 'planner') return idOf(t.assignments?.contentManager) === employeeId;
    return false;
  }
  return false;
}

async function doneOn(employeeIds, from, to) {
  if (!employeeIds.length) return [];
  return TicketEvent.find({ byEmployee: { $in: employeeIds }, type: { $in: [EV.ADVANCED, EV.RESTARTED] }, at: { $gte: from, $lt: to } })
    .sort({ at: -1 })
    .select('ticket byEmployee toStage toLabel at')
    .lean();
}

async function mine(user) {
  const chart = await org.loadChart();
  const me = idOf(user.employeeLink);
  const tickets = await openPiecesFor(user, chart);
  const timer = await workLog.current(user);
  const pieces = await shapeAll(tickets, chart);
  const byId = new Map(tickets.map((t) => [idOf(t._id), t]));
  const runningId = timer.running?.ticket?._id || null;

  const sections = { changes: [], doing: [], todo: [], approve: [], client: [], waiting: [], coming: [] };
  for (const p of pieces) {
    const t = byId.get(p._id);
    if (p.locked) {
      if (laterMine(t, me).length || (me && idOf(t.assignments?.contentManager) === me && wp.isReel(t.pipeline))) sections.coming.push(p);
      continue;
    }
    if (p.ready && isFor(user, p)) {
      if (p._id === runningId) sections.doing.push(p);
      else if (p.kind === 'approve') sections.approve.push(p);
      else if (p.kind === 'client') sections.client.push(p);
      else if (p.isSentBack) sections.changes.push(p);
      else sections.todo.push(p);
      continue;
    }
    if (p._id === runningId) {
      sections.doing.push(p);
      continue;
    }
    if (withApprovers(t, me)) sections.waiting.push(p);
    else if (laterMine(t, me).length || (isFor(user, p) && !p.ready)) sections.coming.push(p);
  }
  const byDue = (a, b) => new Date(a.dueAt) - new Date(b.dueAt);
  Object.values(sections).forEach((list) => list.sort(byDue));

  // What they finished today.
  const today = dayStart(todayKey());
  const evs = me ? await doneOn([me], today, new Date(today.getTime() + 86400000)) : [];
  const evTickets = new Map((await Ticket.find({ _id: { $in: evs.map((e) => e.ticket) } }).select('number title clientName pipeline deliverable').lean()).map((t) => [idOf(t._id), t]));
  const doneToday = evs.map((e) => {
    const t = evTickets.get(idOf(e.ticket));
    return { ticket: idOf(e.ticket), title: t?.title || '', clientName: t?.clientName || '', typeLabel: t ? shownAs(t) : '', step: e.toLabel || e.toStage, at: e.at };
  });

  // Not started yet, for those who start them.
  const manages = seesBoard(user) || (me && org.teamsOfEmployee(chart, me).some((t) => org.roleHolders(chart, t._id, TEAM_MEMBER_ROLE.CONTENT_MANAGER).includes(me)));
  const toStart = manages ? tickets.filter((t) => t.locked && ticketService.managesTicket(user, t, chart)).length : 0;

  return {
    me: { employeeId: me, seesBoard: seesBoard(user), manages: Boolean(manages) },
    timer,
    sections,
    doneToday,
    toStart,
  };
}

// ---------------------------------------------------------------- Start, Done, Send back

async function loadOpen(id) {
  const t = await Ticket.findById(id);
  if (!t) throw ApiError.notFound('Not found');
  if (t.status !== TICKET_STATUS.OPEN || t.isRejected) throw ApiError.conflict('This is already finished');
  return t;
}
const isShooterOf = (user, t) => Boolean(user.employeeLink) && idOf(t.assignments?.shooter) === idOf(user.employeeLink);
const mayShoot = (user, t, chart) => isShooterOf(user, t) || ticketService.managesTicket(user, t, chart);

async function shapeOne(user, id) {
  const chart = await org.loadChart();
  const t = await Ticket.findById(id).select(TICKET_SELECT).lean();
  return (await shapeAll([t], chart))[0];
}

// Start: take it out of the lineup it waits in (the editing lineup for its
// editor; the shoot lineup or the shoot day for its videographer, one reel at
// a time) and start the work timer on it.
async function start(user, id) {
  if (!user.employeeLink) throw ApiError.badRequest("This login isn't linked to an employee, so it has no work timer");
  const chart = await org.loadChart();
  let t = await loadOpen(id);
  if (t.locked) throw ApiError.conflict('This hasn’t been started yet — the Content Manager, Team Lead or CEO starts it first');
  const step = pipe.nextStep(t);
  const parked = ticketService.parkedNow(t);
  if (parked === 'hold') throw ApiError.conflict('This is on hold');
  if (parked === 'posting') throw ApiError.conflict('This is scheduled — it comes back on its posting date');
  if (step?.viaShoot) {
    if (!mayShoot(user, t, chart)) throw ApiError.forbidden('Only its videographer (or the Content Manager, Team Lead, CEO or admin) shoots it');
    if (parked === 'shoot' && t.stage === wp.shootLineupStep(t)) {
      t = await ticketService.moveByShoot(user, t, { toStage: 'shoot_planned', parkedIn: null, parkedUntil: null, note: 'Shoot started — this reel on its own' });
    } else if (parked === 'shoot_day') {
      t = await ticketService.setParked(user, t, chart, null, { note: 'Shoot started' });
    }
  } else if (parked === 'editing') {
    await ticketService.pickUp(user, id);
  } else {
    const ctx = await ticketService.actingContext(user, t, chart);
    if (!ctx.canAct) throw ApiError.forbidden('This isn’t yours to work on right now');
  }
  await workLog.start(user, { ticketId: id });
  return shapeOne(user, id);
}

async function pause(user) {
  await workLog.stop(user);
  return workLog.current(user);
}

// One reel shot by its videographer, on its own: its hours from the timer,
// then — given the footage link — handed over to the editor.
async function shootDone(user, t, chart, { link, note }) {
  if (!mayShoot(user, t, chart)) throw ApiError.forbidden('Only its videographer (or the Content Manager, Team Lead, CEO or admin) marks it shot');
  const parked = ticketService.parkedNow(t);
  let cur = t;
  if (cur.stage === wp.shootLineupStep(cur)) {
    cur = await ticketService.moveByShoot(user, cur, { toStage: 'shoot_planned', parkedIn: null, parkedUntil: null, note: 'Shoot started — this reel on its own' });
  } else if (parked === 'shoot_day') {
    cur = await ticketService.setParked(user, cur, chart, null, { note: 'Shoot started' });
  }
  const shotStep = wp.stepsOf(cur).find((s) => s.key === 'shot');
  const held = await hours.beforeMove(user, cur, shotStep, { natural: isShooterOf(user, cur) }, chart, { auto: true });
  const moved = await ticketService.moveByShoot(user, cur, { toStage: 'shot', parkedIn: null, parkedUntil: null, note: note?.trim() || 'Shot — this reel on its own' });
  await hours.afterMove(user, moved, shotStep, held);
  await require('./shootSession.service').reelShotAlone(user, moved._id);
  if (link && /^https?:\/\//i.test(String(link).trim())) {
    await ticketService.advance(user, idOf(moved._id), { link: String(link).trim() }, { autoHours: true });
  }
}

// Done: the step it waits on is completed — the next person (often an
// approver) gets it. On an approval step this is Approve.
async function done(user, id, { link, date, note } = {}) {
  const chart = await org.loadChart();
  const t = await loadOpen(id);
  if (t.locked) throw ApiError.conflict('This hasn’t been started yet');
  const step = pipe.nextStep(t);
  if (!step) throw ApiError.conflict('Nothing is left to do on it');
  const parked = ticketService.parkedNow(t);
  if (parked === 'hold') throw ApiError.conflict('This is on hold');
  if (parked === 'posting') throw ApiError.conflict('This is scheduled — it comes back on its posting date');
  if (step.viaShoot) {
    await shootDone(user, t, chart, { link, note });
    return shapeOne(user, id);
  }
  // From the editing lineup straight to done: it is picked up on the way.
  if (ticketService.parkedNow(t) === 'editing') await ticketService.pickUp(user, id);
  await ticketService.advance(user, id, { link, date, note }, { autoHours: true });
  return shapeOne(user, id);
}

async function sendBack(user, id, { note }) {
  await ticketService.sendBack(user, id, { note });
  return shapeOne(user, id);
}

// The live board: hand a piece's role to someone else (dragged onto them).
async function reassign(user, id, { field, employeeId }) {
  if (!seesBoard(user)) throw ApiError.forbidden('Only admin, the CEO and the Team Lead move work between people');
  if (!MOVABLE.includes(field)) throw ApiError.badRequest('Pick the role');
  await ticketService.reassign(user, id, { field, employeeId, note: 'Moved on the live team board' });
  return shapeOne(user, id);
}

// ---------------------------------------------------------------- the people on client work

// Everyone who does client work, with their roles: their boxes in the chart,
// this month's plans, and the pieces they are named on.
async function pool(chart, tickets, monthKey) {
  const roles = new Map();
  const add = (id, role) => {
    const k = idOf(id);
    if (!k) return;
    if (!roles.has(k)) roles.set(k, new Set());
    roles.get(k).add(role);
  };
  for (const n of chart.nodes) {
    for (const role of BOX_ROLES[n.teamRole] || []) (n.assignees || []).forEach((a) => add(a, role));
  }
  const plans = await ClientMonth.find({ month: monthKey }).select('smm designer shooter editor contentManager people').lean();
  for (const cm of plans) {
    for (const r of Object.keys(STEP_ROLE)) {
      if (cm[r]) add(cm[r], r);
      (cm.people?.[r] || []).forEach((x) => add(x, r));
    }
  }
  for (const t of tickets) {
    if (!wp.STAGES[t.pipeline]) continue;
    for (const r of Object.keys(STEP_ROLE)) if (t.assignments?.[r]) add(t.assignments[r], r);
  }
  const people = await Employee.find({ _id: { $in: [...roles.keys()] }, status: EMPLOYEE_STATUS.ACTIVE, isDeleted: { $ne: true } })
    .select('firstName lastName designation workingHoursStart workingHoursEnd worksFromHome employeeCode')
    .lean();
  return people.map((e) => ({ e, roles: [...roles.get(idOf(e._id))] })).sort((a, b) => nameOf(a.e).localeCompare(nameOf(b.e)));
}

async function attendanceOn(ids, key) {
  const from = dayStart(key);
  const to = new Date(from.getTime() + 86400000);
  const [scans, records] = await Promise.all([
    DevicePunch.find({ employee: { $in: ids }, timestamp: { $gte: from, $lt: to } }).select('employee timestamp').sort({ timestamp: 1 }).lean(),
    AttendanceRecord.find({ employee: { $in: ids }, date: attendanceDate(key) }).select('employee status').lean(),
  ]);
  const out = new Map();
  for (const id of ids) out.set(idOf(id), { first: null, last: null, status: null });
  for (const s of scans) {
    const a = out.get(idOf(s.employee));
    if (!a) continue;
    if (!a.first) a.first = s.timestamp;
    a.last = s.timestamp;
  }
  for (const r of records) {
    const a = out.get(idOf(r.employee));
    if (a) a.status = r.status;
  }
  return out;
}
const onLeave = (a) => a && [ATTENDANCE_STATUS.PAID_LEAVE, ATTENDANCE_STATUS.ABSENT].includes(a.status) && !a.first;

// The live team board.
async function people(user) {
  if (!seesBoard(user)) throw ApiError.forbidden('The live team board is for admin, the CEO and the Team Lead');
  const chart = await org.loadChart();
  const now = new Date();
  const key = todayKey();
  const tickets = await Ticket.find({ ...OPEN_WORK }).select(TICKET_SELECT).lean();
  const team = await pool(chart, tickets, cw.currentMonthKey());
  const ids = team.map((p) => p.e._id);
  const running = await WorkLog.find({ employee: { $in: ids }, endedAt: null, deleted: false }).select('employee ticket kind otherKind startedAt').lean();
  const runningTickets = await WorkLog.find({ ticket: { $in: tickets.map((t) => t._id) }, endedAt: null, deleted: false }).select('ticket employee startedAt').lean();
  const peopleMap = new Map(team.map((p) => [idOf(p.e._id), p.e]));
  const extra = uniq(running.map((r) => r.employee).filter((x) => !peopleMap.has(idOf(x))));
  if (extra.length) (await Employee.find({ _id: { $in: extra } }).select('firstName lastName').lean()).forEach((e) => peopleMap.set(idOf(e._id), e));
  const pieces = await shapeAll(tickets, chart, { running: runningTickets });
  const byId = new Map(tickets.map((t) => [idOf(t._id), t]));
  const att = await attendanceOn(ids, key);
  const today = dayStart(key);
  const evs = await doneOn(ids, today, new Date(today.getTime() + 86400000));
  const evTickets = new Map((await Ticket.find({ _id: { $in: evs.map((e) => e.ticket) } }).select('number title clientName deliverable pipeline').lean()).map((t) => [idOf(t._id), t]));
  const logsToday = await WorkLog.find({ employee: { $in: ids }, deleted: false, source: { $in: ['timer', 'shoot', 'manual', 'meeting'] }, startedAt: { $gte: today, $lt: new Date(today.getTime() + 86400000) } })
    .select('employee startedAt endedAt minutes')
    .lean();
  const lastStop = new Map();
  const workedToday = new Map();
  for (const l of logsToday) {
    const k = idOf(l.employee);
    const end = l.endedAt ? new Date(l.endedAt) : now;
    workedToday.set(k, (workedToday.get(k) || 0) + Math.max(0, Math.round((end - new Date(l.startedAt)) / MIN)));
    if (l.endedAt && (!lastStop.get(k) || new Date(l.endedAt) > lastStop.get(k))) lastStop.set(k, new Date(l.endedAt));
  }
  const runningTicketIds = uniq(running.map((r) => r.ticket));
  const runningShaped = new Map(pieces.filter((p) => runningTicketIds.includes(p._id)).map((p) => [p._id, p]));
  // A timer on something not in the open list (just finished): its title.
  const missing = runningTicketIds.filter((x) => !runningShaped.has(x));
  if (missing.length) {
    (await Ticket.find({ _id: { $in: missing } }).select('number title clientName deliverable pipeline').lean()).forEach((t) => runningShaped.set(idOf(t._id), { _id: idOf(t._id), title: t.title, clientName: t.clientName || '', typeLabel: shownAs(t), isTask: isTaskTicket(t), stageLabel: '' }));
  }

  const cards = team.map(({ e, roles }) => {
    const k = idOf(e._id);
    const isMine = (p) => p.who.some((w) => w._id === k);
    const ready = pieces.filter((p) => p.ready && isMine(p) && p.kind !== 'client');
    const work = ready.filter((p) => p.kind === 'work');
    const approve = ready.filter((p) => p.kind === 'approve');
    const waiting = pieces.filter((p) => !p.locked && withApprovers(byId.get(p._id), k));
    const coming = pieces.filter((p) => !ready.includes(p) && (laterMine(byId.get(p._id), k).length > 0 || (isMine(p) && !p.ready && p.kind !== 'client')));
    const r = running.find((x) => idOf(x.employee) === k);
    const a = att.get(k);
    const away = onLeave(a);
    let state = 'free';
    if (away) state = 'away';
    else if (r && r.ticket) state = 'working';
    else if (r) state = 'other';
    else if (work.length || approve.length) state = 'idle';
    const shift = shiftOf(e, key);
    const sinceCandidates = [lastStop.get(k), a?.first ? new Date(a.first) : null].filter(Boolean);
    const idleSince = state === 'idle' || state === 'free' ? (sinceCandidates.length ? new Date(Math.max(...sinceCandidates.map((d) => d.getTime()))) : now.getTime() > shift.from ? new Date(shift.from) : null) : null;
    const done = evs.filter((x) => idOf(x.byEmployee) === k).map((x) => {
      const t = evTickets.get(idOf(x.ticket));
      return { ticket: idOf(x.ticket), title: t?.title || '', typeLabel: t ? shownAs(t) : '', clientName: t?.clientName || '', step: x.toLabel || x.toStage, at: x.at };
    });
    return {
      _id: k,
      name: nameOf(e),
      designation: e.designation || '',
      roles,
      state,
      now: r
        ? r.ticket
          ? { kind: 'piece', piece: runningShaped.get(idOf(r.ticket)) || null, since: r.startedAt }
          : { kind: 'other', label: cw.OTHER_WORK[r.otherKind] || 'Other work', since: r.startedAt }
        : null,
      idleSince,
      inToday: Boolean(a?.first) || Boolean(e.worksFromHome),
      firstScan: a?.first || null,
      worksFromHome: Boolean(e.worksFromHome),
      onLeave: Boolean(away),
      workedMinutes: workedToday.get(k) || 0,
      // What they are on right now shows as "now", not again in the list.
      queue: r && r.ticket ? work.filter((p) => p._id !== idOf(r.ticket)) : work,
      approve,
      waiting,
      coming: coming.length,
      comingList: coming.slice(0, 12).map((p) => ({ _id: p._id, title: p.title, typeLabel: p.typeLabel, clientName: p.clientName, stageLabel: p.stageLabel, statusText: p.statusText })),
      doneToday: done,
    };
  });

  const groups = GROUPS.map((g) => ({ key: g.key, label: g.label, one: g.one, people: cards.filter((c) => c.roles.includes(g.key)) })).filter((g) => g.people.length);
  const counts = { working: 0, other: 0, idle: 0, free: 0, away: 0 };
  cards.forEach((c) => {
    counts[c.state] += 1;
  });
  // Pieces waiting on nobody named (a role left empty) — to give to someone.
  const unassigned = pieces.filter((p) => p.ready && p.kind === 'work' && !p.who.length);
  return { at: now, groups, counts, people: cards.length, unassigned, canReassign: true };
}

// ---------------------------------------------------------------- the day's report

// Each person's day: in and out (their scans), how long the timer ran on work
// (timer stretches, shoots, meetings and time added by a manager), how long
// they were in and idle (lunch left out), the longest idle stretch, and what
// they finished.
async function idle(user, { date } = {}) {
  if (!seesBoard(user)) throw ApiError.forbidden('The day’s report is for admin, the CEO and the Team Lead');
  const key = date || todayKey();
  const from = dayStart(key);
  const to = new Date(from.getTime() + 86400000);
  const now = new Date();
  const chart = await org.loadChart();
  const tickets = await Ticket.find({ ...OPEN_WORK }).select('pipeline assignments').lean();
  const team = await pool(chart, tickets, cw.currentMonthKey(from));
  const ids = team.map((p) => p.e._id);
  const att = await attendanceOn(ids, key);
  const logs = await WorkLog.find({ employee: { $in: ids }, deleted: false, source: { $in: ['timer', 'shoot', 'manual', 'meeting'] }, startedAt: { $lt: to }, $or: [{ endedAt: null }, { endedAt: { $gt: from } }] })
    .select('employee ticket kind otherKind startedAt endedAt source')
    .lean();
  const tmap = new Map((await Ticket.find({ _id: { $in: logs.map((l) => l.ticket).filter(Boolean) } }).select('number title clientName deliverable pipeline').lean()).map((t) => [idOf(t._id), t]));
  const evs = await doneOn(ids, from, to);
  const evTickets = new Map((await Ticket.find({ _id: { $in: evs.map((e) => e.ticket) } }).select('number title clientName deliverable pipeline').lean()).map((t) => [idOf(t._id), t]));
  const lunch = lunchOf(key);
  const endOfDay = Math.min(to.getTime(), now.getTime());
  // The task calendar for the day: what was on it, what got done. A past day's
  // leftovers were carried to the next day, and each carry is in the history.
  const planItems = await PlanItem.find({
    employee: { $in: ids },
    $or: [{ state: 'done', doneDay: key }, ...(key === todayKey() ? [{ state: 'open', day: key }] : []), { history: { $elemMatch: { action: 'carried', from: key } } }],
  })
    .select('employee kind ticket step todo state doneDay')
    .lean();

  const rows = team.map(({ e, roles }) => {
    const k = idOf(e._id);
    const a = att.get(k);
    const shift = shiftOf(e, key);
    // Work stretches, merged, inside the day.
    const segs = logs
      .filter((l) => idOf(l.employee) === k)
      .map((l) => ({ from: Math.max(from.getTime(), new Date(l.startedAt).getTime()), to: Math.min(endOfDay, l.endedAt ? new Date(l.endedAt).getTime() : now.getTime()), l }))
      .filter((s) => s.to > s.from)
      .sort((x, y) => x.from - y.from);
    const merged = [];
    for (const s of segs) {
      const last = merged[merged.length - 1];
      if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
      else merged.push({ from: s.from, to: s.to });
    }
    // In: first scan to last scan (to now while still in today); someone who
    // works from home and has no scans, their shift.
    let inFrom = a?.first ? new Date(a.first).getTime() : null;
    let inTo = a?.last ? new Date(a.last).getTime() : null;
    if (inFrom && key === todayKey() && now.getTime() < shift.to + 2 * 3600000) inTo = Math.max(inTo || 0, Math.min(now.getTime(), shift.to));
    if (!inFrom && e.worksFromHome && !onLeave(a)) {
      inFrom = shift.from;
      inTo = Math.min(shift.to, endOfDay);
    }
    if (inFrom && merged.length) {
      inFrom = Math.min(inFrom, merged[0].from);
      inTo = Math.max(inTo || 0, merged[merged.length - 1].to);
    }
    const lunchIn = inFrom && inTo ? Math.max(0, Math.min(inTo, lunch.to) - Math.max(inFrom, lunch.from)) : 0;
    const inMinutes = inFrom && inTo && inTo > inFrom ? Math.round((inTo - inFrom - lunchIn) / MIN) : 0;
    const worked = merged.reduce((t, s) => t + (s.to - s.from), 0);
    const workedLunch = merged.reduce((t, s) => t + Math.max(0, Math.min(s.to, lunch.to) - Math.max(s.from, lunch.from)), 0);
    const workedMinutes = Math.round(worked / MIN);
    const idleMinutes = Math.max(0, inMinutes - Math.round((worked - workedLunch) / MIN));
    // Idle stretches: the gaps in the time in, lunch left out.
    const gaps = [];
    if (inFrom && inTo) {
      let cursor = inFrom;
      for (const s of [...merged, { from: inTo, to: inTo }]) {
        if (s.from > cursor) {
          // Take lunch out of the gap.
          const parts = [[cursor, Math.min(s.from, lunch.from)], [Math.max(cursor, lunch.to), s.from]].filter(([x, y]) => y > x);
          parts.forEach(([x, y]) => gaps.push({ from: x, to: y }));
        }
        cursor = Math.max(cursor, s.to);
      }
    }
    const longest = gaps.reduce((m, g) => (g.to - g.from > m.to - m.from ? g : m), { from: 0, to: 0 });
    // Two logins on one person share their tasks: each task counts once.
    const seen = new Map();
    for (const i of planItems.filter((x) => idOf(x.employee) === k)) {
      const tk = i.kind === 'step' ? `${idOf(i.ticket)}:${i.step}` : i.kind === 'todo' ? idOf(i.todo) : idOf(i._id);
      const was = seen.get(tk);
      if (!was || (i.state === 'done' && i.doneDay === key)) seen.set(tk, i);
    }
    const onPlan = [...seen.values()];
    const planDone = onPlan.filter((i) => i.state === 'done' && i.doneDay === key).length;
    const finished = evs.filter((x) => idOf(x.byEmployee) === k).map((x) => {
      const t = evTickets.get(idOf(x.ticket));
      return { ticket: idOf(x.ticket), title: t?.title || '', typeLabel: t ? shownAs(t) : '', clientName: t?.clientName || '', step: x.toLabel || x.toStage, at: x.at };
    });
    return {
      _id: k,
      name: nameOf(e),
      roles,
      onLeave: onLeave(a),
      worksFromHome: Boolean(e.worksFromHome),
      firstScan: a?.first || null,
      lastScan: a?.last || null,
      inFrom: inFrom ? new Date(inFrom) : null,
      inTo: inTo ? new Date(inTo) : null,
      inMinutes,
      workedMinutes,
      idleMinutes,
      longestIdle: longest.to > longest.from ? { from: new Date(longest.from), to: new Date(longest.to), minutes: Math.round((longest.to - longest.from) / MIN) } : null,
      worked: segs.map((s) => {
        const t = s.l.ticket ? tmap.get(idOf(s.l.ticket)) : null;
        return { from: new Date(s.from), to: new Date(s.to), label: t ? `${t.clientName ? `${t.clientName} · ` : ''}${shownAs(t)}` : cw.OTHER_WORK[s.l.otherKind] || s.l.source };
      }),
      idle: gaps.map((g) => ({ from: new Date(g.from), to: new Date(g.to), minutes: Math.round((g.to - g.from) / MIN) })),
      finished,
      plan: onPlan.length ? { planned: onPlan.length, done: planDone, left: onPlan.length - planDone } : null,
      shift: { from: new Date(shift.from), to: new Date(shift.to) },
    };
  });
  const [y, m, d] = key.split('-').map(Number);
  return {
    date: key,
    dayStart: istInstant(y, m, d, 9, 0),
    dayEnd: istInstant(y, m, d, 20, 0),
    lunch: { from: new Date(lunch.from), to: new Date(lunch.to) },
    rows,
    totals: {
      inMinutes: rows.reduce((t, r) => t + r.inMinutes, 0),
      workedMinutes: rows.reduce((t, r) => t + r.workedMinutes, 0),
      idleMinutes: rows.reduce((t, r) => t + r.idleMinutes, 0),
      finished: rows.reduce((t, r) => t + r.finished.length, 0),
      planned: rows.reduce((t, r) => t + (r.plan?.planned || 0), 0),
      planDone: rows.reduce((t, r) => t + (r.plan?.done || 0), 0),
    },
  };
}

// ---------------------------------------------------------------- client progress

function checkMonth(key) {
  if (!cw.parseMonth(key)) throw ApiError.badRequest('Choose a month');
  return key;
}

// Each type's stages — done of total — for a set of pieces.
function tally(pieces) {
  const types = cw.CONTENT_TYPES.map((type) => {
    const list = pieces.filter((p) => p.type === type.key && !p.isRejected);
    const stages = [];
    for (const p of list) {
      for (const s of p.stages) {
        let st = stages.find((x) => x.key === s.key);
        if (!st) {
          st = { key: s.key, label: s.label, done: 0, total: 0 };
          stages.push(st);
        }
        st.total += 1;
        if (s.done) st.done += 1;
      }
    }
    return { key: type.key, label: type.label, plural: type.plural, total: list.length, done: list.filter((p) => p.status === TICKET_STATUS.COMPLETED).length, notStarted: list.filter((p) => p.locked).length, stages };
  });
  const slots = types.reduce((t, x) => t + x.stages.reduce((a, s) => a + s.total, 0), 0);
  const done = types.reduce((t, x) => t + x.stages.reduce((a, s) => a + s.done, 0), 0);
  return { types: types.filter((x) => x.total > 0), percent: slots ? Math.round((done / slots) * 100) : 0, stagesDone: done, stagesTotal: slots };
}

const MONTH_PIECES = (clientIds, month) => ({ client: { $in: clientIds }, 'deliverable.month': month, 'deliverable.removed': { $ne: true } });

async function clients(user, { month } = {}) {
  const key = checkMonth(month || cw.currentMonthKey());
  const s = await hubAccess.scope(user);
  const ids = s.clients.map((c) => c._id);
  const [plans, tickets, carried] = await Promise.all([
    ClientMonth.find({ client: { $in: ids }, month: key }).select('client counts teamName').lean(),
    Ticket.find(MONTH_PIECES(ids, key)).select(TICKET_SELECT).lean(),
    Ticket.find({ client: { $in: ids }, 'deliverable.month': { $lt: key }, status: TICKET_STATUS.OPEN, isRejected: { $ne: true }, 'deliverable.removed': { $ne: true } }).select('client').lean(),
  ]);
  const running = await WorkLog.find({ ticket: { $in: tickets.map((t) => t._id) }, endedAt: null, deleted: false }).select('ticket employee startedAt').lean();
  const pieces = await shapeAll(tickets, s.chart, { running });
  const rows = [];
  for (const c of s.clients) {
    const k = idOf(c._id);
    const plan = plans.find((p) => idOf(p.client) === k);
    const mine = pieces.filter((p) => p.client === k);
    if (!plan && !mine.length) continue;
    const t = tally(mine);
    rows.push({
      client: { _id: k, name: c.name, brandName: c.brandName || '', logoUrl: c.logoUrl || '', workPaused: Boolean(c.workPaused) },
      teamName: plan?.teamName || '',
      counts: plan?.counts || null,
      ...t,
      pieces: mine.length,
      posted: mine.filter((p) => p.status === TICKET_STATUS.COMPLETED).length,
      notStarted: mine.filter((p) => p.locked).length,
      late: mine.filter((p) => p.isOverdue).length,
      changes: mine.filter((p) => p.isSentBack).length,
      working: [...new Map(mine.flatMap((p) => p.working).map((w) => [w._id, w])).values()],
      carriedOver: carried.filter((x) => idOf(x.client) === k).length,
    });
  }
  const all = tally(pieces);
  return { month: key, monthLabel: cw.monthLabel(key), percent: all.percent, types: all.types, clients: rows.sort((a, b) => a.percent - b.percent || a.client.name.localeCompare(b.client.name)) };
}

async function client(user, clientId, { month } = {}) {
  const key = checkMonth(month || cw.currentMonthKey());
  const s = await hubAccess.client(user, clientId);
  const c = s.client;
  const [plan, tickets, carried] = await Promise.all([
    ClientMonth.findOne({ client: c._id, month: key }).select('counts teamName people smm designer shooter editor contentManager').lean(),
    Ticket.find(MONTH_PIECES([c._id], key)).select(TICKET_SELECT).lean(),
    Ticket.find({ client: c._id, 'deliverable.month': { $lt: key }, status: TICKET_STATUS.OPEN, isRejected: { $ne: true }, 'deliverable.removed': { $ne: true } }).select(TICKET_SELECT).lean(),
  ]);
  const pieces = await shapeAll([...tickets, ...carried], s.chart);
  const thisMonth = pieces.filter((p) => p.month === key);
  const t = tally(thisMonth);
  const order = (p) => [cw.CONTENT_TYPE_KEYS.indexOf(p.type), p.typeLabel];
  const sorted = (list) =>
    list.sort((a, b) => {
      const [x1, y1] = order(a);
      const [x2, y2] = order(b);
      return x1 - x2 || String(y1).localeCompare(String(y2), undefined, { numeric: true });
    });
  // Who can be given each role: the month's people, then everyone else on client work.
  const options = {};
  if (seesBoard(user)) {
    const team = await pool(s.chart, tickets, key);
    for (const g of GROUPS) options[g.key] = team.filter((p) => p.roles.includes(g.key)).map((p) => ({ _id: idOf(p.e._id), name: nameOf(p.e) }));
  }
  return {
    client: { _id: idOf(c._id), name: c.name, brandName: c.brandName || '', logoUrl: c.logoUrl || '' },
    month: key,
    monthLabel: cw.monthLabel(key),
    teamName: plan?.teamName || '',
    counts: plan?.counts || null,
    ...t,
    posted: thisMonth.filter((p) => p.status === TICKET_STATUS.COMPLETED).length,
    notStarted: thisMonth.filter((p) => p.locked).length,
    pieces: sorted(thisMonth),
    carriedOver: sorted(pieces.filter((p) => p.month !== key)),
    can: { reassign: seesBoard(user), start: thisMonth.some((p) => p.locked) && (seesBoard(user) || tickets.some((x) => x.locked && ticketService.managesTicket(user, x, s.chart))) },
    options,
  };
}

module.exports = { mine, start, pause, done, sendBack, reassign, people, idle, clients, client, stagesOf, seesBoard, GROUPS, shapeAll, readyNow };

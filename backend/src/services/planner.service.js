const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');
const PlanItem = require('../models/PlanItem');
const Ticket = require('../models/Ticket');
const TicketEvent = require('../models/TicketEvent');
const TodoItem = require('../models/TodoItem');
const TodoList = require('../models/TodoList');
const User = require('../models/User');
const Employee = require('../models/Employee');
const WorkLog = require('../models/WorkLog');
const org = require('./orgHierarchy.service');
const ticketService = require('./ticket.service');
const board = require('./board.service');
const workLog = require('./workLog.service');
const todoService = require('./todo.service');
const notifications = require('./notification.service');
const pipe = require('../utils/ticketPipeline');
const cfg = require('../config/planner');
const D = require('./planner/days');
const W = require('./planner/work');
const { bus } = require('../utils/liveBus');
const { istDateKey } = require('../utils/istDate');
const { hasRole } = require('../utils/roles');
const { USER_ROLES, NOTIFICATION_TYPES, TICKET_STATUS, TICKET_EVENT: EV, EMPLOYEE_STATUS } = require('../config/constants');

// The task calendar: each person's days, with the tasks they mean to do on
// each in the order they mean to do them, and a buffer of tasks not on a day.
// A task is a step of a piece of work that is theirs (a reel's edit, a post's
// design, an approval — on the Team Lead's and the CEO's calendars both), a
// to-do they are on, or a task written on the calendar itself. The work stays
// where it lives — Start and Done still move the piece on (board.service.js)
// — and the calendar keeps only the plan (models/PlanItem.js).
//
//   - The first plan is made by the calendar: each task goes on the first day
//     with room, from the day its step before is planned for (a piece's steps
//     keep their order across people) up to its target day, worked back from
//     the posting date (config/planner.js). Due past the next two weeks, or
//     with no date: the buffer. Sundays, holidays and days of leave are shown
//     but count no hours, and nothing is planned on them by itself.
//   - People move their tasks between days and the buffer and order each day.
//     What a person placed never moves on its own; what the calendar placed
//     moves only when it has to (the step before moved later, the day became
//     a day off). A shoot's steps sit on the shoot day.
//   - The Team Lead, CEO and admin see everyone's (a Team Lead: the people
//     under them), place tasks on someone's day and can lock them there.
//   - Not done by the end of the day: carried to the top of the next working day.
//   - A step done is ticked off on its own; done by someone else (an approval
//     the CEO gave before the Team Lead), it leaves the others' calendars.

const idOf = (v) => (v ? String(v._id || v) : null);
const uniq = (list) => [...new Set(list.filter(Boolean).map(idOf))];
const nameOf = (e) => (e ? `${e.firstName} ${e.lastName || ''}`.trim() : '');
const GAP = 1024;
const HISTORY_MAX = 60;
const fmtDay = (key) => (key ? new Date(`${key}T00:00:00.000Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
const isDayKey = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

// ---------------------------------------------------------------- who

const isTeamLead = (user) => hasRole(user, USER_ROLES.TEAM_LEAD);

// Whose calendars this person may see and change besides their own: admin and
// the CEO everyone's; a Team Lead those under them (everyone, when they hold
// no place in the chart). Null for everyone else.
async function scopeOf(viewer, chart) {
  if (org.seesEveryone(viewer)) return { all: true, top: true };
  const c = chart || (await org.loadChart());
  const leads = await org.teamLeads(c);
  const me = idOf(viewer.employeeLink);
  if (!isTeamLead(viewer) && !(me && leads.employeeIds.includes(me))) return null;
  const ids = await org.raisableFor(viewer, c);
  if (ids.size <= 1) return { all: true, top: false };
  return { all: false, top: false, ids };
}

const inScope = (scope, owner) => {
  if (!scope) return false;
  if (scope.top) return true;
  if (!owner.employeeId) return false; // a login with no employee (the CEO's): admin and the CEO only
  return scope.all || scope.ids.has(owner.employeeId);
};

// The logins behind calendars: name, employee, shift.
async function peopleOf(userIds) {
  const ids = uniq(userIds);
  if (!ids.length) return new Map();
  const users = await User.find({ _id: { $in: ids }, isActive: true }).select('username role employeeLink').lean();
  const emps = await Employee.find({ _id: { $in: uniq(users.map((u) => u.employeeLink)) } })
    .select('firstName lastName designation workingHoursStart workingHoursEnd')
    .lean();
  const empOf = new Map(emps.map((e) => [idOf(e._id), e]));
  return new Map(
    users.map((u) => {
      const e = empOf.get(idOf(u.employeeLink)) || null;
      return [idOf(u._id), { userId: idOf(u._id), employeeId: e ? idOf(e._id) : null, employee: e, name: e ? nameOf(e) : u.username, designation: e?.designation || (u.role === USER_ROLES.CEO ? 'CEO' : ''), role: u.role }];
    })
  );
}

async function ownerOr404(userId) {
  const owner = (await peopleOf([userId])).get(idOf(userId));
  if (!owner) throw ApiError.notFound('No such person');
  return owner;
}

// May the viewer see (and change) this calendar? → { isOwner, manages }
async function accessTo(viewer, owner, chart) {
  const isOwner = idOf(viewer.id) === owner.userId;
  const manages = !isOwner && inScope(await scopeOf(viewer, chart), owner);
  if (!isOwner && !manages) throw ApiError.forbidden('You can see your own calendar, and your Team Lead, the CEO and admin can see it too');
  return { isOwner, manages };
}

const viewerName = (viewer) => viewer.displayName || viewer.username || '';

function log(item, entry) {
  item.history.push({ at: new Date(), ...entry });
  if (item.history.length > HISTORY_MAX) item.history.splice(0, item.history.length - HISTORY_MAX);
}

// ---------------------------------------------------------------- how long a task takes

// A person's own usual time for a step, from the hours they confirmed when
// handing it on (once they have done it LEARN_AFTER times lately): the median.
async function learned(employeeIds) {
  const out = new Map();
  if (!employeeIds.length) return out;
  const since = new Date(Date.now() - cfg.LEARN_DAYS * 86400000);
  const rows = await WorkLog.find({ employee: { $in: employeeIds }, source: 'confirmed', deleted: false, superseded: { $ne: true }, step: { $nin: [null, ''] }, minutes: { $gt: 0 }, startedAt: { $gte: since } })
    .select('employee step minutes')
    .lean();
  const groups = new Map();
  for (const r of rows) {
    const k = `${idOf(r.employee)}|${r.step}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r.minutes);
  }
  for (const [k, list] of groups) {
    if (list.length < cfg.LEARN_AFTER) continue;
    list.sort((a, b) => a - b);
    const mid = Math.floor(list.length / 2);
    const median = list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
    out.set(k, Math.max(5, Math.round(median / 5) * 5));
  }
  return out;
}

// The usual minutes of a task, before anyone sets its own estimate.
function usualOf(item, { chainStep, ticket, employeeId, learnt }) {
  if (item.kind === 'own') return cfg.OWN_MIN;
  if (item.kind === 'todo') return cfg.TODO_MIN;
  if (chainStep?.tied && item.step === 'shot') return 0; // the shoot itself is on the day as a block
  const mine = employeeId && learnt?.get(`${employeeId}|${item.step}`);
  if (mine) return mine;
  if (chainStep ? chainStep.kind === 'approve' : /_approved$|^closed$/.test(item.step || '')) return cfg.APPROVAL_MIN;
  if (item.step === 'designed' && ticket?.pipeline === 'story_v2') return cfg.STORY_DESIGN_MIN;
  return cfg.ESTIMATE_MIN[item.step] ?? 60;
}

// ---------------------------------------------------------------- the chain of a piece

const stepKey = (tid, step) => `${tid}:${step}`;

// The earliest day a task can be done: a piece's step after the one before
// it (on the day that one is planned for, or later — and later still by the
// client's usual days when the client's word comes between); a task linked by
// hand after the tasks it waits for. Never before today.
//   → { day, auto, hard, after: { label, day } | null }
// day: a person may put it there (the same day as the step before is fine).
// auto: where the calendar's own plan starts looking — the step's usual days
// after the one before (config/planner.js STEP_DAYS), so a piece's steps are
// spread as the work really goes rather than all on one day.
// hard: the step before is planned for a day (a drop before it is refused);
// not hard: it is not planned yet, so its target day stands in for it.
function earliestOf(item, ctx) {
  const { today, chains, company, stepDays, itemDays } = ctx;
  if (item.kind === 'step') {
    const c = chains.get(idOf(item.ticket));
    if (!c) return { day: today, auto: today, hard: false, after: null };
    const idx = c.chain.findIndex((s) => s.key === item.step);
    const s = c.chain[idx];
    if (!s || s.current) return { day: today, auto: today, hard: false, after: null };
    let gap = 0;
    let prev = null;
    for (let j = idx - 1; j >= 0; j -= 1) {
      const e = c.chain[j];
      if (e.done) break;
      if (e.skip) continue;
      if (e.kind === 'client') {
        gap += e.days;
        continue;
      }
      prev = e;
      break;
    }
    const spaced = (day) => {
      const n = s.days || 0;
      const k = n ? D.forwardWorking(company, D.addDays(day, 1), n - 1) : day;
      return k < today ? today : k;
    };
    if (!prev) {
      const day = gap ? D.forwardWorking(company, D.addDays(today, 1), gap - 1) : today;
      return { day, auto: spaced(day), hard: false, after: null, client: gap > 0 };
    }
    const planned = (stepDays.get(stepKey(idOf(item.ticket), prev.key)) || []).filter(Boolean).sort();
    const base = planned[0] || prev.target || today;
    let day = gap ? D.forwardWorking(company, D.addDays(base, 1), gap - 1) : base;
    if (day < today) day = today;
    return { day, auto: spaced(day), hard: Boolean(planned[0]), after: { label: prev.label, day: planned[0] || null }, client: gap > 0 };
  }
  const waits = (item.waitsFor || []).map((w) => itemDays.get(idOf(w))).filter((w) => w && w.state === 'open');
  const planned = waits.map((w) => w.day).filter(Boolean).sort();
  if (!planned.length) return { day: today, auto: today, hard: false, after: null };
  const last = planned[planned.length - 1];
  const w = waits.find((x) => x.day === last);
  const day = last < today ? today : last;
  return { day, auto: day, hard: true, after: { label: w.title, day: last } };
}

// ---------------------------------------------------------------- keeping the plan in step with the work

const keyOfItem = (it) => (it.kind === 'step' ? `${idOf(it.user)}|${idOf(it.ticket)}:${it.step}` : it.kind === 'todo' ? `${idOf(it.user)}|todo:${idOf(it.todo)}` : null);
const DONE_EVENTS = [EV.ADVANCED, EV.RESTARTED, EV.COMPLETED];

// Who did a step, from the piece's record: the latest event moving it to that step.
async function doersOf(pairs) {
  const out = new Map();
  if (!pairs.length) return out;
  const evs = await TicketEvent.find({ ticket: { $in: uniq(pairs.map((p) => p.ticket)) }, toStage: { $in: [...new Set(pairs.map((p) => p.step))] }, type: { $in: DONE_EVENTS } })
    .sort({ at: -1 })
    .select('ticket toStage byUser byEmployee byName at')
    .lean();
  for (const e of evs) {
    const k = stepKey(idOf(e.ticket), e.toStage);
    if (!out.has(k)) out.set(k, e);
  }
  return out;
}

// Close the open tasks whose work is no longer on that person: done by them
// (ticked), done by someone else, handed to someone else, or the work closed.
async function closeGone(items, work, people, today) {
  if (!items.length) return;
  const stepItems = items.filter((i) => i.kind === 'step');
  const todoItems = items.filter((i) => i.kind === 'todo');
  const doers = await doersOf(stepItems.map((i) => ({ ticket: idOf(i.ticket), step: i.step })));
  const notOpen = uniq(stepItems.filter((i) => !work.chains.has(idOf(i.ticket))).map((i) => i.ticket));
  const closed = new Map(notOpen.length ? (await Ticket.find({ _id: { $in: notOpen } }).select('status isRejected locked deliverable').lean()).map((t) => [idOf(t._id), t]) : []);
  const now = new Date();
  for (const it of stepItems) {
    const tid = idOf(it.ticket);
    const c = work.chains.get(tid);
    const s = c?.chain.find((x) => x.key === it.step);
    const t = closed.get(tid);
    const stepDone = c ? Boolean(s?.done) : t?.status === TICKET_STATUS.COMPLETED;
    if (stepDone) {
      const ev = doers.get(stepKey(tid, it.step));
      const person = people.get(idOf(it.user));
      const mine = ev && (idOf(ev.byUser) === idOf(it.user) || (person?.employeeId && idOf(ev.byEmployee) === person.employeeId));
      if (mine) {
        Object.assign(it, { state: 'done', doneAt: ev.at, doneDay: istDateKey(ev.at), goneReason: undefined });
        log(it, { action: 'done', from: it.day, to: it.day });
      } else {
        Object.assign(it, { state: 'gone', doneAt: ev?.at || now, doneDay: ev ? istDateKey(ev.at) : today, goneReason: ev?.byName ? `Done by ${ev.byName}` : 'Already done' });
        log(it, { action: 'gone', note: it.goneReason });
      }
      continue;
    }
    let why = 'Handed to someone else';
    if (!c) {
      if (!t) why = 'The piece was deleted';
      else if (t.isRejected || t.status === TICKET_STATUS.REJECTED) why = 'The piece was rejected';
      else if (t.deliverable?.removed) why = 'Taken off the month';
      else if (t.locked) why = 'Put back to not started';
      else if (t.status !== TICKET_STATUS.OPEN) why = 'The piece was closed';
    } else if (!s) why = 'The piece’s steps changed';
    Object.assign(it, { state: 'gone', goneReason: why });
    log(it, { action: 'gone', note: why });
  }
  if (todoItems.length) {
    const todos = new Map((await TodoItem.find({ _id: { $in: uniq(todoItems.map((i) => i.todo)) } }).select('state assignee removedAt doneBy doneAt list').lean()).map((x) => [idOf(x._id), x]));
    for (const it of todoItems) {
      const x = todos.get(idOf(it.todo));
      if (x && x.state !== 'open' && !x.removedAt) {
        const mine = !x.doneBy || idOf(x.doneBy) === idOf(it.user);
        Object.assign(it, mine ? { state: 'done', doneAt: x.doneAt || now, doneDay: istDateKey(x.doneAt || now) } : { state: 'gone', goneReason: 'Ticked by someone else' });
        log(it, { action: mine ? 'done' : 'gone', note: mine ? undefined : it.goneReason });
        continue;
      }
      const why = !x || x.removedAt ? 'The to-do was removed' : idOf(x.assignee) !== idOf(it.user) ? 'Given to someone else' : 'Its list was archived';
      Object.assign(it, { state: 'gone', goneReason: why });
      log(it, { action: 'gone', note: why });
    }
  }
}

// One run over every calendar. Runs one at a time (see syncAll).
async function runSync() {
  const today = D.todayKey();
  const chart = await org.loadChart();
  const work = await W.loadWork(chart);
  const todos = await W.loadTodos(null);
  const tasks = [...work.tasks, ...todos];
  const want = new Map(); // `${user}|${key}` → task
  for (const t of tasks) for (const u of t.userIds) want.set(`${u}|${t.key}`, t);

  const open = await PlanItem.find({ state: 'open' });
  const userIds = uniq([...[...want.keys()].map((k) => k.split('|')[0]), ...open.map((i) => i.user)]);
  const people = await peopleOf(userIds);
  const has = new Map();
  for (const it of open) if (it.kind !== 'own') has.set(keyOfItem(it), it);

  // New tasks, and tasks coming back (a step sent back, a to-do reopened).
  const missing = [...want.keys()].filter((k) => !has.has(k) && people.has(k.split('|')[0]));
  const missingTickets = uniq(missing.map((k) => want.get(k)).filter((t) => t.kind === 'step').map((t) => t.ticket));
  const missingTodos = uniq(missing.map((k) => want.get(k)).filter((t) => t.kind === 'todo').map((t) => t.todo));
  const old = missing.length
    ? await PlanItem.find({ state: { $ne: 'open' }, $or: [{ kind: 'step', ticket: { $in: missingTickets } }, { kind: 'todo', todo: { $in: missingTodos } }] })
    : [];
  const oldBy = new Map(old.map((i) => [keyOfItem(i), i]));
  const all = [...open];
  const back = new Set();
  for (const k of missing) {
    const t = want.get(k);
    const userId = k.split('|')[0];
    const person = people.get(userId);
    let it = oldBy.get(k);
    if (it) {
      Object.assign(it, { state: 'open', day: null, placedBy: 'auto', placedByUser: null, locked: false, lockedBy: null, doneAt: null, doneDay: null, goneReason: undefined, carried: 0, carriedFrom: null, readyNoted: false });
      log(it, { action: 'reopened', note: 'Came back to you' });
      back.add(it);
    } else {
      it = new PlanItem({
        user: userId,
        employee: person.employeeId,
        kind: t.kind,
        ticket: t.ticket || null,
        step: t.step || null,
        todo: t.todo || null,
        title: t.kind === 'todo' ? t.title : undefined,
        placedBy: 'auto',
      });
      log(it, { action: 'added' });
    }
    all.push(it);
    has.set(k, it);
  }

  // Work no longer on that person.
  const leaving = open.filter((it) => it.kind !== 'own' && people.has(idOf(it.user)) && !want.has(keyOfItem(it)));
  await closeGone(leaving, work, people, today);
  const live = all.filter((it) => it.state === 'open' && people.has(idOf(it.user)));
  // A to-do's text can change.
  const todoOf = new Map(todos.map((t) => [t.todo, t]));
  for (const it of live) if (it.kind === 'todo' && todoOf.get(idOf(it.todo)) && it.title !== todoOf.get(idOf(it.todo)).title) it.title = todoOf.get(idOf(it.todo)).title;

  // Each person's days, from today to past the horizon.
  const to = D.addDays(today, cfg.HORIZON_DAYS + 7);
  const daysOf = await D.daysFor([...people.values()].filter((p) => live.some((it) => idOf(it.user) === p.userId)), today, to);
  const learnt = await learned(uniq([...people.values()].map((p) => p.employeeId)));
  const taskOf = (it) => want.get(keyOfItem(it)) || null;
  const chainStepOf = (it) => (it.kind === 'step' ? work.chains.get(idOf(it.ticket))?.chain.find((s) => s.key === it.step) || null : null);
  const minutesOf = (it) => {
    if (it.estimateMin !== null && it.estimateMin !== undefined) return it.estimateMin;
    const person = people.get(idOf(it.user));
    return usualOf(it, { chainStep: chainStepOf(it), ticket: work.chains.get(idOf(it.ticket))?.ticket, employeeId: person?.employeeId, learnt });
  };

  // Orders per person and day, and the minutes planned on each.
  const used = new Map();
  const orders = new Map();
  const dk = (u, d) => `${u}|${d}`;
  const addTo = (it) => {
    if (!it.day) return;
    const k = dk(idOf(it.user), it.day);
    used.set(k, (used.get(k) || 0) + minutesOf(it));
    const o = orders.get(k) || { min: Infinity, max: -Infinity };
    o.min = Math.min(o.min, it.order);
    o.max = Math.max(o.max, it.order);
    orders.set(k, o);
  };
  const takeFrom = (it) => {
    if (!it.day) return;
    const k = dk(idOf(it.user), it.day);
    used.set(k, (used.get(k) || 0) - minutesOf(it));
  };
  const putOn = (it, day, { top = false } = {}) => {
    takeFrom(it);
    it.day = day;
    if (day) {
      const o = orders.get(dk(idOf(it.user), day));
      it.order = !o || o.max === -Infinity ? 0 : top ? o.min - GAP : o.max + GAP;
    }
    addTo(it);
  };
  live.forEach(addTo);

  // Carried over: not done by the end of its day → the top of the next working day.
  for (const it of live) {
    if (!it.day || it.day >= today) continue;
    const from = it.day;
    const next = D.nextWorking(daysOf.get(idOf(it.user)), today);
    it.carriedFrom = it.carriedFrom || from;
    it.carried = (it.carried || 0) + 1;
    if (it.locked) Object.assign(it, { locked: false, lockedBy: null });
    putOn(it, next, { top: true });
    log(it, { action: 'carried', from, to: next, note: 'Not done that day' });
  }

  // A shoot's steps sit on the shoot day.
  for (const it of live) {
    const s = chainStepOf(it);
    const tie = s?.tied ? work.chains.get(idOf(it.ticket))?.tie : null;
    if (!tie || tie.day < today || it.day === tie.day) continue;
    const from = it.day;
    putOn(it, tie.day);
    it.placedBy = 'auto';
    log(it, { action: 'placed', from, to: tie.day, note: 'On the shoot day' });
  }

  // Where every step of every piece is planned, for the order of a piece's steps.
  const stepDays = new Map();
  const itemDays = new Map();
  const noteDay = (it) => {
    if (it.kind === 'step') {
      const k = stepKey(idOf(it.ticket), it.step);
      if (!stepDays.has(k)) stepDays.set(k, []);
      stepDays.get(k).push(it.day);
    }
    if (it._id) itemDays.set(idOf(it._id), { day: it.day, state: it.state, title: it.title });
  };
  live.forEach(noteDay);
  const ctx = { today, chains: work.chains, company: work.company, stepDays, itemDays };

  // Pieces on hold: their steps wait in the buffer. A step up next that can't be
  // done yet for another reason (nothing but hold today) waits there too.
  const now = new Date();
  const heldTicket = (it) => it.kind === 'step' && ticketService.parkedNow(work.chains.get(idOf(it.ticket))?.ticket || {}, now) === 'hold';

  // The calendar places its own tasks that are on no day, or on a day they
  // can't be — again while a move makes a later step of a piece invalid.
  const limit = D.addDays(today, cfg.HORIZON_DAYS);
  const offOn = (it, day) => Boolean(daysOf.get(idOf(it.user))?.get(day)?.off);
  const ticketNo = (it) => work.chains.get(idOf(it.ticket))?.ticket?.number || 0;
  const targetOf = (it) => (it.kind === 'step' ? chainStepOf(it)?.target || null : taskOf(it)?.target || null);
  const sentBack = (it) => Boolean(it.kind === 'step' && work.chains.get(idOf(it.ticket))?.ticket?.isSentBack && chainStepOf(it)?.current);
  const needsPlace = (it) => {
    if (it.placedBy !== 'auto' || it.locked || it.kind === 'own') return false;
    if (chainStepOf(it)?.tied && work.chains.get(idOf(it.ticket))?.tie?.day >= today) return false;
    if (heldTicket(it)) return Boolean(it.day);
    if (!it.day) return true;
    if (offOn(it, it.day)) return true;
    const e = earliestOf(it, ctx);
    return e.hard && it.day < e.day;
  };
  for (let pass = 0; pass < 4; pass += 1) {
    const candidates = live.filter(needsPlace);
    candidates.sort((a, b) => Number(sentBack(b)) - Number(sentBack(a)) || String(targetOf(a) || '9999').localeCompare(String(targetOf(b) || '9999')) || ticketNo(a) - ticketNo(b) || (chainStepOf(a)?.index || 0) - (chainStepOf(b)?.index || 0));
    let moved = 0;
    for (const it of candidates) {
      const from = it.day;
      const e = earliestOf(it, ctx);
      const target = targetOf(it);
      const days = daysOf.get(idOf(it.user));
      const held = heldTicket(it);
      let day = null;
      if (!held && target && target <= limit && e.auto <= limit) {
        const end = target < e.auto ? e.auto : target;
        const need = minutesOf(it);
        for (const k of D.range(e.auto, end)) {
          const info = days?.get(k);
          if (!info || info.off) continue;
          const room = (k === today ? info.leftMin : info.capacityMin) - (used.get(dk(idOf(it.user), k)) || 0) + (it.day === k ? need : 0);
          if (room >= need) {
            day = k;
            break;
          }
        }
        // No room anywhere before it is due: on its due day all the same (the day shows as overbooked).
        if (!day) {
          const last = D.prevWorking(days, end);
          day = last >= e.auto ? last : D.nextWorking(days, e.auto);
        }
      }
      if (day === from) continue;
      moved += 1;
      putOn(it, day, { top: back.has(it) || sentBack(it) });
      if (it.kind === 'step') {
        const list = stepDays.get(stepKey(idOf(it.ticket), it.step)) || [];
        const at = list.indexOf(from);
        if (at >= 0) list[at] = day;
      }
      let note;
      if (held) note = 'The piece is on hold';
      else if (!day) note = target ? `Due ${fmtDay(target)} — later than two weeks` : 'No date yet';
      else if (from) note = offOn(it, from) ? 'Its day became a day off' : 'Moved after the step before it';
      log(it, { action: day ? (from ? 'moved' : 'placed') : 'buffered', from, to: day, note });
    }
    if (!moved) break;
  }

  // A piece's steps on the same day for the same person keep the piece's order.
  const groups = new Map();
  for (const it of live) {
    if (it.kind !== 'step' || !it.day) continue;
    const k = `${idOf(it.user)}|${it.day}|${idOf(it.ticket)}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const slots = list.map((x) => x.order).sort((a, b) => a - b);
    list.sort((a, b) => (chainStepOf(a)?.index || 0) - (chainStepOf(b)?.index || 0));
    list.forEach((x, i) => {
      if (x.order !== slots[i]) x.order = slots[i];
    });
  }

  // Planned for a later day by a person, and ready now: tell them once.
  const notes = [];
  for (const it of live) {
    if (it.kind !== 'step') continue;
    const c = work.chains.get(idOf(it.ticket));
    const s = chainStepOf(it);
    const ready = Boolean(s?.current) && board.readyNow(c.ticket, c.steps[c.cur + 1], ticketService.parkedNow(c.ticket, new Date()));
    if (!ready) {
      if (it.readyNoted) it.readyNoted = false;
      continue;
    }
    if (it.readyNoted || it.placedBy === 'auto' || !it.day || it.day <= today) continue;
    it.readyNoted = true;
    notes.push({ user: idOf(it.user), ticket: c.ticket, label: s.label, day: it.day });
  }

  const dirty = all.filter((it) => it.isNew || it.isModified());
  for (const it of dirty) {
    // eslint-disable-next-line no-await-in-loop
    await it.save();
  }
  for (const n of notes) {
    const t = n.ticket;
    notifications.createForUsers([n.user], {
      type: NOTIFICATION_TYPES.PLAN_CHANGED,
      title: `Ready now: ${t.clientName ? `${t.clientName} · ` : ''}${W.typeLabelOf(t)}`,
      message: `${n.label} can be done now — you planned it for ${fmtDay(n.day)}. Pull it to today on your task calendar if you have room.`,
      ticket: t._id,
    });
  }
  return { saved: dirty.length };
}

// One run at a time; a run asked for during another waits for it. Screens
// ask for one when they open a calendar (skipped when one ran in the last
// SYNC_MS and nothing changed); every change made on a calendar runs one.
const SYNC_MS = Number(process.env.PLANNER_SYNC_MS ?? 30000);
let queue = Promise.resolve();
let lastRun = 0;
let changedSince = true;
function syncAll({ force = false } = {}) {
  const run = queue.then(async () => {
    if (!force && !changedSince && Date.now() - lastRun < SYNC_MS) return null;
    changedSince = false;
    lastRun = Date.now();
    return runSync();
  });
  queue = run.catch((err) => logger.error({ err }, 'Task calendar sync failed'));
  return run;
}

// Pieces and shoots changing anywhere make the next read sync first; with the
// watcher on (server start), a burst of changes also syncs on its own.
bus.on('change', (kind) => {
  if (kind === 'ticket' || kind === 'shoot') changedSince = true;
});
let watching = false;
function startWatcher() {
  if (watching || process.env.PLANNER_WATCH === 'off') return;
  watching = true;
  let timer = null;
  bus.on('change', (kind) => {
    if (kind !== 'ticket' && kind !== 'shoot') return;
    clearTimeout(timer);
    timer = setTimeout(() => syncAll().catch(() => {}), 2000);
  });
}

// ---------------------------------------------------------------- what a calendar shows

// Everything needed to show some people's tasks: their pieces shaped as on My
// work, each piece's chain, where its steps are planned, their days.
async function contextFor(items, { chart, people, from, to }) {
  const today = D.todayKey();
  const ticketIds = uniq(items.filter((i) => i.kind === 'step').map((i) => i.ticket));
  const work = ticketIds.length ? await W.loadWork(chart, { ticketIds }) : { chains: new Map(), company: await W.companyDays(D.addDays(today, -30), D.addDays(today, 60)) };
  const openTickets = [...work.chains.values()].map((c) => c.ticket);
  const pieces = new Map(openTickets.length ? (await board.shapeAll(openTickets, chart)).map((p) => [p._id, p]) : []);
  const otherTickets = ticketIds.filter((id) => !work.chains.has(id));
  const closedTickets = new Map(otherTickets.length ? (await Ticket.find({ _id: { $in: otherTickets } }).select(W.SELECT).lean()).map((t) => [idOf(t._id), t]) : []);
  // Where each step of these pieces is planned, on anyone's calendar.
  const sameSteps = ticketIds.length ? await PlanItem.find({ kind: 'step', ticket: { $in: ticketIds }, state: 'open' }).select('ticket step day user').lean() : [];
  const stepDays = new Map();
  for (const s of sameSteps) {
    const k = stepKey(idOf(s.ticket), s.step);
    if (!stepDays.has(k)) stepDays.set(k, []);
    stepDays.get(k).push(s.day);
  }
  const waitIds = uniq(items.flatMap((i) => i.waitsFor || []));
  const waits = waitIds.length ? await PlanItem.find({ _id: { $in: waitIds } }).select('day state title kind ticket step').lean() : [];
  const itemDays = new Map(waits.map((w) => [idOf(w._id), { day: w.day, state: w.state, title: w.title || w.step }]));
  const days = await D.daysFor([...people.values()], from, to);
  const learnt = await learned(uniq([...people.values()].map((p) => p.employeeId)));
  const timers = await WorkLog.find({ user: { $in: [...people.keys()] }, endedAt: null, deleted: false }).select('user ticket otherKind note startedAt').lean();
  return { today, work, pieces, closedTickets, ctx: { today, chains: work.chains, company: work.company, stepDays, itemDays }, days, learnt, timers };
}

// The to-dos the viewer may read (private lists: the host and members only).
async function readableTodos(viewer, items) {
  const ids = uniq(items.filter((i) => i.kind === 'todo').map((i) => i.todo));
  if (!ids.length) return { lists: new Map(), readable: new Set(), due: new Map() };
  const todos = await TodoItem.find({ _id: { $in: ids } }).select('list dueAt').lean();
  const due = new Map(todos.filter((t) => t.dueAt).map((t) => [idOf(t._id), istDateKey(t.dueAt)]));
  const lists = await TodoList.find({ _id: { $in: uniq(todos.map((t) => t.list)) } }).select('title host members').lean();
  const listOf = new Map(lists.map((l) => [idOf(l._id), l]));
  const readable = new Set();
  const titles = new Map();
  for (const t of todos) {
    const l = listOf.get(idOf(t.list));
    if (!l) continue;
    titles.set(idOf(t._id), l.title);
    if (idOf(l.host) === idOf(viewer.id) || (l.members || []).some((m) => idOf(m.user) === idOf(viewer.id))) readable.add(idOf(t._id));
  }
  return { lists: titles, readable, due };
}

function viewOf(it, { c, owner, viewer, isOwner, todosSeen, names }) {
  const tid = idOf(it.ticket);
  const chain = tid ? c.work.chains.get(tid) : null;
  const s = chain?.chain.find((x) => x.key === it.step) || null;
  const t = chain?.ticket || (tid ? c.closedTickets.get(tid) : null);
  const piece = tid ? c.pieces.get(tid) || null : null;
  const minutes = usualOf(it, { chainStep: s, ticket: t, employeeId: owner.employeeId, learnt: c.learnt });
  const est = it.estimateMin ?? minutes;
  const today = c.today;
  const flags = [];
  let ready = false;
  let section = null;
  const e = it.state === 'open' ? earliestOf(it, c.ctx) : null;
  const target = it.kind === 'step' ? s?.target || null : it.kind === 'todo' ? todosSeen.due.get(idOf(it.todo)) || null : null;
  if (it.kind === 'step' && it.state === 'open') {
    ready = Boolean(s?.current && piece?.ready && piece.step && (piece.step.key === it.step || (it.step === 'shot' && piece.step.key === 'shoot_planned')));
    if (piece?.isSentBack && s?.current) flags.push({ key: 'changes', tone: 'pink', text: 'Changes asked' });
    if (s?.current && !ready) flags.push({ key: 'hold', tone: 'grey', text: piece?.parkedIn === 'hold' ? 'On hold' : piece?.statusText || 'Not ready yet' });
    if (!s?.current) {
      const after = e?.after?.label;
      flags.push({ key: 'waiting', tone: 'grey', text: after ? `After ${after}${e.after.day ? ` (${fmtDay(e.after.day)})` : ''}` : e?.client ? 'After the client’s word' : 'Coming' });
    }
    if (ready && it.day && it.day > today) flags.push({ key: 'ready_now', tone: 'blue', text: 'Ready now' });
    if (isOwner && ready) {
      const mineRunning = c.timers.some((w) => idOf(w.user) === owner.userId && idOf(w.ticket) === tid);
      section = mineRunning ? 'doing' : piece.kind === 'approve' ? 'approve' : piece.kind === 'client' ? 'client' : piece.isSentBack ? 'changes' : 'todo';
    }
  }
  if (it.state === 'open') {
    if (e?.hard && it.day && it.day < e.day) flags.push({ key: 'before_prev', tone: 'red', text: `Before ${e.after.label} (${fmtDay(e.after.day)})` });
    if (target && (it.day || '9999') > target) flags.push({ key: 'late', tone: 'red', text: `Due ${fmtDay(target)}` });
    if (it.day && c.days.get(owner.userId)?.get(it.day)?.off) flags.push({ key: 'off_day', tone: 'amber', text: `${c.days.get(owner.userId).get(it.day).label} — not a working day` });
    if (it.carried) flags.push({ key: 'carried', tone: 'amber', text: `Carried from ${fmtDay(it.carriedFrom)}${it.carried > 1 ? ` · ${it.carried} times` : ''}` });
  }
  let title = it.title || '';
  let sub = '';
  let hidden = false;
  if (it.kind === 'step') {
    const label = s?.label || pipe.stepLabel(t || {}, it.step) || it.step;
    if (t && W.isTaskTicket(t)) {
      // A one-off task: named by its title; under it, whether it is to do or to approve.
      title = t.title || label;
      sub = [s?.kind === 'approve' ? 'To approve' : 'Task', t.clientName].filter(Boolean).join(' · ');
    } else {
      title = `${t ? W.typeLabelOf(t) : 'Piece'} · ${label}`;
      sub = t?.clientName || '';
    }
  } else if (it.kind === 'todo') {
    if (!isOwner && !todosSeen.readable.has(idOf(it.todo))) {
      title = 'A to-do from a private list';
      hidden = true;
    }
    sub = hidden ? 'To-do' : `To-do · ${todosSeen.lists.get(idOf(it.todo)) || ''}`.replace(/ · $/, '');
  }
  const timerOn = it.kind !== 'step' && c.timers.some((w) => idOf(w.user) === owner.userId && !w.ticket && w.note === it.title);
  return {
    _id: idOf(it._id),
    kind: it.kind,
    state: it.state,
    day: it.day,
    order: it.order,
    title,
    sub,
    hidden,
    notes: hidden ? '' : it.notes || '',
    ticket: tid,
    code: t ? ticketService.codeOf(t.number) : null,
    clientName: t?.clientName || '',
    step: it.step,
    stepLabel: s?.label || null,
    approval: s?.kind === 'approve',
    todo: it.todo ? idOf(it.todo) : null,
    typeColor: piece?.typeColor || piece?.color || null,
    current: Boolean(s?.current),
    ready,
    tied: Boolean(s?.tied),
    shootDay: s?.tied ? chain?.tie?.day || null : null,
    onHold: piece?.parkedIn === 'hold',
    target,
    earliest: e ? { day: e.day, hard: e.hard, after: e.after } : null,
    minutes: est,
    usualMin: minutes,
    estimateMin: it.estimateMin,
    placedBy: it.placedBy,
    placedByName: it.placedBy === 'manager' ? names.get(idOf(it.placedByUser)) || '' : '',
    locked: Boolean(it.locked),
    lockedByName: it.locked ? names.get(idOf(it.lockedBy)) || '' : '',
    carried: it.carried || 0,
    carriedFrom: it.carriedFrom,
    doneAt: it.doneAt,
    doneDay: it.doneDay,
    goneReason: it.goneReason || '',
    waitsFor: (it.waitsFor || []).map(idOf),
    timerOn,
    flags,
    // For the Start / Done / Approve buttons of My work (only on one's own calendar, for a step that can be done now).
    piece: section ? piece : null,
    section,
  };
}

async function namesOfUsers(ids) {
  const list = uniq(ids);
  if (!list.length) return new Map();
  return new Map([...(await peopleOf(list)).values()].map((p) => [p.userId, p.name]));
}

const laneOf = (v) => {
  if (v.kind === 'step') {
    if (v.onHold) return 'hold';
    if (v.current && v.ready) return 'ready';
    if (v.current) return 'hold';
    return 'coming';
  }
  return v.waitsFor.length && v.earliest?.hard ? 'coming' : 'ready';
};

function rangeOf({ from, days }) {
  const today = D.todayKey();
  const start = isDayKey(from) ? from : today;
  const n = Math.min(Math.max(Number(days) || 7, 1), 31);
  return { from: start, to: D.addDays(start, n - 1), today };
}

// One person's calendar: the days from `from`, each with its tasks in order
// (and what was done that day), and the buffer.
async function calendar(viewer, userId, query = {}) {
  const chart = await org.loadChart();
  const owner = await ownerOr404(userId || viewer.id);
  const { isOwner, manages } = await accessTo(viewer, owner, chart);
  await syncAll();
  const { from, to, today } = rangeOf(query);
  const items = await PlanItem.find({
    user: owner.userId,
    $or: [{ state: 'open' }, { state: 'done', doneDay: { $gte: from, $lte: to } }],
  }).lean();
  const people = new Map([[owner.userId, owner]]);
  const c = await contextFor(items, { chart, people, from, to });
  const todosSeen = await readableTodos(viewer, items);
  const names = await namesOfUsers(items.flatMap((i) => [i.placedByUser, i.lockedBy]));
  const views = items.map((it) => viewOf(it, { c, owner, viewer, isOwner, todosSeen, names }));
  const byOrder = (a, b) => a.order - b.order;
  const myDays = c.days.get(owner.userId);
  const days = D.range(from, to).map((key) => {
    const info = myDays.get(key);
    const list = views.filter((v) => (v.state === 'open' ? v.day === key : v.doneDay === key)).sort(byOrder);
    const plannedMin = list.filter((v) => v.state === 'open').reduce((n, v) => n + v.minutes, 0);
    const doneMin = list.filter((v) => v.state === 'done').reduce((n, v) => n + v.minutes, 0);
    return { ...info, isToday: key === today, past: key < today, plannedMin, doneMin, items: list };
  });
  const buffer = { ready: [], coming: [], hold: [] };
  for (const v of views.filter((x) => x.state === 'open' && !x.day)) buffer[laneOf(v)].push(v);
  const byTarget = (a, b) => String(a.target || '9999').localeCompare(String(b.target || '9999')) || byOrder(a, b);
  Object.values(buffer).forEach((l) => l.sort(byTarget));
  const later = views.filter((v) => v.state === 'open' && v.day && v.day > to).length;
  const running = c.timers.find((w) => idOf(w.user) === owner.userId) || null;
  return {
    owner: { userId: owner.userId, employeeId: owner.employeeId, name: owner.name, designation: owner.designation },
    can: { edit: isOwner || manages, manage: manages, own: isOwner, start: isOwner && Boolean(owner.employeeId) },
    today,
    from,
    to,
    days,
    buffer,
    later,
    timer: running ? { ticket: idOf(running.ticket), note: running.note || '', since: running.startedAt } : null,
  };
}

// The people whose calendars the viewer may open, with how today looks for each.
async function people(viewer) {
  const chart = await org.loadChart();
  const scope = await scopeOf(viewer, chart);
  if (!scope) throw ApiError.forbidden('Only the Team Lead, the CEO and admin see other people’s calendars');
  await syncAll();
  const active = (await Employee.find({ status: EMPLOYEE_STATUS.ACTIVE, isDeleted: { $ne: true } }).select('_id').lean()).map((e) => idOf(e._id));
  const within = scope.all ? active : active.filter((e) => scope.ids.has(e));
  const or = [{ employeeLink: { $in: within } }];
  if (scope.top) or.push({ role: USER_ROLES.CEO });
  const users = await User.find({ isActive: true, $or: or }).select('_id employeeLink role').lean();
  const map = await peopleOf(users.map((u) => u._id));
  const list = [...map.values()].filter((p) => p.userId !== idOf(viewer.id) && (p.employeeId || scope.top));
  const today = D.todayKey();
  const items = await PlanItem.find({ user: { $in: list.map((p) => p.userId) }, $or: [{ state: 'open' }, { state: 'done', doneDay: today }] }).select('user day state estimateMin kind step').lean();
  const days = await D.daysFor(list, today, today);
  const rows = list.map((p) => {
    const mine = items.filter((i) => idOf(i.user) === p.userId);
    const d = days.get(p.userId).get(today);
    return {
      userId: p.userId,
      name: p.name,
      designation: p.designation,
      today: { off: d.off, why: d.why, label: d.label, capacityMin: d.capacityMin, planned: mine.filter((i) => i.state === 'open' && i.day === today).length, done: mine.filter((i) => i.state === 'done').length },
      carried: mine.filter((i) => i.state === 'open' && i.day === today && i.carried).length,
      buffer: mine.filter((i) => i.state === 'open' && !i.day).length,
      total: mine.filter((i) => i.state === 'open').length,
    };
  });
  rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  return { me: { userId: idOf(viewer.id), name: viewerName(viewer) }, people: rows };
}

// Everyone's week at a glance: per person per day, how many tasks and how full.
async function team(viewer, query = {}) {
  const chart = await org.loadChart();
  const scope = await scopeOf(viewer, chart);
  if (!scope) throw ApiError.forbidden('Only the Team Lead, the CEO and admin see the team’s calendars');
  const { people: rows } = await people(viewer);
  const { from, to, today } = rangeOf({ from: query.from, days: query.days || 7 });
  const ids = rows.map((r) => r.userId);
  const map = await peopleOf(ids);
  const items = await PlanItem.find({ user: { $in: ids }, $or: [{ state: 'open' }, { state: 'done', doneDay: { $gte: from, $lte: to } }] })
    .select('user day state estimateMin kind step ticket carried doneDay')
    .lean();
  const days = await D.daysFor([...map.values()], from, to);
  const tickets = new Map((await Ticket.find({ _id: { $in: uniq(items.map((i) => i.ticket)) } }).select('pipeline').lean()).map((t) => [idOf(t._id), t]));
  const learnt = await learned(uniq([...map.values()].map((p) => p.employeeId)));
  const out = rows.map((r) => {
    const p = map.get(r.userId);
    const mine = items.filter((i) => idOf(i.user) === r.userId);
    const mins = (i) => i.estimateMin ?? usualOf(i, { chainStep: null, ticket: tickets.get(idOf(i.ticket)), employeeId: p?.employeeId, learnt });
    return {
      ...r,
      days: D.range(from, to).map((key) => {
        const d = days.get(r.userId)?.get(key) || { off: D.weekday(key) === 0, capacityMin: 0 };
        const open = mine.filter((i) => i.state === 'open' && i.day === key);
        const done = mine.filter((i) => i.state === 'done' && i.doneDay === key);
        return { key, off: d.off, why: d.why || null, label: d.label || '', half: Boolean(d.half), capacityMin: d.capacityMin, planned: open.length, plannedMin: open.reduce((n, i) => n + mins(i), 0), done: done.length, carried: open.filter((i) => i.carried).length };
      }),
    };
  });
  return { from, to, today, people: out };
}

// One task: its piece's whole chain (who has each step, the day it is planned
// for on their calendar, done when and by whom) and what happened to the task.
async function item(viewer, id) {
  const it = await PlanItem.findById(id).lean();
  if (!it) throw ApiError.notFound('Not found');
  const chart = await org.loadChart();
  const owner = await ownerOr404(it.user);
  const { isOwner } = await accessTo(viewer, owner, chart);
  const today = D.todayKey();
  const people = new Map([[owner.userId, owner]]);
  const c = await contextFor([it], { chart, people, from: today, to: D.addDays(today, 6) });
  const todosSeen = await readableTodos(viewer, [it]);
  const names = await namesOfUsers([it.placedByUser, it.lockedBy, ...(it.history || []).map((h) => h.by)]);
  const view = viewOf(it, { c, owner, viewer, isOwner, todosSeen, names });
  let chain = null;
  const tid = idOf(it.ticket);
  if (tid) {
    const cc = c.work.chains.get(tid);
    const t = cc?.ticket || c.closedTickets.get(tid);
    const steps = cc ? cc.chain : pipe.stepsFor(t || {}).slice(1).map((s, i) => ({ index: i + 1, key: s.key, label: pipe.stepLabel(t, s.key), kind: s.actor?.type === 'client' ? 'client' : s.approval ? 'approve' : 'work', done: true, current: false, who: { employeeIds: [], userIds: [] } }));
    const planned = await PlanItem.find({ kind: 'step', ticket: tid, state: { $in: ['open', 'done'] } }).select('user step day state doneDay').lean();
    const doers = await doersOf(steps.filter((s) => s.done).map((s) => ({ ticket: tid, step: s.key })));
    const whoNames = new Map((await Employee.find({ _id: { $in: uniq(steps.flatMap((s) => s.who?.employeeIds || [])) } }).select('firstName lastName').lean()).map((e) => [idOf(e._id), nameOf(e)]));
    const whoLogins = await namesOfUsers(steps.flatMap((s) => s.who?.userIds || []));
    const planNames = await namesOfUsers(planned.map((p) => p.user));
    chain = {
      ticket: tid,
      code: t ? ticketService.codeOf(t.number) : null,
      title: t ? (W.isTaskTicket(t) ? t.title : `${t.clientName ? `${t.clientName} · ` : ''}${W.typeLabelOf(t)}`) : '',
      postAt: t?.postAt || null,
      dueAt: t?.dueAt || null,
      shootDay: cc?.tie?.day || null,
      steps: steps
        .filter((s) => !s.skip)
        .map((s) => {
          const ev = doers.get(stepKey(tid, s.key));
          return {
            key: s.key,
            label: s.label,
            kind: s.kind,
            done: s.done,
            current: s.current,
            target: s.target || null,
            doneAt: ev?.at || null,
            doneBy: ev?.byName || '',
            who: s.kind === 'client' ? ['The client'] : [...new Set([...(s.who?.employeeIds || []).map((e) => whoNames.get(e)), ...(s.who?.userIds || []).map((u) => whoLogins.get(u))].filter(Boolean))],
            planned: planned.filter((p) => p.step === s.key).map((p) => ({ name: planNames.get(idOf(p.user)) || '', day: p.state === 'done' ? p.doneDay : p.day, state: p.state })),
            mine: s.key === it.step,
          };
        }),
    };
  }
  return {
    item: view,
    owner: { userId: owner.userId, name: owner.name },
    chain,
    history: (it.history || [])
      .slice()
      .reverse()
      .map((h) => ({ at: h.at, by: h.by ? names.get(idOf(h.by)) || h.byName || '' : 'The calendar', action: h.action, from: h.from, to: h.to, note: h.note || '' })),
  };
}

// ---------------------------------------------------------------- changing the plan

async function loadItem(viewer, id) {
  const it = await PlanItem.findById(id);
  if (!it) throw ApiError.notFound('Not found');
  const chart = await org.loadChart();
  const owner = await ownerOr404(it.user);
  const access = await accessTo(viewer, owner, chart);
  return { it, owner, chart, ...access };
}

// The order value for a task dropped on `day` before the task `before` (at the end when none).
async function orderFor(userId, day, before, selfId) {
  const list = await PlanItem.find({ user: userId, state: 'open', day, _id: { $ne: selfId } }).select('order').sort({ order: 1 }).lean();
  if (!list.length) return 0;
  const at = before ? list.findIndex((x) => idOf(x._id) === idOf(before)) : -1;
  if (at < 0) return list[list.length - 1].order + GAP;
  const prev = at > 0 ? list[at - 1].order : list[at].order - 2 * GAP;
  return (prev + list[at].order) / 2;
}

async function earliestNow(it, chart) {
  const today = D.todayKey();
  if (it.kind === 'step') {
    const work = await W.loadWork(chart, { ticketIds: [idOf(it.ticket)] });
    const sameSteps = await PlanItem.find({ kind: 'step', ticket: it.ticket, state: 'open', _id: { $ne: it._id } }).select('step day').lean();
    const stepDays = new Map();
    for (const s of sameSteps) {
      const k = stepKey(idOf(it.ticket), s.step);
      if (!stepDays.has(k)) stepDays.set(k, []);
      stepDays.get(k).push(s.day);
    }
    const s = work.chains.get(idOf(it.ticket))?.chain.find((x) => x.key === it.step);
    return { e: earliestOf(it, { today, chains: work.chains, company: work.company, stepDays, itemDays: new Map() }), step: s, tie: work.chains.get(idOf(it.ticket))?.tie || null };
  }
  const waits = (it.waitsFor || []).length ? await PlanItem.find({ _id: { $in: it.waitsFor } }).select('day state title').lean() : [];
  const itemDays = new Map(waits.map((w) => [idOf(w._id), { day: w.day, state: w.state, title: w.title }]));
  return { e: earliestOf(it, { today, chains: new Map(), company: null, stepDays: new Map(), itemDays }), step: null, tie: null };
}

// A task in words, for a notification: "Reel 3 · Edit (Krsna Sansaar)", a to-do's text.
async function nameOfItem(it) {
  if (it.kind !== 'step') return `“${it.title || 'A task'}”`;
  const t = await Ticket.findById(it.ticket).select(W.SELECT).lean();
  if (!t) return 'A task';
  const label = pipe.stepLabel(t, it.step) || it.step;
  return W.isTaskTicket(t) ? `“${t.title}”` : `${W.typeLabelOf(t)} · ${label}${t.clientName ? ` (${t.clientName})` : ''}`;
}

async function tell(owner, viewer, it, message) {
  await notifications.createForUsers([owner.userId], {
    type: NOTIFICATION_TYPES.PLAN_CHANGED,
    title: `${viewerName(viewer)} changed your task calendar`,
    message,
    ticket: it.ticket || undefined,
  });
}

// Drop a task on a day (or in the buffer, day null), before another task of that day.
async function place(viewer, id, { day, before = null }) {
  const { it, owner, chart, isOwner, manages } = await loadItem(viewer, id);
  if (it.state !== 'open') throw ApiError.conflict('This task is already done');
  const today = D.todayKey();
  const to = day || null;
  if (to && !isDayKey(to)) throw ApiError.badRequest('Choose a day');
  const moving = to !== (it.day || null);
  let warning = null;
  if (moving) {
    if (to && to < today) throw ApiError.badRequest('Choose today or a later day');
    if (it.locked && !manages) {
      const who = it.lockedBy ? (await namesOfUsers([it.lockedBy])).get(idOf(it.lockedBy)) : '';
      throw ApiError.conflict(`${who || 'Your Team Lead'} put this on ${fmtDay(it.day)} and locked it — you can change its order in the day, not its day`);
    }
    const { e, step, tie } = await earliestNow(it, chart);
    if (step?.tied && tie?.day >= today) throw ApiError.conflict(`This is part of the shoot on ${fmtDay(tie.day)} — change the shoot day in Shoots`);
    if (to && e.hard && to < e.day) throw ApiError.conflict(`This comes after ${e.after.label}, planned for ${fmtDay(e.after.day)} — put it on ${fmtDay(e.day)} or later`);
    if (to && !e.hard && e.after && it.kind === 'step' && !step?.current) warning = `It comes after ${e.after.label}, which isn’t planned yet`;
    if (to) {
      const info = (await D.daysFor([owner], to, to)).get(owner.userId).get(to);
      if (info.off) warning = `${fmtDay(to)} is ${info.why === 'sunday' ? 'a Sunday' : info.why === 'holiday' ? `a holiday (${info.label})` : 'a day of leave'} — it counts no working hours`;
    }
  }
  const from = it.day || null;
  it.order = to ? await orderFor(owner.userId, to, before, it._id) : it.order;
  if (moving) {
    it.day = to;
    it.placedBy = isOwner ? 'self' : 'manager';
    it.placedByUser = viewer.id;
    if (!from && to) it.pulledAt = new Date();
    if (it.locked && !to) Object.assign(it, { locked: false, lockedBy: null });
    it.readyNoted = false;
  }
  log(it, { by: viewer.id, byName: viewerName(viewer), action: moving ? (to ? (from ? 'moved' : 'placed') : 'buffered') : 'reordered', from, to });
  await it.save();
  if (moving && manages) await tell(owner, viewer, it, `${await nameOfItem(it)} is now ${to ? `on ${fmtDay(to)}` : 'in your buffer'}${from ? ` (was ${fmtDay(from)})` : ''}.`);
  await syncAll({ force: true });
  return { ok: true, warning };
}

// Keep a task on its day (Team Lead, CEO, admin): the person can still change its order in the day.
async function lock(viewer, id, { locked }) {
  const { it, owner, manages } = await loadItem(viewer, id);
  if (!manages) throw ApiError.forbidden('Only the Team Lead, the CEO and admin lock a task to a day');
  if (it.state !== 'open') throw ApiError.conflict('This task is already done');
  if (locked && !it.day) throw ApiError.conflict('Put it on a day first');
  if (Boolean(it.locked) === Boolean(locked)) return { ok: true };
  Object.assign(it, locked ? { locked: true, lockedBy: viewer.id } : { locked: false, lockedBy: null });
  log(it, { by: viewer.id, byName: viewerName(viewer), action: locked ? 'locked' : 'unlocked', from: it.day, to: it.day });
  await it.save();
  const what = await nameOfItem(it);
  await tell(owner, viewer, it, locked ? `${what} is locked to ${fmtDay(it.day)} — you can change its order in the day.` : `${what} on ${fmtDay(it.day)} is no longer locked.`);
  return { ok: true };
}

// A task written on the calendar itself (by the person, or for them by their Team Lead, the CEO or admin).
async function addOwn(viewer, { userId, title: text, day = null, estimateMin = null, notes = '' }) {
  const chart = await org.loadChart();
  const owner = await ownerOr404(userId || viewer.id);
  const { isOwner } = await accessTo(viewer, owner, chart);
  if (day && (!isDayKey(day) || day < D.todayKey())) throw ApiError.badRequest('Choose today or a later day');
  const it = new PlanItem({
    user: owner.userId,
    employee: owner.employeeId,
    kind: 'own',
    title: text,
    notes,
    day: day || null,
    order: day ? await orderFor(owner.userId, day, null, null) : 0,
    placedBy: isOwner ? 'self' : 'manager',
    placedByUser: viewer.id,
    estimateMin: estimateMin ?? null,
  });
  log(it, { by: viewer.id, byName: viewerName(viewer), action: 'added', to: it.day });
  await it.save();
  if (!isOwner) await tell(owner, viewer, it, `New task: “${text}”${day ? ` on ${fmtDay(day)}` : ' in your buffer'}.`);
  return { ok: true, id: idOf(it._id) };
}

async function edit(viewer, id, { title: text, notes, estimateMin, waitsFor }) {
  const { it, owner } = await loadItem(viewer, id);
  if (it.state !== 'open') throw ApiError.conflict('This task is already done');
  if ((text !== undefined || notes !== undefined) && it.kind !== 'own') throw ApiError.badRequest('Only a task written on the calendar can be renamed — change the piece or the to-do itself');
  if (text !== undefined) it.title = text;
  if (notes !== undefined) it.notes = notes;
  if (estimateMin !== undefined) {
    it.estimateMin = estimateMin;
    log(it, { by: viewer.id, byName: viewerName(viewer), action: 'estimate', note: estimateMin === null ? 'Back to the usual time' : `${estimateMin} min` });
  }
  if (waitsFor !== undefined) {
    const ids = uniq(waitsFor).filter((w) => w !== idOf(it._id));
    const found = ids.length ? await PlanItem.find({ _id: { $in: ids }, user: owner.userId }).select('_id').lean() : [];
    if (found.length !== ids.length) throw ApiError.badRequest('A task can wait only for tasks on the same calendar');
    it.waitsFor = ids;
    log(it, { by: viewer.id, byName: viewerName(viewer), action: 'linked', note: ids.length ? `Waits for ${ids.length} task${ids.length > 1 ? 's' : ''}` : 'Waits for nothing' });
  }
  await it.save();
  return { ok: true };
}

// Tick a task written on the calendar, or a to-do (ticked on its list too). A
// step of a piece is done with its own buttons (My work's Start and Done).
async function setDone(viewer, id, { done }) {
  const { it, isOwner } = await loadItem(viewer, id);
  if (!isOwner) throw ApiError.forbidden('Only the person whose task it is ticks it');
  if (it.kind === 'step') throw ApiError.badRequest('Use the task’s own buttons — Done moves the piece on');
  const today = D.todayKey();
  if (done) {
    if (it.state !== 'open') return { ok: true };
    if (it.kind === 'todo') await todoService.tick(viewer, idOf(it.todo));
    Object.assign(it, { state: 'done', doneAt: new Date(), doneDay: today });
    log(it, { by: viewer.id, byName: viewerName(viewer), action: 'done', from: it.day, to: it.day });
  } else {
    if (it.state !== 'done') return { ok: true };
    if (it.kind === 'todo') await todoService.untick(viewer, idOf(it.todo));
    Object.assign(it, { state: 'open', doneAt: null, doneDay: null, day: it.day && it.day < today ? today : it.day });
    log(it, { by: viewer.id, byName: viewerName(viewer), action: 'reopened' });
  }
  await it.save();
  return { ok: true };
}

// Start the work timer on a task written on the calendar or a to-do (a step
// of a piece starts with its own Start button).
async function start(viewer, id) {
  const { it, isOwner } = await loadItem(viewer, id);
  if (!isOwner) throw ApiError.forbidden('Only the person whose task it is starts it');
  if (it.kind === 'step') throw ApiError.badRequest('Use the task’s own Start button');
  if (it.state !== 'open') throw ApiError.conflict('This task is already done');
  const todo = it.kind === 'todo' ? await TodoItem.findById(it.todo).select('ticket').lean() : null;
  if (todo?.ticket) {
    const t = await Ticket.findById(todo.ticket).select('status').lean();
    if (t?.status === TICKET_STATUS.OPEN) return workLog.start(viewer, { ticketId: idOf(todo.ticket) });
  }
  return workLog.start(viewer, { otherKind: 'internal', note: it.title });
}

async function remove(viewer, id) {
  const { it } = await loadItem(viewer, id);
  if (it.kind !== 'own') throw ApiError.badRequest('Only a task written on the calendar can be removed — the rest comes from the work itself');
  if (it.state === 'gone') return { ok: true };
  Object.assign(it, { state: 'gone', goneReason: 'Removed' });
  log(it, { by: viewer.id, byName: viewerName(viewer), action: 'gone', note: 'Removed' });
  await it.save();
  return { ok: true };
}

// Plan again: every task the calendar placed (not locked, not a shoot's) goes
// back to be placed afresh. What people placed stays.
async function replan(viewer, userId) {
  const chart = await org.loadChart();
  const owner = await ownerOr404(userId || viewer.id);
  await accessTo(viewer, owner, chart);
  const today = D.todayKey();
  const items = await PlanItem.find({ user: owner.userId, state: 'open', placedBy: 'auto', locked: { $ne: true }, day: { $gte: today } });
  for (const it of items) {
    it.day = null;
    log(it, { by: viewer.id, byName: viewerName(viewer), action: 'buffered', note: 'Planned again' });
    // eslint-disable-next-line no-await-in-loop
    await it.save();
  }
  await syncAll({ force: true });
  return { ok: true, moved: items.length };
}

module.exports = { calendar, people, team, item, place, lock, addOwn, edit, setDone, start, remove, replan, syncAll, startWatcher, runSync };

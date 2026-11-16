const Employee = require('../../models/Employee');
const User = require('../../models/User');
const ClientEvent = require('../../models/ClientEvent');
const pipe = require('../../utils/ticketPipeline');
const logger = require('../../utils/logger');
const { TICKET_STATUS } = require('../../config/constants');

// Small shared pieces of the CMS: names, the client timeline, a ticket's
// state as the CMS shows it, and TAT.

const idOf = (v) => (v ? String(v._id || v) : null);
const DAY = 86_400_000;
const nameOf = (e) => (e ? `${e.firstName} ${e.lastName || ''}`.trim() : null);
const codeOf = (number) => `TKT-${String(number).padStart(4, '0')}`;

async function employees(ids) {
  const list = [...new Set(ids.filter(Boolean).map(idOf))];
  if (!list.length) return new Map();
  const rows = await Employee.find({ _id: { $in: list } }).select('firstName lastName designation').lean();
  return new Map(rows.map((e) => [idOf(e._id), { _id: idOf(e._id), name: nameOf(e), designation: e.designation || '' }]));
}

// A login's name: its employee's, else its username.
async function users(ids) {
  const list = [...new Set(ids.filter(Boolean).map(idOf))];
  if (!list.length) return new Map();
  const rows = await User.find({ _id: { $in: list } }).select('username employeeLink').lean();
  const emps = await employees(rows.map((u) => u.employeeLink));
  return new Map(rows.map((u) => [idOf(u._id), { _id: idOf(u._id), name: emps.get(idOf(u.employeeLink))?.name || u.username }]));
}

// The client timeline. Never fails the change it records.
async function logEvent(clientId, user, kind, text, refs = {}) {
  try {
    await ClientEvent.create({ client: clientId, by: user?.id || null, kind, text, ...refs });
  } catch (err) {
    logger.error({ err }, 'Client timeline entry failed');
  }
}

// A ticket as the CMS shows it: where it is, whose it is, and — once it is
// finished — when, which is where a MOM point's or a request's TAT ends.
function ticketBrief(t, people, now = new Date()) {
  if (!t) return null;
  const open = t.status === TICKET_STATUS.OPEN;
  const next = open ? pipe.nextStep(t) : null;
  return {
    _id: idOf(t._id),
    code: codeOf(t.number),
    title: t.title,
    status: t.status,
    pipeline: t.pipeline,
    stageLabel: pipe.stepLabel(t, t.stage),
    nextStepLabel: next ? pipe.stepLabel(t, next.key) : null,
    color: pipe.colorFor(t, now),
    locked: Boolean(t.locked),
    dueAt: t.dueAt,
    isOverdue: open && new Date(t.dueAt) < now,
    completedAt: t.completedAt || null,
    rejectedAt: t.rejectedAt || null,
    owner: people?.get(idOf(t.raisedFor)) || null,
  };
}

// Open, done or dropped — read from the ticket for our points and requests,
// from the record itself for the client's points.
function stateOf({ ticket = null, doneAt = null, owner = 'us' }) {
  if (owner === 'client') return doneAt ? { state: 'done', closedAt: doneAt } : { state: 'open', closedAt: null };
  if (!ticket) return { state: 'open', closedAt: null };
  if (ticket.status === TICKET_STATUS.COMPLETED) return { state: 'done', closedAt: ticket.completedAt || null };
  if (ticket.status === TICKET_STATUS.REJECTED) return { state: 'dropped', closedAt: ticket.rejectedAt || null };
  return { state: 'open', closedAt: null };
}

// Days, to one decimal: how long it took, or how long it has been open.
const days = (from, to = new Date()) => (from ? Math.max(0, Math.round(((new Date(to) - new Date(from)) / DAY) * 10) / 10) : null);

module.exports = { idOf, DAY, nameOf, codeOf, employees, users, logEvent, ticketBrief, stateOf, days };

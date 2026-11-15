const asyncHandler = require('../utils/asyncHandler');
const ticketService = require('../services/ticket.service');
const ticketRepeatService = require('../services/ticketRepeat.service');
const ticketPlanService = require('../services/ticketPlan.service');
const calendarTickets = require('../services/calendarTickets.service');
const taskCalendar = require('../services/taskCalendar.service');

const audit = (req, action, ticket) => {
  req.auditContext = { action, resourceType: 'Ticket', resourceId: ticket._id, metadata: { code: ticket.code } };
};

const meta = asyncHandler(async (req, res) => {
  res.json(await ticketService.meta(req.user));
});

const list = asyncHandler(async (req, res) => {
  // view=row: a page of light rows and the link to the next page.
  if (req.query.view === 'row') return res.json(await ticketService.listRows(req.user, req.query));
  return res.json({ tickets: await ticketService.list(req.user, req.query) });
});

const summary = asyncHandler(async (req, res) => {
  const [tickets, calendarWaiting] = await Promise.all([ticketService.summary(req.user), calendarTickets.countMine(req.user)]);
  res.json({ ...tickets, calendarWaiting });
});

const analysis = asyncHandler(async (req, res) => {
  res.json(await ticketService.analysis(req.user, req.query));
});

const get = asyncHandler(async (req, res) => {
  res.json({ ticket: await ticketService.get(req.user, req.params.id) });
});

const raise = asyncHandler(async (req, res) => {
  const ticket = await ticketService.raise(req.user, req.body);
  // "Repeat": the rule that raises a fresh copy on each date until stopped.
  const rule = await ticketRepeatService.start(req.user, req.body, ticket);
  if (rule) {
    ticket.repeat = { _id: String(rule._id), repeat: rule.repeat, active: true, nextAt: rule.nextAt, raisedCount: 1, stoppedAt: null, canStop: true };
  }
  audit(req, 'ticket.raise', ticket);
  res.status(201).json({ ticket });
});

const stopRepeat = asyncHandler(async (req, res) => {
  const result = await ticketRepeatService.stop(req.user, req.params.id, req.body);
  req.auditContext = { action: 'ticket.repeat.stop', resourceType: 'TicketRepeat', resourceId: req.params.id, metadata: req.body };
  res.json(result);
});

const advance = asyncHandler(async (req, res) => {
  const ticket = await ticketService.advance(req.user, req.params.id, req.body);
  audit(req, 'ticket.advance', ticket);
  res.json({ ticket });
});

const sendBack = asyncHandler(async (req, res) => {
  const ticket = await ticketService.sendBack(req.user, req.params.id, req.body);
  audit(req, 'ticket.sendBack', ticket);
  res.json({ ticket });
});

const reject = asyncHandler(async (req, res) => {
  const ticket = await ticketService.reject(req.user, req.params.id, req.body);
  audit(req, 'ticket.reject', ticket);
  res.json({ ticket });
});

const edit = asyncHandler(async (req, res) => {
  const ticket = await ticketService.edit(req.user, req.params.id, req.body);
  audit(req, 'ticket.edit', ticket);
  res.json({ ticket });
});

const reassign = asyncHandler(async (req, res) => {
  const ticket = await ticketService.reassign(req.user, req.params.id, req.body);
  audit(req, 'ticket.reassign', ticket);
  res.json({ ticket });
});

const comment = asyncHandler(async (req, res) => {
  res.json({ ticket: await ticketService.comment(req.user, req.params.id, req.body) });
});

const addLink = asyncHandler(async (req, res) => {
  res.json({ ticket: await ticketService.addLink(req.user, req.params.id, req.body) });
});

const ceoReview = asyncHandler(async (req, res) => {
  const ticket = await ticketService.ceoReview(req.user, req.params.id, req.body);
  audit(req, 'ticket.ceoReview', ticket);
  res.json({ ticket });
});

// ---- planned ticket work on the Weekly Calendar (each person's own) ----

const plans = asyncHandler(async (req, res) => {
  res.json({ plans: await ticketPlanService.list(req.user, req.query) });
});

const planCreate = asyncHandler(async (req, res) => {
  res.status(201).json({ plan: await ticketPlanService.create(req.user, req.body) });
});

const planUpdate = asyncHandler(async (req, res) => {
  res.json({ plan: await ticketPlanService.update(req.user, req.params.id, req.body) });
});

const planRemove = asyncHandler(async (req, res) => {
  res.json(await ticketPlanService.remove(req.user, req.params.id));
});

// ---- the Task Calendar ----

const taskCalendarView = asyncHandler(async (req, res) => {
  res.json(await taskCalendar.entries(req.user, req.query));
});

// ---- content calendar work, shown as tickets ----

const calendarList = asyncHandler(async (req, res) => {
  res.json({ tickets: await calendarTickets.list(req.user, req.query) });
});

const calendarItem = asyncHandler(async (req, res) => {
  res.json({ ticket: await calendarTickets.getItem(req.user, req.params.id) });
});

const calendarStories = asyncHandler(async (req, res) => {
  res.json({ ticket: await calendarTickets.getStories(req.user, req.params.id) });
});

const calendarAct = (action) =>
  asyncHandler(async (req, res) => {
    res.json({ ticket: await calendarTickets.act(req.user, req.params.id, action, req.body) });
  });

// Work pipelines: starting locked tickets, lineups, hold, and the hours
// confirmed when a step is handed on (ticketHours.service.js).
const ticketHours = require('../services/ticketHours.service');
const start = asyncHandler(async (req, res) => {
  const ticket = await ticketService.start(req.user, req.params.id, req.body);
  audit(req, 'ticket.start', ticket);
  res.json({ ticket });
});
const startMany = asyncHandler(async (req, res) => {
  const tickets = await ticketService.startMany(req.user, req.body);
  req.auditContext = { action: 'ticket.startMany', resourceType: 'Ticket', resourceId: 'many', metadata: { codes: tickets.map((t) => t.code) } };
  // Any that couldn't be started are listed with why; the rest started.
  res.json({ tickets, skipped: tickets.skipped || [] });
});
const pickUp = asyncHandler(async (req, res) => res.json({ ticket: await ticketService.pickUp(req.user, req.params.id) }));
const hold = asyncHandler(async (req, res) => {
  const ticket = await ticketService.hold(req.user, req.params.id, req.body);
  audit(req, 'ticket.hold', ticket);
  res.json({ ticket });
});
const resume = asyncHandler(async (req, res) => res.json({ ticket: await ticketService.resume(req.user, req.params.id, req.body) }));
const estimate = asyncHandler(async (req, res) => res.json(await ticketHours.forStep(req.user, req.params.id)));
const estimates = asyncHandler(async (req, res) => res.json(await ticketHours.forSteps(req.user, String(req.query.ids).split(',').filter(Boolean))));
const advanceMany = asyncHandler(async (req, res) => {
  const out = await ticketHours.advanceMany(req.user, req.body.ids, req.body);
  req.auditContext = { action: 'ticket.advanceMany', resourceType: 'Ticket', resourceId: 'many', metadata: { count: out.advanced } };
  res.json(out);
});
// The same change to several tickets — { tickets, skipped: [{ id, reason }] }.
const batchEdit = asyncHandler(async (req, res) => {
  const out = await ticketService.editMany(req.user, req.body);
  req.auditContext = { action: 'ticket.editMany', resourceType: 'Ticket', resourceId: 'many', metadata: { codes: out.tickets.map((t) => t.code), skipped: out.skipped.length } };
  res.json(out);
});
const batchReassign = asyncHandler(async (req, res) => {
  const out = await ticketService.reassignMany(req.user, req.body);
  req.auditContext = { action: 'ticket.reassignMany', resourceType: 'Ticket', resourceId: 'many', metadata: { codes: out.tickets.map((t) => t.code), field: req.body.field, skipped: out.skipped.length } };
  res.json(out);
});
const batchHold = asyncHandler(async (req, res) => {
  const out = await ticketService.holdMany(req.user, req.body);
  req.auditContext = { action: 'ticket.holdMany', resourceType: 'Ticket', resourceId: 'many', metadata: { codes: out.tickets.map((t) => t.code), skipped: out.skipped.length } };
  res.json(out);
});
const pendingHours = asyncHandler(async (req, res) => res.json(await ticketHours.pending(req.user)));
const confirmHours = asyncHandler(async (req, res) => res.json(await ticketHours.confirm(req.user, req.params.id, req.body)));

module.exports = {
  start,
  startMany,
  pickUp,
  hold,
  resume,
  estimate,
  estimates,
  advanceMany,
  batchEdit,
  batchReassign,
  batchHold,
  pendingHours,
  confirmHours,
  meta,
  list,
  summary,
  analysis,
  get,
  raise,
  stopRepeat,
  advance,
  sendBack,
  reject,
  edit,
  reassign,
  comment,
  addLink,
  ceoReview,
  taskCalendarView,
  plans,
  planCreate,
  planUpdate,
  planRemove,
  calendarList,
  calendarItem,
  calendarStories,
  calendarAdvance: calendarAct('advance'),
  calendarSendBack: calendarAct('send-back'),
  calendarReject: calendarAct('reject'),
};

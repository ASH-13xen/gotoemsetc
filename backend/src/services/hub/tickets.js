const Ticket = require('../../models/Ticket');
const ApiError = require('../../utils/ApiError');
const cw = require('../../utils/clientWork');
const { istParts, istInstant } = require('../../utils/istDate');
const { TICKET_PIPELINE, TICKET_STATUS, HUB_ITEM_KIND } = require('../../config/constants');
const access = require('./access');

// Turning a MOM point or a client request into its ticket in Task
// Management: a task for someone (General), an extra reel/post/story in the
// client's month, or a ticket already open for the client. The ticket keeps
// where it came from (`origin`); the point or request reads its state back
// from the ticket.

const ticketService = () => require('../ticket.service');
const clientWork = () => require('../clientWork.service');
const idOf = access.idOf;
const DAY = 86_400_000;

// A week on from the later of now and `from`, at the end of the working day.
function defaultDue(from = new Date()) {
  const base = new Date(Math.max(Date.now(), new Date(from).getTime()) + 7 * DAY);
  const p = istParts(base);
  return istInstant(p.year, p.month, p.day, 18, 30);
}

// Checks one point/request before anything is made, so a MOM with a bad
// point makes nothing at all.
function check(user, ctx, input) {
  const kind = input.kind || HUB_ITEM_KIND.TASK;
  if (kind === HUB_ITEM_KIND.CONTENT) {
    if (!clientWork().canPlan(user)) throw ApiError.forbidden('Only HR, the Team Lead, the CEO and admin add an extra reel, post or story');
    if (!cw.typeOf(input.contentType)) throw ApiError.badRequest('Choose a reel, post, story or festive story');
    return;
  }
  if (kind === HUB_ITEM_KIND.EXISTING) {
    if (!input.ticketId) throw ApiError.badRequest('Choose the ticket it is about');
    return;
  }
  if (!input.assignee) throw ApiError.badRequest(`Choose who “${input.text}” is for`);
  const { ids, anyone } = access.assignableIds(user, ctx.chart, ctx.client, ctx.month);
  if (!anyone && !ids.has(idOf(input.assignee))) throw ApiError.badRequest(`“${input.text}” can go to someone in ${ctx.client.name}'s team`);
  if (input.dueAt && new Date(input.dueAt) < new Date(Date.now() - 60_000)) throw ApiError.badRequest(`“${input.text}”: pick a due date from today on`);
}

// Makes (or finds) the ticket. Returns the ticket document.
async function make(user, ctx, input, { origin, description, from = new Date() }) {
  const kind = input.kind || HUB_ITEM_KIND.TASK;
  const { client } = ctx;
  if (kind === HUB_ITEM_KIND.EXISTING) {
    const t = await Ticket.findById(input.ticketId);
    if (!t || idOf(t.client) !== idOf(client._id)) throw ApiError.badRequest(`That ticket isn't one of ${client.name}'s`);
    if (t.status !== TICKET_STATUS.OPEN) throw ApiError.badRequest(`${t.title} is already finished`);
    return t;
  }
  if (kind === HUB_ITEM_KIND.CONTENT) {
    const { made } = await clientWork().addExtraTicket(user, client._id, cw.currentMonthKey(), input.contentType, { origin });
    return Ticket.findById(made._id);
  }
  return ticketService().raise(
    user,
    {
      title: input.text.trim().slice(0, 160),
      description,
      pipeline: TICKET_PIPELINE.GENERAL,
      raisedFor: input.assignee,
      dueAt: input.dueAt ? new Date(input.dueAt) : defaultDue(from),
      clientName: client.name,
      quadrant: input.quadrant || null,
    },
    // The person comes from the client's team (checked above), not the
    // raiser's own box — as a client's month makes its tickets.
    { system: true, bare: true, chart: ctx.chart, extra: { client: client._id, origin } }
  );
}

module.exports = { check, make, defaultDue };

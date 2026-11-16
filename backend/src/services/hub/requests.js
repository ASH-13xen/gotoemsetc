const mongoose = require('mongoose');
const ClientRequest = require('../../models/ClientRequest');
const Ticket = require('../../models/Ticket');
const User = require('../../models/User');
const ApiError = require('../../utils/ApiError');
const { HUB_ITEM_KIND, HUB_REQUEST_VIA, TICKET_PIPELINE, USER_ROLES } = require('../../config/constants');
const org = require('../orgHierarchy.service');
const access = require('./access');
const hubTickets = require('./tickets');
const { idOf, employees, users, logEvent, ticketBrief, stateOf, days } = require('./common');

// Client requests: something a client asked for outside a meeting. Logged
// by our people now (from WhatsApp, a call, an email…), from the client's
// portal later. Each becomes its ticket at once; its state is the ticket's,
// and its TAT runs from when it reached us to the ticket being done.

const TICKET_FIELDS = 'number title status pipeline stage customSteps isSentBack isRejected locked dueAt completedAt rejectedAt raisedFor client';
const VIA_LABEL = { whatsapp: 'WhatsApp', call: 'a call', email: 'email', meeting: 'a meeting', portal: 'their portal', other: 'another way' };
const fmtDate = (d) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

async function views(rows, { names = null } = {}) {
  const tickets = await Ticket.find({ _id: { $in: rows.map((r) => r.ticket).filter(Boolean) } }).select(TICKET_FIELDS).lean();
  const byId = new Map(tickets.map((t) => [idOf(t._id), t]));
  const people = await employees(tickets.map((t) => t.raisedFor));
  const loggers = await users(rows.map((r) => r.loggedBy));
  const now = new Date();
  return rows.map((r) => {
    const t = byId.get(idOf(r.ticket)) || null;
    const { state, closedAt } = stateOf({ ticket: t });
    return {
      _id: idOf(r._id),
      client: names ? names.get(idOf(r.client)) || null : idOf(r.client),
      text: r.text,
      details: r.details || '',
      via: r.via,
      viaLabel: VIA_LABEL[r.via] || r.via,
      requestedBy: r.requestedBy || '',
      receivedAt: r.receivedAt,
      source: r.source,
      kind: r.kind,
      contentType: r.contentType || null,
      state: r.removedAt ? 'removed' : state,
      closedAt,
      tatDays: closedAt ? days(r.receivedAt, closedAt) : null,
      ageDays: state === 'open' && !r.removedAt ? days(r.receivedAt, now) : null,
      unlinked: !r.ticket,
      ticket: ticketBrief(t, people, now),
      loggedBy: loggers.get(idOf(r.loggedBy)) || null,
      removeReason: r.removedAt ? r.removeReason || '' : undefined,
    };
  });
}

async function list(user, { clientId = null, state = 'open' } = {}) {
  const s = await access.scope(user);
  const ids = s.clients.map((c) => c._id).filter((id) => !clientId || idOf(id) === idOf(clientId));
  if (clientId && !ids.length) throw ApiError.notFound('Client not found');
  const rows = await ClientRequest.find({ client: { $in: ids }, removedAt: null }).sort({ receivedAt: -1 }).lean();
  const names = new Map(s.clients.map((c) => [idOf(c._id), { _id: idOf(c._id), name: c.name, logoUrl: c.logoUrl || '' }]));
  const all = await views(rows, { names });
  return { requests: state === 'all' ? all : all.filter((r) => r.state === state) };
}

async function log(user, clientId, input) {
  const ctx = await access.client(user, clientId);
  const receivedAt = input.receivedAt ? new Date(input.receivedAt) : new Date();
  if (receivedAt > new Date(Date.now() + 60_000)) throw ApiError.badRequest('When it reached us can’t be in the future');
  const one = { ...input, text: input.text, kind: input.kind || HUB_ITEM_KIND.TASK };
  hubTickets.check(user, ctx, one);
  const _id = new mongoose.Types.ObjectId();
  const via = input.via || HUB_REQUEST_VIA.WHATSAPP;
  const asked = [input.requestedBy?.trim() ? `${input.requestedBy.trim()} asked` : 'Asked', `on ${VIA_LABEL[via] || via}, ${fmtDate(receivedAt)}.`].join(' ');
  const t = await hubTickets.make(user, ctx, one, {
    origin: { kind: 'request', request: _id },
    description: [`${ctx.client.name}'s request. ${asked}`, input.details?.trim() || ''].filter(Boolean).join('\n\n'),
    from: receivedAt,
  });
  const r = await ClientRequest.create({
    _id,
    client: ctx.client._id,
    text: input.text.trim(),
    details: input.details?.trim() || '',
    via,
    requestedBy: input.requestedBy?.trim() || '',
    receivedAt,
    source: 'staff',
    kind: one.kind,
    contentType: one.contentType || null,
    ticket: t._id,
    loggedBy: user.id,
  });
  await logEvent(ctx.client._id, user, 'request', `Request logged: ${r.text}`, { request: r._id, ticket: t._id });
  return { request: (await views([r.toObject()]))[0] };
}

// Takes a request off the list — it stays on record, with why; its ticket is
// left as it is.
async function remove(user, id, reason) {
  const r = await ClientRequest.findById(id);
  if (!r) throw ApiError.notFound('Request not found');
  const ctx = await access.client(user, r.client);
  if (!r.removedAt) {
    r.removedAt = new Date();
    r.removedBy = user.id;
    r.removeReason = reason.trim();
    await r.save();
    await logEvent(ctx.client._id, user, 'request', `Request taken off: ${r.text} — ${r.removeReason}`, { request: r._id });
  }
  return { request: (await views([r.toObject()]))[0] };
}

// ---------------------------------------------------------------- from the client's portal

// The login that raises a portal request's ticket — there is no person of ours behind it.
async function portalActor() {
  const u = await User.findOne({ role: USER_ROLES.ADMIN, isActive: true }).sort({ createdAt: 1 });
  return u ? { id: u._id, username: u.username, role: u.role, roles: [u.role], employeeLink: u.employeeLink || null, displayName: 'Client portal' } : null;
}

// Who a portal request goes to: the client's point of contact, else the month
// plan's Content Manager, else the head of the client's team.
async function portalAssignee(c) {
  const months = await access.latestMonths([c._id]);
  const cm = months.get(idOf(c._id)) || null;
  const direct = idOf(c.pointOfContact) || idOf(cm?.contentManager) || idOf(cm?.people?.contentManager?.[0]);
  if (direct) return direct;
  const team = access.teamOf(c, cm);
  if (!team) return null;
  return org.teamHeads(await org.loadChart(), team)[0] || null;
}

// A request the client made themselves. Its ticket goes to whoever looks
// after them; with nobody to give it to, it waits in the CMS, unlinked.
async function fromPortal(c, { text, details, requestedBy }) {
  const t = String(text || '').trim().slice(0, 300);
  if (!t) throw ApiError.badRequest('Write what you need');
  const more = String(details || '').trim().slice(0, 5000);
  const now = new Date();
  const _id = new mongoose.Types.ObjectId();
  const [assignee, actor] = await Promise.all([portalAssignee(c), portalActor()]);
  let ticket = null;
  if (assignee && actor) {
    try {
      ticket = await require('../ticket.service').raise(
        actor,
        {
          title: t,
          description: [`${c.name}'s request from their portal. ${requestedBy} asked on ${fmtDate(now)}.`, more].filter(Boolean).join('\n\n'),
          pipeline: TICKET_PIPELINE.GENERAL,
          raisedFor: assignee,
          approver: assignee,
          dueAt: hubTickets.defaultDue(now),
          clientName: c.name,
        },
        { system: true, bare: true, extra: { client: c._id, origin: { kind: 'request', request: _id } } }
      );
    } catch (err) {
      require('../../utils/logger').error({ err }, 'Ticket for a portal request failed');
    }
  }
  const r = await ClientRequest.create({
    _id,
    client: c._id,
    text: t,
    details: more,
    via: HUB_REQUEST_VIA.PORTAL,
    requestedBy,
    receivedAt: now,
    source: 'portal',
    kind: HUB_ITEM_KIND.TASK,
    ticket: ticket?._id || null,
    loggedBy: null,
  });
  await logEvent(c._id, null, 'request', `${requestedBy} asked from the portal: ${t}`, { request: r._id, ...(ticket ? { ticket: ticket._id } : {}) });
  return r;
}

// A request with no ticket yet (a portal request nobody could be given) — made now.
async function makeTicket(user, id, input) {
  const r = await ClientRequest.findById(id);
  if (!r || r.removedAt) throw ApiError.notFound('Request not found');
  const ctx = await access.client(user, r.client);
  if (r.ticket) throw ApiError.badRequest('This request already has its ticket');
  const one = { ...input, text: r.text };
  hubTickets.check(user, ctx, one);
  const t = await hubTickets.make(user, ctx, one, {
    origin: { kind: 'request', request: r._id },
    description: [`${ctx.client.name}'s request. ${r.requestedBy ? `${r.requestedBy} asked` : 'Asked'} on ${VIA_LABEL[r.via] || r.via}, ${fmtDate(r.receivedAt)}.`, r.details || ''].filter(Boolean).join('\n\n'),
    from: r.receivedAt,
  });
  r.ticket = t._id;
  r.kind = one.kind || HUB_ITEM_KIND.TASK;
  r.contentType = one.contentType || null;
  await r.save();
  return { request: (await views([r.toObject()]))[0] };
}

module.exports = { list, log, remove, views, fromPortal, makeTicket };

const Ticket = require('../../models/Ticket');
const TicketEvent = require('../../models/TicketEvent');
const ApiError = require('../../utils/ApiError');
const cw = require('../../utils/clientWork');
const pipe = require('../../utils/ticketPipeline');
const { TICKET_STATUS, TICKET_EVENT: EV } = require('../../config/constants');
const access = require('./access');
const { idOf, employees, logEvent, ticketBrief, days } = require('./common');

// Client approvals in the CMS. Reels, posts and festive stories go to the
// client once the TL/CEO has approved them (config/workPipelines.js): the SMM
// or Content Manager sends the link ("Sent to client"), and the client
// approves it or asks for changes in their portal (services/portal/data.js →
// ticket.service clientDecision). Changes send it back to its maker, so the
// Content Manager and the TL approve it again on its way back out. When the
// client says so elsewhere (a call, WhatsApp), our people record it here.
//
// It is the ticket's own steps — Task Management shows the same thing.

const ticketService = () => require('../ticket.service');
const CONTENT = { 'deliverable.type': { $in: cw.CONTENT_TYPE_KEYS }, 'deliverable.removed': { $ne: true } };
const HOW = ['call', 'WhatsApp', 'email', 'in person', 'meeting'];

const typeLabel = (t) => {
  const type = cw.typeOf(t.deliverable?.type);
  return type ? `${type.label}${t.deliverable?.index ? ` ${t.deliverable.index}` : ''}${t.deliverable?.extra ? ' (extra)' : ''}` : t.title;
};

// What went to the client and what came back, per ticket, oldest first:
// each link sent (a version), and each answer — approved, or changes asked.
async function threads(ticketIds) {
  if (!ticketIds.length) return new Map();
  const events = await TicketEvent.find({
    ticket: { $in: ticketIds },
    $or: [
      { type: { $in: [EV.ADVANCED, EV.RESTARTED] }, toStage: { $in: ['sent_to_client', 'client_approved'] } },
      { type: EV.SENT_BACK, fromStage: 'sent_to_client' },
    ],
  })
    .sort({ at: 1 })
    .lean();
  const out = new Map();
  for (const e of events) {
    const key = idOf(e.ticket);
    const list = out.get(key) || [];
    const viaPortal = Boolean(e.meta?.viaPortal);
    const by = String(e.byName || '').replace(/ \(client\)$/, '');
    if (e.type === EV.SENT_BACK) list.push({ kind: 'changes', at: e.at, by, viaPortal, note: e.note || '' });
    else if (e.toStage === 'client_approved') list.push({ kind: 'approved', at: e.at, by, viaPortal, note: e.note || '' });
    else list.push({ kind: 'sent', at: e.at, by, link: e.meta?.link || null, note: e.note || '', version: list.filter((x) => x.kind === 'sent').length + 1 });
    out.set(key, list);
  }
  return out;
}

// What the client is asked to approve, with what goes out with it.
const postOf = (t) => ({
  caption: t.post?.caption || '',
  hashtags: t.post?.hashtags || '',
  audio: t.post?.audio || '',
  collabs: t.post?.collabs || '',
  tags: t.post?.tags || '',
  location: t.post?.location || '',
  platforms: t.post?.platforms || [],
  coverUrl: t.post?.coverUrl || '',
});

// ---------------------------------------------------------------- the list

// Ready to send (the TL/CEO approved it), waiting on the client, and what
// clients answered lately — for one client, a team's, or all this person sees.
async function list(user, { clientId = null, teamId = null } = {}) {
  const s = await access.scope(user);
  let clients = s.clients;
  if (clientId) clients = clients.filter((c) => idOf(c._id) === idOf(clientId));
  else if (teamId) clients = clients.filter((c) => access.teamOf(c, s.months.get(idOf(c._id))) === idOf(teamId));
  const byId = new Map(clients.map((c) => [idOf(c._id), c]));
  const ids = [...byId.keys()];
  if (!ids.length) return { ready: [], waiting: [], recent: [], how: HOW };

  const now = new Date();
  const open = await Ticket.find({ client: { $in: ids }, ...CONTENT, status: TICKET_STATUS.OPEN, stage: { $in: ['lead_approved', 'sent_to_client'] } }).lean();
  const ready = open.filter((t) => !t.locked && pipe.nextStep(t)?.key === 'sent_to_client');
  const waiting = open.filter((t) => !t.locked && pipe.nextStep(t)?.key === 'client_approved');
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const answered = await TicketEvent.find({
    at: { $gte: since },
    $or: [
      { type: EV.ADVANCED, toStage: 'client_approved' },
      { type: EV.SENT_BACK, fromStage: 'sent_to_client' },
    ],
  })
    .sort({ at: -1 })
    .limit(400)
    .lean();
  const answeredTickets = await Ticket.find({ _id: { $in: answered.map((e) => e.ticket) }, client: { $in: ids } }).select('number title status pipeline stage customSteps locked dueAt completedAt rejectedAt raisedFor client deliverable postAt scheduledFor parkedIn isSentBack').lean();
  const aById = new Map(answeredTickets.map((t) => [idOf(t._id), t]));

  const shown = [...ready, ...waiting];
  const [thread, people] = await Promise.all([threads(shown.map((t) => t._id)), employees([...shown, ...answeredTickets].map((t) => t.raisedFor))]);
  const chart = s.chart;
  const view = async (t) => {
    const ctx = await ticketService().actingContext(user, t, chart);
    const th = thread.get(idOf(t._id)) || [];
    const lastSent = [...th].reverse().find((x) => x.kind === 'sent') || null;
    const lastChanges = [...th].reverse().find((x) => x.kind === 'changes') || null;
    const c = byId.get(idOf(t.client));
    return {
      ...ticketBrief(t, people, now),
      client: c ? { _id: idOf(c._id), name: c.name, logoUrl: c.logoUrl || '' } : null,
      type: t.deliverable?.type || null,
      typeLabel: typeLabel(t),
      postAt: t.postAt || t.scheduledFor || null,
      post: { ...postOf(t), mediaUrl: t.post?.mediaUrl || '' },
      round: th.filter((x) => x.kind === 'sent').length + (pipe.nextStep(t)?.key === 'sent_to_client' ? 1 : 0),
      waitingSince: t.metrics?.lastMovedAt || t.updatedAt,
      waitingDays: days(t.metrics?.lastMovedAt || t.updatedAt, now),
      lastSent,
      lastChanges,
      thread: th,
      canAct: Boolean(ctx.canAct),
    };
  };
  const recent = answered
    .filter((e) => aById.has(idOf(e.ticket)))
    .slice(0, 40)
    .map((e) => {
      const t = aById.get(idOf(e.ticket));
      const c = byId.get(idOf(t.client));
      return {
        _id: idOf(e._id),
        ticket: { _id: idOf(t._id), code: ticketBrief(t, people, now).code, typeLabel: typeLabel(t), stageLabel: pipe.stepLabel(t, t.stage) },
        client: c ? { _id: idOf(c._id), name: c.name } : null,
        kind: e.type === EV.SENT_BACK ? 'changes' : 'approved',
        at: e.at,
        by: String(e.byName || '').replace(/ \(client\)$/, ''),
        viaPortal: Boolean(e.meta?.viaPortal),
        note: e.note || '',
      };
    });
  const order = (a, b) => new Date(a.postAt || '2999-01-01') - new Date(b.postAt || '2999-01-01');
  return {
    ready: (await Promise.all(ready.map(view))).sort(order),
    waiting: (await Promise.all(waiting.map(view))).sort((a, b) => new Date(a.waitingSince) - new Date(b.waitingSince)),
    recent,
    how: HOW,
  };
}

// ---------------------------------------------------------------- acting on one

async function ticketFor(user, id) {
  const t = await Ticket.findById(id).select('client title deliverable number pipeline stage').lean();
  if (!t || !t.client) throw ApiError.notFound('Ticket not found');
  const { client } = await access.client(user, t.client);
  return { t, client };
}

// Send it to the client: the link to what they see (a Drive file, a video).
async function send(user, id, { link, note }) {
  const { t, client } = await ticketFor(user, id);
  if (pipe.nextStep(t)?.key !== 'sent_to_client') throw ApiError.conflict('This is not ready to send to the client — refresh to see where it is');
  const view = await ticketService().advance(user, id, { link, note });
  await logEvent(client._id, user, 'approval', `${typeLabel(t)} sent to the client for approval`, { ticket: t._id });
  return { ticket: view };
}

// The client's word given elsewhere — approved, or changes — recorded by us.
async function record(user, id, { approved, note, how }) {
  const { t, client } = await ticketFor(user, id);
  if (pipe.nextStep(t)?.key !== 'client_approved') throw ApiError.conflict('This is not waiting on the client — refresh to see where it is');
  const said = String(note || '').trim();
  if (!approved && !said) throw ApiError.badRequest('Write the changes the client asked for');
  const actingAs = `On the client’s word${how ? ` (${how})` : ''}`;
  const view = approved
    ? await ticketService().advance(user, id, { note: said }, { actingAs })
    : await ticketService().sendBack(user, id, { note: said }, { actingAs });
  await logEvent(client._id, user, 'approval', approved ? `${typeLabel(t)}: the client approved it${how ? ` (${how})` : ''}` : `${typeLabel(t)}: the client asked for changes${how ? ` (${how})` : ''} — ${said}`, { ticket: t._id });
  return { ticket: view };
}

module.exports = { list, send, record, threads, postOf, typeLabel, HOW };

const TaskClient = require('../../models/TaskClient');
const Ticket = require('../../models/Ticket');
const TicketEvent = require('../../models/TicketEvent');
const Meeting = require('../../models/Meeting');
const MomItem = require('../../models/MomItem');
const ClientRequest = require('../../models/ClientRequest');
const ShootSession = require('../../models/ShootSession');
const Invoice = require('../../models/Invoice');
const Portal = require('../../models/Portal');
const User = require('../../models/User');
const ApiError = require('../../utils/ApiError');
const cw = require('../../utils/clientWork');
const pipe = require('../../utils/ticketPipeline');
const org = require('../orgHierarchy.service');
const notificationService = require('../notification.service');
const logger = require('../../utils/logger');
const { TICKET_STATUS, TICKET_EVENT, MEETING_STATUS, HUB_ITEM_OWNER, INVOICE_STATUS, NOTIFICATION_TYPES } = require('../../config/constants');
const access = require('../hub/access');
const { idOf, employees, logEvent, stateOf, days } = require('../hub/common');
const portalTheme = require('./theme');

// What a client sees in their portal — only their own, and only what is
// meant for them: their month, what goes out when, their meetings and MOMs,
// what they owe us, their requests, the work, shoots, invoices. Never our
// internal steps, who is late inside, hours or costs.

const CONTENT = { 'deliverable.type': { $in: cw.CONTENT_TYPE_KEYS }, 'deliverable.removed': { $ne: true } };
const TICKET_FIELDS = 'number title status pipeline stage customSteps locked dueAt completedAt rejectedAt client deliverable postAt scheduledFor parkedIn parkedUntil links post';

async function clientOf(portal) {
  const c = await TaskClient.findOne({ _id: portal.client, isDeleted: { $ne: true } }).lean();
  if (!c) throw ApiError.unauthorized('Please sign in again');
  return c;
}

// A piece of work as the client sees it.
function stateLabel(t) {
  if (t.status === TICKET_STATUS.COMPLETED) return t.deliverable?.type ? 'Posted' : 'Done';
  if (t.status === TICKET_STATUS.REJECTED) return 'Not going ahead';
  if (t.locked) return 'Planned';
  if (pipe.nextStep(t)?.key === 'client_approved') return 'Waiting for your approval';
  if (pipe.nextStep(t)?.key === 'uploaded') return 'Scheduled';
  return 'Being made';
}
const typeLabel = (t) => {
  const type = cw.typeOf(t.deliverable?.type);
  return type ? `${type.label}${t.deliverable?.index ? ` ${t.deliverable.index}` : ''}` : t.title;
};
const postedLink = (t) => (t.links || []).filter((l) => l.label === pipe.stepLabel(t, 'uploaded')).pop()?.url || null;
// Its caption once it has passed our own checks (scheduled or posted).
function postView(t) {
  const state = stateLabel(t);
  const shown = state === 'Scheduled' || state === 'Posted';
  return {
    _id: idOf(t._id),
    type: t.deliverable?.type || null,
    label: typeLabel(t),
    postAt: t.postAt || t.scheduledFor || null,
    state,
    postedLink: postedLink(t),
    postedAt: t.status === TICKET_STATUS.COMPLETED ? t.completedAt : null,
    caption: shown ? t.post?.caption || '' : '',
    hashtags: shown ? t.post?.hashtags || '' : '',
    platforms: t.post?.platforms || [],
  };
}

// Our point of contact: the one set on the client, else the month plan's Content Manager.
async function pointOfContact(c) {
  const months = await access.latestMonths([c._id]);
  const cm = months.get(idOf(c._id)) || null;
  const id = idOf(c.pointOfContact) || idOf(cm?.contentManager) || idOf(cm?.people?.contentManager?.[0]) || null;
  const team = access.teamOf(c, cm);
  return { id, cm, team };
}

// Tell our people what the client did: their point of contact and the team's heads.
async function tellTeam(c, { title, message, meeting = null, also = [] }) {
  try {
    const { id: poc, team } = await pointOfContact(c);
    const chart = team ? await org.loadChart() : null;
    const heads = team ? org.teamHeads(chart, team) : [];
    const users = await User.find({ employeeLink: { $in: [poc, ...heads].filter(Boolean) }, isActive: true }).select('_id').lean();
    const to = [...new Set([...users.map((u) => idOf(u._id)), ...also.filter(Boolean).map(idOf)])];
    if (to.length) await notificationService.createForUsers(to, { type: NOTIFICATION_TYPES.HUB_CLIENT_ACTION, title, message, ...(meeting ? { meeting } : {}) });
  } catch (err) {
    logger.error({ err }, 'Telling the team about a portal action failed');
  }
}

const cleanName = (name) => String(name || '').trim().slice(0, 80);
function needName(name) {
  const n = cleanName(name);
  if (!n) throw ApiError.badRequest('Say who you are — the portal login is shared');
  return n;
}

// ---------------------------------------------------------------- the look and who they are

// Before signing in: the client's name and look, for their login page.
async function publicLook(slug) {
  const portal = await Portal.findOne({ slug: String(slug || '').toLowerCase().trim(), active: true }).lean();
  const c = portal ? await TaskClient.findOne({ _id: portal.client, isDeleted: { $ne: true } }).select('name brandName logoUrl').lean() : null;
  if (!portal || !c) throw ApiError.notFound('There is no portal at this address');
  return { name: c.name, brandName: c.brandName || '', theme: portalTheme.forClient(portal.theme, c) };
}

async function me(portal) {
  const c = await clientOf(portal);
  const p = await Portal.findById(portal.id).lean();
  const { id: poc, team } = await pointOfContact(c);
  const names = await employees([poc]);
  const chart = team ? await org.loadChart() : null;
  // In a staff preview of the draft look, the draft.
  const theme = portalTheme.forClient(portal.draft && p.themeDraft ? p.themeDraft : p.theme, c);
  return {
    client: { name: c.name, brandName: c.brandName || '', logoUrl: c.logoUrl || '', instagramHandle: c.instagramHandle || '', website: c.website || '' },
    contact: poc ? { name: names.get(poc)?.name || '', role: names.get(poc)?.designation || '' } : null,
    // Their own people — offered when the shared login asks who is doing something.
    people: (c.contacts || []).map((x) => x.name).filter(Boolean),
    team: team ? chart.byId.get(team)?.title || '' : '',
    theme,
    view: portal.view,
    slug: portal.slug,
  };
}

// ---------------------------------------------------------------- home

async function home(portal) {
  const c = await clientOf(portal);
  const key = cw.currentMonthKey();
  const now = new Date();
  const [tickets, mine, requests, meetings] = await Promise.all([
    Ticket.find({ client: c._id, ...CONTENT, status: { $ne: TICKET_STATUS.REJECTED } }).select(TICKET_FIELDS).sort({ postAt: 1 }).lean(),
    MomItem.find({ client: c._id, removedAt: null }).lean(),
    ClientRequest.find({ client: c._id, removedAt: null }).select('ticket').lean(),
    Meeting.find({ client: c._id, isDeleted: { $ne: true }, status: { $ne: MEETING_STATUS.CANCELLED } }).sort({ scheduledAt: -1 }).lean(),
  ]);
  const month = tickets.filter((t) => t.deliverable?.month === key);
  const types = cw.CONTENT_TYPES.map((type) => {
    const list = month.filter((t) => t.deliverable.type === type.key);
    return { key: type.key, label: type.plural, total: list.length, posted: list.filter((t) => t.status === TICKET_STATUS.COMPLETED).length, scheduled: list.filter((t) => stateLabel(t) === 'Scheduled').length };
  }).filter((t) => t.total);
  const linked = await Ticket.find({ _id: { $in: [...mine, ...requests].map((x) => x.ticket).filter(Boolean) } }).select('status completedAt rejectedAt').lean();
  const tById = new Map(linked.map((t) => [idOf(t._id), t]));
  const ours = [...mine.filter((i) => i.owner === HUB_ITEM_OWNER.US), ...requests].filter((x) => stateOf({ ticket: tById.get(idOf(x.ticket)) }).state === 'open').length;
  const theirs = mine.filter((i) => i.owner === HUB_ITEM_OWNER.CLIENT && !i.doneAt);
  const next = meetings.filter((m) => new Date(m.scheduledAt) > now).pop() || null;
  const lastMom = meetings.find((m) => m.mom?.writtenAt) || null;
  const toApprove = tickets.filter((t) => t.status === TICKET_STATUS.OPEN && stateLabel(t) === 'Waiting for your approval');
  return {
    toApprove: toApprove.length,
    month: { key, label: cw.monthLabel(key), types, total: month.length, posted: month.filter((t) => t.status === TICKET_STATUS.COMPLETED).length },
    upcoming: tickets
      .filter((t) => t.status === TICKET_STATUS.OPEN && (t.postAt || t.scheduledFor) && new Date(t.postAt || t.scheduledFor) >= now)
      .sort((a, b) => new Date(a.postAt || a.scheduledFor) - new Date(b.postAt || b.scheduledFor))
      .slice(0, 5)
      .map(postView),
    recent: tickets
      .filter((t) => t.status === TICKET_STATUS.COMPLETED)
      .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt))
      .slice(0, 6)
      .map(postView),
    needFromYou: theirs.sort((a, b) => new Date(a.agreedAt) - new Date(b.agreedAt)).map((i) => ({ _id: idOf(i._id), text: i.text, who: i.clientOwner || '', dueAt: i.dueAt, since: i.agreedAt, ageDays: days(i.agreedAt, now) })),
    weAreOn: ours,
    nextMeeting: next ? { _id: idOf(next._id), title: next.title || 'Meeting', scheduledAt: next.scheduledAt, meetingType: next.meetingType, meetingLink: next.meetingLink || '', location: next.location || '' } : null,
    lastMom: lastMom ? { _id: idOf(lastMom._id), title: lastMom.title || 'Meeting', scheduledAt: lastMom.scheduledAt, ack: lastMom.mom.ack?.at ? { agreed: lastMom.mom.ack.agreed, name: lastMom.mom.ack.name, at: lastMom.mom.ack.at } : null } : null,
  };
}

// ---------------------------------------------------------------- the calendar and the work

async function calendar(portal, { from, to }) {
  const c = await clientOf(portal);
  const start = new Date(from);
  const end = new Date(to);
  if (!(end > start) || end - start > 62 * 86_400_000) throw ApiError.badRequest('Choose up to two months');
  const tickets = await Ticket.find({ client: c._id, ...CONTENT, status: { $ne: TICKET_STATUS.REJECTED }, $or: [{ postAt: { $gte: start, $lte: end } }, { postAt: null, scheduledFor: { $gte: start, $lte: end } }] })
    .select(TICKET_FIELDS)
    .lean();
  return { posts: tickets.map(postView).sort((a, b) => new Date(a.postAt) - new Date(b.postAt)) };
}

async function work(portal) {
  const c = await clientOf(portal);
  const tickets = await Ticket.find({ client: c._id, ...CONTENT, status: TICKET_STATUS.COMPLETED }).select(TICKET_FIELDS).sort({ completedAt: -1 }).limit(500).lean();
  const months = new Map();
  for (const t of tickets) {
    const k = t.deliverable?.month || cw.currentMonthKey(t.completedAt);
    months.set(k, [...(months.get(k) || []), postView(t)]);
  }
  return { months: [...months.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([key, posts]) => ({ key, label: cw.monthLabel(key), posts })) };
}

async function shoots(portal) {
  const c = await clientOf(portal);
  const reels = await Ticket.find({ client: c._id, pipeline: { $in: ['reel_v2', 'reel_v3'] } }).select('_id deliverable').lean();
  const mine = new Set(reels.map((r) => idOf(r._id)));
  const list = await ShootSession.find({ 'reels.ticket': { $in: reels.map((r) => r._id) }, status: { $ne: 'cancelled' } }).sort({ day: -1 }).lean();
  return {
    shoots: list.map((s) => ({
      _id: idOf(s._id),
      day: s.day,
      startMin: s.startMin,
      endMin: s.endMin,
      location: s.location || '',
      status: s.status,
      reels: (s.reels || []).filter((r) => mine.has(idOf(r.ticket)) && r.status !== 'removed').length,
    })),
  };
}

// ---------------------------------------------------------------- approvals

// What is waiting for their approval — each with what was sent (every
// version) and what they said before — and what they answered lately.
async function approvals(portal) {
  const c = await clientOf(portal);
  const hubApprovals = require('../hub/approvals');
  const open = await Ticket.find({ client: c._id, ...CONTENT, status: TICKET_STATUS.OPEN, stage: 'sent_to_client' }).select(TICKET_FIELDS).lean();
  const waiting = open.filter((t) => stateLabel(t) === 'Waiting for your approval').sort((a, b) => new Date(a.postAt || '2999-01-01') - new Date(b.postAt || '2999-01-01'));
  const since = new Date(Date.now() - 60 * 86_400_000);
  const answeredIds = await TicketEvent.distinct('ticket', {
    at: { $gte: since },
    $or: [
      { type: TICKET_EVENT.ADVANCED, toStage: 'client_approved' },
      { type: TICKET_EVENT.SENT_BACK, fromStage: 'sent_to_client' },
    ],
  });
  const answered = await Ticket.find({ _id: { $in: answeredIds }, client: c._id, ...CONTENT }).select(TICKET_FIELDS).lean();
  const thread = await hubApprovals.threads([...waiting, ...answered].map((t) => t._id));
  // Our people's names on what we sent; theirs as they gave them.
  const shownThread = (t) =>
    (thread.get(idOf(t._id)) || []).map((x) => ({ kind: x.kind, at: x.at, by: x.by, fromPortal: Boolean(x.viaPortal), note: x.note, ...(x.kind === 'sent' ? { link: x.link, version: x.version } : {}) }));
  return {
    waiting: waiting.map((t) => {
      const th = shownThread(t);
      const latest = [...th].reverse().find((x) => x.kind === 'sent') || null;
      return {
        _id: idOf(t._id),
        type: t.deliverable?.type || null,
        label: typeLabel(t),
        postAt: t.postAt || t.scheduledFor || null,
        post: hubApprovals.postOf(t),
        latest,
        version: latest?.version || 1,
        thread: th,
      };
    }),
    answered: answered
      .map((t) => {
        const th = shownThread(t);
        const last = [...th].reverse().find((x) => x.kind !== 'sent') || null;
        return last ? { _id: idOf(t._id), type: t.deliverable?.type || null, label: typeLabel(t), state: stateLabel(t), answer: last, versions: th.filter((x) => x.kind === 'sent').length } : null;
      })
      .filter(Boolean)
      .sort((a, b) => new Date(b.answer.at) - new Date(a.answer.at))
      .slice(0, 30),
  };
}

// Their answer: approved, or the changes they want (back to the team, who
// make them and send it again).
async function decide(portal, ticketId, { approved, note, name }) {
  const c = await clientOf(portal);
  const who = needName(name);
  const said = String(note || '').trim();
  if (!approved && !said) throw ApiError.badRequest('Say what you would like changed');
  const t = await require('../ticket.service').clientDecision(c._id, ticketId, { approve: Boolean(approved), note: said, name: who });
  const label = typeLabel(t);
  await logEvent(c._id, null, 'approval', approved ? `${who} approved ${label}${said ? ` — ${said}` : ''}` : `${who} asked for changes on ${label}: ${said}`, { ticket: t._id });
  return { ok: true, state: stateLabel(t) };
}

// ---------------------------------------------------------------- meetings and MOMs

async function meetings(portal) {
  const c = await clientOf(portal);
  const list = await Meeting.find({ client: c._id, isDeleted: { $ne: true }, status: { $ne: MEETING_STATUS.CANCELLED } }).sort({ scheduledAt: -1 }).lean();
  const items = await MomItem.find({ meeting: { $in: list.map((m) => m._id) }, removedAt: null }).sort({ order: 1 }).lean();
  const tickets = await Ticket.find({ _id: { $in: items.map((i) => i.ticket).filter(Boolean) } }).select('status completedAt rejectedAt dueAt').lean();
  const tById = new Map(tickets.map((t) => [idOf(t._id), t]));
  const people = await employees(list.flatMap((m) => m.mom?.attendeesPresent || m.participants || []));
  const now = new Date();
  return {
    meetings: list.map((m) => {
      const ahead = new Date(m.scheduledAt) > now;
      return {
        _id: idOf(m._id),
        title: m.title || 'Meeting',
        scheduledAt: m.scheduledAt,
        durationMin: m.durationMin || 60,
        meetingType: m.meetingType,
        meetingLink: ahead ? m.meetingLink || '' : '',
        location: m.location || '',
        upcoming: ahead,
        mom: m.mom?.writtenAt
          ? {
              summary: m.mom.summary || '',
              decisions: m.mom.decisions || [],
              ourPeople: (m.mom.attendeesPresent || []).map((p) => people.get(idOf(p))?.name).filter(Boolean),
              yourPeople: m.mom.clientPresent || [],
              writtenAt: m.mom.writtenAt,
              points: items
                .filter((i) => idOf(i.meeting) === idOf(m._id))
                .map((i) => {
                  const t = tById.get(idOf(i.ticket));
                  const { state } = stateOf({ ticket: t, doneAt: i.doneAt, owner: i.owner });
                  return {
                    _id: idOf(i._id),
                    text: i.text,
                    yours: i.owner === HUB_ITEM_OWNER.CLIENT,
                    who: i.owner === HUB_ITEM_OWNER.CLIENT ? i.clientOwner || '' : '',
                    state: state === 'done' ? 'Done' : state === 'dropped' ? 'Not going ahead' : i.owner === HUB_ITEM_OWNER.CLIENT ? 'To do' : 'We’re on it',
                    dueAt: i.owner === HUB_ITEM_OWNER.CLIENT ? i.dueAt : t?.dueAt || null,
                  };
                }),
              carried: (m.mom.carried || []).map((x) => ({ text: x.text, state: x.state === 'done' ? 'Done' : 'Still open', note: x.note || '' })),
              ack: m.mom.ack?.at ? { agreed: m.mom.ack.agreed, name: m.mom.ack.name, note: m.mom.ack.note || '', at: m.mom.ack.at } : null,
            }
          : null,
      };
    }),
  };
}

async function ackMom(portal, meetingId, { agreed, note, name }) {
  const c = await clientOf(portal);
  const m = await Meeting.findOne({ _id: meetingId, client: c._id, isDeleted: { $ne: true } });
  if (!m || !m.mom?.writtenAt) throw ApiError.notFound('Meeting not found');
  const who = needName(name);
  if (!agreed && !String(note || '').trim()) throw ApiError.badRequest('Say what is different');
  m.mom.ack = { at: new Date(), name: who, agreed: Boolean(agreed), note: String(note || '').trim().slice(0, 2000) };
  m.markModified('mom');
  await m.save();
  const when = new Date(m.scheduledAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
  await logEvent(c._id, null, 'mom', agreed ? `${who} agreed to the MOM of ${when}` : `${who} sees the MOM of ${when} differently: ${m.mom.ack.note}`, { meeting: m._id });
  await tellTeam(c, {
    title: agreed ? `${c.name} agreed to the MOM` : `${c.name} sees the MOM differently`,
    message: agreed ? `${who} agreed to the MOM of ${when}.` : `${who}, on the MOM of ${when}: “${m.mom.ack.note}”`,
    meeting: m._id,
    also: [m.createdBy],
  });
  return { ok: true };
}

// ---------------------------------------------------------------- what they owe us

async function points(portal) {
  const c = await clientOf(portal);
  const items = await MomItem.find({ client: c._id, owner: HUB_ITEM_OWNER.CLIENT, removedAt: null }).sort({ agreedAt: -1 }).lean();
  // Their first steps with us, while onboarding (services/hub/onboarding.js).
  const gettingStarted = await require('../hub/onboarding').forClient(c._id);
  const meetingsById = new Map((await Meeting.find({ _id: { $in: items.map((i) => i.meeting) } }).select('title scheduledAt').lean()).map((m) => [idOf(m._id), m]));
  return {
    gettingStarted,
    points: items.map((i) => ({
      _id: idOf(i._id),
      text: i.text,
      who: i.clientOwner || '',
      dueAt: i.dueAt,
      since: i.agreedAt,
      done: Boolean(i.doneAt),
      doneAt: i.doneAt,
      doneBy: i.doneByName || '',
      note: i.doneNote || '',
      meeting: meetingsById.get(idOf(i.meeting)) ? { title: meetingsById.get(idOf(i.meeting)).title || 'Meeting', scheduledAt: meetingsById.get(idOf(i.meeting)).scheduledAt } : null,
    })),
  };
}

async function setPointDone(portal, id, { done = true, name, note }) {
  const c = await clientOf(portal);
  const item = await MomItem.findOne({ _id: id, client: c._id, owner: HUB_ITEM_OWNER.CLIENT, removedAt: null });
  if (!item) throw ApiError.notFound('Not found');
  const who = needName(name);
  if (done && !item.doneAt) {
    item.doneAt = new Date();
    item.doneBy = null;
    item.doneByName = who;
    item.doneNote = String(note || '').trim().slice(0, 500);
    await item.save();
    await logEvent(c._id, null, 'point', `${who} marked done: ${item.text}`, { meeting: item.meeting });
    await tellTeam(c, { title: `${c.name}: done`, message: `${who} marked “${item.text}” done${item.doneNote ? ` — ${item.doneNote}` : ''}.`, meeting: item.meeting });
  } else if (!done && item.doneAt) {
    item.doneAt = null;
    item.doneByName = '';
    item.doneNote = '';
    await item.save();
    await logEvent(c._id, null, 'point', `${who} reopened: ${item.text}`, { meeting: item.meeting });
  }
  return { ok: true };
}

// ---------------------------------------------------------------- requests

async function requests(portal) {
  const c = await clientOf(portal);
  const list = await ClientRequest.find({ client: c._id, removedAt: null }).sort({ receivedAt: -1 }).limit(200).lean();
  const tickets = await Ticket.find({ _id: { $in: list.map((r) => r.ticket).filter(Boolean) } }).select('status completedAt rejectedAt').lean();
  const tById = new Map(tickets.map((t) => [idOf(t._id), t]));
  return {
    requests: list.map((r) => {
      const { state, closedAt } = stateOf({ ticket: tById.get(idOf(r.ticket)) });
      return { _id: idOf(r._id), text: r.text, details: r.details || '', by: r.requestedBy || '', at: r.receivedAt, fromPortal: r.source === 'portal', state: state === 'done' ? 'Done' : state === 'dropped' ? 'Not going ahead' : 'With the team', doneAt: closedAt };
    }),
  };
}

async function ask(portal, { text, details, name }) {
  const c = await clientOf(portal);
  const who = needName(name);
  const r = await require('../hub/requests').fromPortal(c, { text, details, requestedBy: who });
  return { request: { _id: idOf(r._id), text: r.text } };
}

// ---------------------------------------------------------------- their vault

// Their logins and documents (services/hub/vault.js). What they add or change
// is told to their point of contact and the team's heads — never the password.
const hubVault = () => require('../hub/vault');
async function vaultAdd(portal, kind, body, file, name) {
  const c = await clientOf(portal);
  const out = await hubVault().portal.add(c._id, kind, body, file, name);
  await tellTeam(c, { title: `${c.name} added to their vault`, message: `${name} added ${kind === 'login' ? 'the login' : 'the document'} “${out.item.label}” in their portal.` });
  return out;
}
async function vaultUpdate(portal, id, body, name) {
  const c = await clientOf(portal);
  const out = await hubVault().portal.update(c._id, id, body, name);
  await tellTeam(c, { title: body.password ? `${c.name} changed a password` : `${c.name} updated their vault`, message: `${name} ${body.password ? 'changed the password of' : 'updated'} “${out.item.label}” in their portal.` });
  return out;
}
async function vaultRemove(portal, id, name) {
  const c = await clientOf(portal);
  const out = await hubVault().portal.remove(c._id, id, name);
  await tellTeam(c, { title: `${c.name} removed something from their vault`, message: `${name} removed an entry from their vault in their portal.` });
  return out;
}

// ---------------------------------------------------------------- invoices

const SHOWN_INVOICES = [INVOICE_STATUS.SENT, INVOICE_STATUS.PAID];
async function invoices(portal) {
  const c = await clientOf(portal);
  const list = await Invoice.find({ client: c._id, status: { $in: SHOWN_INVOICES } }).sort({ year: -1, month: -1 }).lean();
  return {
    invoices: list.map((i) => ({
      _id: idOf(i._id),
      number: i.invoiceNumber,
      month: cw.monthLabel(cw.monthKey(i.year, i.month)),
      amount: i.amount,
      status: i.status === INVOICE_STATUS.PAID ? 'Paid' : 'Due',
      sentAt: i.sentAt || null,
      paidAt: i.paidAt || null,
    })),
  };
}

async function invoicePdf(portal, id) {
  const c = await clientOf(portal);
  const inv = await Invoice.findOne({ _id: id, client: c._id, status: { $in: SHOWN_INVOICES } }).select('_id').lean();
  if (!inv) throw ApiError.notFound('Invoice not found');
  return require('../invoice.service').getInvoicePdf(inv._id);
}

module.exports = { publicLook, me, home, calendar, work, shoots, approvals, decide, vaultAdd, vaultUpdate, vaultRemove, meetings, ackMom, points, setPointDone, requests, ask, invoices, invoicePdf, stateLabel };

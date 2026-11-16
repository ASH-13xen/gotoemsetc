const Ticket = require('../../models/Ticket');
const ApiError = require('../../utils/ApiError');
const cw = require('../../utils/clientWork');
const pipe = require('../../utils/ticketPipeline');
const { istParts, istInstant } = require('../../utils/istDate');
const { TICKET_STATUS, TICKET_EVENT: EV, HUB_LEAD_DAYS } = require('../../config/constants');
const access = require('./access');
const { idOf, employees, logEvent, ticketBrief } = require('./common');

// The CMS calendar: every reel, post and story on the day it goes out
// (Ticket.postAt) — a client's own, or all of a team's clients together —
// with what goes out with it (the post sheet). It is the ticket itself, so
// moving a post here moves it in Task Management too: the posting date, the
// Scheduled step's date when it has one, and the due date (the lead days
// before, unless someone set the due date by hand).

const ticketService = () => require('../ticket.service');
const DAY = 86_400_000;
const PLATFORMS = ['instagram', 'facebook'];
const FIELDS = 'number title status pipeline stage customSteps isSentBack isRejected locked dueAt dueSetByHand completedAt rejectedAt raisedFor client clientName deliverable postAt scheduledFor parkedIn parkedUntil links post';

// The due date that goes with a posting date: the lead days before, at the end of the working day.
function dueFor(type, postAt) {
  const lead = HUB_LEAD_DAYS[type] ?? 2;
  const p = istParts(new Date(new Date(postAt).getTime() - lead * DAY));
  return istInstant(p.year, p.month, p.day, 18, 30);
}

const postedLink = (t) => (t.links || []).filter((l) => l.label === pipe.stepLabel(t, 'uploaded')).pop()?.url || null;

function entry(t, clients, people, now = new Date()) {
  const c = clients.get(idOf(t.client));
  const type = cw.typeOf(t.deliverable?.type);
  const next = t.status === TICKET_STATUS.OPEN ? pipe.nextStep(t) : null;
  return {
    ...ticketBrief(t, people, now),
    client: c ? { _id: idOf(c._id), name: c.name, logoUrl: c.logoUrl || '', instagramHandle: c.instagramHandle || '' } : null,
    type: t.deliverable?.type || null,
    typeLabel: type ? `${type.label}${t.deliverable?.index ? ` ${t.deliverable.index}` : ''}${t.deliverable?.extra ? ' (extra)' : ''}` : 'Task',
    postAt: t.postAt || t.scheduledFor || null,
    dueSetByHand: Boolean(t.dueSetByHand),
    // Scheduled: uploading it (the last step, with the link) is next. Ready
    // to post once its time has come — until then it waits (Task Management
    // holds a scheduled post until its posting time).
    scheduled: next?.key === 'uploaded',
    readyToPost: next?.key === 'uploaded' && !(t.parkedIn && t.parkedUntil && new Date(t.parkedUntil) > now),
    opensAt: next?.key === 'uploaded' && t.parkedIn && t.parkedUntil && new Date(t.parkedUntil) > now ? t.parkedUntil : null,
    posted: t.status === TICKET_STATUS.COMPLETED,
    postedLink: postedLink(t),
    post: t.post || null,
  };
}

// The clients a calendar covers: one, a team's, or every one this person sees.
async function clientsFor(user, { clientId = null, teamId = null } = {}) {
  const s = await access.scope(user);
  let list = s.clients;
  if (clientId) list = list.filter((c) => idOf(c._id) === idOf(clientId));
  else if (teamId) list = list.filter((c) => access.teamOf(c, s.months.get(idOf(c._id))) === idOf(teamId));
  // The teams to choose from: every team for those who see every client;
  // otherwise the ones their clients belong to.
  const teamIds = [...new Set(s.clients.map((c) => access.teamOf(c, s.months.get(idOf(c._id)))).filter(Boolean))];
  const teams = teamIds.map((id) => ({ _id: id, title: s.chart.byId.get(id)?.title || 'Team' })).sort((a, b) => a.title.localeCompare(b.title));
  return { s, list, teams };
}

const monthsBetween = (from, to) => {
  const out = [];
  let key = cw.currentMonthKey(from);
  const last = cw.currentMonthKey(to);
  while (key <= last && out.length < 14) {
    out.push(key);
    key = cw.addMonths(key, 1);
  }
  return out;
};

// The reels, posts and stories going out between `from` and `to`, and those
// of these months with no posting date yet.
async function calendar(user, { from, to, clientId = null, teamId = null } = {}) {
  const start = new Date(from);
  const end = new Date(to);
  if (!(end > start) || end - start > 62 * DAY) throw ApiError.badRequest('Choose up to two months');
  const { list, teams, s } = await clientsFor(user, { clientId, teamId });
  if (clientId && !list.length) throw ApiError.notFound('Client not found');
  const ids = list.map((c) => c._id);
  const content = { client: { $in: ids }, 'deliverable.type': { $in: cw.CONTENT_TYPE_KEYS }, 'deliverable.removed': { $ne: true }, status: { $ne: TICKET_STATUS.REJECTED } };
  const [dated, undated] = await Promise.all([
    Ticket.find({ ...content, $or: [{ postAt: { $gte: start, $lte: end } }, { postAt: null, scheduledFor: { $gte: start, $lte: end } }] }).select(FIELDS).lean(),
    Ticket.find({ ...content, postAt: null, scheduledFor: null, 'deliverable.month': { $in: monthsBetween(start, end) }, status: TICKET_STATUS.OPEN }).select(FIELDS).lean(),
  ]);
  const clients = new Map(list.map((c) => [idOf(c._id), c]));
  const people = await employees([...dated, ...undated].map((t) => t.raisedFor));
  const now = new Date();
  const order = (a, b) => (a.client?.name || '').localeCompare(b.client?.name || '') || cw.CONTENT_TYPE_KEYS.indexOf(a.type) - cw.CONTENT_TYPE_KEYS.indexOf(b.type) || a.typeLabel.localeCompare(b.typeLabel, undefined, { numeric: true });
  return {
    entries: dated.map((t) => entry(t, clients, people, now)).sort((a, b) => new Date(a.postAt) - new Date(b.postAt)),
    unscheduled: undated.map((t) => entry(t, clients, people, now)).sort(order),
    clients: list.map((c) => ({ _id: idOf(c._id), name: c.name, logoUrl: c.logoUrl || '', team: access.teamOf(c, s.months.get(idOf(c._id))) })),
    teams,
    seesAll: s.all,
  };
}

// One reel, post or story the person may see.
async function load(user, id) {
  const t = await Ticket.findById(id);
  if (!t || !t.client || !t.deliverable?.type) throw ApiError.notFound('Post not found');
  const ctx = await access.client(user, t.client);
  return { t, ctx };
}

async function one(user, id) {
  const { t, ctx } = await load(user, id);
  const people = await employees([t.raisedFor]);
  return { post: entry(t.toObject(), new Map([[idOf(ctx.client._id), ctx.client]]), people) };
}

const fmtWhen = (d) => (d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) : 'none');

// Moves (or sets, or clears) when it goes out. `moveDue`: whether the due
// date follows — by default it does, unless it was set by hand.
async function setDate(user, id, { at, moveDue } = {}) {
  const { t, ctx } = await load(user, id);
  if (t.status !== TICKET_STATUS.OPEN) throw ApiError.badRequest(t.status === TICKET_STATUS.COMPLETED ? 'It has been posted' : 'It was rejected');
  const next = at ? new Date(at) : null;
  const before = t.postAt || t.scheduledFor || null;
  const set = { postAt: next };
  // Already scheduled (the Scheduled step done): its waiting date moves too.
  if (t.scheduledFor) {
    if (!next) throw ApiError.badRequest('It is already scheduled — move it to another day instead');
    set.scheduledFor = next;
    if (t.parkedIn === 'posting') set.parkedUntil = next;
  }
  let dueMove = null;
  const follow = moveDue === true || (moveDue !== false && !t.dueSetByHand);
  if (next && !t.locked && follow) {
    const due = dueFor(t.deliverable.type, next);
    if (due.getTime() !== new Date(t.dueAt).getTime()) {
      dueMove = { field: 'Due', from: t.dueAt, to: due };
      set.dueAt = due;
      if (due > new Date()) set.overdueAt = null;
    }
  }
  await Ticket.updateOne({ _id: t._id }, { $set: set });
  const updated = await Ticket.findById(t._id);
  const svc = ticketService();
  const note = 'From the CMS calendar';
  await svc.record(updated, EV.EDITED, user, { changes: [{ field: 'Posting date', from: before, to: next }], note });
  if (dueMove) await svc.record(updated, EV.DUE_CHANGED, user, { changes: [dueMove], note: `Due follows the posting date (${HUB_LEAD_DAYS[t.deliverable.type] ?? 2} days before)` });
  await logEvent(ctx.client._id, user, 'calendar', `${updated.title}: posting ${next ? `on ${fmtWhen(next)}` : 'date cleared'}${before ? ` (was ${fmtWhen(before)})` : ''}`, { ticket: t._id });
  const people = await employees([updated.raisedFor]);
  return { post: entry(updated.toObject(), new Map([[idOf(ctx.client._id), ctx.client]]), people), dueMoved: Boolean(dueMove) };
}

const SHEET = ['caption', 'hashtags', 'audio', 'collabs', 'tags', 'location', 'coverUrl', 'mediaUrl', 'firstComment', 'notes'];

// What goes out with it — anyone who sees the client fills it in.
async function updateSheet(user, id, patch) {
  const { t, ctx } = await load(user, id);
  const before = t.post ? t.post.toObject() : {};
  const next = { ...before };
  for (const k of SHEET) if (patch[k] !== undefined) next[k] = patch[k].trim();
  if (patch.platforms) next.platforms = [...new Set(patch.platforms.filter((p) => PLATFORMS.includes(p)))];
  next.updatedAt = new Date();
  next.updatedBy = user.id;
  const changed = [...SHEET, 'platforms'].filter((k) => JSON.stringify(before[k] ?? (k === 'platforms' ? [] : '')) !== JSON.stringify(next[k] ?? (k === 'platforms' ? [] : '')));
  if (!changed.length) return one(user, id);
  await Ticket.updateOne({ _id: t._id }, { $set: { post: next } });
  const updated = await Ticket.findById(t._id);
  const LABEL = { caption: 'Caption', hashtags: 'Hashtags', audio: 'Audio', collabs: 'Collaborators', tags: 'Tagged accounts', location: 'Location', coverUrl: 'Cover', mediaUrl: 'Media link', firstComment: 'First comment', notes: 'Notes', platforms: 'Platforms' };
  await ticketService().record(updated, EV.EDITED, user, { changes: [{ field: 'Post details', from: '', to: changed.map((k) => LABEL[k]).join(', ') }], note: 'From the CMS' });
  const people = await employees([updated.raisedFor]);
  return { post: entry(updated.toObject(), new Map([[idOf(ctx.client._id), ctx.client]]), people) };
}

// What goes out on a day (IST), for the person posting it.
async function today(user, { day = null, clientId = null, teamId = null } = {}) {
  const key = day || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const [y, m, d] = key.split('-').map(Number);
  const start = istInstant(y, m, d, 0, 0);
  const end = new Date(start.getTime() + DAY - 1);
  const out = await calendar(user, { from: start, to: end, clientId, teamId });
  return { day: key, posts: out.entries, teams: out.teams, seesAll: out.seesAll };
}

module.exports = { calendar, one, setDate, updateSheet, today, dueFor, PLATFORMS };

const MomItem = require('../../models/MomItem');
const ClientRequest = require('../../models/ClientRequest');
const ClientEvent = require('../../models/ClientEvent');
const Ticket = require('../../models/Ticket');
const ShootSession = require('../../models/ShootSession');
const CalendarItem = require('../../models/CalendarItem');
const cw = require('../../utils/clientWork');
const pipe = require('../../utils/ticketPipeline');
const { istParts } = require('../../utils/istDate');
const { TICKET_STATUS } = require('../../config/constants');
const access = require('./access');
const meetings = require('./meetings');
const requests = require('./requests');
const { idOf, employees, users, ticketBrief } = require('./common');

// The CMS's reports: TAT (how long MOM points and requests take to close, and
// how long the open ones have waited), a client's work month by month, its
// shoots, and its timeline.

const TICKET_FIELDS = 'number title status pipeline stage customSteps isSentBack isRejected locked dueAt completedAt rejectedAt raisedFor client deliverable scheduledFor links origin createdAt';
const pad = (n) => String(n).padStart(2, '0');
const monthOf = (d) => {
  const p = istParts(new Date(d));
  return `${p.year}-${pad(p.month)}`;
};
const avg = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 10) / 10;
};
const bucket = (d) => (d <= 7 ? '0–7 days' : d <= 30 ? '8–30 days' : 'Over 30 days');

// ---------------------------------------------------------------- TAT

// Every MOM point and request of the clients this person sees: averages and
// medians for those closed in the period, and the open ones by age — overall,
// by person, by client and by team. The client's own points are counted apart.
async function tat(user, { clientId = null, from = null, to = null } = {}) {
  const s = await access.scope(user);
  const clients = s.clients.filter((c) => !clientId || idOf(c._id) === idOf(clientId));
  const ids = clients.map((c) => c._id);
  const names = new Map(clients.map((c) => [idOf(c._id), { _id: idOf(c._id), name: c.name, team: (() => {
    const t = access.teamOf(c, s.months.get(idOf(c._id)));
    return t ? { _id: t, title: s.chart.byId.get(t)?.title || 'Team' } : null;
  })() }]));
  const [items, reqs] = await Promise.all([
    MomItem.find({ client: { $in: ids }, removedAt: null }).lean(),
    ClientRequest.find({ client: { $in: ids }, removedAt: null }).lean(),
  ]);
  const pv = await meetings.itemViews(items, { withClient: (id) => names.get(idOf(id)) || null });
  const rv = (await requests.views(reqs, { names })).map((r) => ({ ...r, owner: 'us', agreedAt: r.receivedAt, source: 'request' }));
  const all = [...pv.map((p) => ({ ...p, source: 'mom' })), ...rv];
  const fromD = from ? new Date(from) : null;
  const toD = to ? new Date(to) : null;
  const inPeriod = (x) => x.closedAt && (!fromD || new Date(x.closedAt) >= fromD) && (!toD || new Date(x.closedAt) <= toD);
  const closed = all.filter((x) => x.state === 'done' && inPeriod(x));
  const open = all.filter((x) => x.state === 'open');

  const stats = (list, openList) => ({
    closed: list.length,
    avgDays: avg(list.map((x) => x.tatDays)),
    medianDays: median(list.map((x) => x.tatDays)),
    open: openList.length,
    oldestOpenDays: openList.length ? Math.max(...openList.map((x) => x.ageDays || 0)) : null,
  });
  const group = (keyOf, labelOf, list, openList) => {
    const keys = new Map();
    for (const x of [...list, ...openList]) {
      const k = keyOf(x);
      if (k && !keys.has(k)) keys.set(k, labelOf(x));
    }
    return [...keys.entries()]
      .map(([k, label]) => ({ key: k, label, ...stats(list.filter((x) => keyOf(x) === k), openList.filter((x) => keyOf(x) === k)) }))
      .sort((a, b) => (b.oldestOpenDays || 0) - (a.oldestOpenDays || 0) || b.open - a.open);
  };
  const ours = (x) => x.owner === 'us';
  const clientOf = (x) => (typeof x.client === 'object' ? x.client : names.get(idOf(x.client)));
  const buckets = {};
  for (const x of open) buckets[bucket(x.ageDays || 0)] = (buckets[bucket(x.ageDays || 0)] || 0) + 1;

  return {
    overall: {
      mom: stats(closed.filter((x) => x.source === 'mom' && ours(x)), open.filter((x) => x.source === 'mom' && ours(x))),
      requests: stats(closed.filter((x) => x.source === 'request'), open.filter((x) => x.source === 'request')),
      client: stats(closed.filter((x) => !ours(x)), open.filter((x) => !ours(x))),
    },
    buckets: ['0–7 days', '8–30 days', 'Over 30 days'].map((b) => ({ label: b, count: buckets[b] || 0 })),
    byPerson: group((x) => (ours(x) ? x.ticket?.owner?._id || null : null), (x) => x.ticket?.owner?.name || 'Someone', closed.filter(ours), open.filter(ours)),
    byClient: group((x) => clientOf(x)?._id || null, (x) => clientOf(x)?.name || 'Client', closed, open),
    byTeam: group((x) => clientOf(x)?.team?._id || 'none', (x) => clientOf(x)?.team?.title || 'No team', closed.filter(ours), open.filter(ours)),
    oldest: open
      .slice()
      .sort((a, b) => (b.ageDays || 0) - (a.ageDays || 0))
      .slice(0, 25)
      .map((x) => ({ _id: x._id, source: x.source, text: x.text, owner: x.owner, clientOwner: x.clientOwner || '', ageDays: x.ageDays, agreedAt: x.agreedAt, client: clientOf(x), ticket: x.ticket, meeting: x.meeting || null })),
  };
}

// ---------------------------------------------------------------- work

const humanStage = (s) => (s ? s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '');

// Everything made for a client, month by month — with each posted link — and
// what the old Client Management calendar held (read-only).
async function work(user, clientId) {
  const { client: c } = await access.client(user, clientId);
  const tickets = await Ticket.find({ client: c._id }).select(TICKET_FIELDS).sort({ dueAt: -1 }).limit(1000).lean();
  const people = await employees(tickets.map((t) => t.raisedFor));
  const now = new Date();
  const months = new Map();
  for (const t of tickets) {
    const key = t.deliverable?.month || monthOf(t.dueAt);
    if (!months.has(key)) months.set(key, []);
    const type = t.deliverable?.type ? cw.typeOf(t.deliverable.type) : null;
    months.get(key).push({
      ...ticketBrief(t, people, now),
      kind: type ? `${type.label}${t.deliverable.index ? ` ${t.deliverable.index}` : ''}${t.deliverable.extra ? ' (extra)' : ''}` : 'Task',
      type: t.deliverable?.type || null,
      index: t.deliverable?.index || 0,
      removed: Boolean(t.deliverable?.removed),
      scheduledFor: t.scheduledFor || null,
      postedLink: (t.links || []).filter((l) => l.label === pipe.stepLabel(t, 'uploaded')).pop()?.url || null,
      origin: t.origin?.kind || null,
    });
  }
  const old = await CalendarItem.find({ client: c._id, isDeleted: { $ne: true } })
    .select('type index scheduledDate stage postingLink postingName caption publishedAt')
    .sort({ scheduledDate: -1 })
    .limit(500)
    .lean();
  // In a month: reels, posts, stories, festive stories — each by number — then tasks by due date.
  const rank = (t) => (t.type ? cw.CONTENT_TYPE_KEYS.indexOf(t.type) : cw.CONTENT_TYPE_KEYS.length);
  const ordered = (list) => list.slice().sort((a, b) => rank(a) - rank(b) || a.index - b.index || new Date(a.dueAt) - new Date(b.dueAt));
  return {
    months: [...months.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([key, list]) => ({ key, label: cw.monthLabel(key), tickets: ordered(list) })),
    oldCalendar: old.map((o) => ({
      _id: idOf(o._id),
      label: `${o.type === 'festive_story' ? 'Festive' : humanStage(o.type)}${o.index ? ` ${o.index}` : ''}`,
      scheduledDate: o.scheduledDate,
      stage: humanStage(o.stage),
      postingLink: o.postingLink || null,
      postingName: o.postingName || '',
      caption: o.caption || '',
      publishedAt: o.publishedAt || null,
    })),
  };
}

// ---------------------------------------------------------------- shoots

async function shoots(user, clientId) {
  const { client: c } = await access.client(user, clientId);
  const reels = await Ticket.find({ client: c._id, pipeline: { $in: ['reel_v2', 'reel_v3'] } }).select('number title').lean();
  const byId = new Map(reels.map((t) => [idOf(t._id), t]));
  const list = await ShootSession.find({ 'reels.ticket': { $in: reels.map((t) => t._id) } }).sort({ day: -1, startMin: -1 }).lean();
  const people = await employees(list.flatMap((s) => s.people || []));
  return {
    shoots: list.map((s) => ({
      _id: idOf(s._id),
      day: s.day,
      startMin: s.startMin,
      endMin: s.endMin,
      location: s.location || '',
      status: s.status,
      cancelReason: s.cancelReason || '',
      people: (s.people || []).map((p) => people.get(idOf(p))?.name).filter(Boolean),
      reels: (s.reels || [])
        .filter((r) => byId.has(idOf(r.ticket)))
        .map((r) => ({ ticket: idOf(r.ticket), code: `TKT-${String(byId.get(idOf(r.ticket)).number).padStart(4, '0')}`, title: byId.get(idOf(r.ticket)).title, status: r.status, reason: r.reason || '' })),
      otherClients: (s.reels || []).filter((r) => !byId.has(idOf(r.ticket))).length,
    })),
  };
}

// ---------------------------------------------------------------- the timeline

async function timeline(user, clientId) {
  const { client: c } = await access.client(user, clientId);
  const [events, finished] = await Promise.all([
    ClientEvent.find({ client: c._id }).sort({ at: -1 }).limit(200).lean(),
    Ticket.find({ client: c._id, status: { $in: [TICKET_STATUS.COMPLETED, TICKET_STATUS.REJECTED] } })
      .select('number title status pipeline completedAt rejectedAt deliverable links stage')
      .sort({ updatedAt: -1 })
      .limit(100)
      .lean(),
  ]);
  const who = await users(events.map((e) => e.by));
  const rows = [
    ...events.map((e) => ({ at: e.at, kind: e.kind, text: e.text, by: who.get(idOf(e.by))?.name || null, meeting: idOf(e.meeting), request: idOf(e.request), ticket: idOf(e.ticket) })),
    ...finished.map((t) => {
      const work = Boolean(t.deliverable?.type);
      const done = t.status === TICKET_STATUS.COMPLETED;
      return {
        at: done ? t.completedAt : t.rejectedAt,
        kind: done ? (work ? 'posted' : 'done') : 'rejected',
        text: `${done ? (work ? 'Posted' : 'Done') : 'Rejected'}: ${t.title}`,
        by: null,
        ticket: idOf(t._id),
        link: done && work ? (t.links || []).filter((l) => l.label === pipe.stepLabel(t, 'uploaded')).pop()?.url || null : null,
      };
    }),
  ]
    .filter((r) => r.at)
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, 250);
  return { events: rows };
}

module.exports = { tat, work, shoots, timeline };

const TaskClient = require('../../models/TaskClient');
const ClientMonth = require('../../models/ClientMonth');
const Ticket = require('../../models/Ticket');
const Meeting = require('../../models/Meeting');
const MomItem = require('../../models/MomItem');
const ClientRequest = require('../../models/ClientRequest');
const Employee = require('../../models/Employee');
const ApiError = require('../../utils/ApiError');
const cw = require('../../utils/clientWork');
const pipe = require('../../utils/ticketPipeline');
const org = require('../orgHierarchy.service');
const { ORG_NODE_KIND, MEETING_STATUS, TICKET_STATUS, EMPLOYEE_STATUS } = require('../../config/constants');
const access = require('./access');
const meetings = require('./meetings');
const requests = require('./requests');
const { idOf, employees, users, logEvent, ticketBrief, stateOf, days } = require('./common');

// The CMS's clients: the list (each with how its month and its open points
// stand) and a client's file — its profile and contacts, our team and point
// of contact (now and before), this month's work, and what is open.

const clientWork = () => require('../clientWork.service');
const TICKET_FIELDS = 'number title status pipeline stage customSteps isSentBack isRejected locked dueAt completedAt rejectedAt raisedFor client deliverable scheduledFor links';

// The current month's plan and its tickets, per kind of content: promised,
// made, posted (finished), in progress, still locked.
function monthProgress(cm, tickets) {
  if (!cm) return null;
  const types = cw.CONTENT_TYPES.map((type) => {
    const mine = tickets.filter((t) => idOf(t.deliverable?.clientMonth) === idOf(cm._id) && t.deliverable?.type === type.key && !t.deliverable?.removed);
    return {
      key: type.key,
      label: type.plural,
      promised: cm.counts?.[type.key] || 0,
      made: mine.length,
      posted: mine.filter((t) => t.status === TICKET_STATUS.COMPLETED).length,
      inProgress: mine.filter((t) => t.status === TICKET_STATUS.OPEN && !t.locked).length,
      toStart: mine.filter((t) => t.status === TICKET_STATUS.OPEN && t.locked).length,
    };
  }).filter((t) => t.promised || t.made);
  const sum = (k) => types.reduce((a, t) => a + t[k], 0);
  return { key: cm.month, label: cw.monthLabel(cm.month), types, promised: sum('promised'), made: sum('made'), posted: sum('posted') };
}

function teamView(chart, c, cm) {
  const id = access.teamOf(c, cm);
  const box = id ? chart.byId.get(id) : null;
  return box ? { _id: idOf(box._id), title: box.title, source: idOf(c.orgTeam) ? 'client' : 'month' } : null;
}

// Our point of contact: the one set on the client, else the month plan's
// Content Manager.
const pocId = (c, cm) => idOf(c.pointOfContact) || idOf(cm?.contentManager) || idOf(cm?.people?.contentManager?.[0]) || null;

// ---------------------------------------------------------------- the list

async function list(user, { q = '' } = {}) {
  const s = await access.scope(user);
  const needle = q.trim().toLowerCase();
  const clients = needle ? s.clients.filter((c) => `${c.name} ${c.brandName || ''}`.toLowerCase().includes(needle)) : s.clients;
  const ids = clients.map((c) => c._id);
  const key = cw.currentMonthKey();
  const [items, reqs, mtgs, monthTickets] = await Promise.all([
    MomItem.find({ client: { $in: ids }, removedAt: null }).select('client owner ticket doneAt agreedAt').lean(),
    ClientRequest.find({ client: { $in: ids }, removedAt: null }).select('client ticket receivedAt').lean(),
    Meeting.find({ client: { $in: ids }, isDeleted: { $ne: true }, status: { $ne: MEETING_STATUS.CANCELLED } }).select('client scheduledAt mom.writtenAt').lean(),
    Ticket.find({ client: { $in: ids }, 'deliverable.month': key }).select('client status locked deliverable').lean(),
  ]);
  const tickets = await Ticket.find({ _id: { $in: [...items, ...reqs].map((x) => x.ticket).filter(Boolean) } }).select('status completedAt rejectedAt').lean();
  const tById = new Map(tickets.map((t) => [idOf(t._id), t]));
  const pocs = await employees(clients.map((c) => pocId(c, s.months.get(idOf(c._id)))));
  const now = new Date();
  const out = clients.map((c) => {
    const id = idOf(c._id);
    const cm = s.months.get(id);
    const open = [
      ...items.filter((i) => idOf(i.client) === id).map((i) => ({ owner: i.owner, from: i.agreedAt, ...stateOf({ ticket: tById.get(idOf(i.ticket)), doneAt: i.doneAt, owner: i.owner }) })),
      ...reqs.filter((r) => idOf(r.client) === id).map((r) => ({ owner: 'us', from: r.receivedAt, ...stateOf({ ticket: tById.get(idOf(r.ticket)) }) })),
    ].filter((x) => x.state === 'open');
    const ours = open.filter((x) => x.owner === 'us');
    const theirs = open.filter((x) => x.owner === 'client');
    const mine = mtgs.filter((m) => idOf(m.client) === id);
    const next = mine.filter((m) => new Date(m.scheduledAt) > now).sort((a, b) => a.scheduledAt - b.scheduledAt)[0];
    const last = mine.filter((m) => new Date(m.scheduledAt) <= now).sort((a, b) => b.scheduledAt - a.scheduledAt)[0];
    const momDue = mine.filter((m) => !m.mom?.writtenAt && new Date(m.scheduledAt).getTime() + 3_600_000 < now.getTime()).length;
    const progress = cm && cm.month === key ? monthProgress(cm, monthTickets.filter((t) => idOf(t.client) === id)) : null;
    const poc = pocs.get(pocId(c, cm));
    return {
      _id: id,
      name: c.name,
      brandName: c.brandName || '',
      logoUrl: c.logoUrl || '',
      instagramHandle: c.instagramHandle || '',
      workPaused: Boolean(c.workPaused),
      team: teamView(s.chart, c, cm),
      pointOfContact: poc ? { ...poc, set: Boolean(c.pointOfContact) } : null,
      month: progress ? { key: progress.key, label: progress.label, promised: progress.promised, made: progress.made, posted: progress.posted } : null,
      open: {
        ours: ours.length,
        theirs: theirs.length,
        oldestDays: open.length ? Math.max(...open.map((x) => days(x.from, now))) : null,
      },
      nextMeetingAt: next?.scheduledAt || null,
      lastMeetingAt: last?.scheduledAt || null,
      momDue,
    };
  });
  return {
    clients: out,
    seesAll: s.all,
    teams: s.all ? org.teamBoxes(s.chart).map((t) => ({ _id: idOf(t._id), title: t.title })) : [],
  };
}

// ---------------------------------------------------------------- one client's file

async function file(user, id) {
  const { client: c, month: latest, chart } = await access.client(user, id);
  const key = cw.currentMonthKey();
  const [months, tickets, items, reqs, mtgs] = await Promise.all([
    ClientMonth.find({ client: c._id }).sort({ month: -1 }).limit(6).lean(),
    Ticket.find({ client: c._id }).select(TICKET_FIELDS).sort({ dueAt: -1 }).limit(400).lean(),
    MomItem.find({ client: c._id, removedAt: null }).sort({ agreedAt: 1 }).lean(),
    ClientRequest.find({ client: c._id, removedAt: null }).sort({ receivedAt: 1 }).lean(),
    Meeting.find({ client: c._id, isDeleted: { $ne: true }, status: { $ne: MEETING_STATUS.CANCELLED } }).sort({ scheduledAt: -1 }).lean(),
  ]);
  const cm = months.find((m) => m.month === key) || null;
  const team = teamView(chart, c, latest);
  const ROLE_LABELS = { contentManager: 'Content Manager', smm: 'Social Media Manager', designer: 'Graphic Designer', shooter: 'Videographer', editor: 'Video Editor' };
  const planPeople = (m) => access.ROLES.map((r) => ({ role: r, label: ROLE_LABELS[r], ids: [...new Set([idOf(m?.[r]), ...(m?.people?.[r] || []).map(idOf)].filter(Boolean))] }));
  const heads = team ? org.teamHeads(chart, team._id) : [];
  const names = await employees([pocId(c, latest), ...heads, ...months.flatMap((m) => planPeople(m).flatMap((p) => p.ids)), ...tickets.map((t) => t.raisedFor)]);
  const changers = await users((c.orgTeamHistory || []).map((h) => h.changedBy));
  const now = new Date();

  const pointViews = await meetings.itemViews(items);
  const reqViews = await requests.views(reqs);
  const poc = names.get(pocId(c, latest));
  const nextMeeting = mtgs.filter((m) => new Date(m.scheduledAt) > now).sort((a, b) => a.scheduledAt - b.scheduledAt)[0] || null;
  const lastMeeting = mtgs.find((m) => new Date(m.scheduledAt) <= now) || null;
  const uploadedLink = (t) => (t.links || []).filter((l) => l.label === pipe.stepLabel(t, 'uploaded')).pop()?.url || null;

  return {
    client: {
      _id: idOf(c._id),
      name: c.name,
      brandName: c.brandName || '',
      logoUrl: c.logoUrl || '',
      instagramHandle: c.instagramHandle || '',
      website: c.website || '',
      aboutBrand: c.aboutBrand || '',
      aboutClient: c.aboutClient || '',
      expectations: c.expectations || '',
      location: c.location || null,
      plan: c.currentPlan || null,
      workPaused: Boolean(c.workPaused),
      since: c.createdAt,
      contacts: (c.contacts || []).map((x) => ({ _id: idOf(x._id), name: x.name, role: x.role || '', email: x.email || '', phone: x.phone || '', isPrimary: Boolean(x.isPrimary) })),
    },
    team,
    teamHeads: heads.map((h) => names.get(h)).filter(Boolean),
    teamHistory: (c.orgTeamHistory || [])
      .slice()
      .reverse()
      .map((h) => ({ team: h.teamName || chart.byId.get(idOf(h.team))?.title || 'No team', startedAt: h.startedAt, endedAt: h.endedAt, by: changers.get(idOf(h.changedBy))?.name || null })),
    pointOfContact: poc ? { ...poc, set: Boolean(c.pointOfContact) } : null,
    people: planPeople(latest)
      .filter((p) => p.ids.length)
      .map((p) => ({ role: p.role, label: p.label, people: p.ids.map((x) => names.get(x)).filter(Boolean) })),
    // Who did the work, month by month — for a handover.
    months: months.map((m) => ({
      key: m.month,
      label: cw.monthLabel(m.month),
      team: m.teamName || chart.byId.get(idOf(m.team))?.title || '',
      people: planPeople(m)
        .filter((p) => p.ids.length)
        .map((p) => ({ role: p.role, label: p.label, names: p.ids.map((x) => names.get(x)?.name).filter(Boolean) })),
      counts: m.counts || {},
    })),
    month: monthProgress(cm, tickets),
    upcoming: tickets
      .filter((t) => t.status === TICKET_STATUS.OPEN && t.scheduledFor && new Date(t.scheduledFor) >= now)
      .sort((a, b) => new Date(a.scheduledFor) - new Date(b.scheduledFor))
      .slice(0, 6)
      .map((t) => ({ ...ticketBrief(t, names, now), scheduledFor: t.scheduledFor })),
    recent: tickets
      .filter((t) => t.status === TICKET_STATUS.COMPLETED && t.deliverable?.type)
      .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt))
      .slice(0, 6)
      .map((t) => ({ ...ticketBrief(t, names, now), postedLink: uploadedLink(t) })),
    points: pointViews.filter((p) => p.state === 'open'),
    requests: reqViews.filter((r) => r.state === 'open'),
    meetings: {
      next: nextMeeting ? { _id: idOf(nextMeeting._id), title: nextMeeting.title || '', scheduledAt: nextMeeting.scheduledAt, meetingType: nextMeeting.meetingType } : null,
      last: lastMeeting ? { _id: idOf(lastMeeting._id), title: lastMeeting.title || '', scheduledAt: lastMeeting.scheduledAt, momWritten: Boolean(lastMeeting.mom?.writtenAt) } : null,
      momDue: mtgs.filter((m) => !m.mom?.writtenAt && new Date(m.scheduledAt).getTime() + 3_600_000 < now.getTime()).length,
    },
    // How far onboarding has got, and a handover to me I haven't read yet.
    onboarding: await require('./onboarding').summaryOf(c),
    handoverToRead: (() => {
      const last = (c.handovers || []).slice(-1)[0];
      return Boolean(last && user.employeeLink && idOf(last.to) === idOf(user.employeeLink) && !last.readAt);
    })(),
    can: { edit: true, setTeam: access.managesTeams(user), plan: clientWork().canPlan(user), assignAnyone: access.seesAll(user), vault: org.seesEveryone(user) },
  };
}

// ---------------------------------------------------------------- changes to the file

const PROFILE = ['brandName', 'instagramHandle', 'website', 'aboutBrand', 'aboutClient', 'expectations'];

// Exactly one primary contact when there are any.
function cleanContacts(list) {
  const out = list
    .map((x) => ({ ...(x._id ? { _id: x._id } : {}), name: x.name.trim(), role: x.role?.trim() || '', email: x.email?.trim().toLowerCase() || '', phone: x.phone?.trim() || '', isPrimary: Boolean(x.isPrimary) }))
    .filter((x) => x.name);
  if (out.length && !out.some((x) => x.isPrimary)) out[0].isPrimary = true;
  let seen = false;
  for (const x of out) {
    if (x.isPrimary && seen) x.isPrimary = false;
    if (x.isPrimary) seen = true;
  }
  return out;
}

async function update(user, id, patch) {
  const ctx = await access.client(user, id);
  const c = await TaskClient.findById(ctx.client._id);
  const changed = [];
  for (const k of PROFILE) {
    if (patch[k] !== undefined && (c[k] || '') !== patch[k].trim()) {
      c[k] = patch[k].trim();
      changed.push(k);
    }
  }
  if (patch.contacts) {
    c.contacts = cleanContacts(patch.contacts);
    changed.push('contacts');
  }
  if (patch.pointOfContact !== undefined) {
    const next = patch.pointOfContact || null;
    if (next) {
      const e = await Employee.findOne({ _id: next, status: EMPLOYEE_STATUS.ACTIVE, isDeleted: { $ne: true } }).select('firstName lastName').lean();
      if (!e) throw ApiError.badRequest('That person is no longer here');
      const { ids, anyone } = access.assignableIds(user, ctx.chart, ctx.client, ctx.month);
      if (!anyone && !ids.has(idOf(next))) throw ApiError.badRequest(`The point of contact is someone in ${c.name}'s team`);
    }
    if (idOf(c.pointOfContact) !== idOf(next)) {
      const before = (await employees([c.pointOfContact])).get(idOf(c.pointOfContact))?.name;
      const after = next ? (await employees([next])).get(idOf(next))?.name : null;
      c.pointOfContact = next;
      await logEvent(c._id, user, 'contact', after ? `Point of contact: ${after}${before ? ` (was ${before})` : ''}` : `Point of contact cleared${before ? ` (was ${before})` : ''}`);
    }
  }
  if (patch.orgTeam !== undefined) {
    if (!access.managesTeams(user)) throw ApiError.forbidden('Only the CEO, admin and the Team Lead set a client’s team');
    const next = patch.orgTeam || null;
    const box = next ? ctx.chart.byId.get(idOf(next)) : null;
    if (next && (!box || box.kind !== ORG_NODE_KIND.TEAM)) throw ApiError.badRequest('Choose a team from the Organisation chart');
    if (idOf(c.orgTeam) !== idOf(next)) {
      const now = new Date();
      const open = (c.orgTeamHistory || []).find((h) => !h.endedAt);
      if (open) open.endedAt = now;
      c.orgTeamHistory.push({ team: next, teamName: box?.title || 'No team', startedAt: now, endedAt: null, changedBy: user.id });
      c.orgTeam = next;
      await logEvent(c._id, user, 'team', box ? `Team: ${box.title}` : 'Team cleared');
    }
  }
  await c.save();
  if (changed.length) await logEvent(c._id, user, 'profile', changed.includes('contacts') && changed.length === 1 ? 'Contacts updated' : 'Profile updated');
  return file(user, id);
}

// The pickers for a client: who can be given its points and requests, its
// contacts, its open tickets (to tie a point to one), the teams.
async function options(user, id) {
  const ctx = await access.client(user, id);
  const { ids, anyone } = access.assignableIds(user, ctx.chart, ctx.client, ctx.month);
  const filter = { status: EMPLOYEE_STATUS.ACTIVE, isDeleted: { $ne: true } };
  if (!anyone) filter._id = { $in: [...ids] };
  const people = await Employee.find(filter).select('firstName lastName designation').sort({ firstName: 1 }).lean();
  const tickets = await Ticket.find({ client: ctx.client._id, status: TICKET_STATUS.OPEN }).select(TICKET_FIELDS).sort({ dueAt: 1 }).limit(200).lean();
  const owners = await employees(tickets.map((t) => t.raisedFor));
  const team = new Set(ids);
  return {
    people: people
      .map((e) => ({ _id: idOf(e._id), name: `${e.firstName} ${e.lastName || ''}`.trim(), designation: e.designation || '', inTeam: team.has(idOf(e._id)) }))
      .sort((a, b) => Number(b.inTeam) - Number(a.inTeam) || a.name.localeCompare(b.name)),
    contacts: (ctx.client.contacts || []).map((x) => x.name).filter(Boolean),
    tickets: tickets.map((t) => ticketBrief(t, owners)),
    teams: access.managesTeams(user) ? org.teamBoxes(ctx.chart).map((t) => ({ _id: idOf(t._id), title: t.title })) : [],
    canPlan: clientWork().canPlan(user),
    contentTypes: cw.CONTENT_TYPES.map((t) => ({ key: t.key, label: t.label })),
  };
}

module.exports = { list, file, update, options };

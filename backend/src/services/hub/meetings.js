const mongoose = require('mongoose');
const Meeting = require('../../models/Meeting');
const MomItem = require('../../models/MomItem');
const Ticket = require('../../models/Ticket');
const User = require('../../models/User');
const Employee = require('../../models/Employee');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const { istParts } = require('../../utils/istDate');
const { MEETING_STATUS, MEETING_TYPE, HUB_ITEM_OWNER, HUB_ITEM_KIND, WEEKLY_EVENT_CATEGORY, WEEKLY_GRID, EMPLOYEE_STATUS } = require('../../config/constants');
const access = require('./access');
const hubTickets = require('./tickets');
const { idOf, employees, users, logEvent, ticketBrief, stateOf, days } = require('./common');

// Meetings with a client and their MOMs (Minutes of Meeting), in the CMS.
//
// A meeting booked ahead goes on our attendees' Weekly Calendars. Its MOM
// records who came, what was discussed, what was decided and the action
// points. Each of our points becomes a ticket at once; the client's points
// are tracked here. Every MOM opens with the points still open from earlier
// MOMs, so nothing agreed is forgotten. A point's TAT runs from the meeting
// to its ticket (or the client) being done.

const weekly = () => require('../weeklyCalendar.service');
const TICKET_FIELDS = 'number title status pipeline stage customSteps isSentBack isRejected locked dueAt completedAt rejectedAt raisedFor client parkedIn';
const fmtWhen = (d) => new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const fmtDate = (d) => new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
const pad = (n) => String(n).padStart(2, '0');

// ---------------------------------------------------------------- views

async function itemViews(items, { withClient = null, withMeeting = true } = {}) {
  const tickets = await Ticket.find({ _id: { $in: items.map((i) => i.ticket).filter(Boolean) } }).select(TICKET_FIELDS).lean();
  const byId = new Map(tickets.map((t) => [idOf(t._id), t]));
  const people = await employees(tickets.map((t) => t.raisedFor));
  const meetings = withMeeting ? await Meeting.find({ _id: { $in: items.map((i) => i.meeting) } }).select('title scheduledAt').lean() : [];
  const mById = new Map(meetings.map((m) => [idOf(m._id), m]));
  const now = new Date();
  return items.map((i) => {
    const t = byId.get(idOf(i.ticket)) || null;
    const { state, closedAt } = stateOf({ ticket: t, doneAt: i.doneAt, owner: i.owner });
    const m = mById.get(idOf(i.meeting));
    return {
      _id: idOf(i._id),
      text: i.text,
      owner: i.owner,
      kind: i.kind,
      contentType: i.contentType || null,
      clientOwner: i.clientOwner || '',
      dueAt: i.owner === HUB_ITEM_OWNER.CLIENT ? i.dueAt : t?.dueAt || null,
      agreedAt: i.agreedAt,
      state: i.removedAt ? 'removed' : state,
      closedAt,
      tatDays: closedAt ? days(i.agreedAt, closedAt) : null,
      ageDays: state === 'open' && !i.removedAt ? days(i.agreedAt, now) : null,
      unlinked: i.owner === HUB_ITEM_OWNER.US && !i.ticket,
      ticket: ticketBrief(t, people, now),
      doneByName: i.doneByName || '',
      doneNote: i.doneNote || '',
      removeReason: i.removedAt ? i.removeReason || '' : undefined,
      meeting: m ? { _id: idOf(m._id), title: m.title || '', scheduledAt: m.scheduledAt } : withMeeting ? null : undefined,
      client: withClient ? withClient(i.client) : undefined,
    };
  });
}

async function meetingViews(user, meetings) {
  const ids = meetings.map((m) => m._id);
  const items = await MomItem.find({ meeting: { $in: ids } }).sort({ order: 1, createdAt: 1 }).lean();
  const views = await itemViews(items, { withMeeting: false });
  const byMeeting = new Map();
  items.forEach((it, n) => {
    const k = idOf(it.meeting);
    if (!byMeeting.has(k)) byMeeting.set(k, []);
    byMeeting.get(k).push(views[n]);
  });
  const people = await employees(meetings.flatMap((m) => [...(m.participants || []), ...(m.mom?.attendeesPresent || [])]));
  const writers = await users(meetings.flatMap((m) => [m.mom?.writtenBy, m.mom?.editedBy, m.createdBy]));
  const now = Date.now();
  return meetings.map((m) => {
    const written = Boolean(m.mom?.writtenAt);
    const cancelled = m.status === MEETING_STATUS.CANCELLED;
    return {
      _id: idOf(m._id),
      client: idOf(m.client),
      title: m.title || '',
      scheduledAt: m.scheduledAt,
      durationMin: m.durationMin || 60,
      meetingType: m.meetingType,
      location: m.location || '',
      meetingLink: m.meetingLink || '',
      status: m.status,
      isLogged: Boolean(m.isLogged),
      participants: (m.participants || []).map((p) => people.get(idOf(p)) || { _id: idOf(p), name: 'Someone' }),
      clientAttendees: m.clientAttendees || [],
      onCalendar: Boolean(m.weeklyEvent),
      calendarNote: m.calendarNote || '',
      cancelledAt: m.cancelledAt || null,
      // The meeting has happened (with an hour's grace) and there's no MOM.
      momDue: !cancelled && !written && new Date(m.scheduledAt).getTime() + 3_600_000 < now,
      momLateDays: !cancelled && !written ? Math.max(0, Math.floor((now - new Date(m.scheduledAt).getTime() - 86_400_000) / 86_400_000) + 1) : 0,
      mom: written
        ? {
            summary: m.mom.summary || '',
            decisions: m.mom.decisions || [],
            ourPresent: (m.mom.attendeesPresent || []).map((p) => people.get(idOf(p)) || { _id: idOf(p), name: 'Someone' }),
            clientPresent: m.mom.clientPresent || [],
            // Points written as plain text by the old Client Management.
            oldActionItems: m.hub ? [] : m.mom.actionItems || [],
            carried: (m.mom.carried || []).map((c) => ({ item: idOf(c.item), text: c.text, state: c.state, ageDays: c.ageDays, note: c.note || '' })),
            writtenBy: writers.get(idOf(m.mom.writtenBy)) || null,
            writtenAt: m.mom.writtenAt,
            editedBy: writers.get(idOf(m.mom.editedBy)) || null,
            editedAt: m.mom.editedAt || null,
          }
        : null,
      items: byMeeting.get(idOf(m._id)) || [],
      createdBy: writers.get(idOf(m.createdBy)) || null,
    };
  });
}

// ---------------------------------------------------------------- loading

async function loadMeeting(user, id) {
  const m = await Meeting.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!m) throw ApiError.notFound('Meeting not found');
  const ctx = await access.client(user, m.client);
  return { meeting: m, ctx };
}

// Our people at a meeting: active employees.
async function checkPeople(ids = []) {
  const list = [...new Set(ids.map(idOf).filter(Boolean))];
  if (!list.length) return [];
  const found = await Employee.find({ _id: { $in: list }, status: EMPLOYEE_STATUS.ACTIVE, isDeleted: { $ne: true } }).select('_id').lean();
  if (found.length !== list.length) throw ApiError.badRequest('Some of the people picked are no longer here');
  return list;
}

const cleanNames = (list = []) => [...new Set(list.map((s) => String(s || '').trim()).filter(Boolean))].slice(0, 30);

// ---------------------------------------------------------------- the Weekly Calendar block

// The meeting's slot on the calendar grid (whole half-hours, 6:30 am to
// 8:30 pm), or why it can't have one.
function slotOf(m) {
  const p = istParts(new Date(m.scheduledAt));
  const start = p.hour * 60 + p.minute;
  const startMin = Math.floor(start / WEEKLY_GRID.SLOT) * WEEKLY_GRID.SLOT;
  const endMin = Math.ceil((start + (m.durationMin || 60)) / WEEKLY_GRID.SLOT) * WEEKLY_GRID.SLOT;
  if (startMin < WEEKLY_GRID.START || endMin > WEEKLY_GRID.END) return { note: 'Outside calendar hours (6:30 am – 8:30 pm), so not on the Weekly Calendar' };
  return { day: `${p.year}-${pad(p.month)}-${pad(p.day)}`, startMin, endMin };
}

async function blockCalendar(user, m, client) {
  if (m.isLogged || new Date(m.scheduledAt) <= new Date()) return { event: null, note: '' };
  const slot = slotOf(m);
  if (slot.note) return { event: null, note: slot.note };
  const invitees = (await User.find({ employeeLink: { $in: m.participants }, isActive: true }).select('_id').lean()).map((u) => idOf(u._id)).filter((id) => id !== idOf(user.id));
  try {
    const out = await weekly().createEvent(user, {
      title: `Meeting — ${client.name}${m.title ? `: ${m.title}` : ''}`.slice(0, 120),
      description: [m.meetingType === MEETING_TYPE.ONLINE ? m.meetingLink : m.location, m.clientAttendees?.length ? `With ${m.clientAttendees.join(', ')}` : '']
        .filter(Boolean)
        .join(' · ')
        .slice(0, 1900),
      category: WEEKLY_EVENT_CATEGORY.CLIENT,
      location: (m.meetingType === MEETING_TYPE.ONLINE ? 'Online' : m.location || '').slice(0, 200),
      slots: [{ day: slot.day, startMin: slot.startMin, endMin: slot.endMin }],
      invitees,
    });
    return { event: out.events?.[0]?._id || null, note: '' };
  } catch (err) {
    // The meeting stands either way; the calendar note says why it isn't on it.
    logger.warn({ err: err.message }, 'Meeting calendar block failed');
    return { event: null, note: `Not on the Weekly Calendar: ${err.message}` };
  }
}

async function freeCalendar(user, m, reason) {
  if (!m.weeklyEvent) return;
  const why = { reason };
  try {
    await weekly().cancelEvent(user, idOf(m.weeklyEvent), why);
  } catch (err) {
    try {
      if (err.statusCode !== 403 && err.status !== 403) throw err;
      const ev = await require('../../models/WeeklyEvent').findById(m.weeklyEvent).select('host').lean();
      const host = ev ? await require('../access.service').resolveUser(idOf(ev.host)) : null;
      if (!host) throw err;
      await weekly().cancelEvent(host, idOf(m.weeklyEvent), why);
    } catch (again) {
      logger.warn({ err: again.message }, 'Freeing the meeting’s calendar block failed');
    }
  }
}

// ---------------------------------------------------------------- meetings

async function list(user, clientId) {
  const { client } = await access.client(user, clientId);
  const meetings = await Meeting.find({ client: client._id, isDeleted: { $ne: true } }).sort({ scheduledAt: -1 }).lean();
  return { meetings: await meetingViews(user, meetings) };
}

async function get(user, id) {
  const { meeting } = await loadMeeting(user, id);
  return { meeting: (await meetingViews(user, [meeting.toObject()]))[0] };
}

async function schedule(user, clientId, input) {
  const { client } = await access.client(user, clientId);
  const at = new Date(input.scheduledAt);
  const past = at <= new Date();
  const m = new Meeting({
    client: client._id,
    hub: true,
    title: input.title?.trim() || '',
    scheduledAt: at,
    durationMin: input.durationMin || 60,
    meetingType: input.meetingType,
    location: input.location?.trim() || '',
    meetingLink: input.meetingLink?.trim() || '',
    participants: await checkPeople(input.participants),
    clientAttendees: cleanNames(input.clientAttendees),
    // One already held, recorded now for its MOM.
    isLogged: past,
    status: MEETING_STATUS.SCHEDULED,
    createdBy: user.id,
  });
  const { event, note } = await blockCalendar(user, m, client);
  m.weeklyEvent = event;
  m.calendarNote = note;
  await m.save();
  await logEvent(client._id, user, 'meeting', `${past ? 'Meeting logged' : 'Meeting booked'} for ${fmtWhen(at)}${m.title ? ` — ${m.title}` : ''}`, { meeting: m._id });
  return { meeting: (await meetingViews(user, [m.toObject()]))[0] };
}

async function update(user, id, input) {
  const { meeting: m, ctx } = await loadMeeting(user, id);
  if (m.status === MEETING_STATUS.CANCELLED) throw ApiError.badRequest('This meeting was cancelled');
  const before = new Date(m.scheduledAt);
  if (input.title !== undefined) m.title = input.title.trim();
  if (input.meetingType) m.meetingType = input.meetingType;
  if (input.location !== undefined) m.location = input.location.trim();
  if (input.meetingLink !== undefined) m.meetingLink = input.meetingLink.trim();
  if (input.participants) m.participants = await checkPeople(input.participants);
  if (input.clientAttendees) m.clientAttendees = cleanNames(input.clientAttendees);
  if (input.durationMin) m.durationMin = input.durationMin;
  const moved = input.scheduledAt && new Date(input.scheduledAt).getTime() !== before.getTime();
  if (moved) {
    m.scheduledAt = new Date(input.scheduledAt);
    m.rescheduledAt = new Date();
    m.rescheduleHistory.push({ from: before, to: m.scheduledAt, at: new Date(), by: user.id });
    // Moved to a time already past: recorded after the fact, so no calendar block.
    m.isLogged = m.scheduledAt <= new Date();
  }
  // The calendar block follows the time, the length and the people.
  if (moved || input.durationMin || input.participants) {
    await freeCalendar(user, m, 'Meeting moved');
    const { event, note } = await blockCalendar(user, m, ctx.client);
    m.weeklyEvent = event;
    m.calendarNote = note;
  }
  await m.save();
  if (moved) await logEvent(ctx.client._id, user, 'meeting', `Meeting moved from ${fmtWhen(before)} to ${fmtWhen(m.scheduledAt)}`, { meeting: m._id });
  return { meeting: (await meetingViews(user, [m.toObject()]))[0] };
}

async function cancel(user, id, reason) {
  const { meeting: m, ctx } = await loadMeeting(user, id);
  if (m.mom?.writtenAt) throw ApiError.badRequest('This meeting has its MOM — it happened');
  if (m.status === MEETING_STATUS.CANCELLED) return { meeting: (await meetingViews(user, [m.toObject()]))[0] };
  m.status = MEETING_STATUS.CANCELLED;
  m.cancelledAt = new Date();
  m.cancelledBy = user.id;
  await freeCalendar(user, m, `Meeting cancelled${reason ? `: ${reason}` : ''}`);
  m.weeklyEvent = null;
  await m.save();
  await logEvent(ctx.client._id, user, 'meeting', `Meeting on ${fmtWhen(m.scheduledAt)} cancelled${reason ? ` — ${reason}` : ''}`, { meeting: m._id });
  return { meeting: (await meetingViews(user, [m.toObject()]))[0] };
}

// ---------------------------------------------------------------- the MOM

// The client's points still open from MOMs before `before` — each new MOM
// opens with them.
async function openBefore(clientId, before) {
  const items = await MomItem.find({ client: clientId, removedAt: null, agreedAt: { $lt: before } }).sort({ agreedAt: 1 }).lean();
  const views = await itemViews(items);
  return views.filter((v) => v.state === 'open');
}

async function carryForward(user, meetingId) {
  const { meeting } = await loadMeeting(user, meetingId);
  return { points: await openBefore(meeting.client, meeting.scheduledAt) };
}

// Makes the points: ours get their tickets, the client's are kept here. A
// point whose ticket can't be made is still kept — unlinked — with why, so
// nothing written is lost; it can be made into a ticket afterwards.
async function makeItems(user, ctx, m, inputs, { startOrder = 0 } = {}) {
  const failed = [];
  const writer = (await employees([user.employeeLink])).get(idOf(user.employeeLink))?.name;
  let order = startOrder;
  for (const input of inputs) {
    order += 1;
    const _id = new mongoose.Types.ObjectId();
    const base = {
      _id,
      client: ctx.client._id,
      meeting: m._id,
      text: input.text.trim(),
      owner: input.owner,
      agreedAt: m.scheduledAt,
      createdBy: user.id,
      order,
    };
    if (input.owner === HUB_ITEM_OWNER.CLIENT) {
      // eslint-disable-next-line no-await-in-loop
      await MomItem.create({ ...base, kind: HUB_ITEM_KIND.TASK, clientOwner: input.clientOwner?.trim() || '', dueAt: input.dueAt || null });
      continue;
    }
    const kind = input.kind || HUB_ITEM_KIND.TASK;
    try {
      // eslint-disable-next-line no-await-in-loop
      const t = await hubTickets.make(user, ctx, input, {
        origin: { kind: 'mom', meeting: m._id, momItem: _id },
        description: [`Agreed in ${ctx.client.name}'s meeting on ${fmtDate(m.scheduledAt)}${m.title ? ` (${m.title})` : ''}.`, writer ? `MOM by ${writer}.` : ''].filter(Boolean).join(' '),
        from: m.scheduledAt,
      });
      // eslint-disable-next-line no-await-in-loop
      await MomItem.create({ ...base, kind, contentType: input.contentType || null, ticket: t._id });
    } catch (err) {
      failed.push({ text: input.text, reason: err.message });
      // eslint-disable-next-line no-await-in-loop
      await MomItem.create({ ...base, kind, contentType: input.contentType || null, ticket: null });
    }
  }
  return failed;
}

function checkItems(user, ctx, inputs = []) {
  for (const input of inputs) {
    if (!input.text?.trim()) throw ApiError.badRequest('Every point needs what it is');
    if (input.owner === HUB_ITEM_OWNER.US) hubTickets.check(user, ctx, input);
  }
}

async function writeMom(user, id, input) {
  const { meeting: m, ctx } = await loadMeeting(user, id);
  if (m.status === MEETING_STATUS.CANCELLED) throw ApiError.badRequest('This meeting was cancelled');
  if (new Date(m.scheduledAt).getTime() > Date.now() + 30 * 60_000) throw ApiError.badRequest('The MOM is written once the meeting has happened');
  checkItems(user, ctx, input.items);
  const first = !m.mom?.writtenAt;
  const carriedNotes = new Map((input.carried || []).map((c) => [idOf(c.item), c]));

  // The points still open from before, as they stand now — kept with the MOM.
  let carried = m.mom?.carried || [];
  if (first) {
    const open = await openBefore(m.client, m.scheduledAt);
    carried = open.map((p) => ({ item: p._id, text: p.text, state: p.state, ageDays: p.ageDays, note: carriedNotes.get(p._id)?.note?.trim() || '' }));
    // The client's points can be ticked off as the MOM is written.
    const doneNow = open.filter((p) => p.owner === HUB_ITEM_OWNER.CLIENT && carriedNotes.get(p._id)?.done);
    if (doneNow.length) {
      await MomItem.updateMany({ _id: { $in: doneNow.map((p) => p._id) }, doneAt: null }, { $set: { doneAt: new Date(), doneBy: user.id, doneNote: `Done, as noted in the MOM of ${fmtDate(m.scheduledAt)}` } });
      carried = carried.map((c) => (doneNow.some((p) => p._id === idOf(c.item)) ? { ...c, state: 'done' } : c));
    }
  } else {
    carried = carried.map((c) => {
      const plain = c.toObject ? c.toObject() : c;
      return carriedNotes.has(idOf(plain.item)) ? { ...plain, note: carriedNotes.get(idOf(plain.item)).note?.trim() || '' } : plain;
    });
  }

  const ourPresent = await checkPeople(input.ourPresent || []);
  m.mom = {
    ...(m.mom ? m.mom.toObject() : {}),
    summary: input.summary?.trim() || '',
    decisions: (input.decisions || []).map((d) => d.trim()).filter(Boolean),
    attendeesPresent: ourPresent,
    clientPresent: cleanNames(input.clientPresent),
    carried,
    writtenBy: first ? user.id : m.mom.writtenBy,
    writtenAt: first ? new Date() : m.mom.writtenAt,
    ...(first ? {} : { editedAt: new Date(), editedBy: user.id }),
  };
  m.status = MEETING_STATUS.COMPLETED;
  await m.save();

  const count = await MomItem.countDocuments({ meeting: m._id });
  const failed = await makeItems(user, ctx, m, input.items || [], { startOrder: count });
  const made = (input.items || []).length;
  await logEvent(ctx.client._id, user, 'mom', `${first ? 'MOM written' : 'MOM updated'} for the meeting on ${fmtDate(m.scheduledAt)}${made ? ` — ${made} new point${made === 1 ? '' : 's'}` : ''}`, { meeting: m._id });
  return { meeting: (await meetingViews(user, [m.toObject()]))[0], failed };
}

// Points added to a MOM after it was written.
async function addItems(user, meetingId, inputs) {
  const { meeting: m, ctx } = await loadMeeting(user, meetingId);
  if (!m.mom?.writtenAt) throw ApiError.badRequest('Write the MOM first');
  checkItems(user, ctx, inputs);
  const count = await MomItem.countDocuments({ meeting: m._id });
  const failed = await makeItems(user, ctx, m, inputs, { startOrder: count });
  await logEvent(ctx.client._id, user, 'mom', `${inputs.length} point${inputs.length === 1 ? '' : 's'} added to the MOM of ${fmtDate(m.scheduledAt)}`, { meeting: m._id });
  return { meeting: (await meetingViews(user, [m.toObject()]))[0], failed };
}

// ---------------------------------------------------------------- points

async function loadItem(user, id) {
  const item = await MomItem.findById(id);
  if (!item) throw ApiError.notFound('Point not found');
  const ctx = await access.client(user, item.client);
  return { item, ctx };
}

async function itemView(item) {
  return (await itemViews([item.toObject ? item.toObject() : item]))[0];
}

// The client's point: done (or not), and its wording, owner and date.
async function updateItem(user, id, input) {
  const { item, ctx } = await loadItem(user, id);
  if (item.removedAt) throw ApiError.badRequest('This point was taken off the MOM');
  if (input.text !== undefined && input.text.trim()) item.text = input.text.trim();
  if (item.owner === HUB_ITEM_OWNER.CLIENT) {
    if (input.clientOwner !== undefined) item.clientOwner = input.clientOwner.trim();
    if (input.dueAt !== undefined) item.dueAt = input.dueAt ? new Date(input.dueAt) : null;
    if (input.done === true && !item.doneAt) {
      item.doneAt = new Date();
      item.doneBy = user.id;
      item.doneNote = input.note?.trim() || '';
      await logEvent(ctx.client._id, user, 'point', `Client's point done: ${item.text}`, { meeting: item.meeting });
    } else if (input.done === false && item.doneAt) {
      item.doneAt = null;
      item.doneBy = null;
      item.doneNote = '';
    }
  } else if (input.done !== undefined) {
    throw ApiError.badRequest('Our points are done when their ticket is — open it in Task Management');
  }
  await item.save();
  return { point: await itemView(item) };
}

// Takes a point off the MOM — it stays on record, with why. Its ticket, if
// any, is left as it is (finish or reject it in Task Management).
async function removeItem(user, id, reason) {
  const { item, ctx } = await loadItem(user, id);
  if (item.removedAt) return { point: await itemView(item) };
  item.removedAt = new Date();
  item.removedBy = user.id;
  item.removeReason = reason.trim();
  await item.save();
  await logEvent(ctx.client._id, user, 'point', `Point taken off the MOM: ${item.text} — ${item.removeReason}`, { meeting: item.meeting });
  return { point: await itemView(item) };
}

// An unlinked point of ours (its ticket couldn't be made) — made now.
async function makeItemTicket(user, id, input) {
  const { item, ctx } = await loadItem(user, id);
  if (item.owner !== HUB_ITEM_OWNER.US) throw ApiError.badRequest("The client's points don't have tickets");
  if (item.ticket) throw ApiError.badRequest('This point already has its ticket');
  const m = await Meeting.findById(item.meeting);
  const one = { ...input, text: item.text, owner: HUB_ITEM_OWNER.US };
  hubTickets.check(user, ctx, one);
  const t = await hubTickets.make(user, ctx, one, {
    origin: { kind: 'mom', meeting: item.meeting, momItem: item._id },
    description: `Agreed in ${ctx.client.name}'s meeting on ${fmtDate(m.scheduledAt)}${m.title ? ` (${m.title})` : ''}.`,
    from: m.scheduledAt,
  });
  item.ticket = t._id;
  item.kind = one.kind || HUB_ITEM_KIND.TASK;
  item.contentType = one.contentType || null;
  await item.save();
  return { point: await itemView(item) };
}

// Points across every client this person sees — the CMS's MOM points list.
async function points(user, { clientId = null, owner = null, state = 'open' } = {}) {
  const s = await access.scope(user);
  const ids = s.clients.map((c) => c._id).filter((id) => !clientId || idOf(id) === idOf(clientId));
  const filter = { client: { $in: ids }, removedAt: null };
  if (owner) filter.owner = owner;
  const items = await MomItem.find(filter).sort({ agreedAt: 1 }).lean();
  const names = new Map(s.clients.map((c) => [idOf(c._id), { _id: idOf(c._id), name: c.name, logoUrl: c.logoUrl || '' }]));
  const views = await itemViews(items, { withClient: (id) => names.get(idOf(id)) || null });
  const wanted = state === 'all' ? views : views.filter((v) => v.state === state);
  // Meetings that have happened with no MOM yet.
  const due = await Meeting.find({ client: { $in: ids }, isDeleted: { $ne: true }, status: { $ne: MEETING_STATUS.CANCELLED }, 'mom.writtenAt': null, scheduledAt: { $lt: new Date(Date.now() - 3_600_000) } })
    .sort({ scheduledAt: 1 })
    .lean();
  const dueViews = (await meetingViews(user, due)).map((m) => ({ ...m, clientName: names.get(m.client)?.name || '' }));
  return { points: wanted, momDue: dueViews };
}

module.exports = { list, get, schedule, update, cancel, carryForward, writeMom, addItems, updateItem, removeItem, makeItemTicket, points, itemViews, openBefore };

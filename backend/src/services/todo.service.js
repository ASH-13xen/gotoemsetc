const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const logger = require('../utils/logger');
const TodoList = require('../models/TodoList');
const TodoItem = require('../models/TodoItem');
const TodoListOrder = require('../models/TodoListOrder');
const User = require('../models/User');
const notificationService = require('./notification.service');
const { NOTIFICATION_TYPES: NT } = require('../config/constants');

// To-do lists, in Task Management.
//
// Anyone makes as many lists as they like; whoever makes one is its host and
// can share it. Only the host and the members ever see a list — the CEO and
// admin too only when they are on it. Anyone on a list ticks items; a
// member's tick waits for the host's check ("done"), and the host verifies it
// or sends it back with a note. The host's own ticks, and every tick on a list
// with nobody else on it, count at once ("verified"). An item can be made into
// a ticket: it then follows the ticket. Removing hides; nothing is deleted.
// Each person keeps their lists in their own order (models/TodoListOrder.js),
// and an item can be moved to another list.

const idOf = (x) => (x ? String(x._id || x) : null);
const isId = (x) => mongoose.isValidObjectId(x);
const nameOfUser = (u) => {
  const e = u?.employeeLink && typeof u.employeeLink === 'object' ? u.employeeLink : null;
  return e ? `${e.firstName} ${e.lastName || ''}`.trim() : u?.username || 'Someone';
};

async function people(ids) {
  const list = await User.find({ _id: { $in: [...new Set(ids.filter(Boolean).map(idOf))] } })
    .select('username role employeeLink')
    .populate('employeeLink', 'firstName lastName designation')
    .lean();
  return new Map(list.map((u) => [idOf(u._id), { _id: idOf(u._id), name: nameOfUser(u), designation: u.employeeLink?.designation || '', employeeId: idOf(u.employeeLink) }]));
}

const roleIn = (list, userId) => (idOf(list.host) === userId ? 'host' : (list.members || []).some((m) => idOf(m.user) === userId) ? 'member' : null);
const solo = (list) => !(list.members || []).length;
const everyoneOn = (list) => [idOf(list.host), ...(list.members || []).map((m) => idOf(m.user))];

async function loadList(user, id) {
  if (!isId(id)) throw ApiError.notFound('List not found');
  const list = await TodoList.findById(id);
  // Not on it: as if it didn't exist.
  const role = list ? roleIn(list, user.id) : null;
  if (!role) throw ApiError.notFound('List not found');
  return { list, role };
}

async function loadItem(user, id) {
  if (!isId(id)) throw ApiError.notFound('To-do not found');
  const item = await TodoItem.findById(id);
  if (!item || item.removedAt) throw ApiError.notFound('To-do not found');
  const { list, role } = await loadList(user, item.list);
  return { item, list, role };
}

const mayEdit = (role, item, userId) => role === 'host' || idOf(item.createdBy) === userId;

// The ticket an item was made into, as the list shows it.
async function ticketsFor(ids) {
  if (!ids.length) return new Map();
  const Ticket = require('../models/Ticket');
  const pipe = require('../utils/ticketPipeline');
  const now = new Date();
  const list = await Ticket.find({ _id: { $in: ids } }).lean();
  return new Map(
    list.map((t) => [
      idOf(t._id),
      {
        _id: idOf(t._id),
        code: `TKT-${String(t.number).padStart(4, '0')}`,
        title: t.title,
        status: t.status,
        stageLabel: t.locked ? 'Locked' : pipe.stepLabel(t, t.stage),
        color: pipe.colorFor(t, now),
      },
    ])
  );
}

function itemView(item, list, role, userId, names, tickets, { withHistory = false } = {}) {
  const editable = mayEdit(role, item, userId);
  return {
    _id: idOf(item._id),
    list: idOf(list._id),
    listTitle: list.title,
    listColor: list.color,
    role,
    text: item.text,
    notes: item.notes || '',
    createdBy: names.get(idOf(item.createdBy)) || null,
    assignee: item.assignee ? names.get(idOf(item.assignee)) || null : null,
    dueAt: item.dueAt || null,
    quadrant: item.quadrant || null,
    state: item.state,
    doneBy: item.doneBy ? names.get(idOf(item.doneBy)) || null : null,
    doneAt: item.doneAt || null,
    verifiedBy: item.verifiedBy ? names.get(idOf(item.verifiedBy)) || null : null,
    verifiedAt: item.verifiedAt || null,
    sentBackNote: item.state === 'open' ? item.sentBackNote || '' : '',
    ticket: item.ticket ? tickets.get(idOf(item.ticket)) || null : null,
    order: item.order,
    createdAt: item.createdAt,
    can: {
      edit: editable,
      remove: editable,
      tick: item.state === 'open',
      untick: item.state === 'done' ? role === 'host' || idOf(item.doneBy) === userId : item.state === 'verified' ? role === 'host' || solo(list) : false,
      verify: role === 'host' && item.state === 'done',
      convert: editable && !item.ticket && item.state === 'open',
    },
    ...(withHistory
      ? { history: (item.history || []).map((h) => ({ at: h.at, by: h.by ? names.get(idOf(h.by))?.name || 'Someone' : 'Task Management', action: h.action, note: h.note || '' })) }
      : {}),
  };
}

// Many items, each with its list, in one go.
async function viewItems(user, items, listsById, opts) {
  const ids = items.flatMap((i) => [i.createdBy, i.assignee, i.doneBy, i.verifiedBy, ...(opts?.withHistory ? (i.history || []).map((h) => h.by) : [])]);
  const names = await people(ids);
  const tickets = await ticketsFor(items.filter((i) => i.ticket).map((i) => i.ticket));
  return items.map((i) => {
    const list = listsById.get(idOf(i.list));
    return itemView(i, list, roleIn(list, user.id), user.id, names, tickets, opts);
  });
}

function listView(list, role, names, counts = {}) {
  return {
    _id: idOf(list._id),
    title: list.title,
    color: list.color,
    host: names.get(idOf(list.host)) || null,
    members: (list.members || []).map((m) => names.get(idOf(m.user))).filter(Boolean),
    membersCanAdd: list.membersCanAdd !== false,
    archived: Boolean(list.archivedAt),
    role,
    counts: { open: counts.open || 0, waiting: counts.done || 0, verified: counts.verified || 0 },
    createdAt: list.createdAt,
  };
}

async function notify(userIds, actorId, { type, title, message }) {
  const to = userIds.filter((u) => u && u !== actorId);
  if (!to.length) return;
  await notificationService.createForUsers(to, { type, title, message }).catch((err) => logger.error({ err }, 'To-do notification failed'));
}

const push = (item, by, action, note) => item.history.push({ at: new Date(), by: by || null, action, note: note || '' });

// ---- lists --------------------------------------------------------------------------------

// This person's lists in the order they keep them; new ones after, oldest first.
async function inTheirOrder(user, rows) {
  const saved = await TodoListOrder.findOne({ user: user.id }).lean();
  const at = new Map((saved?.lists || []).map((id, i) => [idOf(id), i]));
  const place = (l) => (at.has(idOf(l._id)) ? at.get(idOf(l._id)) : Number.MAX_SAFE_INTEGER);
  return [...rows].sort((a, b) => place(a) - place(b) || new Date(a.createdAt) - new Date(b.createdAt));
}

async function lists(user, { archived = false } = {}) {
  const rows = await inTheirOrder(user, await TodoList.find({ $or: [{ host: user.id }, { 'members.user': user.id }], archivedAt: archived ? { $ne: null } : null }).sort({ createdAt: 1 }));
  const counts = await TodoItem.aggregate([
    { $match: { list: { $in: rows.map((l) => l._id) }, removedAt: null } },
    { $group: { _id: { list: '$list', state: '$state' }, n: { $sum: 1 } } },
  ]);
  const byList = new Map();
  for (const c of counts) {
    const k = idOf(c._id.list);
    byList.set(k, { ...(byList.get(k) || {}), [c._id.state]: c.n });
  }
  const names = await people(rows.flatMap((l) => everyoneOn(l)));
  return { lists: rows.map((l) => listView(l, roleIn(l, user.id), names, byList.get(idOf(l._id)))) };
}

// The order this person keeps their lists in — only lists they are on count.
async function orderLists(user, { ids }) {
  const wanted = [...new Set((ids || []).map(String))].filter(isId);
  const theirs = await TodoList.find({ _id: { $in: wanted }, $or: [{ host: user.id }, { 'members.user': user.id }] }).select('_id').lean();
  const ok = new Set(theirs.map((l) => idOf(l._id)));
  await TodoListOrder.updateOne({ user: user.id }, { $set: { lists: wanted.filter((id) => ok.has(id)) } }, { upsert: true });
  return lists(user);
}

async function createList(user, { title, color }) {
  const list = await TodoList.create({ title: title.trim(), ...(color ? { color } : {}), host: user.id, members: [] });
  const names = await people([user.id]);
  return { list: listView(list, 'host', names) };
}

async function getList(user, id) {
  const { list, role } = await loadList(user, id);
  const items = await TodoItem.find({ list: list._id, removedAt: null }).sort({ order: 1, createdAt: 1 });
  const names = await people(everyoneOn(list));
  const counts = items.reduce((acc, i) => ({ ...acc, [i.state]: (acc[i.state] || 0) + 1 }), {});
  return { list: listView(list, role, names, counts), items: await viewItems(user, items, new Map([[idOf(list._id), list]])) };
}

const hostOnly = (role, what) => {
  if (role !== 'host') throw ApiError.forbidden(`Only the list's host can ${what}`);
};

async function updateList(user, id, { title, color, membersCanAdd, archived }) {
  const { list, role } = await loadList(user, id);
  hostOnly(role, 'change the list');
  if (title !== undefined) list.title = title.trim();
  if (color !== undefined) list.color = color;
  if (membersCanAdd !== undefined) list.membersCanAdd = Boolean(membersCanAdd);
  if (archived !== undefined) list.archivedAt = archived ? list.archivedAt || new Date() : null;
  await list.save();
  return getList(user, id);
}

async function addMember(user, id, { userId }) {
  const { list, role } = await loadList(user, id);
  hostOnly(role, 'share it');
  if (roleIn(list, String(userId))) throw ApiError.conflict('They are already on this list');
  const who = await User.findOne({ _id: userId, isActive: { $ne: false } }).select('_id');
  if (!who) throw ApiError.badRequest('That person has no active login');
  list.members.push({ user: userId, addedBy: user.id, addedAt: new Date() });
  await list.save();
  const names = await people([user.id]);
  await notify([String(userId)], user.id, { type: NT.TODO_SHARED, title: `${names.get(user.id)?.name || 'Someone'} shared a to-do list with you`, message: `"${list.title}" is under Shared with me in Task Management → To-do.` });
  return getList(user, id);
}

// The host takes someone off; anyone may leave a list themselves. Their items stay.
async function removeMember(user, id, memberId) {
  const { list, role } = await loadList(user, id);
  if (role !== 'host' && String(memberId) !== user.id) throw ApiError.forbidden("Only the list's host can take someone off it");
  const before = list.members.length;
  list.members = list.members.filter((m) => idOf(m.user) !== String(memberId));
  if (list.members.length === before) throw ApiError.badRequest('They are not a member of this list');
  await list.save();
  return String(memberId) === user.id ? { left: true } : getList(user, id);
}

// The host hands the list to a member, and stays on it as a member.
async function transferHost(user, id, { userId }) {
  const { list, role } = await loadList(user, id);
  hostOnly(role, 'hand it over');
  if (!(list.members || []).some((m) => idOf(m.user) === String(userId))) throw ApiError.badRequest('Hand it to someone already on the list');
  list.members = list.members.filter((m) => idOf(m.user) !== String(userId));
  list.members.push({ user: list.host, addedBy: user.id, addedAt: new Date() });
  list.host = userId;
  await list.save();
  return getList(user, id);
}

// ---- items --------------------------------------------------------------------------------

async function checkAssignee(list, assignee) {
  if (!assignee) return null;
  if (!everyoneOn(list).includes(String(assignee))) throw ApiError.badRequest('Assign it to someone on the list');
  return assignee;
}

async function addItem(user, listId, { text, notes, dueAt, quadrant, assignee }) {
  const { list, role } = await loadList(user, listId);
  if (list.archivedAt) throw ApiError.conflict('This list is archived');
  if (role !== 'host' && list.membersCanAdd === false) throw ApiError.forbidden('The host has turned off adding items to this list');
  const to = await checkAssignee(list, assignee);
  const first = await TodoItem.findOne({ list: list._id, removedAt: null }).sort({ order: 1 }).select('order').lean();
  const item = new TodoItem({
    list: list._id,
    text: text.trim(),
    notes: notes?.trim() || '',
    createdBy: user.id,
    assignee: to,
    dueAt: dueAt || null,
    quadrant: quadrant || null,
    // New items go to the top.
    order: first ? first.order - 1 : Date.now(),
  });
  push(item, user.id, 'added');
  await item.save();
  if (to) await notify([String(to)], user.id, { type: NT.TODO_ASSIGNED, title: 'A to-do for you', message: `"${item.text}" on "${list.title}".` });
  return (await viewItems(user, [item], new Map([[idOf(list._id), list]])))[0];
}

async function updateItem(user, id, input) {
  const { item, list, role } = await loadItem(user, id);
  if (!mayEdit(role, item, user.id)) throw ApiError.forbidden('Only the host, or whoever added it, can change this item');
  const changed = [];
  if (input.text !== undefined && input.text.trim() !== item.text) {
    item.text = input.text.trim();
    changed.push('text');
  }
  if (input.notes !== undefined && input.notes.trim() !== (item.notes || '')) {
    item.notes = input.notes.trim();
    changed.push('notes');
  }
  if (input.dueAt !== undefined && String(input.dueAt || '') !== String(item.dueAt || '')) {
    item.dueAt = input.dueAt || null;
    changed.push('due date');
  }
  if (input.quadrant !== undefined && (input.quadrant || null) !== (item.quadrant || null)) {
    item.quadrant = input.quadrant || null;
    changed.push('box');
  }
  let newAssignee = null;
  if (input.assignee !== undefined && idOf(input.assignee) !== idOf(item.assignee)) {
    item.assignee = await checkAssignee(list, input.assignee);
    newAssignee = item.assignee;
    changed.push('assignee');
  }
  if (input.order !== undefined) item.order = input.order;
  if (changed.length) push(item, user.id, 'edited', changed.join(', '));
  await item.save();
  if (newAssignee) await notify([String(newAssignee)], user.id, { type: NT.TODO_ASSIGNED, title: 'A to-do for you', message: `"${item.text}" on "${list.title}".` });
  return (await viewItems(user, [item], new Map([[idOf(list._id), list]]), { withHistory: true }))[0];
}

// To another list ("change its head"): whoever may change the item, onto a
// list they may add to. It goes to the top there, as a new item would. Its
// person stays if they are on that list too; otherwise it is for anyone there.
async function moveItem(user, id, { list: toId }) {
  const { item, list: from, role } = await loadItem(user, id);
  if (!mayEdit(role, item, user.id)) throw ApiError.forbidden('Only the host, or whoever added it, can move this item');
  if (idOf(from._id) === String(toId)) throw ApiError.badRequest('It is already on that list');
  const { list: to, role: toRole } = await loadList(user, toId);
  if (to.archivedAt) throw ApiError.conflict(`“${to.title}” is archived`);
  if (toRole !== 'host' && to.membersCanAdd === false) throw ApiError.forbidden(`The host of “${to.title}” has turned off adding items`);
  const first = await TodoItem.findOne({ list: to._id, removedAt: null }).sort({ order: 1 }).select('order').lean();
  let note = `from “${from.title}” to “${to.title}”`;
  if (item.assignee && !everyoneOn(to).includes(idOf(item.assignee))) {
    const names = await people([item.assignee]);
    note += ` — ${names.get(idOf(item.assignee))?.name || 'its person'} is not on that list, so it is for anyone there now`;
    item.assignee = null;
  }
  item.list = to._id;
  item.order = first ? first.order - 1 : Date.now();
  push(item, user.id, 'moved it', note);
  await item.save();
  // Waiting for a check: the new list's host checks it now.
  if (item.state === 'done') {
    const names = await people([user.id]);
    await notify([idOf(to.host)], user.id, { type: NT.TODO_TO_VERIFY, title: `${names.get(user.id)?.name || 'Someone'} moved a ticked to-do to your list`, message: `"${item.text}" on "${to.title}" — check it and verify it.` });
  }
  return (await viewItems(user, [item], new Map([[idOf(to._id), to]]), { withHistory: true }))[0];
}

async function getItem(user, id) {
  const { item, list } = await loadItem(user, id);
  return (await viewItems(user, [item], new Map([[idOf(list._id), list]]), { withHistory: true }))[0];
}

// Ticking: the host's (or anyone's on a list of one) counts at once; a
// member's waits for the host's check.
async function tick(user, id) {
  const { item, list, role } = await loadItem(user, id);
  if (item.state !== 'open') throw ApiError.conflict('It is already ticked');
  const now = new Date();
  if (role === 'host' || solo(list)) {
    Object.assign(item, { state: 'verified', verifiedBy: user.id, verifiedAt: now, doneBy: item.doneBy || user.id, doneAt: item.doneAt || now, sentBackNote: '' });
    push(item, user.id, 'verified');
  } else {
    Object.assign(item, { state: 'done', doneBy: user.id, doneAt: now, sentBackNote: '' });
    push(item, user.id, 'ticked');
  }
  await item.save();
  if (item.state === 'done') {
    const names = await people([user.id]);
    await notify([idOf(list.host)], user.id, { type: NT.TODO_TO_VERIFY, title: `${names.get(user.id)?.name || 'Someone'} ticked a to-do`, message: `"${item.text}" on "${list.title}" — check it and verify it.` });
  }
  return getItem(user, id);
}

async function untick(user, id) {
  const { item, list, role } = await loadItem(user, id);
  const may = item.state === 'done' ? role === 'host' || idOf(item.doneBy) === user.id : item.state === 'verified' ? role === 'host' || solo(list) : false;
  if (!may) throw ApiError.forbidden(item.state === 'verified' ? 'Only the host can reopen a verified item' : 'It is not ticked');
  Object.assign(item, { state: 'open', verifiedBy: null, verifiedAt: null, doneBy: null, doneAt: null });
  push(item, user.id, 'reopened');
  await item.save();
  return getItem(user, id);
}

async function verify(user, id) {
  const { item, list, role } = await loadItem(user, id);
  hostOnly(role, 'verify it');
  if (item.state !== 'done') throw ApiError.conflict('Only a ticked item waiting for your check can be verified');
  Object.assign(item, { state: 'verified', verifiedBy: user.id, verifiedAt: new Date() });
  push(item, user.id, 'verified');
  await item.save();
  await notify([idOf(item.doneBy)], user.id, { type: NT.TODO_VERIFIED, title: 'Your to-do was verified', message: `"${item.text}" on "${list.title}".` });
  return getItem(user, id);
}

async function sendBack(user, id, { note }) {
  const { item, list, role } = await loadItem(user, id);
  hostOnly(role, 'send it back');
  if (item.state !== 'done') throw ApiError.conflict('Only a ticked item waiting for your check can be sent back');
  const by = idOf(item.doneBy);
  Object.assign(item, { state: 'open', doneBy: null, doneAt: null, sentBackNote: note.trim() });
  push(item, user.id, 'sent back', note.trim());
  await item.save();
  await notify([by], user.id, { type: NT.TODO_SENT_BACK, title: 'A to-do came back to you', message: `"${item.text}" on "${list.title}": ${note.trim()}` });
  return getItem(user, id);
}

async function removeItem(user, id) {
  const { item, role } = await loadItem(user, id);
  if (!mayEdit(role, item, user.id)) throw ApiError.forbidden('Only the host, or whoever added it, can remove this item');
  item.removedAt = new Date();
  item.removedBy = user.id;
  push(item, user.id, 'removed');
  await item.save();
  return { removed: true };
}

// After it is raised as a ticket, from the new ticket form.
async function linkTicket(user, id, { ticketId }) {
  const { item, role } = await loadItem(user, id);
  if (!mayEdit(role, item, user.id)) throw ApiError.forbidden('Only the host, or whoever added it, can make it a ticket');
  if (item.ticket) throw ApiError.conflict('It is already a ticket');
  const Ticket = require('../models/Ticket');
  const t = await Ticket.findById(ticketId).select('number raisedBy').lean();
  if (!t) throw ApiError.badRequest('That ticket was not found');
  if (idOf(t.raisedBy) !== user.id) throw ApiError.forbidden('Link it to a ticket you raised');
  item.ticket = t._id;
  push(item, user.id, 'made a ticket', `TKT-${String(t.number).padStart(4, '0')}`);
  await item.save();
  return getItem(user, id);
}

// A ticket made from to-dos finished: completed → verified (its approver has
// checked it); rejected → open again, with why.
async function ticketFinished(ticket, status, reason = '') {
  const items = await TodoItem.find({ ticket: ticket._id, removedAt: null });
  const code = `TKT-${String(ticket.number).padStart(4, '0')}`;
  for (const item of items) {
    if (status === 'completed' && item.state !== 'verified') {
      Object.assign(item, { state: 'verified', verifiedAt: new Date(), verifiedBy: null, sentBackNote: '' });
      push(item, null, 'verified', `${code} was completed`);
    } else if (status === 'rejected') {
      Object.assign(item, { state: 'open', verifiedAt: null, verifiedBy: null, doneBy: null, doneAt: null, sentBackNote: `${code} was rejected${reason ? `: ${reason}` : ''}` });
      push(item, null, 'reopened', `${code} was rejected`);
    } else continue;
    // eslint-disable-next-line no-await-in-loop
    await item.save();
  }
}

// ---- views across lists -------------------------------------------------------------------

// The end of today in India.
function endOfTodayIst(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60_000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() + 1) - 330 * 60_000);
}

async function view(user, which) {
  const mine = await TodoList.find({ $or: [{ host: user.id }, { 'members.user': user.id }], archivedAt: null });
  const byId = new Map(mine.map((l) => [idOf(l._id), l]));
  const base = { list: { $in: mine.map((l) => l._id) }, removedAt: null };
  let filter;
  if (which === 'today') filter = { ...base, state: { $ne: 'verified' }, dueAt: { $ne: null, $lt: endOfTodayIst() } };
  else if (which === 'verify') filter = { ...base, list: { $in: mine.filter((l) => idOf(l.host) === user.id).map((l) => l._id) }, state: 'done' };
  else if (which === 'assigned') filter = { ...base, assignee: user.id, state: { $ne: 'verified' } };
  else throw ApiError.notFound('No such view');
  const items = await TodoItem.find(filter).sort({ dueAt: 1, order: 1 });
  const counts = {
    today: await TodoItem.countDocuments({ ...base, state: { $ne: 'verified' }, dueAt: { $ne: null, $lt: endOfTodayIst() } }),
    verify: await TodoItem.countDocuments({ ...base, list: { $in: mine.filter((l) => idOf(l.host) === user.id).map((l) => l._id) }, state: 'done' }),
    assigned: await TodoItem.countDocuments({ ...base, assignee: user.id, state: { $ne: 'verified' } }),
  };
  return { items: await viewItems(user, items, byId), counts };
}

// Items due between two dates on the lists this person is on — the month
// calendar's to-do layer. Verified ones are left off.
async function dueBetween(user, { from, to }) {
  const mine = await TodoList.find({ $or: [{ host: user.id }, { 'members.user': user.id }], archivedAt: null });
  const byId = new Map(mine.map((l) => [idOf(l._id), l]));
  const items = await TodoItem.find({ list: { $in: mine.map((l) => l._id) }, removedAt: null, state: { $ne: 'verified' }, dueAt: { $gte: from, $lte: to } }).sort({ dueAt: 1 }).limit(500);
  return { items: await viewItems(user, items, byId) };
}

// Everyone with an active login — whom a list can be shared with.
async function everyone() {
  const list = await User.find({ isActive: { $ne: false } }).select('username role employeeLink').populate('employeeLink', 'firstName lastName designation status').lean();
  return {
    people: list
      .filter((u) => !u.employeeLink || u.employeeLink.status !== 'inactive')
      .map((u) => ({ _id: idOf(u._id), name: nameOfUser(u), designation: u.employeeLink?.designation || '', employeeId: idOf(u.employeeLink) }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

module.exports = {
  lists,
  orderLists,
  createList,
  getList,
  updateList,
  addMember,
  removeMember,
  transferHost,
  addItem,
  getItem,
  updateItem,
  moveItem,
  tick,
  untick,
  verify,
  sendBack,
  removeItem,
  linkTicket,
  ticketFinished,
  view,
  dueBetween,
  everyone,
};

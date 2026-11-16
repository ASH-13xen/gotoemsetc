const TaskClient = require('../../models/TaskClient');
const Meeting = require('../../models/Meeting');
const Employee = require('../../models/Employee');
const User = require('../../models/User');
const ApiError = require('../../utils/ApiError');
const org = require('../orgHierarchy.service');
const notificationService = require('../notification.service');
const logger = require('../../utils/logger');
const { EMPLOYEE_STATUS, NOTIFICATION_TYPES } = require('../../config/constants');
const access = require('./access');
const { idOf, employees, users, logEvent } = require('./common');

// Handing a client over (the SMM or CM changes): the handover sheet — one
// page with everything the new person needs, read from the same records as
// the client file — and the handover itself: the new point of contact, a
// note, and when they read the sheet.

const clients = () => require('./clients');
const approvals = () => require('./approvals');
const vault = () => require('./vault');
const onboarding = () => require('./onboarding');

// The CEO, admin, the Team Lead, the client's point of contact, or a head of its team.
function canHandOver(user, ctx, c) {
  if (access.seesAll(user)) return true;
  const me = idOf(user.employeeLink);
  if (!me) return false;
  if (idOf(c.pointOfContact) === me) return true;
  const team = access.teamOf(ctx.client, ctx.month);
  return Boolean(team && org.teamHeads(ctx.chart, team).map(idOf).includes(me));
}

async function sheet(user, clientId) {
  const ctx = await access.client(user, clientId);
  const id = ctx.client._id;
  const [file, c, moms, ap, inVault] = await Promise.all([
    clients().file(user, id),
    TaskClient.findById(id).select('name contacts pointOfContact onboarding handovers').lean(),
    Meeting.find({ client: id, isDeleted: { $ne: true }, 'mom.writtenAt': { $ne: null } }).sort({ scheduledAt: -1 }).limit(3).lean(),
    approvals().list(user, { clientId: id }),
    vault().summary(id),
  ]);
  const people = await employees((c.handovers || []).flatMap((h) => [h.from, h.to]));
  const by = await users((c.handovers || []).map((h) => h.by));
  const me = idOf(user.employeeLink);
  const last = (c.handovers || []).slice(-1)[0] || null;
  return {
    generatedAt: new Date(),
    file,
    moms: moms.map((m) => ({ _id: idOf(m._id), title: m.title || 'Meeting', scheduledAt: m.scheduledAt, summary: m.mom?.summary || '', decisions: m.mom?.decisions || [] })),
    approvals: {
      ready: ap.ready.map((a) => ({ _id: a._id, typeLabel: a.typeLabel, postAt: a.postAt, round: a.round })),
      waiting: ap.waiting.map((a) => ({ _id: a._id, typeLabel: a.typeLabel, postAt: a.postAt, waitingDays: a.waitingDays, round: a.round })),
    },
    // By name only — the passwords stay in the vault (admin and the CEO).
    vault: inVault,
    onboarding: await onboarding().summaryOf(c),
    handovers: (c.handovers || [])
      .slice()
      .reverse()
      .map((h) => ({ _id: idOf(h._id), at: h.at, from: people.get(idOf(h.from))?.name || null, to: people.get(idOf(h.to))?.name || '', by: by.get(idOf(h.by))?.name || '', note: h.note || '', readAt: h.readAt || null })),
    // The latest handover is to me and I haven't said I've read it.
    toRead: Boolean(last && me && idOf(last.to) === me && !last.readAt),
    can: { handOver: canHandOver(user, ctx, c) },
  };
}

async function handOver(user, clientId, { to, note }) {
  const ctx = await access.client(user, clientId);
  const c = await TaskClient.findById(ctx.client._id).select('name pointOfContact').lean();
  if (!canHandOver(user, ctx, c)) throw ApiError.forbidden('The CEO, admin, the Team Lead, the client’s point of contact or a head of its team hand it over');
  const e = await Employee.findOne({ _id: to, status: EMPLOYEE_STATUS.ACTIVE, isDeleted: { $ne: true } }).select('firstName lastName').lean();
  if (!e) throw ApiError.badRequest('That person is no longer here');
  const { ids, anyone } = access.assignableIds(user, ctx.chart, ctx.client, ctx.month);
  if (!anyone && !ids.has(idOf(to))) throw ApiError.badRequest(`Hand it to someone in ${c.name}'s team`);
  if (idOf(c.pointOfContact) === idOf(to)) throw ApiError.badRequest(`${e.firstName} is already ${c.name}'s point of contact`);
  const clean = String(note || '').trim().slice(0, 4000);
  await TaskClient.updateOne(
    { _id: c._id },
    { $set: { pointOfContact: e._id }, $push: { handovers: { at: new Date(), from: c.pointOfContact || null, to: e._id, by: user.id, note: clean, readAt: null } } }
  );
  const names = await employees([c.pointOfContact, e._id]);
  const toName = names.get(idOf(e._id))?.name || 'them';
  const fromName = names.get(idOf(c.pointOfContact))?.name || null;
  await logEvent(c._id, user, 'handover', `Handed over to ${toName}${fromName ? ` (from ${fromName})` : ''}${clean ? ` — ${clean}` : ''}`);
  try {
    const u = await User.find({ employeeLink: e._id, isActive: true }).select('_id').lean();
    const byName = (await users([user.id])).get(idOf(user.id))?.name || 'Someone';
    if (u.length) await notificationService.createForUsers(u.map((x) => x._id), { type: NOTIFICATION_TYPES.HUB_HANDOVER, title: `${c.name} is yours now`, message: `${byName} handed ${c.name} over to you. Read its handover sheet in the CMS${clean ? ` — “${clean.slice(0, 200)}”` : ''}.` });
  } catch (err) {
    logger.error({ err }, 'Telling the new point of contact failed');
  }
  return sheet(user, clientId);
}

// The new point of contact: "I've read it".
async function markRead(user, clientId) {
  const ctx = await access.client(user, clientId);
  const c = await TaskClient.findById(ctx.client._id).select('handovers').lean();
  const last = (c.handovers || []).slice(-1)[0];
  if (!last || idOf(last.to) !== idOf(user.employeeLink)) throw ApiError.badRequest('There is no handover to you to read');
  if (!last.readAt) {
    await TaskClient.updateOne({ _id: c._id, 'handovers._id': last._id }, { $set: { 'handovers.$.readAt': new Date() } });
    const name = (await users([user.id])).get(idOf(user.id))?.name || 'They';
    await logEvent(c._id, user, 'handover', `${name} read the handover sheet`);
  }
  return sheet(user, clientId);
}

module.exports = { sheet, handOver, markRead };

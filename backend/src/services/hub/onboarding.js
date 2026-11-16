const TaskClient = require('../../models/TaskClient');
const ClientVaultItem = require('../../models/ClientVaultItem');
const ClientMonth = require('../../models/ClientMonth');
const Meeting = require('../../models/Meeting');
const Invoice = require('../../models/Invoice');
const Portal = require('../../models/Portal');
const ApiError = require('../../utils/ApiError');
const { HUB_ONBOARDING, HUB_VAULT_KIND, INVOICE_STATUS } = require('../../config/constants');
const access = require('./access');
const { idOf, users, logEvent } = require('./common');

// A new client's first steps (the template: HUB_ONBOARDING). Started by hand
// for a new client — the ones from before it have none. A step the CMS can
// see is done ticks itself (an agreement or brand kit in the vault, the
// Instagram login, the kick-off MOM, the first month plan, the portal, the
// first invoice) — read live, never copied. The client's steps show in their
// portal, where they tick them off (services/portal/data.js).

const TEMPLATE = new Map(HUB_ONBOARDING.map((t) => [t.key, t]));

// What the CMS can see is done, for one client.
async function autoDone(c) {
  const [vault, month, mom, invoice, portal] = await Promise.all([
    ClientVaultItem.find({ client: c._id, removedAt: null }).select('kind platform category').lean(),
    ClientMonth.exists({ client: c._id }),
    Meeting.exists({ client: c._id, isDeleted: { $ne: true }, 'mom.writtenAt': { $ne: null } }),
    Invoice.exists({ client: c._id, status: { $in: [INVOICE_STATUS.SENT, INVOICE_STATUS.PAID] } }),
    Portal.exists({ client: c._id, active: true }),
  ]);
  const doc = (category) => vault.some((v) => v.kind === HUB_VAULT_KIND.DOCUMENT && v.category === category);
  const login = (...platforms) => vault.some((v) => v.kind === HUB_VAULT_KIND.LOGIN && platforms.includes(v.platform));
  return {
    agreement: doc('agreement'),
    brand: doc('brand'),
    instagram: login('instagram'),
    facebook: login('facebook', 'meta_business'),
    invoice: Boolean(invoice),
    mom: Boolean(mom),
    contacts: Boolean((c.contacts || []).length && c.pointOfContact),
    month: Boolean(month),
    portal: Boolean(portal),
  };
}

async function viewOf(c) {
  if (!c.onboarding) return { started: false, items: [], done: 0, total: 0, complete: false };
  const auto = await autoDone(c);
  const names = await users(c.onboarding.items.map((i) => i.doneBy).filter(Boolean));
  const items = c.onboarding.items.map((i) => {
    const rule = i.key ? TEMPLATE.get(i.key)?.auto : null;
    const byItself = Boolean(rule && auto[rule]);
    const done = Boolean(i.doneAt) || byItself;
    return {
      _id: idOf(i._id),
      key: i.key || null,
      text: i.text,
      who: i.who,
      done,
      doneAt: i.doneAt || null,
      doneByName: i.doneByName || names.get(idOf(i.doneBy))?.name || '',
      byItself: byItself && !i.doneAt,
      auto: Boolean(rule),
      note: i.note || '',
      skipped: Boolean(i.skipped),
      custom: !i.key,
    };
  });
  const counted = items.filter((i) => !i.skipped);
  const done = counted.filter((i) => i.done).length;
  return { started: true, startedAt: c.onboarding.startedAt, items, done, total: counted.length, complete: counted.length > 0 && done === counted.length };
}

const load = (id) => TaskClient.findById(id).select('name contacts pointOfContact onboarding').lean();

async function get(user, clientId) {
  const ctx = await access.client(user, clientId);
  return { onboarding: await viewOf(await load(ctx.client._id)) };
}

async function start(user, clientId) {
  const ctx = await access.client(user, clientId);
  const res = await TaskClient.updateOne(
    { _id: ctx.client._id, onboarding: null },
    { $set: { onboarding: { startedAt: new Date(), startedBy: user.id, items: HUB_ONBOARDING.map((t) => ({ key: t.key, text: t.text, who: t.who })) } } }
  );
  if (!res.modifiedCount) throw ApiError.conflict('Onboarding has already started for this client');
  await logEvent(ctx.client._id, user, 'onboarding', 'Onboarding checklist started');
  return get(user, clientId);
}

async function addItem(user, clientId, { text, who = 'us' }) {
  const ctx = await access.client(user, clientId);
  const clean = String(text || '').trim().slice(0, 200);
  if (!clean) throw ApiError.badRequest('Write the step');
  const res = await TaskClient.updateOne({ _id: ctx.client._id, onboarding: { $ne: null } }, { $push: { 'onboarding.items': { text: clean, who: who === 'client' ? 'client' : 'us' } } });
  if (!res.modifiedCount) throw ApiError.badRequest('Start the onboarding checklist first');
  return get(user, clientId);
}

// Ticked off (or not), a note, or "not needed for this client" — by one of
// ours (`user`) or by the client in their portal (`name`).
async function setItem(clientId, itemId, { done, note, skipped }, { user = null, name = '' } = {}) {
  const c = await load(clientId);
  const item = c?.onboarding?.items.find((i) => idOf(i._id) === idOf(itemId));
  if (!item) throw ApiError.notFound('Not found');
  const set = {};
  const p = (k) => `onboarding.items.$.${k}`;
  if (done !== undefined) {
    Object.assign(set, done ? { [p('doneAt')]: new Date(), [p('doneBy')]: user?.id || null, [p('doneByName')]: user ? '' : name } : { [p('doneAt')]: null, [p('doneBy')]: null, [p('doneByName')]: '' });
  }
  if (note !== undefined) set[p('note')] = String(note || '').trim().slice(0, 500);
  if (skipped !== undefined) set[p('skipped')] = Boolean(skipped);
  if (!Object.keys(set).length) return viewOf(c);
  await TaskClient.updateOne({ _id: c._id, 'onboarding.items._id': item._id }, { $set: set });
  if (done !== undefined && Boolean(done) !== Boolean(item.doneAt)) {
    await logEvent(c._id, user, 'onboarding', `${done ? 'Done' : 'Reopened'}: ${item.text}${user ? '' : ` — ${name} (in the portal)`}`);
  }
  return viewOf(await load(c._id));
}

async function update(user, clientId, itemId, patch) {
  const ctx = await access.client(user, clientId);
  return { onboarding: await setItem(ctx.client._id, itemId, patch, { user }) };
}

// The client's own steps, for their portal.
async function forClient(clientId) {
  const v = await viewOf(await load(clientId));
  return v.items.filter((i) => i.who === 'client' && !i.skipped).map((i) => ({ _id: i._id, text: i.text, done: i.done, doneAt: i.doneAt, doneByName: i.doneByName, byItself: i.byItself }));
}
async function tickByClient(clientId, itemId, { done = true, name }) {
  const c = await load(clientId);
  const item = c?.onboarding?.items.find((i) => idOf(i._id) === idOf(itemId) && i.who === 'client' && !i.skipped);
  if (!item) throw ApiError.notFound('Not found');
  await setItem(clientId, itemId, { done }, { name });
  return { ok: true };
}

// For the client file and the handover sheet: how far it has got.
async function summaryOf(c) {
  const v = await viewOf(c);
  return v.started ? { started: true, done: v.done, total: v.total, complete: v.complete } : { started: false };
}

module.exports = { get, start, addItem, update, forClient, tickByClient, viewOf, summaryOf };

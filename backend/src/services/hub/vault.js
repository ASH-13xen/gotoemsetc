const ClientVaultItem = require('../../models/ClientVaultItem');
const ApiError = require('../../utils/ApiError');
const org = require('../orgHierarchy.service');
const vaultCrypto = require('./vaultCrypto');
const { HUB_VAULT_KIND, HUB_VAULT_PLATFORMS, HUB_VAULT_CATEGORIES } = require('../../config/constants');
const access = require('./access');
const { idOf, users, logEvent } = require('./common');

// A client's vault: their logins and documents (models/ClientVaultItem.js).
// On our side only admin and the CEO open it (the decision: "keep it
// simple"); the client sees and keeps their own in their portal
// (services/portal/data.js). A password is revealed one at a time and every
// reveal — and every file opened — is noted on the entry, for both sides to
// see. Nothing is deleted: removing an entry marks it removed — and admin
// and the CEO still see it, and can put it back.
//
// Passwords are encrypted with the vault's own key (services/hub/vaultCrypto.js),
// which admin can always recover with the recovery code — a changed server
// key never loses a client's password.

const SEEN_KEPT = 100;
const PLATFORM_LABEL = { instagram: 'Instagram', facebook: 'Facebook', meta_business: 'Meta Business Suite', google: 'Google', youtube: 'YouTube', linkedin: 'LinkedIn', website: 'Website', email: 'Email', other: 'Other' };

// What either side sees of an entry — never the password or the file itself.
// The client sees our side as "our team", never our people's names.
const OURS = 'our team';
function view(item, { forClient = false } = {}) {
  const seen = (item.seen || []).slice(-8).reverse();
  const ours = (name, via) => (forClient && via !== 'portal' ? OURS : name || '');
  return {
    _id: idOf(item._id),
    kind: item.kind,
    label: item.label,
    platform: item.platform || null,
    platformLabel: item.platform ? PLATFORM_LABEL[item.platform] : null,
    username: item.username || '',
    url: item.url || '',
    codesGoTo: item.codesGoTo || '',
    hasPassword: Boolean(item.password),
    passwordChangedAt: item.passwordChangedAt || null,
    passwordChangedByName: item.passwordChangedAt ? ours(item.passwordChangedByName, item.passwordChangedVia || (item.fromPortal ? 'portal' : 'cms')) : '',
    category: item.category || null,
    link: item.link || '',
    fileName: item.fileName || '',
    mimeType: item.mimeType || '',
    sizeBytes: item.sizeBytes || 0,
    hasFile: (item.sizeBytes || 0) > 0,
    notes: item.notes || '',
    addedByName: ours(item.addedByName, item.fromPortal ? 'portal' : 'cms'),
    fromPortal: Boolean(item.fromPortal),
    updatedByName: forClient ? '' : item.updatedByName || '',
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
    seen: seen.map((s) => ({ at: s.at, byName: ours(s.byName, s.via), via: s.via, what: s.what })),
  };
}

const trimmed = (v, max) => (v === undefined ? undefined : String(v ?? '').trim().slice(0, max));
const isLink = (v) => /^https?:\/\/\S+$/i.test(v || '');

// The fields a change may set — only those given; an empty password never
// clears the saved one.
function fieldsOf(body, kind) {
  const out = {};
  const set = (k, v) => v !== undefined && (out[k] = v);
  set('label', trimmed(body.label, 120));
  set('notes', trimmed(body.notes, 2000));
  if (kind === HUB_VAULT_KIND.LOGIN) {
    if (body.platform !== undefined) {
      if (body.platform && !HUB_VAULT_PLATFORMS.includes(body.platform)) throw ApiError.badRequest('Choose the platform');
      out.platform = body.platform || null;
    }
    set('username', trimmed(body.username, 200));
    set('url', trimmed(body.url, 500));
    set('codesGoTo', trimmed(body.codesGoTo, 200));
    if (out.url && !isLink(out.url)) throw ApiError.badRequest('The address starts with https://');
  } else {
    if (body.category !== undefined) {
      if (body.category && !HUB_VAULT_CATEGORIES.includes(body.category)) throw ApiError.badRequest('Choose what kind of document it is');
      out.category = body.category || null;
    }
    set('link', trimmed(body.link, 1000));
    if (out.link && !isLink(out.link)) throw ApiError.badRequest('The link starts with https://');
  }
  if (out.label === '') throw ApiError.badRequest('Give it a name');
  return out;
}

// ---------------------------------------------------------------- the same, for either side
// `actor`: { user (ours) or null, name, via: 'cms' | 'portal' }

async function listFor(clientId, { forClient = false } = {}) {
  const items = await ClientVaultItem.find({ client: clientId, removedAt: null }).select('+password').sort({ kind: 1, label: 1 }).lean();
  const v = (i) => view(i, { forClient });
  return {
    logins: items.filter((i) => i.kind === HUB_VAULT_KIND.LOGIN).map(v),
    documents: items.filter((i) => i.kind === HUB_VAULT_KIND.DOCUMENT).map(v),
    platforms: HUB_VAULT_PLATFORMS.map((key) => ({ key, label: PLATFORM_LABEL[key] })),
    categories: HUB_VAULT_CATEGORIES,
  };
}

async function addTo(clientId, kind, body, file, actor) {
  const fields = fieldsOf(body, kind);
  const password = kind === HUB_VAULT_KIND.LOGIN ? String(body.password || '') : '';
  if (kind === HUB_VAULT_KIND.LOGIN) {
    if (!fields.label) fields.label = [fields.platform ? PLATFORM_LABEL[fields.platform] : '', fields.username].filter(Boolean).join(' — ');
    if (!fields.label) throw ApiError.badRequest('Give the login a name, or its platform and username');
  } else {
    if (!file && !fields.link) throw ApiError.badRequest('Add the file, or a link to it');
    if (!fields.label) fields.label = file?.originalname || 'Document';
  }
  const now = new Date();
  const item = await ClientVaultItem.create({
    client: clientId,
    kind,
    ...fields,
    ...(password ? { password: await vaultCrypto.encrypt(password.slice(0, 500)), passwordChangedAt: now, passwordChangedByName: actor.name, passwordChangedVia: actor.via } : {}),
    ...(file ? { fileName: file.originalname, mimeType: file.mimetype, sizeBytes: file.size, data: file.buffer } : {}),
    addedBy: actor.user?.id || null,
    addedByName: actor.name,
    fromPortal: actor.via === 'portal',
  });
  await logEvent(clientId, actor.user, 'vault', `${actor.via === 'portal' ? `${actor.name} (in the portal) added` : 'Added to the vault:'} ${kind === HUB_VAULT_KIND.LOGIN ? 'the login' : 'the document'} “${item.label}”`);
  return view(await ClientVaultItem.findById(item._id).select('+password').lean(), { forClient: actor.via === 'portal' });
}

async function updateItem(item, body, actor) {
  const fields = fieldsOf(body, item.kind);
  const password = item.kind === HUB_VAULT_KIND.LOGIN && body.password ? String(body.password).slice(0, 500) : '';
  const set = { ...fields, updatedByName: actor.name };
  if (password) Object.assign(set, { password: await vaultCrypto.encrypt(password), passwordChangedAt: new Date(), passwordChangedByName: actor.name, passwordChangedVia: actor.via });
  await ClientVaultItem.updateOne({ _id: item._id }, { $set: set });
  const who = actor.via === 'portal' ? `${actor.name} (in the portal)` : null;
  await logEvent(item.client, actor.user, 'vault', `${password ? 'Password changed' : 'Updated'}: “${fields.label || item.label}”${who ? ` — by ${who}` : ''}`);
  return view(await ClientVaultItem.findById(item._id).select('+password').lean(), { forClient: actor.via === 'portal' });
}

const noteSeen = (item, actor, what) =>
  ClientVaultItem.updateOne({ _id: item._id }, { $push: { seen: { $each: [{ at: new Date(), byName: actor.name, via: actor.via, what }], $slice: -SEEN_KEPT } } });

async function revealItem(item, actor) {
  if (!item.password) throw ApiError.notFound('No password is saved for this login');
  const password = await vaultCrypto.decrypt(item.password);
  await noteSeen(item, actor, 'password');
  return { password };
}

async function fileOf(itemId, actor) {
  const item = await ClientVaultItem.findById(itemId).select('+data');
  if (!item?.data?.length) throw ApiError.notFound('There is no file here — it may be a link');
  await noteSeen(item, actor, 'file');
  return { data: item.data, fileName: item.fileName || 'document', mimeType: item.mimeType || 'application/octet-stream' };
}

async function removeItem(item, actor) {
  await ClientVaultItem.updateOne({ _id: item._id }, { $set: { removedAt: new Date(), removedByName: actor.name } });
  await logEvent(item.client, actor.user, 'vault', `Removed from the vault: “${item.label}”${actor.via === 'portal' ? ` — by ${actor.name} (in the portal)` : ''}`);
  return { ok: true };
}

// ---------------------------------------------------------------- our side: admin and the CEO

const canOpen = (user) => org.seesEveryone(user);

async function guard(user, clientId) {
  const ctx = await access.client(user, clientId);
  if (!canOpen(user)) throw ApiError.forbidden('Only admin and the CEO open a client’s vault');
  return ctx;
}
async function staffActor(user) {
  const name = (await users([user.id])).get(idOf(user.id))?.name || user.username || 'Admin';
  return { user, name, via: 'cms' };
}
async function staffItem(user, id, { removed = false } = {}) {
  const item = await ClientVaultItem.findById(id).select('+password').lean();
  if (!item || Boolean(item.removedAt) !== removed) throw ApiError.notFound('Not found');
  await guard(user, item.client);
  return item;
}

async function list(user, clientId) {
  const ctx = await guard(user, clientId);
  // What was removed — by us or by the client in their portal — stays here for
  // admin and the CEO, who can put it back.
  const removed = await ClientVaultItem.find({ client: ctx.client._id, removedAt: { $ne: null } }).select('+password').sort({ removedAt: -1 }).lean();
  return {
    ...(await listFor(ctx.client._id)),
    removed: removed.map((i) => ({ ...view(i), removedAt: i.removedAt, removedByName: i.removedByName || '' })),
    key: await keyStatus(user),
  };
}
async function add(user, clientId, kind, body, file = null) {
  const ctx = await guard(user, clientId);
  return { item: await addTo(ctx.client._id, kind, body, file, await staffActor(user)) };
}
async function update(user, id, body) {
  return { item: await updateItem(await staffItem(user, id), body, await staffActor(user)) };
}
async function reveal(user, id) {
  return revealItem(await staffItem(user, id), await staffActor(user));
}
async function file(user, id) {
  const item = await staffItem(user, id);
  return fileOf(item._id, await staffActor(user));
}
async function remove(user, id) {
  return removeItem(await staffItem(user, id), await staffActor(user));
}
async function restore(user, id) {
  const item = await staffItem(user, id, { removed: true });
  const actor = await staffActor(user);
  await ClientVaultItem.updateOne({ _id: item._id }, { $set: { removedAt: null, removedByName: '' } });
  await logEvent(item.client, user, 'vault', `Put back in the vault: “${item.label}”`);
  return { ok: true, by: actor.name };
}

// ---------------------------------------------------------------- the vault's key (admin and the CEO)

function keyGuard(user) {
  if (!canOpen(user)) throw ApiError.forbidden('Only admin and the CEO look after the vault');
}
async function keyStatus(user) {
  keyGuard(user);
  const s = await vaultCrypto.status();
  const by = s.recoverySetBy ? (await users([s.recoverySetBy])).get(idOf(s.recoverySetBy))?.name || '' : '';
  return { locked: s.locked, recoverySet: s.recoverySet, recoverySetAt: s.recoverySetAt, recoverySetByName: by, unlockedAt: s.unlockedAt };
}
async function makeRecoveryCode(user) {
  keyGuard(user);
  return vaultCrypto.makeRecoveryCode(user);
}
async function unlock(user, code) {
  keyGuard(user);
  await vaultCrypto.unlock(user, code);
  return keyStatus(user);
}

// ---------------------------------------------------------------- the client's side (their portal)

async function clientItem(clientId, id) {
  const item = await ClientVaultItem.findById(id).select('+password').lean();
  if (!item || item.removedAt || idOf(item.client) !== idOf(clientId)) throw ApiError.notFound('Not found');
  return item;
}
const clientActor = (name) => ({ user: null, name, via: 'portal' });
// A locked vault, as the client hears it.
const plainly = (p) =>
  p.catch((err) => {
    if (err?.statusCode === 423) throw new ApiError(423, 'Your passwords are safe, but can’t be opened just now — our team has been told. Please try again a little later.');
    throw err;
  });
const portal = {
  list: (clientId) => listFor(clientId, { forClient: true }),
  add: async (clientId, kind, body, file, name) => ({ item: await plainly(addTo(clientId, kind, body, file, clientActor(name))) }),
  update: async (clientId, id, body, name) => ({ item: await plainly(updateItem(await clientItem(clientId, id), body, clientActor(name))) }),
  reveal: async (clientId, id, name) => plainly(revealItem(await clientItem(clientId, id), clientActor(name))),
  file: async (clientId, id, name) => fileOf((await clientItem(clientId, id))._id, clientActor(name)),
  remove: async (clientId, id, name) => removeItem(await clientItem(clientId, id), clientActor(name)),
};

// What a client's vault holds, by name only — for the handover sheet and onboarding.
async function summary(clientId) {
  const items = await ClientVaultItem.find({ client: clientId, removedAt: null }).select('kind label platform category').lean();
  return items.map((i) => ({ kind: i.kind, label: i.label, platform: i.platform || null, category: i.category || null }));
}

module.exports = { list, add, update, reveal, file, remove, restore, keyStatus, makeRecoveryCode, unlock, portal, summary, canOpen, PLATFORM_LABEL };

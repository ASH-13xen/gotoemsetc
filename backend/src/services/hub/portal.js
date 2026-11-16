const Portal = require('../../models/Portal');
const ApiError = require('../../utils/ApiError');
const env = require('../../config/env');
const access = require('./access');
const { idOf, users, logEvent } = require('./common');
const portalAuth = require('../portal/auth');
const portalTheme = require('../portal/theme');

// A client's portal, from the CMS: its address and login (the CEO, admin and
// the Team Lead set those up), its look (anyone on the client's team edits the
// draft and publishes it), and "view as client" — the real portal, read-only,
// for half an hour.

// Subdomains that can't be a client's.
const RESERVED = new Set(['www', 'api', 'app', 'admin', 'portal', 'mail', 'email', 'smtp', 'ftp', 'cms', 'ems', 'crm', 'tasks', 'sales', 'hr', 'static', 'assets', 'cdn', 'login', 'help', 'support', 'status', 'test', 'dev', 'staging']);
const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

function checkSlug(slug) {
  const s = String(slug || '').trim().toLowerCase();
  if (!SLUG.test(s)) throw ApiError.badRequest('The address: 3 to 40 letters, numbers or dashes (not at the start or end)');
  if (RESERVED.has(s)) throw ApiError.badRequest('That address is kept for something else — choose another');
  return s;
}

// The client's portal address: https://<slug>.gotofriend.in, or what
// PORTAL_URL_TEMPLATE says ({slug} in it) — e.g. a local copy in development.
function urlOf(slug) {
  const template = process.env.PORTAL_URL_TEMPLATE || `https://{slug}.${env.portalDomain}`;
  return template.replace('{slug}', slug);
}
const withParams = (url, params) => `${url}${url.includes('?') ? '&' : '?'}${new URLSearchParams(params).toString()}`;

const suggestSlug = (name) =>
  String(name || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 40) || 'client';

async function view(user, ctx, p) {
  const c = ctx.client;
  const people = p ? await users([p.publishedBy, ...(p.themeHistory || []).map((h) => h.by)]) : new Map();
  return {
    portal: p
      ? {
          slug: p.slug,
          url: urlOf(p.slug),
          active: p.active,
          hasPassword: Boolean(p.passwordHash),
          passwordSetAt: p.passwordSetAt,
          lastLoginAt: p.lastLoginAt,
          lockedUntil: p.lockedUntil && p.lockedUntil > new Date() ? p.lockedUntil : null,
          logins: (p.logins || []).slice(0, 20).map((l) => ({ at: l.at, ok: l.ok, agent: l.agent || '' })),
          theme: portalTheme.clean(p.theme, c).theme,
          draft: portalTheme.clean(p.themeDraft || p.theme, c).theme,
          draftChanged: Boolean(p.themeDraft) && JSON.stringify(portalTheme.clean(p.themeDraft, c).theme) !== JSON.stringify(portalTheme.clean(p.theme, c).theme),
          publishedAt: p.publishedAt,
          publishedBy: people.get(idOf(p.publishedBy))?.name || null,
          history: (p.themeHistory || []).slice(0, 10).map((h, i) => ({ index: i, at: h.at, by: people.get(idOf(h.by))?.name || null, brand: h.theme?.colors?.brand || null, layout: h.theme?.layout || null })),
        }
      : null,
    suggestedSlug: suggestSlug(c.name),
    domain: env.portalDomain,
    fonts: portalTheme.FONTS,
    layouts: portalTheme.LAYOUTS,
    radii: portalTheme.RADII,
    defaults: portalTheme.defaultTheme(c),
    can: { setUp: access.managesTeams(user) },
  };
}

async function load(user, clientId) {
  const ctx = await access.client(user, clientId);
  const p = await Portal.findOne({ client: ctx.client._id });
  return { ctx, p };
}
const mustManage = (user) => {
  if (!access.managesTeams(user)) throw ApiError.forbidden('Only the CEO, admin and the Team Lead set up a client’s portal login');
};
const mustExist = (p) => {
  if (!p) throw ApiError.badRequest('Set up the portal first');
};

async function get(user, clientId) {
  const { ctx, p } = await load(user, clientId);
  return view(user, ctx, p);
}

async function create(user, clientId, { slug, password }) {
  mustManage(user);
  const { ctx, p } = await load(user, clientId);
  if (p) throw ApiError.badRequest('This client already has a portal');
  const s = checkSlug(slug);
  if (await Portal.exists({ slug: s })) throw ApiError.badRequest('That address is taken');
  portalAuth.checkPassword(password);
  const theme = portalTheme.defaultTheme(ctx.client);
  const made = await Portal.create({
    client: ctx.client._id,
    slug: s,
    passwordHash: await portalAuth.hash(password),
    passwordSetAt: new Date(),
    theme,
    themeDraft: theme,
    publishedAt: new Date(),
    publishedBy: user.id,
    createdBy: user.id,
  });
  await logEvent(ctx.client._id, user, 'portal', `Portal set up at ${urlOf(s)}`);
  return view(user, ctx, made);
}

async function update(user, clientId, { slug, active }) {
  mustManage(user);
  const { ctx, p } = await load(user, clientId);
  mustExist(p);
  if (slug !== undefined && slug !== p.slug) {
    const s = checkSlug(slug);
    if (await Portal.exists({ slug: s, _id: { $ne: p._id } })) throw ApiError.badRequest('That address is taken');
    p.slug = s;
    await logEvent(ctx.client._id, user, 'portal', `Portal address changed to ${urlOf(s)}`);
  }
  if (active !== undefined && active !== p.active) {
    p.active = Boolean(active);
    // Switched off: every device is signed out.
    if (!p.active) p.tokenVersion += 1;
    await logEvent(ctx.client._id, user, 'portal', p.active ? 'Portal switched on' : 'Portal switched off');
  }
  p.updatedBy = user.id;
  await p.save();
  return view(user, ctx, p);
}

async function setPassword(user, clientId, { password }) {
  mustManage(user);
  const { ctx, p } = await load(user, clientId);
  mustExist(p);
  portalAuth.checkPassword(password);
  p.passwordHash = await portalAuth.hash(password);
  p.passwordSetAt = new Date();
  p.tokenVersion += 1;
  p.failedCount = 0;
  p.lockedUntil = null;
  p.updatedBy = user.id;
  await p.save();
  await logEvent(ctx.client._id, user, 'portal', 'Portal password reset — every device signed out');
  return view(user, ctx, p);
}

async function signOutAll(user, clientId) {
  mustManage(user);
  const { ctx, p } = await load(user, clientId);
  mustExist(p);
  p.tokenVersion += 1;
  await p.save();
  await logEvent(ctx.client._id, user, 'portal', 'Every device signed out of the portal');
  return view(user, ctx, p);
}

// The look: the draft is saved as it is edited; publishing makes it what the
// client sees, and keeps it.
async function saveDraft(user, clientId, theme) {
  const { ctx, p } = await load(user, clientId);
  mustExist(p);
  const { theme: clean, warnings } = portalTheme.clean(theme, ctx.client);
  p.themeDraft = clean;
  p.updatedBy = user.id;
  await p.save();
  return { ...(await view(user, ctx, p)), warnings };
}

async function publish(user, clientId) {
  const { ctx, p } = await load(user, clientId);
  mustExist(p);
  const next = portalTheme.clean(p.themeDraft || p.theme, ctx.client).theme;
  p.themeHistory = [{ theme: next, at: new Date(), by: user.id }, ...(p.themeHistory || [])].slice(0, 20);
  p.theme = next;
  p.publishedAt = new Date();
  p.publishedBy = user.id;
  await p.save();
  await logEvent(ctx.client._id, user, 'portal', 'A new portal look published');
  return view(user, ctx, p);
}

async function restore(user, clientId, index) {
  const { ctx, p } = await load(user, clientId);
  mustExist(p);
  const h = (p.themeHistory || [])[index];
  if (!h) throw ApiError.notFound('That version is not there');
  p.themeDraft = portalTheme.clean(h.theme, ctx.client).theme;
  await p.save();
  return view(user, ctx, p);
}

// The real portal as the client sees it (or with the draft look), read-only,
// for half an hour.
async function viewAs(user, clientId, { draft = false } = {}) {
  const { ctx, p } = await load(user, clientId);
  mustExist(p);
  if (!p.active) throw ApiError.badRequest('The portal is switched off');
  const token = portalAuth.sign(p, { view: true, draft });
  await logEvent(ctx.client._id, user, 'portal', `Opened the portal as the client${draft ? ' (draft look)' : ''}`);
  return { url: withParams(urlOf(p.slug), { view: token }), expiresInMin: 30 };
}

module.exports = { get, create, update, setPassword, signOutAll, saveDraft, publish, restore, viewAs, urlOf, checkSlug };

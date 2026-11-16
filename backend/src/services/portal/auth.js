const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const Portal = require('../../models/Portal');
const TaskClient = require('../../models/TaskClient');
const ApiError = require('../../utils/ApiError');
const env = require('../../config/env');

// Signing in to a client portal. Portal tokens are signed with their own key
// (derived from the API's secret, so nothing new to configure) and say they
// are portal tokens — a staff token can't open the portal, and a portal token
// can't open anything of ours (verifyToken would reject it twice over: wrong
// key, and no such user).
//
// The login is shared by the client's people: five wrong passwords lock it
// for 15 minutes; tokenVersion going up signs every device out.
const SECRET = crypto.createHmac('sha256', env.jwtSecret).update('client-portal-v1').digest('hex');
const KIND = 'portal';
const MAX_TRIES = 5;
const LOCK_MS = 15 * 60_000;
const MIN_PASSWORD = 8;

function sign(portal, { view = false, draft = false } = {}) {
  return jwt.sign(
    { sub: String(portal._id), c: String(portal.client), v: portal.tokenVersion, k: KIND, ...(view ? { view: true } : {}), ...(draft ? { draft: true } : {}) },
    SECRET,
    { expiresIn: view ? '30m' : '30d' }
  );
}

function checkPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) throw ApiError.badRequest(`The password needs at least ${MIN_PASSWORD} characters`);
  if (password.length > 200) throw ApiError.badRequest('That password is too long');
}
const hash = (password) => bcrypt.hash(password, 10);

const keep = (list, entry, max = 50) => [entry, ...(list || [])].slice(0, max);

async function login({ slug, password, ip = '', agent = '' }) {
  const portal = await Portal.findOne({ slug: String(slug || '').toLowerCase().trim(), active: true });
  const client = portal ? await TaskClient.findOne({ _id: portal.client, isDeleted: { $ne: true } }).select('name').lean() : null;
  // The same answer whether the address or the password is wrong.
  if (!portal || !client || !portal.passwordHash) throw ApiError.unauthorized('That password is not right');
  const now = new Date();
  if (portal.lockedUntil && portal.lockedUntil > now) {
    const mins = Math.ceil((portal.lockedUntil - now) / 60_000);
    throw new ApiError(429, `Too many wrong tries — try again in ${mins} minute${mins === 1 ? '' : 's'}`);
  }
  const ok = await bcrypt.compare(String(password || ''), portal.passwordHash);
  const entry = { at: now, ok, ip: String(ip).slice(0, 60), agent: String(agent).slice(0, 200) };
  if (!ok) {
    const failed = (portal.failedCount || 0) + 1;
    await Portal.updateOne(
      { _id: portal._id },
      failed >= MAX_TRIES ? { $set: { failedCount: 0, lockedUntil: new Date(now.getTime() + LOCK_MS), logins: keep(portal.logins, entry) } } : { $set: { failedCount: failed, logins: keep(portal.logins, entry) } }
    );
    throw ApiError.unauthorized('That password is not right');
  }
  await Portal.updateOne({ _id: portal._id }, { $set: { failedCount: 0, lockedUntil: null, lastLoginAt: now, logins: keep(portal.logins, entry) } });
  return { token: sign(portal), clientName: client.name };
}

// Every portal request: a valid portal token for a live portal and client.
async function require_(req, res, next) {
  try {
    const [scheme, token] = (req.headers.authorization || '').split(' ');
    if (scheme !== 'Bearer' || !token) throw ApiError.unauthorized();
    let payload;
    try {
      payload = jwt.verify(token, SECRET);
    } catch {
      throw ApiError.unauthorized('Please sign in again');
    }
    if (payload.k !== KIND) throw ApiError.unauthorized();
    const portal = await Portal.findById(payload.sub).select('client slug active tokenVersion').lean();
    if (!portal || !portal.active || portal.tokenVersion !== payload.v || String(portal.client) !== payload.c) throw ApiError.unauthorized('Please sign in again');
    const client = await TaskClient.findOne({ _id: portal.client, isDeleted: { $ne: true } }).select('_id').lean();
    if (!client) throw ApiError.unauthorized('Please sign in again');
    req.portal = { id: String(portal._id), client: String(portal.client), slug: portal.slug, view: Boolean(payload.view), draft: Boolean(payload.draft) };
    next();
  } catch (err) {
    next(err);
  }
}

// Changes only by the client themselves — never in a staff "view as client".
function writable(req, res, next) {
  if (req.portal?.view) return next(ApiError.forbidden('This is a view of the portal — nothing can be changed from here'));
  return next();
}

async function changePassword(portalId, { current, next }) {
  const portal = await Portal.findById(portalId);
  if (!portal?.passwordHash || !(await bcrypt.compare(String(current || ''), portal.passwordHash))) throw ApiError.badRequest('The current password is not right');
  checkPassword(next);
  portal.passwordHash = await hash(next);
  portal.passwordSetAt = new Date();
  // Every other device signs in again with the new password.
  portal.tokenVersion += 1;
  await portal.save();
  return { token: sign(portal) };
}

module.exports = { sign, login, require: require_, writable, changePassword, checkPassword, hash, MIN_PASSWORD };

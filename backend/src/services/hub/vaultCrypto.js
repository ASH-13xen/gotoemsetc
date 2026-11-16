const crypto = require('node:crypto');
const { promisify } = require('node:util');
const env = require('../../config/env');
const VaultKey = require('../../models/VaultKey');
const ApiError = require('../../utils/ApiError');
const logger = require('../../utils/logger');
const secretCrypto = require('../../utils/secretCrypto');

// The client vault's encryption (models/VaultKey.js explains the two keys).
// Admin always keeps access to client passwords: if the server's key ever
// changes, the vault reports itself locked and an admin unlocks it with the
// recovery code they saved — every password opens again, untouched.

const NAME = 'client-vault';
const PREFIX = 'vault:v1:';
const ALG = 'aes-256-gcm';
const IV = 12;
const TAG = 16;
const scrypt = promisify(crypto.scrypt);
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
// No 0/O or 1/I/L — read off a screen or paper without mistakes.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// The server's key for the vault. CLIENT_VAULT_KEY if set, else derived from
// EXTRA_DETAILS_ENCRYPTION_KEY (so no new setting is needed).
function serverKey() {
  const base = process.env.CLIENT_VAULT_KEY || env.extraDetailsEncryptionKey;
  return crypto.createHmac('sha256', String(base)).update('client-vault/server-key/v1').digest();
}
const keyIdOf = (key) => crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);

function seal(key, plain) {
  const iv = crypto.randomBytes(IV);
  const c = crypto.createCipheriv(ALG, key, iv);
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
function open(key, sealed) {
  const raw = Buffer.from(sealed, 'base64');
  const d = crypto.createDecipheriv(ALG, key, raw.subarray(0, IV));
  d.setAuthTag(raw.subarray(IV, IV + TAG));
  return Buffer.concat([d.update(raw.subarray(IV + TAG)), d.final()]);
}

const lockedError = () => new ApiError(423, 'The vault is locked until an admin unlocks it with the recovery code — the server’s key has changed.');

// Told once per lock: the CEO and admin, to unlock it with the recovery code.
async function tellAdmins() {
  try {
    const User = require('../../models/User');
    const { USER_ROLES, NOTIFICATION_TYPES } = require('../../config/constants');
    const to = await User.find({ role: { $in: [USER_ROLES.ADMIN, USER_ROLES.CEO] }, isActive: { $ne: false } }).select('_id').lean();
    if (to.length) {
      await require('../notification.service').createForUsers(
        to.map((u) => u._id),
        { type: NOTIFICATION_TYPES.HUB_VAULT_LOCKED, title: 'The client vault is locked', message: 'The server’s key has changed, so client passwords can’t be opened. Nothing is lost — unlock it with the recovery code: CMS → any client → Vault.' }
      );
    }
  } catch (err) {
    logger.error({ err }, 'Telling admin the vault is locked failed');
  }
}

// The vault's key, unwrapped by the server's key — made the first time it is
// needed. Kept in memory while the server's key stays the same.
let cache = null;
let warned = false;
async function vaultKey() {
  const key = serverKey();
  const kid = keyIdOf(key);
  if (cache?.kid === kid) return cache.key;
  let doc = await VaultKey.findOne({ name: NAME }).lean();
  if (!doc) {
    try {
      await VaultKey.create({ name: NAME, serverWrapped: seal(key, crypto.randomBytes(32)), serverKeyId: kid });
    } catch (err) {
      if (err?.code !== 11000) throw err; // made at the same moment by another request
    }
    doc = await VaultKey.findOne({ name: NAME }).lean();
  }
  try {
    const k = open(key, doc.serverWrapped);
    cache = { kid, key: k };
    warned = false;
    return k;
  } catch {
    cache = null;
    if (!warned) {
      warned = true;
      logger.error('The client vault is locked: the server key changed. An admin must unlock it with the recovery code (CMS → a client → Vault).');
      tellAdmins();
    }
    throw lockedError();
  }
}

async function encrypt(text) {
  return PREFIX + seal(await vaultKey(), Buffer.from(String(text), 'utf8'));
}

async function decrypt(value) {
  if (typeof value !== 'string') return value;
  if (value.startsWith(PREFIX)) {
    const key = await vaultKey();
    try {
      return open(key, value.slice(PREFIX.length)).toString('utf8');
    } catch {
      throw ApiError.internal('This password could not be read');
    }
  }
  // From before the vault had its own key.
  if (secretCrypto.isEncrypted(value)) return secretCrypto.decrypt(value);
  return value;
}

// ---------------------------------------------------------------- the recovery code (admin and the CEO)

function newCode() {
  const bytes = crypto.randomBytes(24);
  const chars = [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
  return chars.match(/.{4}/g).join('-');
}
const normalise = (code) => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const codeKey = (code, salt) => scrypt(normalise(code), salt, 32, SCRYPT);

async function status() {
  const doc = await VaultKey.findOne({ name: NAME }).lean();
  let locked = false;
  if (doc) {
    try {
      await vaultKey();
    } catch (err) {
      if (err?.statusCode !== 423) throw err;
      locked = true;
    }
  }
  return {
    locked,
    recoverySet: Boolean(doc?.recoveryWrapped),
    recoverySetAt: doc?.recoverySetAt || null,
    recoverySetBy: doc?.recoverySetBy ? String(doc.recoverySetBy._id) : null,
    unlockedAt: doc?.unlockedAt || null,
  };
}

// A new recovery code — shown once; the one before it stops working.
async function makeRecoveryCode(user) {
  const key = await vaultKey();
  const code = newCode();
  const salt = crypto.randomBytes(16);
  await VaultKey.updateOne(
    { name: NAME },
    { $set: { recoveryWrapped: seal(await codeKey(code, salt), key), recoverySalt: salt.toString('base64'), recoverySetAt: new Date(), recoverySetBy: user.id } }
  );
  return { code };
}

// The server's key changed: open the vault's key with the recovery code and
// wrap it again with the server's key as it is now.
async function unlock(user, code) {
  const doc = await VaultKey.findOne({ name: NAME }).lean();
  if (!doc) return status();
  if (!doc.recoveryWrapped) throw ApiError.badRequest('No recovery code was ever made for the vault, so it can only be opened with the server key it had before');
  let key;
  try {
    key = open(await codeKey(code, Buffer.from(doc.recoverySalt, 'base64')), doc.recoveryWrapped);
  } catch {
    throw ApiError.badRequest('That recovery code is not right');
  }
  const server = serverKey();
  await VaultKey.updateOne({ name: NAME }, { $set: { serverWrapped: seal(server, key), serverKeyId: keyIdOf(server), unlockedAt: new Date(), unlockedBy: user.id } });
  cache = { kid: keyIdOf(server), key };
  warned = false;
  return status();
}

// At start-up: if the vault exists, check it opens — a changed key is caught
// (and admin told) at once, not when someone next needs a password.
async function checkAtStart() {
  try {
    if (await VaultKey.exists({ name: NAME })) await status();
  } catch (err) {
    logger.error({ err }, 'Checking the client vault at start-up failed');
  }
}

// For tests: forget the key held in memory.
const _forget = () => {
  cache = null;
};

module.exports = { encrypt, decrypt, status, makeRecoveryCode, unlock, checkAtStart, PREFIX, _forget };

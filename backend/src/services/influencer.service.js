const mongoose = require('mongoose');
const Influencer = require('../models/Influencer');
const InfluencerPriceRequest = require('../models/InfluencerPriceRequest');
const ApiError = require('../utils/ApiError');
const { can } = require('../utils/roles');
const { ACCESS, GRANTS } = require('../config/access');
const { NOTIFICATION_TYPES: NT } = require('../config/constants');
const notificationService = require('./notification.service');
const { findUsersWithRoles } = require('./access.service');

// The Influencers tab (models/Influencer.js).
//
// Everyone signed in sees the list. Changing it — adding influencers,
// their details, logging jobs, the reach of their last reel, marking a job
// paid, removing — is for the CEO, Team Leads, Content Managers (anyone in a
// Content Manager box on the Organisation chart) and admin.
// The prices — each rate's amount and what a job cost — show only to those
// who may see them:
//   • the CEO, Team Leads and admin, always (ACCESS.INFLUENCER_PRICES) —
//     they also decide requests to see the prices;
//   • anyone else, Content Managers included, while a request of theirs is
//     approved (until it expires or is revoked). The whole list's prices
//     show. An editor who sees the prices may set them too.
// Removing only hides; nothing is deleted.

const idOf = (x) => (x ? String(x._id || x) : null);
const isId = (x) => mongoose.isValidObjectId(x);
const nameOf = (user) => user.displayName || user.username || 'Someone';

const manages = (user) => can(user, ACCESS.INFLUENCER_PRICES);
// Who may change the list: the CEO, Team Leads and admin, and Content Managers.
const edits = (user) => manages(user) || Boolean(user.isContentManager);
const EDITORS_ONLY = 'Only the CEO, Team Leads and Content Managers can change the influencers list';
function assertEdits(user) {
  if (!edits(user)) throw ApiError.forbidden(EDITORS_ONLY);
}

// The approval that lets this person see the prices right now, if any.
async function liveApproval(user) {
  return InfluencerPriceRequest.findOne({ user: user.id, status: 'approved', expiresAt: { $gt: new Date() } })
    .sort({ expiresAt: -1 })
    .lean();
}

// What this person may do with the prices, and where their request stands.
async function priceAccess(user) {
  const edit = edits(user);
  if (manages(user)) return { see: true, manage: true, edit, until: null, request: null };
  const approval = await liveApproval(user);
  if (approval) return { see: true, manage: false, edit, until: approval.expiresAt, request: requestView(approval) };
  const last = await InfluencerPriceRequest.findOne({ user: user.id }).sort({ createdAt: -1 }).lean();
  return { see: false, manage: false, edit, until: null, request: last ? requestView(last) : null };
}

function requestView(r) {
  return {
    _id: idOf(r._id),
    user: idOf(r.user),
    userName: r.userName,
    reason: r.reason || '',
    status: r.status === 'approved' && r.expiresAt && r.expiresAt <= new Date() ? 'expired' : r.status,
    decidedByName: r.decidedByName || '',
    decidedAt: r.decidedAt || null,
    expiresAt: r.expiresAt || null,
    note: r.note || '',
    createdAt: r.createdAt,
  };
}

const liveWorks = (inf) => (inf.works || []).filter((w) => !w.removedAt).sort((a, b) => new Date(b.date) - new Date(a.date));

function view(inf, access) {
  const works = liveWorks(inf);
  const unpaid = works.filter((w) => !w.paid);
  return {
    _id: idOf(inf._id),
    name: inf.name,
    handle: inf.handle || '',
    profileUrl: inf.profileUrl || '',
    platform: inf.platform || 'Instagram',
    phone: inf.phone || '',
    city: inf.city || '',
    genres: inf.genres || [],
    followers: inf.followers ?? null,
    // Without the prices: what each rate is for, never the amount.
    rates: (inf.rates || []).map((r) => ({ label: r.label, amount: access.see ? r.amount : null })),
    works: works.map((w) => ({
      _id: idOf(w._id),
      date: w.date,
      clientName: w.clientName || '',
      deliverable: w.deliverable || '',
      amount: access.see ? (w.amount ?? null) : null,
      paid: Boolean(w.paid),
      paidAt: w.paidAt || null,
      link: w.link || '',
      note: w.note || '',
      addedByName: w.addedByName || '',
      canRemove: access.edit,
    })),
    lastWorked: works[0] ? { date: works[0].date, clientName: works[0].clientName || '', deliverable: works[0].deliverable || '' } : null,
    payment: works.length === 0 ? 'none' : unpaid.length === 0 ? 'cleared' : 'pending',
    unpaidCount: unpaid.length,
    unpaidAmount: access.see ? unpaid.reduce((sum, w) => sum + (w.amount || 0), 0) : null,
    lastReelReach: inf.lastReelReach ?? null,
    lastReelUrl: inf.lastReelUrl || '',
    lastReelCheckedAt: inf.lastReelCheckedAt || null,
    notes: inf.notes || '',
    createdByName: inf.createdByName || '',
    createdAt: inf.createdAt,
    updatedAt: inf.updatedAt,
  };
}

const cleanGenres = (genres) => [...new Set((genres || []).map((g) => String(g).trim()).filter(Boolean))].slice(0, 20);

// The fields anyone may set, and the ones only those who see the prices may.
const DETAIL_FIELDS = ['name', 'handle', 'profileUrl', 'platform', 'phone', 'city', 'followers', 'notes', 'lastReelReach', 'lastReelUrl'];

function detailsFrom(body) {
  const out = {};
  for (const f of DETAIL_FIELDS) if (body[f] !== undefined) out[f] = body[f];
  if (out.handle !== undefined) out.handle = String(out.handle).trim().replace(/^@+/, '');
  if (body.genres !== undefined) out.genres = cleanGenres(body.genres);
  if (body.lastReelReach !== undefined || body.lastReelUrl !== undefined) out.lastReelCheckedAt = new Date();
  return out;
}

function assertMaySetPrices(access, body) {
  if (body.rates !== undefined && !access.see) throw ApiError.forbidden('Ask to see the prices before setting them');
}

async function load(id) {
  if (!isId(id)) throw ApiError.notFound('Influencer not found');
  const inf = await Influencer.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!inf) throw ApiError.notFound('Influencer not found');
  return inf;
}

async function list(user) {
  const access = await priceAccess(user);
  const rows = await Influencer.find({ isDeleted: { $ne: true } }).sort({ name: 1 }).lean();
  return { influencers: rows.map((r) => view(r, access)), prices: access };
}

async function create(user, body) {
  assertEdits(user);
  const access = await priceAccess(user);
  assertMaySetPrices(access, body);
  const inf = await Influencer.create({
    ...detailsFrom(body),
    ...(body.rates !== undefined ? { rates: body.rates } : {}),
    createdBy: user.id,
    createdByName: nameOf(user),
  });
  return view(inf.toObject(), access);
}

async function update(user, id, body) {
  assertEdits(user);
  const access = await priceAccess(user);
  assertMaySetPrices(access, body);
  const inf = await load(id);
  inf.set(detailsFrom(body));
  if (body.rates !== undefined) inf.rates = body.rates;
  await inf.save();
  return view(inf.toObject(), access);
}

async function remove(user, id) {
  assertEdits(user);
  const inf = await load(id);
  inf.set({ isDeleted: true, deletedAt: new Date(), deletedBy: user.id });
  await inf.save();
  return { _id: idOf(inf._id), name: inf.name };
}

// ---- jobs done with an influencer ------------------------------------------------------------

function workFields(access, user, body, existing) {
  const out = {};
  for (const f of ['date', 'clientName', 'deliverable', 'link', 'note']) if (body[f] !== undefined) out[f] = body[f];
  if (body.amount !== undefined) {
    if (!access.see) throw ApiError.forbidden('Ask to see the prices before setting what a job cost');
    out.amount = body.amount;
  }
  if (body.paid !== undefined && Boolean(body.paid) !== Boolean(existing?.paid)) {
    if (!access.edit) throw ApiError.forbidden(EDITORS_ONLY);
    out.paid = Boolean(body.paid);
    out.paidAt = out.paid ? new Date() : null;
    out.paidBy = out.paid ? user.id : null;
  }
  return out;
}

async function addWork(user, id, body) {
  assertEdits(user);
  const access = await priceAccess(user);
  const inf = await load(id);
  inf.works.push({ ...workFields(access, user, body, null), addedBy: user.id, addedByName: nameOf(user) });
  await inf.save();
  return view(inf.toObject(), access);
}

function findWork(inf, workId) {
  const work = isId(workId) ? inf.works.id(workId) : null;
  if (!work || work.removedAt) throw ApiError.notFound('Job not found');
  return work;
}

async function updateWork(user, id, workId, body) {
  assertEdits(user);
  const access = await priceAccess(user);
  const inf = await load(id);
  const work = findWork(inf, workId);
  work.set(workFields(access, user, body, work));
  await inf.save();
  return view(inf.toObject(), access);
}

async function removeWork(user, id, workId) {
  assertEdits(user);
  const access = await priceAccess(user);
  const inf = await load(id);
  const work = findWork(inf, workId);
  work.removedAt = new Date();
  await inf.save();
  return view(inf.toObject(), access);
}

// ---- asking to see the prices ----------------------------------------------------------------

async function approvers() {
  const users = await findUsersWithRoles(GRANTS[ACCESS.INFLUENCER_PRICES]);
  return users.map((u) => u._id);
}

async function requestPrices(user, { reason }) {
  const access = await priceAccess(user);
  if (access.see) throw ApiError.badRequest('You can already see the prices');
  const pending = await InfluencerPriceRequest.findOne({ user: user.id, status: 'pending' }).lean();
  if (pending) return requestView(pending);
  const req = await InfluencerPriceRequest.create({ user: user.id, userName: nameOf(user), reason: (reason || '').trim() });
  notificationService.createForUsers(await approvers(), {
    type: NT.INFLUENCER_PRICE_REQUESTED,
    title: 'Asked to see influencer prices',
    message: `${nameOf(user)} asked to see the influencer prices${req.reason ? `: “${req.reason}”` : ''}. Answer in the Influencers tab.`,
  });
  return requestView(req.toObject());
}

// For those who decide: pending requests first, then everything else from
// the last 60 days (live approvals can be taken back from here).
async function requests(user) {
  if (!manages(user)) throw ApiError.forbidden();
  const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
  const rows = await InfluencerPriceRequest.find({ $or: [{ status: 'pending' }, { updatedAt: { $gte: since } }] })
    .sort({ createdAt: -1 })
    .limit(200)
    .lean();
  const order = { pending: 0, approved: 1, expired: 2, declined: 3, revoked: 3 };
  return rows.map(requestView).sort((a, b) => order[a.status] - order[b.status]);
}

const HOURS = { day: 24, week: 24 * 7, month: 24 * 30 };

async function decide(user, id, { decision, duration = 'week', note }) {
  if (!manages(user)) throw ApiError.forbidden();
  if (!isId(id)) throw ApiError.notFound('Request not found');
  const req = await InfluencerPriceRequest.findById(id);
  if (!req) throw ApiError.notFound('Request not found');
  if (decision === 'revoke') {
    if (req.status !== 'approved') throw ApiError.badRequest('Only an approved request can be taken back');
    req.set({ status: 'revoked', decidedBy: user.id, decidedByName: nameOf(user), decidedAt: new Date(), note: (note || '').trim() });
  } else {
    if (req.status !== 'pending') throw ApiError.conflict('Someone has already answered this request');
    const approved = decision === 'approve';
    req.set({
      status: approved ? 'approved' : 'declined',
      decidedBy: user.id,
      decidedByName: nameOf(user),
      decidedAt: new Date(),
      expiresAt: approved ? new Date(Date.now() + HOURS[duration] * 60 * 60 * 1000) : null,
      note: (note || '').trim(),
    });
  }
  await req.save();
  const until = req.expiresAt ? req.expiresAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
  notificationService.createForUsers([req.user], {
    type: NT.INFLUENCER_PRICE_DECIDED,
    title: req.status === 'approved' ? 'You can see influencer prices' : req.status === 'revoked' ? 'Influencer prices hidden again' : 'Request to see prices declined',
    message:
      req.status === 'approved'
        ? `${nameOf(user)} approved your request — the prices show in the Influencers tab until ${until}.`
        : req.status === 'revoked'
          ? `${nameOf(user)} took back your access to the influencer prices.`
          : `${nameOf(user)} declined your request to see the influencer prices${req.note ? `: “${req.note}”` : ''}.`,
  });
  return requestView(req.toObject());
}

module.exports = { list, create, update, remove, addWork, updateWork, removeWork, requestPrices, requests, decide, priceAccess };

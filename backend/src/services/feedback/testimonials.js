const mongoose = require('mongoose');
const Testimonial = require('../../models/Testimonial');
const ApiError = require('../../utils/ApiError');
const { can, hasRole } = require('../../utils/roles');
const { ACCESS } = require('../../config/access');
const { NOTIFICATION_TYPES: NT, USER_ROLES } = require('../../config/constants');
const { TESTIMONIALS_PER_MONTH } = require('../../config/feedback');
const notificationService = require('../notification.service');
const { people, directory, loginsOf, meOf, monthOf, idOf } = require('./people');

// Testimonials (models/Testimonial.js) — feedback with the writer's name on
// it. Everyone gives at least two a month to the people they work with; the
// same person may be written for again. A testimonial is read only by the
// person it is for, its writer, and the CEO, Team Leads and admin
// (ACCESS.TESTIMONIALS_OVERVIEW — who also see who has given the month's
// two). The writer, or admin, can take one down. It is all per
// person: someone with two logins counts as one (feedback/people.js).

const isId = (x) => mongoose.isValidObjectId(x);
const nameOf = (user) => user.displayName || user.username || 'Someone';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const isAdmin = (user) => hasRole(user, USER_ROLES.ADMIN);

function view(t, user, mine) {
  return {
    _id: idOf(t._id),
    from: idOf(t.from),
    fromName: t.fromName,
    to: idOf(t.to),
    toName: t.toName,
    text: t.text,
    month: t.month,
    createdAt: t.createdAt,
    canRemove: mine.includes(idOf(t.from)) || isAdmin(user),
  };
}

// The last year's testimonials this person may read, newest first, and where
// they stand this month.
async function list(user) {
  const month = monthOf();
  const since = new Date(Date.now() - 366 * 24 * 60 * 60 * 1000);
  const mine = await loginsOf(user);
  const all = can(user, ACCESS.TESTIMONIALS_OVERVIEW);
  const rows = await Testimonial.find({ removedAt: null, createdAt: { $gte: since }, ...(all ? {} : { $or: [{ from: { $in: mine } }, { to: { $in: mine } }] }) })
    .sort({ createdAt: -1 })
    .limit(2000)
    .lean();
  const { personOf } = await directory();
  const asPerson = (x) => personOf.get(idOf(x)) || idOf(x);
  const givenThisMonth = rows.filter((t) => t.month === month && mine.includes(idOf(t.from))).length;
  return {
    month,
    required: TESTIMONIALS_PER_MONTH,
    given: givenThisMonth,
    // Who this person is in the list — "For me" / "By me" go by it.
    me: await meOf(user),
    testimonials: rows.map((t) => ({ ...view(t, user, mine), from: asPerson(t.from), to: asPerson(t.to) })),
    can: { overview: all, all },
  };
}

async function give(user, { to, text }) {
  const mine = await loginsOf(user);
  if (mine.includes(to)) throw ApiError.badRequest('Write a testimonial for someone else');
  const person = (await people()).find((p) => p._id === to);
  if (!person) throw ApiError.badRequest('That person can’t be written for');
  const t = await Testimonial.create({ from: user.id, fromName: nameOf(user), to, toName: person.name, text, month: monthOf() });
  notificationService.createForUsers([to], {
    type: NT.TESTIMONIAL_RECEIVED,
    title: 'A testimonial for you',
    message: `${nameOf(user)} wrote you a testimonial — read it in the Feedback tab.`,
  });
  return view(t.toObject(), user, mine);
}

async function remove(user, id) {
  if (!isId(id)) throw ApiError.notFound('Testimonial not found');
  const t = await Testimonial.findOne({ _id: id, removedAt: null });
  if (!t) throw ApiError.notFound('Testimonial not found');
  const mine = await loginsOf(user);
  if (!mine.includes(idOf(t.from)) && !isAdmin(user)) throw ApiError.forbidden('Only whoever wrote it, or admin, can take it down');
  t.set({ removedAt: new Date(), removedBy: user.id });
  await t.save();
  return view(t.toObject(), user, mine);
}

// For the CEO, Team Leads and admin: how many each person gave (and got) in a month.
async function overview(user, month = monthOf()) {
  if (!can(user, ACCESS.TESTIMONIALS_OVERVIEW)) throw ApiError.forbidden();
  if (!MONTH.test(month)) throw ApiError.badRequest('Pick a month');
  const rows = await Testimonial.find({ removedAt: null, month }).select('from to').lean();
  const { people: everyone, personOf } = await directory();
  const asPerson = (x) => personOf.get(idOf(x)) || idOf(x);
  const given = new Map();
  const got = new Map();
  for (const t of rows) {
    given.set(asPerson(t.from), (given.get(asPerson(t.from)) || 0) + 1);
    got.set(asPerson(t.to), (got.get(asPerson(t.to)) || 0) + 1);
  }
  const list = everyone.map((p) => ({ ...p, given: given.get(p._id) || 0, received: got.get(p._id) || 0 }));
  return {
    month,
    required: TESTIMONIALS_PER_MONTH,
    people: list.sort((a, b) => Number(a.given >= TESTIMONIALS_PER_MONTH) - Number(b.given >= TESTIMONIALS_PER_MONTH) || a.name.localeCompare(b.name)),
    done: list.filter((p) => p.given >= TESTIMONIALS_PER_MONTH).length,
  };
}

// The dashboard's reminder.
async function status(user) {
  const month = monthOf();
  const given = await Testimonial.countDocuments({ removedAt: null, month, from: { $in: await loginsOf(user) } });
  return { month, given, required: TESTIMONIALS_PER_MONTH };
}

module.exports = { list, give, remove, overview, status };

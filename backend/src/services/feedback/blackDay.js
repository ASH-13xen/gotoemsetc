const crypto = require('crypto');
const mongoose = require('mongoose');
const BlackDay = require('../../models/BlackDay');
const BlackDayFeedback = require('../../models/BlackDayFeedback');
const ApiError = require('../../utils/ApiError');
const { can } = require('../../utils/roles');
const { ACCESS } = require('../../config/access');
const { NOTIFICATION_TYPES: NT } = require('../../config/constants');
const { BLACK_DAY_MINUTES, BLACK_DAY_MIN_PEOPLE } = require('../../config/feedback');
const notificationService = require('../notification.service');
const { people, directory, loginsOf, monthOf, idOf } = require('./people');

// Black Day (models/BlackDay.js) — once a month, two hours of anonymous
// feedback.
//
// • The CEO, a Team Lead or admin sets it: now, or a time later on. One a
//   month, by the month it starts in. One not started yet can be called off.
// • While it is on, everyone writes to anyone they like — at least two
//   different people, one note per person each.
// • Nobody but admin can ever see who wrote what to whom. A person reads the
//   notes written to them once the Black Day is over, with no name, id or
//   time on them and in no particular order. The CEO and Team Leads see who
//   has given their share — never what they wrote, nor to whom.
// • It is all per person: someone with two logins writes and reads as one
//   (feedback/people.js).

const isId = (x) => mongoose.isValidObjectId(x);
const nameOf = (user) => user.displayName || user.username || 'Someone';
// Notes sent in the last moments still count; what was written shows a little after the end.
const GRACE_MS = 2 * 60 * 1000;
const RELEASE_MS = 5 * 60 * 1000;

const istTime = (d, withDay) =>
  new Date(d).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    ...(withDay ? { weekday: 'short', day: 'numeric', month: 'short' } : {}),
    hour: 'numeric',
    minute: '2-digit',
  });

function statusOf(day, now = new Date()) {
  if (day.cancelledAt) return 'cancelled';
  if (now < day.startsAt) return 'upcoming';
  if (now < day.endsAt) return 'live';
  return 'ended';
}

function dayView(day, now = new Date()) {
  return {
    _id: idOf(day._id),
    month: day.month,
    startsAt: day.startsAt,
    endsAt: day.endsAt,
    minPeople: day.minPeople || BLACK_DAY_MIN_PEOPLE,
    startedByName: day.startedByName || '',
    status: statusOf(day, now),
  };
}

const notCancelled = { cancelledAt: null };

async function load(id) {
  if (!isId(id)) throw ApiError.notFound('Black Day not found');
  const day = await BlackDay.findOne({ _id: id, ...notCancelled });
  if (!day) throw ApiError.notFound('Black Day not found');
  return day;
}

// A stable order that has nothing to do with when a note was written.
const shuffleKey = (doc) => crypto.createHash('sha256').update(String(doc._id)).digest('hex');

// Notes written to this person on Black Days that are over — text only.
async function received(user) {
  const over = await BlackDay.find({ ...notCancelled, endsAt: { $lte: new Date(Date.now() - RELEASE_MS) } })
    .sort({ startsAt: -1 })
    .limit(24)
    .lean();
  if (!over.length) return [];
  const notes = await BlackDayFeedback.find({ blackDay: { $in: over.map((d) => d._id) }, to: { $in: await loginsOf(user) } })
    .select('blackDay text')
    .lean();
  return over
    .map((d) => ({
      blackDay: { _id: idOf(d._id), month: d.month, startsAt: d.startsAt },
      notes: notes
        .filter((n) => idOf(n.blackDay) === idOf(d._id))
        .sort((a, b) => shuffleKey(a).localeCompare(shuffleKey(b)))
        .map((n) => n.text),
    }))
    .filter((g) => g.notes.length);
}

async function current(user) {
  const now = new Date();
  const [live, upcoming, last, thisMonth] = await Promise.all([
    BlackDay.findOne({ ...notCancelled, startsAt: { $lte: now }, endsAt: { $gt: now } }).lean(),
    BlackDay.findOne({ ...notCancelled, startsAt: { $gt: now } }).sort({ startsAt: 1 }).lean(),
    BlackDay.findOne({ ...notCancelled, endsAt: { $lte: now } }).sort({ endsAt: -1 }).lean(),
    BlackDay.findOne({ ...notCancelled, month: monthOf(now) }).lean(),
  ]);
  const manager = can(user, ACCESS.BLACK_DAY_START);
  let mine = null;
  if (live) {
    const given = await BlackDayFeedback.find({ blackDay: live._id, from: { $in: await loginsOf(user) } })
      .select('to text')
      .lean();
    const names = new Map((await people()).map((p) => [p._id, p.name]));
    mine = given.map((g) => ({ to: idOf(g.to), toName: names.get(idOf(g.to)) || 'Someone', text: g.text }));
  }
  let history = [];
  if (manager) {
    const days = await BlackDay.find({}).sort({ startsAt: -1 }).limit(12).lean();
    const counts = await BlackDayFeedback.aggregate([
      { $match: { blackDay: { $in: days.map((d) => d._id) } } },
      { $group: { _id: { day: '$blackDay', from: '$from' }, n: { $sum: 1 } } },
      { $group: { _id: '$_id.day', notes: { $sum: '$n' }, givers: { $sum: 1 } } },
    ]);
    const byDay = new Map(counts.map((c) => [idOf(c._id), c]));
    history = days.map((d) => ({ ...dayView(d, now), notes: byDay.get(idOf(d._id))?.notes || 0, givers: byDay.get(idOf(d._id))?.givers || 0 }));
  }
  return {
    now,
    minutes: BLACK_DAY_MINUTES,
    minPeople: BLACK_DAY_MIN_PEOPLE,
    live: live ? dayView(live, now) : null,
    upcoming: upcoming ? dayView(upcoming, now) : null,
    last: last ? dayView(last, now) : null,
    thisMonth: thisMonth ? dayView(thisMonth, now) : null,
    can: { start: manager, participation: manager, senders: can(user, ACCESS.BLACK_DAY_SENDERS) },
    mine,
    received: await received(user),
    history,
  };
}

async function notifyEveryone(except, title, message) {
  const ids = (await people()).map((p) => p._id).filter((id) => id !== except);
  notificationService.createForUsers(ids, { type: NT.BLACK_DAY_SET, title, message });
}

async function start(user, { startsAt } = {}) {
  if (!can(user, ACCESS.BLACK_DAY_START)) throw ApiError.forbidden('Only the CEO, a Team Lead or admin can start a Black Day');
  const now = new Date();
  const at = startsAt ? new Date(startsAt) : now;
  if (at < new Date(now.getTime() - 5 * 60 * 1000)) throw ApiError.badRequest('Pick a time from now on');
  if (at > new Date(now.getTime() + 62 * 24 * 60 * 60 * 1000)) throw ApiError.badRequest('Pick a time within the next two months');
  const startAt = at < now ? now : at;
  const month = monthOf(startAt);
  const taken = await BlackDay.findOne({ ...notCancelled, month }).lean();
  if (taken) throw ApiError.conflict(`That month already has its Black Day (${istTime(taken.startsAt, true)}) — one a month`);
  const endsAt = new Date(startAt.getTime() + BLACK_DAY_MINUTES * 60 * 1000);
  const day = await BlackDay.create({ month, startsAt: startAt, endsAt, minPeople: BLACK_DAY_MIN_PEOPLE, startedBy: user.id, startedByName: nameOf(user) });
  const startsNow = startAt.getTime() - now.getTime() < 60 * 1000;
  await notifyEveryone(
    user.id,
    startsNow ? 'Black Day is on' : 'Black Day is coming',
    startsNow
      ? `Black Day is on until ${istTime(endsAt)} — give anonymous feedback to at least ${BLACK_DAY_MIN_PEOPLE} people in the Feedback tab. Nobody will know it was you.`
      : `Black Day is on ${istTime(startAt, true)} to ${istTime(endsAt)} — two hours to give anonymous feedback to at least ${BLACK_DAY_MIN_PEOPLE} people in the Feedback tab.`
  );
  return dayView(day.toObject(), now);
}

async function cancel(user, id) {
  if (!can(user, ACCESS.BLACK_DAY_START)) throw ApiError.forbidden();
  const day = await load(id);
  if (statusOf(day) !== 'upcoming') throw ApiError.badRequest('Only a Black Day that hasn’t started can be called off');
  day.set({ cancelledAt: new Date(), cancelledBy: user.id });
  await day.save();
  await notifyEveryone(user.id, 'Black Day called off', `The Black Day set for ${istTime(day.startsAt, true)} has been called off.`);
  return dayView(day.toObject());
}

async function give(user, id, { entries }) {
  const day = await load(id);
  const now = Date.now();
  if (now < day.startsAt.getTime()) throw ApiError.badRequest('Black Day hasn’t started yet');
  if (now > day.endsAt.getTime() + GRACE_MS) throw ApiError.badRequest('Black Day is over');
  const everyone = new Map((await people()).map((p) => [p._id, p]));
  const mine = await loginsOf(user);
  const seen = new Set();
  for (const e of entries) {
    if (mine.includes(e.to)) throw ApiError.badRequest('Write to other people, not yourself');
    if (!everyone.has(e.to)) throw ApiError.badRequest('One of the people chosen can’t be written to');
    if (seen.has(e.to)) throw ApiError.badRequest(`${everyone.get(e.to).name} is chosen twice — one note each`);
    seen.add(e.to);
  }
  const before = await BlackDayFeedback.find({ blackDay: day._id, from: { $in: mine } })
    .select('to')
    .lean();
  const already = new Set(before.map((b) => idOf(b.to)));
  const again = entries.find((e) => already.has(e.to));
  if (again) throw ApiError.badRequest(`You have already written to ${everyone.get(again.to).name}`);
  const min = day.minPeople || BLACK_DAY_MIN_PEOPLE;
  if (already.size + entries.length < min) throw ApiError.badRequest(`Write to at least ${min} different people`);
  try {
    await BlackDayFeedback.insertMany(
      entries.map((e) => ({ blackDay: day._id, from: user.id, to: e.to, text: e.text })),
      { ordered: true }
    );
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict('You have already written to one of these people');
    throw err;
  }
  return { given: already.size + entries.length, minPeople: min };
}

// For the CEO, Team Leads and admin: who has given their share — counts only.
async function participation(user, id) {
  if (!can(user, ACCESS.BLACK_DAY_START)) throw ApiError.forbidden();
  const day = await load(id);
  const counts = await BlackDayFeedback.aggregate([{ $match: { blackDay: day._id } }, { $group: { _id: '$from', n: { $sum: 1 } } }]);
  const { people: everyone, personOf } = await directory();
  const byPerson = new Map();
  for (const c of counts) {
    const p = personOf.get(idOf(c._id)) || idOf(c._id);
    byPerson.set(p, (byPerson.get(p) || 0) + c.n);
  }
  const min = day.minPeople || BLACK_DAY_MIN_PEOPLE;
  const rows = everyone.map((p) => ({ ...p, given: byPerson.get(p._id) || 0 }));
  return {
    blackDay: dayView(day.toObject()),
    people: rows.sort((a, b) => Number(a.given >= min) - Number(b.given >= min) || a.name.localeCompare(b.name)),
    done: rows.filter((r) => r.given >= min).length,
  };
}

// Admin only: every note with who wrote it and to whom.
async function everything(user, id) {
  if (!can(user, ACCESS.BLACK_DAY_SENDERS)) throw ApiError.forbidden();
  const day = await load(id);
  const notes = await BlackDayFeedback.find({ blackDay: day._id }).sort({ createdAt: 1 }).lean();
  const User = require('../../models/User');
  const { nameOfUser } = require('./people');
  const ids = [...new Set(notes.flatMap((n) => [idOf(n.from), idOf(n.to)]))];
  const users = await User.find({ _id: { $in: ids } }).select('username employeeLink').populate('employeeLink', 'firstName lastName').lean();
  const names = new Map(users.map((u) => [idOf(u._id), nameOfUser(u)]));
  return {
    blackDay: dayView(day.toObject()),
    notes: notes.map((n) => ({ from: names.get(idOf(n.from)) || 'Someone', to: names.get(idOf(n.to)) || 'Someone', text: n.text, at: n.createdAt })),
  };
}

// The dashboard's reminder: a Black Day on now (and how many this person has written), or one coming.
async function status(user) {
  const now = new Date();
  const live = await BlackDay.findOne({ ...notCancelled, startsAt: { $lte: now }, endsAt: { $gt: now } }).lean();
  if (live) {
    const given = await BlackDayFeedback.countDocuments({ blackDay: live._id, from: { $in: await loginsOf(user) } });
    return { live: { ...dayView(live, now), given }, upcoming: null };
  }
  const upcoming = await BlackDay.findOne({ ...notCancelled, startsAt: { $gt: now, $lte: new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000) } })
    .sort({ startsAt: 1 })
    .lean();
  return { live: null, upcoming: upcoming ? dayView(upcoming, now) : null };
}

module.exports = { current, start, cancel, give, participation, everything, status, received };

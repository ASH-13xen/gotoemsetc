const Holiday = require('../../models/Holiday');
const AttendanceRecord = require('../../models/AttendanceRecord');
const ShootSession = require('../../models/ShootSession');
const WeeklyEvent = require('../../models/WeeklyEvent');
const cw = require('../../utils/clientWork');
const { istDateKey } = require('../../utils/istDate');
const { ATTENDANCE_STATUS, WEEKLY_INVITE_STATUS } = require('../../config/constants');

// The days of a task calendar: which are working days for a person, and how
// much of each is free for tasks. Every day is shown, but a Sunday, a company
// holiday and a day of leave are not working days — nothing is planned on
// them by itself and they count no hours (a person may still put work there).
// A half day (a half-day holiday, or half a day of leave) counts half.

const idOf = (v) => (v ? String(v._id || v) : null);

const utc = (key) => new Date(`${key}T00:00:00.000Z`);
const keyOfUtc = (d) => new Date(d).toISOString().slice(0, 10);
const todayKey = () => istDateKey(new Date());

function addDays(key, n) {
  const d = utc(key);
  d.setUTCDate(d.getUTCDate() + n);
  return keyOfUtc(d);
}
const weekday = (key) => utc(key).getUTCDay(); // 0 = Sunday
function range(from, to) {
  const out = [];
  for (let k = from; k <= to; k = addDays(k, 1)) out.push(k);
  return out;
}
const minsOf = (text, fallback) => {
  const t = cw.hm(text, fallback);
  return t.hour * 60 + t.minute;
};
const LUNCH = { from: cw.LUNCH.start.hour * 60 + cw.LUNCH.start.minute, to: cw.LUNCH.end.hour * 60 + cw.LUNCH.end.minute };

// Minutes of [from, to) that fall inside the shift, outside lunch and outside the busy spans.
function freeMinutes(shift, busy) {
  const spans = [...busy, LUNCH].map((b) => ({ from: Math.max(b.from, shift.from), to: Math.min(b.to, shift.to) })).filter((b) => b.to > b.from);
  spans.sort((a, b) => a.from - b.from);
  let taken = 0;
  let end = shift.from;
  for (const s of spans) {
    const from = Math.max(s.from, end);
    if (s.to > from) taken += s.to - from;
    end = Math.max(end, s.to);
  }
  return Math.max(0, shift.to - shift.from - taken);
}

const fmtTime = (min) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};

const istNowMin = () => {
  const d = new Date(Date.now() + 330 * 60000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};

// people: [{ userId, employeeId, employee }] (employee: shift fields, may be null).
// → Map userId → Map day → { key, off, why, label, half, shiftMin, capacityMin, leftMin, blocks }
// leftMin: what is still free of today from now on (the whole day on a later day, 0 on a past one).
async function daysFor(people, from, to) {
  const keys = range(from, to);
  const today = todayKey();
  const nowMin = istNowMin();
  const employeeIds = people.map((p) => p.employeeId).filter(Boolean);
  const userIds = people.map((p) => p.userId);
  const [holidays, records, shoots, events] = await Promise.all([
    Holiday.find({ date: { $gte: utc(from), $lte: utc(to) } }).select('date label type').lean(),
    employeeIds.length
      ? AttendanceRecord.find({ employee: { $in: employeeIds }, date: { $gte: utc(from), $lte: utc(to) }, status: { $in: [ATTENDANCE_STATUS.PAID_LEAVE, ATTENDANCE_STATUS.ABSENT, ATTENDANCE_STATUS.HALF_DAY] } })
          .select('employee date status')
          .lean()
      : [],
    employeeIds.length ? ShootSession.find({ people: { $in: employeeIds }, day: { $gte: from, $lte: to }, status: { $ne: 'cancelled' } }).select('day startMin endMin location people reels status').lean() : [],
    WeeklyEvent.find({
      day: { $gte: from, $lte: to },
      cancelledAt: null,
      $or: [{ host: { $in: userIds } }, { attendees: { $elemMatch: { user: { $in: userIds }, status: WEEKLY_INVITE_STATUS.ACCEPTED } } }],
    })
      .select('title day startMin endMin host attendees location category')
      .lean(),
  ]);
  // A shoot puts an event on the Weekly Calendar too: counted once, as the shoot (for its crew).
  const shootEvents = events.length ? new Set((await ShootSession.find({ weeklyEvent: { $in: events.map((e) => e._id) } }).select('weeklyEvent').lean()).map((x) => idOf(x.weeklyEvent))) : new Set();
  const holidayOn = new Map(holidays.map((h) => [keyOfUtc(h.date), h]));
  const leave = new Map(); // employee|day → status
  for (const r of records) leave.set(`${idOf(r.employee)}|${keyOfUtc(r.date)}`, r.status);

  const out = new Map();
  for (const p of people) {
    const shift = { from: minsOf(p.employee?.workingHoursStart, cw.DEFAULT_SHIFT.start), to: minsOf(p.employee?.workingHoursEnd, cw.DEFAULT_SHIFT.end) };
    const myShoots = shoots.filter((s) => p.employeeId && (s.people || []).map(idOf).includes(p.employeeId));
    const myEvents = events.filter((e) => !shootEvents.has(idOf(e._id)) && (idOf(e.host) === p.userId || (e.attendees || []).some((a) => idOf(a.user) === p.userId && a.status === WEEKLY_INVITE_STATUS.ACCEPTED)));
    const days = new Map();
    for (const key of keys) {
      const h = holidayOn.get(key);
      const lv = p.employeeId ? leave.get(`${p.employeeId}|${key}`) : null;
      let off = false;
      let why = null;
      let label = '';
      let half = false;
      if (weekday(key) === 0) {
        off = true;
        why = 'sunday';
        label = 'Sunday';
      } else if (h && h.type === 'holiday') {
        off = true;
        why = 'holiday';
        label = h.label;
      } else if (lv === ATTENDANCE_STATUS.PAID_LEAVE || lv === ATTENDANCE_STATUS.ABSENT) {
        off = true;
        why = 'leave';
        label = lv === ATTENDANCE_STATUS.PAID_LEAVE ? 'On leave' : 'Away';
      } else if (h && h.type === 'half_day') {
        half = true;
        label = h.label;
      } else if (lv === ATTENDANCE_STATUS.HALF_DAY) {
        half = true;
        label = 'Half day';
      }
      const blocks = [
        ...myShoots
          .filter((s) => s.day === key)
          .map((s) => ({ kind: 'shoot', _id: idOf(s._id), title: `Shoot${s.location ? ` · ${s.location}` : ''}`, startMin: s.startMin, endMin: s.endMin, when: `${fmtTime(s.startMin)}–${fmtTime(s.endMin)}`, reels: (s.reels || []).filter((r) => r.status !== 'removed').length })),
        ...myEvents
          .filter((e) => e.day === key)
          .map((e) => ({ kind: 'meeting', _id: idOf(e._id), title: e.title, startMin: e.startMin, endMin: e.endMin, when: `${fmtTime(e.startMin)}–${fmtTime(e.endMin)}`, location: e.location || '' })),
      ].sort((a, b) => a.startMin - b.startMin);
      const busy = blocks.map((b) => ({ from: b.startMin, to: b.endMin }));
      let capacityMin = off ? 0 : freeMinutes(shift, busy);
      if (half) capacityMin = Math.round(capacityMin / 2);
      let leftMin = capacityMin;
      if (key < today) leftMin = 0;
      else if (key === today && !off) leftMin = Math.min(capacityMin, freeMinutes({ from: Math.max(shift.from, Math.min(nowMin, shift.to)), to: shift.to }, busy));
      days.set(key, { key, off, why, label, half, shiftMin: shift.to - shift.from, capacityMin, leftMin, blocks });
    }
    out.set(p.userId, days);
  }
  return out;
}

// The working day on or after `key` for this person's days (falls back to the
// plain calendar: not a Sunday) — for days past the ones loaded.
function nextWorking(days, key) {
  let k = key;
  for (let i = 0; i < 60; i += 1) {
    const d = days?.get(k);
    if (d ? !d.off : weekday(k) !== 0) return k;
    k = addDays(k, 1);
  }
  return key;
}
function prevWorking(days, key) {
  let k = key;
  for (let i = 0; i < 60; i += 1) {
    const d = days?.get(k);
    if (d ? !d.off : weekday(k) !== 0) return k;
    k = addDays(k, -1);
  }
  return key;
}
// `n` working days before `key` (Sundays and the person's off days skipped).
function backWorking(days, key, n) {
  let k = prevWorking(days, key);
  for (let i = 0; i < n; i += 1) k = prevWorking(days, addDays(k, -1));
  return k;
}
function forwardWorking(days, key, n) {
  let k = nextWorking(days, key);
  for (let i = 0; i < n; i += 1) k = nextWorking(days, addDays(k, 1));
  return k;
}

module.exports = { daysFor, addDays, weekday, range, todayKey, nextWorking, prevWorking, backWorking, forwardWorking, keyOfUtc, utc };

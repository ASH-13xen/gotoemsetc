const User = require('../../models/User');
const { USER_ROLES } = require('../../config/constants');
const { istParts } = require('../../utils/istDate');

// Who takes part in feedback (Black Day and testimonials): every active
// employee with a login, plus a CEO login with no employee record. They are
// the people feedback can be given to, and the ones expected to give it.
//
// Feedback is per PERSON, not per login: someone with two logins appears
// once (as their oldest login, `_id`), and whatever they write or are sent
// counts for them whichever login they use (`loginsOf`, `personOf`).

const idOf = (x) => (x ? String(x._id || x) : null);

function nameOfUser(u) {
  const e = u?.employeeLink && typeof u.employeeLink === 'object' ? u.employeeLink : null;
  return e ? `${e.firstName} ${e.lastName || ''}`.trim() : u?.username || 'Someone';
}

async function directory() {
  const users = await User.find({ isActive: true })
    .select('username role employeeLink')
    .sort({ _id: 1 })
    .populate('employeeLink', 'firstName lastName designation status isDeleted')
    .lean();
  const people = [];
  const personOf = new Map(); // any login → the person's _id
  const byEmployee = new Map();
  for (const u of users) {
    const e = u.employeeLink && typeof u.employeeLink === 'object' ? u.employeeLink : null;
    if (e) {
      if (e.status !== 'active' || e.isDeleted) continue;
      const key = idOf(e._id);
      if (byEmployee.has(key)) {
        personOf.set(idOf(u._id), byEmployee.get(key));
        continue;
      }
      byEmployee.set(key, idOf(u._id));
    } else if (u.role !== USER_ROLES.CEO) continue;
    personOf.set(idOf(u._id), idOf(u._id));
    people.push({ _id: idOf(u._id), name: nameOfUser(u), designation: e?.designation || (u.role === USER_ROLES.CEO ? 'CEO' : '') });
  }
  people.sort((a, b) => a.name.localeCompare(b.name));
  return { people, personOf };
}

async function people() {
  return (await directory()).people;
}

// Every login of the person signed in as `user` (just theirs when they have one).
async function loginsOf(user) {
  if (!user.employeeLink) return [user.id];
  const logins = await User.find({ employeeLink: user.employeeLink, isActive: true }).select('_id').lean();
  const ids = logins.map((l) => idOf(l._id));
  return ids.includes(user.id) ? ids : [user.id, ...ids];
}

// The person `user` is, as the people list names them.
// (Their oldest login — ids sort by when they were made.)
async function meOf(user) {
  return [...(await loginsOf(user))].sort()[0];
}

// 'YYYY-MM' of the IST month an instant falls in.
function monthOf(date = new Date()) {
  const { year, month } = istParts(date);
  return `${year}-${String(month).padStart(2, '0')}`;
}

module.exports = { people, directory, loginsOf, meOf, monthOf, idOf, nameOfUser };

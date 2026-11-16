const cron = require('node-cron');
const Meeting = require('../models/Meeting');
const MomItem = require('../models/MomItem');
const ClientRequest = require('../models/ClientRequest');
const TaskClient = require('../models/TaskClient');
const User = require('../models/User');
const org = require('../services/orgHierarchy.service');
const notificationService = require('../services/notification.service');
const logger = require('../utils/logger');
const { NOTIFICATION_TYPES, MEETING_STATUS, USER_ROLES } = require('../config/constants');

// The CMS's reminders (services/hub), so nothing agreed with a client is
// forgotten:
// - a meeting with no MOM a day after it: its booker and our attendees are
//   told, once (lateFlaggedAt);
// - every Monday morning: the CEO, admin and the Team Lead get how many MOM
//   points and requests are open, how many for over 30 days, and the oldest.

const idOf = org.idOf;
const DAY = 86_400_000;

async function flagLateMoms(now = new Date()) {
  const late = await Meeting.find({
    hub: true,
    isDeleted: { $ne: true },
    status: { $ne: MEETING_STATUS.CANCELLED },
    'mom.writtenAt': null,
    lateFlaggedAt: null,
    scheduledAt: { $lt: new Date(now.getTime() - DAY) },
  }).lean();
  let flagged = 0;
  for (const m of late) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const client = await TaskClient.findById(m.client).select('name').lean();
      // eslint-disable-next-line no-await-in-loop
      const attendees = await User.find({ employeeLink: { $in: m.participants || [] }, isActive: true }).select('_id').lean();
      const to = [...new Set([idOf(m.createdBy), ...attendees.map((u) => idOf(u._id))].filter(Boolean))];
      if (to.length) {
        // eslint-disable-next-line no-await-in-loop
        await notificationService.createForUsers(to, {
          type: NOTIFICATION_TYPES.MEETING_MOM_LATE,
          title: 'MOM not written',
          message: `The MOM for ${client?.name || 'the client'}'s meeting on ${new Date(m.scheduledAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} is still to be written.`,
          meeting: m._id,
        });
      }
      // eslint-disable-next-line no-await-in-loop
      await Meeting.updateOne({ _id: m._id }, { $set: { lateFlaggedAt: now } });
      flagged += 1;
    } catch (err) {
      logger.error({ err, meetingId: m._id }, 'Late MOM reminder failed');
    }
  }
  return flagged;
}

// The Monday list: open points and requests, by age.
async function weeklyDigest(now = new Date()) {
  const { itemViews } = require('../services/hub/meetings');
  const { views } = require('../services/hub/requests');
  const [items, reqs] = await Promise.all([MomItem.find({ removedAt: null }).lean(), ClientRequest.find({ removedAt: null }).lean()]);
  const clients = new Map((await TaskClient.find({ _id: { $in: [...items, ...reqs].map((x) => x.client) } }).select('name').lean()).map((c) => [idOf(c._id), c.name]));
  const open = [
    ...(await itemViews(items)).filter((p) => p.state === 'open').map((p) => ({ text: p.text, age: p.ageDays || 0, client: clients.get(idOf(items.find((i) => idOf(i._id) === p._id)?.client)) })),
    ...(await views(reqs)).filter((r) => r.state === 'open').map((r) => ({ text: r.text, age: r.ageDays || 0, client: clients.get(idOf(r.client)) })),
  ].sort((a, b) => b.age - a.age);
  if (!open.length) return 0;
  const over30 = open.filter((x) => x.age > 30).length;
  const oldest = open[0];
  const top = await User.find({ role: { $in: [USER_ROLES.CEO, USER_ROLES.ADMIN, USER_ROLES.TEAM_LEAD] }, isActive: true }).select('_id').lean();
  const leads = await org.teamLeads(await org.loadChart());
  const to = [...new Set([...top.map((u) => idOf(u._id)), ...leads.userIds])];
  if (!to.length) return 0;
  await notificationService.createForUsers(to, {
    type: NOTIFICATION_TYPES.HUB_OPEN_DIGEST,
    title: `${open.length} client point${open.length === 1 ? '' : 's'} open`,
    message: `${over30 ? `${over30} open for over 30 days. ` : ''}Oldest: “${oldest.text}”${oldest.client ? ` (${oldest.client})` : ''} — ${Math.floor(oldest.age)} days. See TAT in the CMS.`,
  });
  return to.length;
}

function start() {
  cron.schedule('*/15 * * * *', () => flagLateMoms().catch((err) => logger.error({ err }, 'CMS late MOM job failed')), { timezone: 'Asia/Kolkata' });
  cron.schedule('0 10 * * 1', () => weeklyDigest().catch((err) => logger.error({ err }, 'CMS weekly digest failed')), { timezone: 'Asia/Kolkata' });
}

module.exports = { start, flagLateMoms, weeklyDigest };

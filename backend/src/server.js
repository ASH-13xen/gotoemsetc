const http = require('node:http');
const app = require('./app');
const env = require('./config/env');
const connectDb = require('./config/db');
const logger = require('./utils/logger');
const interviewReminderJob = require('./jobs/interviewReminder.job');
const birthdayReminderJob = require('./jobs/birthdayReminder.job');
const attendanceClassifierJob = require('./jobs/attendanceClassifier.job');
const employeeTaskFollowUpReminderJob = require('./jobs/employeeTaskFollowUpReminder.job');
const cmsMonthCloseJob = require('./jobs/cmsMonthClose.job');
const meetingReminderJob = require('./jobs/meetingReminder.job');
const monthlyBillCycleJob = require('./jobs/monthlyBillCycle.job');
const reimbursementPaymentReminderJob = require('./jobs/reimbursementPaymentReminder.job');
const invoiceGenerationJob = require('./jobs/invoiceGeneration.job');
const { FEATURES } = require('./config/constants');
const weeklyCalendarJob = require('./jobs/weeklyCalendar.job');
const overtimeRequestJob = require('./jobs/overtimeRequest.job');
const ticketOverdueJob = require('./jobs/ticketOverdue.job');
const deviceCheckJob = require('./jobs/deviceCheck.job');
const clientWorkJob = require('./jobs/clientWork.job');
const hubJob = require('./jobs/hub.job');

async function main() {
  await connectDb();
  interviewReminderJob.start();
  birthdayReminderJob.start();
  attendanceClassifierJob.start();
  // A section that is switched off sends no reminders — they would only
  // point people at pages they can't open. The old tasks' follow-ups belong
  // to the replaced task screens.
  if (FEATURES.LEGACY_TASKS) employeeTaskFollowUpReminderJob.start();
  if (FEATURES.TASK_MANAGEMENT) ticketOverdueJob.start();
  if (FEATURES.TASK_MANAGEMENT) clientWorkJob.start();
  // The task calendar keeps up with pieces and shoots as they change.
  if (FEATURES.TASK_MANAGEMENT) require('./services/planner.service').startWatcher();
  cmsMonthCloseJob.start();
  if (FEATURES.CLIENT_MANAGEMENT) meetingReminderJob.start();
  if (FEATURES.CMS) {
    hubJob.start();
    require('./services/hub/vaultCrypto').checkAtStart();
  }
  monthlyBillCycleJob.start();
  reimbursementPaymentReminderJob.start();
  invoiceGenerationJob.start();
  weeklyCalendarJob.start();
  overtimeRequestJob.start();
  deviceCheckJob.start();

  // Still built on the raw HTTP server rather than app.listen: the client
  // chat socket that needed it is gone, but the Client Management System's
  // calendar will want the same upgrade path.
  const httpServer = http.createServer(app);

  httpServer.listen(env.port, () => {
    logger.info(`EMS backend listening on port ${env.port}`);
  });
}

main().catch((err) => {
  logger.error({ err }, 'Failed to start server');
  process.exit(1);
});

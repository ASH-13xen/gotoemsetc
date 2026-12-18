const { Router } = require('express');
const { verifyToken, requireAccess, requirePermission, requireHrWorkAccess } = require('../middlewares/auth.middleware');
const { ACCESS } = require('../config/access');
const auditLogger = require('../middlewares/auditLog.middleware');
const { USER_ROLES, PERMISSIONS } = require('../config/constants');

const authRoutes = require('./auth.routes');
const employeeRoutes = require('./employee.routes');
const templateRoutes = require('./template.routes');
const documentRoutes = require('./document.routes');
const uploadRequestRoutes = require('./uploadRequest.routes');
const uploadedDocumentRoutes = require('./uploadedDocument.routes');
const publicRoutes = require('./public.routes');
const configRoutes = require('./config.routes');
const dashboardRoutes = require('./dashboard.routes');
const applicantRoutes = require('./applicant.routes');
const holidayRoutes = require('./holiday.routes');
const companyEventRoutes = require('./companyEvent.routes');
const companyCalendarRoutes = require('./companyCalendar.routes');
const salarySlipRoutes = require('./salarySlip.routes');
const userRoutes = require('./user.routes');
const auditLogRoutes = require('./auditLog.routes');
const orgChartRoutes = require('./orgChart.routes');
const weeklyCalendarRoutes = require('./weeklyCalendar.routes');
const attendanceEditRequestRoutes = require('./attendanceEditRequest.routes');
const overtimeRequestRoutes = require('./overtimeRequest.routes');
const notificationRoutes = require('./notification.routes');
const eventRoutes = require('./event.routes');
const devicePunchRoutes = require('./devicePunch.routes');
const deviceRoutes = require('./device.routes');
const attendanceRequestRoutes = require('./attendanceRequest.routes');
const workTeamRoutes = require('./workTeam.routes');
const taskClientRoutes = require('./taskClient.routes');
const taskEventRoutes = require('./taskEvent.routes');
const employeeTaskRoutes = require('./employeeTask.routes');
const ticketRoutes = require('./ticket.routes');
const clientWorkRoutes = require('./clientWork.routes');
const { requireFeature } = require('../middlewares/feature.middleware');
const cmsRoutes = require('./cms.routes');
const salesChatRoutes = require('./salesChat.routes');
const attendanceWarningRoutes = require('./attendanceWarning.routes');
const attendanceOverviewRoutes = require('./attendanceOverview.routes');
const complaintRoutes = require('./complaint.routes');
const keyHolderRoutes = require('./keyHolder.routes');
const meetingRoutes = require('./meeting.routes');
const fnfSettlementRoutes = require('./fnfSettlement.routes');
const monthlyBillRoutes = require('./monthlyBill.routes');
const reimbursementRoutes = require('./reimbursement.routes');
const invoiceRoutes = require('./invoice.routes');
const announcementRoutes = require('./announcement.routes');
const actionCentreRoutes = require('./actionCentre.routes');

const router = Router();

router.get('/health', (req, res) => res.json({ status: 'ok' }));
router.use('/auth', authRoutes);
router.use('/public', publicRoutes);
// Public sales chatbot — unauthenticated by design (a website visitor has no
// login). Mounted here, above verifyToken, alongside /public. Its own
// rate limiters, session-token check, and LLM spend caps live inside the
// router / service, not in this file.
router.use('/sales-chat', salesChatRoutes);
// Non-sensitive static config (doc type labels, whether email is set up) —
// PublicUploadPage needs this to render doc type names for unauthenticated
// applicants, so it must stay open rather than behind verifyToken.
router.use('/config', configRoutes);
// The client portal — each client's own login and tokens, never a staff
// token, so it sits above verifyToken (portal.routes.js).
router.use('/portal', require('./portal.routes'));

// Everything below requires a valid JWT.
router.use(verifyToken);
router.use(auditLogger);

router.use('/employees', employeeRoutes);
router.use('/templates', templateRoutes);
// Document System — admin, or a worker granted the matching permission.
router.use('/documents', requirePermission(PERMISSIONS.GENERATE_DOCUMENTS), documentRoutes);
router.use('/upload-requests', requirePermission(PERMISSIONS.REQUEST_DOCUMENTS), uploadRequestRoutes);
router.use('/uploaded-documents', requirePermission(PERMISSIONS.REQUEST_DOCUMENTS), uploadedDocumentRoutes);
router.use('/dashboard', dashboardRoutes);
// Recruitment/Applicants — admin, or a worker granted view_applicants.
router.use('/applicants', requirePermission(PERMISSIONS.VIEW_APPLICANTS), applicantRoutes);
router.use('/holidays', holidayRoutes);
router.use('/company-events', companyEventRoutes);
router.use('/company-calendar', companyCalendarRoutes);
router.use('/salary-slips', salarySlipRoutes);
router.use('/notifications', notificationRoutes);
// Event Management — admin, CEO and HR.
router.use('/events', requireAccess(ACCESS.EVENTS), eventRoutes);
router.use('/device-punches', devicePunchRoutes);
// A Team Leader's or Content Manager's "My team" list for attendance.
router.use('/team-attendance', require('./teamAttendance.routes'));
// The Product ideas tab — admin, the CEO and named people (config/access.js).
router.use('/product-ideas', requireAccess(ACCESS.PRODUCT_IDEAS), require('./productIdea.routes'));
// The Influencers tab — everyone; who sees the prices is decided inside (influencer.routes.js).
router.use('/influencers', require('./influencer.routes'));
// Feedback — the monthly anonymous Black Day and named testimonials (feedback.routes.js).
router.use('/feedback', require('./feedback.routes'));
// HR Work → Devices (company phones, laptops…); a holder's own devices under /devices/mine.
router.use('/devices', deviceRoutes);
// E-signing generated documents (the signing page itself is under /public).
router.use('/esign', require('./esign.routes'));
router.use('/attendance-requests', attendanceRequestRoutes);
// Task Management. Every employee needs access here; admin/HR-only vs.
// self-service capability differences are branched per-route inside each
// router rather than gated at the mount. WorkTeam/TaskClient are the single
// team/client registries — the parallel Team/Client models the old sales CMS
// used were removed in the Client Management System rebuild.
router.use('/work-teams', workTeamRoutes);
router.use('/task-clients', taskClientRoutes);
router.use('/task-events', taskEventRoutes);
// The old personal/team/event tasks, replaced by tickets — closed while
// FEATURES.LEGACY_TASKS is off; their records are untouched.
router.use('/employee-tasks', requireFeature('LEGACY_TASKS'), employeeTaskRoutes);
// Task Management — tickets (see ticket.routes.js).
router.use('/tickets', ticketRoutes);
// Client work: monthly plans that make tickets, the work timer, the client value report.
router.use('/client-work', clientWorkRoutes);
// To-do lists — a host's lists, shared with members (todo.routes.js).
router.use('/todos', require('./todo.routes'));
// Work as the client tracks it — My work, the live team board, client progress (board.routes.js).
router.use('/board', require('./board.routes'));
// The task calendar — each person's days, their tasks in order, the buffer (planner.routes.js).
router.use('/planner', require('./planner.routes'));
// The CMS — client files, meetings and MOMs, client requests, TAT (hub.routes.js).
router.use('/hub', require('./hub.routes'));
// The Action centre's per-person "Acknowledge" (frontendall ActionCentre.tsx).
router.use('/action-centre', actionCentreRoutes);
// Client Management System — the client registry itself stays on
// /task-clients (shared with Task Management); this mount is the calendars,
// scheduled content, and approval workflow built on top of it. Gated
// per-route inside, since read/write/schedule/approve each have a different
// audience — see cms.routes.js.
router.use('/cms', cmsRoutes);
// Client Manual — Meetings/MOM. Same open-read/service-checked-write shape
// as /cms — see meeting.routes.js.
router.use('/meetings', meetingRoutes);
// Finance section. Gated inside each router (requireFinanceAccess or a
// narrower/wider variant per section — see auth.middleware.js).
router.use('/fnf-settlements', fnfSettlementRoutes);
router.use('/monthly-bills', monthlyBillRoutes);
router.use('/reimbursements', reimbursementRoutes);
router.use('/invoices', invoiceRoutes);
router.use('/attendance-warnings', attendanceWarningRoutes);
// HR Work's org-wide monthly attendance overview (frontendhr) — the only
// attendance endpoint that isn't nested under /employees/:id, since it's
// never scoped to one employee.
router.use('/attendance', requireHrWorkAccess(), attendanceOverviewRoutes);
// Operations — Complaint Register. Every employee can file/browse/review
// their own; list-everyone and mark-completed are Operations-only
// (admin/ceo/operations_manager, explicitly NOT hr), gated per-route inside
// complaint.routes.js.
router.use('/complaints', complaintRoutes);
// Office key holders — read open to everyone, reassigning gated per-route
// inside keyHolder.routes.js (same admin/ceo/operations_manager set).
router.use('/keys', keyHolderRoutes);
// Gated per-route inside user.routes.js — some actions there are reachable
// by a worker with add_credentials, not just admins.
router.use('/users', userRoutes);
router.use('/audit-log', requireAccess(ACCESS.AUDIT_LOG), auditLogRoutes);
// Organisation chart — admin only for now.
// Everyone signed in can view the chart; the router gates writes to admin.
router.use('/org-chart', orgChartRoutes);
router.use('/weekly-calendar', weeklyCalendarRoutes);
router.use('/attendance-edit-requests', attendanceEditRequestRoutes);
router.use('/overtime-requests', overtimeRequestRoutes);
// Announcements — gated per-route inside announcement.routes.js (reading/
// acknowledging your own is open to everyone; creating and the full
// management list are every non-worker role).
router.use('/announcements', announcementRoutes);

module.exports = router;

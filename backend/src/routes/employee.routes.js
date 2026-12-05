const { Router } = require('express');
const validate = require('../middlewares/validate.middleware');
const employeeValidator = require('../validators/employee.validator');
const employeeController = require('../controllers/employee.controller');
const documentGenerationValidator = require('../validators/documentGeneration.validator');
const documentController = require('../controllers/document.controller');
const uploadRequestValidator = require('../validators/uploadRequest.validator');
const uploadRequestController = require('../controllers/uploadRequest.controller');
const uploadedDocumentValidator = require('../validators/uploadedDocument.validator');
const uploadedDocumentController = require('../controllers/uploadedDocument.controller');
const attendanceValidator = require('../validators/attendance.validator');
const attendanceController = require('../controllers/attendance.controller');
const salarySlipValidator = require('../validators/salarySlip.validator');
const salarySlipController = require('../controllers/salarySlip.controller');
const upload = require('../middlewares/multer.middleware');
const {
  requireAccess,
  requireSelfOrAdmin,
  requirePermission,
  requireSelfOrPermission,
  requireAttendanceViewAccess,
  requireDirectoryAccess,
  requireSelfOrDirectoryAccess,
} = require('../middlewares/auth.middleware');
const { PERMISSIONS } = require('../config/constants');
const { ACCESS } = require('../config/access');

const router = Router();

// Any granted permission unlocks directory browsing (you need to find the
// employee before you can act on them) — see requireDirectoryAccess.
router.get('/', requireDirectoryAccess(), validate(employeeValidator.list), employeeController.list);
router.post('/', requirePermission(PERMISSIONS.ADD_EMPLOYEE), validate(employeeValidator.create), employeeController.create);
// Must come before /:id — otherwise Express matches "birthdays"/
// "attendance-today" as an :id.
// Left open to any authenticated user, unlike everything else here — the
// birthdays widget is meant to stay visible platform-wide.
router.get('/birthdays', employeeController.birthdays);
// Wedding anniversaries — on the calendar for everyone, like birthdays.
router.get('/anniversaries', employeeController.anniversaries);
// Same carve-out — Task Management needs every employee (not just those
// granted directory-access permissions) to browse a lightweight colleague
// list for task/subtask assignment. Deliberately minimal fields, see
// employee.service.js#listDirectory.
router.get('/directory', employeeController.directory);
router.get('/attendance-today', requirePermission(PERMISSIONS.MARK_ATTENDANCE), attendanceController.markedToday);
// Performance Flags history — admin and CEO only. Must come before /:id.
router.get('/flags/history', requireAccess(ACCESS.PERFORMANCE_FLAGS), employeeController.flagHistory);
// Coordinators (and the CEO/admin): who a flag can go to, and the flags they gave.
router.get('/flags/people', requireAccess(ACCESS.PERFORMANCE_FLAGS_GIVE), employeeController.flagPeople);
router.get('/flags/given', requireAccess(ACCESS.PERFORMANCE_FLAGS_GIVE), employeeController.flagsGiven);
router.get('/:id', requireSelfOrDirectoryAccess(), validate(employeeValidator.getOrDelete), employeeController.getById);
router.patch(
  '/:id',
  requirePermission(PERMISSIONS.EDIT_EMPLOYEE_DETAILS),
  validate(employeeValidator.update),
  employeeController.update
);
// Both need a letter attached (multipart field `letter`), kept in the
// employee's documents — HR, the CEO and admin only.
router.post(
  '/:id/complete-probation',
  requireAccess(ACCESS.EMS_ALL),
  upload.single('letter'),
  validate(employeeValidator.completeProbation),
  employeeController.completeProbation
);
router.post(
  '/:id/salary-change',
  requireAccess(ACCESS.EMS_ALL),
  upload.single('letter'),
  validate(employeeValidator.changeSalary),
  employeeController.changeSalary
);
router.post(
  '/:id/promotion',
  requireAccess(ACCESS.EMS_ALL),
  upload.single('letter'),
  validate(employeeValidator.promote),
  employeeController.promote
);
// Deletion — EMS-for-everyone (admin, CEO, HR); not a grantable permission.
router.delete('/:id', requireAccess(ACCESS.EMS_ALL), validate(employeeValidator.getOrDelete), employeeController.remove);

// Flags (red/green performance markers) — given by the CEO, admin and any
// coordinator; removed by the CEO and admin only.
router.post(
  '/:id/flags',
  requireAccess(ACCESS.PERFORMANCE_FLAGS_GIVE),
  validate(employeeValidator.addFlag),
  employeeController.addFlag
);
router.delete(
  '/:id/flags/:flagId',
  requireAccess(ACCESS.PERFORMANCE_FLAGS),
  validate(employeeValidator.removeFlag),
  employeeController.removeFlag
);

router.post(
  '/:id/documents/generate',
  requirePermission(PERMISSIONS.GENERATE_DOCUMENTS),
  validate(documentGenerationValidator.generate),
  documentController.generate
);
router.get(
  '/:id/documents',
  // Self-access: an employee can always see their own generated documents
  // (e.g. the frontendall self-service dashboard's Offer Letter/Letter of
  // Appointment card) — HR/admin/generate_documents holders can see anyone's.
  requireSelfOrPermission(PERMISSIONS.GENERATE_DOCUMENTS),
  validate(documentGenerationValidator.listForEmployee),
  documentController.listForEmployee
);
router.post(
  '/:id/documents/:docId/signed',
  requirePermission(PERMISSIONS.GENERATE_DOCUMENTS),
  upload.single('file'),
  validate(documentGenerationValidator.uploadSigned),
  documentController.uploadSigned
);
router.get(
  '/:id/documents/:docId/signed-file',
  // Self-access, scoped under the employee (unlike the flat admin-only
  // /documents/:id/signed-file route) so an employee can download only the
  // signed copy of their own document, never the bare unsigned original.
  requireSelfOrPermission(PERMISSIONS.GENERATE_DOCUMENTS),
  validate(documentGenerationValidator.uploadSigned),
  documentController.downloadOwnSignedFile
);

router.post(
  '/:id/upload-requests',
  requirePermission(PERMISSIONS.REQUEST_DOCUMENTS),
  validate(uploadRequestValidator.create),
  uploadRequestController.create
);
router.get(
  '/:id/upload-requests',
  // Self-access: an employee can see their own outstanding document
  // requests (frontendall self-service dashboard) — this is read-only
  // visibility, they still fulfill these through the existing public
  // upload-link flow, not through this route.
  requireSelfOrPermission(PERMISSIONS.REQUEST_DOCUMENTS),
  validate(uploadRequestValidator.listForEmployee),
  uploadRequestController.listForEmployee
);
router.get(
  '/:id/uploaded-documents',
  requirePermission(PERMISSIONS.REQUEST_DOCUMENTS),
  validate(uploadedDocumentValidator.listForEmployee),
  uploadedDocumentController.listForEmployee
);
// Admin attaching a document directly (no request link/access-code flow) —
// strictly admin-only per product ask, not part of the grantable permission
// set like the rest of the Document System.
router.post(
  '/:id/uploaded-documents',
  requireAccess(ACCESS.DIRECT_DOCUMENT_UPLOAD),
  upload.single('file'),
  validate(uploadedDocumentValidator.adminUpload),
  uploadedDocumentController.adminUpload
);

router.get(
  '/:id/activity',
  requireSelfOrAdmin(),
  validate(employeeValidator.getOrDelete),
  employeeController.activity
);

// Marking attendance needs mark_attendance; reading is self, admin,
// mark_attendance (you need to see it before you can decide what to mark),
// or a Team Leader / Content Manager for the people below them in the chart.
router.post(
  '/:id/attendance',
  requirePermission(PERMISSIONS.MARK_ATTENDANCE),
  validate(attendanceValidator.mark),
  attendanceController.mark
);
router.get(
  '/:id/attendance',
  requireAttendanceViewAccess(),
  validate(attendanceValidator.listForEmployee),
  attendanceController.listForEmployee
);
router.get(
  '/:id/attendance/summary',
  requireAttendanceViewAccess(),
  validate(attendanceValidator.getSummary),
  attendanceController.getSummary
);

router.post(
  '/:id/salary-slips/generate',
  requirePermission(PERMISSIONS.VIEW_SALARY_SLIP),
  validate(salarySlipValidator.generate),
  salarySlipController.generate
);
router.get(
  '/:id/salary-slips',
  // Self-access: an employee can see their own full slip history (moved
  // here from the frontendall self-service dashboard) — HR/admin/
  // view_salary_slip holders can still see anyone's. Generating a new slip
  // (above) stays permission-only; this is read-only.
  requireSelfOrPermission(PERMISSIONS.VIEW_SALARY_SLIP),
  validate(salarySlipValidator.listForEmployee),
  salarySlipController.listForEmployee
);
router.get(
  '/:id/salary-slips/recent-months',
  // Self-access: an employee can see which of their last 3 completed
  // months already have an HR-generated slip (frontendall dashboard) —
  // independent of whether they hold view_salary_slip themselves.
  requireSelfOrPermission(PERMISSIONS.VIEW_SALARY_SLIP),
  validate(salarySlipValidator.recentMonths),
  salarySlipController.listRecentMonths
);
router.get(
  '/:id/salary-slips/:slipId/file',
  requireSelfOrPermission(PERMISSIONS.VIEW_SALARY_SLIP),
  validate(salarySlipValidator.ownFile),
  salarySlipController.downloadOwnFile
);

module.exports = router;

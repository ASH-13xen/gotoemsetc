const { Router } = require('express');
const devicePunchController = require('../controllers/devicePunch.controller');
const { requireAttendanceViewAccess } = require('../middlewares/auth.middleware');

const router = Router();

// One person's scans (the calendar's day view): themself, mark_attendance,
// or their Team Leader / Content Manager. All scans: mark_attendance.
router.get(
  '/',
  requireAttendanceViewAccess('employeeId', 'query'),
  devicePunchController.list
);

module.exports = router;

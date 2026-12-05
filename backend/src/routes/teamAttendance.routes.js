const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const teamAttendance = require('../services/teamAttendance.service');

const router = Router();

// The people whose attendance the signed-in Team Leader or Content Manager
// may see — names and the boxes they hold below them, nothing else. Empty
// for everyone else. The attendance itself is read through
// /employees/:id/attendance (gated requireAttendanceViewAccess).
router.get(
  '/people',
  asyncHandler(async (req, res) => res.json({ people: await teamAttendance.people(req.user) }))
);

module.exports = router;

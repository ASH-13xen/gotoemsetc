const { Router } = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const validate = require('../middlewares/validate.middleware');
const { requireFeature } = require('../middlewares/feature.middleware');
const planner = require('../services/planner.service');

// The task calendar (services/planner.service.js): each person's days with
// their tasks in order, and the buffer. Who may see and change whose calendar
// is decided in the service. Off with Task Management.
const router = Router();
router.use(requireFeature('TASK_MANAGEMENT'));

const id = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a day');
const idParam = { params: z.object({ id }) };
const range = z.object({ from: day.optional(), days: z.coerce.number().int().min(1).max(31).optional() });
const minutes = z.number().int().min(0).max(24 * 60).nullable();
const v = {
  me: { query: range },
  person: { params: z.object({ userId: id }), query: range },
  team: { query: range },
  place: { ...idParam, body: z.object({ day: day.nullable(), before: id.nullable().optional() }) },
  lock: { ...idParam, body: z.object({ locked: z.boolean() }) },
  add: {
    body: z.object({
      userId: id.optional(),
      title: z.string().trim().min(1, 'Write the task').max(300),
      day: day.nullable().optional(),
      estimateMin: minutes.optional(),
      notes: z.string().trim().max(3000).optional(),
    }),
  },
  edit: {
    ...idParam,
    body: z.object({
      title: z.string().trim().min(1, 'Write the task').max(300).optional(),
      notes: z.string().trim().max(3000).optional(),
      estimateMin: minutes.optional(),
      waitsFor: z.array(id).max(20).optional(),
    }),
  },
  done: { ...idParam, body: z.object({ done: z.boolean() }) },
  replan: { body: z.object({ userId: id.optional() }) },
};

router.get('/me', validate(v.me), asyncHandler(async (req, res) => res.json(await planner.calendar(req.user, req.user.id, req.query))));
router.get('/people', asyncHandler(async (req, res) => res.json(await planner.people(req.user))));
router.get('/people/:userId', validate(v.person), asyncHandler(async (req, res) => res.json(await planner.calendar(req.user, req.params.userId, req.query))));
router.get('/team', validate(v.team), asyncHandler(async (req, res) => res.json(await planner.team(req.user, req.query))));
router.get('/items/:id', validate(idParam), asyncHandler(async (req, res) => res.json(await planner.item(req.user, req.params.id))));
router.post('/items', validate(v.add), asyncHandler(async (req, res) => res.status(201).json(await planner.addOwn(req.user, req.body))));
router.patch('/items/:id', validate(v.edit), asyncHandler(async (req, res) => res.json(await planner.edit(req.user, req.params.id, req.body))));
router.post('/items/:id/place', validate(v.place), asyncHandler(async (req, res) => res.json(await planner.place(req.user, req.params.id, req.body))));
router.post('/items/:id/lock', validate(v.lock), asyncHandler(async (req, res) => res.json(await planner.lock(req.user, req.params.id, req.body))));
router.post('/items/:id/done', validate(v.done), asyncHandler(async (req, res) => res.json(await planner.setDone(req.user, req.params.id, req.body))));
router.post('/items/:id/start', validate(idParam), asyncHandler(async (req, res) => res.json(await planner.start(req.user, req.params.id))));
router.post('/items/:id/remove', validate(idParam), asyncHandler(async (req, res) => res.json(await planner.remove(req.user, req.params.id))));
router.post('/replan', validate(v.replan), asyncHandler(async (req, res) => res.json(await planner.replan(req.user, req.body.userId))));

module.exports = router;

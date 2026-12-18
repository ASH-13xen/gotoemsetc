const { Router } = require('express');
const { z } = require('zod');
const validate = require('../middlewares/validate.middleware');
const asyncHandler = require('../utils/asyncHandler');
const blackDay = require('../services/feedback/blackDay');
const testimonials = require('../services/feedback/testimonials');
const { people, meOf } = require('../services/feedback/people');

// Feedback — Black Day (anonymous, once a month) and testimonials (named).
// Open to everyone signed in; who may start a Black Day, see who has given,
// or see who wrote what is decided in services/feedback.
const router = Router();

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const idParam = { params: z.object({ id }) };
const note = z.string().trim().min(5, 'Write a little more — at least a few words').max(2000);

// Everyone feedback can go to, and which of them is the person asking.
router.get('/people', asyncHandler(async (req, res) => res.json({ people: await people(), me: await meOf(req.user) })));

// What the dashboard reminds this person of.
router.get(
  '/status',
  asyncHandler(async (req, res) => {
    const [bd, t] = await Promise.all([blackDay.status(req.user), testimonials.status(req.user)]);
    res.json({ blackDay: bd, testimonials: t });
  })
);

// ---- Black Day

router.get('/black-day', asyncHandler(async (req, res) => res.json(await blackDay.current(req.user))));

router.post(
  '/black-day',
  validate({ body: z.object({ startsAt: z.coerce.date().optional() }) }),
  asyncHandler(async (req, res) => {
    const day = await blackDay.start(req.user, req.body);
    req.auditContext = { action: 'black_day.start', resourceType: 'BlackDay', resourceId: day._id, metadata: { startsAt: day.startsAt, endsAt: day.endsAt } };
    res.status(201).json({ blackDay: day });
  })
);

router.post(
  '/black-day/:id/cancel',
  validate(idParam),
  asyncHandler(async (req, res) => {
    const day = await blackDay.cancel(req.user, req.params.id);
    req.auditContext = { action: 'black_day.cancel', resourceType: 'BlackDay', resourceId: day._id, metadata: { startsAt: day.startsAt } };
    res.json({ blackDay: day });
  })
);

router.post(
  '/black-day/:id/give',
  validate({ ...idParam, body: z.object({ entries: z.array(z.object({ to: id, text: note })).min(1).max(100) }) }),
  asyncHandler(async (req, res) => {
    const out = await blackDay.give(req.user, req.params.id, req.body);
    // Only how many — never to whom (admin has its own view of that).
    req.auditContext = { action: 'black_day.give', resourceType: 'BlackDay', resourceId: req.params.id, metadata: { notes: req.body.entries.length } };
    res.status(201).json(out);
  })
);

router.get('/black-day/:id/participation', validate(idParam), asyncHandler(async (req, res) => res.json(await blackDay.participation(req.user, req.params.id))));
router.get('/black-day/:id/all', validate(idParam), asyncHandler(async (req, res) => res.json(await blackDay.everything(req.user, req.params.id))));

// ---- Testimonials

router.get('/testimonials', asyncHandler(async (req, res) => res.json(await testimonials.list(req.user))));

router.get(
  '/testimonials/overview',
  validate({ query: z.object({ month: z.string().optional() }) }),
  asyncHandler(async (req, res) => res.json(await testimonials.overview(req.user, req.query.month || undefined)))
);

router.post(
  '/testimonials',
  validate({ body: z.object({ to: id, text: note }) }),
  asyncHandler(async (req, res) => {
    const testimonial = await testimonials.give(req.user, req.body);
    req.auditContext = { action: 'testimonial.give', resourceType: 'Testimonial', resourceId: testimonial._id, metadata: { to: testimonial.toName } };
    res.status(201).json({ testimonial });
  })
);

router.delete(
  '/testimonials/:id',
  validate(idParam),
  asyncHandler(async (req, res) => {
    const testimonial = await testimonials.remove(req.user, req.params.id);
    req.auditContext = { action: 'testimonial.remove', resourceType: 'Testimonial', resourceId: testimonial._id, metadata: { from: testimonial.fromName, to: testimonial.toName } };
    res.status(204).send();
  })
);

module.exports = router;

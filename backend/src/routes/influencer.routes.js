const { Router } = require('express');
const { z } = require('zod');
const validate = require('../middlewares/validate.middleware');
const asyncHandler = require('../utils/asyncHandler');
const influencers = require('../services/influencer.service');

// The Influencers tab — open to everyone signed in. Who sees and sets the
// prices, marks jobs paid and removes things is decided in the service
// (services/influencer.service.js).
const router = Router();

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const idParam = { params: z.object({ id }) };
const workParam = { params: z.object({ id, workId: id }) };
const url = z.string().trim().max(500);
const count = z.coerce.number().int().min(0).max(10_000_000_000).nullable();

const details = {
  name: z.string().trim().min(1, 'Give the influencer’s name').max(120),
  handle: z.string().trim().max(80),
  profileUrl: url,
  platform: z.string().trim().max(40),
  phone: z.string().trim().max(40),
  city: z.string().trim().max(80),
  genres: z.array(z.string().trim().max(40)).max(20),
  followers: count,
  notes: z.string().trim().max(3000),
  lastReelReach: count,
  lastReelUrl: url,
  rates: z.array(z.object({ label: z.string().trim().min(1, 'Say what the rate is for').max(60), amount: z.coerce.number().min(0).max(100_000_000) })).max(20),
};

const work = {
  date: z.coerce.date(),
  clientName: z.string().trim().max(120),
  deliverable: z.string().trim().max(200),
  amount: z.coerce.number().min(0).max(100_000_000).nullable(),
  paid: z.boolean(),
  link: url,
  note: z.string().trim().max(1000),
};

const audit = (req, action, resourceId, metadata) => {
  req.auditContext = { action, resourceType: 'Influencer', resourceId, metadata };
};

router.get('/', asyncHandler(async (req, res) => res.json(await influencers.list(req.user))));

router.post(
  '/',
  validate({ body: z.object(details).partial().required({ name: true }) }),
  asyncHandler(async (req, res) => {
    const influencer = await influencers.create(req.user, req.body);
    audit(req, 'influencer.create', influencer._id, { name: influencer.name });
    res.status(201).json({ influencer });
  })
);

// Asking to see the prices, and the answers (before /:id so "price-requests" isn't taken for an id).
router.get('/price-requests', asyncHandler(async (req, res) => res.json({ requests: await influencers.requests(req.user) })));
router.post(
  '/price-requests',
  validate({ body: z.object({ reason: z.string().trim().max(500).optional() }) }),
  asyncHandler(async (req, res) => {
    const request = await influencers.requestPrices(req.user, req.body);
    audit(req, 'influencer.price_request', request._id, { reason: request.reason });
    res.status(201).json({ request });
  })
);
router.post(
  '/price-requests/:id/decide',
  validate({
    ...idParam,
    body: z.object({ decision: z.enum(['approve', 'decline', 'revoke']), duration: z.enum(['day', 'week', 'month']).optional(), note: z.string().trim().max(500).optional() }),
  }),
  asyncHandler(async (req, res) => {
    const request = await influencers.decide(req.user, req.params.id, req.body);
    audit(req, `influencer.price_request.${req.body.decision}`, request._id, { for: request.userName, until: request.expiresAt });
    res.json({ request });
  })
);

router.patch(
  '/:id',
  validate({ ...idParam, body: z.object(details).partial() }),
  asyncHandler(async (req, res) => {
    const influencer = await influencers.update(req.user, req.params.id, req.body);
    audit(req, 'influencer.update', influencer._id, { name: influencer.name, changed: Object.keys(req.body) });
    res.json({ influencer });
  })
);

router.delete(
  '/:id',
  validate(idParam),
  asyncHandler(async (req, res) => {
    const out = await influencers.remove(req.user, req.params.id);
    audit(req, 'influencer.delete', out._id, { name: out.name });
    res.status(204).send();
  })
);

router.post(
  '/:id/works',
  validate({ ...idParam, body: z.object(work).partial().required({ date: true }) }),
  asyncHandler(async (req, res) => {
    const influencer = await influencers.addWork(req.user, req.params.id, req.body);
    audit(req, 'influencer.work.add', influencer._id, { name: influencer.name, client: req.body.clientName });
    res.status(201).json({ influencer });
  })
);

router.patch(
  '/:id/works/:workId',
  validate({ ...workParam, body: z.object(work).partial() }),
  asyncHandler(async (req, res) => {
    const influencer = await influencers.updateWork(req.user, req.params.id, req.params.workId, req.body);
    audit(req, 'influencer.work.update', influencer._id, { name: influencer.name, work: req.params.workId, changed: Object.keys(req.body) });
    res.json({ influencer });
  })
);

router.delete(
  '/:id/works/:workId',
  validate(workParam),
  asyncHandler(async (req, res) => {
    const influencer = await influencers.removeWork(req.user, req.params.id, req.params.workId);
    audit(req, 'influencer.work.remove', influencer._id, { name: influencer.name, work: req.params.workId });
    res.json({ influencer });
  })
);

module.exports = router;

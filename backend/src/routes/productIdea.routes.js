const { Router } = require('express');
const { z } = require('zod');
const validate = require('../middlewares/validate.middleware');
const asyncHandler = require('../utils/asyncHandler');
const productIdeas = require('../services/productIdea.service');
const { PRODUCT_IDEA_STATUS } = require('../models/ProductIdea');

// The Product ideas tab — gated at the mount (routes/index.js) to
// ACCESS.PRODUCT_IDEAS: admin, the CEO and named people.
const router = Router();

const idParam = { params: z.object({ id: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id') }) };
const fields = {
  title: z.string().trim().min(1, 'Give the idea a name').max(200),
  notes: z.string().trim().max(5000),
  tag: z.string().trim().max(40),
  status: z.enum(PRODUCT_IDEA_STATUS),
};

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ ideas: await productIdeas.list() });
  })
);

router.post(
  '/',
  validate({ body: z.object({ ...fields, notes: fields.notes.optional(), tag: fields.tag.optional(), status: fields.status.optional() }) }),
  asyncHandler(async (req, res) => {
    const idea = await productIdeas.create(req.body, req.user);
    req.auditContext = { action: 'product_idea.create', resourceType: 'ProductIdea', resourceId: idea._id, metadata: { title: idea.title } };
    res.status(201).json({ idea });
  })
);

router.patch(
  '/:id',
  validate({ ...idParam, body: z.object(fields).partial() }),
  asyncHandler(async (req, res) => {
    const idea = await productIdeas.update(req.params.id, req.body);
    req.auditContext = { action: 'product_idea.update', resourceType: 'ProductIdea', resourceId: idea._id, metadata: { title: idea.title, changed: Object.keys(req.body) } };
    res.json({ idea });
  })
);

router.delete(
  '/:id',
  validate(idParam),
  asyncHandler(async (req, res) => {
    const idea = await productIdeas.remove(req.params.id, req.user);
    req.auditContext = { action: 'product_idea.delete', resourceType: 'ProductIdea', resourceId: idea._id, metadata: { title: idea.title } };
    res.status(204).send();
  })
);

module.exports = router;

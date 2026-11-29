const { Router } = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const validate = require('../middlewares/validate.middleware');
const { requireFeature } = require('../middlewares/feature.middleware');
const { TICKET_QUADRANT } = require('../config/constants');
const todo = require('../services/todo.service');

// To-do lists (services/todo.service.js). Who may do what — host, member — is
// decided in the service; a list someone is not on is "not found". Off with
// Task Management.
const router = Router();
router.use(requireFeature('TASK_MANAGEMENT'));

const id = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const idParam = { params: z.object({ id }) };
const quadrant = z.enum(Object.values(TICKET_QUADRANT)).nullable().optional();
const color = z.string().trim().regex(/^#[0-9a-f]{6}$/i, 'Choose a colour').optional();
const v = {
  lists: { query: z.object({ archived: z.enum(['0', '1']).optional() }) },
  createList: { body: z.object({ title: z.string().trim().min(1, 'Give the list a name').max(120), color }) },
  updateList: {
    ...idParam,
    body: z.object({ title: z.string().trim().min(1).max(120).optional(), color, membersCanAdd: z.boolean().optional(), archived: z.boolean().optional() }),
  },
  member: { ...idParam, body: z.object({ userId: id }) },
  memberParam: { params: z.object({ id, userId: id }) },
  addItem: {
    ...idParam,
    body: z.object({
      text: z.string().trim().min(1, 'Write the to-do').max(500),
      notes: z.string().trim().max(5000).optional(),
      dueAt: z.coerce.date().nullable().optional(),
      quadrant,
      assignee: id.nullable().optional(),
    }),
  },
  updateItem: {
    ...idParam,
    body: z.object({
      text: z.string().trim().min(1).max(500).optional(),
      notes: z.string().trim().max(5000).optional(),
      dueAt: z.coerce.date().nullable().optional(),
      quadrant,
      assignee: id.nullable().optional(),
      order: z.number().finite().optional(),
    }),
  },
  sendBack: { ...idParam, body: z.object({ note: z.string().trim().min(1, 'Say what is still missing').max(1000) }) },
  link: { ...idParam, body: z.object({ ticketId: id }) },
  order: { body: z.object({ ids: z.array(id).max(1000) }) },
  move: { ...idParam, body: z.object({ list: id }) },
  view: { params: z.object({ view: z.enum(['today', 'verify', 'assigned']) }) },
  due: { query: z.object({ from: z.coerce.date(), to: z.coerce.date() }) },
};
const audit = (req, action, resourceId, metadata) => {
  req.auditContext = { action, resourceType: 'TodoList', resourceId: String(resourceId), metadata };
};

router.get('/people', asyncHandler(async (req, res) => res.json(await todo.everyone())));
router.get('/due', validate(v.due), asyncHandler(async (req, res) => res.json(await todo.dueBetween(req.user, { from: new Date(req.query.from), to: new Date(req.query.to) }))));
router.get('/views/:view', validate(v.view), asyncHandler(async (req, res) => res.json(await todo.view(req.user, req.params.view))));

// The order this person keeps their lists in.
router.put('/lists/order', validate(v.order), asyncHandler(async (req, res) => res.json(await todo.orderLists(req.user, req.body))));
router.get('/lists', validate(v.lists), asyncHandler(async (req, res) => res.json(await todo.lists(req.user, { archived: req.query.archived === '1' }))));
router.post(
  '/lists',
  validate(v.createList),
  asyncHandler(async (req, res) => {
    const out = await todo.createList(req.user, req.body);
    audit(req, 'todo.list.create', out.list._id, { title: out.list.title });
    res.status(201).json(out);
  })
);
router.get('/lists/:id', validate(idParam), asyncHandler(async (req, res) => res.json(await todo.getList(req.user, req.params.id))));
router.patch(
  '/lists/:id',
  validate(v.updateList),
  asyncHandler(async (req, res) => {
    const out = await todo.updateList(req.user, req.params.id, req.body);
    audit(req, 'todo.list.update', req.params.id, req.body);
    res.json(out);
  })
);
router.post(
  '/lists/:id/members',
  validate(v.member),
  asyncHandler(async (req, res) => {
    const out = await todo.addMember(req.user, req.params.id, req.body);
    audit(req, 'todo.list.share', req.params.id, req.body);
    res.json(out);
  })
);
router.delete(
  '/lists/:id/members/:userId',
  validate(v.memberParam),
  asyncHandler(async (req, res) => {
    const out = await todo.removeMember(req.user, req.params.id, req.params.userId);
    audit(req, 'todo.list.unshare', req.params.id, { userId: req.params.userId });
    res.json(out);
  })
);
router.post(
  '/lists/:id/host',
  validate(v.member),
  asyncHandler(async (req, res) => {
    const out = await todo.transferHost(req.user, req.params.id, req.body);
    audit(req, 'todo.list.host', req.params.id, req.body);
    res.json(out);
  })
);
router.post('/lists/:id/items', validate(v.addItem), asyncHandler(async (req, res) => res.status(201).json({ item: await todo.addItem(req.user, req.params.id, req.body) })));

router.get('/items/:id', validate(idParam), asyncHandler(async (req, res) => res.json({ item: await todo.getItem(req.user, req.params.id) })));
router.patch('/items/:id', validate(v.updateItem), asyncHandler(async (req, res) => res.json({ item: await todo.updateItem(req.user, req.params.id, req.body) })));
router.post('/items/:id/move', validate(v.move), asyncHandler(async (req, res) => res.json({ item: await todo.moveItem(req.user, req.params.id, req.body) })));
router.post('/items/:id/tick', validate(idParam), asyncHandler(async (req, res) => res.json({ item: await todo.tick(req.user, req.params.id) })));
router.post('/items/:id/untick', validate(idParam), asyncHandler(async (req, res) => res.json({ item: await todo.untick(req.user, req.params.id) })));
router.post('/items/:id/verify', validate(idParam), asyncHandler(async (req, res) => res.json({ item: await todo.verify(req.user, req.params.id) })));
router.post('/items/:id/send-back', validate(v.sendBack), asyncHandler(async (req, res) => res.json({ item: await todo.sendBack(req.user, req.params.id, req.body) })));
router.post('/items/:id/remove', validate(idParam), asyncHandler(async (req, res) => res.json(await todo.removeItem(req.user, req.params.id))));
router.post('/items/:id/link', validate(v.link), asyncHandler(async (req, res) => res.json({ item: await todo.linkTicket(req.user, req.params.id, req.body) })));

module.exports = router;

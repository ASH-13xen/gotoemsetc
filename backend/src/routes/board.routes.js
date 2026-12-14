const { Router } = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const validate = require('../middlewares/validate.middleware');
const { requireFeature } = require('../middlewares/feature.middleware');
const board = require('../services/board.service');
const { bus } = require('../utils/liveBus');

// Work as the client tracks it (services/board.service.js): My work with
// Start and Done, the live team board, client progress, the day's report —
// and a stream that tells open screens when anything changed. Who may see
// and do what is decided in the service. Off with Task Management.
const router = Router();
router.use(requireFeature('TASK_MANAGEMENT'));

const id = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const idParam = { params: z.object({ id }) };
const month = z.string().regex(/^\d{4}-\d{2}$/, 'Choose a month').optional();
const v = {
  done: {
    ...idParam,
    body: z.object({
      link: z.string().trim().max(2000).optional(),
      date: z.coerce.date().optional(),
      note: z.string().trim().max(2000).optional(),
    }),
  },
  sendBack: { ...idParam, body: z.object({ note: z.string().trim().min(1, 'Say what needs changing').max(2000) }) },
  reassign: { ...idParam, body: z.object({ field: z.enum(['editor', 'designer', 'shooter', 'smm', 'contentManager', 'raisedFor', 'approver']), employeeId: id }) },
  clients: { query: z.object({ month }) },
  client: { ...idParam, query: z.object({ month }) },
  idle: { query: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a day').optional() }) },
};

router.get('/me', asyncHandler(async (req, res) => res.json(await board.mine(req.user))));
router.post('/pieces/:id/start', validate(idParam), asyncHandler(async (req, res) => res.json({ piece: await board.start(req.user, req.params.id) })));
router.post('/pieces/:id/done', validate(v.done), asyncHandler(async (req, res) => res.json({ piece: await board.done(req.user, req.params.id, req.body) })));
router.post('/pieces/:id/send-back', validate(v.sendBack), asyncHandler(async (req, res) => res.json({ piece: await board.sendBack(req.user, req.params.id, req.body) })));
router.post('/pieces/:id/reassign', validate(v.reassign), asyncHandler(async (req, res) => res.json({ piece: await board.reassign(req.user, req.params.id, req.body) })));
router.post('/pause', asyncHandler(async (req, res) => res.json(await board.pause(req.user))));
router.get('/people', asyncHandler(async (req, res) => res.json(await board.people(req.user))));
router.get('/idle', validate(v.idle), asyncHandler(async (req, res) => res.json(await board.idle(req.user, req.query))));
router.get('/clients', validate(v.clients), asyncHandler(async (req, res) => res.json(await board.clients(req.user, req.query))));
router.get('/clients/:id', validate(v.client), asyncHandler(async (req, res) => res.json(await board.client(req.user, req.params.id, req.query))));

// Server-sent events: "change" whenever a piece, a timer, a shoot or a scan
// changes (utils/liveBus.js) — a burst of changes is sent as one. The screen
// then fetches what it shows again. A comment line every 25 s keeps proxies
// from closing the connection.
router.get('/stream', (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 5000\n\n');
  const kinds = new Set();
  let timer = null;
  const send = () => {
    timer = null;
    res.write(`event: change\ndata: ${JSON.stringify([...kinds])}\n\n`);
    kinds.clear();
  };
  const onChange = (kind) => {
    kinds.add(kind);
    if (!timer) timer = setTimeout(send, 400);
  };
  bus.on('change', onChange);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => {
    bus.off('change', onChange);
    clearInterval(ping);
    if (timer) clearTimeout(timer);
  });
});

module.exports = router;

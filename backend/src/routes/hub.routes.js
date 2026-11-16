const { Router } = require('express');
const { z } = require('zod');
const asyncHandler = require('../utils/asyncHandler');
const validate = require('../middlewares/validate.middleware');
const { requireFeature } = require('../middlewares/feature.middleware');
const { TICKET_QUADRANT, MEETING_TYPE, HUB_ITEM_OWNER, HUB_ITEM_KIND, HUB_REQUEST_VIA } = require('../config/constants');
const clients = require('../services/hub/clients');
const meetings = require('../services/hub/meetings');
const requests = require('../services/hub/requests');
const reports = require('../services/hub/reports');
const calendar = require('../services/hub/calendar');
const portal = require('../services/hub/portal');
const approvals = require('../services/hub/approvals');
const vault = require('../services/hub/vault');
const onboarding = require('../services/hub/onboarding');
const handover = require('../services/hub/handover');
const upload = require('../middlewares/multer.middleware');
const { HUB_VAULT_PLATFORMS, HUB_VAULT_CATEGORIES } = require('../config/constants');

// The CMS (services/hub): client files, meetings and MOMs, client requests,
// TAT. Who sees which client — their team's, or every client for the CEO,
// admin and the Team Lead — is decided in services/hub/access.js; a client
// someone may not see is "not found".
const router = Router();
router.use(requireFeature('CMS'));

const id = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const idParam = { params: z.object({ id }) };
const text = (max, msg) => z.string().trim().min(1, msg).max(max);
const opt = (max) => z.string().trim().max(max).optional();
const contentType = z.enum(['reels', 'posts', 'stories', 'festiveStories']).nullable().optional();

// A MOM point or a request's ticket.
const ticketBits = {
  kind: z.enum(Object.values(HUB_ITEM_KIND)).optional(),
  contentType,
  assignee: id.nullable().optional(),
  ticketId: id.nullable().optional(),
  dueAt: z.coerce.date().nullable().optional(),
  quadrant: z.enum(Object.values(TICKET_QUADRANT)).nullable().optional(),
};
const point = z.object({
  text: text(300, 'Every point needs what it is'),
  owner: z.enum(Object.values(HUB_ITEM_OWNER)),
  clientOwner: opt(120),
  ...ticketBits,
});
const meetingBody = {
  title: opt(160),
  scheduledAt: z.coerce.date(),
  durationMin: z.number().int().min(15).max(480).optional(),
  meetingType: z.enum(Object.values(MEETING_TYPE)),
  location: opt(300),
  meetingLink: opt(500),
  participants: z.array(id).max(30).optional(),
  clientAttendees: z.array(z.string().trim().max(120)).max(30).optional(),
};
const contact = z.object({
  _id: id.optional(),
  name: z.string().trim().max(120),
  role: opt(120),
  email: z.string().trim().max(200).optional(),
  phone: opt(40),
  isPrimary: z.boolean().optional(),
});

const v = {
  list: { query: z.object({ q: opt(100) }) },
  update: {
    ...idParam,
    body: z.object({
      brandName: opt(160),
      instagramHandle: opt(100),
      website: opt(300),
      aboutBrand: opt(20000),
      aboutClient: opt(20000),
      expectations: opt(20000),
      contacts: z.array(contact).max(40).optional(),
      pointOfContact: id.nullable().optional(),
      orgTeam: id.nullable().optional(),
    }),
  },
  schedule: { ...idParam, body: z.object(meetingBody) },
  reschedule: { ...idParam, body: z.object({ ...meetingBody, scheduledAt: z.coerce.date().optional(), meetingType: z.enum(Object.values(MEETING_TYPE)).optional() }) },
  cancel: { ...idParam, body: z.object({ reason: opt(500) }) },
  mom: {
    ...idParam,
    body: z.object({
      summary: opt(20000),
      decisions: z.array(z.string().trim().max(500)).max(50).optional(),
      ourPresent: z.array(id).max(30).optional(),
      clientPresent: z.array(z.string().trim().max(120)).max(30).optional(),
      carried: z.array(z.object({ item: id, note: opt(500), done: z.boolean().optional() })).max(200).optional(),
      items: z.array(point).max(50).optional(),
    }),
  },
  addItems: { ...idParam, body: z.object({ items: z.array(point).min(1).max(50) }) },
  updateItem: {
    ...idParam,
    body: z.object({ text: opt(300), clientOwner: opt(120), dueAt: z.coerce.date().nullable().optional(), done: z.boolean().optional(), note: opt(500) }),
  },
  remove: { ...idParam, body: z.object({ reason: text(500, 'Say why') }) },
  itemTicket: { ...idParam, body: z.object(ticketBits) },
  points: { query: z.object({ clientId: id.optional(), owner: z.enum(Object.values(HUB_ITEM_OWNER)).optional(), state: z.enum(['open', 'done', 'dropped', 'all']).optional() }) },
  requests: { query: z.object({ clientId: id.optional(), state: z.enum(['open', 'done', 'dropped', 'all']).optional() }) },
  logRequest: {
    ...idParam,
    body: z.object({
      text: text(300, 'Write what they asked for'),
      details: opt(5000),
      via: z.enum(Object.values(HUB_REQUEST_VIA)).optional(),
      requestedBy: opt(120),
      receivedAt: z.coerce.date().optional(),
      ...ticketBits,
    }),
  },
  tat: { query: z.object({ clientId: id.optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional() }) },
  calendar: { query: z.object({ from: z.coerce.date(), to: z.coerce.date(), clientId: id.optional(), teamId: id.optional() }) },
  today: { query: z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), clientId: id.optional(), teamId: id.optional() }) },
  postDate: { ...idParam, body: z.object({ at: z.coerce.date().nullable(), moveDue: z.boolean().optional() }) },
  postSheet: {
    ...idParam,
    body: z.object({
      caption: opt(2200),
      hashtags: opt(2000),
      audio: opt(300),
      collabs: opt(500),
      tags: opt(1000),
      location: opt(200),
      platforms: z.array(z.enum(['instagram', 'facebook'])).max(4).optional(),
      coverUrl: opt(1000),
      mediaUrl: opt(1000),
      firstComment: opt(2200),
      notes: opt(2000),
    }),
  },
};
const audit = (req, action, resourceType, resourceId, metadata) => {
  req.auditContext = { action, resourceType, resourceId: String(resourceId), metadata };
};

// Clients
router.get('/clients', validate(v.list), asyncHandler(async (req, res) => res.json(await clients.list(req.user, req.query))));
router.get('/clients/:id', validate(idParam), asyncHandler(async (req, res) => res.json(await clients.file(req.user, req.params.id))));
router.patch(
  '/clients/:id',
  validate(v.update),
  asyncHandler(async (req, res) => {
    const out = await clients.update(req.user, req.params.id, req.body);
    audit(req, 'hub.client.update', 'TaskClient', req.params.id, { fields: Object.keys(req.body) });
    res.json(out);
  })
);
router.get('/clients/:id/options', validate(idParam), asyncHandler(async (req, res) => res.json(await clients.options(req.user, req.params.id))));
router.get('/clients/:id/work', validate(idParam), asyncHandler(async (req, res) => res.json(await reports.work(req.user, req.params.id))));
router.get('/clients/:id/shoots', validate(idParam), asyncHandler(async (req, res) => res.json(await reports.shoots(req.user, req.params.id))));
router.get('/clients/:id/timeline', validate(idParam), asyncHandler(async (req, res) => res.json(await reports.timeline(req.user, req.params.id))));

// Meetings and MOMs
router.get('/clients/:id/meetings', validate(idParam), asyncHandler(async (req, res) => res.json(await meetings.list(req.user, req.params.id))));
router.post(
  '/clients/:id/meetings',
  validate(v.schedule),
  asyncHandler(async (req, res) => {
    const out = await meetings.schedule(req.user, req.params.id, req.body);
    audit(req, 'hub.meeting.schedule', 'Meeting', out.meeting._id, { client: req.params.id });
    res.status(201).json(out);
  })
);
router.get('/meetings/:id', validate(idParam), asyncHandler(async (req, res) => res.json(await meetings.get(req.user, req.params.id))));
router.patch('/meetings/:id', validate(v.reschedule), asyncHandler(async (req, res) => res.json(await meetings.update(req.user, req.params.id, req.body))));
router.post('/meetings/:id/cancel', validate(v.cancel), asyncHandler(async (req, res) => res.json(await meetings.cancel(req.user, req.params.id, req.body.reason || ''))));
router.get('/meetings/:id/carry', validate(idParam), asyncHandler(async (req, res) => res.json(await meetings.carryForward(req.user, req.params.id))));
router.put(
  '/meetings/:id/mom',
  validate(v.mom),
  asyncHandler(async (req, res) => {
    const out = await meetings.writeMom(req.user, req.params.id, req.body);
    audit(req, 'hub.mom.write', 'Meeting', req.params.id, { points: (req.body.items || []).length });
    res.json(out);
  })
);
router.post('/meetings/:id/points', validate(v.addItems), asyncHandler(async (req, res) => res.json(await meetings.addItems(req.user, req.params.id, req.body.items))));

// MOM points
router.get('/points', validate(v.points), asyncHandler(async (req, res) => res.json(await meetings.points(req.user, req.query))));
router.patch('/points/:id', validate(v.updateItem), asyncHandler(async (req, res) => res.json(await meetings.updateItem(req.user, req.params.id, req.body))));
router.post('/points/:id/remove', validate(v.remove), asyncHandler(async (req, res) => res.json(await meetings.removeItem(req.user, req.params.id, req.body.reason))));
router.post('/points/:id/ticket', validate(v.itemTicket), asyncHandler(async (req, res) => res.json(await meetings.makeItemTicket(req.user, req.params.id, req.body))));

// Client requests
router.get('/requests', validate(v.requests), asyncHandler(async (req, res) => res.json(await requests.list(req.user, req.query))));
router.post(
  '/clients/:id/requests',
  validate(v.logRequest),
  asyncHandler(async (req, res) => {
    const out = await requests.log(req.user, req.params.id, req.body);
    audit(req, 'hub.request.log', 'ClientRequest', out.request._id, { client: req.params.id });
    res.status(201).json(out);
  })
);
router.post('/requests/:id/remove', validate(v.remove), asyncHandler(async (req, res) => res.json(await requests.remove(req.user, req.params.id, req.body.reason))));
router.post('/requests/:id/ticket', validate(v.itemTicket), asyncHandler(async (req, res) => res.json(await requests.makeTicket(req.user, req.params.id, req.body))));

// A client's portal: its address and login (CEO, admin, Team Lead), its look, view as client
const hex = z.string().regex(/^#[0-9a-f]{6}$/i).optional();
const themeBody = z.object({
  colors: z.object({ brand: hex, accent: hex, background: hex, surface: hex, text: hex }).partial().optional(),
  fonts: z.object({ heading: z.string().max(40).optional(), body: z.string().max(40).optional() }).optional(),
  radius: z.string().max(20).optional(),
  layout: z.string().max(20).optional(),
  heroUrl: z.string().trim().max(1000).optional(),
  logoUrl: z.string().trim().max(1000).optional(),
  greeting: z.string().trim().max(120).optional(),
});
const password = z.string().min(1).max(200);
router.get('/clients/:id/portal', validate(idParam), asyncHandler(async (req, res) => res.json(await portal.get(req.user, req.params.id))));
router.post(
  '/clients/:id/portal',
  validate({ ...idParam, body: z.object({ slug: z.string().trim().max(60), password }) }),
  asyncHandler(async (req, res) => {
    const out = await portal.create(req.user, req.params.id, req.body);
    audit(req, 'hub.portal.create', 'TaskClient', req.params.id, { slug: out.portal.slug });
    res.status(201).json(out);
  })
);
router.patch('/clients/:id/portal', validate({ ...idParam, body: z.object({ slug: z.string().trim().max(60).optional(), active: z.boolean().optional() }) }), asyncHandler(async (req, res) => res.json(await portal.update(req.user, req.params.id, req.body))));
router.post(
  '/clients/:id/portal/password',
  validate({ ...idParam, body: z.object({ password }) }),
  asyncHandler(async (req, res) => {
    const out = await portal.setPassword(req.user, req.params.id, req.body);
    audit(req, 'hub.portal.password', 'TaskClient', req.params.id, {});
    res.json(out);
  })
);
router.post('/clients/:id/portal/signout', validate(idParam), asyncHandler(async (req, res) => res.json(await portal.signOutAll(req.user, req.params.id))));
router.put('/clients/:id/portal/theme', validate({ ...idParam, body: themeBody }), asyncHandler(async (req, res) => res.json(await portal.saveDraft(req.user, req.params.id, req.body))));
router.post('/clients/:id/portal/theme/publish', validate(idParam), asyncHandler(async (req, res) => res.json(await portal.publish(req.user, req.params.id))));
router.post('/clients/:id/portal/theme/restore', validate({ ...idParam, body: z.object({ index: z.number().int().min(0).max(19) }) }), asyncHandler(async (req, res) => res.json(await portal.restore(req.user, req.params.id, req.body.index))));
router.post('/clients/:id/portal/view', validate({ ...idParam, body: z.object({ draft: z.boolean().optional() }) }), asyncHandler(async (req, res) => res.json(await portal.viewAs(req.user, req.params.id, req.body))));

// TAT
router.get('/tat', validate(v.tat), asyncHandler(async (req, res) => res.json(await reports.tat(req.user, req.query))));

// The content calendar and what goes out with each post (services/hub/calendar.js)
router.get('/calendar', validate(v.calendar), asyncHandler(async (req, res) => res.json(await calendar.calendar(req.user, req.query))));
router.get('/today', validate(v.today), asyncHandler(async (req, res) => res.json(await calendar.today(req.user, req.query))));
router.get('/posts/:id', validate(idParam), asyncHandler(async (req, res) => res.json(await calendar.one(req.user, req.params.id))));
router.patch(
  '/posts/:id/date',
  validate(v.postDate),
  asyncHandler(async (req, res) => {
    const out = await calendar.setDate(req.user, req.params.id, req.body);
    audit(req, 'hub.post.date', 'Ticket', req.params.id, { at: req.body.at, dueMoved: out.dueMoved });
    res.json(out);
  })
);
router.patch('/posts/:id', validate(v.postSheet), asyncHandler(async (req, res) => res.json(await calendar.updateSheet(req.user, req.params.id, req.body))));

// ---- client approvals
router.get('/approvals', validate({ query: z.object({ clientId: id.optional(), teamId: id.optional() }) }), asyncHandler(async (req, res) => res.json(await approvals.list(req.user, req.query))));
router.post(
  '/approvals/:id/send',
  validate({ ...idParam, body: z.object({ link: z.string().trim().url('Paste the link (it starts with https://)').max(2000), note: opt(2000) }) }),
  asyncHandler(async (req, res) => res.json(await approvals.send(req.user, req.params.id, req.body)))
);
// ---- the vault: admin and the CEO (services/hub/vault.js). Every reveal is audited.
const vaultAudit = (req, action, resourceId, metadata) => {
  req.auditContext = { action, resourceType: 'ClientVault', resourceId: String(resourceId), metadata };
};
const vaultLogin = z.object({
  label: opt(120),
  platform: z.enum(HUB_VAULT_PLATFORMS).nullable().optional(),
  username: opt(200),
  password: z.string().max(500).optional(),
  url: opt(500),
  codesGoTo: opt(200),
  notes: opt(2000),
});
const vaultDoc = z.object({ label: opt(120), category: z.enum(HUB_VAULT_CATEGORIES).nullable().optional(), link: opt(1000), notes: opt(2000) });
// A file's download: never cached, never guessed at by the browser.
const sendFile = (res, { data, fileName, mimeType }) => {
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Content-Disposition', `attachment; filename="${String(fileName).replace(/[^\w.-]+/g, '-')}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(data);
};
router.get('/clients/:id/vault', validate(idParam), asyncHandler(async (req, res) => res.json(await vault.list(req.user, req.params.id))));
router.post(
  '/clients/:id/vault/logins',
  validate({ ...idParam, body: vaultLogin }),
  asyncHandler(async (req, res) => {
    const out = await vault.add(req.user, req.params.id, 'login', req.body);
    vaultAudit(req, 'clientVault.add', out.item._id, { kind: 'login', label: out.item.label });
    res.status(201).json(out);
  })
);
router.post(
  '/clients/:id/vault/documents',
  upload.single('file'),
  validate({ ...idParam, body: vaultDoc }),
  asyncHandler(async (req, res) => {
    const out = await vault.add(req.user, req.params.id, 'document', req.body, req.file || null);
    vaultAudit(req, 'clientVault.add', out.item._id, { kind: 'document', label: out.item.label });
    res.status(201).json(out);
  })
);
router.patch(
  '/vault/:id',
  validate({ ...idParam, body: vaultLogin.merge(vaultDoc) }),
  asyncHandler(async (req, res) => {
    const out = await vault.update(req.user, req.params.id, req.body);
    vaultAudit(req, 'clientVault.update', req.params.id, { passwordChanged: Boolean(req.body.password) });
    res.json(out);
  })
);
router.post(
  '/vault/:id/reveal',
  validate(idParam),
  asyncHandler(async (req, res) => {
    const out = await vault.reveal(req.user, req.params.id);
    vaultAudit(req, 'clientVault.reveal', req.params.id);
    res.setHeader('Cache-Control', 'no-store');
    res.json(out);
  })
);
router.get(
  '/vault/:id/file',
  validate(idParam),
  asyncHandler(async (req, res) => {
    const f = await vault.file(req.user, req.params.id);
    vaultAudit(req, 'clientVault.file', req.params.id);
    sendFile(res, f);
  })
);
router.post(
  '/vault/:id/restore',
  validate(idParam),
  asyncHandler(async (req, res) => {
    const out = await vault.restore(req.user, req.params.id);
    vaultAudit(req, 'clientVault.restore', req.params.id);
    res.json(out);
  })
);
// The vault's key: whether it is locked, the recovery code (shown once), unlocking.
router.get('/vault-key', asyncHandler(async (req, res) => res.json(await vault.keyStatus(req.user))));
router.post(
  '/vault-key/recovery-code',
  asyncHandler(async (req, res) => {
    const out = await vault.makeRecoveryCode(req.user);
    vaultAudit(req, 'clientVault.recoveryCode', 'client-vault');
    res.setHeader('Cache-Control', 'no-store');
    res.json(out);
  })
);
router.post(
  '/vault-key/unlock',
  validate({ body: z.object({ code: z.string().trim().min(8, 'Type the recovery code').max(80) }) }),
  asyncHandler(async (req, res) => {
    const out = await vault.unlock(req.user, req.body.code);
    vaultAudit(req, 'clientVault.unlock', 'client-vault');
    res.json(out);
  })
);
router.post(
  '/vault/:id/remove',
  validate(idParam),
  asyncHandler(async (req, res) => {
    const out = await vault.remove(req.user, req.params.id);
    vaultAudit(req, 'clientVault.remove', req.params.id);
    res.json(out);
  })
);

// ---- onboarding (services/hub/onboarding.js)
router.get('/clients/:id/onboarding', validate(idParam), asyncHandler(async (req, res) => res.json(await onboarding.get(req.user, req.params.id))));
router.post('/clients/:id/onboarding', validate(idParam), asyncHandler(async (req, res) => res.json(await onboarding.start(req.user, req.params.id))));
router.post(
  '/clients/:id/onboarding/items',
  validate({ ...idParam, body: z.object({ text: text(200, 'Write the step'), who: z.enum(['us', 'client']).optional() }) }),
  asyncHandler(async (req, res) => res.json(await onboarding.addItem(req.user, req.params.id, req.body)))
);
router.patch(
  '/clients/:id/onboarding/items/:itemId',
  validate({ params: z.object({ id, itemId: id }), body: z.object({ done: z.boolean().optional(), note: opt(500), skipped: z.boolean().optional() }) }),
  asyncHandler(async (req, res) => res.json(await onboarding.update(req.user, req.params.id, req.params.itemId, req.body)))
);

// ---- handover (services/hub/handover.js)
router.get('/clients/:id/handover', validate(idParam), asyncHandler(async (req, res) => res.json(await handover.sheet(req.user, req.params.id))));
router.post(
  '/clients/:id/handover',
  validate({ ...idParam, body: z.object({ to: id, note: opt(4000) }) }),
  asyncHandler(async (req, res) => res.json(await handover.handOver(req.user, req.params.id, req.body)))
);
router.post('/clients/:id/handover/read', validate(idParam), asyncHandler(async (req, res) => res.json(await handover.markRead(req.user, req.params.id))));

router.post(
  '/approvals/:id/record',
  validate({ ...idParam, body: z.object({ approved: z.boolean(), note: opt(2000), how: z.enum(approvals.HOW).optional() }) }),
  asyncHandler(async (req, res) => res.json(await approvals.record(req.user, req.params.id, req.body)))
);

module.exports = router;

const { Router } = require('express');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const asyncHandler = require('../utils/asyncHandler');
const validate = require('../middlewares/validate.middleware');
const { requireFeature } = require('../middlewares/feature.middleware');
const auth = require('../services/portal/auth');
const data = require('../services/portal/data');

// The client portal's API (services/portal) — each client on its own address
// (countryrolls.gotofriend.in), signed in with its own shared login. Mounted
// above the staff sign-in (routes/index.js): its own tokens (auth.require),
// and every route only ever sees the signed-in client's own things. A staff
// "view as client" token can look but change nothing (auth.writable).
const router = Router();
router.use(requireFeature('CMS'));

const id = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const idParam = { params: z.object({ id }) };
const name = z.string().trim().min(1, 'Say who you are').max(80);

const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false, message: { message: 'Too many tries — wait a few minutes' } });

// Before signing in
router.get('/look/:slug', validate({ params: z.object({ slug: z.string().trim().min(1).max(60) }) }), asyncHandler(async (req, res) => res.json(await data.publicLook(req.params.slug))));
router.post(
  '/auth/login',
  loginLimiter,
  validate({ body: z.object({ slug: z.string().trim().min(1).max(60), password: z.string().min(1).max(200) }) }),
  asyncHandler(async (req, res) => res.json(await auth.login({ ...req.body, ip: req.ip, agent: req.headers['user-agent'] || '' })))
);

// Signed in
router.use(auth.require);
router.get('/me', asyncHandler(async (req, res) => res.json(await data.me(req.portal))));
router.get('/home', asyncHandler(async (req, res) => res.json(await data.home(req.portal))));
router.get('/calendar', validate({ query: z.object({ from: z.coerce.date(), to: z.coerce.date() }) }), asyncHandler(async (req, res) => res.json(await data.calendar(req.portal, req.query))));
router.get('/work', asyncHandler(async (req, res) => res.json(await data.work(req.portal))));
router.get('/shoots', asyncHandler(async (req, res) => res.json(await data.shoots(req.portal))));
router.get('/meetings', asyncHandler(async (req, res) => res.json(await data.meetings(req.portal))));
router.get('/points', asyncHandler(async (req, res) => res.json(await data.points(req.portal))));
router.get('/requests', asyncHandler(async (req, res) => res.json(await data.requests(req.portal))));
router.get('/invoices', asyncHandler(async (req, res) => res.json(await data.invoices(req.portal))));
router.get('/approvals', asyncHandler(async (req, res) => res.json(await data.approvals(req.portal))));
router.get(
  '/invoices/:id/pdf',
  validate(idParam),
  asyncHandler(async (req, res) => {
    const { pdf, invoiceNumber } = await data.invoicePdf(req.portal, req.params.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${String(invoiceNumber).replace(/[^\w.-]+/g, '-')}.pdf"`);
    res.send(pdf);
  })
);

// What the client does — never from a staff "view as client"
router.post(
  '/meetings/:id/ack',
  auth.writable,
  validate({ ...idParam, body: z.object({ agreed: z.boolean(), note: z.string().trim().max(2000).optional(), name }) }),
  asyncHandler(async (req, res) => res.json(await data.ackMom(req.portal, req.params.id, req.body)))
);
// ---- their vault: logins and documents (services/hub/vault.js). Revealing a
// password or opening a file is never from a staff preview, and is noted.
const { HUB_VAULT_PLATFORMS, HUB_VAULT_CATEGORIES } = require('../config/constants');
const upload = require('../middlewares/multer.middleware');
const vault = require('../services/hub/vault');
const vText = (max) => z.string().trim().max(max).optional();
const vaultLogin = z.object({ label: vText(120), platform: z.enum(HUB_VAULT_PLATFORMS).nullable().optional(), username: vText(200), password: z.string().max(500).optional(), url: vText(500), codesGoTo: vText(200), notes: vText(2000) });
const vaultDoc = z.object({ label: vText(120), category: z.enum(HUB_VAULT_CATEGORIES).nullable().optional(), link: vText(1000), notes: vText(2000) });
const whoBody = z.object({ name });
router.get('/vault', asyncHandler(async (req, res) => res.json(await vault.portal.list(req.portal.client))));
router.post(
  '/vault/logins',
  auth.writable,
  validate({ body: vaultLogin.extend({ name }) }),
  asyncHandler(async (req, res) => res.status(201).json(await data.vaultAdd(req.portal, 'login', req.body, null, req.body.name.trim())))
);
router.post(
  '/vault/documents',
  auth.writable,
  upload.single('file'),
  validate({ body: vaultDoc.extend({ name }) }),
  asyncHandler(async (req, res) => res.status(201).json(await data.vaultAdd(req.portal, 'document', req.body, req.file || null, req.body.name.trim())))
);
router.patch(
  '/vault/:id',
  auth.writable,
  validate({ ...idParam, body: vaultLogin.merge(vaultDoc).extend({ name }) }),
  asyncHandler(async (req, res) => res.json(await data.vaultUpdate(req.portal, req.params.id, req.body, req.body.name.trim())))
);
router.post(
  '/vault/:id/reveal',
  auth.writable,
  validate({ ...idParam, body: whoBody }),
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(await vault.portal.reveal(req.portal.client, req.params.id, req.body.name.trim()));
  })
);
router.post(
  '/vault/:id/file',
  auth.writable,
  validate({ ...idParam, body: whoBody }),
  asyncHandler(async (req, res) => {
    const f = await vault.portal.file(req.portal.client, req.params.id, req.body.name.trim());
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${String(f.fileName).replace(/[^\w.-]+/g, '-')}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(f.data);
  })
);
router.post(
  '/vault/:id/remove',
  auth.writable,
  validate({ ...idParam, body: whoBody }),
  asyncHandler(async (req, res) => res.json(await data.vaultRemove(req.portal, req.params.id, req.body.name.trim())))
);

// ---- getting started: their onboarding steps (services/hub/onboarding.js)
router.post(
  '/getting-started/:id',
  auth.writable,
  validate({ ...idParam, body: z.object({ done: z.boolean().optional(), name }) }),
  asyncHandler(async (req, res) => res.json(await require('../services/hub/onboarding').tickByClient(req.portal.client, req.params.id, { done: req.body.done ?? true, name: req.body.name.trim() })))
);

router.post(
  '/approvals/:id',
  auth.writable,
  validate({ ...idParam, body: z.object({ approved: z.boolean(), note: z.string().trim().max(2000).optional(), name }) }),
  asyncHandler(async (req, res) => res.json(await data.decide(req.portal, req.params.id, req.body)))
);
router.post(
  '/points/:id/done',
  auth.writable,
  validate({ ...idParam, body: z.object({ done: z.boolean().optional(), note: z.string().trim().max(500).optional(), name }) }),
  asyncHandler(async (req, res) => res.json(await data.setPointDone(req.portal, req.params.id, req.body)))
);
router.post(
  '/requests',
  auth.writable,
  validate({ body: z.object({ text: z.string().trim().min(1, 'Write what you need').max(300), details: z.string().trim().max(5000).optional(), name }) }),
  asyncHandler(async (req, res) => res.status(201).json(await data.ask(req.portal, req.body)))
);
router.post(
  '/auth/password',
  auth.writable,
  validate({ body: z.object({ current: z.string().min(1).max(200), next: z.string().min(1).max(200) }) }),
  asyncHandler(async (req, res) => res.json(await auth.changePassword(req.portal.id, req.body)))
);

module.exports = router;

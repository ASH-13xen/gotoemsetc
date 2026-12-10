const fs = require('node:fs/promises');
const path = require('node:path');

const env = require('../config/env');
const ApiError = require('../utils/ApiError');
const employeeRepository = require('../repositories/employee.repository');
const documentTemplateRepository = require('../repositories/documentTemplate.repository');
const generatedDocumentRepository = require('../repositories/generatedDocument.repository');
const { buildMergeData } = require('./mergeData.service');
const { renderDocx } = require('./docxRender.service');
const { fillTemplate, renderPdfFromHtml } = require('./htmlRender.service');
const activityService = require('./activity.service');

const DOCX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PDF_CONTENT_TYPE = 'application/pdf';

// Generated files are stored as Buffers directly on the GeneratedDocument
// record (see models/GeneratedDocument.js) rather than Cloudinary or local
// disk — Cloudinary blocks unauthenticated delivery of raw/PDF files by
// account-level default, and Render's free-tier disk doesn't survive a
// redeploy. Mongo already persists everything else in this app.
async function generateDocx(employee, template, mergeData) {
  const templateBuffer = await fs.readFile(path.join(env.templatesDir, template.docxFilePath));
  const docxBuffer = renderDocx(templateBuffer, mergeData);

  return {
    docx: { data: docxBuffer, contentType: DOCX_CONTENT_TYPE, filename: `${template.key}.docx` },
  };
}

async function generateHtmlPdf(employee, template, mergeData) {
  const templateHtml = await fs.readFile(
    path.join(env.templatesHtmlDir, template.htmlFilePath),
    'utf8'
  );
  // The company's signature (the CEO's or HR's, as the template names) is
  // placed now, when it's on file; the exact HTML is kept so the employee can
  // sign this same document online later (esign.service.js).
  const { html: filledHtml } = await require('./esign.service').withCompanySignatures(fillTemplate(templateHtml, mergeData));
  const pdfBuffer = await renderPdfFromHtml(filledHtml, env.templatesHtmlDir);

  return {
    pdf: { data: pdfBuffer, contentType: PDF_CONTENT_TYPE, filename: `${template.key}.pdf` },
    html: filledHtml,
  };
}

// A template with an HTML layout on file is made from it — a PDF the company
// signs and the employee can e-sign — even where its record still says Word
// (the appointment letter's did). Word is only for templates without one.
async function hasHtmlLayout(template) {
  if (template.templateType === 'html') return true;
  if (!template.htmlFilePath) return false;
  try {
    await fs.access(path.join(env.templatesHtmlDir, template.htmlFilePath));
    return true;
  } catch {
    return false;
  }
}

const fromRecord = (template, test) =>
  (template.fields || []).some((f) => f.source !== 'manual' && f.source !== 'computed' && test(f.mapsTo || f.key));

// The phone (or other device) they hold now, from HR Work → Devices — for the
// hardware form's device fields, which used to come from the profile's old
// inventory fields. Their newest handover first; a phone before anything else.
async function heldDeviceInventory(employeeId) {
  const DeviceAssignment = require('../models/DeviceAssignment');
  // Populated below — loaded here so this never depends on what else is loaded.
  require('../models/Device');
  require('../models/DeviceCheck');
  const held = await DeviceAssignment.find({ employee: employeeId, status: 'active' })
    .sort({ assignedAt: -1 })
    .populate('device', 'code kind brand model color imei1 serialNumber simProvider simNumber')
    .populate('handoverCheck', 'parts')
    .lean();
  const a = held.find((x) => x.device?.kind === 'phone') || held.find((x) => x.device);
  if (!a) return null;
  const d = a.device;
  const parts = a.handoverCheck?.parts || {};
  const fitted = (key) => parts[key] != null && parts[key] !== 'missing';
  const given = (re) => (a.accessories || []).some((x) => re.test(x.label || '') && (x.qty ?? 1) > (x.returnedQty ?? 0));
  return {
    deviceName: [[d.brand, d.model].filter(Boolean).join(' '), d.code ? `(${d.code})` : ''].filter(Boolean).join(' '),
    imeiOrSerialNumber: d.imei1 || d.serialNumber || '',
    deviceColor: d.color || '',
    simProvider: d.simProvider || '',
    simPhoneNumber: d.simNumber || '',
    screenGuard: fitted('screenGuard') || given(/screen\s*guard|tempered|protector/i),
    backCover: fitted('backCover') || given(/cover|case/i),
    powerAdapter: given(/charger|adapter/i),
    cable: given(/cable|cord/i),
  };
}

const titleCase = (s) => String(s || '').toLowerCase().replace(/(^|[\s.'-])(\p{L})/gu, (_m, sep, c) => sep + c.toUpperCase());

// Who they report to, from the Organisation chart: a team member's team head,
// otherwise the nearest box above theirs with someone in it. With nobody above
// (only vacant boxes), the old free-text value, else the vacant box's title
// ("the CTO").
async function reportingManagerFromChart(employee) {
  const OrgNode = require('../models/OrgNode');
  const Employee = require('../models/Employee');
  const nodes = await OrgNode.find({}).select('title kind parent assignees isTeamHead').lean();
  const byId = new Map(nodes.map((n) => [String(n._id), n]));
  const me = String(employee._id);
  const mine = nodes.filter((n) => n.kind !== 'team' && (n.assignees || []).some((x) => String(x) === me));
  if (!mine.length) return employee.reportingManager || '';
  const norm = (s) => String(s || '').trim().toUpperCase();
  const own = mine.find((n) => norm(n.title) === norm(employee.designation)) || mine[0];
  const others = (n) => (n.assignees || []).map(String).filter((x) => x !== me);
  const namesOf = async (ids) => {
    const people = await Employee.find({ _id: { $in: ids } }).select('firstName lastName').lean();
    return people.map((p) => titleCase(`${p.firstName} ${p.lastName || ''}`.trim())).join(' and ');
  };
  let vacant = '';
  let node = own;
  for (let guard = 0; guard < 50; guard += 1) {
    const parent = node.parent ? byId.get(String(node.parent)) : null;
    if (!parent) break;
    if (parent.kind === 'team') {
      if (!(node === own && own.isTeamHead)) {
        const ids = nodes.filter((n) => String(n.parent) === String(parent._id) && n.isTeamHead).flatMap(others);
        if (ids.length) return namesOf(ids);
      }
    } else {
      const ids = others(parent);
      if (ids.length) return namesOf(ids);
      if (!vacant && parent.parent) vacant = parent.title;
    }
    node = parent;
  }
  return employee.reportingManager || (vacant ? `the ${vacant}` : '');
}

// The record as the template reads it, with what now lives elsewhere filled in.
async function subjectFor(employee, template) {
  const needsDevice = fromRecord(template, (p) => p.startsWith('inventory.'));
  const needsManager = fromRecord(template, (p) => p === 'reportingManager');
  const needsAllDevices = (template.loops || []).some((l) => l.key === 'heldDevices');
  if (!needsDevice && !needsManager && !needsAllDevices) return employee;
  const subject = typeof employee.toObject === 'function' ? employee.toObject() : { ...employee };
  if (needsDevice) {
    const inventory = await heldDeviceInventory(subject._id);
    if (inventory) subject.inventory = inventory;
  }
  if (needsManager) subject.reportingManager = await reportingManagerFromChart(subject);
  // Every device they hold now (the Temporary Hardware Consent Form) — from HR Work → Devices.
  if (needsAllDevices) {
    // eslint-disable-next-line global-require
    subject.heldDevices = await require('./device.service').heldDevicesForForm(subject._id);
    if (!subject.heldDevices.length) {
      throw ApiError.badRequest(
        `${`${subject.firstName} ${subject.lastName || ''}`.trim()} holds no devices in HR Work → Devices. Hand the devices over to them there first, then make this form.`
      );
    }
  }
  return subject;
}

async function generateOne(employee, template, overrides) {
  const subject = await subjectFor(employee, template);
  const mergeData = buildMergeData(template, subject, overrides);

  const fileFields = (await hasHtmlLayout(template))
    ? await generateHtmlPdf(subject, template, mergeData)
    : await generateDocx(subject, template, mergeData);

  return generatedDocumentRepository.create({
    employee: employee._id,
    template: template._id,
    templateVersion: template.version,
    mergeDataSnapshot: mergeData,
    ...fileFields,
    status: 'completed',
  });
}

// Generates one document per requested template. Each template succeeds or
// fails independently — one bad template (missing field, broken tag) doesn't
// block the others from being generated.
// The full & final settlement can only be made once both offboarding boxes
// are ticked — the person is out of the groups and Go-To Reels, and their
// company mail is deactivated.
async function assertCanGenerateFnf(employee) {
  const missing = [];
  if (!employee.removedFromGroupsAndReels) missing.push('"Removed from groups + Go-To Reels"');
  if (!employee.mailDeactivated) missing.push('"Mail deactivated"');
  if (missing.length) {
    throw ApiError.badRequest(
      `Tick ${missing.join(' and ')} in their offboarding details before generating the full & final settlement`
    );
  }
  // Every company device has to be back first — returned, or marked lost
  // (HR Work → Devices); a lost one's recovery still comes off the settlement.
  const DeviceAssignment = require('../models/DeviceAssignment');
  const held = await DeviceAssignment.find({ employee: employee._id, status: 'active' }).populate('device', 'code brand model').lean();
  if (held.length) {
    const names = held.map((a) => (a.device ? [a.device.code, a.device.brand, a.device.model].filter(Boolean).join(' ') : 'a device')).join(', ');
    throw ApiError.badRequest(
      `${employee.firstName} still has ${held.length === 1 ? 'a company device' : `${held.length} company devices`} (${names}) — take ${held.length === 1 ? 'it' : 'them'} back, or mark ${held.length === 1 ? 'it' : 'them'} lost, in HR Work → Devices before generating the full & final settlement`
    );
  }
}

async function generateForEmployee(employeeId, templateIds, overrides = {}) {
  const employee = await employeeRepository.findById(employeeId);
  if (!employee) throw ApiError.notFound('Employee not found');

  const requested = await Promise.all(templateIds.map((id) => documentTemplateRepository.findById(id)));
  if (requested.some((t) => t?.key === 'fnf-settlement')) await assertCanGenerateFnf(employee);

  const results = [];

  for (const templateId of templateIds) {
    const template = await documentTemplateRepository.findById(templateId);
    if (!template) {
      results.push({ templateId, status: 'failed', error: 'Template not found' });
      continue;
    }

    try {
      const document = await generateOne(employee, template, overrides);
      await activityService.log(employee._id, 'DOCUMENT_GENERATED', { templateKey: template.key });
      // Finance section — an FnF settlement document is a payment due the
      // moment it's generated. Lazy require avoids a hard dependency between
      // the generic document pipeline and Finance for every other template.
      if (template.key === 'fnf-settlement') {
        await require('./fnfSettlement.service').createFromGeneratedDocument(
          document,
          employee._id,
          overrides.severanceAmount,
          overrides.separationDate
        );
      }
      results.push({ templateId, templateKey: template.key, status: 'completed', document });
    } catch (err) {
      const errorMessage = err.details ? `${err.message}: ${JSON.stringify(err.details)}` : err.message;
      const document = await generatedDocumentRepository.create({
        employee: employee._id,
        template: template._id,
        templateVersion: template.version,
        status: 'failed',
        errorMessage,
      });
      await activityService.log(employee._id, 'DOCUMENT_GENERATION_FAILED', {
        templateKey: template.key,
        error: errorMessage,
      });
      results.push({ templateId, templateKey: template.key, status: 'failed', error: errorMessage, document });
    }
  }

  return results;
}

module.exports = { generateForEmployee };

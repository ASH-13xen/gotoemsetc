const { Schema, model } = require('mongoose');
const { EMPLOYEE_STATUS, INVENTORY_ITEM_CATEGORY } = require('../config/constants');
const { attachExtraDetailsEncryption } = require('../utils/extraDetailsCrypto');

const addressSchema = new Schema(
  {
    line1: String,
    line2: String,
    city: String,
    state: String,
    pincode: String,
    country: String,
  },
  { _id: false }
);

const salaryComponentSchema = new Schema(
  { label: { type: String, required: true }, monthlyAmount: { type: Number, required: true } },
  { _id: false }
);

// Freeform key/value pairs, similar to an env var editor — lets HR record
// anything that doesn't have a dedicated field without a schema change.
const extraDetailSchema = new Schema(
  { key: { type: String, required: true, trim: true }, value: { type: String, trim: true } },
  { _id: false }
);

const resumeSchema = new Schema(
  { url: String, publicId: String, originalFilename: String },
  { _id: false }
);

// Company-issued hardware/SIM/security checklist, filled in once at
// issuance and kept current by HR. The first 9 fields below are the
// original set and MUST keep these exact names — the Hardware Consent
// Form's Equipment Inventory section auto-fills from them by mapsTo path
// (see backend/scripts/seedTemplates.js, already seeded into the
// DocumentTemplate collection); renaming any of them silently blanks that
// section of every future generated consent form. Everything after that
// comment is new and additive.
const inventorySchema = new Schema(
  {
    deviceName: { type: String, trim: true },
    imeiOrSerialNumber: { type: String, trim: true },
    deviceColor: { type: String, trim: true },
    simProvider: { type: String, trim: true },
    simPhoneNumber: { type: String, trim: true },
    screenGuard: Boolean,
    backCover: Boolean,
    powerAdapter: Boolean,
    cable: Boolean,

    // Mobile — new fields. Only shown/relevant in the UI once hasMobile is
    // checked; kept flat (not nested) so the 9 fields above stay untouched.
    hasMobile: { type: Boolean, default: false },
    // Not a Mongoose enum on purpose — the form's blank Select state sends
    // '' for "not chosen yet" (same pattern as the top-level bloodGroup
    // field), which a strict enum would reject. 'android' | 'ios' is
    // enforced at the Zod validator layer instead.
    mobileOS: { type: String, trim: true },
    deviceCondition: { type: String, trim: true },
    whatsappTwoFactor: Boolean,
    whatsappTwoFactorBackupMail: { type: String, trim: true },
    whatsappTwoFactorPin: { type: String, trim: true },
    whatsappNameUpdated: Boolean,
    whatsappProfiling: Boolean,
    whatsappBackupInEmployeeMail: Boolean,
    galleryBackupInEmployeeMail: Boolean,
    trueCallerUpdated: Boolean,
    theftProtection: Boolean,
    findMyDevice: Boolean,
    appleId: { type: String, trim: true },
    password: { type: String, trim: true },
    thumbOrFace: Boolean,

    // Laptop — a separate flat set mirroring the mobile fields above, since
    // one employee can be issued both at once. Distinct from the top-level
    // Employee.hasLaptop field (carried over from the Applicant record at
    // hire time, a different question — "did they already own one" vs "has
    // the company issued them one").
    hasLaptop: { type: Boolean, default: false },
    laptopDeviceName: { type: String, trim: true },
    laptopSerialNumber: { type: String, trim: true },
    laptopColor: { type: String, trim: true },
    laptopCondition: { type: String, trim: true },
    laptopTheftProtection: Boolean,
    laptopFindMyDevice: Boolean,
    laptopPassword: { type: String, trim: true },
    laptopThumbOrFace: Boolean,
    laptopMouse: Boolean,

    // General — apply once, regardless of which device(s) are checked above.
    consentFormLink: { type: String, trim: true },
    gotofriendLoggedIn: Boolean,
    employeeMailLoggedIn: Boolean,
    clientMailLoggedIn: Boolean,
    goToDataTransfer: Boolean,
    podcastDataTransfer: Boolean,
  },
  { _id: false }
);

// The newer, explicitly-categorized inventory system — Office Phone /
// Personal Phone / Office Laptop / Personal Laptop, any number of items per
// category (a replaced phone stays on record; the new one gets its own
// entry). Deliberately separate from `inventorySchema` above, which must
// keep its exact field names for the Hardware Consent Form's auto-fill (see
// that schema's own comment) and stays the one source for that document —
// this is purely additive, migrated from the legacy fields once per
// employee the first time their record is read (see
// employee.service.js#getEmployee).
//
// One schema shape for every category, rather than a phone-shaped and a
// laptop-shaped schema, so there's no laptopSerialNumber-vs-serialNumber
// duplication to keep in sync — `category` alone decides which of the
// phone-only/laptop-only fields the UI shows for a given item.
const inventoryItemSchema = new Schema(
  {
    category: { type: String, enum: Object.values(INVENTORY_ITEM_CATEGORY), required: true },
    deviceName: { type: String, trim: true },
    serialNumber: { type: String, trim: true }, // IMEI for a phone, serial number for a laptop
    color: { type: String, trim: true },
    condition: { type: String, trim: true },
    password: { type: String, trim: true },
    theftProtection: Boolean,
    findMyDevice: Boolean,
    thumbOrFace: Boolean,
    // Phone-only — left blank for a laptop item.
    simProvider: { type: String, trim: true },
    simPhoneNumber: { type: String, trim: true },
    screenGuard: Boolean,
    backCover: Boolean,
    powerAdapter: Boolean,
    cable: Boolean,
    mobileOS: { type: String, trim: true },
    appleId: { type: String, trim: true },
    whatsappTwoFactor: Boolean,
    whatsappTwoFactorBackupMail: { type: String, trim: true },
    whatsappTwoFactorPin: { type: String, trim: true },
    whatsappNameUpdated: Boolean,
    whatsappProfiling: Boolean,
    whatsappBackupInEmployeeMail: Boolean,
    galleryBackupInEmployeeMail: Boolean,
    trueCallerUpdated: Boolean,
    // Laptop-only.
    mouse: Boolean,
  },
  { timestamps: true }
);

// Freeform performance markers HR/admin can drop on any date, any number —
// red for poor work, green for good work. Deliberately not tied to a
// specific incident/task record; just a lightweight running log shown on
// the employee's profile. Keeps its own _id (default) so a single flag can
// be individually removed.
const flagSchema = new Schema(
  {
    color: { type: String, enum: ['red', 'green'], required: true },
    note: { type: String, trim: true, required: true },
    date: { type: Date, default: Date.now },
    addedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

const employeeSchema = new Schema(
  {
    // The employee's one and only code — also the biometric device's
    // enrollment PIN, since the device sends this exact value on every
    // punch (see employeeRepository.findByCode). Auto-assigned sequentially
    // at creation (see employee.service.js) but admin/HR can edit it
    // afterward to match the PIN actually set on the physical device.
    employeeCode: { type: String, trim: true, unique: true, sparse: true },

    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, trim: true },
    personalEmail: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
    // Who to call in an emergency (the profile's Personal details).
    emergencyContact: { type: String, trim: true },
    instagramId: { type: String, trim: true },
    permanentAddress: addressSchema,
    localAddress: addressSchema,
    dob: Date,
    // Married shows an anniversary date, which appears on the company
    // calendar every year alongside birthdays.
    maritalStatus: { type: String, enum: ['single', 'married', null], default: null },
    anniversaryDate: { type: Date, default: null },
    bloodGroup: { type: String, trim: true },
    gender: String,
    fatherName: String,

    designation: { type: String, required: true, trim: true },
    // The company mailbox and its password (encrypted at rest, read back
    // decrypted — like a password in Extra details).
    companyEmail: { type: String, trim: true, lowercase: true },
    companyEmailPassword: { type: String },
    // How the company mailbox is recovered — the same for everyone
    // (frontendems EmployeeDetailPage.tsx COMPANY_MAIL_RECOVERY). Not stored
    // until a profile is saved; the profile shows the defaults meanwhile.
    // `companyEmailRecoverySet` is HR's tick that recovery is set up on the
    // mailbox (taken as yes when never saved).
    companyEmailRecoveryEmail: { type: String, trim: true, lowercase: true },
    companyEmailRecoveryPhone: { type: String, trim: true },
    companyEmailRecoverySet: { type: Boolean },
    department: String,
    dateOfJoining: Date,
    // Set when this record is created by hiring an applicant — the date the
    // hire decision was made, distinct from dateOfJoining (their actual
    // start date, which may be weeks later).
    dateOfHiring: Date,
    employmentType: {
      type: String,
      enum: ['full-time', 'part-time', 'contract', 'intern', 'hybrid'],
      default: 'full-time',
    },
    reportingManager: String,
    // Real relational link to another Employee, distinct from
    // reportingManager above (which stays free text, used only for display
    // on the Promotion Letter template). This is the source of truth Task
    // Management uses to route "who can complete this employee's Personal
    // tasks."
    manager: { type: Schema.Types.ObjectId, ref: 'Employee', default: null },
    workLocation: String,
    // "HH:mm" 24h strings — drives the attendance classifier's arrival/
    // departure boundaries for this specific employee (see
    // attendanceClassifier.service.js). Defaults match the company-wide
    // shift; only the on-time cutoff and the normal/overtime split actually
    // move with these — the dead zones and half-day window stay fixed for
    // everyone regardless of an individual's configured shift.
    workingHoursStart: { type: String, trim: true, default: '09:30' },
    workingHoursEnd: { type: String, trim: true, default: '18:30' },
    ctcAnnual: Number,
    monthlyPay: Number,
    // Itemized monthly breakup (Basic, HRA, etc.) — ctcAnnual above is kept as
    // a simple summary field, this drives the detailed salary table in letters.
    salaryComponents: [salaryComponentSchema],
    bankAccountNumber: String,
    bankIFSC: String,
    bankName: String,
    // Day of month (1-31) salary is normally paid — combined with a salary
    // slip's target month/year at generation time to print the actual date.
    payDate: Number,
    panNumber: String,
    aadharNumber: String,
    extraDetails: [extraDetailSchema],
    inventory: inventorySchema,
    inventoryItems: [inventoryItemSchema],

    // Onboarding checklist — plain manual checkboxes, ticked off by HR.
    biometricVerificationAdded: { type: Boolean, default: false },
    companyLoginAdded: { type: Boolean, default: false },
    officePhoneAdded: { type: Boolean, default: false },
    personalPhoneAdded: { type: Boolean, default: false },
    assetAccessAdded: { type: Boolean, default: false },
    updatedIn12345: { type: Boolean, default: false },
    canvaAccessGiven: { type: Boolean, default: false },
    addedToReelsInstagram: { type: Boolean, default: false },
    // Ticked by HR when the employee's probation is over — the only thing
    // that decides it (utils/probation.js). Unlocks the monthly paid off.
    probationCompleted: { type: Boolean, default: false },
    // The day probation was completed — set when the letter is attached (the
    // day chosen there); HR can correct it, and fill it in for anyone whose
    // probation was completed before the date was kept.
    probationCompletedAt: { type: Date, default: null },
    // Every salary change after the first — each needs a promotion letter
    // (kept in the employee's documents) and takes effect from a month, so
    // slips for earlier months keep the amount that applied then. See
    // employee.service.js#changeSalary and salaryCalculation.service.js#salaryForPeriod.
    // Promotions — a new salary and/or designation, always with the promotion
    // letter. Set only by the promotion itself (employee.service.js#promote):
    // the date is the day the letter was attached, and nobody can edit it.
    lastPromotionAt: { type: Date, default: null },
    promotions: [
      {
        _id: false,
        at: { type: Date, required: true },
        designationFrom: String,
        designationTo: String,
        nodeFrom: { type: Schema.Types.ObjectId, ref: 'OrgNode' },
        nodeTo: { type: Schema.Types.ObjectId, ref: 'OrgNode' },
        salaryChanged: { type: Boolean, default: false },
        effectiveFrom: Date,
        letter: { type: Schema.Types.ObjectId, ref: 'UploadedDocument' },
        by: { type: Schema.Types.ObjectId, ref: 'User' },
      },
    ],
    salaryHistory: [
      {
        _id: false,
        previousMonthlyPay: Number,
        previousCtcAnnual: Number,
        monthlyPay: Number,
        ctcAnnual: Number,
        effectiveFrom: { type: Date, required: true }, // first day of the month, UTC
        letter: { type: Schema.Types.ObjectId, ref: 'UploadedDocument' },
        changedBy: { type: Schema.Types.ObjectId, ref: 'User' },
        changedAt: { type: Date, default: Date.now },
      },
    ],
    // Left out of salary slips and master salary sheets entirely (e.g.
    // founders, demo/test records) — see employee.repository.js
    // #listPayableForPeriod and salarySlip.service.js#generateSlip.
    excludeFromPayroll: { type: Boolean, default: false },
    // Works from home by default, from worksFromHomeSince (the day it was
    // ticked) on: a working day with no scans at all is Work From Home
    // instead of Absent; any scan and the day is worked out from the scans as
    // for everyone — see attendanceClassifier.service.js#worksFromHomeOn.
    worksFromHome: { type: Boolean, default: false },
    worksFromHomeSince: Date,

    status: {
      type: String,
      enum: Object.values(EMPLOYEE_STATUS),
      default: EMPLOYEE_STATUS.DRAFT,
    },
    isDeleted: { type: Boolean, default: false },

    // Offboarding-only fields — meaningful only once status is 'offboarded';
    // left blank/false while the employee is active or draft.
    endDate: Date,
    reasonForLeaving: { type: String, trim: true },
    removedFromGroupsAndReels: { type: Boolean, default: false },
    mailDeactivated: { type: Boolean, default: false },

    // Set when this employee record was auto-created by hiring an applicant.
    sourceApplicant: { type: Schema.Types.ObjectId, ref: 'Applicant' },

    // Everything below is carried over from the Applicant record at hire
    // time (see applicant.service.js#hireApplicant) — kept on the Employee
    // itself rather than only reachable via sourceApplicant, so the original
    // application context survives even if the Applicant record is ever
    // pruned.
    experienceLevel: { type: String, trim: true },
    hasLaptop: { type: Boolean },
    willingToRelocate: { type: Boolean },
    availability: { type: String, trim: true },
    howDidYouFindUs: { type: String, trim: true },
    whyJoinCompany: { type: String, trim: true },
    workStylePreference: { type: String, trim: true },
    whyHireYou: { type: String, trim: true },
    currentSalary: { type: String, trim: true },
    expectedSalary: { type: String, trim: true },
    resumes: [resumeSchema],
    // Why they were selected — filled in on the Hire dialog in Applicants,
    // copied here so it's visible on the employee record too.
    selectionNotes: String,

    flags: [flagSchema],
    // Marked on the Organisation chart: a coordinator can give performance
    // flags to anyone, whatever their place in the chart.
    isCoordinator: { type: Boolean, default: false },
  },
  { timestamps: true }
);

employeeSchema.index({ firstName: 'text', lastName: 'text', personalEmail: 'text' });

// Any extraDetails entry whose key looks like a password (e.g. "COMPANY
// MAIL PASSWORD") is encrypted at rest and transparently decrypted on read
// — see utils/extraDetailsCrypto.js.
attachExtraDetailsEncryption(employeeSchema);

// The company mailbox password: encrypted on every write, decrypted on read.
{
  const { encrypt, decrypt, isEncrypted } = require('../utils/secretCrypto');
  const seal = (v) => (v && !isEncrypted(v) ? encrypt(v) : v);
  const open = (doc) => {
    if (doc && isEncrypted(doc.companyEmailPassword)) doc.companyEmailPassword = decrypt(doc.companyEmailPassword);
  };
  employeeSchema.pre('save', async function sealMailPassword() {
    if (this.isModified('companyEmailPassword')) this.companyEmailPassword = seal(this.companyEmailPassword);
  });
  employeeSchema.pre('findOneAndUpdate', async function sealMailPasswordOnUpdate() {
    const update = this.getUpdate() || {};
    if (update.companyEmailPassword) update.companyEmailPassword = seal(update.companyEmailPassword);
    if (update.$set && update.$set.companyEmailPassword) update.$set.companyEmailPassword = seal(update.$set.companyEmailPassword);
  });
  employeeSchema.post('find', (docs) => docs.forEach(open));
  employeeSchema.post(['findOne', 'findOneAndUpdate'], open);
}

module.exports = model('Employee', employeeSchema);

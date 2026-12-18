const { z } = require('zod');
const { BLOOD_GROUPS, INVENTORY_ITEM_CATEGORY } = require('../config/constants');

const addressSchema = z
  .object({
    line1: z.string().optional(),
    line2: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional(),
    pincode: z.string().optional(),
    country: z.string().optional(),
  })
  .partial();

const employmentTypeEnum = z.enum(['full-time', 'part-time', 'contract', 'intern', 'hybrid']);
const statusEnum = z.enum(['draft', 'active', 'offboarded']);
const timeStringSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Must be HH:mm (24h)');

function timeToMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

// Keeps the arrival-side Short-Leave window and the departure-side
// Early-Departure window from disappearing/inverting — see
// attendanceClassifier.service.js for how these two boundaries are used.
function assertWorkingHoursSane(data, ctx) {
  if (data.workingHoursStart && timeToMinutes(data.workingHoursStart) + 15 >= 11 * 60 + 30) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['workingHoursStart'],
      message: 'Working hours start must be early enough that start + 15min grace stays before 11:30am',
    });
  }
  if (data.workingHoursEnd && timeToMinutes(data.workingHoursEnd) <= 16 * 60 + 30) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['workingHoursEnd'],
      message: 'Working hours end must be after 4:30pm',
    });
  }
}

const salaryComponentSchema = z.object({
  label: z.string().min(1),
  monthlyAmount: z.coerce.number(),
});

const extraDetailSchema = z.object({
  key: z.string().min(1),
  value: z.string().optional(),
});

const inventorySchema = z
  .object({
    deviceName: z.string().optional(),
    imeiOrSerialNumber: z.string().optional(),
    deviceColor: z.string().optional(),
    simProvider: z.string().optional(),
    simPhoneNumber: z.string().optional(),
    screenGuard: z.boolean().optional(),
    backCover: z.boolean().optional(),
    powerAdapter: z.boolean().optional(),
    cable: z.boolean().optional(),

    hasMobile: z.boolean().optional(),
    // .optional() alone only tolerates the key being absent — the Select's
    // blank default sends '' for "not chosen yet", same pattern as
    // bloodGroup above.
    mobileOS: z.enum(['android', 'ios']).optional().or(z.literal('')),
    deviceCondition: z.string().optional(),
    whatsappTwoFactor: z.boolean().optional(),
    whatsappTwoFactorBackupMail: z.string().optional(),
    whatsappTwoFactorPin: z.string().optional(),
    whatsappNameUpdated: z.boolean().optional(),
    whatsappProfiling: z.boolean().optional(),
    whatsappBackupInEmployeeMail: z.boolean().optional(),
    galleryBackupInEmployeeMail: z.boolean().optional(),
    trueCallerUpdated: z.boolean().optional(),
    theftProtection: z.boolean().optional(),
    findMyDevice: z.boolean().optional(),
    appleId: z.string().optional(),
    password: z.string().optional(),
    thumbOrFace: z.boolean().optional(),

    hasLaptop: z.boolean().optional(),
    laptopDeviceName: z.string().optional(),
    laptopSerialNumber: z.string().optional(),
    laptopColor: z.string().optional(),
    laptopCondition: z.string().optional(),
    laptopTheftProtection: z.boolean().optional(),
    laptopFindMyDevice: z.boolean().optional(),
    laptopPassword: z.string().optional(),
    laptopThumbOrFace: z.boolean().optional(),
    laptopMouse: z.boolean().optional(),

    consentFormLink: z.string().optional(),
    gotofriendLoggedIn: z.boolean().optional(),
    employeeMailLoggedIn: z.boolean().optional(),
    clientMailLoggedIn: z.boolean().optional(),
    goToDataTransfer: z.boolean().optional(),
    podcastDataTransfer: z.boolean().optional(),
  })
  .partial();

// The categorized inventory system — see models/Employee.js's matching
// comment for why this is a separate, additive schema from inventorySchema
// above rather than a rename/replacement of it.
const inventoryItemSchema = z.object({
  category: z.enum(Object.values(INVENTORY_ITEM_CATEGORY)),
  deviceName: z.string().optional(),
  serialNumber: z.string().optional(),
  color: z.string().optional(),
  condition: z.string().optional(),
  password: z.string().optional(),
  theftProtection: z.boolean().optional(),
  findMyDevice: z.boolean().optional(),
  thumbOrFace: z.boolean().optional(),
  simProvider: z.string().optional(),
  simPhoneNumber: z.string().optional(),
  screenGuard: z.boolean().optional(),
  backCover: z.boolean().optional(),
  powerAdapter: z.boolean().optional(),
  cable: z.boolean().optional(),
  mobileOS: z.enum(['android', 'ios']).optional().or(z.literal('')),
  appleId: z.string().optional(),
  whatsappTwoFactor: z.boolean().optional(),
  whatsappTwoFactorBackupMail: z.string().optional(),
  whatsappTwoFactorPin: z.string().optional(),
  whatsappNameUpdated: z.boolean().optional(),
  whatsappProfiling: z.boolean().optional(),
  whatsappBackupInEmployeeMail: z.boolean().optional(),
  galleryBackupInEmployeeMail: z.boolean().optional(),
  trueCallerUpdated: z.boolean().optional(),
  mouse: z.boolean().optional(),
});

const mutableFields = {
  // The employee's code / biometric device PIN — admin-only, see
  // employee.service.js#updateEmployee, which strips this from the payload
  // for non-admin callers regardless of what's sent here.
  employeeCode: z.string().trim().min(1).optional(),

  firstName: z.string().min(1),
  lastName: z.string().optional(),
  personalEmail: z.string().email().optional().or(z.literal('')),
  phone: z.string().optional(),
  emergencyContact: z.string().trim().max(40).optional(),
  instagramId: z.string().optional(),
  permanentAddress: addressSchema.optional(),
  localAddress: addressSchema.optional(),
  dob: z.coerce.date().optional(),
  // .optional() alone only tolerates the key being absent — the actual
  // payload sends '' for "not set yet" (the Select's blank default), which
  // isn't a member of BLOOD_GROUPS, so every save for an employee with no
  // blood group on file failed validation until this was added.
  bloodGroup: z.enum(BLOOD_GROUPS).optional().or(z.literal('')),
  gender: z.string().optional(),
  fatherName: z.string().optional(),

  designation: z.string().min(1),
  department: z.string().optional(),
  dateOfJoining: z.coerce.date().optional(),
  dateOfHiring: z.coerce.date().optional(),
  employmentType: employmentTypeEnum.optional(),
  reportingManager: z.string().optional(),
  manager: z.string().min(1).optional().nullable(),
  workLocation: z.string().optional(),
  companyEmail: z.string().trim().email('Enter the company mail ID').optional().or(z.literal('')),
  companyEmailPassword: z.string().max(200).optional(),
  companyEmailRecoveryEmail: z.string().trim().email('Enter the recovery mail').optional().or(z.literal('')),
  companyEmailRecoveryPhone: z.string().trim().max(20).regex(/^[+\d\s-]*$/, 'Enter the recovery phone number').optional(),
  companyEmailRecoverySet: z.boolean().optional(),
  workingHoursStart: timeStringSchema.optional(),
  workingHoursEnd: timeStringSchema.optional(),
  ctcAnnual: z.coerce.number().optional(),
  monthlyPay: z.coerce.number().optional(),
  salaryComponents: z.array(salaryComponentSchema).optional(),
  bankAccountNumber: z.string().optional(),
  bankIFSC: z.string().optional(),
  bankName: z.string().optional(),
  payDate: z.coerce.number().int().min(1).max(31).optional(),
  panNumber: z.string().optional(),
  aadharNumber: z.string().optional(),
  extraDetails: z.array(extraDetailSchema).optional(),
  inventory: inventorySchema.optional(),
  inventoryItems: z.array(inventoryItemSchema).optional(),

  // Onboarding checklist.
  biometricVerificationAdded: z.boolean().optional(),
  companyLoginAdded: z.boolean().optional(),
  officePhoneAdded: z.boolean().optional(),
  personalPhoneAdded: z.boolean().optional(),
  assetAccessAdded: z.boolean().optional(),
  updatedIn12345: z.boolean().optional(),
  canvaAccessGiven: z.boolean().optional(),
  addedToReelsInstagram: z.boolean().optional(),
  probationCompleted: z.boolean().optional(),
  probationCompletedAt: z.coerce.date().nullable().optional(),
  excludeFromPayroll: z.boolean().optional(),
  worksFromHome: z.boolean().optional(),
  maritalStatus: z.enum(['single', 'married']).nullable().optional(),
  anniversaryDate: z.coerce.date().nullable().optional(),

  // Offboarding-only — meaningful once status is 'offboarded'.
  endDate: z.coerce.date().optional(),
  reasonForLeaving: z.string().optional(),
  removedFromGroupsAndReels: z.boolean().optional(),
  mailDeactivated: z.boolean().optional(),

  // Carried over from the application at hire time — editable here too in
  // case HR needs to correct something after the fact.
  experienceLevel: z.string().optional(),
  hasLaptop: z.boolean().optional(),
  willingToRelocate: z.boolean().optional(),
  availability: z.string().optional(),
  howDidYouFindUs: z.string().optional(),
  whyJoinCompany: z.string().optional(),
  workStylePreference: z.string().optional(),
  whyHireYou: z.string().optional(),
  currentSalary: z.string().optional(),
  expectedSalary: z.string().optional(),
  selectionNotes: z.string().optional(),

  status: statusEnum.optional(),
};

const idParam = { params: z.object({ id: z.string().min(1) }) };

const create = {
  body: z.object(mutableFields).pick({
    firstName: true,
    lastName: true,
    personalEmail: true,
    phone: true,
    instagramId: true,
    permanentAddress: true,
    localAddress: true,
    dob: true,
    bloodGroup: true,
    gender: true,
    fatherName: true,
    designation: true,
    department: true,
    dateOfJoining: true,
    dateOfHiring: true,
    employmentType: true,
    reportingManager: true,
    manager: true,
    workLocation: true,
    workingHoursStart: true,
    workingHoursEnd: true,
    ctcAnnual: true,
    monthlyPay: true,
    bankAccountNumber: true,
    bankIFSC: true,
    bankName: true,
    payDate: true,
    panNumber: true,
    aadharNumber: true,
    extraDetails: true,
    biometricVerificationAdded: true,
    companyLoginAdded: true,
    officePhoneAdded: true,
    personalPhoneAdded: true,
    assetAccessAdded: true,
    updatedIn12345: true,
    canvaAccessGiven: true,
    addedToReelsInstagram: true,
    probationCompleted: true,
    excludeFromPayroll: true,
  }).superRefine(assertWorkingHoursSane),
};

const update = {
  ...idParam,
  body: z.object(mutableFields).partial().superRefine(assertWorkingHoursSane),
};

const getOrDelete = { ...idParam };

// multipart, with the letter as `letter` — see employee.service.js.
// multipart: the letter as `letter`, and the day probation was completed
// (YYYY-MM-DD, today when left out).
const completeProbation = {
  ...idParam,
  body: z.object({
    completedOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose the day probation was completed')
      .optional(),
  }).default({}),
};
const changeSalary = {
  ...idParam,
  body: z
    .object({
      monthlyPay: z.coerce.number().min(0).optional(),
      ctcAnnual: z.coerce.number().min(0).optional(),
      // The month the new salary starts counting from.
      effectiveFrom: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose the month the new salary starts from'),
    })
    .refine((d) => d.monthlyPay !== undefined || d.ctcAnnual !== undefined, { message: 'Enter the new salary' }),
};

const list = {
  query: z.object({
    search: z.string().optional(),
    status: statusEnum.optional(),
    page: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().positive().max(100).optional(),
  }),
};

const addFlag = {
  ...idParam,
  body: z.object({
    color: z.enum(['red', 'green']),
    note: z.string().trim().min(1, 'A note is required for every flag'),
    date: z.coerce.date().optional(),
  }),
};

const removeFlag = {
  params: z.object({ id: z.string().min(1), flagId: z.string().min(1) }),
};

// A promotion: a new salary and/or designation (a box in the Organisation
// chart), with the letter (multipart field `letter`).
const objectIdLike = z.string().regex(/^[a-f0-9]{24}$/i);
const promote = {
  ...idParam,
  body: z
    .object({
      monthlyPay: z.coerce.number().min(0).optional(),
      ctcAnnual: z.coerce.number().min(0).optional(),
      effectiveFrom: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose the month it counts from'),
      toNode: objectIdLike.optional(),
      fromNode: objectIdLike.optional(),
    })
    .refine((d) => d.monthlyPay !== undefined || d.ctcAnnual !== undefined || d.toNode, { message: 'Choose a new salary or designation' }),
};

module.exports = { create, update, getOrDelete, list, addFlag, removeFlag, completeProbation, changeSalary, promote };

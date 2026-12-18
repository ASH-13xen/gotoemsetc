import { apiClient } from './client'
import type { Availability, ExperienceLevel, Resume, WorkStyle } from './applicants.api'

export type EmploymentType = 'full-time' | 'part-time' | 'contract' | 'intern' | 'hybrid'
export type EmployeeStatus = 'draft' | 'active' | 'offboarded'

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] as const

export interface Address {
  line1?: string
  line2?: string
  city?: string
  state?: string
  pincode?: string
  country?: string
}

export interface SalaryComponent {
  label: string
  monthlyAmount: number
}

export interface ExtraDetail {
  key: string
  value?: string
}

export interface EmployeeFlag {
  _id: string
  color: 'red' | 'green'
  note?: string
  date: string
  addedBy?: string
}

export interface Employee {
  _id: string
  // The employee's one and only code — also the biometric device enrollment
  // PIN, admin-only to edit.
  employeeCode: string
  firstName: string
  lastName?: string
  personalEmail?: string
  phone?: string
  // Who to call in an emergency.
  emergencyContact?: string
  instagramId?: string
  permanentAddress?: Address
  localAddress?: Address
  dob?: string
  // Married shows an anniversary date, which appears on the company calendar.
  maritalStatus?: 'single' | 'married' | null
  anniversaryDate?: string | null
  bloodGroup?: string
  gender?: string
  fatherName?: string
  designation: string
  // The company mailbox and its password (stored encrypted).
  companyEmail?: string
  companyEmailPassword?: string
  // How the company mailbox is recovered (unset: the company's defaults, see EmployeeDetailPage).
  companyEmailRecoveryEmail?: string
  companyEmailRecoveryPhone?: string
  companyEmailRecoverySet?: boolean
  department?: string
  dateOfJoining?: string
  dateOfHiring?: string
  employmentType: EmploymentType
  reportingManager?: string
  // Real relational link to another Employee — distinct from
  // reportingManager above (free text, used only on the Promotion Letter).
  // Source of truth for who can complete this employee's Personal tasks.
  manager?: { _id: string; firstName: string; lastName?: string; designation?: string } | string | null
  workLocation?: string
  // "HH:mm" 24h — drives the attendance classifier's arrival/departure
  // boundaries for this employee. Defaults to '09:30'/'18:30'.
  workingHoursStart?: string
  workingHoursEnd?: string
  ctcAnnual?: number
  monthlyPay?: number
  salaryComponents?: SalaryComponent[]
  bankAccountNumber?: string
  bankIFSC?: string
  bankName?: string
  payDate?: number
  panNumber?: string
  aadharNumber?: string
  extraDetails?: ExtraDetail[]

  biometricVerificationAdded?: boolean
  companyLoginAdded?: boolean
  officePhoneAdded?: boolean
  personalPhoneAdded?: boolean
  assetAccessAdded?: boolean
  updatedIn12345?: boolean
  canvaAccessGiven?: boolean
  addedToReelsInstagram?: boolean
  probationCompleted?: boolean
  // The day probation was completed (set with the letter; HR can correct it).
  probationCompletedAt?: string | null
  excludeFromPayroll?: boolean
  // From worksFromHomeSince (the day it was ticked) on, a working day with no
  // scans at all is Work From Home; any scan and it is marked from the scans.
  worksFromHome?: boolean
  worksFromHomeSince?: string | null
  // Every salary change after the first — each has a promotion letter and a
  // month it counts from (slips for earlier months keep the old amount).
  salaryHistory?: SalaryChange[]
  // Promotions (a new salary and/or designation, with the letter). The date
  // is set when the letter is attached — nobody can edit it.
  lastPromotionAt?: string | null
  promotions?: Promotion[]

  // Offboarding-only — meaningful once status is 'offboarded'.
  endDate?: string
  reasonForLeaving?: string
  removedFromGroupsAndReels?: boolean
  mailDeactivated?: boolean

  // Carried over from the application at hire time — present only on
  // employees created by hiring an applicant (sourceApplicant set).
  sourceApplicant?: string
  experienceLevel?: ExperienceLevel
  hasLaptop?: boolean
  willingToRelocate?: boolean
  availability?: Availability
  howDidYouFindUs?: string
  whyJoinCompany?: string
  workStylePreference?: WorkStyle
  whyHireYou?: string
  currentSalary?: string
  expectedSalary?: string
  resumes?: Resume[]
  selectionNotes?: string

  status: EmployeeStatus
  flags?: EmployeeFlag[]
  createdAt: string
  updatedAt: string
}

export interface ListEmployeesParams {
  search?: string
  status?: EmployeeStatus
  page?: number
  limit?: number
}

export interface ListEmployeesResponse {
  items: Employee[]
  total: number
  page: number
  limit: number
}

export interface SalaryChange {
  previousMonthlyPay?: number | null
  previousCtcAnnual?: number | null
  monthlyPay?: number | null
  ctcAnnual?: number | null
  effectiveFrom: string
  changedAt?: string
}

export type CreateEmployeeInput = Partial<Employee> &
  Pick<Employee, 'firstName' | 'designation'>

export type UpdateEmployeeInput = Partial<Employee>

export async function listEmployees(params: ListEmployeesParams): Promise<ListEmployeesResponse> {
  const { data } = await apiClient.get('/employees', { params })
  return data
}

export async function getEmployee(id: string): Promise<{ employee: Employee }> {
  const { data } = await apiClient.get(`/employees/${id}`)
  return data
}

export async function createEmployee(input: CreateEmployeeInput): Promise<{ employee: Employee }> {
  const { data } = await apiClient.post('/employees', input)
  return data
}

export async function updateEmployee(
  id: string,
  input: UpdateEmployeeInput
): Promise<{ employee: Employee }> {
  const { data } = await apiClient.patch(`/employees/${id}`, input)
  return data
}

// Probation can only be marked completed with a letter attached; it is kept
// in the employee's documents.
export async function completeProbation(id: string, letter: File, completedOn?: string): Promise<{ employee: Employee }> {
  const formData = new FormData()
  formData.append('letter', letter)
  if (completedOn) formData.append('completedOn', completedOn)
  const { data } = await apiClient.post(`/employees/${id}/complete-probation`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return data
}

// A salary that is already set only changes with a promotion letter, from a
// chosen month ('YYYY-MM') on.
export interface Promotion {
  at: string
  designationFrom?: string
  designationTo?: string
  nodeFrom?: string | null
  nodeTo?: string | null
  salaryChanged?: boolean
  effectiveFrom?: string
  letter?: string
}

// A box in the Organisation chart (GET /org-chart).
export interface OrgNode {
  _id: string
  title: string
  kind: 'position' | 'team' | 'team_role'
  parent: string | null
  teamRole?: string | null
  assignees: { _id: string; firstName?: string; lastName?: string }[]
}
export async function getOrgNodes(): Promise<OrgNode[]> {
  const { data } = await apiClient.get('/org-chart')
  return data.nodes ?? []
}

// A promotion: a new salary and/or a new designation (a chart box they move
// into), with the promotion letter.
export async function promoteEmployee(
  id: string,
  input: { monthlyPay?: number; ctcAnnual?: number; effectiveFrom: string; toNode?: string; fromNode?: string },
  letter: File
): Promise<{ employee: Employee }> {
  const formData = new FormData()
  if (input.monthlyPay !== undefined) formData.append('monthlyPay', String(input.monthlyPay))
  if (input.ctcAnnual !== undefined) formData.append('ctcAnnual', String(input.ctcAnnual))
  formData.append('effectiveFrom', input.effectiveFrom)
  if (input.toNode) formData.append('toNode', input.toNode)
  if (input.fromNode) formData.append('fromNode', input.fromNode)
  formData.append('letter', letter)
  const { data } = await apiClient.post(`/employees/${id}/promotion`, formData, { headers: { 'Content-Type': 'multipart/form-data' } })
  return data
}

export async function changeSalary(
  id: string,
  input: { monthlyPay?: number; ctcAnnual?: number; effectiveFrom: string },
  letter: File
): Promise<{ employee: Employee }> {
  const formData = new FormData()
  if (input.monthlyPay !== undefined) formData.append('monthlyPay', String(input.monthlyPay))
  if (input.ctcAnnual !== undefined) formData.append('ctcAnnual', String(input.ctcAnnual))
  formData.append('effectiveFrom', input.effectiveFrom)
  formData.append('letter', letter)
  const { data } = await apiClient.post(`/employees/${id}/salary-change`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
  return data
}

export async function deleteEmployee(id: string): Promise<void> {
  await apiClient.delete(`/employees/${id}`)
}

export async function addFlag(
  employeeId: string,
  input: { color: 'red' | 'green'; note: string; date?: string }
): Promise<{ employee: Employee }> {
  const { data } = await apiClient.post(`/employees/${employeeId}/flags`, input)
  return data
}

export async function removeFlag(employeeId: string, flagId: string): Promise<{ employee: Employee }> {
  const { data } = await apiClient.delete(`/employees/${employeeId}/flags/${flagId}`)
  return data
}

export interface EmployeeBirthday {
  _id: string
  firstName: string
  lastName?: string
  employeeCode: string
  dob: string
}

export async function listBirthdays(): Promise<{ employees: EmployeeBirthday[] }> {
  const { data } = await apiClient.get('/employees/birthdays')
  return data
}

import { apiClient } from './client'

// Feedback — Black Day and testimonials (backend routes/feedback.routes.js).

export interface FeedbackPerson {
  _id: string
  name: string
  designation: string
}

export type BlackDayStatus = 'upcoming' | 'live' | 'ended' | 'cancelled'

export interface BlackDay {
  _id: string
  month: string
  startsAt: string
  endsAt: string
  minPeople: number
  startedByName: string
  status: BlackDayStatus
}

export interface BlackDayState {
  now: string
  minutes: number
  minPeople: number
  live: BlackDay | null
  upcoming: BlackDay | null
  last: BlackDay | null
  thisMonth: BlackDay | null
  can: { start: boolean; participation: boolean; senders: boolean }
  // What this person has written on the Black Day that is on now.
  mine: { to: string; toName: string; text: string }[] | null
  // Notes written to this person on Black Days that are over — no names.
  received: { blackDay: { _id: string; month: string; startsAt: string }; notes: string[] }[]
  // For those who start Black Days.
  history: (BlackDay & { notes: number; givers: number })[]
}

export interface Participation {
  blackDay: BlackDay
  people: (FeedbackPerson & { given: number })[]
  done: number
}

export interface BlackDayNotes {
  blackDay: BlackDay
  notes: { from: string; to: string; text: string; at: string }[]
}

export interface Testimonial {
  _id: string
  from: string
  fromName: string
  to: string
  toName: string
  text: string
  month: string
  createdAt: string
  canRemove: boolean
}

export interface TestimonialState {
  month: string
  required: number
  given: number
  // Who the signed-in person is in `from` / `to`.
  me: string
  testimonials: Testimonial[]
  // all: reads everyone's testimonials (others only those for or by them).
  can: { overview: boolean; all: boolean }
}

export interface TestimonialOverview {
  month: string
  required: number
  people: (FeedbackPerson & { given: number; received: number })[]
  done: number
}

export interface FeedbackStatus {
  blackDay: { live: (BlackDay & { given: number }) | null; upcoming: BlackDay | null }
  testimonials: { month: string; given: number; required: number }
}

// Everyone feedback can go to, and which of them is the person signed in
// (someone with two logins is one person — always their oldest login's id).
export async function getFeedbackPeople(): Promise<{ people: FeedbackPerson[]; me: string }> {
  const { data } = await apiClient.get<{ people: FeedbackPerson[]; me: string }>('/feedback/people')
  return data
}

export async function getFeedbackStatus(): Promise<FeedbackStatus> {
  const { data } = await apiClient.get<FeedbackStatus>('/feedback/status')
  return data
}

export async function getBlackDay(): Promise<BlackDayState> {
  const { data } = await apiClient.get<BlackDayState>('/feedback/black-day')
  return data
}

export async function startBlackDay(startsAt?: string): Promise<BlackDay> {
  const { data } = await apiClient.post<{ blackDay: BlackDay }>('/feedback/black-day', startsAt ? { startsAt } : {})
  return data.blackDay
}

export async function cancelBlackDay(id: string): Promise<BlackDay> {
  const { data } = await apiClient.post<{ blackDay: BlackDay }>(`/feedback/black-day/${id}/cancel`)
  return data.blackDay
}

export async function giveBlackDayFeedback(id: string, entries: { to: string; text: string }[]): Promise<{ given: number; minPeople: number }> {
  const { data } = await apiClient.post<{ given: number; minPeople: number }>(`/feedback/black-day/${id}/give`, { entries })
  return data
}

export async function getParticipation(id: string): Promise<Participation> {
  const { data } = await apiClient.get<Participation>(`/feedback/black-day/${id}/participation`)
  return data
}

export async function getBlackDayNotes(id: string): Promise<BlackDayNotes> {
  const { data } = await apiClient.get<BlackDayNotes>(`/feedback/black-day/${id}/all`)
  return data
}

export async function getTestimonials(): Promise<TestimonialState> {
  const { data } = await apiClient.get<TestimonialState>('/feedback/testimonials')
  return data
}

export async function getTestimonialOverview(month?: string): Promise<TestimonialOverview> {
  const { data } = await apiClient.get<TestimonialOverview>('/feedback/testimonials/overview', { params: month ? { month } : {} })
  return data
}

export async function giveTestimonial(to: string, text: string): Promise<Testimonial> {
  const { data } = await apiClient.post<{ testimonial: Testimonial }>('/feedback/testimonials', { to, text })
  return data.testimonial
}

export async function removeTestimonial(id: string): Promise<void> {
  await apiClient.delete(`/feedback/testimonials/${id}`)
}

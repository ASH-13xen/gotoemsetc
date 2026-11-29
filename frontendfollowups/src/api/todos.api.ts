import { apiClient } from './client'
import type { Quadrant } from './tickets.api'

// To-do lists (backend services/todo.service.js): a host's lists, shared with
// members. A member's tick waits for the host's check.

export interface TodoPerson {
  _id: string // the login (User) id
  name: string
  designation: string
  employeeId: string | null
}

export type TodoState = 'open' | 'done' | 'verified'
export type TodoRole = 'host' | 'member'

export interface TodoList {
  _id: string
  title: string
  color: string
  host: TodoPerson | null
  members: TodoPerson[]
  membersCanAdd: boolean
  archived: boolean
  role: TodoRole
  counts: { open: number; waiting: number; verified: number }
  createdAt: string
}

export interface TodoItem {
  _id: string
  list: string
  listTitle: string
  listColor: string
  role: TodoRole
  text: string
  notes: string
  createdBy: TodoPerson | null
  assignee: TodoPerson | null
  dueAt: string | null
  quadrant: Quadrant | null
  state: TodoState
  doneBy: TodoPerson | null
  doneAt: string | null
  verifiedBy: TodoPerson | null
  verifiedAt: string | null
  sentBackNote: string
  ticket: { _id: string; code: string; title: string; status: string; stageLabel: string; color: string } | null
  order: number
  createdAt: string
  can: { edit: boolean; remove: boolean; tick: boolean; untick: boolean; verify: boolean; convert: boolean }
  history?: { at: string; by: string; action: string; note: string }[]
}

export type TodoView = 'today' | 'verify' | 'assigned'
export interface TodoViewCounts {
  today: number
  verify: number
  assigned: number
}

export const listTodoLists = async (archived = false) => (await apiClient.get<{ lists: TodoList[] }>('/todos/lists', { params: archived ? { archived: '1' } : {} })).data.lists
export const getTodoList = async (id: string) => (await apiClient.get<{ list: TodoList; items: TodoItem[] }>(`/todos/lists/${id}`)).data
export const createTodoList = async (input: { title: string; color?: string }) => (await apiClient.post<{ list: TodoList }>('/todos/lists', input)).data.list
export const updateTodoList = async (id: string, input: { title?: string; color?: string; membersCanAdd?: boolean; archived?: boolean }) =>
  (await apiClient.patch<{ list: TodoList; items: TodoItem[] }>(`/todos/lists/${id}`, input)).data
export const addTodoMember = async (id: string, userId: string) => (await apiClient.post(`/todos/lists/${id}/members`, { userId })).data
export const removeTodoMember = async (id: string, userId: string) => (await apiClient.delete(`/todos/lists/${id}/members/${userId}`)).data
export const transferTodoHost = async (id: string, userId: string) => (await apiClient.post(`/todos/lists/${id}/host`, { userId })).data

export interface TodoItemInput {
  text?: string
  notes?: string
  dueAt?: string | null
  quadrant?: Quadrant | null
  assignee?: string | null
  order?: number
}
export const addTodoItem = async (listId: string, input: TodoItemInput & { text: string }) => (await apiClient.post<{ item: TodoItem }>(`/todos/lists/${listId}/items`, input)).data.item
export const getTodoItem = async (id: string) => (await apiClient.get<{ item: TodoItem }>(`/todos/items/${id}`)).data.item
export const updateTodoItem = async (id: string, input: TodoItemInput) => (await apiClient.patch<{ item: TodoItem }>(`/todos/items/${id}`, input)).data.item
export const tickTodo = async (id: string) => (await apiClient.post<{ item: TodoItem }>(`/todos/items/${id}/tick`)).data.item
export const untickTodo = async (id: string) => (await apiClient.post<{ item: TodoItem }>(`/todos/items/${id}/untick`)).data.item
export const verifyTodo = async (id: string) => (await apiClient.post<{ item: TodoItem }>(`/todos/items/${id}/verify`)).data.item
export const sendBackTodo = async (id: string, note: string) => (await apiClient.post<{ item: TodoItem }>(`/todos/items/${id}/send-back`, { note })).data.item
export const removeTodo = async (id: string) => (await apiClient.post(`/todos/items/${id}/remove`)).data
// The order this person keeps their lists in (the whole order, "My lists" then "Shared with me").
export const orderTodoLists = async (ids: string[]) => (await apiClient.put<{ lists: TodoList[] }>('/todos/lists/order', { ids })).data.lists
// To another list ("change its head").
export const moveTodoItem = async (id: string, list: string) => (await apiClient.post<{ item: TodoItem }>(`/todos/items/${id}/move`, { list })).data.item
export const linkTodoTicket = async (id: string, ticketId: string) => (await apiClient.post<{ item: TodoItem }>(`/todos/items/${id}/link`, { ticketId })).data.item
export const getTodoView = async (view: TodoView) => (await apiClient.get<{ items: TodoItem[]; counts: TodoViewCounts }>(`/todos/views/${view}`)).data
export const listTodosDue = async (from: string, to: string) => (await apiClient.get<{ items: TodoItem[] }>('/todos/due', { params: { from, to } })).data.items
export const listTodoPeople = async () => (await apiClient.get<{ people: TodoPerson[] }>('/todos/people')).data.people

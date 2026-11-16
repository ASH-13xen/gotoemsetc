const TOKEN_KEY = 'ems_auth_token'
const USER_KEY = 'ems_auth_user'

export interface StoredUser {
  id: string
  username: string
  role: 'admin' | 'ceo' | 'digital_admin' | 'hr' | 'operations_manager' | 'cto' | 'cfo' | 'sales' | 'team_lead' | 'technical' | 'finance' | 'worker'
  employeeLink: string | null
  permissions: string[]
  // From the server's /auth/me, as in the main app (frontendall
  // lib/authStorage.ts): every role held (login + Organisation chart posts),
  // what they allow, and which whole sections are switched on.
  roles?: string[]
  postRoles?: string[]
  access?: string[]
  displayName?: string
  features?: { TASK_MANAGEMENT?: boolean; CLIENT_MANAGEMENT?: boolean }
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token)
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
}

export function getStoredUser(): StoredUser | null {
  const raw = localStorage.getItem(USER_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as StoredUser
  } catch {
    return null
  }
}

export function setStoredUser(user: StoredUser): void {
  localStorage.setItem(USER_KEY, JSON.stringify(user))
}

import type { StoredUser } from '@/lib/authStorage'

// The same checks as the main app's lib/access.ts (which mirrors the
// backend's config/access.js): decided from `user.access`, which the server
// works out from the person's login plus their Organisation chart posts.
export type AccessKey = 'calendar_see_all' | 'events' | 'audit_log'

export function can(user: StoredUser | null | undefined, key: AccessKey): boolean {
  return Boolean(user?.access?.includes(key))
}

export function hasRole(user: StoredUser | null | undefined, ...roles: string[]): boolean {
  const held = user?.roles ?? (user?.role ? [user.role] : [])
  return roles.some((r) => held.includes(r))
}

// Whole sections switched on or off (backend constants.js FEATURES).
export function featureOn(user: StoredUser | null | undefined, feature: 'TASK_MANAGEMENT' | 'CLIENT_MANAGEMENT'): boolean {
  return Boolean(user?.features?.[feature])
}

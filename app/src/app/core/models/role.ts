/** Roles. The backend is the source of truth; the app only uses these to show or hide screens. */
export const ROLES = ['resident', 'chairman', 'secretary', 'supervisor', 'security', 'admin'] as const;
export type Role = (typeof ROLES)[number];

export const USER_STATUSES = ['pending', 'approved', 'blocked'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** Roles that act for the managing committee. */
export const COMMITTEE_ROLES: readonly Role[] = ['chairman', 'secretary', 'admin'];

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

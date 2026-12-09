import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Role } from '../models/role';
import { SessionStore } from '../session/session.store';

/** Requires a signed-in AND approved user. Pending/blocked users go to /pending. */
export const authGuard: CanActivateFn = () => {
  const session = inject(SessionStore);
  const router = inject(Router);
  const user = session.user();
  if (!user) {
    return router.parseUrl('/login');
  }
  if (user.status !== 'approved') {
    return router.parseUrl('/pending');
  }
  return true;
};

/** Only for signed-in users who are NOT approved yet (or are blocked). */
export const pendingGuard: CanActivateFn = () => {
  const session = inject(SessionStore);
  const router = inject(Router);
  const user = session.user();
  if (!user) {
    return router.parseUrl('/login');
  }
  if (user.status === 'approved') {
    return router.parseUrl('/home');
  }
  return true;
};

/** Login page: signed-in users are sent on. */
export const guestGuard: CanActivateFn = () => {
  const session = inject(SessionStore);
  const router = inject(Router);
  const user = session.user();
  if (!user) {
    return true;
  }
  return router.parseUrl(user.status === 'approved' ? '/home' : '/pending');
};

/**
 * Restricts a route to some roles. This only hides screens; the API checks
 * the role again on every call.
 */
export function roleGuard(roles: readonly Role[]): CanActivateFn {
  return () => {
    const session = inject(SessionStore);
    const router = inject(Router);
    const role = session.role();
    if (role && session.isApproved() && roles.includes(role)) {
      return true;
    }
    return router.parseUrl(session.user() ? '/home' : '/login');
  };
}

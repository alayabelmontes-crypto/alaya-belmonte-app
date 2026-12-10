import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Role } from '../models/role';
import { SessionStore } from '../session/session.store';
import { rememberReturnUrl } from './return-url';

/**
 * Requires a signed-in AND approved user. Pending/blocked users go to /pending.
 * The page asked for is remembered, so a link from an email opens after sign-in.
 */
export const authGuard: CanActivateFn = (_route, state) => {
  const session = inject(SessionStore);
  const router = inject(Router);
  const user = session.user();
  if (!user) {
    rememberReturnUrl(state.url);
    return router.parseUrl('/login');
  }
  if (user.status !== 'approved') {
    rememberReturnUrl(state.url);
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
  return (_route, state) => {
    const session = inject(SessionStore);
    const router = inject(Router);
    const role = session.role();
    if (role && session.isApproved() && roles.includes(role)) {
      return true;
    }
    // Chairman or secretary in resident mode opening a committee link (e.g. from an
    // email): offer the mode choice, then continue to the page.
    const real = session.realRole();
    if (session.isApproved() && session.user()?.mode === 'resident' && real && roles.includes(real)) {
      return router.createUrlTree(['/choose-mode'], { queryParams: { next: state.url } });
    }
    return router.parseUrl(session.user() ? '/home' : '/login');
  };
}

/** Restricts a route by the user's REAL role (e.g. the chairman's mode chooser, also reachable in resident mode). */
export function realRoleGuard(roles: readonly Role[]): CanActivateFn {
  return () => {
    const session = inject(SessionStore);
    const router = inject(Router);
    const role = session.realRole();
    if (role && session.isApproved() && roles.includes(role)) {
      return true;
    }
    return router.parseUrl(session.user() ? '/home' : '/login');
  };
}

/** The chairman or secretary opening a lift permit link (/scan?code=...) checks it on /verify instead. */
export const committeeToVerify: CanActivateFn = (route) => {
  const session = inject(SessionStore);
  const role = session.role();
  if (session.isApproved() && (role === 'chairman' || role === 'secretary')) {
    return inject(Router).createUrlTree(['/verify'], { queryParams: route.queryParams });
  }
  return true;
};

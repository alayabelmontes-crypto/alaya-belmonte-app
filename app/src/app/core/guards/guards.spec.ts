import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';

import { SessionUser } from '../models/session-user';
import { SessionStore } from '../session/session.store';
import { authGuard, guestGuard, pendingGuard, realRoleGuard, roleGuard } from './guards';
import { CanActivateFn } from '@angular/router';

describe('route guards', () => {
  let session: SessionStore;
  let router: Router;

  const run = (guard: CanActivateFn, url = '/x') =>
    TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    );
  const urlOf = (result: unknown) => (result instanceof UrlTree ? router.serializeUrl(result) : result);
  const user = (patch: Partial<SessionUser>): SessionUser => ({
    id: 'u',
    name: 'Test',
    email: 't@example.invalid',
    mobile: '',
    flatNo: '',
    requestedFlatNo: '',
    role: 'resident',
    realRole: patch.role ?? 'resident',
    testRole: null,
    status: 'approved',
    profileComplete: true,
    ...patch,
  });

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    session = TestBed.inject(SessionStore);
    router = TestBed.inject(Router);
  });

  describe('authGuard', () => {
    it('sends signed-out users to /login', () => {
      expect(urlOf(run(authGuard))).toBe('/login');
    });
    it('sends pending users to /pending', () => {
      session.setUser(user({ status: 'pending' }));
      expect(urlOf(run(authGuard))).toBe('/pending');
    });
    it('sends blocked users to /pending', () => {
      session.setUser(user({ status: 'blocked' }));
      expect(urlOf(run(authGuard))).toBe('/pending');
    });
    it('allows approved users', () => {
      session.setUser(user({}));
      expect(run(authGuard)).toBeTrue();
    });
  });

  describe('pendingGuard', () => {
    it('sends signed-out users to /login', () => {
      expect(urlOf(run(pendingGuard))).toBe('/login');
    });
    it('sends approved users home', () => {
      session.setUser(user({}));
      expect(urlOf(run(pendingGuard))).toBe('/home');
    });
    it('allows pending users', () => {
      session.setUser(user({ status: 'pending' }));
      expect(run(pendingGuard)).toBeTrue();
    });
  });

  describe('guestGuard', () => {
    it('allows signed-out users', () => {
      expect(run(guestGuard)).toBeTrue();
    });
    it('redirects approved and pending users', () => {
      session.setUser(user({}));
      expect(urlOf(run(guestGuard))).toBe('/home');
      session.setUser(user({ status: 'pending' }));
      expect(urlOf(run(guestGuard))).toBe('/pending');
    });
  });

  describe('roleGuard', () => {
    const committeeOnly = roleGuard(['chairman', 'secretary', 'admin']);

    it('allows listed roles', () => {
      session.setUser(user({ role: 'secretary' }));
      expect(run(committeeOnly)).toBeTrue();
    });
    it('denies other roles', () => {
      for (const role of ['resident', 'supervisor', 'security'] as const) {
        session.setUser(user({ role }));
        expect(urlOf(run(committeeOnly))).toBe('/home');
      }
    });
    it('denies a listed role that is not approved', () => {
      session.setUser(user({ role: 'admin', status: 'blocked' }));
      expect(urlOf(run(committeeOnly))).toBe('/home');
    });
    it('sends signed-out users to /login', () => {
      expect(urlOf(run(committeeOnly))).toBe('/login');
    });
  });

  describe('realRoleGuard', () => {
    it('lets the chairman in while acting as a resident of their flat', () => {
      session.setUser(user({ role: 'resident', realRole: 'chairman', testRole: 'resident', mode: 'resident' }));
      expect(run(realRoleGuard(['chairman', 'secretary']))).toBeTrue();
      expect(urlOf(run(roleGuard(['resident', 'admin'])))).toBeTrue();
    });
    it('offers the mode choice when a resident-mode chairman opens a committee link', () => {
      session.setUser(user({ role: 'resident', realRole: 'chairman', testRole: 'resident', mode: 'resident' }));
      expect(urlOf(run(roleGuard(['chairman', 'secretary']), '/dues?review=MD-00002'))).toBe(
        '/choose-mode?next=%2Fdues%3Freview%3DMD-00002',
      );
    });
    it('keeps residents and signed-out users out', () => {
      session.setUser(user({ role: 'resident' }));
      expect(urlOf(run(realRoleGuard(['chairman', 'secretary'])))).toBe('/home');
      session.setUser(null as unknown as SessionUser);
      expect(urlOf(run(realRoleGuard(['chairman'])))).toBe('/login');
    });
  });
});

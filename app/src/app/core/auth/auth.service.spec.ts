import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { ApiRequestError, ApiService } from '../api/api.service';
import { SessionUser } from '../models/session-user';
import { SessionStore } from '../session/session.store';
import { TokenStorage } from '../session/token-storage';
import { AuthService } from './auth.service';

const USER: SessionUser = {
  id: 'u1',
  name: 'Asha',
  email: 'asha@example.invalid',
  mobile: '',
  flatNo: 'A-101',
  requestedFlatNo: '',
  role: 'resident',
  realRole: 'resident',
  testRole: null,
  status: 'approved',
  profileComplete: true,
};

describe('AuthService', () => {
  let auth: AuthService;
  let api: jasmine.SpyObj<ApiService>;
  let session: SessionStore;
  let storage: TokenStorage;

  beforeEach(() => {
    api = jasmine.createSpyObj<ApiService>('ApiService', ['call']);
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: ApiService, useValue: api }] });
    storage = TestBed.inject(TokenStorage);
    storage.isNative = () => false;
    sessionStorage.clear();
    auth = TestBed.inject(AuthService);
    session = TestBed.inject(SessionStore);
  });

  afterEach(() => sessionStorage.clear());

  it('login stores the session token and user', async () => {
    api.call.and.resolveTo({ token: 'tok', expiresAt: '', user: USER });
    await auth.loginWithGoogle('google-id-token');
    expect(api.call).toHaveBeenCalledWith('login', { idToken: 'google-id-token' });
    expect(session.token()).toBe('tok');
    expect(session.user()).toEqual(USER);
    expect(await storage.get()).toBe('tok');
  });

  it('restore loads the user for a stored token', async () => {
    await storage.set('stored');
    api.call.and.resolveTo(USER);
    await auth.restore();
    expect(api.call).toHaveBeenCalledWith('me');
    expect(session.user()).toEqual(USER);
  });

  it('restore forgets a token the server rejects', async () => {
    await storage.set('stale');
    api.call.and.rejectWith(new ApiRequestError(401, 'ended'));
    await auth.restore();
    expect(session.user()).toBeNull();
    expect(await storage.get()).toBeNull();
  });

  it('restore keeps the token when offline', async () => {
    await storage.set('stored');
    api.call.and.rejectWith(new ApiRequestError(0, 'offline'));
    await auth.restore();
    expect(await storage.get()).toBe('stored');
  });

  it('restore opens at once with the user saved at sign-in, then refreshes it', async () => {
    await session.start('stored', USER);
    session.setUser(USER);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: ApiService, useValue: api }] });
    TestBed.inject(TokenStorage).isNative = () => false;
    const fresh = TestBed.inject(SessionStore);
    let answer!: (u: SessionUser) => void;
    api.call.and.returnValue(new Promise((r) => (answer = r as (u: SessionUser) => void)));
    await TestBed.inject(AuthService).restore();
    expect(fresh.user()).toEqual(USER);
    answer({ ...USER, name: 'Asha Shah' });
    await new Promise((r) => setTimeout(r));
    expect(fresh.user()?.name).toBe('Asha Shah');
  });

  it('a saved user is forgotten with the token', async () => {
    await session.start('tok', USER);
    await session.clear();
    expect(await session.storedUser()).toBeNull();
  });

  it('logout clears the session even if the server is unreachable', async () => {
    await session.start('tok', USER);
    api.call.and.rejectWith(new ApiRequestError(0, 'offline'));
    await auth.logout();
    expect(session.user()).toBeNull();
    expect(await storage.get()).toBeNull();
  });

  it('switchTestRole replaces the token and user', async () => {
    await session.start('tok', { ...USER, role: 'admin', realRole: 'admin' });
    api.call.and.resolveTo({ token: 'tok2', expiresAt: '', user: { ...USER, role: 'security', realRole: 'admin', testRole: 'security' } });
    const user = await auth.switchTestRole('security');
    expect(user.role).toBe('security');
    expect(session.token()).toBe('tok2');
    expect(session.realRole()).toBe('admin');
  });
});

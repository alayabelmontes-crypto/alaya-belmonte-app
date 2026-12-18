import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { environment } from '../../../environments/environment';
import { SessionStore } from '../session/session.store';
import { TokenStorage } from '../session/token-storage';
import { ApiRequestError, ApiService } from './api.service';

describe('ApiService', () => {
  let api: ApiService;
  let session: SessionStore;
  let router: Router;
  let lastRequest: { url: string; init: RequestInit } | null;
  const originalUrl = environment.apiUrl;

  const respondWith = (body: unknown) => {
    api.fetchImpl = async (url, init) => {
      lastRequest = { url: String(url), init: init! };
      return new Response(JSON.stringify(body), { status: 200 });
    };
  };

  beforeEach(() => {
    (environment as { apiUrl: string }).apiUrl = 'https://script.google.com/macros/s/test/exec';
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const storage = TestBed.inject(TokenStorage);
    storage.isNative = () => false;
    api = TestBed.inject(ApiService);
    session = TestBed.inject(SessionStore);
    router = TestBed.inject(Router);
    lastRequest = null;
    sessionStorage.clear();
  });

  afterEach(() => {
    (environment as { apiUrl: string }).apiUrl = originalUrl;
    sessionStorage.clear();
  });

  it('POSTs text/plain JSON with action, token and data, and no cookies', async () => {
    session.useStoredToken('abc.def');
    respondWith({ ok: true, data: { pong: true } });
    const result = await api.call<{ pong: boolean }>('ping', { x: 1 });
    expect(result).toEqual({ pong: true });
    expect(lastRequest!.init.method).toBe('POST');
    expect((lastRequest!.init.headers as Record<string, string>)['Content-Type']).toContain('text/plain');
    expect(lastRequest!.init.credentials).toBe('omit');
    expect(JSON.parse(lastRequest!.init.body as string)).toEqual({ action: 'ping', token: 'abc.def', data: { x: 1 } });
  });

  it('remembers read answers for this sign-in and forgets them after a change', async () => {
    session.useStoredToken('t1');
    respondWith({ ok: true, data: { items: [1], total: 1 } });
    expect(api.peek('listApplications', { status: 'ToAct' })).toBeUndefined();
    await api.call('listApplications', { status: 'ToAct' });
    expect(api.peek('listApplications', { status: 'ToAct' })).toEqual({ items: [1], total: 1 });
    expect(api.peek('listApplications', { status: 'All' })).toBeUndefined('other filters are separate');
    // Looking at a file changes nothing: still remembered.
    respondWith({ ok: true, data: { token: 'x' } });
    await api.call('getFileToken', { fileId: 'f' });
    expect(api.peek('listApplications', { status: 'ToAct' })).toBeDefined();
    // Any change forgets everything.
    respondWith({ ok: true, data: {} });
    await api.call('decide', { appNo: 'AB-00001', decision: 'Approved' });
    expect(api.peek('listApplications', { status: 'ToAct' })).toBeUndefined();
  });

  it('forgets remembered answers after a failed change and for another sign-in', async () => {
    session.useStoredToken('t1');
    respondWith({ ok: true, data: { n: 1 } });
    await api.call('homeSummary');
    respondWith({ ok: false, error: { code: 409, message: 'Busy' } });
    await expectAsync(api.call('recordDues', {})).toBeRejected();
    expect(api.peek('homeSummary')).toBeUndefined();
    respondWith({ ok: true, data: { n: 2 } });
    await api.call('homeSummary');
    session.useStoredToken('t2');
    expect(api.peek('homeSummary')).toBeUndefined('other user');
  });

  it('throws ApiRequestError with the server code and message', async () => {
    respondWith({ ok: false, error: { code: 403, message: 'You do not have permission to do this.' } });
    await expectAsync(api.call('adminListUsers')).toBeRejectedWith(
      jasmine.objectContaining({ code: 403, message: 'You do not have permission to do this.' }),
    );
  });

  it('on 401 clears the session and goes to /login', async () => {
    const navigate = spyOn(router, 'navigateByUrl').and.resolveTo(true);
    session.useStoredToken('old');
    respondWith({ ok: false, error: { code: 401, message: 'Your session has ended.' } });
    await expectAsync(api.call('me')).toBeRejectedWith(jasmine.any(ApiRequestError));
    expect(session.token()).toBeNull();
    expect(navigate).toHaveBeenCalledWith('/login');
  });

  it('does not redirect when login itself fails', async () => {
    const navigate = spyOn(router, 'navigateByUrl').and.resolveTo(true);
    respondWith({ ok: false, error: { code: 401, message: 'Sign-in failed.' } });
    await expectAsync(api.call('login', { idToken: 'x' })).toBeRejected();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('reports a network failure as code 0', async () => {
    api.fetchImpl = async () => {
      throw new TypeError('Failed to fetch');
    };
    await expectAsync(api.call('me')).toBeRejectedWith(jasmine.objectContaining({ code: 0 }));
  });

  it('refuses to call when the API address is not configured', async () => {
    (environment as { apiUrl: string }).apiUrl = '';
    await expectAsync(api.call('ping')).toBeRejectedWith(jasmine.objectContaining({ code: 503 }));
  });
});

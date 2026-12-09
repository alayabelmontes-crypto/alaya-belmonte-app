'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, idToken, call, login, makeUser, auditRows, usersSheet } = require('./helpers');

test('first sign-in creates a pending resident; personal data is encrypted in the Sheet', () => {
  const env = setupBackend();
  const res = login(env, 'Asha.Patel@Example.com');
  assert.equal(res.user.status, 'pending');
  assert.equal(res.user.role, 'resident');
  assert.equal(res.user.email, 'asha.patel@example.com');
  const sheetText = JSON.stringify(usersSheet(env)._rows);
  assert.ok(!sheetText.toLowerCase().includes('asha'), 'email or name in plain text');
  assert.ok(!sheetText.includes('Test Person'));
});

test('the setup account becomes the first admin, only while there is no admin', () => {
  const env = setupBackend({ owner: 'Owner.Account@example.invalid' });
  assert.equal(env.gas.__props.getProperty('FIRST_ADMIN_EMAIL'), 'owner.account@example.invalid');
  const res = login(env, 'owner.account@example.invalid');
  assert.equal(res.user.role, 'admin');
  assert.equal(res.user.status, 'approved');

  // Admin transfers and removes themselves; the property no longer grants admin.
  call(env, 'adminTransferAdmin', { email: 'society@example.invalid', removeMe: true }, res.token);
  const again = login(env, 'owner.account@example.invalid');
  assert.equal(again.user.status, 'blocked');
});

test('FIRST_ADMIN_EMAIL does nothing once an admin exists', () => {
  const env = setupBackend({ owner: 'owner@example.invalid' });
  login(env, 'owner@example.invalid');
  env.gas.__props.setProperty('FIRST_ADMIN_EMAIL', 'attacker@example.invalid');
  assert.equal(login(env, 'attacker@example.invalid').user.status, 'pending');
});

test('ID token checks: aud, iss, exp, email_verified, Google error', () => {
  const env = setupBackend();
  const bad = [
    { email: 'a@example.invalid', aud: 'someone-else' },
    { email: 'a@example.invalid', iss: 'https://evil.example' },
    { email: 'a@example.invalid', exp: String(Math.floor(Date.now() / 1000) - 10) },
    { email: 'a@example.invalid', email_verified: 'false' },
    { email: 'a@example.invalid', invalid: true },
    { email: 'not-an-email' },
  ];
  for (const claims of bad) {
    const res = call(env, 'login', { idToken: idToken(claims) });
    assert.equal(res.ok, false, JSON.stringify(claims));
    assert.equal(res.error.code, 401);
  }
  assert.equal(call(env, 'login', { idToken: 'garbage' }).error.code, 400);
});

test('sign-in without OAUTH_CLIENT_ID is refused with 503', () => {
  const env = setupBackend();
  env.gas.__props.deleteProperty('OAUTH_CLIENT_ID');
  assert.equal(call(env, 'login', { idToken: idToken({ email: 'a@example.invalid' }) }).error.code, 503);
});

test('the ID token is sent by POST, not in the URL', () => {
  const env = setupBackend();
  login(env, 'a@example.invalid');
  assert.ok(env.gas.__fetches.every((f) => !f.url.includes('id_token')));
});

test('pending users can call only me, logout and registerProfile', () => {
  const env = setupBackend();
  const { token } = login(env, 'new@example.invalid');
  assert.equal(call(env, 'me', undefined, token).ok, true);
  assert.equal(call(env, 'adminListUsers', {}, token).error.code, 403);
  const reg = call(env, 'registerProfile', { name: 'New Person', mobile: '9876543210', flatNo: 'b-204' }, token);
  assert.equal(reg.ok, true, JSON.stringify(reg));
  assert.equal(reg.data.requestedFlatNo, 'B-204');
  assert.equal(reg.data.profileComplete, true);
});

test('registerProfile validates input', () => {
  const env = setupBackend();
  const { token } = login(env, 'new@example.invalid');
  const cases = [
    { name: 'X', mobile: '9876543210', flatNo: 'A-101' },
    { name: 'Valid Name', mobile: '12345', flatNo: 'A-101' },
    { name: 'Valid Name', mobile: '9876543210', flatNo: '=HYPERLINK("x")' },
    { name: '=1+1', mobile: '9876543210', flatNo: 'A-101' },
    { name: 'Valid Name', mobile: '9876543210', flatNo: 'A-101', role: 'admin' },
  ];
  for (const data of cases) {
    const res = call(env, 'registerProfile', data, token);
    assert.equal(res.error.code, 400, JSON.stringify(data));
  }
});

test('blocked users can call me and logout only', () => {
  const env = setupBackend();
  const { token } = makeUser(env, 'b@example.invalid', 'chairman', 'blocked');
  assert.equal(call(env, 'me', undefined, token).data.status, 'blocked');
  assert.equal(call(env, 'registerProfile', { name: 'Bee Bee', mobile: '9876543210', flatNo: 'A-101' }, token).error.code, 403);
  assert.equal(call(env, 'logout', undefined, token).ok, true);
});

test('session tokens: missing, forged, expired, and after logout', () => {
  const env = setupBackend();
  const { token } = makeUser(env, 'r@example.invalid', 'resident');
  assert.equal(call(env, 'me').error.code, 401);
  assert.equal(call(env, 'me', undefined, token.slice(0, -2) + 'AA').error.code, 401);
  const expired = env.ctx.signSessionPayload_({ u: env.ctx.blindIndex('r@example.invalid'), r: 'resident', v: 2, e: Date.now() - 1, n: 'x' });
  assert.equal(call(env, 'me', undefined, expired).error.code, 401);
  assert.equal(call(env, 'logout', undefined, token).ok, true);
  assert.equal(call(env, 'me', undefined, token).error.code, 401, 'logout ends the session');
});

test('a role edited by hand in the Sheet is detected and refused', () => {
  const env = setupBackend();
  const { token } = makeUser(env, 'r@example.invalid', 'resident');
  const sheet = usersSheet(env);
  const roleCol = env.ctx.SHEETS.Users.indexOf('role');
  const row = sheet._rows.find((r) => r[0] === env.ctx.blindIndex('r@example.invalid'));
  row[roleCol] = 'admin';
  const res = call(env, 'adminListUsers', {}, token);
  assert.deepEqual(res.error, { code: 500, message: 'Something went wrong. Please try again.' });
  assert.ok(auditRows(env).some((r) => r[3] === 'tamper'));
});

test('a copied encrypted profile from another row is detected', () => {
  const env = setupBackend();
  makeUser(env, 'a@example.invalid', 'resident');
  const b = makeUser(env, 'b@example.invalid', 'resident');
  const sheet = usersSheet(env);
  const encCol = env.ctx.SHEETS.Users.indexOf('enc_profile');
  const rowA = sheet._rows.find((r) => r[0] === env.ctx.blindIndex('a@example.invalid'));
  const rowB = sheet._rows.find((r) => r[0] === env.ctx.blindIndex('b@example.invalid'));
  rowB[encCol] = rowA[encCol];
  assert.equal(call(env, 'me', undefined, b.token).error.code, 500);
});

test('login rate limit: 5 per 10 minutes per account', () => {
  const env = setupBackend();
  for (let i = 0; i < 5; i++) login(env, 'busy@example.invalid');
  assert.equal(call(env, 'login', { idToken: idToken({ email: 'busy@example.invalid' }) }).error.code, 429);
  assert.equal(login(env, 'other@example.invalid').user.status, 'pending');
});

test('API rate limit: 60 requests per minute per user', () => {
  const env = setupBackend();
  const { token } = makeUser(env, 'r@example.invalid', 'resident');
  let last;
  for (let i = 0; i < 61; i++) last = call(env, 'me', undefined, token);
  assert.equal(last.error.code, 429);
});

test('logins and denials are written to the audit log without personal data', () => {
  const env = setupBackend();
  const { token } = makeUser(env, 'resident@example.invalid', 'resident');
  call(env, 'adminListUsers', {}, token);
  const rows = auditRows(env);
  assert.ok(rows.some((r) => r[3] === 'login' && r[5] === 'ok'));
  assert.ok(rows.some((r) => r[3] === 'access_denied' && r[5] === 'denied'));
  assert.ok(!JSON.stringify(rows).includes('resident@example.invalid'));
});

test('admin "test as role" lowers access and can be switched back', () => {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid');
  const asGuard = call(env, 'switchTestRole', { role: 'security' }, admin.token);
  assert.equal(asGuard.data.user.role, 'security');
  assert.equal(asGuard.data.user.realRole, 'admin');
  assert.equal(call(env, 'adminListUsers', {}, asGuard.data.token).error.code, 403);
  const back = call(env, 'switchTestRole', { role: 'admin' }, asGuard.data.token);
  assert.equal(back.data.user.role, 'admin');
  assert.equal(call(env, 'adminListUsers', {}, back.data.token).ok, true);
});

test('non-admins cannot use "test as role"', () => {
  const env = setupBackend();
  for (const role of ['resident', 'chairman', 'secretary', 'supervisor', 'security']) {
    const { token } = makeUser(env, role + '@example.invalid', role);
    assert.equal(call(env, 'switchTestRole', { role: 'admin' }, token).error.code, 403, role);
  }
});

test('a "t" field added to a non-admin token is ignored', () => {
  const env = setupBackend();
  makeUser(env, 'r@example.invalid', 'resident');
  const user = env.ctx.findUser_(env.ctx.blindIndex('r@example.invalid'));
  const forged = env.ctx.signSessionPayload_({ u: user.idx, r: 'resident', v: user.sessionVersion, e: Date.now() + 1e6, n: 'x', t: 'chairman' });
  assert.equal(call(env, 'me', undefined, forged).data.role, 'resident');
});

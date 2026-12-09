'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser } = require('./helpers');

function withAdmin() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid');
  return { env, token: admin.token };
}

function setSetting(env, key, value) {
  const ss = env.gas.SpreadsheetApp.openById(env.gas.__props.getProperty('SHEET_ID'));
  ss.getSheetByName('Settings')._rows.find((r) => r[0] === key)[1] = value;
}

test('admin lists users with decrypted details, pending first (manual approval mode)', () => {
  const { env, token } = withAdmin();
  setSetting(env, 'autoApproveResidents', 'false');
  const p = login(env, 'pending@example.invalid');
  const reg = call(env, 'registerProfile', { name: 'Pending Person', mobile: '9876543210', flatNo: 'c-1204' }, p.token);
  assert.equal(reg.data.status, 'pending');
  const res = call(env, 'adminListUsers', {}, token);
  assert.equal(res.data.users[0].email, 'pending@example.invalid');
  assert.equal(res.data.users[0].mobile, '9876543210');
  assert.equal(res.data.users[0].requestedFlatNo, 'C-1204');
  assert.equal(call(env, 'adminListUsers', { status: 'approved' }, token).data.users.length, 1);
});

test('approving a resident needs a flat number; approval keeps their session', () => {
  const { env, token } = withAdmin();
  const p = login(env, 'p@example.invalid');
  const id = p.user.id;
  assert.equal(call(env, 'adminSetUser', { userId: id, status: 'approved' }, token).error.code, 400);
  const ok = call(env, 'adminSetUser', { userId: id, status: 'approved', flatNo: 'a-101' }, token);
  assert.equal(ok.data.user.status, 'approved');
  assert.equal(ok.data.user.flatNo, 'A-101');
  assert.equal(call(env, 'me', undefined, p.token).data.status, 'approved');
});

test('changing a role or blocking ends the user\'s sessions', () => {
  const { env, token } = withAdmin();
  const u = makeUser(env, 'c@example.invalid', 'resident');
  call(env, 'adminSetUser', { userId: u.user.id, role: 'chairman' }, token);
  assert.equal(call(env, 'me', undefined, u.token).error.code, 401);
  const again = login(env, 'c@example.invalid');
  assert.equal(again.user.role, 'chairman');
  call(env, 'adminSetUser', { userId: u.user.id, status: 'blocked' }, token);
  assert.equal(call(env, 'me', undefined, again.token).error.code, 401);
});

test('force logout', () => {
  const { env, token } = withAdmin();
  const u = makeUser(env, 'r@example.invalid', 'resident');
  call(env, 'adminSetUser', { userId: u.user.id, forceLogout: true }, token);
  assert.equal(call(env, 'me', undefined, u.token).error.code, 401);
});

test('an admin cannot change their own account or remove the last admin', () => {
  const { env, token } = withAdmin();
  const me = call(env, 'me', undefined, token).data;
  assert.equal(call(env, 'adminSetUser', { userId: me.id, role: 'resident' }, token).error.code, 409);
  // Second admin tries to demote the first, then the first is the only one left.
  const second = makeUser(env, 'admin2@example.invalid', 'admin');
  assert.equal(call(env, 'adminSetUser', { userId: me.id, status: 'blocked' }, second.token).ok, true);
  const res = call(env, 'adminSetUser', { userId: second.user.id, role: 'resident' }, second.token);
  assert.equal(res.error.code, 409);
});

test('add user by email (pre-approved, before they ever sign in)', () => {
  const { env, token } = withAdmin();
  const res = call(env, 'adminAddUser', { email: 'Guard@Example.invalid', role: 'security', name: 'Gate Guard' }, token);
  assert.equal(res.ok, true, JSON.stringify(res));
  const guard = login(env, 'guard@example.invalid');
  assert.equal(guard.user.role, 'security');
  assert.equal(guard.user.status, 'approved');
  assert.equal(call(env, 'adminAddUser', { email: 'guard@example.invalid', role: 'security' }, token).error.code, 409);
  assert.equal(call(env, 'adminAddUser', { email: 'res@example.invalid', role: 'resident' }, token).error.code, 400);
});

test('one-click transfer admin, keeping or removing the current admin', () => {
  const { env, token } = withAdmin();
  const keep = call(env, 'adminTransferAdmin', { email: 'society@example.invalid', removeMe: false }, token);
  assert.equal(keep.data.user.role, 'admin');
  assert.equal(call(env, 'me', undefined, token).data.role, 'admin');
  assert.equal(login(env, 'society@example.invalid').user.role, 'admin');

  const remove = call(env, 'adminTransferAdmin', { email: 'society@example.invalid', removeMe: true }, token);
  assert.equal(remove.data.removedSelf, true);
  assert.equal(call(env, 'me', undefined, token).error.code, 401);
  assert.equal(login(env, 'admin@example.invalid').user.status, 'blocked');
  assert.equal(call(env, 'adminTransferAdmin', { email: 'x@example.invalid' }, login(env, 'admin@example.invalid').token).error.code, 403);
});

test('transfer to yourself is refused', () => {
  const { env, token } = withAdmin();
  assert.equal(call(env, 'adminTransferAdmin', { email: 'ADMIN@example.invalid', removeMe: true }, token).error.code, 400);
});

test('an existing resident can be made admin by transfer', () => {
  const { env, token } = withAdmin();
  const r = makeUser(env, 'r@example.invalid', 'resident');
  call(env, 'adminTransferAdmin', { email: 'r@example.invalid' }, token);
  assert.equal(call(env, 'me', undefined, r.token).error.code, 401, 'old session ended');
  assert.equal(login(env, 'r@example.invalid').user.role, 'admin');
});

test('residents get in at once: registering with a valid flat approves them', () => {
  const { env } = withAdmin();
  const p = login(env, 'new@example.invalid');
  assert.equal(p.user.status, 'pending');
  const reg = call(env, 'registerProfile', { name: 'Ravi Shah', mobile: '+91 98765 43210', flatNo: 'b 1003' }, p.token);
  assert.equal(reg.ok, true, JSON.stringify(reg));
  assert.equal(reg.data.status, 'approved');
  assert.equal(reg.data.role, 'resident');
  assert.equal(reg.data.flatNo, 'B-1003');
  assert.equal(reg.data.mobile, '9876543210');
  // The same session now works for resident actions.
  assert.equal(call(env, 'myApplications', {}, p.token).ok, true);
  // Registering again is refused (only the admin changes details now).
  assert.equal(call(env, 'registerProfile', { name: 'Ravi Shah', mobile: '9876543210', flatNo: 'A-101' }, p.token).error.code, 403);
});

test('flat numbers must exist: blocks A-C, floors 1-14, flats 1-4', () => {
  const { env } = withAdmin();
  const p = login(env, 'x@example.invalid');
  for (const flatNo of ['D-101', 'A-1501', 'A-105', 'A-001', 'A-1', '101', '=A1']) {
    const res = call(env, 'registerProfile', { name: 'Ravi Shah', mobile: '9876543210', flatNo }, p.token);
    assert.equal(res.error.code, 400, flatNo);
  }
  assert.equal(env.ctx.flatNumbers_().length, 3 * 14 * 4);
  assert.equal(env.ctx.flatNumbers_()[0], 'A-101');
  assert.equal(env.ctx.flatNumbers_().at(-1), 'C-1404');
});

test('mobile numbers are normalised and checked', () => {
  const { env } = withAdmin();
  const p = login(env, 'm@example.invalid');
  for (const mobile of ['12345', '5876543210', '98765432101', 'abcdefghij']) {
    assert.equal(call(env, 'registerProfile', { name: 'Ravi Shah', mobile, flatNo: 'A-101' }, p.token).error.code, 400, mobile);
  }
  assert.equal(env.ctx.normaliseMobile_('098765 43210'), '9876543210');
  assert.equal(env.ctx.normaliseMobile_('+91-98765-43210'), '9876543210');
});

test('blocked users are never auto-approved', () => {
  const { env, token } = withAdmin();
  setSetting(env, 'autoApproveResidents', 'false');
  const p = login(env, 'b@example.invalid');
  call(env, 'registerProfile', { name: 'Bad Actor', mobile: '9876543210', flatNo: 'A-101' }, p.token);
  call(env, 'adminSetUser', { userId: p.user.id, status: 'blocked' }, token);
  setSetting(env, 'autoApproveResidents', 'true');
  assert.equal(login(env, 'b@example.invalid').user.status, 'blocked');
});

test('a user registered while approval was manual is let in at next sign-in', () => {
  const { env } = withAdmin();
  setSetting(env, 'autoApproveResidents', 'false');
  const p = login(env, 'later@example.invalid');
  call(env, 'registerProfile', { name: 'Later Person', mobile: '9876543210', flatNo: 'A-101' }, p.token);
  setSetting(env, 'autoApproveResidents', 'true');
  const again = login(env, 'later@example.invalid');
  assert.equal(again.user.status, 'approved');
  assert.equal(again.user.flatNo, 'A-101');
});

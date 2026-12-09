'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser } = require('./helpers');

function withAdmin() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid');
  return { env, token: admin.token };
}

test('admin lists users with decrypted details, pending first', () => {
  const { env, token } = withAdmin();
  const p = login(env, 'pending@example.invalid');
  call(env, 'registerProfile', { name: 'Pending Person', mobile: '9876543210', flatNo: 'C-12' }, p.token);
  const res = call(env, 'adminListUsers', {}, token);
  assert.equal(res.data.users[0].email, 'pending@example.invalid');
  assert.equal(res.data.users[0].mobile, '9876543210');
  assert.equal(res.data.users[0].requestedFlatNo, 'C-12');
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

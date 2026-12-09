'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, usersSheet } = require('./helpers');

test('key rotation re-encrypts every row; data and sessions keep working', () => {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid');
  for (let i = 0; i < 30; i++) makeUser(env, `user${i}@example.invalid`, 'resident');

  assert.equal(env.ctx.prepareKeyRotation(), 'v2');
  assert.throws(() => env.ctx.prepareKeyRotation(), /already in progress/);
  const result = env.ctx.rotateKeys();
  assert.equal(result.done, true);
  assert.ok(result.rotated > 30);

  const status = env.ctx.rotationStatus();
  assert.deepEqual(Object.keys(status.sheets.Users), ['v2']);
  assert.deepEqual(Object.keys(status.sheets.AuditLog), ['v2']);
  assert.equal(status.currentKeyVersion, 'v2');

  // Old keys removed: data still readable because everything is on v2.
  env.gas.__props.deleteProperty('ENC_KEY_v1');
  env.gas.__props.deleteProperty('MAC_KEY_v1');
  env.ctx.clearKeyCache_();
  const list = call(env, 'adminListUsers', {}, admin.token);
  assert.equal(list.ok, true, JSON.stringify(list));
  assert.equal(list.data.users.length, 31);
});

test('rotation skips (and reports) a tampered row instead of laundering it', () => {
  const env = setupBackend();
  makeUser(env, 'a@example.invalid', 'resident');
  const sheet = usersSheet(env);
  const row = sheet._rows.find((r) => r[0] === env.ctx.blindIndex('a@example.invalid'));
  row[env.ctx.SHEETS.Users.indexOf('role')] = 'admin';
  env.ctx.prepareKeyRotation();
  const result = env.ctx.rotateKeys();
  assert.equal(result.skippedTampered, 1);
  env.ctx.clearKeyCache_();
  assert.throws(() => env.ctx.findUser_(env.ctx.blindIndex('a@example.invalid')), /integrity/);
});

test('rotation resumes with a trigger when time runs out', () => {
  const env = setupBackend();
  makeUser(env, 'a@example.invalid', 'resident');
  env.ctx.prepareKeyRotation();
  env.ctx.ROTATION_BUDGET_MS_ = -1;
  const first = env.ctx.rotateKeys();
  assert.equal(first.done, false);
  assert.equal(env.gas.__triggers.length, 1);
  env.ctx.ROTATION_BUDGET_MS_ = 60000;
  assert.equal(env.ctx.rotateKeys().done, true);
  assert.equal(env.gas.__triggers.length, 0);
});

test('key backup is shown once, then only on purpose', () => {
  const env = setupBackend();
  assert.equal(env.ctx.exportKeyBackup(), 6);
  const log = env.gas.__logs.join('\n');
  assert.ok(log.includes(env.gas.__props.getProperty('ENC_KEY_v1')));
  assert.throws(() => env.ctx.exportKeyBackup(), /already shown/);
  assert.equal(env.ctx.exportKeyBackupAgain(), 6);
});

test('setupKeys still refuses after a rotation', () => {
  const env = setupBackend();
  env.ctx.prepareKeyRotation();
  env.ctx.rotateKeys();
  assert.throws(() => env.ctx.setupKeys(), /Refusing/);
});

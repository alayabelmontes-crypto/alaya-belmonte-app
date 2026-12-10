'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBackend } = require('./load');

const KEY_NAMES = ['ENC_KEY_v1', 'MAC_KEY_v1', 'INDEX_KEY', 'SESSION_KEY', 'PERMIT_KEY', 'FILE_TOKEN_KEY'];

test('setupKeys creates six distinct 256-bit keys and the key version', () => {
  const { ctx, gas } = loadBackend();
  ctx.setupKeys();
  const props = gas.__props.getProperties();
  const values = KEY_NAMES.map((k) => props[k]);
  for (const v of values) {
    assert.equal(Buffer.from(v, 'base64').length, 32);
  }
  assert.equal(new Set(values).size, KEY_NAMES.length);
  assert.equal(props.CURRENT_KEY_VERSION, 'v1');
});

test('setupKeys refuses to overwrite existing keys', () => {
  const { ctx, gas } = loadBackend();
  ctx.setupKeys();
  const before = gas.__props.getProperties();
  assert.throws(() => ctx.setupKeys(), /Refusing to overwrite/);
  assert.deepEqual(gas.__props.getProperties(), before);
});

test('setupKeys refuses even if only one key exists', () => {
  const { ctx, gas } = loadBackend();
  gas.__props.setProperty('PERMIT_KEY', 'existing');
  assert.throws(() => ctx.setupKeys(), /PERMIT_KEY/);
  assert.equal(gas.__props.getProperty('ENC_KEY_v1'), null);
});

test('setupKeys never logs key values', () => {
  const { ctx, gas } = loadBackend();
  ctx.setupKeys();
  const props = gas.__props.getProperties();
  const logText = gas.__logs.join('\n');
  for (const k of KEY_NAMES) {
    assert.ok(!logText.includes(props[k]), 'log contains value of ' + k);
  }
});

test('setupSheets creates every tab with headers, frozen row, default settings', () => {
  const { ctx, gas } = loadBackend();
  const id = ctx.setupSheets();
  const ss = gas.SpreadsheetApp.openById(id);
  const expected = Object.keys(ctx.SHEETS);
  assert.deepEqual(ss.getSheets().map((s) => s.getName()).sort(), [...expected].sort());
  for (const name of expected) {
    const sh = ss.getSheetByName(name);
    assert.deepEqual(sh._rows[0], [...ctx.SHEETS[name]]);
    assert.equal(sh.getFrozenRows(), 1);
  }
  const settings = ss.getSheetByName('Settings')._rows.slice(1).map((r) => [r[0], r[1]]);
  assert.deepEqual(Object.fromEntries(settings), {
    approvalRule: 'ANY',
    autoApproveResidents: 'true',
    liftDeposit: '3000',
    detailedEmails: 'true',
    ownerMonthly: '3000',
    tenantMonthly: '3500',
    yearlyDiscountMonths: '1',
    monthlyDueDay: '10',
    yearlyDueDate: '04-30',
    monthlyLateFee: '50',
    yearlyLateFee: '50',
    lateFeeFrom: '',
    upiId: '',
    upiName: '',
    photoRetentionDays: '365',
    maxUploadMb: '2',
    appUrl: '',
  });
});

test('setupSheets is idempotent and keeps changed settings', () => {
  const { ctx, gas } = loadBackend();
  const id = ctx.setupSheets();
  const settings = gas.SpreadsheetApp.openById(id).getSheetByName('Settings');
  settings._rows[1][1] = 'BOTH';
  assert.equal(ctx.setupSheets(), id);
  assert.equal(settings._rows.length, 1 + 17);
  assert.equal(settings._rows[1][1], 'BOTH');
});

test('setupSheets refuses to overwrite an unexpected header', () => {
  const { ctx, gas } = loadBackend();
  const id = ctx.setupSheets();
  gas.SpreadsheetApp.openById(id).getSheetByName('Users')._rows[0][1] = 'something_else';
  assert.throws(() => ctx.setupSheets(), /unexpected header/);
});

test('setupDriveFolder creates a private folder and rejects a shared one', () => {
  const { ctx, gas } = loadBackend();
  const id = ctx.setupDriveFolder();
  assert.equal(ctx.setupDriveFolder(), id);
  gas.__drive.get(id)._viewers.push({ getEmail: () => 'x@example.invalid' });
  assert.throws(() => ctx.setupDriveFolder(), /shared/);
});

test('setupAll is re-runnable and does not regenerate keys', () => {
  const { ctx, gas } = loadBackend();
  const first = ctx.setupAll();
  const keys = gas.__props.getProperties();
  const second = ctx.setupAll();
  assert.equal(first.keysCreated, true);
  assert.equal(second.keysCreated, false);
  assert.equal(second.sheetId, first.sheetId);
  assert.equal(second.folderId, first.folderId);
  for (const k of KEY_NAMES) assert.equal(gas.__props.getProperty(k), keys[k]);
});

test('setupAll stops when only some keys exist', () => {
  const { ctx, gas } = loadBackend();
  ctx.setupKeys();
  gas.__props.deleteProperty('SESSION_KEY');
  assert.throws(() => ctx.setupAll(), /Some keys are missing \(SESSION_KEY\)/);
});

test('setupAll refuses a shared spreadsheet', () => {
  const { ctx, gas } = loadBackend();
  const { sheetId } = ctx.setupAll();
  gas.__drive.get(sheetId)._access = 'ANYONE_WITH_LINK';
  assert.throws(() => ctx.setupAll(), /Spreadsheet is shared/);
});

test('checkSetup reports status without key values', () => {
  const { ctx, gas } = loadBackend();
  ctx.setupAll();
  const status = ctx.checkSetup();
  assert.match(status.keys.ENC_KEY_v1, /^present, fingerprint [0-9a-f]{12}$/);
  assert.equal(status.oauthClientId, 'MISSING');
  const text = JSON.stringify(status);
  for (const k of KEY_NAMES) assert.ok(!text.includes(gas.__props.getProperty(k)));
});

test('safeCell_ neutralises formula injection', () => {
  const { ctx } = loadBackend();
  for (const bad of ['=HYPERLINK("x")', '+1', '-1+2', '@SUM(A1)', '\t=1', '\r=1']) {
    assert.equal(ctx.safeCell_(bad), "'" + bad);
  }
  assert.equal(ctx.safeCell_('Flat A-101'), 'Flat A-101');
  assert.equal(ctx.safeCell_(42), 42);
});

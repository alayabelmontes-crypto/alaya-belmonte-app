'use strict';
/** Admin screens: settings, audit log, system status and integrity scan. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, auditRows, sheetRows, submit } = require('./helpers');

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const resident = makeUser(env, 'res@example.invalid', 'resident').token;
  const secretary = makeUser(env, 'sec@example.invalid', 'secretary').token;
  return { env, admin, resident, secretary };
}

test('adminGetSettings returns typed values; defaults show an empty app address', () => {
  const { env, admin } = world();
  const r = call(env, 'adminGetSettings', {}, admin);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.values.liftDeposit, 3000);
  assert.equal(r.data.values.approvalRule, 'ANY');
  assert.equal(r.data.values.autoApproveResidents, true);
  assert.equal(r.data.values.appUrl, '');
  assert.ok(r.data.defaultAppUrl.startsWith('https://'));
});

test('adminUpdateSettings writes only changes, takes effect at once and is audited', () => {
  const { env, admin } = world();
  const r = call(env, 'adminUpdateSettings', {
    settings: { liftDeposit: 5000, approvalRule: 'BOTH', detailedEmails: false, tenantMonthly: 4000, upiId: 'alayabelmonte@okaxis', upiName: '  Alaya   Belmonte ', maxUploadMb: 2 }
  }, admin);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.data.changed.sort(), ['approvalRule', 'detailedEmails', 'liftDeposit', 'tenantMonthly', 'upiId', 'upiName']);
  assert.equal(r.data.values.liftDeposit, 5000);
  assert.equal(env.ctx.getSettings_().liftDeposit, 5000, 'cache cleared');
  assert.equal(env.ctx.getSettings_().approvalRule, 'BOTH');
  assert.equal(env.ctx.getSettings_().upiId, 'alayabelmonte@okaxis');
  assert.equal(env.ctx.getSettings_().upiName, 'Alaya Belmonte', 'spaces tidied');
  const rows = sheetRows(env, 'Settings');
  assert.equal(rows.filter((x) => x[0] === 'liftDeposit').length, 1, 'updated in place');
  const a = auditRows(env).filter((x) => x[3] === 'settings_update');
  assert.equal(a.length, 1);

  const again = call(env, 'adminUpdateSettings', { settings: { liftDeposit: 5000 } }, admin);
  assert.deepEqual(again.data.changed, []);
  assert.equal(auditRows(env).filter((x) => x[3] === 'settings_update').length, 1, 'no-op not audited');

  const url = call(env, 'adminUpdateSettings', { settings: { appUrl: 'https://example.org/app/' } }, admin);
  assert.equal(url.data.values.appUrl, 'https://example.org/app');
  assert.equal(env.ctx.getSettings_().appUrl, 'https://example.org/app');
});

test('adminUpdateSettings rejects bad values and unknown keys without writing anything', () => {
  const { env, admin } = world();
  const bad = [
    { liftDeposit: -1 }, { liftDeposit: 2.5 }, { liftDeposit: '3000' }, { maxUploadMb: 5 },
    { photoRetentionDays: 5 }, { approvalRule: 'ALL' }, { detailedEmails: 'yes' },
    { appUrl: 'http://example.org' }, { appUrl: 'javascript:alert(1)' }, { appUrl: 'https://a b' },
    { secretKey: 'x' }, { upiId: 'not a upi' }, { upiId: 'a@b' }, { upiName: '<b>x</b>' }, { upiName: 'x'.repeat(61) },
    { yearlyDiscountMonths: 12 }, { ownerMonthly: -5 }, { maintenanceMonthly: 1500 }
  ];
  for (const settings of bad) {
    const r = call(env, 'adminUpdateSettings', { settings: Object.assign({ liftDeposit: 4000 }, settings) }, admin);
    assert.equal(r.ok, false, JSON.stringify(settings));
    assert.equal(r.error.code, 400);
  }
  assert.equal(call(env, 'adminUpdateSettings', { settings: {} }, admin).error.code, 400);
  assert.equal(env.ctx.getSettings_().liftDeposit, 3000, 'nothing written on a failed update');
});

test('adminAuditLog: newest first, decrypted, filtered, paged, with actor names', () => {
  const { env, admin, resident, secretary } = world();
  const app = submit(env, resident, 'issue').data.appNo;
  call(env, 'issueUpdate', { appNo: app, action: 'update', note: 'Plumber called' }, secretary);
  call(env, 'adminUpdateSettings', { settings: { liftDeposit: 4500 } }, admin);

  const r = call(env, 'adminAuditLog', {}, admin);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.items[0].action, 'settings_update');
  assert.deepEqual(r.data.items[0].details.liftDeposit, { from: '3000', to: '4500' });
  assert.equal(r.data.items[0].actorEmail, 'admin@example.invalid');
  assert.ok(r.data.actions.includes('login'));
  assert.equal(r.data.total, auditRows(env).length);

  const byApp = call(env, 'adminAuditLog', { appNo: app.toLowerCase() }, admin).data;
  assert.ok(byApp.items.length >= 2 && byApp.items.every((i) => i.appNo === app));
  const byAction = call(env, 'adminAuditLog', { action: 'login' }, admin).data;
  assert.ok(byAction.items.every((i) => i.action === 'login'));
  const byEmail = call(env, 'adminAuditLog', { email: 'SEC@example.invalid' }, admin).data;
  assert.ok(byEmail.items.length && byEmail.items.every((i) => i.actorEmail === 'sec@example.invalid'));
  const future = call(env, 'adminAuditLog', { from: '2999-01-01' }, admin).data;
  assert.equal(future.total, 0);
  assert.equal(call(env, 'adminAuditLog', { page: 99 }, admin).data.items.length, 0);
  assert.equal(call(env, 'adminAuditLog', { action: 'DROP TABLE' }, admin).error.code, 400);
});

test('adminSystemStatus reports keys, tabs, privacy, retention and counts without key values', () => {
  const { env, admin } = world();
  env.ctx.runRetention();
  const r = call(env, 'adminSystemStatus', {}, admin);
  assert.equal(r.ok, true, JSON.stringify(r));
  const s = r.data;
  assert.equal(s.keys.present, true);
  assert.ok(s.spreadsheet.tabs.length >= 5);
  assert.ok(s.spreadsheet.tabs.filter((t) => t.name === 'Users').every((t) => t.ok));
  assert.equal(typeof s.spreadsheet.private, 'boolean');
  assert.equal(s.users.admins, 1);
  assert.equal(s.users.total, 3);
  assert.ok(s.retention.lastRun && s.retention.lastRun.deleted === 0);
  assert.equal(s.email.remainingToday, env.gas.__mailQuota);
  const text = JSON.stringify(s);
  const props = env.gas.__props.getProperties();
  for (const name of Object.values(env.ctx.CONFIG.KEYS)) {
    for (const [k, v] of Object.entries(props)) {
      if (k.startsWith(name)) assert.ok(!text.includes(String(v)), 'no key values: ' + k);
    }
  }
});

test('adminIntegrityScan finds a tampered row and audits the scan', () => {
  const { env, admin, resident } = world();
  submit(env, resident, 'liftUsage');
  let r = call(env, 'adminIntegrityScan', {}, admin);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(r.data.checked >= 4);
  assert.deepEqual(r.data.failed, []);

  const sh = env.ctx.sheet_('Users');
  const roleCol = env.ctx.SHEETS.Users.indexOf('role') + 1;
  sh.getRange(3, roleCol, 1, 1).setValues([['admin']]);
  r = call(env, 'adminIntegrityScan', {}, admin);
  assert.equal(r.data.failed.length, 1);
  assert.equal(r.data.failed[0].tab, 'Users');
  assert.equal(r.data.failed[0].row, 3);
  const a = auditRows(env).filter((x) => x[3] === 'integrity_scan');
  assert.deepEqual(a.map((x) => x[5]), ['ok', 'problems']);
});

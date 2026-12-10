'use strict';
/** Excel exports for the committee and the admin backup. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, auditRows, sheetRows, submit, SAMPLE_FILES } = require('./helpers');

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const resident = makeUser(env, 'res@example.invalid', 'resident').token; // flat A-101
  const secretary = makeUser(env, 'sec@example.invalid', 'secretary').token;
  return { env, admin, resident, secretary };
}

test('exportApplications: full details for the filtered list, paged, audited', () => {
  const { env, resident, secretary } = world();
  const rent = submit(env, resident, 'rentAgreement').data.appNo;
  submit(env, resident, 'liftUsage');
  const issue = submit(env, resident, 'issue').data.appNo;
  call(env, 'issueUpdate', { appNo: issue, action: 'update', note: 'Plumber called' }, secretary);

  const all = call(env, 'exportApplications', { page: 1 }, secretary);
  assert.equal(all.ok, true, JSON.stringify(all));
  assert.equal(all.data.total, 3);
  assert.deepEqual(all.data.items.map((a) => a.appNo), [issue, 'AB-00002', rent], 'newest first');
  const r = all.data.items.find((a) => a.appNo === rent);
  assert.equal(r.applicant.email, 'res@example.invalid');
  assert.equal(r.fields.tenantName, 'Ravi Patel');
  assert.equal(r.files.length, 2);
  assert.ok(r.files[0].name && !('dataBase64' in r.files[0]), 'file names only');
  assert.equal(all.data.items[0].steps[0].note, 'Plumber called');

  const only = call(env, 'exportApplications', { type: 'issue', status: 'Open' }, secretary);
  assert.deepEqual(only.data.items.map((a) => a.appNo), [issue]);
  assert.ok(auditRows(env).some((a) => a[3] === 'export_applications'));
  assert.equal(call(env, 'exportApplications', {}, resident).error.code, 403);
});

test('exportDues: every payment of a year with details, voids included', () => {
  const { env, secretary } = world();
  const fy = env.ctx.currentFy_();
  const months = env.ctx.fyMonths_(fy);
  const a = call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: months[0], amount: 1500, mode: 'UPI', reference: 'U1', notes: 'office' }, secretary).data;
  call(env, 'recordDues', { fy, flatNo: 'B-202', plan: 'Yearly', amount: 16500, mode: 'Cheque', reference: '004512' }, secretary);
  call(env, 'voidDues', { paymentId: a.paymentId, reason: 'Wrong flat' }, secretary);
  const r = call(env, 'exportDues', { fy }, secretary);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.payments.length, 2);
  assert.equal(r.data.payments[0].status, 'Void');
  assert.equal(r.data.payments[0].voidReason, 'Wrong flat');
  assert.equal(r.data.payments[0].notes, 'office');
  assert.equal(r.data.year.flats.length, 168);
  assert.ok(auditRows(env).some((x) => x[3] === 'export_dues'));
});

test('adminExport: summary, users, applications, dues, audit and document bytes', () => {
  const { env, admin, resident, secretary } = world();
  const rent = submit(env, resident, 'rentAgreement').data.appNo;
  const fy = env.ctx.currentFy_();
  call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Yearly', amount: 16500, mode: 'Cash' }, secretary);

  const sum = call(env, 'adminExport', { part: 'summary' }, admin);
  assert.equal(sum.ok, true, JSON.stringify(sum));
  assert.equal(sum.data.counts.applications, 1);
  assert.equal(sum.data.counts.files, 2);
  assert.equal(sum.data.counts.users, 3);
  assert.ok(sum.data.fileBytes > 0);
  assert.equal(sum.data.society, 'Alaya Belmonte');

  const users = call(env, 'adminExport', { part: 'users', page: 1 }, admin).data;
  assert.deepEqual(users.items.map((u) => u.email).sort(), ['admin@example.invalid', 'res@example.invalid', 'sec@example.invalid']);

  const apps = call(env, 'adminExport', { part: 'applications' }, admin).data;
  assert.equal(apps.items[0].appNo, rent);
  const ids = apps.items[0].files.map((f) => f.fileId);

  const dues = call(env, 'adminExport', { part: 'dues' }, admin).data;
  assert.equal(dues.items[0].plan, 'Yearly');
  assert.equal(dues.items[0].mode, 'Cash');

  const audit = call(env, 'adminExport', { part: 'audit' }, admin).data;
  assert.ok(audit.total > 3);
  const submitRow = audit.items.find((x) => x.action === 'submit');
  assert.equal(submitRow.actor, 'res@example.invalid');
  assert.equal(submitRow.details.type, 'rentAgreement');

  const files = call(env, 'adminExport', { part: 'files', fileIds: ids.join(',') }, admin).data;
  assert.equal(files.files.length, 2);
  assert.deepEqual(files.remaining, []);
  assert.equal(files.files[0].dataBase64, SAMPLE_FILES['application/pdf']);
  assert.equal(files.files[0].appNo, rent);

  // Bad ids, unknown parts and other roles are refused.
  assert.equal(call(env, 'adminExport', { part: 'files', fileIds: 'abc' }, admin).error.code, 400);
  assert.equal(call(env, 'adminExport', { part: 'files' }, admin).error.code, 400);
  assert.equal(call(env, 'adminExport', { part: 'keys' }, admin).error.code, 400);
  assert.equal(call(env, 'adminExport', { part: 'summary' }, secretary).error.code, 403);
  const missing = call(env, 'adminExport', { part: 'files', fileIds: 'f'.repeat(32) }, admin).data;
  assert.equal(missing.files[0].error, 'not available');
  assert.ok(auditRows(env).some((x) => x[3] === 'admin_export'));
  assert.ok(auditRows(env).some((x) => x[3] === 'admin_export_files'));
});

test('adminExport: a tampered document is reported, not returned', () => {
  const { env, admin, resident } = world();
  submit(env, resident, 'rentAgreement');
  const ids = call(env, 'adminExport', { part: 'applications' }, admin).data.items[0].files.map((f) => f.fileId);
  const rows = sheetRows(env, 'Files');
  const head = rows[0];
  rows[1][head.indexOf('sha256')] = '0'.repeat(64);
  const files = call(env, 'adminExport', { part: 'files', fileIds: ids.join(',') }, admin).data.files;
  assert.equal(files.filter((f) => f.error).length, 1);
  assert.ok(!files.find((f) => f.error).dataBase64);
});

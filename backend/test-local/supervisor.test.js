'use strict';
/** Supervisor screen: approved stickers only, flat and vehicle details only. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, auditRows, submit } = require('./helpers');

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const resident = makeUser(env, 'res@example.invalid', 'resident').token;
  const chairman = makeUser(env, 'chair@example.invalid', 'chairman').token;
  const supervisor = makeUser(env, 'sup@example.invalid', 'supervisor').token;
  return { env, admin, resident, chairman, supervisor };
}

test('only approved vehicle stickers, with no personal data', () => {
  const { env, resident, chairman, supervisor } = world();
  const approved = submit(env, resident, 'vehicleSticker').data.appNo;
  submit(env, resident, 'vehicleSticker'); // still pending
  const lift = submit(env, resident, 'liftUsage').data.appNo;
  call(env, 'decide', { appNo: approved, chairmanDecision: 'Approved', paymentStatus: 'Verified' }, chairman);
  call(env, 'decide', { appNo: lift, chairmanDecision: 'Approved' }, chairman);

  const res = call(env, 'supervisorList', {}, supervisor);
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.data.items.length, 1);
  const item = res.data.items[0];
  assert.deepEqual(Object.keys(item).sort(), [
    'appNo', 'approvedAt', 'colour', 'flatNo', 'issuedAt', 'makeModel', 'stickerStatus', 'supervisorRemarks', 'vehicleNumber', 'vehicleType',
  ]);
  assert.equal(item.flatNo, 'A-101');
  assert.equal(item.vehicleNumber, 'GJ01AB1234');
  const text = JSON.stringify(res.data);
  assert.ok(!/res@example|Test Person|98765/.test(text), 'no name, email or mobile');
});

test('supervisor cannot read the application, its files or the committee list', () => {
  const { env, resident, chairman, supervisor } = world();
  const sub = submit(env, resident, 'vehicleSticker').data;
  call(env, 'decide', { appNo: sub.appNo, chairmanDecision: 'Approved', paymentStatus: 'Verified' }, chairman);
  assert.equal(call(env, 'getApplication', { appNo: sub.appNo }, supervisor).error.code, 403);
  assert.equal(call(env, 'getFileToken', { fileId: sub.application.files[0].id }, supervisor).error.code, 403);
  assert.equal(call(env, 'listApplications', {}, supervisor).error.code, 403);
});

test('marking issued: status, remark, history, audit; filter by status', () => {
  const { env, resident, chairman, supervisor } = world();
  const appNo = submit(env, resident, 'vehicleSticker').data.appNo;
  call(env, 'decide', { appNo, chairmanDecision: 'Approved', paymentStatus: 'Verified' }, chairman);
  const up = call(env, 'updateSticker', { appNo, stickerStatus: 'Issued', remarks: 'Sticker no 145' }, supervisor);
  assert.equal(up.data.stickerStatus, 'Issued');
  assert.ok(up.data.issuedAt);
  assert.equal(call(env, 'supervisorList', { stickerStatus: 'Pending' }, supervisor).data.items.length, 0);
  assert.equal(call(env, 'supervisorList', { stickerStatus: 'Issued' }, supervisor).data.items.length, 1);
  const detail = call(env, 'getApplication', { appNo }, resident).data;
  assert.equal(detail.stickerStatus, 'Issued');
  assert.equal(detail.supervisorRemarks, 'Sticker no 145');
  assert.ok(auditRows(env).some((r) => r[3] === 'update_sticker' && r[4] === appNo));
});

test('cannot update a sticker that is not approved, or another type', () => {
  const { env, resident, chairman, supervisor } = world();
  const pending = submit(env, resident, 'vehicleSticker').data.appNo;
  assert.equal(call(env, 'updateSticker', { appNo: pending, stickerStatus: 'Issued' }, supervisor).error.code, 404);
  const lift = submit(env, resident, 'liftUsage').data.appNo;
  call(env, 'decide', { appNo: lift, chairmanDecision: 'Approved' }, chairman);
  assert.equal(call(env, 'updateSticker', { appNo: lift, stickerStatus: 'Issued' }, supervisor).error.code, 404);
  assert.equal(call(env, 'updateSticker', { appNo: pending, stickerStatus: 'Lost' }, supervisor).error.code, 400);
});

test('vehicle number formats', () => {
  const { env, resident } = world();
  const f = { vehicleType: '2-wheeler', makeModel: 'Honda Activa', colour: 'Grey' };
  const ok = (n) => call(env, 'submitApplication', { type: 'vehicleSticker', fields: { ...f, vehicleNumber: n } }, resident).error.message;
  // Without the RC book the error is about the document, which means the number itself passed.
  assert.match(ok('gj-05-xy-0042'), /RC book/);
  assert.match(ok('22 BH 1234 AA'), /RC book/);
  assert.match(ok('GJ1A1234'), /RC book/);
  for (const bad of ['GJ01AB12', 'G01AB1234', 'GJ01ABCD1234', '1234', 'HELLO']) {
    assert.match(ok(bad), /not valid/, bad);
  }
});

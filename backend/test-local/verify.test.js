'use strict';
/** "Verify" QR on approval letters, permits and maintenance receipts. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, auditRows, sampleFields, dateFromToday, submit } = require('./helpers');

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const resident = makeUser(env, 'res@example.invalid', 'resident').token;
  const secretary = makeUser(env, 'sec@example.invalid', 'secretary').token;
  const chairman = makeUser(env, 'chair@example.invalid', 'chairman').token;
  const security = makeUser(env, 'guard@example.invalid', 'security').token;
  const fy = env.ctx.currentFy_();
  const months = env.ctx.fyMonths_(fy);
  return { env, admin, resident, secretary, chairman, security, fy, months };
}

function flip(code) {
  const i = code.length - 3;
  return code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1);
}

test('approval letter: signed code only once approved; checks the live status', () => {
  const { env, resident, secretary, chairman, security } = world();
  const appNo = submit(env, resident, 'vehicleSticker').data.appNo;
  assert.equal(call(env, 'getApplication', { appNo }, resident).data.verifyCode, '', 'no code while pending');
  assert.equal(call(env, 'verifyDocument', { code: appNo }, chairman).data.result, 'notApproved');

  const d = call(env, 'decide', { appNo, decision: 'Approved' }, secretary).data;
  assert.match(d.verifyCode, /^ABV1\.AB-\d{5}\.[A-Za-z0-9_-]{43}$/);
  const res = call(env, 'verifyDocument', { code: d.verifyCode }, chairman).data;
  assert.equal(res.result, 'valid');
  assert.equal(res.kind, 'application');
  assert.equal(res.ref, appNo);
  assert.equal(res.flatNo, 'A-101');
  assert.equal(res.type, 'vehicleSticker');
  // A link (as in the QR) and a typed number work too.
  assert.equal(call(env, 'verifyDocument', { code: d.verifyCode }, secretary).data.result, 'valid');
  assert.equal(call(env, 'verifyDocument', { code: appNo.toLowerCase() }, chairman).data.result, 'valid');

  assert.equal(call(env, 'verifyDocument', { code: flip(d.verifyCode) }, chairman).data.result, 'invalid', 'edited signature');
  const other = d.verifyCode.replace(appNo, 'AB-99999');
  const forged = call(env, 'verifyDocument', { code: other }, chairman).data;
  assert.equal(forged.result, 'invalid', 'signature of another number');
  assert.equal(forged.flatNo, undefined, 'no details for a forged code');

  call(env, 'decide', { appNo, decision: 'Rejected' }, secretary);
  assert.equal(call(env, 'verifyDocument', { code: d.verifyCode }, chairman).data.result, 'rejected', 'old letter after a reject');

  assert.equal(call(env, 'verifyDocument', { code: 'AB-99999' }, chairman).data.result, 'notFound');
  assert.equal(call(env, 'verifyDocument', { code: 'hello' }, chairman).error.code, 400);
  assert.equal(call(env, 'verifyDocument', { code: appNo }, security).error.code, 403, 'guards use verifyPermit');
  assert.equal(call(env, 'verifyDocument', { code: appNo }, resident).error.code, 403);
  assert.ok(auditRows(env).some((r) => r[3] === 'verify_document' && r[5] === 'invalid'));
});

test('lift permit code is checked like the guard check', () => {
  const { env, resident, secretary, chairman } = world();
  const fields = { ...sampleFields('liftUsage'), shiftingDate: dateFromToday(0) };
  const appNo = submit(env, resident, 'liftUsage', { fields }).data.appNo;
  const d = call(env, 'decide', { appNo, decision: 'Approved', payment: { amount: 3000, mode: 'Cash' } }, secretary).data;
  const res = call(env, 'verifyDocument', { code: d.permit.code }, chairman).data;
  assert.equal(res.kind, 'permit');
  assert.equal(res.result, 'valid');
  assert.equal(res.timeSlot, '09:00-12:00');
});

test('maintenance receipt: valid while active, void after voiding, forged refused', () => {
  const { env, secretary, chairman, fy, months } = world();
  const p = call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: months[0], amount: 3000, mode: 'Cash' }, secretary).data;
  assert.match(p.verifyCode, /^ABV1\.MD-\d{5}\./);
  const res = call(env, 'verifyDocument', { code: p.verifyCode }, chairman).data;
  assert.equal(res.result, 'valid');
  assert.equal(res.kind, 'dues');
  assert.equal(res.flatNo, 'A-101');
  assert.equal(res.amount, 3000);
  assert.deepEqual([...res.months], [months[0]]);
  assert.equal(call(env, 'verifyDocument', { code: p.paymentId }, chairman).data.result, 'valid');
  assert.equal(call(env, 'verifyDocument', { code: flip(p.verifyCode) }, chairman).data.result, 'invalid');

  const v = call(env, 'voidDues', { paymentId: p.paymentId, reason: 'Entered twice' }, secretary).data;
  assert.equal(v.verifyCode, '', 'no code on a void receipt');
  assert.equal(call(env, 'verifyDocument', { code: p.verifyCode }, chairman).data.result, 'void');
  assert.equal(call(env, 'verifyDocument', { code: 'MD-99999' }, chairman).data.result, 'notFound');
});

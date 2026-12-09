'use strict';
/** Lift permits: created on approval, signed QR code, security check. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, auditRows, sampleFields, dateFromToday, submit } = require('./helpers');

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const resident = makeUser(env, 'res@example.invalid', 'resident').token;
  const secretary = makeUser(env, 'sec@example.invalid', 'secretary').token;
  const security = makeUser(env, 'guard@example.invalid', 'security').token;
  return { env, admin, resident, secretary, security };
}

function approvedLift(env, resident, secretary, shiftingDate) {
  const fields = { ...sampleFields('liftUsage'), shiftingDate };
  const appNo = submit(env, resident, 'liftUsage', { fields }).data.appNo;
  const d = call(env, 'decide', { appNo, decision: 'Approved', payment: { amount: 3000, mode: 'Cash' } }, secretary).data;
  assert.equal(d.permitStatus, 'Active');
  return d;
}

test('permit: today is valid; the guard sees flat and shifting details only', () => {
  const { env, resident, secretary, security } = world();
  const app = approvedLift(env, resident, secretary, dateFromToday(0));
  const res = call(env, 'verifyPermit', { code: app.permit.code }, security).data;
  assert.deepEqual(Object.keys(res).sort(), ['appNo', 'date', 'direction', 'flatNo', 'items', 'result', 'timeSlot']);
  assert.equal(res.result, 'valid');
  assert.equal(res.flatNo, 'A-101');
  assert.equal(res.timeSlot, '09:00-12:00');
  // Typed application number works too.
  assert.equal(call(env, 'verifyPermit', { code: app.appNo.toLowerCase() }, security).data.result, 'valid');
  assert.ok(auditRows(env).some((r) => r[3] === 'verify_permit' && r[5] === 'valid'));
});

test('permit: not yet, expired, cancelled, not approved', () => {
  const { env, resident, secretary, security } = world();
  const later = approvedLift(env, resident, secretary, dateFromToday(2));
  assert.equal(call(env, 'verifyPermit', { code: later.permit.code }, security).data.result, 'notYet');

  // Move the date into the past (through the backend so the row MAC stays valid).
  env.ctx.withLock_(() => {
    const a = env.ctx.loadApp_(later.appNo);
    a.payload.fields.shiftingDate = dateFromToday(-1);
    env.ctx.saveApp_(a);
  });
  const past = call(env, 'getApplication', { appNo: later.appNo }, secretary).data;
  assert.equal(call(env, 'verifyPermit', { code: past.permit.code }, security).data.result, 'expired');
  assert.equal(call(env, 'verifyPermit', { code: later.permit.code }, security).data.result, 'invalid', 'old date no longer verifies');

  call(env, 'decide', { appNo: later.appNo, decision: 'Rejected' }, secretary);
  assert.equal(call(env, 'verifyPermit', { code: later.appNo }, security).data.result, 'cancelled');

  const pending = submit(env, resident, 'liftUsage').data.appNo;
  assert.equal(call(env, 'verifyPermit', { code: pending }, security).data.result, 'notApproved');
});

test('permit: forged or unknown codes are refused without details', () => {
  const { env, resident, secretary, security } = world();
  const a = approvedLift(env, resident, secretary, dateFromToday(0));
  const b = submit(env, resident, 'liftUsage').data.appNo;
  const sig = a.permit.code.split('.')[2];
  const forged = call(env, 'verifyPermit', { code: `ABP1.${b}.${sig}` }, security).data;
  assert.deepEqual(forged, { result: 'invalid', appNo: b });
  const flipped = a.permit.code.slice(0, -1) + (a.permit.code.endsWith('A') ? 'B' : 'A');
  assert.equal(call(env, 'verifyPermit', { code: flipped }, security).data.result, 'invalid');
  assert.deepEqual(call(env, 'verifyPermit', { code: 'AB-09999' }, security).data, { result: 'notFound', appNo: 'AB-09999' });
  const sticker = submit(env, resident, 'vehicleSticker').data.appNo;
  assert.equal(call(env, 'verifyPermit', { code: sticker }, security).data.result, 'notFound', 'only lift permits');
  assert.equal(call(env, 'verifyPermit', { code: 'hello' }, security).error.code, 400);
});

test('permit: only the applicant and committee see the code', () => {
  const { env, resident, secretary } = world();
  const a = approvedLift(env, resident, secretary, dateFromToday(1));
  const own = call(env, 'getApplication', { appNo: a.appNo }, resident).data;
  assert.equal(own.permit.code, a.permit.code);
  const other = makeUser(env, 'other@example.invalid', 'resident').token;
  assert.equal(call(env, 'getApplication', { appNo: a.appNo }, other).error.code, 404);
});

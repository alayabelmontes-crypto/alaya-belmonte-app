'use strict';
/** Society maintenance dues: years, monthly / yearly payments, pending flats, voiding, receipts, access. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, auditRows, sheetRows } = require('./helpers');

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const resident = makeUser(env, 'res@example.invalid', 'resident').token; // flat A-101
  const secretary = makeUser(env, 'sec@example.invalid', 'secretary').token;
  sheetRows(env, 'Settings').find((r) => r[0] === 'appUrl')[1] = 'https://app.example.invalid';
  env.gas.__mails.length = 0;
  const fy = env.ctx.currentFy_();
  const months = env.ctx.fyMonths_(fy);
  return { env, admin, resident, secretary, fy, months };
}

test('dues: financial year helpers', () => {
  const { env } = world();
  assert.equal(env.ctx.fyOf_('2026-03-31'), '2025-26');
  assert.equal(env.ctx.fyOf_('2026-04-01'), '2026-27');
  assert.equal(env.ctx.fyOf_('2099-12-01'), '2099-00');
  assert.deepEqual([...env.ctx.fyMonths_('2026-27').slice(0, 2)], ['2026-04', '2026-05']);
  assert.equal(env.ctx.fyMonths_('2026-27')[11], '2027-03');
  assert.throws(() => env.ctx.fyMonths_('2026-28'));
});

test('dues: monthly and yearly payments; pending counts; no double payment', () => {
  const { env, secretary, fy, months } = world();
  let r = call(env, 'recordDues', { fy, flatNo: 'a 101', plan: 'Monthly', months: months[1] + ',' + months[0], amount: 3000, mode: 'UPI', reference: '1234', notes: 'Paid at office\nby owner' }, secretary);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.paymentId, 'MD-00001');
  assert.deepEqual(r.data.months, [months[0], months[1]], 'sorted');
  assert.equal(r.data.flatNo, 'A-101');
  assert.equal(call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: months[1], amount: 1500, mode: 'Cash' }, secretary).error.code, 409);
  assert.equal(call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Yearly', amount: 18000, mode: 'Cash' }, secretary).error.code, 409, 'yearly after monthly');
  assert.equal(call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: '', amount: 1, mode: 'Cash' }, secretary).error.code, 400);
  assert.equal(call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: '2001-04', amount: 1, mode: 'Cash' }, secretary).error.code, 400);
  assert.equal(call(env, 'recordDues', { fy, flatNo: 'Z-101', plan: 'Yearly', amount: 1, mode: 'Cash' }, secretary).error.code, 400);
  assert.equal(call(env, 'recordDues', { fy, flatNo: 'B-101', plan: 'Yearly', amount: 1, mode: 'Cash', receivedOn: '2099-01-01' }, secretary).error.code, 400, 'future date');
  r = call(env, 'recordDues', { fy, flatNo: 'B-101', plan: 'Yearly', amount: 18000, mode: 'Cheque' }, secretary);
  assert.match(r.error.message, /6-digit cheque number/, 'cheque number needed');
  r = call(env, 'recordDues', { fy, flatNo: 'B-101', plan: 'Yearly', amount: 18000, mode: 'Cheque', reference: '004512' }, secretary);
  assert.equal(r.data.months.length, 12);

  const o = call(env, 'duesOverview', {}, secretary).data;
  assert.equal(o.fy, fy);
  assert.equal(o.flats.length, 168);
  const a101 = o.flats.find((f) => f.flatNo === 'A-101');
  const b101 = o.flats.find((f) => f.flatNo === 'B-101');
  const c101 = o.flats.find((f) => f.flatNo === 'C-101');
  assert.deepEqual(a101.paid, [0, 1]);
  assert.equal(a101.pending, Math.max(0, o.dueCount - 2));
  assert.equal(b101.yearly, true);
  assert.equal(b101.pending, 0);
  assert.equal(c101.pending, o.dueCount);
  assert.equal(o.collected, 21000);
  // Sheet keeps only plain workflow columns; the reference and notes are encrypted.
  const row = sheetRows(env, 'Dues')[1];
  assert.ok(!row.join('|').includes('1234') && !row.join('|').includes('office'));
  assert.ok(auditRows(env).some((x) => x[3] === 'dues_record'));
});

test('dues: void with a reason; voided months become pending again', () => {
  const { env, secretary, resident, fy, months } = world();
  const id = call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: months[0], amount: 1500, mode: 'Cash' }, secretary).data.paymentId;
  assert.equal(call(env, 'voidDues', { paymentId: id }, secretary).error.code, 400, 'reason needed');
  const v = call(env, 'voidDues', { paymentId: id, reason: 'Entered for the wrong flat' }, secretary).data;
  assert.equal(v.status, 'Void');
  assert.equal(v.voidReason, 'Entered for the wrong flat');
  assert.equal(call(env, 'voidDues', { paymentId: id, reason: 'again' }, secretary).error.code, 409);
  const flat = call(env, 'duesFlat', { flatNo: 'A-101' }, secretary).data;
  assert.deepEqual(flat.paid, []);
  assert.equal(flat.payments.length, 1, 'committee sees void entries');
  assert.equal(call(env, 'duesFlat', {}, resident).data.payments.length, 0, 'residents see only valid receipts');
  assert.equal(call(env, 'duesPayment', { paymentId: id }, resident).error.code, 404);
  // The month can be paid again.
  assert.equal(call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: months[0], amount: 1500, mode: 'Cash' }, secretary).ok, true);
});

test('dues: residents see only their own flat; receipt email to the flat', () => {
  const { env, secretary, resident, fy, months } = world();
  const mine = call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: months[0], amount: 1500, mode: 'UPI', reference: 'UPI-77', notes: 'internal note' }, secretary).data;
  const theirs = call(env, 'recordDues', { fy, flatNo: 'B-101', plan: 'Yearly', amount: 18000, mode: 'Cash' }, secretary).data;
  const flat = call(env, 'duesFlat', { flatNo: 'B-101' }, resident).data;
  assert.equal(flat.flatNo, 'A-101', 'flatNo from a resident is ignored');
  assert.deepEqual(flat.paid, [0]);
  assert.equal(flat.payments[0].notes, undefined, 'committee notes are not shown to residents');
  assert.equal(flat.payments[0].reference, 'UPI-77');
  assert.equal(call(env, 'duesPayment', { paymentId: mine.paymentId }, resident).data.amount, 1500);
  assert.equal(call(env, 'duesPayment', { paymentId: theirs.paymentId }, resident).error.code, 404);
  const mail = env.gas.__mails.find((m) => m.to === 'res@example.invalid');
  assert.match(mail.subject, /maintenance receipt MD-00001 \(flat A-101\)/);
  assert.ok(mail.body.includes('https://app.example.invalid/dues/receipt/MD-00001'));
  assert.ok(mail.body.includes('₹1,500 (UPI, ref UPI-77)'));
  assert.ok(!mail.body.includes('internal note'));
});

test('dues: amounts from settings; a hand-edited row is detected; tab created when missing', () => {
  const { env, secretary, fy, months } = world();
  assert.deepEqual(call(env, 'duesOverview', {}, secretary).data.amounts, {
    owner: { monthly: 3000, yearly: 33000 }, tenant: { monthly: 3500, yearly: 38500 }, discountMonths: 1
  }, 'defaults: 11 months for the full year');
  sheetRows(env, 'Settings').find((r) => r[0] === 'ownerMonthly')[1] = '1500';
  sheetRows(env, 'Settings').find((r) => r[0] === 'yearlyDiscountMonths')[1] = '2';
  env.ctx.clearSettingsCache_();
  assert.deepEqual(call(env, 'duesOverview', {}, secretary).data.amounts.owner, { monthly: 1500, yearly: 15000 });
  call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: months[0], amount: 1500, mode: 'Cash' }, secretary);
  sheetRows(env, 'Dues')[1][5] = '15'; // amount edited in the Sheet
  const o = call(env, 'duesOverview', {}, secretary).data;
  assert.equal(o.tampered, 1);
  assert.equal(o.collected, 0);
  assert.equal(call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: months[1], amount: 1500, mode: 'Cash' }, secretary).error.code, 409);

  // An older deployment without the Dues tab: it is created on first use.
  const env2 = setupBackend({ owner: 'admin@example.invalid' });
  const ss = env2.gas.SpreadsheetApp.openById(env2.gas.PropertiesService.getScriptProperties().getProperty('SHEET_ID'));
  ss.deleteSheet(ss.getSheetByName('Dues'));
  const sec2 = makeUser(env2, 'sec@example.invalid', 'secretary').token;
  assert.equal(call(env2, 'duesOverview', {}, sec2).ok, true);
  assert.deepEqual(ss.getSheetByName('Dues')._rows[0], [...env2.ctx.SHEETS.Dues]);
});

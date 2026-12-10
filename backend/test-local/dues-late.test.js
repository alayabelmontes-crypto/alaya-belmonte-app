'use strict';
/**
 * Last dates and late fees: each month is due by the monthly due day, the
 * full year by its due date; after that a fee per day. The chairman or
 * secretary sets the rules; the server calculates the fee itself.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, auditRows, sheetRows, SAMPLE_FILES } = require('./helpers');

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const resident = makeUser(env, 'res@example.invalid', 'resident').token; // flat A-101
  const secretary = makeUser(env, 'sec@example.invalid', 'secretary').token;
  const chairman = makeUser(env, 'chair@example.invalid', 'chairman').token;
  env.gas.__mails.length = 0;
  // Last year: all its dates are in the past whatever day the tests run.
  const start = Number(env.ctx.currentFy_().slice(0, 4)) - 1;
  const fy = `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
  const months = env.ctx.fyMonths_(fy);
  return { env, admin, resident, secretary, chairman, start, fy, months };
}

test('late fee rules: due day, short months, the full-year date and the first month charged', () => {
  const { env } = world();
  const c = env.ctx;
  const rules = { monthlyDueDay: 10, yearlyDueDate: '04-30', monthlyLateFee: 50, yearlyLateFee: 100, lateFeeFrom: '' };
  assert.equal(c.monthDueOn_('2026-05', 10), '2026-05-10');
  assert.equal(c.monthDueOn_('2026-06', 31), '2026-06-30', 'a short month uses its last day');
  assert.equal(c.monthDueOn_('2027-02', 30), '2027-02-28');
  assert.equal(c.yearDueOn_('2026-27', '04-30'), '2026-04-30');
  assert.equal(c.yearDueOn_('2026-27', '01-15'), '2027-01-15', 'January to March is in the second calendar year');

  assert.equal(c.lateFeeFor_('2026-27', 'Monthly', ['2026-05'], '2026-05-10', rules).total, 0, 'on the last day: no fee');
  const one = c.lateFeeFor_('2026-27', 'Monthly', ['2026-05'], '2026-05-11', rules);
  assert.equal(one.total, 50);
  assert.deepEqual(JSON.parse(JSON.stringify(one.items)), [{ month: '2026-05', dueOn: '2026-05-10', days: 1, fee: 50 }]);

  // Two months paid on 22 June: May is 43 days late, June 12, July not due yet.
  const three = c.lateFeeFor_('2026-27', 'Monthly', ['2026-05', '2026-06', '2026-07'], '2026-06-22', rules);
  assert.equal(three.total, (43 + 12) * 50);
  assert.deepEqual([...three.items.map((i) => i.month)], ['2026-05', '2026-06']);

  assert.equal(c.lateFeeFor_('2026-27', 'Yearly', [], '2026-04-30', rules).total, 0);
  assert.equal(c.lateFeeFor_('2026-27', 'Yearly', [], '2026-05-05', rules).total, 5 * 100, 'the full year has its own fee');

  const from = { ...rules, lateFeeFrom: '2026-06' };
  assert.equal(c.lateFeeFor_('2026-27', 'Monthly', ['2026-05', '2026-06'], '2026-06-22', from).total, 12 * 50, 'months before lateFeeFrom are free');
  assert.equal(c.lateFeeFor_('2026-27', 'Yearly', [], '2026-05-05', from).total, 0);
  assert.equal(c.lateFeeFor_('2026-27', 'Monthly', ['2026-05'], '2026-09-01', { ...rules, monthlyLateFee: 0 }).total, 0, '0 = no late fee');
});

test('chairman and secretary set the last dates and late fees; residents cannot; values are checked', () => {
  const { env, admin, resident, secretary, chairman } = world();
  const got = call(env, 'duesSettings', {}, secretary).data;
  assert.deepEqual(got.values, {
    ownerMonthly: 3000, tenantMonthly: 3500, yearlyDiscountMonths: 1,
    monthlyDueDay: 10, yearlyDueDate: '04-30', monthlyLateFee: 50, yearlyLateFee: 50, lateFeeFrom: '',
  });
  assert.equal(got.canEdit, true);
  assert.equal(call(env, 'duesSettings', {}, admin).data.canEdit, true, 'the admin may change them too');
  assert.equal(call(env, 'duesSettings', {}, resident).error.code, 403);
  assert.equal(call(env, 'updateDuesSettings', { settings: { monthlyLateFee: 10 } }, resident).error.code, 403);

  const saved = call(env, 'updateDuesSettings', {
    settings: { monthlyDueDay: 5, yearlyDueDate: '05-15', monthlyLateFee: 25, yearlyLateFee: 200, lateFeeFrom: '2026-04', ownerMonthly: 3200 },
  }, chairman);
  assert.equal(saved.ok, true, JSON.stringify(saved));
  assert.deepEqual([...saved.data.changed].sort(), ['lateFeeFrom', 'monthlyDueDay', 'monthlyLateFee', 'ownerMonthly', 'yearlyDueDate', 'yearlyLateFee']);
  assert.equal(saved.data.values.yearlyDueDate, '05-15');
  const audit = auditRows(env).filter((r) => r[3] === 'dues_settings_update');
  assert.equal(audit.length, 1);

  // Only the maintenance keys, and only sensible values.
  assert.equal(call(env, 'updateDuesSettings', { settings: { approvalRule: 'BOTH' } }, chairman).error.code, 400);
  assert.equal(call(env, 'updateDuesSettings', { settings: { monthlyDueDay: 0 } }, chairman).error.code, 400);
  assert.equal(call(env, 'updateDuesSettings', { settings: { monthlyDueDay: 32 } }, chairman).error.code, 400);
  assert.equal(call(env, 'updateDuesSettings', { settings: { yearlyDueDate: '02-30' } }, chairman).error.code, 400);
  assert.equal(call(env, 'updateDuesSettings', { settings: { yearlyDueDate: '4-30' } }, chairman).error.code, 400);
  assert.equal(call(env, 'updateDuesSettings', { settings: { monthlyLateFee: -5 } }, chairman).error.code, 400);
  assert.equal(call(env, 'updateDuesSettings', { settings: { lateFeeFrom: 'April' } }, chairman).error.code, 400);
  assert.equal(call(env, 'updateDuesSettings', { settings: {} }, chairman).error.code, 400);

  // The flat screen carries the rules for the app.
  assert.deepEqual({ ...call(env, 'duesFlat', {}, resident).data.rules }, {
    monthlyDueDay: 5, yearlyDueDate: '05-15', monthlyLateFee: 25, yearlyLateFee: 200, lateFeeFrom: '2026-04',
  });
});

test('a date Sheets made of "04-30" or "2026-12" is read back as written', () => {
  const { env } = world();
  const rows = sheetRows(env, 'Settings');
  rows.find((r) => r[0] === 'yearlyDueDate')[1] = new Date(Date.UTC(2026, 3, 30));
  rows.find((r) => r[0] === 'lateFeeFrom')[1] = new Date(Date.UTC(2026, 11, 1));
  env.ctx.clearSettingsCache_();
  const s = env.ctx.getSettings_();
  assert.equal(s.yearlyDueDate, '04-30');
  assert.equal(s.lateFeeFrom, '2026-12');
});

test('a resident paying late: the server adds the late fee; the receipt and email show it', () => {
  const w = world();
  const { env, resident, secretary, start, fy, months } = w;
  assert.equal(call(env, 'setOccupancy', { occupancy: 'Owner' }, resident).ok, true);
  // April and May paid on 15 May: April 35 days late, May 5.
  const r = call(env, 'submitDues', {
    fy, plan: 'Monthly', months: `${months[0]},${months[1]}`, mode: 'UPI', reference: '123456789012', paidOn: `${start}-05-15`,
  }, resident);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.lateFee, (35 + 5) * 50);
  assert.equal(r.data.amount, 6000 + 2000);
  assert.deepEqual([...r.data.lateDays], [`${months[0]}:35`, `${months[1]}:5`]);
  assert.match(env.gas.__mails.at(-1).body, /Includes late fee: Rs\.? ?2,?000|late fee/);

  const ok = call(env, 'reviewDues', { paymentId: r.data.paymentId, decision: 'Approve' }, secretary);
  assert.equal(ok.data.amount, 8000);
  assert.equal(ok.data.lateFee, 2000);

  // Paid on time: no fee.
  const onTime = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[2], mode: 'Cash', reference: '57', paidOn: `${start}-06-10` }, resident);
  assert.equal(onTime.data.lateFee, 0);
  assert.equal(onTime.data.amount, 3000);
});

test('the full year paid late uses the full-year fee', () => {
  const w = world();
  const { env, resident, chairman, start, fy } = w;
  assert.equal(call(env, 'updateDuesSettings', { settings: { yearlyLateFee: 100 } }, chairman).ok, true);
  assert.equal(call(env, 'setOccupancy', { occupancy: 'Tenant' }, resident).ok, true);
  const r = call(env, 'submitDues', { fy, plan: 'Yearly', mode: 'UPI', reference: '123456789012', paidOn: `${start}-05-03` }, resident);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.lateFee, 3 * 100);
  assert.equal(r.data.amount, 3500 * 11 + 300);
});

test('the office records the late fee it collected (it may waive it); the calculated fee is kept', () => {
  const w = world();
  const { env, secretary, start, fy, months } = w;
  const waived = call(env, 'recordDues', {
    fy, flatNo: 'A-101', plan: 'Monthly', months: months[0], amount: 3000, lateFee: 0, mode: 'Cash', receivedOn: `${start}-04-20`,
  }, secretary);
  assert.equal(waived.ok, true, JSON.stringify(waived));
  assert.equal(waived.data.lateFee, 0);
  assert.equal(waived.data.lateFeeCalculated, 500);

  const charged = call(env, 'recordDues', {
    fy, flatNo: 'A-101', plan: 'Monthly', months: months[1], amount: 3500, lateFee: 500, mode: 'Cash', receivedOn: `${start}-05-20`,
  }, secretary);
  assert.equal(charged.data.lateFee, 500);
  assert.equal(charged.data.amount, 3500);

  const bad = call(env, 'recordDues', {
    fy, flatNo: 'A-101', plan: 'Monthly', months: months[2], amount: 500, lateFee: 500, mode: 'Cash', receivedOn: `${start}-06-20`,
  }, secretary);
  assert.equal(bad.error.code, 400);
});

test('home summary: the committee figures in one call; the year cache is cleared when a payment is written', () => {
  const { env, secretary, resident, chairman } = world();
  const c = env.ctx;
  const fy = c.currentFy_();
  const m = c.fyMonths_(fy);
  let s = call(env, 'homeSummary', {}, chairman).data;
  assert.equal(s.duesToConfirm, 0);
  const pendingBefore = s.duesPendingFlats;
  assert.ok(pendingBefore > 0);
  assert.equal(call(env, 'homeSummary', {}, resident).error.code, 403);

  // Paying every month so far for A-101 takes it off the pending list at once (cache cleared).
  const due = c.dueMonths_(fy);
  const r = call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: due.join(','), amount: 3000 * due.length, lateFee: 0, mode: 'Cash' }, secretary);
  assert.equal(r.ok, true, JSON.stringify(r));
  s = call(env, 'homeSummary', {}, chairman).data;
  assert.equal(s.duesPendingFlats, pendingBefore - 1);
  assert.ok(m.length === 12);

  assert.equal(call(env, 'setOccupancy', { occupancy: 'Tenant' }, resident).ok, true);
  assert.equal(call(env, 'duesFlat', { flatNo: 'A-101' }, chairman).data.occupancy.value, 'Tenant', 'occupancy cache cleared when a user is saved');
});

test('the admin approves too, and the office may add a file (optional) that the flat can open', () => {
  const { env, admin, resident, secretary, start, fy, months } = world();
  assert.equal(call(env, 'setOccupancy', { occupancy: 'Owner' }, resident).ok, true);
  const p = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[3], mode: 'Cash', reference: '57', paidOn: `${start}-07-05` }, resident).data;
  assert.equal(call(env, 'duesInbox', {}, admin).data.canReview, true);

  // Residents cannot upload office files; the admin (no flat) can.
  assert.equal(call(env, 'uploadDuesOfficeFile', { mimeType: 'application/pdf', fileName: 'x.pdf', dataBase64: SAMPLE_FILES['application/pdf'] }, resident).error.code, 403);
  const f = call(env, 'uploadDuesOfficeFile', { mimeType: 'application/pdf', fileName: 'bank.pdf', dataBase64: SAMPLE_FILES['application/pdf'] }, admin);
  assert.equal(f.ok, true, JSON.stringify(f));
  // Another person's staged file is refused.
  assert.equal(call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve', fileId: f.data.fileId }, secretary).error.code, 400);

  const ok = call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve', fileId: f.data.fileId }, admin);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.data.status, 'Active');
  assert.equal(ok.data.reviewedByRole, 'admin');
  assert.equal(ok.data.officeFileId, f.data.fileId);
  assert.equal(call(env, 'getFileToken', { fileId: f.data.fileId }, resident).ok, true, 'the flat can open it with the receipt');

  // Approving without a file still works; recording with one too.
  const p2 = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[4], mode: 'Cash', reference: '58', paidOn: `${start}-08-05` }, resident).data;
  assert.equal(call(env, 'reviewDues', { paymentId: p2.paymentId, decision: 'Approve' }, secretary).data.officeFileId, '');
  const f2 = call(env, 'uploadDuesOfficeFile', { mimeType: 'image/jpeg', fileName: 'cash.jpg', dataBase64: SAMPLE_FILES['image/jpeg'] }, secretary).data;
  const rec = call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: months[5], amount: 3000, lateFee: 0, mode: 'Cash', receivedOn: `${start}-09-05`, fileId: f2.fileId }, secretary);
  assert.equal(rec.data.officeFileId, f2.fileId);
  assert.equal(call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: months[6], amount: 3000, lateFee: 0, mode: 'Cash', receivedOn: `${start}-10-05`, fileId: f2.fileId }, secretary).error.code, 400, 'a file is used once');
});

test('flat page: the committee can approve there (canReview, mine); the overview shows waiting months and owner/tenant', () => {
  const { env, resident, chairman, start, fy, months } = world();
  assert.equal(call(env, 'setOccupancy', { occupancy: 'Tenant' }, resident).ok, true);
  const p = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[1], mode: 'Cash', reference: '57', paidOn: `${start}-05-05` }, resident).data;
  const flat = call(env, 'duesFlat', { fy, flatNo: 'A-101' }, chairman).data;
  assert.equal(flat.canReview, true);
  assert.equal(flat.payments.find((x) => x.paymentId === p.paymentId).mine, false);
  assert.equal(call(env, 'duesFlat', { fy }, resident).data.canReview, undefined);
  const a101 = call(env, 'duesOverview', { fy }, chairman).data.flats.find((f) => f.flatNo === 'A-101');
  assert.deepEqual([...a101.waiting], [1]);
  assert.equal(a101.occupancy, 'Tenant');
});

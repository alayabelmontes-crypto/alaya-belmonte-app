'use strict';
/** Committee dashboard: yearly totals only, cached, tamper-aware, committee only. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, sheetRows, submit, sampleFields } = require('./helpers');

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const resident = makeUser(env, 'res@example.invalid', 'resident').token; // flat A-101
  const secretary = makeUser(env, 'sec@example.invalid', 'secretary').token;
  const fy = env.ctx.currentFy_();
  const months = env.ctx.fyMonths_(fy);
  const thisMonth = env.ctx.todayIst_().slice(0, 7);
  return { env, admin, resident, secretary, fy, months, m: months.indexOf(thisMonth) };
}

test('dashboard: counts applications, complaints and maintenance for the year', () => {
  const { env, admin, resident, secretary, fy, months, m } = world();
  const lift = submit(env, resident, 'liftUsage').data.appNo;
  submit(env, resident, 'rentAgreement');
  const water = submit(env, resident, 'issue', { fields: { ...sampleFields('issue'), category: 'Water' } }).data.appNo;
  submit(env, resident, 'issue', { fields: { ...sampleFields('issue'), category: 'Lift' } });
  submit(env, resident, 'issue', { fields: { ...sampleFields('issue'), category: 'Water' } });

  assert.equal(call(env, 'decide', { appNo: lift, decision: 'Approved', payment: { amount: 3000, mode: 'UPI' } }, secretary).ok, true);
  assert.equal(call(env, 'issueUpdate', { appNo: water, action: 'resolve', note: 'Fixed' }, secretary).ok, true);
  assert.equal(call(env, 'issueFeedback', { appNo: water, resolved: true, rating: 4 }, resident).ok, true);
  assert.equal(call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: months[0], amount: 1500, mode: 'Cash' }, secretary).ok, true);
  assert.equal(call(env, 'recordDues', { fy, flatNo: 'B-101', plan: 'Yearly', amount: 16500, mode: 'Cash' }, secretary).ok, true);

  const r = call(env, 'dashboard', { fresh: true }, admin);
  assert.equal(r.ok, true, JSON.stringify(r));
  const d = r.data;
  assert.equal(d.fy, fy);
  assert.equal(d.applications.total, 5);
  assert.equal(d.applications.byMonth[m], 5);
  assert.deepEqual(d.applications.byType.map((t) => [t.type, t.count]), [['issue', 3], ['liftUsage', 1], ['rentAgreement', 1]]);
  assert.equal(d.applications.approved, 1);
  assert.equal(d.applications.pending, 1, 'issues are not counted as pending applications');
  assert.equal(d.complaints.total, 3);
  assert.equal(d.complaints.open, 2);
  assert.equal(d.complaints.resolved, 1);
  assert.deepEqual(d.complaints.byCategory.map((c) => [c.category, c.count]), [['Water', 2], ['Lift', 1]]);
  assert.equal(d.complaints.avgDays, 0);
  assert.equal(d.complaints.avgRating, 4);
  assert.equal(d.dues.flats, 168);
  assert.equal(d.dues.collected, 18000);
  assert.equal(d.dues.paidByMonth[0], 2);
  assert.equal(d.dues.paidByMonth[11], 1);
  assert.equal(d.dues.dueFlatMonths, 168 * d.dues.dueCount);
  assert.equal(d.dues.paidFlatMonths, 1 + d.dues.dueCount);
  assert.deepEqual(d.dues.byBlock.map((b) => b.block), ['A', 'B', 'C']);
  assert.equal(d.dues.byBlock[1].paidMonths, d.dues.dueCount);

  const text = JSON.stringify(d);
  for (const secret of ['res@example.invalid', 'A-101', sampleFields('issue').description]) {
    assert.ok(!text.includes(secret), 'no personal data: ' + secret);
  }
});

test('dashboard: cached until fresh is asked; edited rows are left out', () => {
  const { env, admin, resident } = world();
  submit(env, resident, 'liftUsage');
  assert.equal(call(env, 'dashboard', {}, admin).data.applications.total, 1);
  submit(env, resident, 'liftUsage');
  assert.equal(call(env, 'dashboard', {}, admin).data.applications.total, 1, 'cached');
  assert.equal(call(env, 'dashboard', { fresh: true }, admin).data.applications.total, 2);

  const rows = sheetRows(env, 'Applications');
  const head = rows[0];
  rows[1][head.indexOf('final_status')] = 'Approved';
  const d = call(env, 'dashboard', { fresh: true }, admin).data;
  assert.equal(d.applications.total, 1);
  assert.equal(d.applications.approved, 0);
  assert.equal(d.tampered, 1);
});

test('dashboard: other years and bad input', () => {
  const { env, admin, resident, secretary } = world();
  submit(env, resident, 'liftUsage');
  const d = call(env, 'dashboard', { fy: '2020-21' }, admin).data;
  assert.equal(d.applications.total, 0);
  assert.equal(d.dues.dueCount, 12);
  assert.equal(call(env, 'dashboard', { fy: '2020-22' }, admin).error.code, 400);
  assert.equal(call(env, 'dashboard', {}, resident).error.code, 403);
  assert.equal(call(env, 'dashboard', {}, secretary).ok, true);
});

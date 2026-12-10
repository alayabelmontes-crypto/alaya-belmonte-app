'use strict';
/**
 * Residents pay maintenance online: owner / tenant confirmed by the committee,
 * rates with the full-year discount, UPI reference or screenshot, approval
 * by the chairman or secretary only, and the chairman / secretary "resident mode".
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, auditRows, sheetRows, SAMPLE_FILES, upload } = require('./helpers');

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const resident = makeUser(env, 'res@example.invalid', 'resident').token; // flat A-101
  const secretary = makeUser(env, 'sec@example.invalid', 'secretary').token;
  const chairman = makeUser(env, 'chair@example.invalid', 'chairman').token;
  sheetRows(env, 'Settings').find((r) => r[0] === 'appUrl')[1] = 'https://app.example.invalid';
  sheetRows(env, 'Settings').find((r) => r[0] === 'upiId')[1] = 'alayabelmonte@okaxis';
  env.ctx.clearSettingsCache_();
  env.gas.__mails.length = 0;
  const fy = env.ctx.currentFy_();
  const months = env.ctx.fyMonths_(fy);
  const residentId = env.ctx.blindIndex('res@example.invalid');
  return { env, admin, resident, secretary, chairman, fy, months, residentId };
}

function confirmed(w, occupancy) {
  assert.equal(call(w.env, 'setOccupancy', { occupancy }, w.resident).ok, true);
  const r = call(w.env, 'confirmOccupancy', { userId: w.residentId, decision: 'Approve' }, w.secretary);
  assert.equal(r.ok, true, JSON.stringify(r));
}

function setFlat(env, email, flatNo) {
  env.ctx.withLock_(() => {
    const u = env.ctx.findUser_(env.ctx.blindIndex(email));
    u.profile.flatNo = flatNo;
    env.ctx.saveUser_(u);
  });
}

test('owner / tenant: chosen by the resident, confirmed once by the committee', () => {
  const w = world();
  const { env, resident, secretary, admin, residentId, fy } = w;
  let me = call(env, 'me', {}, resident).data;
  assert.equal(me.occupancy, '');
  assert.equal(me.occupancyVerified, false);
  assert.equal(me.mode, null);

  assert.equal(call(env, 'setOccupancy', { occupancy: 'Landlord' }, resident).error.code, 400);
  assert.deepEqual(call(env, 'setOccupancy', { occupancy: 'Tenant' }, resident).data, { occupancy: 'Tenant', verified: false });
  const flat = call(env, 'duesFlat', {}, resident).data;
  assert.deepEqual(flat.occupancy, { value: 'Tenant', verified: false });
  assert.deepEqual(flat.upi, { id: 'alayabelmonte@okaxis', name: 'Alaya Belmonte' });
  // The chairman and secretary are told, with a link straight to the request.
  const occMail = env.gas.__mails.find((m) => /owner or tenant to confirm/.test(m.subject));
  assert.ok(occMail, 'committee mailed about the choice');
  assert.match(occMail.body, /https:\/\/app\.example\.invalid\/dues\?review=occupancy/);

  const inbox = call(env, 'duesInbox', {}, admin).data;
  assert.equal(inbox.occupancy.length, 1);
  assert.equal(inbox.occupancy[0].flatNo, 'A-101');
  assert.equal(inbox.occupancy[0].occupancy, 'Tenant');
  assert.equal(inbox.canReview, false, 'admin cannot approve payments');
  assert.equal(call(env, 'duesInbox', {}, secretary).data.canReview, true);

  // Corrected and confirmed by the committee.
  const c = call(env, 'confirmOccupancy', { userId: residentId, decision: 'Approve', occupancy: 'Owner' }, secretary).data;
  assert.equal(c.occupancy, 'Owner');
  me = call(env, 'me', {}, resident).data;
  assert.equal(me.occupancy, 'Owner');
  assert.equal(me.occupancyVerified, true);
  assert.equal(call(env, 'duesInbox', {}, secretary).data.occupancy.length, 0);
  assert.deepEqual(call(env, 'duesFlat', { flatNo: 'A-101' }, secretary).data.occupancy, { value: 'Owner', verified: true });
  assert.equal(call(env, 'confirmOccupancy', { userId: env.ctx.blindIndex('nobody@example.invalid'), decision: 'Approve' }, secretary).error.code, 404);

  // Changing it needs a new confirmation; a rejection clears it.
  call(env, 'setOccupancy', { occupancy: 'Tenant' }, resident);
  assert.equal(call(env, 'me', {}, resident).data.occupancyVerified, false);
  assert.equal(call(env, 'confirmOccupancy', { userId: residentId, decision: 'Reject' }, secretary).ok, true);
  assert.equal(call(env, 'me', {}, resident).data.occupancy, '');
  assert.ok(auditRows(env).some((r) => r[3] === 'occupancy_confirm'));
  assert.ok(auditRows(env).some((r) => r[3] === 'occupancy_request'));
});

test('rates: owner 3000 / tenant 3500 a month; the full year at once is 11 months', () => {
  const w = world();
  const { env, resident, fy, months } = w;
  confirmed(w, 'Tenant');
  const two = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[1] + ',' + months[0], mode: 'UPI', reference: '412345678901' }, resident).data;
  assert.equal(two.amount, 7000);
  assert.equal(two.status, 'Pending');
  assert.deepEqual([...two.months], [months[0], months[1]]);
  assert.equal(two.occupancy, 'Tenant');
  assert.equal(two.notes, undefined);

  const w2 = world();
  confirmed(w2, 'Owner');
  const year = call(w2.env, 'submitDues', { fy: w2.fy, plan: 'Yearly', mode: 'Bank transfer', reference: 'NEFT-998877' }, w2.resident).data;
  assert.equal(year.amount, 33000);
  assert.equal(year.months.length, 12);

  const w3 = world();
  confirmed(w3, 'Tenant');
  assert.equal(call(w3.env, 'submitDues', { fy: w3.fy, plan: 'Yearly', mode: 'UPI', reference: '412345678901' }, w3.resident).data.amount, 38500);

  // The app cannot choose the amount, cash is for the office, and the rest is checked.
  const w4 = world();
  confirmed(w4, 'Owner');
  const s = (d) => call(w4.env, 'submitDues', Object.assign({ fy: w4.fy, plan: 'Monthly', months: w4.months[0], mode: 'UPI', reference: '412345678901' }, d), w4.resident);
  assert.equal(s({ amount: 1 }).error.code, 400, 'amount is not an input');
  assert.equal(s({ mode: 'Cash', reference: '57' }).ok, true, 'cash paid at the office can be reported');
  assert.equal(s({ mode: 'Card' }).error.code, 400);
  assert.equal(s({ reference: undefined }).error.code, 400, 'reference or screenshot needed');
  assert.equal(s({ reference: '<script>' }).error.code, 400);
  assert.equal(s({ paidOn: '2099-01-01' }).error.code, 400);
  assert.equal(s({ fy: '2001-02' }).error.code, 400);
  assert.equal(s({ months: '' }).error.code, 400);
  assert.equal(s({ proofFileId: 'f'.repeat(32), reference: undefined }).error.code, 400, 'unknown screenshot');

  // Rates of 0: online payment is refused.
  const w5 = world();
  confirmed(w5, 'Owner');
  sheetRows(w5.env, 'Settings').find((r) => r[0] === 'ownerMonthly')[1] = '0';
  w5.env.ctx.clearSettingsCache_();
  assert.equal(call(w5.env, 'submitDues', { fy: w5.fy, plan: 'Yearly', mode: 'UPI', reference: '412345678901' }, w5.resident).error.code, 409);
});

test('a reported payment waits for the chairman or secretary; approve gives the receipt', () => {
  const w = world();
  const { env, resident, secretary, chairman, admin, fy, months } = w;
  confirmed(w, 'Owner');
  const p = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0], mode: 'UPI', reference: '412345678901', paidOn: env.ctx.todayIst_() }, resident).data;
  assert.equal(p.paymentId, 'MD-00001');
  const mail = env.gas.__mails.find((m) => /payment to confirm/.test(m.subject));
  assert.ok(mail, 'committee told');
  assert.match(mail.to, /sec@example.invalid/);
  assert.match(mail.to, /chair@example.invalid/);
  assert.match(mail.body, /https:\/\/app\.example\.invalid\/dues\?review=MD-00001/, 'direct link to the payment');
  assert.doesNotMatch(mail.body, /Approving the payment also confirms/);

  // Waiting: not counted, shown to the resident, no receipt yet, the month cannot be paid twice.
  let flat = call(env, 'duesFlat', {}, resident).data;
  assert.deepEqual([...flat.paid], []);
  assert.deepEqual([...flat.waiting], [0]);
  assert.equal(flat.payments[0].status, 'Pending');
  assert.equal(call(env, 'duesOverview', {}, secretary).data.collected, 0);
  assert.equal(call(env, 'duesPayment', { paymentId: p.paymentId }, resident).error.code, 404);
  assert.equal(call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0], mode: 'UPI', reference: '412345678902' }, resident).error.code, 409);
  assert.equal(call(env, 'submitDues', { fy, plan: 'Yearly', mode: 'UPI', reference: '412345678902' }, resident).error.code, 409);
  const office = call(env, 'recordDues', { fy, flatNo: 'A-101', plan: 'Monthly', months: months[0], amount: 3000, mode: 'Cash' }, secretary);
  assert.equal(office.error.code, 409);
  assert.match(office.error.message, /waiting/);

  const inbox = call(env, 'duesInbox', {}, chairman).data;
  assert.equal(inbox.payments.length, 1);
  assert.equal(inbox.payments[0].reference, '412345678901');
  assert.equal(inbox.payments[0].submittedByResident, true);
  assert.equal(inbox.payments[0].mine, false);

  // Only the chairman and secretary decide.
  assert.equal(call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve' }, admin).error.code, 403);
  assert.equal(call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve' }, resident).error.code, 403);
  env.gas.__mails.length = 0;
  const ok = call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve' }, chairman).data;
  assert.equal(ok.status, 'Active');
  assert.equal(ok.reviewedByRole, 'chairman');
  assert.equal(ok.recordedByRole, 'chairman');
  assert.ok(env.gas.__mails.some((m) => /maintenance receipt MD-00001/.test(m.subject) && /res@example.invalid/.test(m.to)));
  assert.equal(call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Reject', reason: 'x' }, secretary).error.code, 409, 'reviewed once');

  flat = call(env, 'duesFlat', {}, resident).data;
  assert.deepEqual([...flat.paid], [0]);
  assert.deepEqual([...flat.waiting], []);
  assert.equal(call(env, 'duesPayment', { paymentId: p.paymentId }, resident).data.status, 'Active', 'receipt ready');
  assert.equal(call(env, 'duesOverview', {}, secretary).data.collected, 3000);
  assert.ok(auditRows(env).some((r) => r[3] === 'dues_submit'));
  assert.ok(auditRows(env).some((r) => r[3] === 'dues_review'));
});

test('paying before owner / tenant is confirmed: approving the payment confirms it', () => {
  const w = world();
  const { env, resident, secretary, chairman, residentId, fy, months } = w;
  // Nothing chosen and nothing sent: asked first.
  const none = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0], mode: 'UPI', reference: '412345678901' }, resident);
  assert.equal(none.error.code, 400);
  assert.match(none.error.message, /owner of the flat or a tenant/);

  // Chosen on the pay screen: the tenant rate, waiting for the committee.
  const p = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0] + ',' + months[1], mode: 'Cash', reference: '57', occupancy: 'Tenant' }, resident).data;
  assert.equal(p.amount, 7000);
  assert.equal(p.mode, 'Cash');
  assert.equal(p.occupancyUnconfirmed, true);
  let me = call(env, 'me', {}, resident).data;
  assert.equal(me.occupancy, 'Tenant');
  assert.equal(me.occupancyVerified, false);
  const mail = env.gas.__mails.find((m) => /payment to confirm/.test(m.subject));
  assert.match(mail.body, /Cash/);
  assert.match(mail.body, /Approving the payment also confirms this/);

  const box = call(env, 'duesInbox', {}, secretary).data;
  assert.equal(box.payments[0].occupancyUnconfirmed, true);
  assert.equal(box.occupancy.length, 1);

  // Approving confirms tenant too; the request leaves the list.
  const ok = call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve' }, chairman).data;
  assert.equal(ok.status, 'Active');
  assert.equal(ok.occupancyUnconfirmed, false);
  me = call(env, 'me', {}, resident).data;
  assert.equal(me.occupancyVerified, true);
  assert.equal(me.occupancy, 'Tenant');
  assert.equal(call(env, 'duesInbox', {}, secretary).data.occupancy.length, 0);
  assert.ok(auditRows(env).some((r) => r[3] === 'occupancy_confirm'));

  // Once confirmed, the app cannot change it through a payment.
  const later = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[2], mode: 'UPI', reference: '412345678903', occupancy: 'Owner' }, resident).data;
  assert.equal(later.occupancy, 'Tenant');
  assert.equal(later.amount, 3500);
  assert.equal(later.occupancyUnconfirmed, false);

  // Sent as one thing, then changed to another: approving is refused.
  const w2 = world();
  const q = call(w2.env, 'submitDues', { fy: w2.fy, plan: 'Monthly', months: w2.months[0], mode: 'UPI', reference: '412345678901', occupancy: 'Owner' }, w2.resident).data;
  call(w2.env, 'confirmOccupancy', { userId: w2.residentId, decision: 'Approve', occupancy: 'Tenant' }, w2.secretary);
  const clash = call(w2.env, 'reviewDues', { paymentId: q.paymentId, decision: 'Approve' }, w2.chairman);
  assert.equal(clash.error.code, 409);
  assert.match(clash.error.message, /Reject it/);
  assert.equal(call(w2.env, 'reviewDues', { paymentId: q.paymentId, decision: 'Reject', reason: 'Tenant rate applies' }, w2.chairman).ok, true);
  void residentId;
});

test('a rejected payment frees the months and tells the resident why', () => {
  const w = world();
  const { env, resident, secretary, fy, months } = w;
  confirmed(w, 'Owner');
  const p = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0], mode: 'UPI', reference: '412345678901' }, resident).data;
  assert.equal(call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Reject' }, secretary).error.code, 400, 'reason needed');
  env.gas.__mails.length = 0;
  const r = call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Reject', reason: 'No such UTR in the bank statement' }, secretary).data;
  assert.equal(r.status, 'Rejected');
  assert.equal(r.rejectReason, 'No such UTR in the bank statement');
  const mail = env.gas.__mails.find((m) => /not confirmed/.test(m.subject));
  assert.match(mail.body, /No such UTR/);
  const flat = call(env, 'duesFlat', {}, resident).data;
  assert.equal(flat.payments[0].status, 'Rejected');
  assert.deepEqual([...flat.waiting], []);
  assert.equal(call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0], mode: 'UPI', reference: '412345678909' }, resident).ok, true, 'can report again');
});

test('approving is refused when the office already recorded those months', () => {
  const w = world();
  const { env, resident, secretary, fy, months } = w;
  confirmed(w, 'Owner');
  const p = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0], mode: 'UPI', reference: '412345678901' }, resident).data;
  // Simulate a cash entry made before the check existed: write an Active row directly.
  env.ctx.withLock_(() => env.ctx.writeRow_('Dues', {
    payment_id: 'MD-00099', fy, flat_no: 'A-101', plan: 'Monthly', months: months[0], amount: '3000', status: 'Active',
    received_on: env.ctx.todayIst_(), created_at: env.ctx.nowIso_(), enc_details: env.ctx.encryptJson({ mode: 'Cash' })
  }));
  const r = call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve' }, secretary);
  assert.equal(r.error.code, 409);
  assert.match(r.error.message, /Reject this payment instead/);
});

test('payment screenshot: encrypted upload, seen by the committee and the flat only', () => {
  const w = world();
  const { env, resident, secretary, fy, months } = w;
  confirmed(w, 'Owner');
  const up = call(env, 'uploadDuesProof', { mimeType: 'image/png', fileName: 'upi.png', dataBase64: SAMPLE_FILES['image/png'] }, resident);
  assert.equal(up.ok, true, JSON.stringify(up));
  assert.equal(call(env, 'uploadDuesProof', { mimeType: 'image/png', dataBase64: SAMPLE_FILES['image/jpeg'] }, resident).error.code, 400, 'magic bytes');
  // An application document cannot be used as a payment screenshot, and the other way round.
  const appDoc = upload(env, resident, 'maintenance', 'photos').data.fileId;
  assert.equal(call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0], mode: 'UPI', proofFileId: appDoc }, resident).error.code, 400);

  const p = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0], mode: 'UPI', proofFileId: up.data.fileId }, resident).data;
  assert.equal(p.proofFileId, up.data.fileId);
  assert.equal(call(env, 'submitDues', { fy, plan: 'Monthly', months: months[1], mode: 'UPI', proofFileId: up.data.fileId }, resident).error.code, 400, 'used once');
  const files = sheetRows(env, 'Files').filter((r) => r[0] === up.data.fileId);
  assert.equal(files[0][1], p.paymentId, 'attached to the payment');

  const t = call(env, 'getFileToken', { fileId: up.data.fileId }, secretary);
  assert.equal(t.ok, true, JSON.stringify(t));
  const d = call(env, 'downloadFile', { token: t.data.token }, secretary).data;
  assert.equal(d.mimeType, 'image/png');
  assert.equal(call(env, 'getFileToken', { fileId: up.data.fileId }, resident).ok, true, 'own flat');
  const other = makeUser(env, 'other@example.invalid', 'resident').token;
  setFlat(env, 'other@example.invalid', 'B-101');
  assert.equal(call(env, 'getFileToken', { fileId: up.data.fileId }, other).error.code, 404);
  const supervisor = makeUser(env, 'sup@example.invalid', 'supervisor').token;
  assert.equal(call(env, 'getFileToken', { fileId: up.data.fileId }, supervisor).error.code, 403);

  // Kept while waiting; removed by the clean-up once reviewed and old.
  const old = new Date(Date.now() - 400 * 86400000).toISOString();
  sheetRows(env, 'Files').filter((r) => r[0] === up.data.fileId)[0][8] = old;
  assert.equal(env.ctx.runRetention(), 0, 'pending: kept');
  call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve' }, secretary);
  assert.equal(env.ctx.runRetention(), 1, 'reviewed and old: deleted');
});

test('chairman / secretary choose: act for the committee or as a resident of their flat', () => {
  const w = world();
  const { env, chairman, secretary, admin, fy, months } = w;
  let me = call(env, 'me', {}, chairman).data;
  assert.equal(me.mode, 'committee');
  // No flat linked yet.
  assert.equal(call(env, 'switchMode', { mode: 'resident' }, chairman).error.code, 409);
  setFlat(env, 'chair@example.invalid', 'B-101');
  const sw = call(env, 'switchMode', { mode: 'resident' }, chairman).data;
  assert.equal(sw.user.role, 'resident');
  assert.equal(sw.user.realRole, 'chairman');
  assert.equal(sw.user.mode, 'resident');
  const asResident = sw.token;
  // Resident screens work; committee screens do not.
  assert.equal(call(env, 'duesFlat', {}, asResident).data.flatNo, 'B-101');
  assert.equal(call(env, 'duesOverview', {}, asResident).error.code, 403);
  assert.equal(call(env, 'myApplications', {}, asResident).ok, true);

  // Pays like any resident; cannot confirm their own details or payment.
  assert.equal(call(env, 'setOccupancy', { occupancy: 'Owner' }, asResident).ok, true);
  const back = call(env, 'switchMode', { mode: 'committee' }, asResident).data;
  assert.equal(back.user.role, 'chairman');
  const chairId = env.ctx.blindIndex('chair@example.invalid');
  assert.equal(call(env, 'confirmOccupancy', { userId: chairId, decision: 'Approve' }, back.token).error.code, 403);
  assert.equal(call(env, 'confirmOccupancy', { userId: chairId, decision: 'Approve' }, secretary).ok, true);
  const p = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0], mode: 'UPI', reference: '412345678901' }, asResident).data;
  assert.equal(p.flatNo, 'B-101');
  assert.equal(call(env, 'duesInbox', {}, back.token).data.payments[0].mine, true);
  assert.equal(call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve' }, back.token).error.code, 403);
  assert.equal(call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve' }, secretary).ok, true);

  // Only the chairman and secretary have this choice; an admin uses "test as role".
  assert.equal(call(env, 'switchMode', { mode: 'resident' }, admin).error.code, 403);
  assert.equal(call(env, 'switchMode', { mode: 'admin' }, chairman).error.code, 400);
  me = call(env, 'me', {}, w.resident).data;
  assert.equal(me.mode, null);
  assert.ok(auditRows(env).some((r) => r[3] === 'mode_change'));
});

test('registration asks owner or tenant; it waits for the committee', () => {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const token = login(env, 'new@example.invalid').token;
  assert.equal(call(env, 'registerProfile', { name: 'New Person', mobile: '9876543210', flatNo: 'B-204', occupancy: 'Renter' }, token).error.code, 400);
  const reg = call(env, 'registerProfile', { name: 'New Person', mobile: '9876543210', flatNo: 'B-204', occupancy: 'Tenant' }, token).data;
  assert.equal(reg.status, 'approved', 'auto-approved resident');
  assert.equal(reg.occupancy, 'Tenant');
  assert.equal(reg.occupancyVerified, false);
  const inbox = call(env, 'duesInbox', {}, admin).data;
  assert.equal(inbox.occupancy.length, 1);
  assert.equal(inbox.occupancy[0].name, 'New Person');
  assert.equal(inbox.occupancy[0].flatNo, 'B-204');
});

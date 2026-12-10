'use strict';
/**
 * Residents report maintenance payments: owner / tenant as they said (the
 * admin can correct it), rates with the full-year discount, cash / cheque /
 * transfer / UPI with a reference or proof, approval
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
  // Late fees have their own tests (dues-late.test.js).
  sheetRows(env, 'Settings').find((r) => r[0] === 'monthlyLateFee')[1] = '0';
  sheetRows(env, 'Settings').find((r) => r[0] === 'yearlyLateFee')[1] = '0';
  env.ctx.clearSettingsCache_();
  env.gas.__mails.length = 0;
  const fy = env.ctx.currentFy_();
  const months = env.ctx.fyMonths_(fy);
  const residentId = env.ctx.blindIndex('res@example.invalid');
  return { env, admin, resident, secretary, chairman, fy, months, residentId };
}

function confirmed(w, occupancy) {
  assert.equal(call(w.env, 'setOccupancy', { occupancy }, w.resident).ok, true);
}

function setFlat(env, email, flatNo) {
  env.ctx.withLock_(() => {
    const u = env.ctx.findUser_(env.ctx.blindIndex(email));
    u.profile.flatNo = flatNo;
    env.ctx.saveUser_(u);
  });
}

test('owner / tenant: chosen by the resident, no confirmation; the admin can correct it', () => {
  const w = world();
  const { env, resident, secretary, admin, residentId } = w;
  let me = call(env, 'me', {}, resident).data;
  assert.equal(me.occupancy, '');
  assert.equal(me.mode, null);

  assert.equal(call(env, 'setOccupancy', { occupancy: 'Landlord' }, resident).error.code, 400);
  assert.deepEqual(call(env, 'setOccupancy', { occupancy: 'Tenant' }, resident).data, { occupancy: 'Tenant' });
  assert.deepEqual(call(env, 'duesFlat', {}, resident).data.occupancy, { value: 'Tenant' });
  assert.deepEqual(call(env, 'duesFlat', { flatNo: 'A-101' }, secretary).data.occupancy, { value: 'Tenant' });
  assert.equal(env.gas.__mails.length, 0, 'nobody is asked to confirm it');
  assert.equal(call(env, 'confirmOccupancy', { userId: residentId, decision: 'Approve' }, secretary).error.code, 400, 'no such action');
  const inbox = call(env, 'duesInbox', {}, admin).data;
  assert.equal(inbox.occupancy, undefined);
  assert.equal(inbox.canReview, true, 'the admin approves payments too');
  assert.equal(call(env, 'duesInbox', {}, secretary).data.canReview, true);

  // The admin corrects it on the user.
  const fix = call(env, 'adminSetUser', { userId: residentId, occupancy: 'Owner' }, admin);
  assert.equal(fix.ok, true, JSON.stringify(fix));
  assert.equal(fix.data.user.occupancy, 'Owner');
  me = call(env, 'me', {}, resident).data;
  assert.equal(me.occupancy, 'Owner');
  assert.equal(call(env, 'adminListUsers', {}, admin).data.users.find((u) => u.id === residentId).occupancy, 'Owner');
  assert.equal(call(env, 'adminSetUser', { userId: residentId, occupancy: 'Renter' }, admin).error.code, 400);
  assert.ok(auditRows(env).some((r) => r[3] === 'occupancy_change'));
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
  assert.match(s({ mode: 'Cheque', reference: '1312' }).error.message, /6-digit cheque number/);
  assert.match(s({ mode: 'Cheque', reference: '', proofFileId: '0123456789abcdef0123456789abcdef' }).error.message, /6-digit cheque number/);
  assert.match(s({ mode: 'Bank transfer', reference: '123' }).error.message, /at least 6/);
  assert.equal(s({ reference: undefined }).error.code, 400, 'reference or screenshot needed');
  assert.equal(s({ reference: '<script>' }).error.code, 400);
  assert.equal(s({ paidOn: '2099-01-01' }).error.code, 400);
  assert.equal(s({ fy: '2001-02' }).error.code, 400);
  assert.equal(s({ months: '' }).error.code, 400);
  assert.equal(s({ proofFileId: 'f'.repeat(32), reference: undefined }).error.code, 400, 'unknown screenshot');
  assert.equal(s({ mode: 'Cash', reference: undefined, months: w4.months[5] }).ok, true, 'cash needs no reference or photo');
  assert.equal(s({ mode: 'Bank transfer', reference: undefined, months: w4.months[6] }).error.code, 400, 'transfer needs a reference or photo');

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

  // The chairman, secretary or admin decides; never a resident.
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

test('owner / tenant asked on the pay screen when not given yet; cash reported for approval', () => {
  const w = world();
  const { env, resident, chairman, fy, months } = w;
  const none = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0], mode: 'Cash', reference: '57' }, resident);
  assert.equal(none.error.code, 400);
  assert.match(none.error.message, /owner of the flat or a tenant/);

  const p = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0] + ',' + months[1], mode: 'Cash', reference: '57', occupancy: 'Tenant' }, resident).data;
  assert.equal(p.amount, 7000);
  assert.equal(p.mode, 'Cash');
  assert.equal(p.status, 'Pending');
  assert.equal(call(env, 'me', {}, resident).data.occupancy, 'Tenant');
  const mail = env.gas.__mails.find((m) => /payment to confirm/.test(m.subject));
  assert.match(mail.body, /Cash/);
  assert.match(mail.body, /dues\?review=MD-00001/);

  // Given once: a payment cannot change it.
  const later = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[2], mode: 'Cheque', reference: '000123', occupancy: 'Owner' }, resident).data;
  assert.equal(later.occupancy, 'Tenant');
  assert.equal(later.amount, 3500);

  assert.equal(call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve' }, chairman).data.status, 'Active');
  assert.deepEqual([...call(env, 'duesFlat', {}, resident).data.paid], [0, 1]);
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

  // Pays like any resident; may approve their own payment, and that is marked.
  assert.equal(call(env, 'setOccupancy', { occupancy: 'Owner' }, asResident).ok, true);
  const back = call(env, 'switchMode', { mode: 'committee' }, asResident).data;
  assert.equal(back.user.role, 'chairman');
  const p = call(env, 'submitDues', { fy, plan: 'Monthly', months: months[0], mode: 'UPI', reference: '412345678901' }, asResident).data;
  assert.equal(p.flatNo, 'B-101');
  assert.equal(call(env, 'duesInbox', {}, back.token).data.payments[0].mine, true);
  const self = call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve' }, back.token);
  assert.equal(self.ok, true);
  assert.equal(self.data.status, 'Active');
  assert.equal(self.data.selfReviewed, true);
  assert.ok(auditRows(env).some((r) => r[3] === 'dues_review'));
  assert.equal(call(env, 'reviewDues', { paymentId: p.paymentId, decision: 'Approve' }, secretary).error.code, 409);

  // Only the chairman and secretary have this choice; an admin uses "test as role".
  assert.equal(call(env, 'switchMode', { mode: 'resident' }, admin).error.code, 403);
  assert.equal(call(env, 'switchMode', { mode: 'admin' }, chairman).error.code, 400);
  me = call(env, 'me', {}, w.resident).data;
  assert.equal(me.mode, null);
  assert.ok(auditRows(env).some((r) => r[3] === 'mode_change'));
});

test('registration asks owner or tenant; it is used at once', () => {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const token = login(env, 'new@example.invalid').token;
  assert.equal(call(env, 'registerProfile', { name: 'New Person', mobile: '9876543210', flatNo: 'B-204', occupancy: 'Renter' }, token).error.code, 400);
  const reg = call(env, 'registerProfile', { name: 'New Person', mobile: '9876543210', flatNo: 'B-204', occupancy: 'Tenant' }, token).data;
  assert.equal(reg.status, 'approved', 'auto-approved resident');
  assert.equal(reg.occupancy, 'Tenant');
  assert.equal(call(env, 'duesFlat', {}, token).data.occupancy.value, 'Tenant');
  const users = call(env, 'adminListUsers', {}, admin).data.users;
  assert.equal(users.find((u) => u.flatNo === 'B-204').occupancy, 'Tenant', 'the admin sees it');
});

test('admin repairs a payment whose status was changed by hand in the Sheet', () => {
  const w = world();
  const { env, resident, secretary, chairman, admin, months } = w;
  confirmed(w, 'Owner');
  const sent = call(env, 'submitDues', { fy: w.fy, plan: 'Monthly', months: months[0], mode: 'Cash', reference: 'R-77' }, resident);
  assert.equal(sent.ok, true, JSON.stringify(sent));
  const id = sent.data.paymentId;

  // Someone "approves" it by typing Active in the Sheet.
  const statusCol = env.ctx.SHEETS.Dues.indexOf('status');
  const row = sheetRows(env, 'Dues').find((r) => r[0] === id);
  row[statusCol] = 'Active';
  assert.equal(call(env, 'duesFlat', {}, resident).data.tampered, 1);

  const scan = call(env, 'adminIntegrityScan', {}, admin).data;
  assert.equal(scan.failed.length, 1);
  assert.deepEqual(scan.failed[0].dues, { flatNo: 'A-101', fy: w.fy, months: [months[0]], amount: 3000, status: 'Active' });

  assert.equal(call(env, 'adminRepairDues', { paymentId: id, action: 'review' }, secretary).error.code, 403);
  const fixed = call(env, 'adminRepairDues', { paymentId: id, action: 'review' }, admin);
  assert.equal(fixed.ok, true, JSON.stringify(fixed));
  assert.equal(fixed.data.status, 'Pending');
  assert.equal(call(env, 'adminRepairDues', { paymentId: id, action: 'review' }, admin).error.code, 409, 'nothing left to repair');

  const inbox = call(env, 'duesInbox', {}, secretary).data;
  assert.equal(inbox.tampered, 0);
  assert.deepEqual(inbox.payments.map((p) => p.paymentId), [id]);
  assert.equal(call(env, 'reviewDues', { paymentId: id, decision: 'Approve' }, chairman).data.status, 'Active');
  assert.equal(call(env, 'adminIntegrityScan', {}, admin).data.failed.length, 0);
  assert.ok(auditRows(env).some((a) => a[3] === 'dues_repair'));

  // A second one is cancelled instead.
  const two = call(env, 'submitDues', { fy: w.fy, plan: 'Monthly', months: months[1], mode: 'Cash', reference: 'R-78' }, resident).data.paymentId;
  sheetRows(env, 'Dues').find((r) => r[0] === two)[env.ctx.SHEETS.Dues.indexOf('amount')] = '30';
  const v = call(env, 'adminRepairDues', { paymentId: two, action: 'void' }, admin);
  assert.equal(v.data.status, 'Void');
  assert.equal(call(env, 'duesFlat', {}, resident).data.tampered, 0);
});

test('a month or date that Google Sheets turned into a real date still passes the integrity check', () => {
  const w = world();
  const { env, resident, secretary, admin, months } = w;
  confirmed(w, 'Owner');
  const id = call(env, 'submitDues', { fy: w.fy, plan: 'Monthly', months: months[0], mode: 'Cash', reference: 'R-9' }, resident).data.paymentId;
  const H = env.ctx.SHEETS.Dues;
  const row = sheetRows(env, 'Dues').find((r) => r[0] === id);
  // What Sheets does to "2026-04" and "2026-12-10" in a cell without plain-text format
  // (spreadsheet time zone Asia/Kolkata, UTC+5:30): a Date at local midnight.
  const istMidnight = (ymd) => new Date(Date.parse(ymd + 'T00:00:00Z') - 330 * 60 * 1000);
  row[H.indexOf('months')] = istMidnight(months[0] + '-01');
  row[H.indexOf('received_on')] = istMidnight(row[H.indexOf('received_on')]);
  assert.equal(call(env, 'adminIntegrityScan', {}, admin).data.failed.length, 0, 'not reported as tampered');
  const inbox = call(env, 'duesInbox', {}, secretary).data;
  assert.equal(inbox.tampered, 0);
  assert.deepEqual(inbox.payments.map((p) => p.months), [[months[0]]]);
  // A real change is still caught.
  row[H.indexOf('amount')] = '30';
  assert.equal(call(env, 'adminIntegrityScan', {}, admin).data.failed.length, 1);
});

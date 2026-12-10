'use strict';
/** Applications: submission rules, numbering, ownership, approval workflow, emails, tamper checks. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  setupBackend, call, login, makeUser, auditRows, sheetRows, sampleFields, dateFromToday, submit,
} = require('./helpers');

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const resident = makeUser(env, 'res@example.invalid', 'resident').token;
  const other = makeUser(env, 'other@example.invalid', 'resident').token;
  const chairman = makeUser(env, 'chair@example.invalid', 'chairman').token;
  const secretary = makeUser(env, 'sec@example.invalid', 'secretary').token;
  const supervisor = makeUser(env, 'sup@example.invalid', 'supervisor').token;
  env.ctx.withLock_(() => {
    const u = env.ctx.findUser_(env.ctx.blindIndex('res@example.invalid'));
    u.profile.name = 'Res Ident';
    u.profile.mobile = '9876543210';
    env.ctx.saveUser_(u);
  });
  setSetting(env, 'appUrl', 'https://app.example.invalid/');
  env.gas.__mails.length = 0;
  return { env, admin, resident, other, chairman, secretary, supervisor };
}

function setSetting(env, key, value) {
  const rows = sheetRows(env, 'Settings');
  const row = rows.find((r) => r[0] === key);
  row[1] = value;
}

test('submission: numbering AB-00001.., plain columns, encrypted payload', () => {
  const { env, resident } = world();
  const a = submit(env, resident, 'maintenance');
  const b = submit(env, resident, 'issue');
  assert.equal(a.ok, true, JSON.stringify(a));
  assert.equal(a.data.appNo, 'AB-00001');
  assert.equal(b.data.appNo, 'AB-00002');
  assert.equal(a.data.application.finalStatus, 'Pending');
  assert.equal(a.data.application.paymentStatus, 'Not Required', 'repair work needs no payment');
  assert.equal(b.data.application.issueStatus, 'Pending');
  assert.equal(b.data.application.finalStatus, '');

  const rows = sheetRows(env, 'Applications');
  const flat = JSON.stringify(rows);
  assert.ok(!flat.includes('Paint the bedroom'), 'form text must not be stored in plain text');
  assert.ok(!flat.includes('res@example.invalid'), 'email must not be stored in plain text');
  assert.ok(!flat.includes('A-101'), 'flat number must not be stored in plain text');
  assert.match(rows[1][15], /^v1:/);
  assert.ok(auditRows(env).some((r) => r[3] === 'submit' && r[4] === 'AB-00001'));
});

test('submission: vehicle number normalised, rent agreement needs no payment', () => {
  const { env, resident } = world();
  const v = submit(env, resident, 'vehicleSticker');
  assert.equal(v.data.application.fields.vehicleNumber, 'GJ01AB1234');
  assert.equal(v.data.application.stickerStatus, 'Pending');
  const r = submit(env, resident, 'rentAgreement');
  assert.equal(r.data.application.paymentStatus, 'Not Required');
  assert.equal(r.data.application.paymentDue, null);
  const l = submit(env, resident, 'liftUsage');
  assert.equal(l.data.application.paymentStatus, 'Pending', 'lift deposit');
  assert.equal(l.data.application.paymentDue, 3000);
  assert.equal(l.data.application.permitStatus, 'None');
  assert.equal(l.data.application.permit, null);
});

test('submission: lift deposit follows the setting', () => {
  const { env, resident } = world();
  setSetting(env, 'liftDeposit', '0');
  assert.equal(submit(env, resident, 'liftUsage').error.code, 400, 'no deposit: payment details refused');
  const l = submit(env, resident, 'liftUsage', { payment: null }).data.application;
  assert.equal(l.paymentStatus, 'Not Required');
  assert.equal(l.paymentDue, null);
  setSetting(env, 'liftDeposit', '2500');
  assert.equal(submit(env, resident, 'liftUsage').data.application.paymentDue, 2500);
  assert.deepEqual(call(env, 'me', {}, resident).data.society, { liftDeposit: 2500 });
});

test('submission: field validation', () => {
  const { env, resident } = world();
  const bad = (type, fields, files) => call(env, 'submitApplication', { type, fields, files }, resident);
  const f = sampleFields('maintenance');
  assert.equal(bad('maintenance', { ...f, workType: 'Demolition' }).error.code, 400);
  assert.equal(bad('maintenance', { ...f, description: '' }).error.code, 400);
  assert.equal(bad('maintenance', { ...f, description: 'x'.repeat(1001) }).error.code, 400);
  assert.equal(bad('maintenance', { ...f, startDate: dateFromToday(-1) }).error.code, 400);
  assert.equal(bad('maintenance', { ...f, startDate: '2026-02-30' }).error.code, 400);
  assert.equal(bad('maintenance', { ...f, endDate: dateFromToday(1) }).error.code, 400, 'end before start');
  assert.equal(bad('maintenance', { ...f, contractorMobile: '12345' }).error.code, 400);
  assert.equal(bad('maintenance', { ...f, extra: 'x' }).error.code, 400, 'unknown field');
  assert.equal(bad('maintenance', { ...f, description: { a: 1 } }).error.code, 400, 'non-string');
  const r = sampleFields('rentAgreement');
  assert.equal(bad('rentAgreement', { ...r, periodTo: r.periodFrom }).error.code, 400, 'to must be after from');
  assert.equal(bad('rentAgreement', { ...r, tenantName: '=HYPERLINK("x")' }).error.code, 400);
  assert.equal(bad('vehicleSticker', sampleFields('vehicleSticker')).error.code, 400, 'RC book required');
  assert.equal(bad('nope', {}).error.code, 400);
});

test('submission: a resident without a flat cannot apply', () => {
  const { env, admin } = world();
  const t = call(env, 'switchTestRole', { role: 'resident' }, admin).data.token;
  const res = submit(env, t, 'liftUsage');
  assert.equal(res.error.code, 409);
  // The admin may set their OWN flat (only that), then test as a resident.
  const me = call(env, 'me', {}, admin).data;
  assert.equal(call(env, 'adminSetUser', { userId: me.id, flatNo: 'B-202' }, admin).ok, true);
  assert.equal(call(env, 'adminSetUser', { userId: me.id, role: 'resident' }, admin).error.code, 409);
  const t2 = call(env, 'switchTestRole', { role: 'resident' }, admin).data.token;
  assert.equal(submit(env, t2, 'liftUsage').ok, true);
});

test('ownership: residents see only their own; others get 404', () => {
  const { env, resident, other, chairman } = world();
  const appNo = submit(env, resident, 'maintenance').data.appNo;
  submit(env, other, 'issue');
  const mine = call(env, 'myApplications', {}, resident).data.applications;
  assert.deepEqual(mine.map((a) => a.appNo), [appNo]);
  assert.equal(call(env, 'getApplication', { appNo }, other).error.code, 404);
  assert.equal(call(env, 'getApplication', { appNo: 'AB-99999' }, resident).error.code, 404);
  const own = call(env, 'getApplication', { appNo }, resident).data;
  assert.equal(own.applicant.email, 'res@example.invalid');
  assert.equal(own.can.chairman, false);
  const c = call(env, 'getApplication', { appNo }, chairman).data;
  assert.equal(c.can.chairman, true);
  assert.equal(c.can.secretary, false);
  assert.ok(auditRows(env).some((r) => r[3] === 'access_denied' && r[4] === appNo));
});

test('committee list: filters and paging', () => {
  const { env, resident, other, secretary } = world();
  for (let i = 0; i < 3; i++) submit(env, resident, 'liftUsage');
  submit(env, other, 'issue');
  const all = call(env, 'listApplications', {}, secretary).data;
  assert.equal(all.total, 4);
  assert.equal(all.items[0].appNo, 'AB-00004', 'newest first');
  assert.equal(call(env, 'listApplications', { type: 'issue' }, secretary).data.total, 1);
  assert.equal(call(env, 'listApplications', { flatNo: 'a-101' }, secretary).data.total, 4);
  assert.equal(call(env, 'listApplications', { flatNo: 'C-1404' }, secretary).data.total, 0);
  assert.equal(call(env, 'listApplications', { appNo: 'ab-00002' }, secretary).data.items[0].appNo, 'AB-00002');
  const p2 = call(env, 'listApplications', { page: 2, pageSize: 3 }, secretary).data;
  assert.equal(p2.items.length, 1);
  assert.equal(call(env, 'listApplications', { pageSize: 51 }, secretary).error.code, 400);
  assert.equal(call(env, 'listApplications', { status: 'Pending', type: 'liftUsage' }, secretary).data.total, 3);
  assert.equal(call(env, 'listApplications', { from: dateFromToday(1) }, secretary).data.total, 0);
});

const mailsTo = (env, to) => env.gas.__mails.filter((m) => m.to.split(',').includes(to));

test('workflow ANY: one approval + payment verified = Approved; one email per change', () => {
  const { env, resident, chairman, secretary } = world();
  const appNo = submit(env, resident, 'liftUsage').data.appNo;
  let d = call(env, 'decide', { appNo, chairmanDecision: 'Approved' }, chairman).data;
  assert.equal(d.finalStatus, 'Pending', 'payment still pending');
  assert.equal(mailsTo(env, 'res@example.invalid').length, 0);
  d = call(env, 'decide', { appNo, paymentStatus: 'Verified', remarks: 'Work hours 10 to 6' }, secretary).data;
  assert.equal(d.finalStatus, 'Approved');
  const mails = mailsTo(env, 'res@example.invalid');
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /AB-00001 is Approved/);
  assert.match(mails[0].body, /Work hours 10 to 6/);
  assert.ok(!mails[0].body.includes('Paint the bedroom'), 'only the receipt details, not the description');
  // Same status again: no new email.
  call(env, 'decide', { appNo, remarks: 'Updated remark' }, secretary);
  assert.equal(mailsTo(env, 'res@example.invalid').length, 1);
  assert.ok(auditRows(env).filter((r) => r[3] === 'decide').length >= 3);
});

test('single approval: decision + payment in one step, then receipt data and emails', () => {
  const { env, resident, chairman, secretary } = world();
  const appNo = submit(env, resident, 'liftUsage').data.appNo;
  // The chairman and secretary get every detail of the new application, with a link.
  const created = mailsTo(env, 'chair@example.invalid');
  assert.equal(created.length, 1);
  assert.ok(created[0].to.includes('sec@example.invalid'), 'one email to both');
  assert.match(created[0].subject, /new Lift usage \(shifting\) application AB-00001 \(flat A-101\)/);
  for (const text of ['Applicant: Res', 'Mobile: 98765', 'Email: res@example.invalid', 'Sofa and boxes',
    'Lift deposit to collect: ₹3,000', 'One approval', 'https://app.example.invalid/applications/AB-00001']) {
    assert.ok(created[0].body.includes(text), 'committee email has ' + text + '\n' + created[0].body);
  }

  assert.equal(call(env, 'decide', { appNo, decision: 'Approved' }, secretary).error.code, 400, 'payment first');
  assert.equal(call(env, 'decide', { appNo, decision: 'Approved', payment: { amount: 3000, mode: 'Gold' } }, secretary).error.code, 400);
  assert.equal(call(env, 'decide', { appNo, decision: 'Approved', payment: { amount: -1, mode: 'Cash' } }, secretary).error.code, 400);
  assert.equal(call(env, 'decide', { appNo, decision: 'Approved', payment: { amount: 3000, mode: 'Cash', extra: 1 } }, secretary).error.code, 400);
  const d = call(env, 'decide', {
    appNo, decision: 'Approved', payment: { amount: 3000, mode: 'UPI', reference: ' 4321 ' }, remarks: 'Use the service lift',
  }, secretary).data;
  assert.equal(d.finalStatus, 'Approved');
  assert.equal(d.secretaryDecision, 'Approved');
  assert.equal(d.chairmanDecision, 'Pending', 'one approval is enough');
  assert.equal(d.paymentStatus, 'Verified');
  assert.deepEqual({ ...d.payment, receivedAt: undefined }, { amount: 3000, mode: 'UPI', reference: '4321', recordedByRole: 'secretary', receivedAt: undefined });
  assert.equal(d.decidedByRole, 'secretary');
  assert.ok(d.approvedAt);
  assert.equal(d.permit.status, 'Active');
  assert.match(d.permit.code, /^ABP1\.AB-00001\.[A-Za-z0-9_-]{43}$/);

  // Applicant: the approved details, payment and links to the receipt and the application.
  const mail = mailsTo(env, 'res@example.invalid')[0];
  for (const text of ['Flat: A-101', 'Moving: In', 'Time slot: 09:00-12:00', 'Lift deposit received: ₹3,000 (UPI, ref 4321',
    'Approved by: Secretary', 'Use the service lift', '/applications/AB-00001/receipt', 'https://app.example.invalid/applications/AB-00001']) {
    assert.ok(mail.body.includes(text), 'applicant email has ' + text + '\n' + mail.body);
  }
  assert.ok(!mail.body.includes('Sofa'), 'items are not on the permit');
  // Committee: the outcome with all details.
  const outcome = mailsTo(env, 'chair@example.invalid')[1];
  assert.match(outcome.subject, /AB-00001 approved by the secretary/);
  assert.ok(outcome.body.includes('Sofa and boxes') && outcome.body.includes('₹3,000'));

  // Re-opening cancels the permit; approving again restores it.
  const reopened = call(env, 'decide', { appNo, decision: 'Pending' }, chairman).data;
  assert.equal(reopened.finalStatus, 'Pending');
  assert.equal(reopened.secretaryDecision, 'Pending', 'ANY: re-open resets both');
  assert.equal(reopened.permitStatus, 'Cancelled');
  assert.equal(sheetRows(env, 'Permits')[1][3], 'Cancelled');
  const again = call(env, 'decide', { appNo, decision: 'Approved' }, chairman).data;
  assert.equal(again.finalStatus, 'Approved', 'payment already verified');
  assert.equal(again.permitStatus, 'Active');
  assert.equal(sheetRows(env, 'Permits').length, 2, 'one permit row per application');
});

test('decision: admin decides for the committee; rejecting needs no payment', () => {
  const { env, resident, admin, chairman } = world();
  const a = submit(env, resident, 'vehicleSticker').data.appNo;
  const r = call(env, 'decide', { appNo: a, decision: 'Rejected', remarks: 'RC book unreadable' }, chairman).data;
  assert.equal(r.finalStatus, 'Rejected');
  assert.equal(r.decidedByRole, 'chairman');
  const rejectMail = mailsTo(env, 'res@example.invalid')[0];
  assert.match(rejectMail.body, /RC book unreadable/);
  assert.ok(!rejectMail.body.includes('receipt'));
  const b = submit(env, resident, 'rentAgreement').data.appNo;
  const d = call(env, 'decide', { appNo: b, decision: 'Approved' }, admin).data;
  assert.equal(d.chairmanDecision, 'Approved');
  assert.equal(d.secretaryDecision, 'Approved');
  assert.equal(call(env, 'decide', { appNo: b, payment: { amount: 10, mode: 'Cash' } }, admin).error.code, 400, 'no payment for rent');
});

test('emails: detailedEmails off sends only number and status', () => {
  const { env, resident, chairman } = world();
  setSetting(env, 'detailedEmails', 'false');
  const appNo = submit(env, resident, 'vehicleSticker').data.appNo;
  call(env, 'decide', { appNo, decision: 'Approved', payment: { amount: 200, mode: 'Cash' } }, chairman);
  for (const m of env.gas.__mails) {
    assert.ok(!/GJ 01|Swift|res@example.invalid\n|9876|Res Ident/.test(m.body), m.to + ': ' + m.body);
    assert.match(m.body, /https:\/\/app\.example\.invalid\//);
  }
});

test('emails: a vehicle sticker approval shows only the vehicle details', () => {
  const { env, resident, chairman } = world();
  const appNo = submit(env, resident, 'vehicleSticker').data.appNo;
  call(env, 'decide', { appNo, decision: 'Approved', payment: { amount: 200, mode: 'Cash' } }, chairman);
  const mail = mailsTo(env, 'res@example.invalid')[0];
  for (const text of ['Vehicle type: 4-wheeler', 'Vehicle number: GJ 01 AB 1234', 'Make and model: Maruti Swift', 'Colour: White', 'Sticker fee received: ₹200']) {
    assert.ok(mail.body.includes(text), text + '\n' + mail.body);
  }
  assert.ok(!mail.body.includes('9876'), 'no mobile');
});

test('workflow BOTH: needs both approvals', () => {
  const { env, resident, chairman, secretary } = world();
  setSetting(env, 'approvalRule', 'BOTH');
  const appNo = submit(env, resident, 'rentAgreement').data.appNo;
  const first = call(env, 'decide', { appNo, chairmanDecision: 'Approved' }, chairman).data;
  assert.equal(first.finalStatus, 'Pending');
  assert.equal(first.approvalRule, 'BOTH');
  assert.equal(first.myDecision, 'Approved', 'the chairman sees their own approval');
  assert.equal(first.verifyCode, '', 'no letter yet');
  assert.equal(call(env, 'getApplication', { appNo }, secretary).data.myDecision, 'Pending', 'the secretary still has to');
  const done = call(env, 'decide', { appNo, secretaryDecision: 'Approved' }, secretary).data;
  assert.equal(done.finalStatus, 'Approved');
  assert.ok(done.verifyCode, 'letter ready after both');
});

test('workflow: reject wins; payment rejected rejects', () => {
  const { env, resident, chairman, secretary } = world();
  const a = submit(env, resident, 'rentAgreement').data.appNo;
  call(env, 'decide', { appNo: a, chairmanDecision: 'Approved' }, chairman);
  assert.equal(call(env, 'decide', { appNo: a, secretaryDecision: 'Rejected' }, secretary).data.finalStatus, 'Rejected');
  const b = submit(env, resident, 'liftUsage').data.appNo;
  call(env, 'decide', { appNo: b, chairmanDecision: 'Approved' }, chairman);
  assert.equal(call(env, 'decide', { appNo: b, paymentStatus: 'Rejected' }, chairman).data.finalStatus, 'Rejected');
});

test('workflow: computeFinalStatus_ truth table', () => {
  const { env } = world();
  const f = env.ctx.computeFinalStatus_;
  assert.equal(f('Approved', 'Pending', 'Not Required', 'ANY'), 'Approved');
  assert.equal(f('Pending', 'Approved', 'Verified', 'ANY'), 'Approved');
  assert.equal(f('Approved', 'Pending', 'Pending', 'ANY'), 'Pending');
  assert.equal(f('Approved', 'Pending', 'Verified', 'BOTH'), 'Pending');
  assert.equal(f('Approved', 'Approved', 'Verified', 'BOTH'), 'Approved');
  assert.equal(f('Approved', 'Rejected', 'Verified', 'ANY'), 'Rejected');
  assert.equal(f('Approved', 'Approved', 'Rejected', 'ANY'), 'Rejected');
  assert.equal(f('Pending', 'Pending', 'Not Required', 'ANY'), 'Pending');
});

test('decide: role limits and payment rules', () => {
  const { env, resident, chairman, secretary, admin } = world();
  const appNo = submit(env, resident, 'rentAgreement').data.appNo;
  assert.equal(call(env, 'decide', { appNo, secretaryDecision: 'Approved' }, chairman).error.code, 403);
  assert.equal(call(env, 'decide', { appNo, chairmanDecision: 'Approved' }, secretary).error.code, 403);
  assert.equal(call(env, 'decide', { appNo, paymentStatus: 'Verified' }, chairman).error.code, 400, 'no payment for rent agreement');
  assert.equal(call(env, 'decide', { appNo }, chairman).error.code, 400, 'nothing to change');
  assert.equal(call(env, 'decide', { appNo, finalStatus: 'Approved' }, admin).error.code, 400, 'client cannot send final status');
  const m = submit(env, resident, 'liftUsage').data.appNo;
  assert.equal(call(env, 'decide', { appNo: m, paymentStatus: 'Not Required' }, admin).error.code, 400);
  const i = submit(env, resident, 'issue').data.appNo;
  assert.equal(call(env, 'decide', { appNo: i, chairmanDecision: 'Approved' }, chairman).error.code, 400);
  const both = call(env, 'decide', { appNo, chairmanDecision: 'Approved', secretaryDecision: 'Approved' }, admin).data;
  assert.equal(both.finalStatus, 'Approved');
});

test('workflow: sticker approval notifies the supervisor with flat and vehicle only', () => {
  const { env, resident, chairman } = world();
  const appNo = submit(env, resident, 'vehicleSticker').data.appNo;
  call(env, 'decide', { appNo, paymentStatus: 'Verified', chairmanDecision: 'Approved' }, chairman);
  const sup = env.gas.__mails.find((m) => m.to === 'sup@example.invalid');
  assert.ok(sup, 'supervisor email sent');
  assert.match(sup.body, /AB-00001/);
  assert.match(sup.body, /A-101/);
  assert.match(sup.body, /GJ 01 AB 1234/);
  assert.match(sup.body, /\/stickers/);
  assert.ok(!/res@example|9876|Res Ident/.test(sup.body), 'no personal data');
});

test('workflow: an approved application changed later loses its permit', () => {
  const { env, resident, chairman } = world();
  const appNo = submit(env, resident, 'liftUsage').data.appNo;
  const ok = call(env, 'decide', { appNo, decision: 'Approved', payment: { amount: 3000, mode: 'Cash' } }, chairman).data;
  assert.equal(ok.permitStatus, 'Active');
  const d = call(env, 'decide', { appNo, chairmanDecision: 'Rejected' }, chairman).data;
  assert.equal(d.finalStatus, 'Rejected');
  assert.equal(d.permitStatus, 'Cancelled');
});

test('email quota used up: the decision is still saved, email retried on next change', () => {
  const { env, resident, chairman } = world();
  env.gas.__mailQuota = 0;
  const appNo = submit(env, resident, 'rentAgreement').data.appNo;
  assert.equal(call(env, 'decide', { appNo, chairmanDecision: 'Approved' }, chairman).data.finalStatus, 'Approved');
  assert.equal(env.gas.__mails.length, 0);
  env.gas.__mailQuota = 10;
  call(env, 'decide', { appNo, remarks: 'ok' }, chairman);
  assert.equal(env.gas.__mails.length, 1, 'the missed email is sent on the next change');
  call(env, 'decide', { appNo, remarks: 'ok again' }, chairman);
  assert.equal(env.gas.__mails.length, 1, 'and only once');
});

test('tamper: a hand-edited Applications row is refused and logged', () => {
  const { env, resident, chairman } = world();
  const appNo = submit(env, resident, 'maintenance').data.appNo;
  const rows = sheetRows(env, 'Applications');
  rows[1][9] = 'Approved'; // final_status edited in the Sheet
  const res = call(env, 'getApplication', { appNo }, chairman);
  assert.equal(res.ok, false);
  assert.equal(res.error.code, 500);
  assert.ok(auditRows(env).some((r) => r[3] === 'tamper'));
  const list = call(env, 'listApplications', {}, chairman).data;
  assert.equal(list.items[0].tampered, true);
});

test('formula injection: free text stays encrypted, plain cells are safe', () => {
  const { env, resident } = world();
  const f = { ...sampleFields('issue'), description: '=IMPORTXML("http://x")', location: '+1 lobby' };
  const res = call(env, 'submitApplication', { type: 'issue', fields: f }, resident);
  assert.equal(res.ok, true);
  const flat = JSON.stringify(sheetRows(env, 'Applications'));
  assert.ok(!flat.includes('IMPORTXML'));
});

test('vehicle sticker: the fee is optional (approve with or without it)', () => {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const resident = makeUser(env, 'res@example.invalid', 'resident').token;
  const chairman = makeUser(env, 'chair@example.invalid', 'chairman').token;
  const a = submit(env, resident, 'vehicleSticker').data.appNo;
  let d = call(env, 'getApplication', { appNo: a }, chairman).data;
  assert.equal(d.paymentStatus, 'Pending');
  assert.equal(d.paymentApplicable, true);
  assert.equal(d.paymentOptional, true);
  const ok = call(env, 'decide', { appNo: a, decision: 'Approved' }, chairman);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.data.finalStatus, 'Approved');
  assert.equal(ok.data.paymentStatus, 'Not Required');
  const b = submit(env, resident, 'vehicleSticker').data.appNo;
  d = call(env, 'decide', { appNo: b, decision: 'Approved', payment: { amount: 200, mode: 'Cash' } }, chairman).data;
  assert.equal(d.finalStatus, 'Approved');
  assert.equal(d.paymentStatus, 'Verified');
  // The lift deposit stays required.
  const m = submit(env, resident, 'liftUsage').data.appNo;
  assert.equal(call(env, 'decide', { appNo: m, decision: 'Approved' }, chairman).error.code, 400);
});

test('repair work needs no payment; an older one still marked payment Pending can be approved', () => {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const resident = makeUser(env, 'res@example.invalid', 'resident').token;
  const chairman = makeUser(env, 'chair@example.invalid', 'chairman').token;
  const fresh = submit(env, resident, 'maintenance').data;
  assert.equal(fresh.application.paymentStatus, 'Not Required');
  assert.equal(call(env, 'decide', { appNo: fresh.appNo, decision: 'Approved' }, chairman).data.finalStatus, 'Approved');
  // Submitted when repair work still needed a fee.
  const old = submit(env, resident, 'maintenance').data.appNo;
  env.ctx.withLock_(() => { const app = env.ctx.loadApp_(old); app.row.payment_status = 'Pending'; env.ctx.saveApp_(app); });
  const d = call(env, 'getApplication', { appNo: old }, chairman).data;
  assert.equal(d.paymentStatus, 'Pending');
  assert.equal(d.paymentOptional, true);
  const ok = call(env, 'decide', { appNo: old, decision: 'Approved' }, chairman);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.data.finalStatus, 'Approved');
});

test('lift deposit: the resident pays and sends the payment details with the application', () => {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const resident = makeUser(env, 'res@example.invalid', 'resident').token;
  const chairman = makeUser(env, 'chair@example.invalid', 'chairman').token;
  const lift = (payment) => submit(env, resident, 'liftUsage', { payment });
  // Paying at the office: no details now; the committee enters them when approving.
  const office = lift(null);
  assert.equal(office.ok, true);
  assert.equal(office.data.application.paymentReport, null);
  assert.equal(office.data.application.paymentStatus, 'Pending');
  assert.equal(lift({ mode: 'UPI' }).error.code, 400, 'reference or screenshot');
  assert.equal(lift({ mode: 'Card', reference: '412345678901' }).error.code, 400);
  assert.equal(lift({ mode: 'Cheque', reference: '12345' }).error.code, 400);
  assert.equal(lift({ mode: 'UPI', reference: '412345678901', paidOn: '2999-01-01' }).error.code, 400);
  assert.equal(lift({ mode: 'UPI', reference: '<b>' }).error.code, 400);
  assert.equal(lift({ mode: 'UPI', reference: '412345678901', extra: 1 }).error.code, 400);
  const proof = call(env, 'uploadDuesProof', { mimeType: 'image/jpeg', dataBase64: require('./helpers').SAMPLE_FILES['image/jpeg'] }, resident).data.fileId;
  const ok = lift({ mode: 'UPI', reference: '412345678901', proofFileId: proof });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  const a = ok.data.application;
  assert.equal(a.paymentStatus, 'Pending', 'the committee still checks it');
  assert.equal(a.paymentReport.mode, 'UPI');
  assert.equal(a.paymentReport.reference, '412345678901');
  assert.equal(a.paymentReport.proofFileId, proof);
  assert.ok(a.files.some((f) => f.id === proof), 'screenshot attached to the application');
  // The committee sees it in the list and on the details page.
  const listed = call(env, 'listApplications', { status: 'ToAct' }, chairman).data.items.find((x) => x.appNo === ok.data.appNo);
  assert.equal(listed.paymentReported, true);
  assert.equal(call(env, 'getApplication', { appNo: ok.data.appNo }, chairman).data.paymentReport.reference, '412345678901');
  // A screenshot can be used once only.
  assert.equal(lift({ mode: 'UPI', proofFileId: proof }).error.code, 400);
  // Rent agreement: no payment details.
  assert.equal(submit(env, resident, 'rentAgreement', { payment: { mode: 'Cash', reference: 'R-1' } }).error.code, 400);
  // Sticker: optional.
  assert.equal(submit(env, resident, 'vehicleSticker').ok, true);
  assert.equal(submit(env, resident, 'vehicleSticker', { payment: { mode: 'Cash', reference: 'R-77' } }).data.application.paymentReport.reference, 'R-77');
  // A cheque needs its number; the photo is optional.
  assert.equal(lift({ mode: 'Cheque', proofFileId: call(env, 'uploadDuesProof', { mimeType: 'image/jpeg', dataBase64: require('./helpers').SAMPLE_FILES['image/jpeg'] }, resident).data.fileId }).error.code, 400);
  assert.equal(lift({ mode: 'Cheque', reference: '123456' }).ok, true);
  // UPI / bank transfer: a photo alone is enough. Cash: nothing needed, the committee confirms it.
  const shot = call(env, 'uploadDuesProof', { mimeType: 'image/jpeg', dataBase64: require('./helpers').SAMPLE_FILES['image/jpeg'] }, resident).data.fileId;
  assert.equal(lift({ mode: 'Bank transfer', proofFileId: shot }).ok, true, 'photo without reference');
  assert.equal(lift({ mode: 'Bank transfer' }).error.code, 400, 'transfer needs a reference or photo');
  const cash = lift({ mode: 'Cash' });
  assert.equal(cash.ok, true, 'cash with no reference or photo');
  // The chairman confirms the cash and approves: the permit is issued.
  const approved = call(env, 'decide', { appNo: cash.data.appNo, decision: 'Approved', payment: { amount: 2500, mode: 'Cash' } }, chairman);
  assert.equal(approved.ok, true, JSON.stringify(approved));
  assert.equal(approved.data.permitStatus, 'Active');
  // Paid at the office by cheque: the committee enters it while approving, cheque number required.
  const byCheque = (reference) => call(env, 'decide', { appNo: office.data.appNo, decision: 'Approved', payment: { amount: 2500, mode: 'Cheque', reference } }, chairman);
  assert.match(byCheque('').error.message, /6-digit cheque number/);
  assert.equal(byCheque('004512').data.permitStatus, 'Active');
});

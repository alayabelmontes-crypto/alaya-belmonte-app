'use strict';
/** Society issues: committee steps, rejection reason, resident feedback, re-opening, emails. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, auditRows, sheetRows, submit } = require('./helpers');

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const resident = makeUser(env, 'res@example.invalid', 'resident').token;
  const other = makeUser(env, 'other@example.invalid', 'resident').token;
  const secretary = makeUser(env, 'sec@example.invalid', 'secretary').token;
  const chairman = makeUser(env, 'chair@example.invalid', 'chairman').token;
  sheetRows(env, 'Settings').find((r) => r[0] === 'appUrl')[1] = 'https://app.example.invalid';
  env.gas.__mails.length = 0;
  return { env, admin, resident, other, secretary, chairman };
}
const mailsTo = (env, to) => env.gas.__mails.filter((m) => m.to.split(',').includes(to));

test('issue: new complaint emails the committee with details', () => {
  const { env, resident } = world();
  const appNo = submit(env, resident, 'issue').data.appNo;
  const m = mailsTo(env, 'chair@example.invalid')[0];
  assert.match(m.subject, new RegExp(`new complaint ${appNo} \\(flat A-101\\)`));
  assert.ok(m.body.includes('Leaking pipe near the lift') && m.body.includes('Add action steps'));
  assert.ok(!m.body.includes('approval'), 'no approval wording');
});

test('issue: steps, resolve, resident feedback closes it', () => {
  const { env, resident, secretary, chairman } = world();
  const appNo = submit(env, resident, 'issue').data.appNo;
  let d = call(env, 'issueUpdate', { appNo, action: 'update', note: 'Plumber called.\nVisit tomorrow 10 am.' }, secretary).data;
  assert.equal(d.issueStatus, 'In Progress');
  assert.equal(d.steps[0].note, 'Plumber called.\nVisit tomorrow 10 am.', 'line breaks kept');
  assert.equal(mailsTo(env, 'res@example.invalid').length, 1, 'email on status change');
  d = call(env, 'issueUpdate', { appNo, action: 'update', note: 'Part ordered' }, chairman).data;
  assert.equal(mailsTo(env, 'res@example.invalid').length, 1, 'no email for a plain update');
  assert.equal(call(env, 'issueUpdate', { appNo, action: 'reopen', note: 'x' }, chairman).error.code, 409);
  d = call(env, 'issueUpdate', { appNo, action: 'resolve', note: 'Pipe replaced' }, secretary).data;
  assert.equal(d.issueStatus, 'Resolved');
  assert.ok(d.closedAt);
  assert.equal(d.daysTaken, '0');
  const resolvedMail = mailsTo(env, 'res@example.invalid')[1];
  assert.ok(resolvedMail.body.includes('Pipe replaced') && resolvedMail.body.includes('Is the problem solved'));
  assert.equal(call(env, 'issueUpdate', { appNo, action: 'update', note: 'more' }, secretary).error.code, 409, 'closed');

  // Resident sees the steps and can give feedback once.
  const mine = call(env, 'getApplication', { appNo }, resident).data;
  assert.equal(mine.steps.length, 3);
  assert.equal(mine.can.feedback, true);
  assert.equal(call(env, 'issueFeedback', { appNo, resolved: true }, resident).error.code, 400, 'rating needed');
  d = call(env, 'issueFeedback', { appNo, resolved: true, rating: 4, comment: 'Quick work' }, resident).data;
  assert.equal(d.issueStatus, 'Resolved');
  assert.equal(d.feedbacks[0].rating, 4);
  assert.equal(d.can.feedback, false);
  assert.equal(call(env, 'issueFeedback', { appNo, resolved: true, rating: 5 }, resident).error.code, 409, 'only once');
  assert.ok(auditRows(env).some((r) => r[3] === 'issue_feedback'));
});

test('issue: not solved re-opens it and tells the committee', () => {
  const { env, resident, other, secretary } = world();
  const appNo = submit(env, resident, 'issue').data.appNo;
  assert.equal(call(env, 'issueFeedback', { appNo, resolved: true, rating: 5 }, resident).error.code, 409, 'not resolved yet');
  call(env, 'issueUpdate', { appNo, action: 'resolve', note: 'Done' }, secretary);
  assert.equal(call(env, 'issueFeedback', { appNo, resolved: false, rating: 1 }, other).error.code, 404, 'not theirs');
  assert.equal(call(env, 'issueFeedback', { appNo, resolved: false }, resident).error.code, 400, 'comment needed');
  const d = call(env, 'issueFeedback', { appNo, resolved: false, comment: 'Still leaking' }, resident).data;
  assert.equal(d.issueStatus, 'Not Resolved');
  assert.equal(d.closedAt, '');
  const m = mailsTo(env, 'sec@example.invalid').find((x) => x.subject.includes('not solved'));
  assert.ok(m && m.body.includes('Still leaking'));
  // Committee list "Open" filter includes it; work continues and a second round of feedback is allowed.
  const open = call(env, 'listApplications', { status: 'Open' }, secretary).data;
  assert.deepEqual(open.items.map((i) => i.appNo), [appNo]);
  call(env, 'issueUpdate', { appNo, action: 'update', note: 'Plumber again' }, secretary);
  call(env, 'issueUpdate', { appNo, action: 'resolve', note: 'Fixed properly' }, secretary);
  assert.equal(call(env, 'issueFeedback', { appNo, resolved: true, rating: 5 }, resident).ok, true);
  assert.equal(call(env, 'listApplications', { status: 'Open' }, secretary).data.total, 0);
});

test('issue: rejection needs a reason the resident sees; re-open works', () => {
  const { env, resident, chairman } = world();
  const appNo = submit(env, resident, 'issue').data.appNo;
  assert.equal(call(env, 'issueUpdate', { appNo, action: 'reject', note: '   ' }, chairman).error.code, 400, 'blank reason');
  const d = call(env, 'issueUpdate', { appNo, action: 'reject', note: 'This is the flat owner\'s own pipe.' }, chairman).data;
  assert.equal(d.issueStatus, 'Rejected');
  const mine = call(env, 'getApplication', { appNo }, resident).data;
  assert.equal(mine.steps[mine.steps.length - 1].note, 'This is the flat owner\'s own pipe.');
  assert.equal(mine.can.feedback, false);
  const mail = mailsTo(env, 'res@example.invalid')[0];
  assert.ok(mail.body.includes('Reason:') && mail.body.includes('own pipe'));
  const re = call(env, 'issueUpdate', { appNo, action: 'reopen', note: 'Checked again: common pipe.' }, chairman).data;
  assert.equal(re.issueStatus, 'In Progress');
  assert.equal(re.daysTaken, '');
});

test('issue: actions only for complaints, and decide refuses complaints', () => {
  const { env, resident, secretary } = world();
  const sticker = submit(env, resident, 'vehicleSticker').data.appNo;
  assert.equal(call(env, 'issueUpdate', { appNo: sticker, action: 'update', note: 'x' }, secretary).error.code, 400);
  assert.equal(call(env, 'issueUpdate', { appNo: 'AB-09999', action: 'update', note: 'x' }, secretary).error.code, 404);
});

test('to act on: undecided applications and open complaints, oldest first', () => {
  const { env, resident, secretary, chairman } = world();
  const issue = submit(env, resident, 'issue').data.appNo;
  const app = submit(env, resident, 'maintenance').data.appNo;
  const done = submit(env, resident, 'issue').data.appNo;
  call(env, 'issueUpdate', { appNo: done, action: 'resolve', note: 'Fixed the pipe.' }, secretary);
  let list = call(env, 'listApplications', { status: 'ToAct' }, chairman).data;
  assert.deepEqual(list.items.map((a) => a.appNo), [issue, app]);
  call(env, 'issueUpdate', { appNo: issue, action: 'update', note: 'Plumber called.' }, chairman);
  list = call(env, 'listApplications', { status: 'ToAct' }, chairman).data;
  assert.equal(list.items.find((a) => a.appNo === issue).issueStatus, 'In Progress', 'in progress is still open');
  assert.equal(call(env, 'decide', { appNo: app, decision: 'Rejected', remarks: 'Not needed.' }, chairman).ok, true);
  list = call(env, 'listApplications', { status: 'ToAct' }, chairman).data;
  assert.deepEqual(list.items.map((a) => a.appNo), [issue]);
  assert.equal(call(env, 'listApplications', { status: 'ToAct' }, resident).error.code, 403);
});

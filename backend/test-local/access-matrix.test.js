'use strict';
/**
 * Role access matrix: every API action x every role (plus pending and blocked
 * users and no session). Each cell is "allow" (the call passes the permission
 * check) or "deny" (403, or 401 without a session). Later phases add rows.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, submit, upload, SAMPLE_FILES } = require('./helpers');

const A = 'allow';
const D = 'deny';
//                        resident chairman secretary supervisor security admin  pending blocked
const MATRIX = {
  me:                    [A,       A,       A,        A,         A,       A,     A,      A],
  logout:                [A,       A,       A,        A,         A,       A,     A,      A],
  registerProfile:       [D,       D,       D,        D,         D,       D,     A,      D],
  switchTestRole:        [D,       D,       D,        D,         D,       A,     D,      D],
  adminListUsers:        [D,       D,       D,        D,         D,       A,     D,      D],
  adminSetUser:          [D,       D,       D,        D,         D,       A,     D,      D],
  adminAddUser:          [D,       D,       D,        D,         D,       A,     D,      D],
  adminTransferAdmin:    [D,       D,       D,        D,         D,       A,     D,      D],
  submitApplication:     [A,       D,       D,        D,         D,       D,     D,      D],
  uploadFile:            [A,       D,       D,        D,         D,       D,     D,      D],
  myApplications:        [A,       D,       D,        D,         D,       D,     D,      D],
  getApplication:        [A,       A,       A,        D,         D,       A,     D,      D],
  listApplications:      [D,       A,       A,        D,         D,       A,     D,      D],
  homeSummary:           [D,       A,       A,        D,         D,       A,     D,      D],
  decide:                [D,       A,       A,        D,         D,       A,     D,      D],
  exportApplications:    [D,       A,       A,        D,         D,       A,     D,      D],
  exportDues:            [D,       A,       A,        D,         D,       A,     D,      D],
  adminExport:           [D,       D,       D,        D,         D,       A,     D,      D],
  adminGetSettings:      [D,       D,       D,        D,         D,       A,     D,      D],
  adminUpdateSettings:   [D,       D,       D,        D,         D,       A,     D,      D],
  adminAuditLog:         [D,       D,       D,        D,         D,       A,     D,      D],
  adminSystemStatus:     [D,       D,       D,        D,         D,       A,     D,      D],
  adminIntegrityScan:    [D,       D,       D,        D,         D,       A,     D,      D],
  adminRepairDues:       [D,       D,       D,        D,         D,       A,     D,      D],
  migrationGet:          [D,       D,       D,        D,         D,       A,     D,      D],
  migrationAnalyse:      [D,       D,       D,        D,         D,       A,     D,      D],
  migrationSavePlan:     [D,       D,       D,        D,         D,       A,     D,      D],
  migrationRun:          [D,       D,       D,        D,         D,       A,     D,      D],
  migrationArchive:      [D,       D,       D,        D,         D,       A,     D,      D],
  getFileToken:          [A,       A,       A,        D,         D,       A,     D,      D],
  downloadFile:          [A,       A,       A,        D,         D,       A,     D,      D],
  supervisorList:        [D,       D,       D,        A,         D,       A,     D,      D],
  updateSticker:         [D,       D,       D,        A,         D,       A,     D,      D],
  verifyPermit:          [D,       D,       D,        D,         A,       A,     D,      D],
  verifyDocument:        [D,       A,       A,        D,         D,       A,     D,      D],
  issueUpdate:           [D,       A,       A,        D,         D,       A,     D,      D],
  issueFeedback:         [A,       D,       D,        D,         D,       D,     D,      D],
  dashboard:             [D,       A,       A,        D,         D,       A,     D,      D],
  duesOverview:          [D,       A,       A,        D,         D,       A,     D,      D],
  duesFlat:              [A,       A,       A,        D,         D,       A,     D,      D],
  duesPayment:           [A,       A,       A,        D,         D,       A,     D,      D],
  recordDues:            [D,       A,       A,        D,         D,       A,     D,      D],
  voidDues:              [D,       A,       A,        D,         D,       A,     D,      D],
  duesInbox:             [D,       A,       A,        D,         D,       A,     D,      D],
  duesSettings:          [D,       A,       A,        D,         D,       A,     D,      D],
  updateDuesSettings:    [D,       A,       A,        D,         D,       A,     D,      D],
  reviewDues:            [D,       A,       A,        D,         D,       A,     D,      D],
  setOccupancy:          [A,       D,       D,        D,         D,       D,     D,      D],
  uploadDuesProof:       [A,       D,       D,        D,         D,       D,     D,      D],
  uploadDuesOfficeFile:  [D,       A,       A,        D,         D,       A,     D,      D],
  submitDues:            [A,       D,       D,        D,         D,       D,     D,      D],
  switchMode:            [D,       A,       A,        D,         D,       D,     D,      D],
};
const SUBJECTS = ['resident', 'chairman', 'secretary', 'supervisor', 'security', 'admin', 'pending', 'blocked'];

/** Valid input for each action, so "allow" really means the call succeeds. */
function sampleData(action, env, ctx = {}) {
  switch (action) {
    case 'submitApplication': return { type: 'liftUsage', fields: require('./helpers').sampleFields('liftUsage'), payment: { mode: 'Cash', reference: 'R-1001' } };
    case 'uploadFile': return { type: 'issue', fieldKey: 'photos', mimeType: 'image/jpeg', dataBase64: require('./helpers').SAMPLE_FILES['image/jpeg'] };
    case 'myApplications': return {};
    case 'listApplications': return { page: 1 };
    case 'getApplication': return { appNo: ctx.appNo };
    case 'decide': return { appNo: ctx.appNo, remarks: 'Checked' };
    case 'getFileToken': return { fileId: ctx.fileId };
    case 'downloadFile': return { token: ctx.fileToken || 'not.valid' };
    case 'supervisorList': return {};
    case 'verifyPermit': return { code: 'AB-00001' };
    case 'verifyDocument': return { code: 'AB-00001' };
    case 'issueUpdate': return { appNo: ctx.appNo, action: 'update', note: 'Plumber called' };
    case 'issueFeedback': return { appNo: ctx.appNo, resolved: true, rating: 5 };
    case 'dashboard': return { fresh: true };
    case 'duesOverview': return {};
    case 'exportApplications': return { page: 1 };
    case 'exportDues': return {};
    case 'adminExport': return { part: 'users' };
    case 'adminGetSettings': return {};
    case 'adminUpdateSettings': return { settings: { liftDeposit: 3500 } };
    case 'adminAuditLog': return { page: 1 };
    case 'adminSystemStatus': return {};
    case 'adminIntegrityScan': return {};
    case 'adminRepairDues': return { paymentId: ctx.paymentId, action: 'review' };
    case 'migrationGet': return {};
    case 'migrationAnalyse': return { source: ctx.source };
    case 'migrationSavePlan': return { plan: ctx.plan };
    case 'migrationRun': return { dryRun: true };
    case 'migrationArchive': return { confirm: 'ARCHIVE' };
    case 'duesFlat': return { flatNo: 'A-101' };
    case 'duesPayment': return { paymentId: ctx.paymentId };
    case 'recordDues': return { fy: env.ctx.currentFy_(), flatNo: 'B-101', plan: 'Yearly', amount: 12000, mode: 'Cash' };
    case 'voidDues': return { paymentId: ctx.paymentId, reason: 'Entered twice' };
    case 'updateSticker': return { appNo: ctx.appNo, stickerStatus: 'Issued', remarks: 'Given at gate' };
    case 'registerProfile': return { name: 'Some Person', mobile: '9876543210', flatNo: 'A-101' };
    case 'switchTestRole': return { role: 'resident' };
    case 'adminListUsers': return {};
    case 'adminSetUser': return { userId: env.ctx.blindIndex('target@example.invalid'), forceLogout: true };
    case 'adminAddUser': return { email: 'added-' + Math.random().toString(36).slice(2) + '@example.invalid', role: 'security' };
    case 'adminTransferAdmin': return { email: 'target@example.invalid', removeMe: false };
    case 'updateDuesSettings': return { settings: { monthlyLateFee: 60 } };
    case 'reviewDues': return { paymentId: ctx.paymentId, decision: 'Approve' };
    case 'setOccupancy': return { occupancy: 'Owner' };
    case 'uploadDuesProof': return { mimeType: 'image/jpeg', fileName: 'upi.jpg', dataBase64: SAMPLE_FILES['image/jpeg'] };
    case 'uploadDuesOfficeFile': return { mimeType: 'application/pdf', fileName: 'bank.pdf', dataBase64: SAMPLE_FILES['application/pdf'] };
    case 'submitDues': return { fy: env.ctx.currentFy_(), plan: 'Yearly', mode: 'UPI', reference: '412345678901' };
    case 'switchMode': return { mode: 'committee' };
    default: return undefined;
  }
}

test('every action is covered by the matrix', () => {
  const env = setupBackend();
  const actions = Object.keys(env.ctx.actionTable_()).filter((a) => !env.ctx.actionTable_()[a].public);
  assert.deepEqual(actions.sort(), Object.keys(MATRIX).sort());
});

for (const action of Object.keys(MATRIX)) {
  test(`access matrix: ${action}`, () => {
    SUBJECTS.forEach((subject, col) => {
      const env = setupBackend({ owner: 'first-admin@example.invalid' });
      const adminToken = login(env, 'first-admin@example.invalid').token;
      makeUser(env, 'target@example.invalid', 'resident');
      let token;
      if (subject === 'pending') token = login(env, 'subject@example.invalid').token;
      else if (subject === 'blocked') token = makeUser(env, 'subject@example.invalid', 'resident', 'blocked').token;
      else token = makeUser(env, 'subject@example.invalid', subject).token;

      // Records the subject may legitimately use: a resident gets their own,
      // everyone else gets another resident's application.
      const owner = subject === 'resident' ? token : login(env, 'target@example.invalid').token;
      const extra = {};
      if (['issueUpdate', 'issueFeedback'].includes(action)) {
        const sub = submit(env, owner, 'issue');
        extra.appNo = sub.data.appNo;
        if (action === 'issueFeedback') {
          assert.equal(call(env, 'issueUpdate', { appNo: extra.appNo, action: 'resolve', note: 'Fixed' }, adminToken).ok, true);
        }
      }
      if (['duesPayment', 'voidDues', 'adminRepairDues'].includes(action)) {
        const months = env.ctx.fyMonths_(env.ctx.currentFy_());
        const chairman = makeUser(env, 'recorder@example.invalid', 'chairman').token;
        const rec = call(env, 'recordDues', { fy: env.ctx.currentFy_(), flatNo: 'A-101', plan: 'Monthly', months: months[0], amount: 1000, mode: 'UPI' }, chairman);
        assert.equal(rec.ok, true, JSON.stringify(rec));
        extra.paymentId = rec.data.paymentId;
        if (action === 'adminRepairDues') {
          env.ctx.sheet_('Dues').getRange(2, env.ctx.SHEETS.Dues.indexOf('status') + 1, 1, 1).setValues([['Void']]);
        }
      }
      // Someone else's payment to review.
      if (action === 'reviewDues') {
        const target = login(env, 'target@example.invalid').token;
        assert.equal(call(env, 'setOccupancy', { occupancy: 'Tenant' }, target).ok, true);
        {
          const sub = call(env, 'submitDues', { fy: env.ctx.currentFy_(), plan: 'Yearly', mode: 'UPI', reference: '412345678901' }, target);
          assert.equal(sub.ok, true, JSON.stringify(sub));
          extra.paymentId = sub.data.paymentId;
        }
      }
      // A resident's own owner/tenant choice, so the rate is known.
      if (action === 'submitDues' && subject === 'resident') {
        assert.equal(call(env, 'setOccupancy', { occupancy: 'Owner' }, token).ok, true);
      }
      if (['getApplication', 'decide', 'getFileToken', 'downloadFile', 'updateSticker'].includes(action)) {
        const sub = submit(env, owner, 'vehicleSticker');
        assert.equal(sub.ok, true, JSON.stringify(sub));
        extra.appNo = sub.data.appNo;
        extra.fileId = sub.data.application.files[0].id;
        if (action === 'updateSticker') {
          const d = call(env, 'decide', { appNo: extra.appNo, chairmanDecision: 'Approved', paymentStatus: 'Verified' }, adminToken);
          assert.equal(d.data.finalStatus, 'Approved');
        }
        if (action === 'downloadFile' && MATRIX[action][col] === A) {
          const t = call(env, 'getFileToken', { fileId: extra.fileId }, token);
          assert.equal(t.ok, true, JSON.stringify(t));
          extra.fileToken = t.data.token;
        }
      }

      if (action.startsWith('migration')) {
        const ss = env.gas.SpreadsheetApp.create('Old form');
        const tab = ss.insertSheet('Lift Usage Applications');
        tab.appendRow(['Timestamp', 'Email', 'Name', 'Flat No.', 'Moving', 'Shifting date', 'Time slot', 'Items being moved']);
        tab.appendRow([new Date(), 'old@example.invalid', 'Old Person', 'A-101', 'In', '01/01/2025', '09:00-12:00', 'Boxes']);
        extra.source = ss.getId();
        if (action !== 'migrationAnalyse') {
          const v = call(env, 'migrationAnalyse', { source: ss.getId() }, adminToken).data;
          const tabs = {};
          v.plan.tabs.forEach((t) => { tabs[t.name] = { type: t.type, cols: t.cols }; });
          extra.plan = { tabs };
          if (action === 'migrationRun' || action === 'migrationArchive') {
            assert.equal(call(env, 'migrationSavePlan', { plan: extra.plan }, adminToken).ok, true);
          }
          if (action === 'migrationArchive') {
            assert.equal(call(env, 'migrationRun', {}, adminToken).data.done, true);
          }
        }
      }
      const res = call(env, action, sampleData(action, env, extra), token);
      const where = `${action} as ${subject}: ${JSON.stringify(res)}`;
      if (MATRIX[action][col] === A) {
        assert.equal(res.ok, true, where);
      } else {
        assert.equal(res.ok, false, where);
        assert.equal(res.error.code, 403, where);
      }
      // Without any session every protected action is 401.
      assert.equal(call(env, action, sampleData(action, env, extra)).error.code, 401, `${action} without session`);
    });
  });
}

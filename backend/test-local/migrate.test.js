'use strict';
/** Migration from the old Google Form + Sheet. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupBackend, call, login, makeUser, auditRows, sheetRows, SAMPLE_FILES } = require('./helpers');

const JPEG = Buffer.from(SAMPLE_FILES['image/jpeg'], 'base64');
const PDF = Buffer.from(SAMPLE_FILES['application/pdf'], 'base64');
const ist = (y, m, d, h = 10, min = 0) => new Date(Date.UTC(y, m - 1, d, h, min) - 330 * 60000);

/** An old spreadsheet shaped like a Google Form response sheet. */
function oldSheet(env) {
  const gas = env.gas;
  const ss = gas.SpreadsheetApp.create('Alaya Belmonte old form (responses)');
  const rc = gas.DriveApp.__addFile('rc-book.jpg', 'image/jpeg', JPEG);
  const id1 = gas.DriveApp.__addFile('tenant-id.pdf', 'application/pdf', PDF);
  const agr = gas.DriveApp.__addFile('agreement.pdf', 'application/pdf', PDF);
  const huge = gas.DriveApp.__addFile('huge.jpg', 'image/jpeg', JPEG, 11 * 1024 * 1024);
  const doc = gas.DriveApp.__addFile('notes.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', Buffer.from('PK'));
  const link = (f) => 'https://drive.google.com/open?id=' + f.getId();

  const vr = ss.insertSheet('Vehicle Sticker and Rent Agreement Applications');
  vr.appendRow(['Timestamp', 'Email Address', 'Full name', 'Mobile number', 'Block', 'Flat number', 'Application type',
    'Vehicle type', 'Vehicle number', 'Make and model', 'Colour', 'Upload RC book', 'Tenant name', 'Tenant mobile',
    'Agreement from', 'Agreement to', 'Tenant ID proof', 'Rent agreement copy', 'Status', 'Office remarks', 'How did you hear about us']);
  vr.appendRow([ist(2025, 5, 3, 9, 15), 'Ravi@Example.invalid', 'Ravi Patel', '+91 98765 43210', 'A', '101', 'Vehicle Sticker',
    '4-wheeler', 'gj 01 ab 1234', 'Maruti Swift', 'White', link(rc), '', '', '', '', '', '', 'Approved', 'Given', 'Notice board']);
  vr.appendRow([ist(2025, 6, 10), 'meera@example.invalid', 'Meera Shah', '9876500000', 'B', '1203', 'Rent Agreement',
    '', '', '', '', '', 'Kiran Rao', '09876511111', '01/07/2025', '30/06/2026', link(id1), link(agr) + ', ' + link(huge), 'Pending', '', '']);
  vr.appendRow([ist(2025, 7, 1), 'x@example.invalid', 'Wrong Flat', '9876500001', 'Z', '999', 'Vehicle Sticker',
    '2-wheeler', 'GJ01XY0001', 'Activa', 'Red', '', '', '', '', '', '', '', '', '', '']);
  vr.appendRow(['', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '']);
  vr.appendRow([ist(2025, 7, 2), 'y@example.invalid', 'Other Thing', '9876500002', 'C', '0401', 'Parking query',
    '', '', '', '', '', '', '', '', '', '', '', '', '', '']);

  const lift = ss.insertSheet('Lift Usage Applications');
  lift.appendRow(['Timestamp', 'Email', 'Name', 'Contact number', 'Flat No.', 'Moving in or out', 'Shifting date', 'Time slot', 'Items being moved', 'Status', 'Any document']);
  lift.appendRow([ist(2025, 8, 20), 'ravi@example.invalid', 'Ravi Patel', '9876543210', 'A-101', 'Moving In', ist(2025, 8, 25, 0, 0), '09:00-12:00', 'Sofa, bed', 'approved', link(doc)]);
  lift.appendRow(['not a date', 'ravi@example.invalid', 'Ravi Patel', '9876543210', 'A-101', 'Out', '26/08/2025', '12:00-15:00', 'Boxes', '', '']);

  const issues = ss.insertSheet('Society Issues');
  issues.appendRow(['Timestamp', 'Email address', 'Your name', 'Phone', 'Flat', 'Category', 'Where?', 'Describe the problem', 'Photo', 'Status']);
  issues.appendRow([ist(2025, 9, 1), 'meera@example.invalid', 'Meera Shah', '9876500000', 'b-1203', 'water', 'Terrace tank', 'Leaking', '', 'Closed']);
  issues.appendRow([ist(2025, 9, 5), 'ravi@example.invalid', 'Ravi Patel', '9876543210', 'A101', 'Lift', 'Lift 2', 'Stuck', '', 'In progress']);

  const rep = ss.insertSheet('Reports');
  rep.appendRow(['Month', 'Count']);
  rep.appendRow(['May', 3]);
  return { ss, files: { rc, id1, agr, huge, doc } };
}

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const secretary = makeUser(env, 'sec@example.invalid', 'secretary').token;
  const old = oldSheet(env);
  return { env, admin, secretary, old };
}

function analyse(w) {
  const r = call(w.env, 'migrationAnalyse', { source: 'https://docs.google.com/spreadsheets/d/' + w.old.ss.getId() + '/edit#gid=0' }, w.admin);
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.data;
}

/** The suggested plan as the app sends it back. */
function planFrom(view) {
  const tabs = {};
  view.plan.tabs.forEach((t) => {
    tabs[t.name] = { type: t.type, cols: t.cols, defaultStatus: t.defaultStatus };
    if (t.type === 'column') {
      tabs[t.name].typeCol = t.typeCol;
      tabs[t.name].typeMap = t.typeMap;
    }
  });
  return JSON.parse(JSON.stringify({ stickersIssued: view.plan.stickersIssued, tabs }));
}

test('analyse suggests tab types, a type column and column targets from headings only', () => {
  const w = world();
  const v = analyse(w);
  const by = Object.fromEntries(v.plan.tabs.map((t) => [t.name, t]));
  assert.equal(by['Reports'].type, 'skip');
  assert.equal(by['Sheet1'].type, 'skip');
  assert.equal(by['Lift Usage Applications'].type, 'liftUsage');
  assert.equal(by['Society Issues'].type, 'issue');
  const vr = by['Vehicle Sticker and Rent Agreement Applications'];
  assert.equal(vr.type, 'column');
  assert.equal(vr.typeCol, 6);
  assert.deepEqual(vr.typeMap, { 'Vehicle Sticker': 'vehicleSticker', 'Rent Agreement': 'rentAgreement', 'Parking query': 'skip' });
  assert.equal(vr.rows, 4, 'blank rows not counted');
  assert.deepEqual(vr.cols, ['timestamp', 'email', 'name', 'mobile', 'block', 'flatNo', 'ignore',
    'f:vehicleType', 'f:vehicleNumber', 'f:makeModel', 'f:colour', 'file:rcBook', 'f:tenantName', 'f:tenantMobile',
    'f:periodFrom', 'f:periodTo', 'file:idProof', 'file:agreement', 'status', 'remarks', 'legacy']);
  assert.deepEqual(by['Lift Usage Applications'].cols, ['timestamp', 'email', 'name', 'mobile', 'flatNo', 'f:direction',
    'f:shiftingDate', 'f:timeSlot', 'f:items', 'status', 'file:any']);
  assert.deepEqual(by['Society Issues'].cols, ['timestamp', 'email', 'name', 'mobile', 'flatNo', 'f:category', 'f:location',
    'f:description', 'file:photos', 'status']);
  assert.equal(v.plan.saved, false);
  assert.ok(auditRows(w.env).some((a) => a[3] === 'migration_analyse'));
  // The response holds headings and type values, not personal data.
  assert.ok(!JSON.stringify(v).includes('Ravi'));
});

test('the type column is the one that names a type in the most rows, not a tenant-name column', () => {
  const { env } = world();
  const headers = ['Timestamp', 'Tenant name', 'Application type'];
  const rows = [];
  for (let i = 0; i < 9; i++) rows.push([ist(2025, 1, 1), i % 3 ? '' : 'Tenant ' + i, i % 3 ? 'Vehicle sticker' : 'Rent agreement']);
  assert.equal(env.ctx.guessTypeColumn_(headers, rows), 2);
});

test('analyse refuses a bad link and the app\'s own data sheet', () => {
  const w = world();
  assert.equal(call(w.env, 'migrationAnalyse', { source: 'hello' }, w.admin).error.code, 400);
  const own = w.env.gas.__props.getProperty('SHEET_ID');
  assert.equal(call(w.env, 'migrationAnalyse', { source: own }, w.admin).error.code, 400);
  assert.equal(call(w.env, 'migrationAnalyse', { source: 'x'.repeat(40) }, w.admin).error.code, 404);
  assert.equal(call(w.env, 'migrationAnalyse', { source: w.old.ss.getId() }, w.secretary).error.code, 403);
});

test('save plan checks every choice', () => {
  const w = world();
  const v = analyse(w);
  assert.equal(call(w.env, 'migrationRun', { dryRun: true }, w.admin).error.code, 409, 'plan must be saved first');
  const lift = 'Lift Usage Applications';
  const bad = (mutate, code = 400) => {
    const plan = planFrom(v);
    mutate(plan);
    const r = call(w.env, 'migrationSavePlan', { plan }, w.admin);
    assert.equal(r.ok, false, JSON.stringify(mutate.toString()));
    assert.equal(r.error.code, code, r.error.message);
    return r.error.message;
  };
  assert.match(bad((p) => { p.tabs[lift].cols[4] = 'legacy'; }), /flat number/);
  assert.match(bad((p) => { p.tabs[lift].cols[0] = 'legacy'; }), /Timestamp/);
  assert.match(bad((p) => { p.tabs[lift].cols[2] = 'mobile'; }), /same field/);
  bad((p) => { p.tabs[lift].cols[2] = 'f:nope'; });
  bad((p) => { p.tabs[lift].cols.pop(); }, 409);
  bad((p) => { p.tabs[lift].type = 'party'; });
  bad((p) => { p.tabs['Nope'] = { type: 'skip', cols: [] }; }, 409);
  bad((p) => { Object.keys(p.tabs).forEach((k) => { p.tabs[k].type = 'skip'; }); });
  const ok = call(w.env, 'migrationSavePlan', { plan: planFrom(v) }, w.admin);
  assert.equal(ok.ok, true, JSON.stringify(ok));
  assert.equal(ok.data.plan.saved, true);
});

test('dry run checks every row and writes nothing', () => {
  const w = world();
  const v = analyse(w);
  call(w.env, 'migrationSavePlan', { plan: planFrom(v) }, w.admin);
  const r = call(w.env, 'migrationRun', { dryRun: true }, w.admin);
  assert.equal(r.ok, true, JSON.stringify(r));
  const t = r.data.tabs['Vehicle Sticker and Rent Agreement Applications'];
  assert.deepEqual([t.rows, t.imported, t.skipped, t.ignored, t.files], [4, 2, 1, 1, 4]);
  assert.deepEqual(r.data.problems.map((p) => [p.tab, p.reason, p.rows]).sort(), [
    ['Lift Usage Applications', 'Timestamp is missing or not a date', [3]],
    ['Vehicle Sticker and Rent Agreement Applications', 'Flat number not recognised', [4]],
  ]);
  assert.equal(sheetRows(w.env, 'Applications').length, 1, 'header only');
  assert.equal(w.env.ctx.readTable_('Migration').length, 0);
});

test('import: encrypted applications with statuses, files and old data; no emails; resumable and idempotent', () => {
  const w = world();
  const v = analyse(w);
  call(w.env, 'migrationSavePlan', { plan: planFrom(v) }, w.admin);
  const mailsBefore = w.env.gas.__mails.length;
  const r = call(w.env, 'migrationRun', {}, w.admin);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.data.done, true);
  assert.equal(w.env.gas.__mails.length, mailsBefore, 'no emails for old applications');

  const rows = w.env.ctx.readTable_('Applications');
  assert.equal(rows.length, 5);
  const text = JSON.stringify(sheetRows(w.env, 'Applications'));
  assert.ok(!text.includes('Ravi') && !text.includes('9876543210') && !text.includes('Swift'), 'personal data encrypted');

  const list = call(w.env, 'listApplications', { page: 1 }, w.secretary).data.items;
  const byType = (t) => list.filter((a) => a.type === t);
  const sticker = call(w.env, 'getApplication', { appNo: byType('vehicleSticker')[0].appNo }, w.secretary).data;
  assert.equal(sticker.createdAt, ist(2025, 5, 3, 9, 15).toISOString());
  assert.equal(sticker.finalStatus, 'Approved');
  assert.equal(sticker.stickerStatus, 'Issued');
  assert.deepEqual(sticker.applicant, { name: 'Ravi Patel', email: 'ravi@example.invalid', mobile: '9876543210', flatNo: 'A-101' });
  assert.equal(sticker.fields.vehicleNumber, 'GJ01AB1234');
  assert.equal(sticker.fields.vehicleType, '4-wheeler');
  assert.equal(sticker.remarks, 'Given');
  assert.deepEqual(sticker.legacy, { 'How did you hear about us': 'Notice board' });
  assert.equal(sticker.migrated, true);
  assert.equal(sticker.files.length, 1);
  assert.equal(sticker.files[0].fieldKey, 'rcBook');
  assert.equal(sticker.history[0].action, 'migrated');

  const rent = call(w.env, 'getApplication', { appNo: byType('rentAgreement')[0].appNo }, w.secretary).data;
  assert.equal(rent.finalStatus, 'Pending');
  assert.equal(rent.fields.tenantMobile, '9876511111');
  assert.equal(rent.fields.periodFrom, '2025-07-01');
  assert.equal(rent.applicant.flatNo, 'B-1203');
  assert.equal(rent.files.length, 2, 'ID proof and agreement; the 11 MB file is left out');

  const lift = call(w.env, 'getApplication', { appNo: byType('liftUsage')[0].appNo }, w.secretary).data;
  assert.equal(lift.finalStatus, 'Approved');
  assert.equal(lift.paymentStatus, 'Verified');
  assert.equal(lift.permitStatus, 'None', 'old permits get no QR');
  assert.equal(lift.fields.direction, 'In');
  assert.equal(lift.fields.shiftingDate, '2025-08-25');
  assert.equal(lift.files.length, 0, 'a .docx upload is not copied');

  const issues = byType('issue').map((a) => call(w.env, 'getApplication', { appNo: a.appNo }, w.secretary).data);
  const closed = issues.find((i) => i.issueStatus === 'Resolved');
  assert.equal(closed.fields.category, 'Water');
  assert.equal(closed.steps.length, 1);
  assert.ok(issues.some((i) => i.issueStatus === 'In Progress'));

  // The uploaded file was encrypted and opens through the app.
  const tok = call(w.env, 'getFileToken', { fileId: sticker.files[0].id }, w.secretary).data.token;
  const dl = call(w.env, 'downloadFile', { token: tok }, w.secretary).data;
  assert.equal(dl.dataBase64, SAMPLE_FILES['image/jpeg']);
  assert.equal(dl.name, 'rc-book.jpg');

  // Report from the Migration tab: where, never what.
  const g = call(w.env, 'migrationGet', {}, w.admin).data;
  assert.equal(g.report.tabs['Vehicle Sticker and Rent Agreement Applications'].imported, 2);
  assert.equal(g.report.tabs['Vehicle Sticker and Rent Agreement Applications'].filesFailed, 1);
  assert.ok(g.report.problems.some((p) => /larger than 10 MB/.test(p.reason) && p.rows[0] === 3));
  assert.ok(g.report.problems.some((p) => /not supported/.test(p.reason)));
  assert.ok(g.state.doneAt);
  assert.ok(!JSON.stringify(sheetRows(w.env, 'Migration')).includes('Ravi'));
  assert.deepEqual(call(w.env, 'adminIntegrityScan', {}, w.admin).data.failed, []);

  // The resident sees their old applications after signing in with the same email.
  const ravi = makeUser(w.env, 'ravi@example.invalid', 'resident').token;
  assert.equal(call(w.env, 'myApplications', {}, ravi).data.applications.length, 3);

  // Running again imports nothing new.
  const again = call(w.env, 'migrationRun', {}, w.admin).data;
  assert.equal(again.tabs['Society Issues'].already, 2);
  assert.equal(w.env.ctx.readTable_('Applications').length, 5);

  // A corrected row is picked up by the next run.
  const sh = w.old.ss.getSheetByName('Vehicle Sticker and Rent Agreement Applications');
  sh.getRange(4, 5, 1, 2).setValues([['C', '1404']]);
  const fixed = call(w.env, 'migrationRun', {}, w.admin).data;
  assert.equal(fixed.tabs['Vehicle Sticker and Rent Agreement Applications'].imported, 1);
  assert.equal(fixed.tabs['Vehicle Sticker and Rent Agreement Applications'].already, 2);
  const log = w.env.ctx.readTable_('Migration').filter((r) => r.source_tab === 'Vehicle Sticker and Rent Agreement Applications');
  assert.deepEqual(log.map((r) => r.status).sort(), ['ignored', 'imported', 'imported', 'imported', 'replaced']);
  const rep = call(w.env, 'migrationGet', {}, w.admin).data.report;
  assert.equal(rep.tabs['Vehicle Sticker and Rent Agreement Applications'].skipped, 0);
  assert.ok(!rep.problems.some((p) => /Flat number/.test(p.reason)));
  assert.equal(w.env.ctx.readTable_('Applications').length, 6);
  assert.ok(auditRows(w.env).filter((a) => a[3] === 'migration_run').length >= 3);
});

test('stickersIssued false leaves old approved stickers pending for the supervisor', () => {
  const w = world();
  const v = analyse(w);
  const plan = planFrom(v);
  plan.stickersIssued = false;
  call(w.env, 'migrationSavePlan', { plan }, w.admin);
  call(w.env, 'migrationRun', {}, w.admin);
  const s = w.env.ctx.readTable_('Applications').find((r) => r.type === 'vehicleSticker');
  assert.equal(s.sticker_status, 'Pending');
});

test('archive: only after the import and a typed confirmation; protects tabs and trashes copied uploads', () => {
  const w = world();
  const v = analyse(w);
  call(w.env, 'migrationSavePlan', { plan: planFrom(v) }, w.admin);
  assert.equal(call(w.env, 'migrationArchive', { confirm: 'ARCHIVE' }, w.admin).error.code, 409, 'import first');
  call(w.env, 'migrationRun', {}, w.admin);
  assert.equal(call(w.env, 'migrationArchive', { confirm: 'yes' }, w.admin).error.code, 400);
  const r = call(w.env, 'migrationArchive', { confirm: 'ARCHIVE', trashUploads: true }, w.admin);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.match(w.old.ss.getName(), /^ARCHIVED \d{4}-\d{2}-\d{2} - Alaya Belmonte old form/);
  w.old.ss.getSheets().forEach((s) => {
    assert.ok(s._protection, 'tab protected');
    assert.deepEqual(s._protection.getEditors(), []);
  });
  const f = w.old.files;
  assert.equal(f.rc._trashed, true, 'fully copied upload trashed');
  assert.equal(f.id1._trashed, false, 'row with a failed file keeps all its uploads');
  assert.equal(f.huge._trashed, false);
  assert.equal(r.data.uploadsTrashed, 1);
  assert.equal(call(w.env, 'migrationRun', {}, w.admin).error.code, 409, 'no import after archive');
  assert.equal(call(w.env, 'migrationArchive', { confirm: 'ARCHIVE' }, w.admin).error.code, 409);
  assert.ok(auditRows(w.env).some((a) => a[3] === 'migration_archive'));
});

test('status mapping and date parsing helpers', () => {
  const { env } = world();
  const c = env.ctx;
  assert.equal(c.mapOldStatus_('Approved by chairman', false), 'Approved');
  assert.equal(c.mapOldStatus_('Not approved', false), 'Rejected');
  assert.equal(c.mapOldStatus_('', false), '');
  assert.equal(c.mapOldStatus_('Done', true), 'Resolved');
  assert.equal(c.mapOldStatus_('Assigned to plumber', true), 'In Progress');
  assert.equal(c.parseSourceDate_('03/05/2025 09:15:00').toISOString(), ist(2025, 5, 3, 9, 15).toISOString());
  assert.equal(c.parseSourceDate_('31/02/2025x'), null);
  assert.equal(c.parseSourceDate_('13/13/2025'), null);
  assert.equal(c.istDate_(ist(2025, 8, 25, 0, 0)), '2025-08-25');
  assert.deepEqual([...c.driveIdsIn_('https://drive.google.com/open?id=abcdefghijklmnopqrstuvwxyz1, https://drive.google.com/file/d/ABCDEFGHIJKLMNOPQRSTUVWXYZ2/view')],
    ['abcdefghijklmnopqrstuvwxyz1', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ2']);
  assert.equal(c.selectValue_('moving out', ['In', 'Out']), 'Out');
  assert.equal(c.selectValue_('2 wheeler', ['2-wheeler', '4-wheeler']), '2-wheeler');
  assert.equal(c.selectValue_('Bicycle', ['2-wheeler', '4-wheeler']), 'Bicycle');
});

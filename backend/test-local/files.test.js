'use strict';
/** Encrypted documents: upload checks, ownership, one-time tokens, retention, key rotation. */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  setupBackend, call, login, makeUser, auditRows, sheetRows, SAMPLE_FILES, sampleFields, upload, submit,
} = require('./helpers');

function world() {
  const env = setupBackend({ owner: 'admin@example.invalid' });
  const admin = login(env, 'admin@example.invalid').token;
  const resident = makeUser(env, 'res@example.invalid', 'resident').token;
  const other = makeUser(env, 'other@example.invalid', 'resident').token;
  const chairman = makeUser(env, 'chair@example.invalid', 'chairman').token;
  const supervisor = makeUser(env, 'sup@example.invalid', 'supervisor').token;
  const security = makeUser(env, 'guard@example.invalid', 'security').token;
  return { env, admin, resident, other, chairman, supervisor, security };
}

function open(env, token, fileId) {
  const t = call(env, 'getFileToken', { fileId }, token);
  if (!t.ok) return t;
  return call(env, 'downloadFile', { token: t.data.token }, token);
}

test('upload: stored encrypted in Drive, no name or plain bytes; round trip through the app', () => {
  const { env, resident } = world();
  const up = upload(env, resident, 'issue', 'photos', 'image/png');
  assert.equal(up.ok, true, JSON.stringify(up));
  const row = sheetRows(env, 'Files')[1];
  const driveFile = env.gas.__drive.get(row[2]);
  assert.equal(driveFile.getName(), up.data.fileId + '.bin');
  assert.match(driveFile._content(), /^v1:/);
  assert.ok(!JSON.stringify(sheetRows(env, 'Files')).includes('my-doc'), 'original name is encrypted');
  const res = call(env, 'submitApplication', { type: 'issue', fields: sampleFields('issue'), files: { photos: [up.data.fileId] } }, resident);
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.data.application.files.length, 1);
  const dl = open(env, resident, up.data.fileId);
  assert.equal(dl.ok, true, JSON.stringify(dl));
  assert.equal(dl.data.mimeType, 'image/png');
  assert.equal(dl.data.dataBase64, SAMPLE_FILES['image/png']);
  assert.ok(auditRows(env).some((r) => r[3] === 'download_file'));
});

test('upload: type, magic bytes and size are checked', () => {
  const { env, resident } = world();
  assert.equal(upload(env, resident, 'issue', 'photos', 'application/pdf').error.code, 400, 'issue photos: images only');
  assert.equal(upload(env, resident, 'issue', 'photos', 'image/png', SAMPLE_FILES['application/pdf']).error.code, 400, 'pdf posing as png');
  assert.equal(upload(env, resident, 'issue', 'photos', 'image/jpeg', Buffer.from('<html><script>alert(1)</script></html>').toString('base64')).error.code, 400);
  assert.equal(call(env, 'uploadFile', { type: 'issue', fieldKey: 'photos', mimeType: 'text/html', dataBase64: 'AAAA' }, resident).error.code, 400);
  assert.equal(upload(env, resident, 'issue', 'nope').error.code, 400, 'unknown field');
  assert.equal(upload(env, resident, 'liftUsage', 'photos').error.code, 400, 'lift takes no files');
  const bigImage = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(301 * 1024)]).toString('base64');
  assert.equal(upload(env, resident, 'issue', 'photos', 'image/jpeg', bigImage).error.code, 413);
  const bigPdf = Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(2 * 1024 * 1024)]).toString('base64');
  assert.equal(upload(env, resident, 'vehicleSticker', 'rcBook', 'application/pdf', bigPdf).error.code, 413);
  assert.equal(upload(env, resident, 'vehicleSticker', 'rcBook', 'image/webp').ok, true);
});

test('upload: rate limit 10 per hour', () => {
  const { env, resident } = world();
  for (let i = 0; i < 9; i++) assert.equal(upload(env, resident, 'issue', 'photos').ok, true);
  assert.equal(upload(env, resident, 'issue', 'photos').error.code, 429, 'too many staged');
  assert.equal(upload(env, resident, 'issue', 'photos').error.code, 429, 'rate limit');
});

test('submit: per-field and per-application file limits, ownership of staged files', () => {
  const { env, resident, other } = world();
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push(upload(env, resident, 'maintenance', 'photos').data.fileId);
  const f = sampleFields('maintenance');
  assert.equal(call(env, 'submitApplication', { type: 'maintenance', fields: f, files: { photos: ids } }, resident).error.code, 400);
  const theirs = upload(env, other, 'maintenance', 'photos').data.fileId;
  assert.equal(call(env, 'submitApplication', { type: 'maintenance', fields: f, files: { photos: [theirs] } }, resident).error.code, 400);
  const wrongType = upload(env, resident, 'issue', 'photos').data.fileId;
  assert.equal(call(env, 'submitApplication', { type: 'maintenance', fields: f, files: { photos: [wrongType] } }, resident).error.code, 400);
  assert.equal(call(env, 'submitApplication', { type: 'maintenance', fields: f, files: { photos: [ids[0], ids[0]] } }, resident).error.code, 400);
  const ok = call(env, 'submitApplication', { type: 'maintenance', fields: f, files: { photos: ids.slice(0, 3) } }, resident);
  assert.equal(ok.ok, true);
  // An attached file cannot be attached again.
  assert.equal(call(env, 'submitApplication', { type: 'maintenance', fields: f, files: { photos: [ids[0]] } }, resident).error.code, 400);
});

test('access: own files, committee all, supervisor/security/other residents never', () => {
  const { env, resident, other, chairman, admin, supervisor, security } = world();
  const sub = submit(env, resident, 'vehicleSticker').data;
  const fileId = sub.application.files[0].id;
  assert.equal(open(env, resident, fileId).ok, true);
  assert.equal(open(env, chairman, fileId).ok, true);
  assert.equal(open(env, admin, fileId).ok, true);
  assert.equal(open(env, other, fileId).error.code, 404);
  assert.equal(open(env, supervisor, fileId).error.code, 403);
  assert.equal(open(env, security, fileId).error.code, 403);
  // An admin testing as supervisor is also denied.
  const asSup = call(env, 'switchTestRole', { role: 'supervisor' }, admin).data.token;
  assert.equal(open(env, asSup, fileId).error.code, 403);
});

test('tokens: one-time, user-bound, expiring, tamper-proof', () => {
  const { env, resident, chairman } = world();
  const fileId = submit(env, resident, 'vehicleSticker').data.application.files[0].id;
  const t = call(env, 'getFileToken', { fileId }, resident).data.token;
  assert.equal(call(env, 'downloadFile', { token: t }, chairman).error.code, 403, 'bound to the user');
  assert.equal(call(env, 'downloadFile', { token: t }, resident).ok, true);
  assert.equal(call(env, 'downloadFile', { token: t }, resident).error.code, 403, 'used once');

  const t2 = call(env, 'getFileToken', { fileId }, resident).data.token;
  const [body, sig] = t2.split('.');
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
  const forged = Buffer.from(JSON.stringify({ ...payload, f: 'a'.repeat(32) })).toString('base64url') + '.' + sig;
  assert.equal(call(env, 'downloadFile', { token: forged }, resident).error.code, 403);

  // A correctly signed token whose time is up.
  const expiredBody = Buffer.from(JSON.stringify({ ...payload, e: Date.now() - 1000 })).toString('base64url');
  const expired = expiredBody + '.' + env.ctx.signFileToken_(expiredBody);
  assert.equal(call(env, 'downloadFile', { token: expired }, resident).error.code, 403, 'expired');
  assert.match(call(env, 'downloadFile', { token: expired }, resident).error.message, /expired/);
});

test('tamper: changed bytes in Drive are refused', () => {
  const { env, resident } = world();
  const fileId = submit(env, resident, 'vehicleSticker').data.application.files[0].id;
  const row = sheetRows(env, 'Files').find((r) => r[0] === fileId);
  const f = env.gas.__drive.get(row[2]);
  const parts = f._content().split(':');
  parts[2] = Buffer.from('evil bytes here!').toString('base64');
  f.setContent(parts.join(':'));
  assert.equal(open(env, resident, fileId).error.code, 500);
  assert.ok(auditRows(env).some((r) => r[3] === 'tamper'));
});

test('tamper: moving a file to another application in the Sheet is refused', () => {
  const { env, resident, other, chairman } = world();
  const a = submit(env, resident, 'vehicleSticker').data;
  const b = submit(env, other, 'liftUsage').data;
  const rows = sheetRows(env, 'Files');
  rows.find((r) => r[0] === a.application.files[0].id)[1] = b.appNo;
  const detail = call(env, 'getApplication', { appNo: b.appNo }, chairman).data;
  assert.equal(detail.files.length, 0);
});

test('retention: closed applications past the limit and stale staged files are deleted', () => {
  const { env, resident, chairman } = world();
  const closed = submit(env, resident, 'vehicleSticker').data;
  call(env, 'decide', { appNo: closed.appNo, chairmanDecision: 'Rejected' }, chairman);
  const open_ = submit(env, resident, 'vehicleSticker').data;
  const staged = upload(env, resident, 'issue', 'photos').data.fileId;
  const old = new Date(Date.now() - 400 * 24 * 3600 * 1000).toISOString();
  const rows = sheetRows(env, 'Files');
  rows.slice(1).forEach((r) => { r[8] = old; });
  assert.equal(env.ctx.runRetention(), 2);
  const byId = (id) => rows.find((r) => r[0] === id);
  assert.equal(byId(closed.application.files[0].id)[9], 'true');
  assert.equal(byId(staged)[9], 'true');
  assert.equal(byId(open_.application.files[0].id)[9], 'false');
  assert.equal(env.gas.__drive.get(byId(staged)[2])._trashed, true);
  assert.equal(open(env, resident, closed.application.files[0].id).error.code, 404);
  assert.ok(env.gas.__triggers.some((t) => t.getHandlerFunction() === 'runRetention'));
});

test('key rotation re-encrypts file bytes and they still open', () => {
  const { env, resident } = world();
  const fileId = submit(env, resident, 'vehicleSticker').data.application.files[0].id;
  const row = sheetRows(env, 'Files').find((r) => r[0] === fileId);
  const before = env.gas.__drive.get(row[2])._content();
  env.ctx.prepareKeyRotation();
  env.ctx.rotateKeys();
  const after = env.gas.__drive.get(row[2])._content();
  assert.match(after, /^v2:/);
  assert.notEqual(before, after);
  const dl = open(env, resident, fileId);
  assert.equal(dl.ok, true, JSON.stringify(dl));
  assert.equal(dl.data.dataBase64, SAMPLE_FILES['application/pdf']);
});

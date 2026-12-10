'use strict';
/** Shared helpers for backend tests: a set-up backend, fake Google sign-in, API calls. */
const assert = require('node:assert/strict');
const { loadBackend } = require('./load');

const CLIENT_ID = 'test-client.apps.googleusercontent.com';

/** A backend with keys, Sheet, folder and OAuth client ID, and a fake tokeninfo endpoint. */
function setupBackend({ owner = 'owner@example.invalid' } = {}) {
  const env = loadBackend();
  env.gas.__ownerEmail = owner;
  env.ctx.setupAll();
  env.gas.__props.setProperty('OAUTH_CLIENT_ID', CLIENT_ID);
  // ID token format used in tests: "h.<base64url email>.s" (real tokens are signed JWTs; Google checks them).
  env.gas.__fetchHandler = (url, options) => {
    assert.equal(url, 'https://oauth2.googleapis.com/tokeninfo');
    assert.equal(options.method, 'post');
    const token = options.payload.id_token;
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    if (claims.invalid) return { code: 400, body: { error: 'invalid_token' } };
    return {
      code: 200,
      body: {
        aud: CLIENT_ID,
        iss: 'https://accounts.google.com',
        exp: String(Math.floor(Date.now() / 1000) + 3600),
        email_verified: 'true',
        name: 'Test Person',
        ...claims,
      },
    };
  };
  return env;
}

function idToken(claims) {
  return 'header.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.sig';
}

/** Calls the API like the app does and returns the parsed JSON. */
function call(env, action, data, token) {
  const body = { action };
  if (data !== undefined) body.data = data;
  if (token) body.token = token;
  const out = env.ctx.doPost({ postData: { contents: JSON.stringify(body), type: 'text/plain' } });
  return JSON.parse(out.getContent());
}

function login(env, email, extra = {}) {
  const res = call(env, 'login', { idToken: idToken({ email, ...extra }) });
  assert.equal(res.ok, true, 'login failed: ' + JSON.stringify(res));
  return res.data;
}

/** Signs in a user and gives them a role/status by editing through the backend (as an admin would). */
function makeUser(env, email, role, status = 'approved') {
  login(env, email);
  env.ctx.withLock_(() => {
    const u = env.ctx.findUser_(env.ctx.blindIndex(email));
    u.role = role;
    u.status = status;
    if (role === 'resident') u.profile.flatNo = 'A-101';
    env.ctx.saveUser_(u);
  });
  return login(env, email);
}

function auditRows(env) {
  const ss = env.gas.SpreadsheetApp.openById(env.gas.__props.getProperty('SHEET_ID'));
  return ss.getSheetByName('AuditLog')._rows.slice(1);
}

function usersSheet(env) {
  const ss = env.gas.SpreadsheetApp.openById(env.gas.__props.getProperty('SHEET_ID'));
  return ss.getSheetByName('Users');
}

function sheetRows(env, name) {
  const ss = env.gas.SpreadsheetApp.openById(env.gas.__props.getProperty('SHEET_ID'));
  return ss.getSheetByName(name)._rows;
}

/** A small valid file of each type (right magic bytes), as base64. */
const SAMPLE_FILES = {
  'image/jpeg': Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60, 7)]).toString('base64'),
  'image/png': Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(60, 3)]).toString('base64'),
  'image/webp': Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(40, 1)]).toString('base64'),
  'application/pdf': Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(60, 32)]).toString('base64'),
};

function dateFromToday(days) {
  const d = new Date(Date.now() + 330 * 60 * 1000);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Valid form fields for each type. */
function sampleFields(type) {
  switch (type) {
    case 'maintenance': return { workType: 'Painting', description: 'Paint the bedroom walls', startDate: dateFromToday(2), endDate: dateFromToday(4) };
    case 'vehicleSticker': return { vehicleType: '4-wheeler', vehicleNumber: 'gj 01 ab 1234', makeModel: 'Maruti Swift', colour: 'White' };
    case 'rentAgreement': return { tenantName: 'Ravi Patel', tenantMobile: '9876500000', periodFrom: dateFromToday(1), periodTo: dateFromToday(300) };
    case 'liftUsage': return { direction: 'In', shiftingDate: dateFromToday(3), timeSlot: '09:00-12:00', items: 'Sofa and boxes' };
    case 'issue': return { category: 'Water', location: 'Tower A lobby', description: 'Leaking pipe near the lift' };
    default: throw new Error('unknown type ' + type);
  }
}

function upload(env, token, type, fieldKey, mimeType = 'image/jpeg', dataBase64 = SAMPLE_FILES[mimeType]) {
  return call(env, 'uploadFile', { type, fieldKey, mimeType, fileName: 'my-doc', dataBase64 }, token);
}

/** Uploads the required documents for a type and submits it. Returns the response. */
function submit(env, token, type, extra = {}) {
  const files = {};
  const required = { vehicleSticker: ['rcBook'], rentAgreement: ['idProof', 'agreement'] }[type] || [];
  for (const key of required) {
    const up = upload(env, token, type, key, 'application/pdf');
    assert.equal(up.ok, true, JSON.stringify(up));
    files[key] = [up.data.fileId];
  }
  // The lift deposit is paid with the application (pass payment: null to leave it out).
  const { payment = type === 'liftUsage' ? { mode: 'Cash', reference: 'R-1001' } : undefined, ...rest } = extra;
  const body = { type, fields: sampleFields(type), files, ...rest };
  if (payment) body.payment = payment;
  return call(env, 'submitApplication', body, token);
}

module.exports = {
  setupBackend, idToken, call, login, makeUser, auditRows, usersSheet, sheetRows, CLIENT_ID,
  SAMPLE_FILES, sampleFields, dateFromToday, upload, submit,
};

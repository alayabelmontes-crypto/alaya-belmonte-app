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

module.exports = { setupBackend, idToken, call, login, makeUser, auditRows, usersSheet, CLIENT_ID };

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBackend } = require('./load');

const post = (ctx, body) => {
  const contents = typeof body === 'string' ? body : JSON.stringify(body);
  const out = ctx.doPost({ postData: { contents, type: 'text/plain' } });
  assert.equal(out.getMimeType(), 'application/json');
  return JSON.parse(out.getContent());
};

test('ping works without a session', () => {
  const { ctx } = loadBackend();
  assert.deepEqual(post(ctx, { action: 'ping' }), { ok: true, data: { pong: true, apiVersion: '1' } });
});

test('unknown actions are rejected, including prototype names', () => {
  const { ctx } = loadBackend();
  for (const action of ['nope', 'constructor', 'toString', 'hasOwnProperty']) {
    assert.deepEqual(post(ctx, { action }).error, { code: 400, message: 'Unknown action.' });
  }
});

test('malformed requests get a generic 400', () => {
  const { ctx } = loadBackend();
  const bad = [
    'not json',
    '[]',
    'null',
    { action: 5 },
    { action: '__proto__' },
    { action: 'ping', data: [] },
    { action: 'ping', data: 'x' },
    { action: 'ping', token: 123 },
  ];
  for (const b of bad) {
    assert.deepEqual(post(ctx, b), { ok: false, error: { code: 400, message: 'Bad request.' } });
  }
  assert.equal(JSON.parse(ctx.doPost(undefined).getContent()).error.code, 400);
});

test('oversized bodies get 413', () => {
  const { ctx } = loadBackend();
  const big = JSON.stringify({ action: 'ping', data: { x: 'a'.repeat(4 * 1024 * 1024) } });
  assert.equal(post(ctx, big).error.code, 413);
});

test('unexpected errors are generic and logged server-side only', () => {
  const { ctx, gas } = loadBackend();
  const original = ctx.actionTable_;
  ctx.actionTable_ = () => ({ ...original(), boom: { public: true, handler: () => { throw new Error('secret internal detail'); } } });
  const res = post(ctx, { action: 'boom' });
  assert.deepEqual(res, { ok: false, error: { code: 500, message: 'Something went wrong. Please try again.' } });
  assert.ok(gas.__logs.some((l) => l.includes('secret internal detail')));
});

test('doGet does not reveal anything', () => {
  const { ctx } = loadBackend();
  assert.deepEqual(JSON.parse(ctx.doGet().getContent()), { ok: false, error: { code: 405, message: 'Use POST.' } });
});

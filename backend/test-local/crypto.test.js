'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const nodeCrypto = require('node:crypto');
const { loadBackend } = require('./load');

function withKeys() {
  const env = loadBackend();
  env.ctx.setupKeys();
  return env;
}

test('tests.gs self-tests all pass', () => {
  const { ctx } = withKeys();
  const result = ctx.runAllTests();
  assert.equal(result.failed, 0);
  assert.ok(result.passed >= 10);
});

test('ciphertext is real AES-256-CBC + HMAC-SHA256 (checked with Node crypto)', () => {
  const { ctx, gas } = withKeys();
  const enc = ctx.encryptJson({ hello: 'world ✓' });
  const [version, ivB64, ctB64, macB64] = enc.split(':');
  const encKey = Buffer.from(gas.__props.getProperty('ENC_KEY_v1'), 'base64');
  const macKey = Buffer.from(gas.__props.getProperty('MAC_KEY_v1'), 'base64');

  const mac = nodeCrypto.createHmac('sha256', macKey).update(`${version}|${ivB64}|${ctB64}`).digest('base64');
  assert.equal(mac, macB64);

  const decipher = nodeCrypto.createDecipheriv('aes-256-cbc', encKey, Buffer.from(ivB64, 'base64'));
  const plain = Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
  assert.deepEqual(JSON.parse(plain), { hello: 'world ✓' });
});

test('decrypts data encrypted by Node crypto (interoperable format)', () => {
  const { ctx, gas } = withKeys();
  const encKey = Buffer.from(gas.__props.getProperty('ENC_KEY_v1'), 'base64');
  const macKey = Buffer.from(gas.__props.getProperty('MAC_KEY_v1'), 'base64');
  const iv = nodeCrypto.randomBytes(16);
  const cipher = nodeCrypto.createCipheriv('aes-256-cbc', encKey, iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify({ a: 'x'.repeat(100) })), cipher.final()]).toString('base64');
  const mac = nodeCrypto.createHmac('sha256', macKey).update(`v1|${iv.toString('base64')}|${ct}`).digest('base64');
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.decryptJson(`v1:${iv.toString('base64')}:${ct}:${mac}`))), { a: 'x'.repeat(100) });
});

test('byte conversion handles every byte value and lengths that are not multiples of 4', () => {
  const { ctx } = withKeys();
  for (const len of [0, 1, 2, 3, 5, 16, 17, 255]) {
    const bytes = Array.from({ length: len }, (_, i) => ((i * 37) % 256) - 128);
    const back = ctx.decryptBytes_(ctx.encryptBytes_(bytes));
    assert.deepEqual(Array.from(back), bytes);
  }
});

test('randomBytes_ returns the requested number of varied bytes', () => {
  const { ctx } = withKeys();
  const a = ctx.randomBytes_(16);
  const b = ctx.randomBytes_(16);
  assert.equal(a.length, 16);
  assert.notDeepEqual(Array.from(a), Array.from(b));
  assert.equal(ctx.randomBytes_(70).length, 70);
});

test('row MAC survives the Sheet round trip of an apostrophe-escaped value', () => {
  const { ctx } = withKeys();
  const row = { user_idx: 'x', role: 'resident', status: 'pending', session_version: '1', enc_profile: '', created_at: '', approved_by_idx: '-weird', key_version: 'v1' };
  row.row_mac = ctx.rowMac_('Users', row);
  const fromSheet = { ...row, approved_by_idx: "'-weird" };
  assert.equal(ctx.verifyRowMac_('Users', fromSheet), true);
});

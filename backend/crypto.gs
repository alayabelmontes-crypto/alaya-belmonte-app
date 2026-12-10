/**
 * Encryption, MACs, blind indexes and signatures.
 *
 * Ciphertext format:  <version>:<iv_b64>:<ciphertext_b64>:<mac_b64>
 *   - AES-256-CBC with PKCS#7 padding and a random 16-byte IV (CryptoJS)
 *   - MAC = HMAC-SHA256(MAC_KEY_<version>, "<version>|<iv_b64>|<ciphertext_b64>")
 *     (encrypt-then-MAC, computed with Utilities.computeHmacSha256Signature)
 *   - The MAC is checked with a constant-time comparison BEFORE decrypting.
 *
 * All keys live in Script Properties only. See docs/SECURITY.md.
 */

var CIPHERTEXT_PATTERN_ = /^(v[0-9]{1,3}):([A-Za-z0-9+\/]+={0,2}):([A-Za-z0-9+\/]+={0,2}):([A-Za-z0-9+\/]+={0,2})$/;
var KEY_VERSION_PATTERN_ = /^v[0-9]{1,3}$/;

/* ------------------------------------------------------------------ */
/* Byte helpers. Apps Script byte arrays are Java-style (-128..127).    */
/* ------------------------------------------------------------------ */

function bytesToWordArray_(bytes) {
  var words = [];
  for (var i = 0; i < bytes.length; i++) {
    words[i >>> 2] |= (bytes[i] & 0xff) << (24 - (i % 4) * 8);
  }
  return CryptoJS.lib.WordArray.create(words, bytes.length);
}

function wordArrayToBytes_(wordArray) {
  var out = new Array(wordArray.sigBytes);
  for (var i = 0; i < wordArray.sigBytes; i++) {
    var b = (wordArray.words[i >>> 2] >>> (24 - (i % 4) * 8)) & 0xff;
    out[i] = b > 127 ? b - 256 : b;
  }
  return out;
}

function utf8Bytes_(text) {
  return wordArrayToBytes_(CryptoJS.enc.Utf8.parse(String(text)));
}

function bytesToHex_(bytes) {
  var hex = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i] & 0xff;
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex;
}

function base64UrlEncode_(bytes) {
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}

function base64UrlDecode_(text) {
  var padded = text + '===='.slice((text.length % 4) || 4);
  return Utilities.base64DecodeWebSafe(padded);
}

/**
 * Cryptographically random bytes. Utilities.getUuid() returns random v4 UUIDs
 * from a secure generator; SHA-256 over two of them gives 32 uniform bytes.
 */
function randomBytes_(n) {
  var out = [];
  var counter = 0;
  while (out.length < n) {
    var seed = Utilities.getUuid() + '|' + Utilities.getUuid() + '|' + (counter++);
    out = out.concat(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed, Utilities.Charset.UTF_8));
  }
  return out.slice(0, n);
}

/** Compares two strings in time that does not depend on where they differ. */
function constantTimeEquals_(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  // Lengths of MACs and signatures are fixed and public, so an early return leaks nothing.
  if (a.length !== b.length) {
    return false;
  }
  var diff = 0;
  for (var i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/* ------------------------------------------------------------------ */
/* Keys                                                                */
/* ------------------------------------------------------------------ */

/** Per-execution cache so Script Properties are read once per request. */
var KEY_CACHE_ = {};

function keyBytes_(name) {
  if (KEY_CACHE_[name]) {
    return KEY_CACHE_[name];
  }
  var value = scriptProps_().getProperty(name);
  if (!value) {
    throw new Error('Missing key ' + name + '. Run setupAll() or restore keys from backup.');
  }
  var bytes = Utilities.base64Decode(value);
  if (bytes.length !== 32) {
    throw new Error('Key ' + name + ' is not 256 bits.');
  }
  KEY_CACHE_[name] = bytes;
  return bytes;
}

function clearKeyCache_() {
  KEY_CACHE_ = {};
}

function currentKeyVersion_() {
  var v = scriptProps_().getProperty(CONFIG.PROP.CURRENT_KEY_VERSION) || 'v1';
  if (!KEY_VERSION_PATTERN_.test(v)) {
    throw new Error('Bad CURRENT_KEY_VERSION');
  }
  return v;
}

function encKeyName_(version) {
  if (!KEY_VERSION_PATTERN_.test(version)) {
    throw new Error('Bad key version');
  }
  return 'ENC_KEY_' + version;
}

function macKeyName_(version) {
  if (!KEY_VERSION_PATTERN_.test(version)) {
    throw new Error('Bad key version');
  }
  return 'MAC_KEY_' + version;
}

function hmacBytes_(message, keyName) {
  var msg = typeof message === 'string' ? utf8Bytes_(message) : message;
  return Utilities.computeHmacSha256Signature(msg, keyBytes_(keyName));
}

/* ------------------------------------------------------------------ */
/* Authenticated encryption                                            */
/* ------------------------------------------------------------------ */

/** Encrypts a byte array. Returns "<version>:<iv>:<ciphertext>:<mac>". */
function encryptBytes_(plainBytes, version) {
  version = version || currentKeyVersion_();
  var iv = randomBytes_(16);
  var encrypted = CryptoJS.AES.encrypt(
    bytesToWordArray_(plainBytes),
    bytesToWordArray_(keyBytes_(encKeyName_(version))),
    { iv: bytesToWordArray_(iv), mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 }
  );
  var ivB64 = Utilities.base64Encode(iv);
  var ctB64 = encrypted.ciphertext.toString(CryptoJS.enc.Base64);
  var mac = Utilities.base64Encode(hmacBytes_(version + '|' + ivB64 + '|' + ctB64, macKeyName_(version)));
  return version + ':' + ivB64 + ':' + ctB64 + ':' + mac;
}

/** Returns the key version of a ciphertext string, or null if it is not one. */
function ciphertextVersion_(text) {
  var m = typeof text === 'string' ? CIPHERTEXT_PATTERN_.exec(text) : null;
  return m ? m[1] : null;
}

/** Verifies the MAC (constant time) and decrypts. Throws on any problem. */
function decryptBytes_(text) {
  var m = typeof text === 'string' ? CIPHERTEXT_PATTERN_.exec(text) : null;
  if (!m) {
    throw new Error('Integrity check failed: bad ciphertext format');
  }
  var version = m[1];
  var ivB64 = m[2];
  var ctB64 = m[3];
  var expected = Utilities.base64Encode(hmacBytes_(version + '|' + ivB64 + '|' + ctB64, macKeyName_(version)));
  if (!constantTimeEquals_(expected, m[4])) {
    throw new Error('Integrity check failed: MAC mismatch');
  }
  var iv = Utilities.base64Decode(ivB64);
  if (iv.length !== 16) {
    throw new Error('Integrity check failed: bad IV');
  }
  var decrypted = CryptoJS.AES.decrypt(
    CryptoJS.lib.CipherParams.create({ ciphertext: CryptoJS.enc.Base64.parse(ctB64) }),
    bytesToWordArray_(keyBytes_(encKeyName_(version))),
    { iv: bytesToWordArray_(iv), mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 }
  );
  return wordArrayToBytes_(decrypted);
}

/** Encrypts any JSON-serialisable value. */
function encryptJson(obj, version) {
  return encryptBytes_(utf8Bytes_(JSON.stringify(obj)), version);
}

/** Decrypts a value produced by encryptJson. Throws if tampered. */
function decryptJson(text) {
  var bytes = decryptBytes_(text);
  return JSON.parse(CryptoJS.enc.Utf8.stringify(bytesToWordArray_(bytes)));
}

/* ------------------------------------------------------------------ */
/* Blind indexes, row MACs, signatures                                 */
/* ------------------------------------------------------------------ */

/** Lower-case, trimmed, single-spaced. Used before blind-indexing. */
function normaliseForIndex_(value) {
  return String(value === null || value === undefined ? '' : value).trim().toLowerCase().replace(/\s+/g, ' ');
}

/** HMAC-SHA256(normalised value, INDEX_KEY) as hex. Stable for search; reveals nothing without the key. */
function blindIndex(value) {
  return bytesToHex_(hmacBytes_(normaliseForIndex_(value), CONFIG.KEYS.INDEX));
}

/**
 * Normalises a cell for MAC computation so the MAC is the same before and
 * after a round trip through Google Sheets.
 */
function normaliseCell_(value) {
  if (value === null || value === undefined) {
    return '';
  }
  if (Object.prototype.toString.call(value) === '[object Date]') {
    return value.toISOString();
  }
  var s = String(value);
  if (/^'[=+\-@\t\r]/.test(s)) {
    s = s.slice(1);
  }
  return s;
}

/**
 * MAC over every column of a row except row_mac, bound to the sheet name.
 * Detects manual edits in the Sheet (for example changing a role to "admin"
 * or copying someone else's encrypted profile into another row).
 */
function rowMac_(sheetName, rowObj) {
  var version = rowObj.key_version || currentKeyVersion_();
  var parts = SHEETS[sheetName]
    .filter(function (h) { return h !== 'row_mac'; })
    .map(function (h) { return normaliseCell_(rowObj[h]); });
  var message = 'row|' + sheetName + '|' + JSON.stringify(parts);
  return Utilities.base64Encode(hmacBytes_(message, macKeyName_(version)));
}

function verifyRowMac_(sheetName, rowObj) {
  return constantTimeEquals_(rowMac_(sheetName, rowObj), normaliseCell_(rowObj.row_mac));
}

/** Signature for a lift permit QR code: HMAC(PERMIT_KEY, "permit|no|date"), base64url. */
function permitSignature_(permitNo, validDate) {
  return base64UrlEncode_(hmacBytes_('permit|' + permitNo + '|' + validDate, CONFIG.KEYS.PERMIT));
}

function verifyPermitSignature_(permitNo, validDate, signature) {
  return constantTimeEquals_(permitSignature_(permitNo, validDate), String(signature || ''));
}

/** Signature for the "verify" QR on approval letters and maintenance receipts. */
function docSignature_(ref) {
  return base64UrlEncode_(hmacBytes_('verify|' + ref, CONFIG.KEYS.PERMIT));
}

function verifyDocSignature_(ref, signature) {
  return constantTimeEquals_(docSignature_(ref), String(signature || ''));
}

/** Short, non-secret fingerprint of a key, to check a restored backup matches. */
function keyFingerprint_(name) {
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.base64Encode(keyBytes_(name)), Utilities.Charset.UTF_8);
  return bytesToHex_(digest).slice(0, 12);
}

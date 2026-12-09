/**
 * Self-tests that run INSIDE Apps Script with the real keys.
 * Run runAllTests() from the editor after setupAll(). They read keys but
 * never write to the Sheet or Drive. The same tests also run in CI (Node).
 */

function runAllTests() {
  var tests = selfTests_();
  var passed = 0;
  var failures = [];
  Object.keys(tests).forEach(function (name) {
    try {
      tests[name]();
      passed++;
    } catch (err) {
      failures.push(name + ': ' + (err && err.message ? err.message : String(err)));
    }
  });
  console.log('Self-tests: ' + passed + ' passed, ' + failures.length + ' failed.' +
    (failures.length ? '\n' + failures.join('\n') : ''));
  if (failures.length) {
    throw new Error(failures.length + ' self-test(s) failed. See the log.');
  }
  return { passed: passed, failed: 0 };
}

function assertTrue_(condition, message) {
  if (!condition) {
    throw new Error(message || 'assertion failed');
  }
}

function assertThrows_(fn, message) {
  var threw = false;
  try {
    fn();
  } catch (err) {
    threw = true;
  }
  assertTrue_(threw, message || 'expected an error');
}

/** Changes one character of a string at position i (to a different valid base64 char). */
function flipChar_(text, i) {
  var c = text.charAt(i);
  return text.slice(0, i) + (c === 'A' ? 'B' : 'A') + text.slice(i + 1);
}

function selfTests_() {
  return {
    encryptDecryptRoundTrip: function () {
      var value = { name: 'આલય Résident', flat: 'A-101', n: 42, list: [1, 'two'], empty: '' };
      var enc = encryptJson(value);
      assertTrue_(/^v[0-9]+:/.test(enc), 'version prefix');
      assertTrue_(enc.indexOf('A-101') < 0, 'plain text must not appear in ciphertext');
      assertTrue_(JSON.stringify(decryptJson(enc)) === JSON.stringify(value), 'round trip');
    },

    encryptionUsesRandomIv: function () {
      var a = encryptJson({ x: 1 });
      var b = encryptJson({ x: 1 });
      assertTrue_(a !== b, 'same value must encrypt differently each time');
      assertTrue_(a.split(':')[1] !== b.split(':')[1], 'IVs differ');
    },

    tamperedCiphertextIsRejected: function () {
      var enc = encryptJson({ secret: 'mobile 9876543210' });
      var parts = enc.split(':');
      assertThrows_(function () { decryptJson([parts[0], parts[1], flipChar_(parts[2], 3), parts[3]].join(':')); }, 'ciphertext change');
      assertThrows_(function () { decryptJson([parts[0], flipChar_(parts[1], 2), parts[2], parts[3]].join(':')); }, 'IV change');
      assertThrows_(function () { decryptJson([parts[0], parts[1], parts[2], flipChar_(parts[3], 5)].join(':')); }, 'MAC change');
      assertThrows_(function () { decryptJson([parts[0], parts[1], parts[2]].join(':')); }, 'missing MAC');
      assertThrows_(function () { decryptJson('v999:' + parts.slice(1).join(':')); }, 'unknown version');
      assertThrows_(function () { decryptJson('not encrypted'); }, 'garbage');
    },

    swappedCiphertextPartsAreRejected: function () {
      var a = encryptJson({ who: 'a' }).split(':');
      var b = encryptJson({ who: 'b' }).split(':');
      assertThrows_(function () { decryptJson([a[0], a[1], b[2], a[3]].join(':')); }, 'mixing two ciphertexts');
    },

    blindIndexIsStableAndNormalised: function () {
      var a = blindIndex('Resident@Example.com');
      assertTrue_(/^[0-9a-f]{64}$/.test(a), 'hex');
      assertTrue_(a === blindIndex('  resident@example.com '), 'case and spaces ignored');
      assertTrue_(a !== blindIndex('other@example.com'), 'different values differ');
      assertTrue_(a.indexOf('resident') < 0, 'does not contain the value');
    },

    constantTimeEquals: function () {
      assertTrue_(constantTimeEquals_('abc', 'abc'), 'equal');
      assertTrue_(!constantTimeEquals_('abc', 'abd'), 'different');
      assertTrue_(!constantTimeEquals_('abc', 'abcd'), 'different length');
      assertTrue_(!constantTimeEquals_('abc', null), 'non-string');
    },

    sessionTokenValid: function () {
      var token = issueSession_({ idx: 'u1', role: 'resident', sessionVersion: 3 }).token;
      var payload = readSession_(token);
      assertTrue_(payload.u === 'u1' && payload.r === 'resident' && payload.v === 3, 'payload');
      assertTrue_(payload.e > Date.now() + 11 * 3600 * 1000, '12 hour expiry');
    },

    sessionTokenExpiredIsRejected: function () {
      var token = signSessionPayload_({ u: 'u1', r: 'resident', v: 1, e: Date.now() - 1000, n: 'x' });
      assertThrows_(function () { readSession_(token); }, 'expired');
    },

    sessionTokenTamperingIsRejected: function () {
      var token = issueSession_({ idx: 'u1', role: 'resident', sessionVersion: 1 }).token;
      var parts = token.split('.');
      var forged = base64UrlEncode_(utf8Bytes_(JSON.stringify({ u: 'u1', r: 'admin', v: 1, e: Date.now() + 1e7, n: 'x' })));
      assertThrows_(function () { readSession_(forged + '.' + parts[1]); }, 'changed payload');
      assertThrows_(function () { readSession_(parts[0] + '.' + flipChar_(parts[1], 4)); }, 'changed signature');
      assertThrows_(function () { readSession_(parts[0]); }, 'missing signature');
      assertThrows_(function () { readSession_(''); }, 'empty');
    },

    permitSignature: function () {
      var sig = permitSignature_('AB-00012', '2026-12-20');
      assertTrue_(verifyPermitSignature_('AB-00012', '2026-12-20', sig), 'valid');
      assertTrue_(!verifyPermitSignature_('AB-00013', '2026-12-20', sig), 'other permit');
      assertTrue_(!verifyPermitSignature_('AB-00012', '2026-12-21', sig), 'other date');
      assertTrue_(!verifyPermitSignature_('AB-00012', '2026-12-20', flipChar_(sig, 2)), 'changed signature');
    },

    rowMacDetectsEdits: function () {
      var row = {
        user_idx: blindIndex('a@example.com'), role: 'resident', status: 'approved', session_version: '1',
        enc_profile: encryptJson({ name: 'A' }), created_at: '2026-01-01T00:00:00.000Z', approved_by_idx: '', key_version: currentKeyVersion_()
      };
      row.row_mac = rowMac_('Users', row);
      assertTrue_(verifyRowMac_('Users', row), 'valid');
      var edited = JSON.parse(JSON.stringify(row));
      edited.role = 'admin';
      assertTrue_(!verifyRowMac_('Users', edited), 'role edited by hand');
      var swapped = JSON.parse(JSON.stringify(row));
      swapped.enc_profile = encryptJson({ name: 'B' });
      assertTrue_(!verifyRowMac_('Users', swapped), 'profile swapped');
    },

    finalStatusRules: function () {
      assertTrue_(computeFinalStatus_('Approved', 'Pending', 'Verified', 'ANY') === 'Approved', 'ANY approves');
      assertTrue_(computeFinalStatus_('Approved', 'Pending', 'Verified', 'BOTH') === 'Pending', 'BOTH waits');
      assertTrue_(computeFinalStatus_('Approved', 'Approved', 'Pending', 'BOTH') === 'Pending', 'payment gates');
      assertTrue_(computeFinalStatus_('Approved', 'Rejected', 'Verified', 'ANY') === 'Rejected', 'reject wins');
      assertTrue_(computeFinalStatus_('Approved', 'Approved', 'Rejected', 'ANY') === 'Rejected', 'payment rejected');
    },

    fileSignatures: function () {
      var png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0].map(function (b) { return b > 127 ? b - 256 : b; });
      var pdf = utf8Bytes_('%PDF-1.7 hello');
      assertTrue_(magicBytesMatch_(png, 'image/png'), 'png');
      assertTrue_(!magicBytesMatch_(png, 'image/jpeg'), 'png is not jpeg');
      assertTrue_(magicBytesMatch_(pdf, 'application/pdf'), 'pdf');
      assertTrue_(!magicBytesMatch_(utf8Bytes_('<html></html>'), 'application/pdf'), 'html is not pdf');
    },

    formConfigMatchesServer: function () {
      applicationTypes_().forEach(function (type) {
        var form = formType_(type);
        assertTrue_(form.fields.length > 0, type + ' has fields');
        (form.files || []).forEach(function (f) {
          f.accept.forEach(function (kind) { assertTrue_(!!MIME_BY_KIND_[kind], type + ' accept ' + kind); });
        });
      });
    }
  };
}

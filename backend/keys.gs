/**
 * Key backup and key rotation. Run these from the Apps Script editor as the
 * owner account. Only the owner can see Script Properties and execution logs.
 *
 *   exportKeyBackup()      shows all keys ONCE in the execution log, to copy offline
 *   exportKeyBackupAgain() shows them again (deliberate second step)
 *   prepareKeyRotation()   creates the next ENC_KEY_vN / MAC_KEY_vN
 *   rotateKeys()           re-encrypts every row with the new keys (resumable)
 *   rotationStatus()       counts rows per key version
 */

var KEY_NAME_PATTERN_ = /^(ENC_KEY_v[0-9]{1,3}|MAC_KEY_v[0-9]{1,3}|INDEX_KEY|SESSION_KEY|PERMIT_KEY|FILE_TOKEN_KEY)$/;

/** Sheets with encrypted columns, for rotation. */
var ROTATION_SHEETS_ = [
  { name: 'Users', column: 'enc_profile' },
  { name: 'Applications', column: 'enc_payload' },
  { name: 'Files', column: 'enc_original_name' },
  { name: 'AuditLog', column: 'enc_details' },
  { name: 'Dues', column: 'enc_details' }
];

/** Time budget per run, under the 6-minute Apps Script limit. */
var ROTATION_BUDGET_MS_ = 4.5 * 60 * 1000;

function exportKeyBackup() {
  return showKeyBackup_(false);
}

function exportKeyBackupAgain() {
  return showKeyBackup_(true);
}

function showKeyBackup_(force) {
  var props = scriptProps_();
  var shownAt = props.getProperty(CONFIG.PROP.KEY_BACKUP_SHOWN_AT);
  if (shownAt && !force) {
    throw new Error('The key backup was already shown on ' + shownAt +
      '. If you really need it again, run exportKeyBackupAgain().');
  }
  var all = props.getProperties();
  var names = Object.keys(all).filter(function (n) { return KEY_NAME_PATTERN_.test(n); }).sort();
  var lines = [
    '==================== ALAYA BELMONTE KEY BACKUP ====================',
    'WARNING: anyone with these keys can read all personal data.',
    'Copy them into a password manager, or print and seal this page.',
    'Then clear this log (do not screenshot it, do not email it).',
    'LOST KEYS = PERMANENTLY LOST DATA.',
    'Created: ' + nowIso_() + '   Current key version: ' + currentKeyVersion_(),
    ''
  ];
  names.forEach(function (n) {
    lines.push(n + ' = ' + all[n] + '    (fingerprint ' + keyFingerprint_(n) + ')');
  });
  lines.push('', 'To restore: Project Settings -> Script properties -> add each name and value exactly,',
    'then run checkSetup() and compare the fingerprints.', '==================================================================');
  console.log(lines.join('\n'));
  props.setProperty(CONFIG.PROP.KEY_BACKUP_SHOWN_AT, nowIso_());
  return names.length;
}

/** Creates the next key version (does not switch to it yet). */
function prepareKeyRotation() {
  var props = scriptProps_();
  var current = currentKeyVersion_();
  var pending = props.getProperty(CONFIG.PROP.ROTATION_TARGET);
  if (pending) {
    throw new Error('A rotation to ' + pending + ' is already in progress. Run rotateKeys().');
  }
  var next = 'v' + (Number(current.slice(1)) + 1);
  if (props.getProperty(encKeyName_(next)) || props.getProperty(macKeyName_(next))) {
    throw new Error('Keys for ' + next + ' already exist. Refusing to overwrite them.');
  }
  var values = {};
  values[encKeyName_(next)] = generateKey_();
  values[macKeyName_(next)] = generateKey_();
  values[CONFIG.PROP.ROTATION_TARGET] = next;
  props.setProperties(values, false);
  console.log('Created ' + encKeyName_(next) + ' and ' + macKeyName_(next) + '. Now run rotateKeys().');
  return next;
}

/**
 * Re-encrypts every encrypted value with the new key version. New writes
 * use the new version from the start. Runs in batches; if time runs out it
 * schedules itself to continue a minute later. Safe to run again at any time.
 */
function rotateKeys() {
  var props = scriptProps_();
  var target = props.getProperty(CONFIG.PROP.ROTATION_TARGET);
  if (!target) {
    throw new Error('No rotation in progress. Run prepareKeyRotation() first.');
  }
  keyBytes_(encKeyName_(target));
  keyBytes_(macKeyName_(target));
  props.setProperty(CONFIG.PROP.CURRENT_KEY_VERSION, target);
  clearKeyCache_();

  var started = Date.now();
  var result = { rotated: 0, skippedTampered: 0, done: false };
  var outOfTime = ROTATION_SHEETS_.some(function (spec) {
    return rotateSheet_(spec, target, started, result);
  });

  deleteTriggersFor_('rotateKeys');
  if (outOfTime) {
    ScriptApp.newTrigger('rotateKeys').timeBased().after(60 * 1000).create();
    console.log('Rotation continues in about a minute: ' + JSON.stringify(result));
    return result;
  }
  props.deleteProperty(CONFIG.PROP.ROTATION_TARGET);
  result.done = true;
  auditQuiet_({ idx: 'owner', role: 'owner' }, 'key_rotate', '', 'ok', { version: target, rotated: result.rotated, skippedTampered: result.skippedTampered });
  console.log('Rotation to ' + target + ' complete: ' + JSON.stringify(result) +
    '. Run exportKeyBackupAgain() and store the new keys offline.');
  return result;
}

/** Rotates one sheet. Returns true if it ran out of time. */
function rotateSheet_(spec, target, started, result) {
  var hasMac = SHEETS[spec.name].indexOf('row_mac') >= 0;
  var rows = readTable_(spec.name).filter(function (r) {
    return r[spec.column] && r.key_version !== target;
  });
  for (var i = 0; i < rows.length; i += 25) {
    if (Date.now() - started > ROTATION_BUDGET_MS_) {
      return true;
    }
    withLock_(function () {
      rows.slice(i, i + 25).forEach(function (stale) {
        // Re-read under the lock: the API may have rewritten the row meanwhile.
        var row = findRowAt_(spec.name, stale._row);
        if (row.key_version === target || !row[spec.column]) {
          return;
        }
        if (hasMac && !verifyRowMac_(spec.name, row)) {
          console.error(spec.name + ' row ' + row._row + ' failed its integrity check; not rotated.');
          result.skippedTampered++;
          return;
        }
        var plain = decryptJson(row[spec.column]);
        row[spec.column] = encryptJson(plain, target);
        if (spec.name === 'Files' && typeof rotateFileBytes_ === 'function') {
          rotateFileBytes_(row, target);
        }
        row.key_version = target;
        writeRow_(spec.name, row);
        result.rotated++;
      });
    });
  }
  return false;
}

function findRowAt_(name, rowNumber) {
  var headers = SHEETS[name];
  var values = sheet_(name).getRange(rowNumber, 1, 1, headers.length).getValues()[0];
  var obj = { _row: rowNumber };
  headers.forEach(function (h, c) { obj[h] = cellToString_(values[c], h); });
  return obj;
}

function deleteTriggersFor_(functionName) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === functionName) {
      ScriptApp.deleteTrigger(t);
    }
  });
}

/** Counts encrypted rows per key version, per sheet. */
function rotationStatus() {
  var status = {
    currentKeyVersion: currentKeyVersion_(),
    rotationTarget: scriptProps_().getProperty(CONFIG.PROP.ROTATION_TARGET) || null,
    sheets: {}
  };
  ROTATION_SHEETS_.forEach(function (spec) {
    var counts = {};
    readTable_(spec.name).forEach(function (r) {
      if (r[spec.column]) {
        counts[r.key_version || 'unknown'] = (counts[r.key_version || 'unknown'] || 0) + 1;
      }
    });
    status.sheets[spec.name] = counts;
  });
  console.log(JSON.stringify(status, null, 2));
  return status;
}

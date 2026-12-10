/**
 * One-time setup. Run these from the Apps Script editor while signed in as
 * the SOCIETY Google account:
 *
 *   1. setupAll()      - creates keys (only if none exist), the Sheet and the Drive folder.
 *   2. checkSetup()    - prints what is configured (never prints key values).
 *
 * The Sheet and the folder are created PRIVATE (shared with nobody). Do not share them.
 */

/** Every secret key created by setupKeys(). */
function allKeyNames_() {
  var k = CONFIG.KEYS;
  return [k.ENC, k.MAC, k.INDEX, k.SESSION, k.PERMIT, k.FILE_TOKEN];
}

/**
 * Generates a random 256-bit key, base64-encoded.
 * Apps Script has no direct CSPRNG API; Utilities.getUuid() returns random
 * (version 4) UUIDs from a secure generator. Four UUIDs give 488 random bits,
 * which SHA-256 condenses to a uniform 256-bit key.
 */
function generateKey_() {
  var seed = [Utilities.getUuid(), Utilities.getUuid(), Utilities.getUuid(), Utilities.getUuid()].join('|');
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed, Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}

/**
 * Creates all secret keys in Script Properties.
 * REFUSES to run if any key already exists: overwriting a key would make all
 * existing encrypted data unreadable forever.
 */
function setupKeys() {
  var props = scriptProps_();
  var names = allKeyNames_();
  var existing = names.filter(function (name) { return !!props.getProperty(name); });
  if (existing.length > 0) {
    throw new Error('Refusing to overwrite existing keys (' + existing.join(', ') +
      '). Overwriting would destroy access to encrypted data. Use rotateKeys() to change keys.');
  }
  var values = {};
  names.forEach(function (name) { values[name] = generateKey_(); });
  values[CONFIG.PROP.CURRENT_KEY_VERSION] = 'v1';
  props.setProperties(values, false);
  console.log('Created keys: ' + names.join(', ') +
    '. IMPORTANT: make an offline backup with exportKeyBackup() (see docs/SECURITY.md).');
  return names;
}

/** True if all keys exist; throws if only some exist (inconsistent state). */
function keysPresent_() {
  var props = scriptProps_();
  var names = allKeyNames_();
  var present = names.filter(function (name) { return !!props.getProperty(name); });
  if (present.length === 0) {
    return false;
  }
  if (present.length !== names.length) {
    var missing = names.filter(function (n) { return present.indexOf(n) < 0; });
    throw new Error('Some keys are missing (' + missing.join(', ') +
      '). Restore them from your key backup; do not generate new ones.');
  }
  return true;
}

/** Creates the private spreadsheet (once) and every tab with its header row. Safe to re-run. */
function setupSheets() {
  var props = scriptProps_();
  var id = props.getProperty(CONFIG.PROP.SHEET_ID);
  var ss;
  if (id) {
    ss = SpreadsheetApp.openById(id);
  } else {
    ss = SpreadsheetApp.create(CONFIG.SPREADSHEET_NAME);
    props.setProperty(CONFIG.PROP.SHEET_ID, ss.getId());
  }

  Object.keys(SHEETS).forEach(function (name) {
    var headers = SHEETS[name];
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    } else {
      var current = sh.getRange(1, 1, 1, headers.length).getValues()[0];
      for (var i = 0; i < headers.length; i++) {
        if (current[i] !== headers[i]) {
          throw new Error('Tab "' + name + '" has an unexpected header in column ' + (i + 1) +
            ' ("' + current[i] + '" instead of "' + headers[i] + '"). Fix it by hand; setup will not overwrite data.');
        }
      }
    }
    sh.setFrozenRows(1);
    // Plain text format: stops Sheets from turning ISO dates or numbers into other types.
    sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
  });

  // Remove the empty default tab created with a new spreadsheet.
  ss.getSheets().forEach(function (sh) {
    if (!Object.prototype.hasOwnProperty.call(SHEETS, sh.getName()) && sh.getLastRow() === 0 && ss.getSheets().length > 1) {
      ss.deleteSheet(sh);
    }
  });

  seedSettings_(ss.getSheetByName('Settings'));
  return ss.getId();
}

/** Adds any default setting that is not present yet. Never changes existing values. */
function seedSettings_(sh) {
  var last = sh.getLastRow();
  var existing = {};
  if (last > 1) {
    sh.getRange(2, 1, last - 1, 1).getValues().forEach(function (row) { existing[row[0]] = true; });
  }
  var now = nowIso_();
  // Plain text, so Sheets keeps "04-30" as written (not a date).
  sh.getRange(Math.max(2, last + 1), 1, Object.keys(DEFAULT_SETTINGS).length, 3).setNumberFormat('@');
  Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
    if (!existing[key]) {
      sh.appendRow([key, safeCell_(DEFAULT_SETTINGS[key]), now]);
    }
  });
}

/** Creates the private Drive folder for encrypted files (once) and checks it is not shared. */
function setupDriveFolder() {
  var props = scriptProps_();
  var id = props.getProperty(CONFIG.PROP.FOLDER_ID);
  var folder;
  if (id) {
    folder = DriveApp.getFolderById(id);
  } else {
    folder = DriveApp.createFolder(CONFIG.FOLDER_NAME);
    props.setProperty(CONFIG.PROP.FOLDER_ID, folder.getId());
  }
  assertPrivate_(folder, 'Drive folder');
  return folder.getId();
}

/** Throws if a Drive item (file or folder) is shared with anyone. */
function assertPrivate_(item, label) {
  var access = item.getSharingAccess();
  var shared = access !== DriveApp.Access.PRIVATE ||
    item.getEditors().length > 0 || item.getViewers().length > 0;
  if (shared) {
    throw new Error(label + ' is shared. Remove all sharing in Google Drive (Share -> Restricted, remove people) and run setup again.');
  }
}

/** Runs the whole setup. Safe to re-run: existing keys, sheets and folder are kept. */
function setupAll() {
  var createdKeys = false;
  if (!keysPresent_()) {
    setupKeys();
    createdKeys = true;
  }
  var sheetId = setupSheets();
  assertPrivate_(DriveApp.getFileById(sheetId), 'Spreadsheet');
  var folderId = setupDriveFolder();
  var firstAdmin = setupFirstAdmin_();
  var summary = { keysCreated: createdKeys, sheetId: sheetId, folderId: folderId, firstAdmin: firstAdmin };
  console.log('Setup complete: ' + JSON.stringify(summary));
  return summary;
}

/** Prints the setup status. Never prints key values. */
function checkSetup() {
  var props = scriptProps_();
  var status = {
    keys: {},
    currentKeyVersion: props.getProperty(CONFIG.PROP.CURRENT_KEY_VERSION) || null,
    sheetId: props.getProperty(CONFIG.PROP.SHEET_ID) ? 'set' : 'MISSING',
    folderId: props.getProperty(CONFIG.PROP.FOLDER_ID) ? 'set' : 'MISSING',
    oauthClientId: props.getProperty(CONFIG.PROP.OAUTH_CLIENT_ID) ? 'set' : 'MISSING',
    firstAdminEmail: props.getProperty(CONFIG.PROP.FIRST_ADMIN_EMAIL) || 'MISSING',
    keyBackupShownAt: props.getProperty(CONFIG.PROP.KEY_BACKUP_SHOWN_AT) || 'NEVER - run exportKeyBackup()'
  };
  allKeyNames_().forEach(function (name) {
    // A fingerprint is a short hash: safe to show, and lets you check a restored backup.
    status.keys[name] = props.getProperty(name) ? 'present, fingerprint ' + keyFingerprint_(name) : 'MISSING';
  });
  console.log(JSON.stringify(status, null, 2));
  return status;
}

/**
 * The account that runs setupAll() (the society/owner account) becomes the
 * first admin when it first signs in to the app. Nothing is hard-coded: to use
 * a different account, set the Script Property FIRST_ADMIN_EMAIL by hand
 * before that account signs in. It only works while there is no admin yet.
 */
function setupFirstAdmin_() {
  var props = scriptProps_();
  var existing = props.getProperty(CONFIG.PROP.FIRST_ADMIN_EMAIL);
  if (existing) {
    return existing;
  }
  var email = Session.getEffectiveUser().getEmail();
  if (!email) {
    throw new Error('Could not read the account email. Set the Script Property FIRST_ADMIN_EMAIL by hand.');
  }
  props.setProperty(CONFIG.PROP.FIRST_ADMIN_EMAIL, email.toLowerCase());
  console.log('First admin will be ' + email + ' (when this account signs in to the app).');
  return email.toLowerCase();
}

/**
 * Admin screens: settings, audit log, system status and integrity check.
 * Admin only (checked in api.gs). Nothing here ever returns key values.
 */

/** Rules for each setting the admin can change in the app. */
var SETTING_RULES_ = {
  approvalRule: { kind: 'enum', values: ['ANY', 'BOTH'] },
  autoApproveResidents: { kind: 'boolean' },
  liftDeposit: { kind: 'int', min: 0, max: 100000 },
  detailedEmails: { kind: 'boolean' },
  ownerMonthly: { kind: 'int', min: 0, max: 1000000 },
  tenantMonthly: { kind: 'int', min: 0, max: 1000000 },
  yearlyDiscountMonths: { kind: 'int', min: 0, max: 11 },
  monthlyDueDay: { kind: 'int', min: 1, max: 31 },
  yearlyDueDate: { kind: 'monthday' },
  monthlyLateFee: { kind: 'int', min: 0, max: 100000 },
  yearlyLateFee: { kind: 'int', min: 0, max: 100000 },
  lateFeeFrom: { kind: 'month' },
  upiId: { kind: 'upi' },
  upiName: { kind: 'text', max: 60 },
  photoRetentionDays: { kind: 'int', min: 30, max: 3650 },
  maxUploadMb: { kind: 'int', min: 1, max: 2 },
  appUrl: { kind: 'url' }
};

var AUDIT_PAGE_SIZE_ = 50;

/** The current settings as the app edits them. */
function adminGetSettings_() {
  var s = getSettings_();
  var raw = {};
  readTable_('Settings').forEach(function (r) {
    raw[r.key] = r.updated_at;
  });
  return {
    values: {
      approvalRule: s.approvalRule,
      autoApproveResidents: s.autoApproveResidents,
      liftDeposit: s.liftDeposit,
      detailedEmails: s.detailedEmails,
      ownerMonthly: s.ownerMonthly,
      tenantMonthly: s.tenantMonthly,
      yearlyDiscountMonths: s.yearlyDiscountMonths,
      upiId: s.upiId,
      upiName: s.upiName,
      photoRetentionDays: s.photoRetentionDays,
      maxUploadMb: s.maxUploadMb,
      appUrl: s.appUrl === CONFIG.APP_URL ? '' : s.appUrl
    },
    defaultAppUrl: CONFIG.APP_URL,
    updatedAt: raw
  };
}

/** Checks one value against its rule and returns it as the text stored in the sheet. */
function settingText_(key, value) {
  var rule = SETTING_RULES_[key];
  if (!rule) {
    throw new ApiError(400, 'Unknown setting: ' + String(key).slice(0, 40) + '.');
  }
  if (rule.kind === 'enum') {
    if (rule.values.indexOf(value) < 0) {
      throw new ApiError(400, key + ' must be one of ' + rule.values.join(', ') + '.');
    }
    return value;
  }
  if (rule.kind === 'boolean') {
    if (typeof value !== 'boolean') {
      throw new ApiError(400, key + ' must be true or false.');
    }
    return value ? 'true' : 'false';
  }
  if (rule.kind === 'int') {
    if (typeof value !== 'number' || !isFinite(value) || Math.floor(value) !== value || value < rule.min || value > rule.max) {
      throw new ApiError(400, key + ' must be a whole number from ' + rule.min + ' to ' + rule.max + '.');
    }
    return String(value);
  }
  if (rule.kind === 'monthday') {
    if (typeof value !== 'string' || !isMonthDay_(value)) {
      throw new ApiError(400, 'The last date for the full year must be a real day, written MM-DD (for example 04-30).');
    }
    return value;
  }
  if (rule.kind === 'month') {
    if (typeof value !== 'string' || (value !== '' && !MONTH_KEY_PATTERN_.test(value))) {
      throw new ApiError(400, 'The first month for late fees must look like 2026-04 (or be empty for every month).');
    }
    return value;
  }
  if (rule.kind === 'upi') {
    var upi = typeof value === 'string' ? value.trim() : null;
    if (upi === null || (upi !== '' && !UPI_ID_PATTERN.test(upi))) {
      throw new ApiError(400, 'UPI ID must look like society@bank (or be empty to turn online payment off).');
    }
    return upi;
  }
  if (rule.kind === 'text') {
    var text = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : null;
    if (text === null || text.length > rule.max || /[<>]/.test(text)) {
      throw new ApiError(400, key + ' must be plain text of at most ' + rule.max + ' characters.');
    }
    return text;
  }
  // url: empty (use the default) or an https address without spaces.
  var url = typeof value === 'string' ? value.trim() : null;
  if (url === null || (url !== '' && (!/^https:\/\/[a-z0-9.-]+(:[0-9]{2,5})?(\/[^\s<>"']*)?$/i.test(url) || url.length > 200))) {
    throw new ApiError(400, 'App address must start with https:// (or be empty for the default).');
  }
  return url.replace(/\/+$/, '');
}

/** data { settings: { key: value } }. Only changed keys are written; every change is audited. */
function adminUpdateSettings_(data, ctx) {
  var changed = writeSettings_(data.settings, ctx, 'settings_update');
  var out = adminGetSettings_();
  out.changed = changed;
  return out;
}

/**
 * Checks and saves settings. Only changed keys are written (as plain text, so
 * Sheets never turns "04-30" into a date); every change is audited.
 * Returns the keys that changed.
 */
function writeSettings_(input, ctx, auditAction) {
  var keys = Object.keys(input);
  if (!keys.length) {
    throw new ApiError(400, 'Nothing to change.');
  }
  var texts = {};
  keys.forEach(function (k) { texts[k] = settingText_(k, input[k]); });

  var sh = sheet_('Settings');
  var rows = readTable_('Settings');
  var byKey = {};
  rows.forEach(function (r) { byKey[r.key] = r; });
  var now = nowIso_();
  var changes = {};
  var next = sh.getLastRow() + 1;
  keys.forEach(function (k) {
    var row = byKey[k];
    var before = row ? settingCell_(k, row.value) : DEFAULT_SETTINGS[k];
    if (before === texts[k]) {
      return;
    }
    changes[k] = { from: before, to: texts[k] };
    var at = row ? row._row : next++;
    var range = row ? sh.getRange(at, 2, 1, 2) : sh.getRange(at, 1, 1, 3);
    range.setNumberFormat('@').setValues([row ? [safeCell_(texts[k]), now] : [k, safeCell_(texts[k]), now]]);
  });
  clearSettingsCache_();
  if (Object.keys(changes).length) {
    audit_(ctx, auditAction, '', 'ok', changes);
  }
  return Object.keys(changes);
}

/** Who did what: user index -> { name, email }. */
function userDirectory_() {
  var out = {};
  listUsers_().forEach(function (u) {
    if (!u.tampered) {
      out[u.idx] = { name: (u.profile && u.profile.name) || '', email: (u.profile && u.profile.email) || '' };
    }
  });
  return out;
}

/**
 * Audit log, newest first. data { page?, action?, appNo?, result?, from?, to?, email? }.
 * Details are decrypted for the admin.
 */
function adminAuditLog_(data) {
  var rows = readTable_('AuditLog');
  var actions = {};
  rows.forEach(function (r) { actions[r.action] = true; });
  var actorIdx = data.email ? blindIndex(String(data.email).trim().toLowerCase()) : null;
  var to = data.to ? data.to + 'T23:59:59.999Z' : null;
  var matching = rows.filter(function (r) {
    return (!data.action || r.action === data.action) &&
      (!data.appNo || r.app_no === data.appNo) &&
      (!data.result || r.result === data.result) &&
      (!actorIdx || r.actor_idx === actorIdx) &&
      (!data.from || r.ts >= data.from) &&
      (!to || r.ts <= to);
  });
  matching.reverse();
  var page = data.page || 1;
  var slice = matching.slice((page - 1) * AUDIT_PAGE_SIZE_, page * AUDIT_PAGE_SIZE_);
  var people = slice.length ? userDirectory_() : {};
  return {
    items: slice.map(function (r) {
      var details = null;
      if (r.enc_details) {
        try {
          details = decryptJson(r.enc_details);
        } catch (err) {
          details = { error: 'could not be decrypted' };
        }
      }
      var who = people[r.actor_idx];
      return {
        ts: r.ts,
        actor: who ? (who.name || who.email) : '',
        actorEmail: who ? who.email : '',
        role: r.role,
        action: r.action,
        appNo: r.app_no,
        result: r.result,
        details: details
      };
    }),
    total: matching.length,
    page: page,
    pageSize: AUDIT_PAGE_SIZE_,
    actions: Object.keys(actions).sort()
  };
}

function isPrivate_(getItem) {
  try {
    assertPrivate_(getItem(), 'item');
    return true;
  } catch (err) {
    return false;
  }
}

/** One-screen health check of the backend. */
function adminSystemStatus_() {
  var props = scriptProps_();
  var ss = spreadsheet_();
  var tabs = Object.keys(SHEETS).map(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) {
      return { name: name, ok: true, missing: true, rows: 0, problem: '' };
    }
    var headers = SHEETS[name];
    var current = sh.getLastRow() ? sh.getRange(1, 1, 1, headers.length).getValues()[0] : [];
    var ok = headers.every(function (h, i) { return current[i] === h; });
    return { name: name, ok: ok, rows: Math.max(0, sh.getLastRow() - 1), problem: ok ? '' : 'unexpected header row' };
  });

  var keysOk;
  try {
    keysOk = keysPresent_();
  } catch (err) {
    keysOk = false;
  }
  var folderId = props.getProperty(CONFIG.PROP.FOLDER_ID);
  var files = readTable_('Files');
  var kept = files.filter(function (r) { return r.app_no && r.deleted !== 'true'; });
  var users = readTable_('Users');
  var audit = readTable_('AuditLog');
  var lastBackup = '';
  var notOk24h = 0;
  var dayAgo = new Date(Date.now() - 86400000).toISOString();
  audit.forEach(function (r) {
    if (r.action === 'admin_export' && r.ts > lastBackup) {
      lastBackup = r.ts;
    }
    if (r.result !== 'ok' && r.ts >= dayAgo) {
      notOk24h++;
    }
  });
  var retention = null;
  try {
    retention = JSON.parse(props.getProperty(RETENTION_LAST_RUN_PROP_) || 'null');
  } catch (err) {
    retention = null;
  }
  return {
    checkedAt: nowIso_(),
    keys: { present: keysOk, version: currentKeyVersion_(), backupShownAt: props.getProperty(CONFIG.PROP.KEY_BACKUP_SHOWN_AT) || '' },
    spreadsheet: { private: isPrivate_(function () { return DriveApp.getFileById(props.getProperty(CONFIG.PROP.SHEET_ID)); }), tabs: tabs },
    drive: {
      folderSet: !!folderId,
      private: folderId ? isPrivate_(function () { return DriveApp.getFolderById(folderId); }) : false,
      documents: kept.length,
      bytes: kept.reduce(function (n, r) { return n + (Number(r.size_bytes) || 0); }, 0)
    },
    retention: {
      trigger: ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'runRetention'; }),
      lastRun: retention,
      days: getSettings_().photoRetentionDays
    },
    email: { remainingToday: MailApp.getRemainingDailyQuota() },
    users: {
      total: users.length,
      pending: users.filter(function (r) { return r.status === 'pending'; }).length,
      admins: users.filter(function (r) { return r.role === 'admin' && r.status === 'approved'; }).length
    },
    audit: { entries: audit.length, notOkLast24h: notOk24h, lastBackup: lastBackup }
  };
}

/** Checks every row's integrity (MAC / decryption). Reports where, never what. */
function adminIntegrityScan_(data, ctx) {
  var failed = [];
  var checked = 0;
  function check(tab, rows, idOf, test) {
    rows.forEach(function (r) {
      checked++;
      var ok;
      try {
        ok = test(r) !== false;
      } catch (err) {
        ok = false;
      }
      if (!ok) {
        failed.push({ tab: tab, row: r._row, id: idOf(r) });
      }
    });
  }
  check('Users', readTable_('Users'), function () { return ''; }, function (r) { userFromRow_(r); });
  check('Applications', readTable_('Applications'), function (r) { return r.app_no; }, function (r) { appFromRow_(r); });
  check('Dues', readTable_('Dues'), function (r) { return r.payment_id; }, function (r) { return verifyRowMac_('Dues', r); });
  // Plain columns of failed payments (no personal data), so the admin can see which payment it is.
  var duesById = {};
  readTable_('Dues').forEach(function (r) { duesById[r.payment_id] = r; });
  failed.forEach(function (f) {
    var r = f.tab === 'Dues' && duesById[f.id];
    if (r) {
      f.dues = { flatNo: r.flat_no, fy: r.fy, months: r.months ? r.months.split(',') : [], amount: Number(r.amount) || 0, status: r.status };
    }
  });
  check('Files', readTable_('Files'), function (r) { return r.app_no; }, function (r) { fileFromRow_(r); });
  audit_(ctx, 'integrity_scan', '', failed.length ? 'problems' : 'ok', { checked: checked, failed: failed.length });
  return { checked: checked, failed: failed, checkedAt: nowIso_() };
}

/**
 * Admin: fix a maintenance payment that failed the integrity check (a row
 * edited by hand in the Sheet, for example its status changed to "Active").
 * The row is never trusted as it is:
 *  - action "review": it goes back to Pending, so the chairman or
 *    secretary check it in the app the normal way (receipt follows);
 *  - action "void": it is cancelled and no longer counts.
 * The row is signed again and the change is audited.
 * data { paymentId, action, reason? }.
 */
function adminRepairDues_(data, ctx) {
  var r = findRow_('Dues', 'payment_id', data.paymentId);
  if (!r) {
    throw new ApiError(404, 'Payment not found. If the receipt number itself was changed in the Sheet, restore the row from version history.');
  }
  if (verifyRowMac_('Dues', r)) {
    throw new ApiError(409, 'This payment record is fine; nothing to repair.');
  }
  var d;
  try {
    d = decryptJson(r.enc_details);
  } catch (err) {
    throw new ApiError(409, 'The hidden details of this record are damaged. Restore the row from the Sheet\'s version history, or delete the row.');
  }
  var months;
  try {
    months = fyMonths_(r.fy);
  } catch (err) {
    throw new ApiError(409, 'The year column of this record is not valid (' + r.fy + '). Restore the row from version history.');
  }
  var keys = String(r.months || '').split(',');
  if (!keys.length || keys.some(function (k) { return months.indexOf(k) < 0; })) {
    throw new ApiError(409, 'The months column of this record is not valid. Restore the row from version history.');
  }
  if (!(Number(r.amount) > 0)) {
    throw new ApiError(409, 'The amount column of this record is not valid. Restore the row from version history.');
  }
  var before = r.status;
  if (data.action === 'review') {
    r.status = 'Pending';
    r.received_on = '';
    delete d.reviewedByRole;
    delete d.reviewedByIdx;
    delete d.reviewedAt;
    delete d.rejectReason;
    delete d.voidReason;
    delete d.voidedAt;
  } else {
    r.status = 'Void';
    d.voidReason = data.reason || 'Cancelled by the admin after a failed integrity check.';
    d.voidedAt = nowIso_();
  }
  d.repairedAt = nowIso_();
  r.enc_details = encryptJson(d);
  r.key_version = '';
  var saved = writeRow_('Dues', r);
  audit_(ctx, 'dues_repair', '', 'ok', { paymentId: r.payment_id, action: data.action, statusInSheet: before, flatNo: r.flat_no, amount: Number(r.amount) });
  return duesPaymentView_(saved, true);
}

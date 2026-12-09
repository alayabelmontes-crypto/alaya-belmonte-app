/**
 * Audit log. Plain columns: time, actor (blind index), role, action, app no,
 * result. Any details are encrypted.
 *
 * Actions: login, logout, view, decide, update_issue, download_file, export,
 * settings_change, role_change, user_change, key_rotate, access_denied, tamper.
 */

function audit_(ctx, action, appNo, result, details) {
  var hasDetails = details !== undefined && details !== null;
  sheet_('AuditLog').appendRow([
    nowIso_(),
    safeCell_((ctx && ctx.idx) || ''),
    safeCell_((ctx && ctx.role) || ''),
    safeCell_(action),
    safeCell_(appNo || ''),
    safeCell_(result),
    hasDetails ? encryptJson(details) : '',
    hasDetails ? currentKeyVersion_() : ''
  ]);
}

/** Same as audit_ but never throws (used while handling another error). */
function auditQuiet_(ctx, action, appNo, result, details) {
  try {
    audit_(ctx, action, appNo, result, details);
  } catch (err) {
    console.error('Audit write failed: ' + err);
  }
}

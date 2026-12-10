/**
 * Settings tab (plain, non-personal values). Read once per request.
 * Changed from the admin screen (Phase 8) through updateSettings.
 */

var SETTINGS_CACHE_ = null;

function getSettings_() {
  if (SETTINGS_CACHE_) {
    return SETTINGS_CACHE_;
  }
  var values = {};
  Object.keys(DEFAULT_SETTINGS).forEach(function (k) { values[k] = DEFAULT_SETTINGS[k]; });
  var sh = sheet_('Settings');
  var last = sh.getLastRow();
  if (last > 1) {
    sh.getRange(2, 1, last - 1, 2).getValues().forEach(function (row) {
      var key = cellToString_(row[0]);
      if (Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key)) {
        values[key] = settingCell_(key, row[1]);
      }
    });
  }
  SETTINGS_CACHE_ = {
    approvalRule: values.approvalRule === 'BOTH' ? 'BOTH' : 'ANY',
    autoApproveResidents: values.autoApproveResidents !== 'false',
    liftDeposit: Math.min(100000, Math.max(0, Math.round(Number(values.liftDeposit)) || 0)),
    detailedEmails: values.detailedEmails !== 'false',
    ownerMonthly: Math.min(1000000, Math.max(0, Math.round(Number(values.ownerMonthly)) || 0)),
    tenantMonthly: Math.min(1000000, Math.max(0, Math.round(Number(values.tenantMonthly)) || 0)),
    yearlyDiscountMonths: Math.min(11, Math.max(0, Math.round(Number(values.yearlyDiscountMonths)) || 0)),
    monthlyDueDay: Math.min(31, Math.max(1, Math.round(Number(values.monthlyDueDay)) || 10)),
    yearlyDueDate: isMonthDay_(values.yearlyDueDate) ? values.yearlyDueDate : '04-30',
    monthlyLateFee: Math.min(100000, Math.max(0, Math.round(Number(values.monthlyLateFee)) || 0)),
    yearlyLateFee: Math.min(100000, Math.max(0, Math.round(Number(values.yearlyLateFee)) || 0)),
    lateFeeFrom: MONTH_KEY_PATTERN_.test(values.lateFeeFrom || '') ? values.lateFeeFrom : '',
    upiId: UPI_ID_PATTERN.test(values.upiId || '') ? values.upiId : '',
    upiName: String(values.upiName || '').slice(0, 60),
    photoRetentionDays: Math.max(30, Number(values.photoRetentionDays) || 365),
    maxUploadMb: Math.min(2, Math.max(1, Number(values.maxUploadMb) || 2)),
    appUrl: values.appUrl || CONFIG.APP_URL
  };
  return SETTINGS_CACHE_;
}

/**
 * A Settings value as text. Sheets may have turned "04-30" or "2026-12" into a
 * date when someone typed it in the sheet: read it back in the stored form.
 */
function settingCell_(key, value) {
  if (typeof value === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}T/.test(value) && (key === 'yearlyDueDate' || key === 'lateFeeFrom')) {
    value = new Date(value);
  }
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    var day = new Date(value.getTime() + 12 * 3600 * 1000).toISOString().slice(0, 10);
    if (key === 'yearlyDueDate') {
      return day.slice(5);
    }
    if (key === 'lateFeeFrom') {
      return day.slice(0, 7);
    }
  }
  return cellToString_(value);
}

/** "MM-DD" of a real day (February up to 28). */
function isMonthDay_(text) {
  var m = /^(0[1-9]|1[0-2])-([0-2][0-9]|3[01])$/.exec(String(text || ''));
  if (!m) {
    return false;
  }
  var max = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][Number(m[1]) - 1];
  var d = Number(m[2]);
  return d >= 1 && d <= max;
}

function clearSettingsCache_() {
  SETTINGS_CACHE_ = null;
}

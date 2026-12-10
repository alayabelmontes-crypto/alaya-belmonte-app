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
        values[key] = cellToString_(row[1]);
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
    upiId: UPI_ID_PATTERN.test(values.upiId || '') ? values.upiId : '',
    upiName: String(values.upiName || '').slice(0, 60),
    photoRetentionDays: Math.max(30, Number(values.photoRetentionDays) || 365),
    maxUploadMb: Math.min(2, Math.max(1, Number(values.maxUploadMb) || 2)),
    appUrl: values.appUrl || CONFIG.APP_URL
  };
  return SETTINGS_CACHE_;
}

function clearSettingsCache_() {
  SETTINGS_CACHE_ = null;
}

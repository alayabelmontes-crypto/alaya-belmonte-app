/**
 * Society maintenance dues. The year is the Indian financial year (April to
 * March), written "2026-27". Each flat pays either the full year at once
 * (plan Yearly) or month by month (plan Monthly, one or more months per
 * payment). The monthly rate depends on who lives in the flat (owner or
 * tenant, as the resident said; the admin can correct it); the full year at once costs
 * 12 - yearlyDiscountMonths months.
 *
 * Late fee: each month is due by its monthlyDueDay (for example the 10th) and
 * the full year by yearlyDueDate (for example 30 April). Paid later, the fee is
 * the days late x monthlyLateFee for every late month, or x yearlyLateFee for
 * the full year. The chairman or secretary sets these (duesSettings). The
 * date paid decides it, and the fee is fixed in the payment when it is saved.
 *
 * Two ways a payment is entered:
 *  - The chairman or secretary records money received (cash at the office,
 *    cheque, UPI they have checked): status Active at once.
 *  - A resident reports a payment (cash or cheque at the office, a bank
 *    transfer, or UPI) with the reference and/or a photo or screenshot of
 *    the proof: status Pending until the
 *    chairman, secretary or admin approves it (Active) or rejects it
 *    (Rejected), optionally adding a file (bank statement, cash receipt).
 *    Nobody approves their own payment.
 * Residents see their own flat and download the receipt of Active payments.
 *
 * Dues tab: one row per payment. Plain columns (year, flat, months, amount,
 * status) are what the overview needs; how it was paid, the reference and
 * notes are encrypted. Every row has a row MAC, so an edit in the Sheet is
 * detected. A wrong entry is never deleted: it is voided with a reason.
 */

var DUES_PLANS = ['Monthly', 'Yearly'];
var OCCUPANCIES = ['Owner', 'Tenant'];
var DUES_REVIEW_DECISIONS = ['Approve', 'Reject'];
/**
 * How a resident may say they paid: online, or cash / cheque already given at
 * the society office. Every one waits for the chairman or secretary.
 */
var RESIDENT_PAY_MODES = ['UPI', 'Bank transfer', 'Cash', 'Cheque'];
/** A UPI ID (virtual payment address): name@handle. */
var UPI_ID_PATTERN = /^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9]{1,31}$/;
/** Roles that review, record and void payments and set the maintenance rules. */
var DUES_REVIEW_ROLES = ['chairman', 'secretary', 'admin'];
var FY_PATTERN = /^20[0-9]{2}-[0-9]{2}$/;
var DUES_ID_PATTERN = /^MD-[0-9]{5,}$/;
var MONTH_KEY_PATTERN_ = /^20[0-9]{2}-(0[1-9]|1[0-2])$/;

/** Financial year of an ISO date (yyyy-MM-dd): April starts a new year. */
function fyOf_(isoDate) {
  var y = Number(isoDate.slice(0, 4));
  var m = Number(isoDate.slice(5, 7));
  var start = m >= 4 ? y : y - 1;
  return start + '-' + ('0' + ((start + 1) % 100)).slice(-2);
}

function currentFy_() {
  return fyOf_(todayIst_());
}

function checkFy_(fy) {
  var start = Number(String(fy).slice(0, 4));
  if (!FY_PATTERN.test(fy || '') || ('0' + ((start + 1) % 100)).slice(-2) !== fy.slice(5)) {
    throw new ApiError(400, 'Year must look like 2026-27.');
  }
  return start;
}

/** The 12 months of a financial year: ["2026-04", ..., "2027-03"]. */
function fyMonths_(fy) {
  var start = checkFy_(fy);
  var out = [];
  for (var i = 0; i < 12; i++) {
    var m = 4 + i;
    var y = start + (m > 12 ? 1 : 0);
    out.push(y + '-' + ('0' + (m > 12 ? m - 12 : m)).slice(-2));
  }
  return out;
}

/** Months of the year that are already due (up to and including this month). */
function dueMonths_(fy) {
  var thisMonth = todayIst_().slice(0, 7);
  return fyMonths_(fy).filter(function (k) { return k <= thisMonth; });
}

function nextDuesNo_() {
  var props = scriptProps_();
  var n = Number(props.getProperty(CONFIG.DUES_COUNTER_PROP) || 0);
  if (!n) {
    n = 1;
    readTable_('Dues').forEach(function (r) {
      var m = /^MD-([0-9]+)$/.exec(r.payment_id);
      if (m && Number(m[1]) >= n) {
        n = Number(m[1]) + 1;
      }
    });
  }
  props.setProperty(CONFIG.DUES_COUNTER_PROP, String(n + 1));
  var s = String(n);
  while (s.length < 5) {
    s = '0' + s;
  }
  return 'MD-' + s;
}

/** Dues rows of a year that pass their integrity check. tampered counts the others. */
function duesRows_(fy, flatNo) {
  var tampered = 0;
  var rows = readTable_('Dues').filter(function (r) {
    if (r.fy !== fy || (flatNo && r.flat_no !== flatNo)) {
      return false;
    }
    if (!verifyRowMac_('Dues', r)) {
      tampered++;
      console.error('Dues row ' + r._row + ' failed its integrity check.');
      return false;
    }
    return true;
  });
  return { rows: rows, tampered: tampered };
}

/** Months already paid (Active) or awaiting confirmation (Pending): key -> status. */
function takenMonthsOf_(rows) {
  var taken = {};
  rows.forEach(function (r) {
    if (r.status === 'Active' || r.status === 'Pending') {
      r.months.split(',').forEach(function (k) {
        if (taken[k] !== 'Active') {
          taken[k] = r.status;
        }
      });
    }
  });
  return taken;
}

/** The months a payment is for: all 12 for Yearly, else the listed months of the year (each once). */
function duesMonthsFor_(fy, plan, monthsText) {
  var all = fyMonths_(fy);
  if (plan === 'Yearly') {
    return all.slice();
  }
  var months = String(monthsText || '').split(',').map(function (k) { return k.trim(); }).filter(function (k) { return !!k; });
  if (months.length === 0) {
    throw new ApiError(400, 'Please choose the months paid for.');
  }
  months.forEach(function (k, i) {
    if (!MONTH_KEY_PATTERN_.test(k) || all.indexOf(k) < 0 || months.indexOf(k) !== i) {
      throw new ApiError(400, 'Please choose months of ' + fy + ' (each once).');
    }
  });
  return months.sort();
}

/** Refuses months that are paid or awaiting confirmation. */
function assertMonthsFree_(rows, months, plan, fy) {
  var taken = takenMonthsOf_(rows);
  var paid = months.filter(function (k) { return taken[k] === 'Active'; });
  var waiting = months.filter(function (k) { return taken[k] === 'Pending'; });
  if (paid.length) {
    throw new ApiError(409, plan === 'Yearly'
      ? 'Some months of ' + fy + ' are already paid. Pay the remaining months as Monthly.'
      : 'Already paid: ' + paid.map(formatMonth_).join(', ') + '.');
  }
  if (waiting.length) {
    throw new ApiError(409, 'A payment for ' + waiting.map(formatMonth_).join(', ') +
      ' is waiting for the chairman or secretary to confirm it. Approve or reject that first.');
  }
}

function duesPaymentView_(r, withDetails) {
  var view = {
    paymentId: r.payment_id,
    fy: r.fy,
    flatNo: r.flat_no,
    plan: r.plan,
    months: r.months ? r.months.split(',') : [],
    amount: Number(r.amount),
    status: r.status,
    receivedOn: r.received_on,
    createdAt: r.created_at
  };
  if (withDetails) {
    var d = decryptJson(r.enc_details);
    view.mode = d.mode;
    view.reference = d.reference || '';
    view.notes = d.notes || '';
    view.recordedByRole = d.recordedByRole || '';
    view.voidReason = d.voidReason || '';
    view.voidedAt = d.voidedAt || '';
    view.occupancy = d.occupancy || '';
    view.submittedByResident = !!d.submittedByIdx;
    view.proofFileId = d.proofFileId || '';
    view.reviewedByRole = d.reviewedByRole || '';
    view.reviewedAt = d.reviewedAt || '';
    view.rejectReason = d.rejectReason || '';
    view.lateFee = Number(d.lateFee) || 0;
    view.lateFeeCalculated = d.lateFeeCalculated === undefined ? view.lateFee : Number(d.lateFeeCalculated) || 0;
    view.lateDays = d.lateDays || [];
    view.officeFileId = d.officeFileId || '';
    view.selfReviewed = !!d.selfReviewed;
    // Signed code for the QR on the receipt (checked with verifyDocument).
    view.verifyCode = r.status === 'Active' ? docCode_(r.payment_id) : '';
  }
  return view;
}

/* ------------------------------------------------------------------ */
/* Last dates and late fees                                            */
/* ------------------------------------------------------------------ */

/** The rules the app shows and calculates with (the server checks them again). */
function duesRules_() {
  var s = getSettings_();
  return {
    monthlyDueDay: s.monthlyDueDay,
    yearlyDueDate: s.yearlyDueDate,
    monthlyLateFee: s.monthlyLateFee,
    yearlyLateFee: s.yearlyLateFee,
    lateFeeFrom: s.lateFeeFrom
  };
}

function daysInMonth_(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isoDay_(year, month, day) {
  return year + '-' + ('0' + month).slice(-2) + '-' + ('0' + day).slice(-2);
}

/** Last date to pay a month ("2026-05", day 10 -> "2026-05-10"; day 31 in June -> "2026-06-30"). */
function monthDueOn_(key, dueDay) {
  var y = Number(key.slice(0, 4));
  var m = Number(key.slice(5, 7));
  return isoDay_(y, m, Math.min(dueDay, daysInMonth_(y, m)));
}

/** Last date to pay the full year: MM-DD inside the year (April to December of the first year, else the next). */
function yearDueOn_(fy, monthDay) {
  var start = Number(fy.slice(0, 4));
  var m = Number(monthDay.slice(0, 2));
  var y = m >= 4 ? start : start + 1;
  return isoDay_(y, m, Math.min(Number(monthDay.slice(3, 5)), daysInMonth_(y, m)));
}

/** Whole days from one ISO date to a later one (0 when not later). */
function daysLate_(dueOn, paidOn) {
  var a = Date.UTC(Number(dueOn.slice(0, 4)), Number(dueOn.slice(5, 7)) - 1, Number(dueOn.slice(8, 10)));
  var b = Date.UTC(Number(paidOn.slice(0, 4)), Number(paidOn.slice(5, 7)) - 1, Number(paidOn.slice(8, 10)));
  return Math.max(0, Math.round((b - a) / 86400000));
}

/**
 * Late fee of a payment made on paidOn. Returns { total, items: [{ month,
 * dueOn, days, fee }] } with one item per late month ('year' for Yearly).
 */
function lateFeeFor_(fy, plan, months, paidOn, rules) {
  var r = rules || duesRules_();
  var items = [];
  if (plan === 'Yearly') {
    var dueOn = yearDueOn_(fy, r.yearlyDueDate);
    var days = daysLate_(dueOn, paidOn);
    if (days > 0 && r.yearlyLateFee > 0 && (!r.lateFeeFrom || dueOn.slice(0, 7) >= r.lateFeeFrom)) {
      items.push({ month: 'year', dueOn: dueOn, days: days, fee: days * r.yearlyLateFee });
    }
  } else {
    months.forEach(function (k) {
      var due = monthDueOn_(k, r.monthlyDueDay);
      var d = daysLate_(due, paidOn);
      if (d > 0 && r.monthlyLateFee > 0 && (!r.lateFeeFrom || k >= r.lateFeeFrom)) {
        items.push({ month: k, dueOn: due, days: d, fee: d * r.monthlyLateFee });
      }
    });
  }
  return { total: items.reduce(function (sum, i) { return sum + i.fee; }, 0), items: items };
}

/** The chairman or secretary's maintenance settings: rates, last dates and late fees. */
var DUES_SETTING_KEYS_ = ['ownerMonthly', 'tenantMonthly', 'yearlyDiscountMonths', 'monthlyDueDay', 'yearlyDueDate', 'monthlyLateFee', 'yearlyLateFee', 'lateFeeFrom'];

function duesSettings_() {
  var s = getSettings_();
  var values = {};
  DUES_SETTING_KEYS_.forEach(function (k) { values[k] = s[k]; });
  return { values: values, canEdit: false };
}

/** data { settings: { key: value } } (only the maintenance keys). */
function updateDuesSettings_(data, ctx) {
  Object.keys(data.settings).forEach(function (k) {
    if (DUES_SETTING_KEYS_.indexOf(k) < 0) {
      throw new ApiError(400, 'Unknown setting: ' + String(k).slice(0, 40) + '.');
    }
  });
  var changed = writeSettings_(data.settings, ctx, 'dues_settings_update');
  var out = getDuesSettings_({}, ctx);
  out.changed = changed;
  return out;
}

function getDuesSettings_(data, ctx) {
  var out = duesSettings_();
  out.canEdit = DUES_REVIEW_ROLES.indexOf(ctx.role) >= 0;
  return out;
}

/** Rates: monthly and the full year at once (12 - discount months), for owners and tenants. */
function duesAmounts_() {
  var s = getSettings_();
  var yearMonths = 12 - s.yearlyDiscountMonths;
  return {
    owner: { monthly: s.ownerMonthly, yearly: s.ownerMonthly * yearMonths },
    tenant: { monthly: s.tenantMonthly, yearly: s.tenantMonthly * yearMonths },
    discountMonths: s.yearlyDiscountMonths
  };
}

/** What a payment costs: Yearly = the year's price, Monthly = months x the monthly rate. */
function duesAmountFor_(occupancy, plan, monthCount) {
  var a = duesAmounts_();
  var rate = occupancy === 'Tenant' ? a.tenant : a.owner;
  return plan === 'Yearly' ? rate.yearly : rate.monthly * monthCount;
}

/**
 * Who lives in a flat, as the residents said when signing up (the admin can
 * correct it): 'Tenant' when a tenant is linked to it, else 'Owner' when an
 * owner is, else '' (not known yet).
 */
function flatOccupancy_(flatNo) {
  return flatOccupancies_()[flatNo] || '';
}

var OCCUPANCY_CACHE_KEY_ = 'occ:v1';

/**
 * flat -> 'Owner' / 'Tenant' for every flat. Working it out decrypts every
 * user, so it is kept in the script cache for 10 minutes and cleared when a
 * user is saved.
 */
function flatOccupancies_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get(OCCUPANCY_CACHE_KEY_);
  if (hit) {
    return JSON.parse(hit);
  }
  var map = {};
  listUsers_().forEach(function (u) {
    var p = u.profile || {};
    if (u.tampered || u.status !== 'approved' || !p.flatNo || !p.occupancy) {
      return;
    }
    if (p.occupancy === 'Tenant' || (p.occupancy === 'Owner' && !map[p.flatNo])) {
      map[p.flatNo] = p.occupancy;
    }
  });
  try {
    cache.put(OCCUPANCY_CACHE_KEY_, JSON.stringify(map), 600);
  } catch (err) {
    console.error('Occupancy not cached: ' + err.message);
  }
  return map;
}

function clearOccupancyCache_() {
  CacheService.getScriptCache().remove(OCCUPANCY_CACHE_KEY_);
}

/* ------------------------------------------------------------------ */
/* Committee                                                           */
/* ------------------------------------------------------------------ */

/**
 * Every flat's position for a year. data { fy? }.
 * Each flat: paid (month indexes 0-11, April = 0), yearly, pending (due months not paid), total.
 */
function duesOverview_(data, ctx) {
  var fy = data.fy || currentFy_();
  var view = duesYear_(fy);
  audit_(ctx, 'dues_view', '', 'ok', { fy: fy });
  return view;
}

var DUES_YEAR_CACHE_PREFIX_ = 'duesYear:v2:';

/**
 * The year's paid months per flat, from the rows that pass their integrity
 * check. Checking every row is slow, so the result is kept in the script
 * cache for 2 minutes and cleared whenever the app writes a payment.
 */
function duesYearPaid_(fy) {
  var cache = CacheService.getScriptCache();
  var key = DUES_YEAR_CACHE_PREFIX_ + fy;
  var hit = cache.get(key);
  if (hit) {
    return JSON.parse(hit);
  }
  var read = duesRows_(fy, null);
  var byFlat = {};
  read.rows.forEach(function (r) {
    if (r.status === 'Pending') {
      var w = byFlat[r.flat_no] || (byFlat[r.flat_no] = { paid: {}, yearly: false, total: 0 });
      w.waiting = w.waiting || {};
      r.months.split(',').forEach(function (k) { w.waiting[k] = true; });
      return;
    }
    if (r.status !== 'Active') {
      return;
    }
    var f = byFlat[r.flat_no] || (byFlat[r.flat_no] = { paid: {}, yearly: false, total: 0 });
    f.total += Number(r.amount) || 0;
    if (r.plan === 'Yearly') {
      f.yearly = true;
    }
    r.months.split(',').forEach(function (k) { f.paid[k] = true; });
  });
  var out = { byFlat: byFlat, tampered: read.tampered };
  try {
    cache.put(key, JSON.stringify(out), 120);
  } catch (err) {
    console.error('Dues year not cached: ' + err.message);
  }
  return out;
}

function clearDuesYearCache_(fy) {
  if (fy) {
    CacheService.getScriptCache().remove(DUES_YEAR_CACHE_PREFIX_ + fy);
  }
}

/** The year's position of every flat (shared by the dues screen and the dashboard). */
function duesYear_(fy) {
  var months = fyMonths_(fy);
  var due = dueMonths_(fy);
  var year = duesYearPaid_(fy);
  var byFlat = year.byFlat;
  var collected = 0;
  var occupancy = flatOccupancies_();
  var flats = flatNumbers_().map(function (flatNo) {
    var f = byFlat[flatNo] || { paid: {}, yearly: false, total: 0 };
    collected += f.total;
    var paid = [];
    var waiting = [];
    months.forEach(function (k, i) {
      if (f.paid[k]) {
        paid.push(i);
      } else if (f.waiting && f.waiting[k]) {
        waiting.push(i);
      }
    });
    return {
      flatNo: flatNo,
      paid: paid,
      waiting: waiting,
      occupancy: occupancy[flatNo] || '',
      yearly: f.yearly,
      pending: due.filter(function (k) { return !f.paid[k]; }).length,
      total: f.total
    };
  });
  return {
    fy: fy,
    currentFy: currentFy_(),
    months: months,
    dueCount: due.length,
    amounts: duesAmounts_(),
    rules: duesRules_(),
    flats: flats,
    collected: collected,
    tampered: year.tampered
  };
}

/**
 * Records a payment. data { fy, flatNo, plan, months? ("2026-04,2026-05"),
 * amount, mode, reference?, receivedOn?, notes? }. A month can be paid only once.
 */
function recordDues_(data, ctx) {
  var fy = data.fy;
  var months = duesMonthsFor_(fy, data.plan, data.months);
  var receivedOn = data.receivedOn || todayIst_();
  if (receivedOn > todayIst_()) {
    throw new ApiError(400, 'The payment date cannot be in the future.');
  }
  if (data.mode === 'Cheque' && !/^[0-9]{6}$/.test(String(data.reference || '').trim())) {
    // The cheque number is needed; a photo of the cheque is optional.
    throw new ApiError(400, 'Please enter the 6-digit cheque number.');
  }

  var existing = duesRows_(fy, data.flatNo);
  if (existing.tampered) {
    throw new ApiError(409, "This flat's payment records failed an integrity check. Please ask the admin.");
  }
  assertMonthsFree_(existing.rows, months, data.plan, fy);
  var office = officeFile_(data.fileId, ctx);
  // The office enters the late fee it collected (it may waive it); what the rules said is kept next to it.
  var late = lateFeeFor_(fy, data.plan, months, receivedOn);
  var lateFee = data.lateFee || 0;
  if (lateFee >= data.amount) {
    throw new ApiError(400, 'The late fee must be less than the total amount.');
  }

  var row = {
    payment_id: nextDuesNo_(),
    fy: fy,
    flat_no: data.flatNo,
    plan: data.plan,
    months: months.join(','),
    amount: String(data.amount),
    status: 'Active',
    received_on: receivedOn,
    created_at: nowIso_(),
    enc_details: encryptJson({
      mode: data.mode,
      reference: data.reference || '',
      notes: data.notes || '',
      occupancy: data.occupancy || '',
      lateFee: lateFee,
      lateFeeCalculated: late.total,
      lateDays: lateDaysText_(late),
      officeFileId: office ? office.id : '',
      recordedByRole: ctx.role,
      recordedByIdx: ctx.idx
    })
  };
  var saved = writeRow_('Dues', row);
  if (office) {
    attachFiles_([office], row.payment_id);
  }
  audit_(ctx, 'dues_record', '', 'ok', { paymentId: row.payment_id, fy: fy, flatNo: data.flatNo, plan: data.plan, months: months.length, amount: data.amount, lateFee: lateFee, lateFeeCalculated: late.total });
  var view = duesPaymentView_(saved, true);
  mailDuesReceipt_(view);
  return view;
}

/** Voids a wrong entry (never deleted). data { paymentId, reason }. */
function voidDues_(data, ctx) {
  var r = findRow_('Dues', 'payment_id', data.paymentId);
  if (!r) {
    throw new ApiError(404, 'Payment not found.');
  }
  if (!verifyRowMac_('Dues', r)) {
    throw new ApiError(409, 'This payment record failed an integrity check. Please ask the admin.');
  }
  if (r.status !== 'Active') {
    throw new ApiError(409, 'This payment is already void.');
  }
  var d = decryptJson(r.enc_details);
  d.voidReason = data.reason;
  d.voidedAt = nowIso_();
  d.voidedByRole = ctx.role;
  r.enc_details = encryptJson(d);
  r.status = 'Void';
  r.key_version = '';
  var saved = writeRow_('Dues', r);
  audit_(ctx, 'dues_void', '', 'ok', { paymentId: r.payment_id, reason: data.reason });
  return duesPaymentView_(saved, true);
}

/* ------------------------------------------------------------------ */
/* Committee and residents                                             */
/* ------------------------------------------------------------------ */

/** The flat a resident may see; the committee may see any flat. */
function duesFlatFor_(data, ctx) {
  if (ctx.role === 'resident') {
    var own = ctx.user.profile.flatNo;
    if (!own) {
      throw new ApiError(409, 'Your account is not linked to a flat yet. Please contact the society admin.');
    }
    return own;
  }
  if (!data.flatNo) {
    throw new ApiError(400, 'Flat number is required.');
  }
  return data.flatNo;
}

/**
 * One flat's year: months paid / pending and its payments. data { fy?, flatNo? (committee) }.
 * Residents see their payments that count or wait (not voided ones), without
 * committee notes, plus what they need to pay online.
 */
function duesFlat_(data, ctx) {
  var flatNo = duesFlatFor_(data, ctx);
  var fy = data.fy || currentFy_();
  var months = fyMonths_(fy);
  var due = dueMonths_(fy);
  var read = duesRows_(fy, flatNo);
  var taken = takenMonthsOf_(read.rows);
  var committee = ctx.role !== 'resident';
  var payments = read.rows
    .filter(function (r) { return committee || r.status !== 'Void'; })
    .map(function (r) {
      var v = duesPaymentView_(r, true);
      if (!committee) {
        delete v.notes;
      } else if (r.status === 'Pending') {
        v.mine = decryptJson(r.enc_details).submittedByIdx === ctx.idx;
      }
      return v;
    });
  payments.sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); });
  if (committee) {
    audit_(ctx, 'dues_view', '', 'ok', { fy: fy, flatNo: flatNo });
  }
  var out = {
    fy: fy,
    currentFy: currentFy_(),
    flatNo: flatNo,
    months: months,
    paid: months.map(function (k, i) { return taken[k] === 'Active' ? i : -1; }).filter(function (i) { return i >= 0; }),
    waiting: months.map(function (k, i) { return taken[k] === 'Pending' ? i : -1; }).filter(function (i) { return i >= 0; }),
    pending: due.filter(function (k) { return taken[k] !== 'Active'; }).map(function (k) { return months.indexOf(k); }),
    dueCount: due.length,
    amounts: duesAmounts_(),
    rules: duesRules_(),
    payments: payments,
    tampered: read.tampered
  };
  if (committee) {
    out.occupancy = { value: flatOccupancy_(flatNo) };
    out.canReview = DUES_REVIEW_ROLES.indexOf(ctx.role) >= 0;
  } else {
    var p = ctx.user.profile;
    out.occupancy = { value: p.occupancy || '' };
    // Paying from the app (UPI QR / "Pay now") is turned off for now, as the committee asked:
    // residents pay as usual and report it with a reference or a photo. The UPI ID in Settings is kept.
    out.upi = null;
  }
  return out;
}

/** One payment (for its receipt). Residents only for their own flat, and only once approved. */
function duesPayment_(data, ctx) {
  var r = findRow_('Dues', 'payment_id', data.paymentId);
  if (!r || (ctx.role === 'resident' && r.flat_no !== ctx.user.profile.flatNo) || (ctx.role === 'resident' && r.status !== 'Active')) {
    throw new ApiError(404, 'Payment not found.');
  }
  if (!verifyRowMac_('Dues', r)) {
    throw new ApiError(409, 'This payment record failed an integrity check. Please ask the admin.');
  }
  var view = duesPaymentView_(r, true);
  if (ctx.role === 'resident') {
    delete view.notes;
  }
  return view;
}

/* ------------------------------------------------------------------ */
/* Residents report payments; the chairman or secretary confirms      */
/* ------------------------------------------------------------------ */

/**
 * A resident says whether they own the flat or rent it (it sets the rate).
 * data { occupancy }. Taken as given; the admin can correct it on the user.
 */
function setOccupancy_(data, ctx) {
  var user = findUser_(ctx.idx);
  var p = user.profile;
  if (!p.flatNo) {
    throw new ApiError(409, 'Your account is not linked to a flat yet. Please contact the society admin.');
  }
  if (p.occupancy !== data.occupancy) {
    audit_(ctx, 'occupancy_change', '', 'ok', { flatNo: p.flatNo, from: p.occupancy || '', to: data.occupancy });
    p.occupancy = data.occupancy;
    saveUser_(user);
  }
  return { occupancy: p.occupancy };
}

/** The office's optional file for a payment (bank statement, cash book page). data as uploadDuesProof. */
function uploadDuesOfficeFile_(data, ctx) {
  return stageUpload_(data, ctx, MIME_BY_KIND_.image.concat(MIME_BY_KIND_.pdf), 'dues', 'office');
}

/** Checks a file the office staged for a payment and returns it (null when none). */
function officeFile_(fileId, ctx) {
  if (!fileId) {
    return null;
  }
  var file = findFile_(fileId);
  if (!file || file.deleted || file.row.app_no || file.row.uploaded_by_idx !== ctx.idx || file.meta.type !== 'dues' || file.meta.field !== 'office') {
    throw new ApiError(400, 'The file was not found. Please add it again.');
  }
  return file;
}

/** Stages a payment screenshot (photo or PDF) for submitDues. data { mimeType, fileName?, dataBase64 }. */
function uploadDuesProof_(data, ctx) {
  return stageUpload_(data, ctx, MIME_BY_KIND_.image.concat(MIME_BY_KIND_.pdf), 'dues', 'proof');
}

/**
 * A resident reports a payment made to the society. data { fy, plan,
 * months?, mode, occupancy?, reference?, paidOn?, proofFileId? }. The amount comes from
 * the owner/tenant rate, never from the app. Status Pending until
 * the chairman or secretary reviews it.
 */
function submitDues_(data, ctx) {
  var p = ctx.user.profile;
  if (!p.flatNo) {
    throw new ApiError(409, 'Your account is not linked to a flat yet. Please contact the society admin.');
  }
  // Owner or tenant decides the rate. Asked once; later changes go through setOccupancy or the admin.
  if (!p.occupancy && data.occupancy) {
    p.occupancy = data.occupancy;
    saveUser_(ctx.user);
    audit_(ctx, 'occupancy_change', '', 'ok', { flatNo: p.flatNo, from: '', to: data.occupancy });
  }
  if (!p.occupancy) {
    throw new ApiError(400, 'Please say whether you are the owner of the flat or a tenant.');
  }
  var fy = data.fy;
  var start = checkFy_(fy);
  var current = Number(currentFy_().slice(0, 4));
  if (start < current - 3 || start > current + 1) {
    throw new ApiError(400, 'Please choose a year from ' + (current - 3) + ' to ' + (current + 1) + '.');
  }
  var months = duesMonthsFor_(fy, data.plan, data.months);
  // UPI / bank transfer: a reference or a photo. Cash needs neither (the committee confirms it).
  if (data.mode !== 'Cash' && !data.reference && !data.proofFileId) {
    throw new ApiError(400, 'Please enter the payment reference (UTR or transaction number) or add a photo / screenshot.');
  }
  if (data.mode === 'Cheque' && !/^[0-9]{6}$/.test(data.reference || '')) {
    // The cheque number is needed; a photo of the cheque is optional.
    throw new ApiError(400, 'Please enter the 6-digit cheque number.');
  }
  if (data.mode === 'Bank transfer' && data.reference && data.reference.replace(/\s/g, '').length < 6) {
    throw new ApiError(400, 'A bank reference has at least 6 characters.');
  }
  var paidOn = data.paidOn || todayIst_();
  if (paidOn > todayIst_()) {
    throw new ApiError(400, 'The payment date cannot be in the future.');
  }
  var base = duesAmountFor_(p.occupancy, data.plan, months.length);
  if (!(base > 0)) {
    throw new ApiError(409, 'The maintenance amount is not set yet. Please pay at the society office.');
  }
  var late = lateFeeFor_(fy, data.plan, months, paidOn);
  var amount = base + late.total;
  var proof = null;
  if (data.proofFileId) {
    proof = findFile_(data.proofFileId);
    if (!proof || proof.deleted || proof.row.app_no || proof.row.uploaded_by_idx !== ctx.idx || proof.meta.type !== 'dues') {
      throw new ApiError(400, 'The screenshot was not found. Please add it again.');
    }
  }
  var existing = duesRows_(fy, p.flatNo);
  if (existing.tampered) {
    throw new ApiError(409, "Your flat's payment records failed an integrity check. Please contact the society office.");
  }
  assertMonthsFree_(existing.rows, months, data.plan, fy);

  var row = {
    payment_id: nextDuesNo_(),
    fy: fy,
    flat_no: p.flatNo,
    plan: data.plan,
    months: months.join(','),
    amount: String(amount),
    status: 'Pending',
    received_on: paidOn,
    created_at: nowIso_(),
    enc_details: encryptJson({
      mode: data.mode,
      reference: data.reference || '',
      notes: '',
      occupancy: p.occupancy,
      lateFee: late.total,
      lateFeeCalculated: late.total,
      lateDays: lateDaysText_(late),
      submittedByIdx: ctx.idx,
      proofFileId: proof ? proof.id : ''
    })
  };
  var saved = writeRow_('Dues', row);
  if (proof) {
    attachFiles_([proof], row.payment_id);
  }
  audit_(ctx, 'dues_submit', '', 'ok', { paymentId: row.payment_id, fy: fy, flatNo: p.flatNo, plan: data.plan, months: months.length, amount: amount, lateFee: late.total, proof: !!proof });
  var view = duesPaymentView_(saved, true);
  delete view.notes;
  mailCommitteeDuesSubmitted_(view);
  return view;
}

/**
 * The chairman or secretary approves a resident's payment (it then counts
 * and the receipt is ready) or rejects it with a reason.
 * data { paymentId, decision, reason? }.
 */
function reviewDues_(data, ctx) {
  var r = findRow_('Dues', 'payment_id', data.paymentId);
  if (!r) {
    throw new ApiError(404, 'Payment not found.');
  }
  if (!verifyRowMac_('Dues', r)) {
    throw new ApiError(409, 'This payment record failed an integrity check. Please ask the admin.');
  }
  if (r.status !== 'Pending') {
    throw new ApiError(409, 'This payment was already reviewed.');
  }
  var d = decryptJson(r.enc_details);
  // Allowed (the committee asked for it), but kept visible: the history and audit say so.
  var selfReview = d.submittedByIdx === ctx.idx;
  var office = officeFile_(data.fileId, ctx);
  if (data.decision === 'Approve') {
    var others = duesRows_(r.fy, r.flat_no).rows.filter(function (o) { return o.payment_id !== r.payment_id; });
    var taken = takenMonthsOf_(others);
    var clash = r.months.split(',').filter(function (k) { return taken[k] === 'Active'; });
    if (clash.length) {
      throw new ApiError(409, 'Already paid: ' + clash.map(formatMonth_).join(', ') + '. Reject this payment instead.');
    }
    r.status = 'Active';
    d.recordedByRole = ctx.role;
  } else {
    if (!data.reason) {
      throw new ApiError(400, 'Please give the reason, so the resident knows what to do.');
    }
    r.status = 'Rejected';
    d.rejectReason = data.reason;
  }
  d.reviewedByRole = ctx.role;
  d.reviewedByIdx = ctx.idx;
  d.reviewedAt = nowIso_();
  d.selfReviewed = selfReview;
  if (office) {
    d.officeFileId = office.id;
  }
  r.enc_details = encryptJson(d);
  r.key_version = '';
  var saved = writeRow_('Dues', r);
  if (office) {
    attachFiles_([office], r.payment_id);
  }
  audit_(ctx, 'dues_review', '', 'ok', { paymentId: r.payment_id, decision: data.decision, flatNo: r.flat_no, amount: Number(r.amount), selfReviewed: selfReview });
  var view = duesPaymentView_(saved, true);
  if (r.status === 'Active') {
    mailDuesReceipt_(view);
  } else {
    mailDuesRejected_(view);
  }
  return view;
}

/**
 * What the committee has to confirm: payments residents reported (oldest
 * first). canReview tells the app whether this user may act on
 * payments (chairman and secretary only).
 */
function duesInbox_(data, ctx) {
  var payments = [];
  var tampered = 0;
  readTable_('Dues').forEach(function (r) {
    if (r.status !== 'Pending') {
      return;
    }
    if (!verifyRowMac_('Dues', r)) {
      tampered++;
      return;
    }
    var v = duesPaymentView_(r, true);
    v.mine = decryptJson(r.enc_details).submittedByIdx === ctx.idx;
    payments.push(v);
  });
  payments.sort(function (a, b) { return a.createdAt.localeCompare(b.createdAt); });
  return {
    payments: payments,
    canReview: DUES_REVIEW_ROLES.indexOf(ctx.role) >= 0,
    tampered: tampered
  };
}

/** Kept with a payment: which month was how many days late ("2026-05:12"). */
function lateDaysText_(late) {
  return late.items.map(function (i) { return i.month + ':' + i.days; });
}

/** "2026-04" -> "Apr 2026". */
function formatMonth_(key) {
  return MONTHS_[Number(key.slice(5, 7)) - 1] + ' ' + key.slice(0, 4);
}

/** "Apr 2026 - Jun 2026" style summary of a list of month keys. */
function formatMonthList_(keys) {
  if (keys.length === 12) {
    return 'full year (' + formatMonth_(keys[0]) + ' to ' + formatMonth_(keys[11]) + ')';
  }
  return keys.map(formatMonth_).join(', ');
}

/**
 * Society maintenance dues. The year is the Indian financial year (April to
 * March), written "2026-27". Each flat pays either the full year at once
 * (plan Yearly) or month by month (plan Monthly, one or more months per
 * payment). The chairman, secretary and admin record payments and see which
 * flats are pending; residents see their own flat and receipts.
 *
 * Dues tab: one row per payment. Plain columns (year, flat, months, amount,
 * status) are what the overview needs; how it was paid, the reference and
 * notes are encrypted. Every row has a row MAC, so an edit in the Sheet is
 * detected. A wrong entry is never deleted: it is voided with a reason.
 */

var DUES_PLANS = ['Monthly', 'Yearly'];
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

function paidMonthsOf_(rows) {
  var paid = {};
  rows.forEach(function (r) {
    if (r.status === 'Active') {
      r.months.split(',').forEach(function (k) { paid[k] = r.payment_id; });
    }
  });
  return paid;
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
  }
  return view;
}

function duesAmounts_() {
  var s = getSettings_();
  return { monthly: s.maintenanceMonthly, yearly: s.maintenanceYearly };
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

/** The year's position of every flat (shared by the dues screen and the dashboard). */
function duesYear_(fy) {
  var months = fyMonths_(fy);
  var due = dueMonths_(fy);
  var read = duesRows_(fy, null);
  var byFlat = {};
  read.rows.forEach(function (r) {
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
  var collected = 0;
  var flats = flatNumbers_().map(function (flatNo) {
    var f = byFlat[flatNo] || { paid: {}, yearly: false, total: 0 };
    collected += f.total;
    var paid = [];
    months.forEach(function (k, i) {
      if (f.paid[k]) {
        paid.push(i);
      }
    });
    return {
      flatNo: flatNo,
      paid: paid,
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
    flats: flats,
    collected: collected,
    tampered: read.tampered
  };
}

/**
 * Records a payment. data { fy, flatNo, plan, months? ("2026-04,2026-05"),
 * amount, mode, reference?, receivedOn?, notes? }. A month can be paid only once.
 */
function recordDues_(data, ctx) {
  var fy = data.fy;
  var all = fyMonths_(fy);
  var months;
  if (data.plan === 'Yearly') {
    months = all.slice();
  } else {
    months = String(data.months || '').split(',').map(function (k) { return k.trim(); }).filter(function (k) { return !!k; });
    if (months.length === 0) {
      throw new ApiError(400, 'Please choose the months paid for.');
    }
    months.forEach(function (k, i) {
      if (!MONTH_KEY_PATTERN_.test(k) || all.indexOf(k) < 0 || months.indexOf(k) !== i) {
        throw new ApiError(400, 'Please choose months of ' + fy + ' (each once).');
      }
    });
    months.sort();
  }
  var receivedOn = data.receivedOn || todayIst_();
  if (receivedOn > todayIst_()) {
    throw new ApiError(400, 'The payment date cannot be in the future.');
  }

  var existing = duesRows_(fy, data.flatNo);
  if (existing.tampered) {
    throw new ApiError(409, "This flat's payment records failed an integrity check. Please ask the admin.");
  }
  var paid = paidMonthsOf_(existing.rows);
  var clash = months.filter(function (k) { return paid[k]; });
  if (clash.length) {
    throw new ApiError(409, data.plan === 'Yearly'
      ? 'Some months of ' + fy + ' are already paid. Record the remaining months as Monthly.'
      : 'Already paid: ' + clash.map(formatMonth_).join(', ') + '.');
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
      recordedByRole: ctx.role,
      recordedByIdx: ctx.idx
    })
  };
  var saved = writeRow_('Dues', row);
  audit_(ctx, 'dues_record', '', 'ok', { paymentId: row.payment_id, fy: fy, flatNo: data.flatNo, plan: data.plan, months: months.length, amount: data.amount });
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

/** One flat's year: months paid / pending and its payments. data { fy?, flatNo? (committee) }. */
function duesFlat_(data, ctx) {
  var flatNo = duesFlatFor_(data, ctx);
  var fy = data.fy || currentFy_();
  var months = fyMonths_(fy);
  var due = dueMonths_(fy);
  var read = duesRows_(fy, flatNo);
  var paid = paidMonthsOf_(read.rows);
  var committee = ctx.role !== 'resident';
  var payments = read.rows
    .filter(function (r) { return committee || r.status === 'Active'; })
    .map(function (r) { return duesPaymentView_(r, true); })
    .map(function (v) {
      if (!committee) {
        delete v.notes;
      }
      return v;
    });
  payments.sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); });
  if (committee) {
    audit_(ctx, 'dues_view', '', 'ok', { fy: fy, flatNo: flatNo });
  }
  return {
    fy: fy,
    currentFy: currentFy_(),
    flatNo: flatNo,
    months: months,
    paid: months.map(function (k, i) { return paid[k] ? i : -1; }).filter(function (i) { return i >= 0; }),
    pending: due.filter(function (k) { return !paid[k]; }).map(function (k) { return months.indexOf(k); }),
    dueCount: due.length,
    amounts: duesAmounts_(),
    payments: payments,
    tampered: read.tampered
  };
}

/** One payment (for its receipt). Residents only for their own flat. */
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

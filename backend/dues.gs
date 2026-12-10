/**
 * Society maintenance dues. The year is the Indian financial year (April to
 * March), written "2026-27". Each flat pays either the full year at once
 * (plan Yearly) or month by month (plan Monthly, one or more months per
 * payment). The monthly rate depends on who lives in the flat (owner or
 * tenant, confirmed once by the committee); the full year at once costs
 * 12 - yearlyDiscountMonths months.
 *
 * Two ways a payment is entered:
 *  - The chairman or secretary records money received (cash at the office,
 *    cheque, UPI they have checked): status Active at once.
 *  - A resident pays the society's UPI ID (or by bank transfer) and submits
 *    the reference (UTR) and/or a screenshot: status Pending until the
 *    chairman or secretary approves it (Active) or rejects it (Rejected).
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
/** Roles that review and record payments (no admin: the society asked for these two only). */
var DUES_REVIEW_ROLES = ['chairman', 'secretary'];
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
    view.occupancyUnconfirmed = d.occupancyVerified === false;
    view.submittedByResident = !!d.submittedByIdx;
    view.proofFileId = d.proofFileId || '';
    view.reviewedByRole = d.reviewedByRole || '';
    view.reviewedAt = d.reviewedAt || '';
    view.rejectReason = d.rejectReason || '';
  }
  return view;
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
 * Who lives in a flat, as confirmed by the committee: 'Tenant' when a
 * confirmed tenant is linked to it, else 'Owner' when a confirmed owner is,
 * else '' (not known yet).
 */
function flatOccupancy_(flatNo) {
  var found = '';
  listUsers_().forEach(function (u) {
    if (u.tampered || u.status !== 'approved' || u.profile.flatNo !== flatNo || !u.profile.occupancyVerified) {
      return;
    }
    if (u.profile.occupancy === 'Tenant' || (u.profile.occupancy === 'Owner' && !found)) {
      found = u.profile.occupancy;
    }
  });
  return found;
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
  var months = duesMonthsFor_(fy, data.plan, data.months);
  var receivedOn = data.receivedOn || todayIst_();
  if (receivedOn > todayIst_()) {
    throw new ApiError(400, 'The payment date cannot be in the future.');
  }

  var existing = duesRows_(fy, data.flatNo);
  if (existing.tampered) {
    throw new ApiError(409, "This flat's payment records failed an integrity check. Please ask the admin.");
  }
  assertMonthsFree_(existing.rows, months, data.plan, fy);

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
    payments: payments,
    tampered: read.tampered
  };
  if (committee) {
    out.occupancy = { value: flatOccupancy_(flatNo), verified: true };
  } else {
    var p = ctx.user.profile;
    var s = getSettings_();
    out.occupancy = { value: p.occupancy || '', verified: !!p.occupancyVerified };
    out.upi = s.upiId ? { id: s.upiId, name: s.upiName || FORM_CONFIG.society.name } : null;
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
/* Residents pay online; the chairman or secretary confirms            */
/* ------------------------------------------------------------------ */

/** A resident says whether they own the flat or rent it. data { occupancy }. Needs the committee's confirmation. */
function setOccupancy_(data, ctx) {
  var user = findUser_(ctx.idx);
  var p = user.profile;
  if (!p.flatNo) {
    throw new ApiError(409, 'Your account is not linked to a flat yet. Please contact the society admin.');
  }
  if (p.occupancy === data.occupancy) {
    return { occupancy: p.occupancy, verified: !!p.occupancyVerified };
  }
  p.occupancy = data.occupancy;
  p.occupancyVerified = false;
  p.occupancyRequestedAt = nowIso_();
  saveUser_(user);
  audit_(ctx, 'occupancy_request', '', 'ok', { flatNo: p.flatNo, occupancy: data.occupancy });
  mailCommitteeOccupancy_(p.flatNo, p.name || '', data.occupancy);
  return { occupancy: p.occupancy, verified: false };
}

function occupancyRequestView_(u, ctx) {
  return {
    userId: u.idx,
    name: u.profile.name || '',
    flatNo: u.profile.flatNo,
    occupancy: u.profile.occupancy,
    requestedAt: u.profile.occupancyRequestedAt || '',
    mine: u.idx === ctx.idx
  };
}

/**
 * The chairman, secretary or admin confirms (or corrects) a resident's
 * owner/tenant choice, or rejects it. data { userId, decision, occupancy? }.
 * Nobody confirms their own.
 */
function confirmOccupancy_(data, ctx) {
  var user = findUser_(data.userId);
  if (!user || user.status !== 'approved' || !user.profile.flatNo || !user.profile.occupancy) {
    throw new ApiError(404, 'Request not found.');
  }
  if (user.idx === ctx.idx) {
    throw new ApiError(403, 'Another committee member must confirm your own details.');
  }
  var p = user.profile;
  var before = p.occupancy;
  if (data.decision === 'Approve') {
    p.occupancy = data.occupancy || p.occupancy;
    p.occupancyVerified = true;
    p.occupancyVerifiedAt = nowIso_();
    p.occupancyVerifiedByRole = ctx.role;
  } else {
    p.occupancy = '';
    p.occupancyVerified = false;
  }
  var view = occupancyRequestView_({ idx: user.idx, profile: { name: p.name, flatNo: p.flatNo, occupancy: before, occupancyRequestedAt: p.occupancyRequestedAt } }, ctx);
  saveUser_(user);
  audit_(ctx, 'occupancy_confirm', '', 'ok', { flatNo: p.flatNo, decision: data.decision, requested: before, occupancy: p.occupancy });
  view.decision = data.decision;
  view.occupancy = p.occupancy || before;
  return view;
}

/** Stages a payment screenshot (photo or PDF) for submitDues. data { mimeType, fileName?, dataBase64 }. */
function uploadDuesProof_(data, ctx) {
  return stageUpload_(data, ctx, MIME_BY_KIND_.image.concat(MIME_BY_KIND_.pdf), 'dues', 'proof');
}

/**
 * A resident reports a payment made to the society online. data { fy, plan,
 * months?, mode, reference?, paidOn?, proofFileId? }. The amount comes from
 * the confirmed owner/tenant rate, never from the app. Status Pending until
 * the chairman or secretary reviews it.
 */
function submitDues_(data, ctx) {
  var p = ctx.user.profile;
  if (!p.flatNo) {
    throw new ApiError(409, 'Your account is not linked to a flat yet. Please contact the society admin.');
  }
  // Owner or tenant decides the rate. Until the committee confirms it, the
  // resident's choice is used, and approving the payment confirms it too.
  if (!p.occupancyVerified && data.occupancy && data.occupancy !== p.occupancy) {
    p.occupancy = data.occupancy;
    p.occupancyRequestedAt = nowIso_();
    saveUser_(ctx.user);
    audit_(ctx, 'occupancy_request', '', 'ok', { flatNo: p.flatNo, occupancy: data.occupancy });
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
  if (!data.reference && !data.proofFileId) {
    throw new ApiError(400, 'Please enter the payment reference (UTR, cheque or receipt number) or add a photo of the receipt.');
  }
  var paidOn = data.paidOn || todayIst_();
  if (paidOn > todayIst_()) {
    throw new ApiError(400, 'The payment date cannot be in the future.');
  }
  var amount = duesAmountFor_(p.occupancy, data.plan, months.length);
  if (!(amount > 0)) {
    throw new ApiError(409, 'The maintenance amount is not set yet. Please pay at the society office.');
  }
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
      occupancyVerified: !!p.occupancyVerified,
      submittedByIdx: ctx.idx,
      proofFileId: proof ? proof.id : ''
    })
  };
  var saved = writeRow_('Dues', row);
  if (proof) {
    attachFiles_([proof], row.payment_id);
  }
  audit_(ctx, 'dues_submit', '', 'ok', { paymentId: row.payment_id, fy: fy, flatNo: p.flatNo, plan: data.plan, months: months.length, amount: amount, proof: !!proof });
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
  if (d.submittedByIdx === ctx.idx) {
    throw new ApiError(403, 'Another committee member must confirm your own payment.');
  }
  if (data.decision === 'Approve') {
    var others = duesRows_(r.fy, r.flat_no).rows.filter(function (o) { return o.payment_id !== r.payment_id; });
    var taken = takenMonthsOf_(others);
    var clash = r.months.split(',').filter(function (k) { return taken[k] === 'Active'; });
    if (clash.length) {
      throw new ApiError(409, 'Already paid: ' + clash.map(formatMonth_).join(', ') + '. Reject this payment instead.');
    }
    if (d.occupancyVerified === false) {
      confirmOccupancyWithPayment_(d, r, ctx);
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
  r.enc_details = encryptJson(d);
  r.key_version = '';
  var saved = writeRow_('Dues', r);
  audit_(ctx, 'dues_review', '', 'ok', { paymentId: r.payment_id, decision: data.decision, flatNo: r.flat_no, amount: Number(r.amount) });
  var view = duesPaymentView_(saved, true);
  if (r.status === 'Active') {
    mailDuesReceipt_(view);
  } else {
    mailDuesRejected_(view);
  }
  return view;
}

/**
 * A payment sent before the committee confirmed owner/tenant: approving it
 * confirms the resident's choice too, unless the two no longer match.
 */
function confirmOccupancyWithPayment_(d, r, ctx) {
  var user = findUser_(d.submittedByIdx);
  var p = user && user.profile;
  if (!p || p.flatNo !== r.flat_no) {
    return;
  }
  if (p.occupancy !== d.occupancy) {
    throw new ApiError(409, 'This payment was sent as ' + d.occupancy + ', but the resident is now ' + (p.occupancyVerified ? 'confirmed' : 'marked') + ' as ' + (p.occupancy || 'neither') + '. Reject it and ask them to send it again.');
  }
  if (!p.occupancyVerified) {
    p.occupancyVerified = true;
    p.occupancyVerifiedAt = nowIso_();
    p.occupancyVerifiedByRole = ctx.role;
    saveUser_(user);
    audit_(ctx, 'occupancy_confirm', '', 'ok', { flatNo: p.flatNo, decision: 'Approve', requested: d.occupancy, occupancy: d.occupancy, via: r.payment_id });
  }
  d.occupancyVerified = true;
}

/**
 * What the committee has to confirm: residents' payments (oldest first) and
 * owner/tenant choices. canReview tells the app whether this user may act on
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
  var occupancy = listUsers_().filter(function (u) {
    return !u.tampered && u.status === 'approved' && u.profile.flatNo && u.profile.occupancy && !u.profile.occupancyVerified;
  }).map(function (u) { return occupancyRequestView_(u, ctx); });
  occupancy.sort(function (a, b) { return a.requestedAt.localeCompare(b.requestedAt); });
  return {
    payments: payments,
    occupancy: occupancy,
    canReview: DUES_REVIEW_ROLES.indexOf(ctx.role) >= 0,
    tampered: tampered
  };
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

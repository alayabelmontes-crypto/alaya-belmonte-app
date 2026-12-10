/**
 * Applications: submit, list, view, decide.
 *
 * Plain columns hold only what is needed for counting, filtering and the
 * workflow. Everything personal (applicant name, email, mobile, flat no,
 * form fields, remarks, history) is in enc_payload. Every row carries a
 * row_mac; a row edited by hand in the Sheet is refused.
 */

var COMMITTEE_ROLES_ = ['chairman', 'secretary', 'admin'];
var APP_NO_PATTERN = /^AB-[0-9]{5,}$/;
var PAGE_SIZE_MAX_ = 50;

/* ------------------------------------------------------------------ */
/* Storage                                                             */
/* ------------------------------------------------------------------ */

/** Next application number, e.g. AB-00001. Call only under the lock. */
function nextAppNo_() {
  var props = scriptProps_();
  var n = Number(props.getProperty(CONFIG.APP_COUNTER_PROP) || 0);
  if (!n) {
    // First use (or the property was lost): continue after the highest existing number.
    n = 1;
    readTable_('Applications').forEach(function (r) {
      var m = /^AB-([0-9]+)$/.exec(r.app_no);
      if (m && Number(m[1]) >= n) {
        n = Number(m[1]) + 1;
      }
    });
  }
  props.setProperty(CONFIG.APP_COUNTER_PROP, String(n + 1));
  var s = String(n);
  while (s.length < 5) {
    s = '0' + s;
  }
  return 'AB-' + s;
}

/** Row object -> { row, payload }. Throws TamperError on a bad MAC or payload. */
function appFromRow_(row) {
  if (!verifyRowMac_('Applications', row)) {
    throw new TamperError('Applications row ' + row._row + ' failed its integrity check');
  }
  var payload;
  try {
    payload = decryptJson(row.enc_payload);
  } catch (err) {
    throw new TamperError('Applications row ' + row._row + ' payload failed to decrypt');
  }
  return { row: row, payload: payload };
}

/** Loads one application by number (re-read from the Sheet, MAC checked). */
function loadApp_(appNo) {
  if (!APP_NO_PATTERN.test(appNo || '')) {
    throw new ApiError(404, 'Application not found.');
  }
  var row = findRow_('Applications', 'app_no', appNo);
  if (!row) {
    throw new ApiError(404, 'Application not found.');
  }
  return appFromRow_(row);
}

function saveApp_(app) {
  app.row.updated_at = nowIso_();
  app.row.enc_payload = encryptJson(app.payload);
  app.row.key_version = currentKeyVersion_();
  var written = writeRow_('Applications', app.row);
  app.row._row = written._row;
  app.row.row_mac = written.row_mac;
  return app;
}

function addHistory_(app, ctx, action, note) {
  app.payload.history = app.payload.history || [];
  app.payload.history.push({ ts: nowIso_(), role: ctx.role, by: ctx.user.profile.name || '', action: action, note: note || '' });
}

/* ------------------------------------------------------------------ */
/* Access                                                              */
/* ------------------------------------------------------------------ */

function isCommittee_(ctx) {
  return COMMITTEE_ROLES_.indexOf(ctx.role) >= 0;
}

/**
 * Residents: only their own applications. Committee: all. Anyone else: none.
 * A resident asking for someone else's application gets 404 (not 403) so
 * application numbers cannot be probed.
 */
function assertCanView_(app, ctx) {
  if (isCommittee_(ctx)) {
    return;
  }
  if (ctx.role === 'resident' && app.row.applicant_idx === ctx.idx) {
    return;
  }
  auditQuiet_(ctx, 'access_denied', app.row.app_no, 'denied', { action: 'view' });
  throw new ApiError(404, 'Application not found.');
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

function summaryView_(app) {
  var r = app.row;
  var p = app.payload;
  return {
    appNo: r.app_no,
    type: r.type,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    finalStatus: r.final_status,
    chairmanDecision: r.chairman_decision,
    secretaryDecision: r.secretary_decision,
    paymentStatus: r.payment_status,
    issueStatus: r.issue_status,
    stickerStatus: r.sticker_status,
    permitStatus: r.permit_status,
    applicantName: p.applicant.name,
    flatNo: p.applicant.flatNo,
    paymentReported: !!p.paymentReport
  };
}

function detailView_(app, ctx) {
  var view = summaryView_(app);
  var p = app.payload;
  view.applicant = { name: p.applicant.name, email: p.applicant.email, mobile: p.applicant.mobile, flatNo: p.applicant.flatNo };
  view.fields = p.fields;
  view.remarks = p.remarks || '';
  view.steps = p.steps || [];
  view.feedbacks = p.feedbacks || [];
  view.supervisorRemarks = p.supervisorRemarks || '';
  view.closedAt = app.row.closed_at;
  view.daysTaken = app.row.days_taken;
  view.history = p.history || [];
  view.legacy = p.legacy || null;
  view.migrated = !!p.migratedFrom;
  view.files = filesForApp_(app.row.app_no).map(function (f) {
    return { id: f.id, fieldKey: f.fieldKey, name: f.name, mimeType: f.mimeType, sizeBytes: f.sizeBytes, deleted: f.deleted };
  });
  view.paymentApplicable = app.row.payment_status !== 'Not Required' || paymentRequired_(app.row.type) || paymentOptional_(app.row.type);
  // An old record can still say payment Pending for a type that no longer needs one: it is then optional.
  view.paymentReport = app.payload.paymentReport || null;
  view.paymentOptional = paymentOptional_(app.row.type) || (!paymentRequired_(app.row.type) && view.paymentApplicable);
  view.paymentDue = view.paymentApplicable ? paymentAmountDue_(app.row.type) : null;
  view.payment = p.payment || null;
  view.approvedAt = app.row.final_status === 'Approved' ? (p.approvedAt || '') : '';
  view.decidedByRole = p.decidedByRole || '';
  view.permit = permitView_(app);
  // ANY: one approval is final. BOTH: the chairman and the secretary each approve.
  view.approvalRule = getSettings_().approvalRule;
  view.myDecision = ctx.role === 'chairman' ? app.row.chairman_decision : ctx.role === 'secretary' ? app.row.secretary_decision : '';
  // Signed code for the QR on the approval letter (checked with verifyDocument).
  view.verifyCode = app.row.final_status === 'Approved' || (isIssueType_(app.row.type) && app.row.issue_status === 'Resolved') ? docCode_(app.row.app_no) : '';
  view.can = {
    chairman: !isIssueType_(app.row.type) && (ctx.role === 'chairman' || ctx.role === 'admin'),
    secretary: !isIssueType_(app.row.type) && (ctx.role === 'secretary' || ctx.role === 'admin'),
    payment: !isIssueType_(app.row.type) && isCommittee_(ctx) && view.paymentApplicable,
    remarks: !isIssueType_(app.row.type) && isCommittee_(ctx),
    issue: isIssueType_(app.row.type) && isCommittee_(ctx),
    feedback: isIssueType_(app.row.type) && app.row.applicant_idx === ctx.idx && ctx.role === 'resident' &&
      app.row.issue_status === 'Resolved' &&
      !(p.feedbacks || []).some(function (f) { return f.round === (p.resolvedCount || 1); })
  };
  return view;
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

/**
 * data: { type, fields, files: { fieldKey: [fileId, ...] } }
 * Files are uploaded first (uploadFile, staged to this user) and attached here.
 */
function submitApplication_(data, ctx) {
  var flatNo = ctx.user.profile.flatNo;
  if (!flatNo) {
    throw new ApiError(409, 'Your account is not linked to a flat yet. Please contact the society admin.');
  }
  var form = formType_(data.type);
  var fields = validateApplicationFields_(data.type, data.fields || {});
  var staged = checkStagedFiles_(data.type, data.files || {}, ctx);
  var report = checkPaymentReport_(data.type, data.payment, ctx);

  var issue = form.workflow === 'issue';
  var payment = issue ? 'Not Required' : (paymentRequired_(data.type) || paymentOptional_(data.type) ? 'Pending' : 'Not Required');
  var now = nowIso_();
  var p = ctx.user.profile;
  var app = {
    row: {
      app_no: nextAppNo_(),
      type: data.type,
      created_at: now,
      updated_at: now,
      applicant_idx: ctx.idx,
      flat_idx: blindIndex(flatNo),
      chairman_decision: issue ? '' : 'Pending',
      secretary_decision: issue ? '' : 'Pending',
      payment_status: payment,
      final_status: issue ? '' : 'Pending',
      issue_status: issue ? 'Pending' : '',
      closed_at: '',
      days_taken: '',
      sticker_status: data.type === 'vehicleSticker' ? 'Pending' : '',
      permit_status: data.type === 'liftUsage' ? 'None' : ''
    },
    payload: {
      applicant: { name: p.name || '', email: p.email || '', mobile: p.mobile || '', flatNo: flatNo },
      fields: fields,
      remarks: '',
      steps: [],
      feedbacks: [],
      supervisorRemarks: '',
      history: [],
      lastNotifiedStatus: issue ? '' : 'Pending',
      paymentReport: report ? report.view : null
    }
  };
  addHistory_(app, ctx, 'submitted');
  saveApp_(app);
  attachFiles_(staged, app.row.app_no);
  if (report && report.proof) {
    attachFiles_([report.proof], app.row.app_no);
  }
  audit_(ctx, 'submit', app.row.app_no, 'ok', { type: data.type, files: staged.length, paymentReported: !!report });
  mailCommitteeNewApplication_(app, staged.length);
  return { appNo: app.row.app_no, application: detailView_(app, ctx) };
}

/**
 * What the resident says they paid with the application (lift
 * deposit, vehicle sticker fee). Optional: a resident who pays at the office
 * sends none, and the committee enters the payment when approving.
 * payment { mode, reference?, paidOn?, proofFileId? }, like a maintenance
 * payment. The committee checks it when approving. Returns null when not given.
 */
function checkPaymentReport_(type, payment, ctx) {
  var required = paymentRequired_(type);
  if (payment === undefined || payment === null) {
    return null;
  }
  if (!required && !paymentOptional_(type)) {
    throw new ApiError(400, 'This application does not need payment.');
  }
  var extra = Object.keys(payment).filter(function (k) { return ['mode', 'reference', 'paidOn', 'proofFileId'].indexOf(k) < 0; });
  if (extra.length) {
    throw new ApiError(400, 'Invalid payment details.');
  }
  if (RESIDENT_PAY_MODES.indexOf(payment.mode) < 0) {
    throw new ApiError(400, 'Please choose how you paid.');
  }
  var reference = payment.reference === undefined || payment.reference === null ? '' : payment.reference;
  if (typeof reference !== 'string' || reference.trim().length > 40 || !/^[A-Za-z0-9\-\/ ]*$/.test(reference)) {
    throw new ApiError(400, 'The payment reference may have letters, digits, - and / only (at most 40).');
  }
  reference = reference.trim().toUpperCase();
  if (payment.mode === 'Cheque' && !/^[0-9]{6}$/.test(reference)) {
    // The cheque number is needed; a photo of the cheque is optional.
    throw new ApiError(400, 'Please enter the 6-digit cheque number.');
  }
  if (payment.mode === 'Bank transfer' && reference && reference.replace(/\s/g, '').length < 6) {
    throw new ApiError(400, 'A bank reference has at least 6 characters.');
  }
  var paidOn = payment.paidOn === undefined || payment.paidOn === '' ? todayIst_() : payment.paidOn;
  if (typeof paidOn !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(paidOn) || isNaN(Date.parse(paidOn))) {
    throw new ApiError(400, 'Please enter the payment date.');
  }
  if (paidOn > todayIst_()) {
    throw new ApiError(400, 'The payment date cannot be in the future.');
  }
  var proof = null;
  if (payment.proofFileId !== undefined && payment.proofFileId !== '') {
    if (typeof payment.proofFileId !== 'string' || !FILE_ID_PATTERN.test(payment.proofFileId)) {
      throw new ApiError(400, 'The screenshot was not found. Please add it again.');
    }
    proof = findFile_(payment.proofFileId);
    if (!proof || proof.deleted || proof.row.app_no || proof.row.uploaded_by_idx !== ctx.idx || proof.meta.type !== 'dues') {
      throw new ApiError(400, 'The screenshot was not found. Please add it again.');
    }
  }
  // UPI / bank transfer: a reference or a photo. Cash needs neither (the committee confirms it).
  if (payment.mode !== 'Cash' && !reference && !proof) {
    throw new ApiError(400, 'Please enter the payment reference (UTR or transaction number) or add a photo / screenshot.');
  }
  return {
    proof: proof,
    view: { mode: payment.mode, reference: reference, paidOn: paidOn, proofFileId: proof ? proof.id : '', reportedAt: nowIso_() }
  };
}

/** The signed-in resident's own applications, newest first. */
function myApplications_(data, ctx) {
  var rows = readTable_('Applications').filter(function (r) { return r.applicant_idx === ctx.idx; });
  rows.sort(function (a, b) { return b.created_at.localeCompare(a.created_at); });
  var out = [];
  rows.forEach(function (r) {
    try {
      out.push(summaryView_(appFromRow_(r)));
    } catch (err) {
      if (!(err instanceof TamperError)) {
        throw err;
      }
      console.error(err.message);
    }
  });
  return { applications: out };
}

function getApplication_(data, ctx) {
  var app = loadApp_(data.appNo);
  assertCanView_(app, ctx);
  if (isCommittee_(ctx)) {
    audit_(ctx, 'view', app.row.app_no, 'ok');
  }
  return detailView_(app, ctx);
}

/**
 * Application rows matching the committee filters (rows only, nothing is
 * decrypted). Filters: type, status (final or issue status), flatNo (blind
 * index, exact), appNo, from/to (created date, yyyy-MM-dd).
 * Newest first; status 'ToAct' (undecided applications and open complaints)
 * oldest first, so what waits longest comes first.
 */
function appRowsMatching_(data, allRows) {
  var flatIdx = data.flatNo ? blindIndex(data.flatNo) : null;
  var to = data.to ? data.to + 'T23:59:59.999Z' : null;
  var rows = (allRows || readTable_('Applications')).filter(function (r) {
    if (data.type && r.type !== data.type) {
      return false;
    }
    if (data.status === 'ToAct') {
      // What the committee still has to act on: undecided applications and open complaints.
      if (isIssueType_(r.type) ? !isIssueOpen_(r.issue_status) : r.final_status !== 'Pending') {
        return false;
      }
    } else if (data.status === 'Open') {
      if (!r.issue_status || !isIssueOpen_(r.issue_status)) {
        return false;
      }
    } else if (data.status && r.final_status !== data.status && r.issue_status !== data.status) {
      return false;
    }
    if (flatIdx && r.flat_idx !== flatIdx) {
      return false;
    }
    if (data.appNo && r.app_no !== data.appNo) {
      return false;
    }
    if (data.from && r.created_at < data.from) {
      return false;
    }
    if (to && r.created_at > to) {
      return false;
    }
    return true;
  });
  rows.sort(data.status === 'ToAct'
    ? function (a, b) { return a.created_at.localeCompare(b.created_at); }
    : function (a, b) { return b.created_at.localeCompare(a.created_at); });
  return rows;
}

/** Committee list with paging: only the requested page is decrypted. */
function listApplications_(data) {
  var rows = appRowsMatching_(data);
  var pageSize = data.pageSize || 20;
  var page = data.page || 1;
  var slice = rows.slice((page - 1) * pageSize, page * pageSize);
  var items = [];
  slice.forEach(function (r) {
    try {
      items.push(summaryView_(appFromRow_(r)));
    } catch (err) {
      if (!(err instanceof TamperError)) {
        throw err;
      }
      console.error(err.message);
      items.push({ appNo: r.app_no, type: r.type, createdAt: r.created_at, tampered: true });
    }
  });
  return { items: items, total: rows.length, page: page, pageSize: pageSize };
}

/**
 * Committee decision. data: { appNo, decision?, payment?, remarks?,
 * chairmanDecision?, secretaryDecision?, paymentStatus? }.
 *
 * decision ('Approved' | 'Rejected' | 'Pending') is the caller's own
 * decision: the chairman's column for the chairman, the secretary's for the
 * secretary, both for the admin. With the ANY rule one approval is final.
 * 'Pending' re-opens the application (both decisions under ANY).
 * payment { amount, mode, reference } records the money received and marks
 * the payment Verified; it is required to approve an application whose
 * payment is still due. The detailed chairmanDecision / secretaryDecision /
 * paymentStatus fields are kept for the BOTH rule and corrections. Final
 * status is always computed here.
 */
function decide_(data, ctx) {
  if (data.decision === undefined && data.payment === undefined && data.chairmanDecision === undefined &&
    data.secretaryDecision === undefined && data.paymentStatus === undefined && data.remarks === undefined) {
    throw new ApiError(400, 'Nothing to change.');
  }
  if (data.chairmanDecision !== undefined && ctx.role !== 'chairman' && ctx.role !== 'admin') {
    throw new ApiError(403, 'Only the chairman can set the chairman decision.');
  }
  if (data.secretaryDecision !== undefined && ctx.role !== 'secretary' && ctx.role !== 'admin') {
    throw new ApiError(403, 'Only the secretary can set the secretary decision.');
  }
  var app = loadApp_(data.appNo);
  var row = app.row;
  if (isIssueType_(row.type)) {
    throw new ApiError(400, 'Use the issue screen for society issues.');
  }
  // Optional fee, or a type that no longer needs one (older applications may still say Pending).
  var optional = paymentOptional_(row.type) ||
    (!paymentRequired_(row.type) && (row.payment_status === 'Pending' || row.payment_status === 'Rejected'));
  var paymentApplies = paymentRequired_(row.type) || optional || row.payment_status !== 'Not Required';
  if (data.paymentStatus !== undefined) {
    if (!paymentApplies && data.paymentStatus !== 'Not Required') {
      throw new ApiError(400, 'This application does not need payment.');
    }
    if (data.paymentStatus === 'Not Required' && paymentRequired_(row.type)) {
      throw new ApiError(400, 'Payment is required for this application type.');
    }
  }
  var payment = data.payment === undefined ? null : checkPaymentRecord_(data.payment);
  if (payment && !paymentApplies) {
    throw new ApiError(400, 'This application does not need payment.');
  }
  var unpaid = row.payment_status === 'Pending' || row.payment_status === 'Rejected';
  if (data.decision === 'Approved' && !payment && data.paymentStatus === undefined && unpaid) {
    if (!optional) {
      throw new ApiError(400, 'Please enter the payment received before approving.');
    }
    // Optional fee not collected: approved without it.
    data.paymentStatus = 'Not Required';
  }

  var changes = {};
  function set(column, value, label) {
    if (value !== undefined && row[column] !== value) {
      changes[label] = { from: row[column], to: value };
      row[column] = value;
    }
  }
  set('chairman_decision', data.chairmanDecision, 'chairman');
  set('secretary_decision', data.secretaryDecision, 'secretary');
  set('payment_status', data.paymentStatus, 'payment');
  if (payment) {
    set('payment_status', 'Verified', 'payment');
    payment.receivedAt = nowIso_();
    payment.recordedByRole = ctx.role;
    app.payload.payment = payment;
    changes.paymentRecord = { amount: payment.amount, mode: payment.mode };
  }
  if (data.decision !== undefined) {
    var reopenAll = data.decision === 'Pending' && getSettings_().approvalRule === 'ANY';
    var columns = reopenAll ? ['chairman_decision', 'secretary_decision'] : ownDecisionColumns_(ctx);
    columns.forEach(function (c) { set(c, data.decision, c === 'chairman_decision' ? 'chairman' : 'secretary'); });
  }
  var remarksChanged = data.remarks !== undefined && data.remarks !== (app.payload.remarks || '');
  if (remarksChanged) {
    app.payload.remarks = data.remarks;
    changes.remarks = true;
  }
  if (Object.keys(changes).length === 0) {
    return detailView_(app, ctx);
  }

  var previous = row.final_status;
  row.final_status = computeFinalStatus_(row.chairman_decision, row.secretary_decision, row.payment_status,
    getSettings_().approvalRule);
  var summary = Object.keys(changes).filter(function (k) { return k !== 'remarks' && k !== 'paymentRecord'; })
    .map(function (k) { return k + ': ' + changes[k].to; }).join(', ');
  if (payment) {
    summary += (summary ? '; ' : '') + 'received Rs ' + payment.amount + ' (' + payment.mode + ')';
  }
  addHistory_(app, ctx, 'decision', summary + (remarksChanged ? (summary ? '; ' : '') + 'remarks updated' : ''));
  if (previous !== row.final_status) {
    changes.final = { from: previous, to: row.final_status };
    app.payload.decidedByRole = row.final_status === 'Pending' ? '' : ctx.role;
    addHistory_(app, ctx, 'status', 'Final status: ' + row.final_status);
    onFinalStatusChanged_(app, previous);
  } else {
    notifyApplicant_(app);
  }
  saveApp_(app);
  audit_(ctx, 'decide', row.app_no, 'ok', changes);
  return detailView_(app, ctx);
}

/** The decision columns a role sets with `decision`. */
function ownDecisionColumns_(ctx) {
  if (ctx.role === 'chairman') {
    return ['chairman_decision'];
  }
  if (ctx.role === 'secretary') {
    return ['secretary_decision'];
  }
  return ['chairman_decision', 'secretary_decision'];
}

/** payment: { amount (whole rupees), mode, reference? } -> clean copy, or 400. */
function checkPaymentRecord_(payment) {
  var amount = payment.amount;
  if (typeof amount !== 'number' || Math.floor(amount) !== amount || amount < 1 || amount > 1000000) {
    throw new ApiError(400, 'Please enter the amount received in rupees.');
  }
  if (PAYMENT_MODES.indexOf(payment.mode) < 0) {
    throw new ApiError(400, 'Please choose how the payment was made.');
  }
  var reference = payment.reference === undefined || payment.reference === null ? '' : payment.reference;
  if (typeof reference !== 'string' || reference.trim().length > 60 || /[<>\u0000-\u001f]/.test(reference)) {
    throw new ApiError(400, 'The payment reference must be at most 60 characters.');
  }
  var extra = Object.keys(payment).filter(function (k) { return ['amount', 'mode', 'reference'].indexOf(k) < 0; });
  if (extra.length) {
    throw new ApiError(400, 'Invalid payment details.');
  }
  if (payment.mode === 'Cheque' && !/^[0-9]{6}$/.test(reference.trim())) {
    throw new ApiError(400, 'Please enter the 6-digit cheque number.');
  }
  return { amount: amount, mode: payment.mode, reference: reference.trim() };
}

/**
 * The committee's Home figures in one call (each call to Apps Script is slow):
 * applications pending, open issues, all applications, flats with maintenance
 * due and payments to confirm.
 */
function homeSummary_(data, ctx) {
  var apps = readTable_('Applications');
  var year = duesYear_(currentFy_());
  var toConfirm = 0;
  readTable_('Dues').forEach(function (r) {
    if (r.status === 'Pending' && verifyRowMac_('Dues', r)) {
      toConfirm++;
    }
  });
  return {
    pendingApplications: appRowsMatching_({ status: 'Pending' }, apps).length,
    openIssues: appRowsMatching_({ type: 'issue', status: 'Open' }, apps).length,
    allApplications: apps.length,
    duesPendingFlats: year.flats.filter(function (f) { return f.pending > 0; }).length,
    duesToConfirm: toConfirm
  };
}

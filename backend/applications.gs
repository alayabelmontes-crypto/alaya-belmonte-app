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
    flatNo: p.applicant.flatNo
  };
}

function detailView_(app, ctx) {
  var view = summaryView_(app);
  var p = app.payload;
  view.applicant = { name: p.applicant.name, email: p.applicant.email, mobile: p.applicant.mobile, flatNo: p.applicant.flatNo };
  view.fields = p.fields;
  view.remarks = p.remarks || '';
  view.feedback = p.feedback || '';
  view.supervisorRemarks = p.supervisorRemarks || '';
  view.closedAt = app.row.closed_at;
  view.daysTaken = app.row.days_taken;
  view.history = p.history || [];
  view.files = filesForApp_(app.row.app_no).map(function (f) {
    return { id: f.id, fieldKey: f.fieldKey, name: f.name, mimeType: f.mimeType, sizeBytes: f.sizeBytes, deleted: f.deleted };
  });
  view.paymentApplicable = app.row.payment_status !== 'Not Required' || paymentRequired_(app.row.type);
  view.can = {
    chairman: !isIssueType_(app.row.type) && (ctx.role === 'chairman' || ctx.role === 'admin'),
    secretary: !isIssueType_(app.row.type) && (ctx.role === 'secretary' || ctx.role === 'admin'),
    payment: !isIssueType_(app.row.type) && isCommittee_(ctx) && view.paymentApplicable,
    remarks: !isIssueType_(app.row.type) && isCommittee_(ctx)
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

  var issue = form.workflow === 'issue';
  var payment = issue ? 'Not Required' : (paymentRequired_(data.type) ? 'Pending' : 'Not Required');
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
      feedback: '',
      supervisorRemarks: '',
      history: [],
      lastNotifiedStatus: issue ? '' : 'Pending'
    }
  };
  addHistory_(app, ctx, 'submitted');
  saveApp_(app);
  attachFiles_(staged, app.row.app_no);
  audit_(ctx, 'submit', app.row.app_no, 'ok', { type: data.type, files: staged.length });
  return { appNo: app.row.app_no, application: detailView_(app, ctx) };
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
 * Committee list with filters and paging. Only the requested page is
 * decrypted. Filters: type, status (final or issue status), flatNo (blind
 * index, exact), appNo, from/to (created date, yyyy-MM-dd).
 */
function listApplications_(data) {
  var flatIdx = data.flatNo ? blindIndex(data.flatNo) : null;
  var to = data.to ? data.to + 'T23:59:59.999Z' : null;
  var rows = readTable_('Applications').filter(function (r) {
    if (data.type && r.type !== data.type) {
      return false;
    }
    if (data.status && r.final_status !== data.status && r.issue_status !== data.status) {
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
  rows.sort(function (a, b) { return b.created_at.localeCompare(a.created_at); });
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
 * Committee decision. data: { appNo, chairmanDecision?, secretaryDecision?,
 * paymentStatus?, remarks? }. The chairman sets only the chairman decision,
 * the secretary only the secretary decision, the admin either. Final status
 * is always computed here.
 */
function decide_(data, ctx) {
  if (data.chairmanDecision === undefined && data.secretaryDecision === undefined &&
    data.paymentStatus === undefined && data.remarks === undefined) {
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
  if (data.paymentStatus !== undefined) {
    if (!paymentRequired_(row.type) && row.payment_status === 'Not Required' && data.paymentStatus !== 'Not Required') {
      throw new ApiError(400, 'This application does not need payment.');
    }
    if (data.paymentStatus === 'Not Required' && paymentRequired_(row.type)) {
      throw new ApiError(400, 'Payment is required for this application type.');
    }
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
  var summary = Object.keys(changes).filter(function (k) { return k !== 'remarks'; })
    .map(function (k) { return k + ': ' + changes[k].to; }).join(', ');
  addHistory_(app, ctx, 'decision', summary + (remarksChanged ? (summary ? '; ' : '') + 'remarks updated' : ''));
  if (previous !== row.final_status) {
    changes.final = { from: previous, to: row.final_status };
    addHistory_(app, ctx, 'status', 'Final status: ' + row.final_status);
    onFinalStatusChanged_(app, previous);
  } else {
    notifyApplicant_(app);
  }
  saveApp_(app);
  audit_(ctx, 'decide', row.app_no, 'ok', changes);
  return detailView_(app, ctx);
}

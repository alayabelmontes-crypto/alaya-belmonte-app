/**
 * "Verify" QR codes on approval letters / permits and maintenance receipts.
 *
 *   ABV1.<ref>.<base64url HMAC-SHA256(PERMIT_KEY, "verify|ref")>
 *
 * ref is an application number (AB-00012) or a maintenance payment id
 * (MD-00034). The chairman, secretary or admin scans it (or types the number)
 * and the server answers with what the record says now, so an edited or
 * forged print does not pass, and a letter for an application that was later
 * re-opened, or a receipt that was voided, shows up as such.
 */

var DOC_CODE_PATTERN_ = /^ABV1\.((?:AB|MD)-[0-9]{5,})\.([A-Za-z0-9_-]{43})$/;

function docCode_(ref) {
  return 'ABV1.' + ref + '.' + docSignature_(ref);
}

/**
 * data: { code } - a scanned ABV1 code, a lift permit code (ABP1), or a typed
 * AB-/MD- number. result: valid | notApproved | pending | rejected | void |
 * invalid | notFound. Permit codes are answered like verifyPermit, plus kind.
 */
function verifyDocument_(data, ctx) {
  var input = String(data.code || '').trim();
  if (PERMIT_CODE_PATTERN_.test(input)) {
    var permit = verifyPermit_({ code: input }, ctx);
    permit.kind = 'permit';
    return permit;
  }
  var signed = DOC_CODE_PATTERN_.exec(input);
  var ref;
  if (signed) {
    ref = signed[1];
    if (!verifyDocSignature_(ref, signed[2])) {
      audit_(ctx, 'verify_document', ref.indexOf('AB-') === 0 ? ref : '', 'invalid', { ref: ref });
      return { result: 'invalid', kind: ref.indexOf('MD-') === 0 ? 'dues' : 'application', ref: ref };
    }
  } else {
    ref = input.toUpperCase();
    if (!APP_NO_PATTERN.test(ref) && !DUES_ID_PATTERN.test(ref)) {
      throw new ApiError(400, 'This is not a society receipt or letter code.');
    }
  }
  return ref.indexOf('MD-') === 0 ? verifyDuesDoc_(ref, ctx) : verifyAppDoc_(ref, ctx);
}

function verifyAppDoc_(appNo, ctx) {
  var app = null;
  try {
    app = loadApp_(appNo);
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== 404) {
      throw err;
    }
  }
  if (!app) {
    audit_(ctx, 'verify_document', appNo, 'notFound');
    return { result: 'notFound', kind: 'application', ref: appNo };
  }
  var r = app.row;
  var p = app.payload;
  var result;
  if (isIssueType_(r.type)) {
    result = r.issue_status === 'Resolved' ? 'valid' : r.issue_status === 'Rejected' ? 'rejected' : 'notApproved';
  } else if (r.final_status === 'Approved') {
    result = 'valid';
  } else if (r.final_status === 'Rejected') {
    result = 'rejected';
  } else {
    result = 'notApproved';
  }
  audit_(ctx, 'verify_document', appNo, result);
  var payment = p.payment || null;
  return {
    result: result,
    kind: 'application',
    ref: appNo,
    type: r.type,
    flatNo: p.applicant.flatNo,
    name: p.applicant.name,
    status: isIssueType_(r.type) ? r.issue_status : r.final_status,
    submittedOn: String(r.created_at || '').slice(0, 10),
    approvedAt: r.final_status === 'Approved' ? (p.approvedAt || '') : '',
    decidedByRole: p.decidedByRole || '',
    paymentStatus: r.payment_status || '',
    amount: payment && payment.amount ? Number(payment.amount) : null,
    permitStatus: r.permit_status || ''
  };
}

function verifyDuesDoc_(paymentId, ctx) {
  var r = findRow_('Dues', 'payment_id', paymentId);
  if (!r) {
    audit_(ctx, 'verify_document', '', 'notFound', { ref: paymentId });
    return { result: 'notFound', kind: 'dues', ref: paymentId };
  }
  if (!verifyRowMac_('Dues', r)) {
    audit_(ctx, 'verify_document', '', 'invalid', { ref: paymentId, tamper: true });
    return { result: 'invalid', kind: 'dues', ref: paymentId };
  }
  var result = { Active: 'valid', Void: 'void', Pending: 'pending', Rejected: 'rejected' }[r.status] || 'notApproved';
  audit_(ctx, 'verify_document', '', result, { ref: paymentId });
  var v = duesPaymentView_(r, true);
  return {
    result: result,
    kind: 'dues',
    ref: paymentId,
    flatNo: v.flatNo,
    fy: v.fy,
    plan: v.plan,
    months: v.months,
    amount: v.amount,
    lateFee: v.lateFee,
    mode: v.mode,
    receivedOn: v.receivedOn,
    status: v.status,
    reviewedByRole: v.reviewedByRole || v.recordedByRole
  };
}

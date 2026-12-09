/**
 * Lift permits. When a lift usage application is approved it gets a permit
 * (one per application; the permit number is the application number). The
 * receipt shows a QR code with a signed permit code:
 *
 *   ABP1.<appNo>.<base64url HMAC-SHA256(PERMIT_KEY, "permit|appNo|date")>
 *
 * so a printed or edited copy for another flat or date does not verify. The
 * security guard scans it (or types the application number); the server
 * reads the application itself and answers with what the guard needs: flat,
 * date, time slot, direction and items. No names, phones or emails.
 */

var PERMIT_CODE_PATTERN_ = /^ABP1\.(AB-[0-9]{5,})\.([A-Za-z0-9_-]{43})$/;

function permitCode_(appNo, validDate) {
  return 'ABP1.' + appNo + '.' + permitSignature_(appNo, validDate);
}

/** Permit shown on the application (applicant and committee), or null. */
function permitView_(app) {
  var r = app.row;
  if (r.type !== 'liftUsage' || !r.permit_status || r.permit_status === 'None') {
    return null;
  }
  var f = app.payload.fields || {};
  return {
    code: permitCode_(r.app_no, f.shiftingDate),
    status: r.permit_status,
    validDate: f.shiftingDate,
    timeSlot: f.timeSlot,
    direction: f.direction
  };
}

/** Called when a lift application becomes Approved (row saved by the caller). */
function createPermit_(app) {
  var r = app.row;
  var f = app.payload.fields || {};
  r.permit_status = 'Active';
  var existing = findRow_('Permits', 'permit_no', r.app_no);
  var rec = existing || { permit_no: r.app_no, created_at: nowIso_() };
  rec.valid_date = f.shiftingDate;
  rec.time_slot = f.timeSlot;
  rec.status = 'Active';
  rec.signature = permitSignature_(r.app_no, f.shiftingDate);
  writeRow_('Permits', rec);
}

/** Called when an approved lift application is re-opened or rejected. */
function cancelPermit_(appNo) {
  var rec = findRow_('Permits', 'permit_no', appNo);
  if (rec) {
    rec.status = 'Cancelled';
    writeRow_('Permits', rec);
  }
}

/**
 * Security: check a scanned permit code, or an application number typed by
 * hand. data: { code }.
 * result: valid | notYet | expired | cancelled | notApproved | invalid | notFound
 */
function verifyPermit_(data, ctx) {
  var input = String(data.code || '').trim();
  var signed = PERMIT_CODE_PATTERN_.exec(input);
  var appNo;
  var signature = null;
  if (signed) {
    appNo = signed[1];
    signature = signed[2];
  } else if (APP_NO_PATTERN.test(input.toUpperCase())) {
    appNo = input.toUpperCase();
  } else {
    throw new ApiError(400, 'This is not a society lift permit.');
  }

  var app = null;
  try {
    app = loadApp_(appNo);
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== 404) {
      throw err;
    }
  }
  if (!app || app.row.type !== 'liftUsage') {
    audit_(ctx, 'verify_permit', appNo, 'notFound');
    return { result: 'notFound', appNo: appNo };
  }
  var f = app.payload.fields || {};
  if (signature !== null && !verifyPermitSignature_(appNo, f.shiftingDate, signature)) {
    audit_(ctx, 'verify_permit', appNo, 'invalid');
    return { result: 'invalid', appNo: appNo };
  }

  var result;
  if (app.row.permit_status === 'Cancelled') {
    result = 'cancelled';
  } else if (app.row.final_status !== 'Approved' || app.row.permit_status !== 'Active') {
    result = 'notApproved';
  } else if (f.shiftingDate > todayIst_()) {
    result = 'notYet';
  } else if (f.shiftingDate < todayIst_()) {
    result = 'expired';
  } else {
    result = 'valid';
  }
  audit_(ctx, 'verify_permit', appNo, result);
  return {
    result: result,
    appNo: appNo,
    flatNo: app.payload.applicant.flatNo,
    direction: f.direction || '',
    date: f.shiftingDate || '',
    timeSlot: f.timeSlot || '',
    items: f.items || ''
  };
}

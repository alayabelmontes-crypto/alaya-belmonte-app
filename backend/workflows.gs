/**
 * Approval workflow (types 1-4). The SERVER calculates Final Status; the
 * client never sends it.
 *
 *   Rejected  if the chairman or secretary rejects, or payment is Rejected
 *   Approved  if the committee approves (ANY: chairman OR secretary;
 *             BOTH: chairman AND secretary) AND payment is Verified or Not Required
 *   Pending   otherwise
 */

var DECISIONS = ['Pending', 'Approved', 'Rejected'];
var PAYMENT_STATUSES = ['Pending', 'Verified', 'Rejected', 'Not Required'];

function computeFinalStatus_(chairman, secretary, payment, rule) {
  if (chairman === 'Rejected' || secretary === 'Rejected' || payment === 'Rejected') {
    return 'Rejected';
  }
  var committee = rule === 'BOTH'
    ? chairman === 'Approved' && secretary === 'Approved'
    : chairman === 'Approved' || secretary === 'Approved';
  var paid = payment === 'Verified' || payment === 'Not Required';
  return committee && paid ? 'Approved' : 'Pending';
}

/**
 * Side effects after the final status changed (row and payload already
 * updated by the caller, not yet saved): emails, permit cancellation,
 * supervisor notice, lift permit creation.
 */
function onFinalStatusChanged_(app, previous) {
  var row = app.row;
  var payload = app.payload;

  // An approved application that changes loses its permit.
  if (previous === 'Approved' && row.final_status !== 'Approved' && row.permit_status === 'Active') {
    row.permit_status = 'Cancelled';
    if (typeof cancelPermit_ === 'function') {
      cancelPermit_(row.app_no);
    }
  }
  if (row.final_status === 'Approved' && row.type === 'liftUsage' && typeof createPermit_ === 'function') {
    createPermit_(app);
  }
  if (row.final_status === 'Approved') {
    payload.approvedAt = nowIso_();
  }
  if (row.final_status === 'Approved' && row.type === 'vehicleSticker' && previous !== 'Approved') {
    mailStickerApproved_(row.app_no, payload.applicant.flatNo);
  }
  notifyApplicant_(app);
}

/**
 * Emails the applicant once per distinct final status. If the email could
 * not be sent (daily quota), it is retried on the next change to the application.
 */
function notifyApplicant_(app) {
  var row = app.row;
  var payload = app.payload;
  if (payload.lastNotifiedStatus !== row.final_status) {
    if (mailStatusChange_(payload.applicant.email, row.app_no, row.type, row.final_status, payload.remarks)) {
      payload.lastNotifiedStatus = row.final_status;
    }
  }
}

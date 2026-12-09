/**
 * Society issues (complaints). The committee works on a complaint in steps
 * that the resident can follow:
 *
 *   Pending -> In Progress -> Resolved          (resident confirms, with a rating)
 *                          -> Rejected          (a reason the resident sees)
 *   Resolved -> Not Resolved (resident says it is not solved) -> In Progress ...
 *
 * Every step has a note and is kept in the application (encrypted), so the
 * resident sees the whole timeline. closed_at / days_taken are set when a
 * complaint is resolved or rejected and cleared when it is re-opened.
 */

var ISSUE_STATUSES = ['Pending', 'In Progress', 'Resolved', 'Not Resolved', 'Rejected'];
var ISSUE_ACTIONS = ['update', 'resolve', 'reject', 'reopen'];
var ISSUE_OPEN_STATUSES_ = ['Pending', 'In Progress', 'Not Resolved'];

function isIssueOpen_(status) {
  return ISSUE_OPEN_STATUSES_.indexOf(status || 'Pending') >= 0;
}

function loadIssue_(appNo) {
  var app = loadApp_(appNo);
  if (!isIssueType_(app.row.type)) {
    throw new ApiError(400, 'This is not a society issue.');
  }
  return app;
}

function addIssueStep_(app, ctx, action, status, note) {
  var p = app.payload;
  p.steps = p.steps || [];
  p.steps.push({ ts: nowIso_(), role: ctx.role, action: action, status: status, note: note || '' });
}

function closeIssue_(row) {
  row.closed_at = nowIso_();
  var days = (Date.parse(row.closed_at) - Date.parse(row.created_at)) / 86400000;
  row.days_taken = String(Math.max(0, Math.floor(days)));
}

function reopenIssue_(row) {
  row.closed_at = '';
  row.days_taken = '';
}

/**
 * Committee: data { appNo, action, note }.
 *   update   adds a step (Pending / Not Resolved become In Progress)
 *   resolve  marks it Resolved (note: what was done)
 *   reject   marks it Rejected (note: the reason, shown to the resident)
 *   reopen   puts a resolved or rejected complaint back to In Progress
 */
function issueUpdate_(data, ctx) {
  var app = loadIssue_(data.appNo);
  var row = app.row;
  var before = row.issue_status || 'Pending';
  var open = isIssueOpen_(before);
  var after = before;

  if (data.action === 'update') {
    if (!open) {
      throw new ApiError(409, 'This complaint is closed. Re-open it first.');
    }
    after = 'In Progress';
  } else if (data.action === 'resolve' || data.action === 'reject') {
    if (!open) {
      throw new ApiError(409, 'This complaint is already closed.');
    }
    after = data.action === 'resolve' ? 'Resolved' : 'Rejected';
    closeIssue_(row);
  } else {
    if (open) {
      throw new ApiError(409, 'This complaint is already open.');
    }
    after = 'In Progress';
    reopenIssue_(row);
  }

  row.issue_status = after;
  if (after === 'Resolved') {
    app.payload.resolvedCount = (app.payload.resolvedCount || 0) + 1;
  }
  addIssueStep_(app, ctx, data.action, after, data.note);
  addHistory_(app, ctx, 'issue_' + data.action, after);
  saveApp_(app);
  audit_(ctx, 'issue_' + data.action, row.app_no, 'ok', { from: before, to: after });
  if (after !== before) {
    mailIssueUpdate_(app);
  }
  return detailView_(app, ctx);
}

/**
 * Resident: feedback on a resolved complaint. data { appNo, resolved, rating?, comment? }.
 * resolved=false re-opens it as "Not Resolved" and tells the committee.
 * One feedback per resolution.
 */
function issueFeedback_(data, ctx) {
  var app = loadIssue_(data.appNo);
  if (app.row.applicant_idx !== ctx.idx) {
    auditQuiet_(ctx, 'access_denied', app.row.app_no, 'denied', { action: 'issueFeedback' });
    throw new ApiError(404, 'Application not found.');
  }
  var p = app.payload;
  if (app.row.issue_status !== 'Resolved') {
    throw new ApiError(409, 'You can give feedback once the complaint is marked resolved.');
  }
  var round = p.resolvedCount || 1;
  p.feedbacks = p.feedbacks || [];
  if (p.feedbacks.some(function (f) { return f.round === round; })) {
    throw new ApiError(409, 'You have already given feedback.');
  }
  if (data.resolved && !data.rating) {
    throw new ApiError(400, 'Please choose a rating from 1 to 5 stars.');
  }
  if (!data.resolved && !data.comment) {
    throw new ApiError(400, 'Please tell the committee what is still wrong.');
  }
  var feedback = {
    round: round,
    resolved: !!data.resolved,
    rating: data.rating || null,
    comment: data.comment || '',
    at: nowIso_()
  };
  p.feedbacks.push(feedback);
  if (data.resolved) {
    addIssueStep_(app, ctx, 'feedback', 'Resolved', data.comment || '');
  } else {
    app.row.issue_status = 'Not Resolved';
    reopenIssue_(app.row);
    addIssueStep_(app, ctx, 'notResolved', 'Not Resolved', data.comment);
  }
  addHistory_(app, ctx, 'issue_feedback', data.resolved ? 'Solved, ' + data.rating + '/5' : 'Not solved');
  saveApp_(app);
  audit_(ctx, 'issue_feedback', app.row.app_no, 'ok', { resolved: feedback.resolved, rating: feedback.rating });
  if (!data.resolved) {
    mailCommitteeIssueReopened_(app, feedback);
  }
  return detailView_(app, ctx);
}

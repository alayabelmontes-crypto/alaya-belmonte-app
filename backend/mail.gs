/**
 * Emails. Every email links straight to the application in the app (sign-in
 * needed); documents are never attached or linked outside the app.
 *
 * With the detailedEmails setting on (default):
 *   - the applicant's approval email lists the approved details (the same as
 *     the receipt: only the vehicle for a sticker) and the payment received;
 *   - the chairman and secretary get every detail of a new application
 *     (applicant, mobile, email, all fields; not the documents) and the outcome.
 * With it off, emails only say the application number, type and status.
 *
 * MailApp sends from the owner account; a free account can send to about
 * 100 recipients a day. When the quota is used up, emails are skipped and
 * logged; everything is always visible in the app.
 */

var MONTHS_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function sendMail_(to, subject, body) {
  if (!to) {
    return false;
  }
  try {
    if (MailApp.getRemainingDailyQuota() < 1) {
      console.warn('Daily email quota used up; email skipped: ' + subject);
      return false;
    }
    MailApp.sendEmail({ to: to, subject: subject, body: body, name: 'Alaya Belmonte Society' });
    return true;
  } catch (err) {
    console.error('Email failed: ' + err);
    return false;
  }
}

function typeLabel_(type) {
  return FORM_CONFIG.types[type] ? FORM_CONFIG.types[type].label : type;
}

function roleLabel_(role) {
  return { chairman: 'Chairman', secretary: 'Secretary', admin: 'Admin' }[role] || '';
}

/** Link into the app: '' = home, 'stickers', or an application number (+ '/receipt'). */
function appLink_(path) {
  var base = String(getSettings_().appUrl || CONFIG.APP_URL).replace(/\/+$/, '');
  return base + (path ? '/' + path : '');
}

function applicationLink_(appNo) {
  return appLink_('applications/' + appNo);
}

function mailFooter_() {
  return '\n\nThis is an automatic message from the Alaya Belmonte society app. Please do not reply.';
}

/** "2026-12-12" -> "12 Dec 2026". */
function formatDate_(iso) {
  var m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(iso || '');
  return m ? Number(m[3]) + ' ' + MONTHS_[Number(m[2]) - 1] + ' ' + m[1] : (iso || '');
}

/** ISO timestamp -> "9 Dec 2026, 2:30 PM" in India time. */
function formatDateTime_(iso) {
  var t = Date.parse(iso || '');
  if (isNaN(t)) {
    return iso || '';
  }
  var d = new Date(t + 330 * 60 * 1000);
  var h = d.getUTCHours();
  var min = ('0' + d.getUTCMinutes()).slice(-2);
  return d.getUTCDate() + ' ' + MONTHS_[d.getUTCMonth()] + ' ' + d.getUTCFullYear() + ', ' +
    ((h % 12) || 12) + ':' + min + ' ' + (h < 12 ? 'AM' : 'PM');
}

/** 3000 -> "₹3,000" (Indian digit grouping). */
function rupees_(amount) {
  var s = String(Math.round(Number(amount) || 0));
  var last3 = s.slice(-3);
  var rest = s.slice(0, -3);
  return '₹' + (rest ? rest.replace(/\B(?=([0-9]{2})+$)/g, ',') + ',' : '') + last3;
}

/** "GJ01AB1234" -> "GJ 01 AB 1234". */
function formatVehicleNo_(value) {
  var v = String(value || '');
  var bh = /^([0-9]{2})(BH)([0-9]{4})([A-Z]{1,2})$/.exec(v);
  if (bh) {
    return bh.slice(1).join(' ');
  }
  var st = /^([A-Z]{2})([0-9]{1,2})([A-Z]{0,3})([0-9]{4})$/.exec(v);
  return st ? st.slice(1).filter(function (x) { return !!x; }).join(' ') : v;
}

function formatFieldValue_(spec, value) {
  if (value === undefined || value === null || value === '') {
    return '';
  }
  if (spec.type === 'date') {
    return formatDate_(value);
  }
  if (spec.type === 'vehicleNo') {
    return formatVehicleNo_(value);
  }
  return String(value);
}

/** "Label: value" lines for the given field keys (all fields when keys is null). Empty values are left out. */
function fieldLines_(type, fields, keys) {
  var specs = formType_(type).fields;
  var wanted = keys ? keys : specs.map(function (s) { return s.key; });
  var lines = [];
  wanted.forEach(function (key) {
    var spec = specs.filter(function (s) { return s.key === key; })[0];
    var text = spec ? formatFieldValue_(spec, (fields || {})[key]) : '';
    if (text) {
      var label = spec.label.replace(/\s*\(optional\)$/i, '');
      lines.push(label + ': ' + (text.indexOf('\n') >= 0 ? '\n  ' + text.replace(/\n/g, '\n  ') : text));
    }
  });
  return lines;
}

function paymentLine_(app) {
  var pay = app.payload.payment;
  if (!pay) {
    return '';
  }
  var label = formType_(app.row.type).paymentLabel || 'Payment';
  return label + ' received: ' + rupees_(pay.amount) + ' (' + pay.mode + (pay.reference ? ', ref ' + pay.reference : '') +
    ', ' + formatDateTime_(pay.receivedAt) + ')';
}

/* ------------------------------------------------------------------ */
/* Applicant                                                           */
/* ------------------------------------------------------------------ */

/**
 * Applicant: final status changed. Approved: the approved details (as on the
 * receipt) and a link to the receipt. Rejected: the committee's remarks.
 */
function mailStatusChange_(app) {
  var row = app.row;
  var p = app.payload;
  var status = row.final_status;
  var detailed = getSettings_().detailedEmails;
  var subject = 'Alaya Belmonte: application ' + row.app_no + ' is ' + status;
  var lines = [];
  if (status === 'Approved') {
    lines.push('Good news! Your ' + typeLabel_(row.type) + ' application ' + row.app_no + ' is approved.');
  } else if (status === 'Rejected') {
    lines.push('Your ' + typeLabel_(row.type) + ' application ' + row.app_no + ' was not approved.');
  } else {
    lines.push('Your ' + typeLabel_(row.type) + ' application ' + row.app_no + ' is now: ' + status + '.');
  }

  var receipt = formType_(row.type).receipt;
  if (detailed && status === 'Approved' && receipt) {
    lines.push('');
    lines.push('Flat: ' + p.applicant.flatNo);
    fieldLines_(row.type, p.fields, receipt.fields).forEach(function (l) { lines.push(l); });
    var payLine = paymentLine_(app);
    if (payLine) {
      lines.push(payLine);
    }
    if (p.decidedByRole) {
      lines.push('Approved by: ' + roleLabel_(p.decidedByRole));
    }
  }
  if (p.remarks && (status === 'Approved' || status === 'Rejected')) {
    lines.push('');
    lines.push('Remarks from the committee:');
    lines.push(p.remarks);
  }
  if (status === 'Approved' && receipt) {
    lines.push('');
    if (row.type === 'liftUsage') {
      lines.push('Your lift permit with QR code (show it to the security guard on the shifting day; you can download or print it):');
    } else {
      lines.push('Your approval receipt (you can download or print it):');
    }
    lines.push(applicationLink_(row.app_no) + '/receipt');
  }
  lines.push('');
  lines.push('Open the application in the app:');
  lines.push(applicationLink_(row.app_no));
  return sendMail_(p.applicant.email, subject, lines.join('\n') + mailFooter_());
}

/* ------------------------------------------------------------------ */
/* Committee                                                           */
/* ------------------------------------------------------------------ */

/** Emails of approved users with a role; falls back to the admins if nobody has it yet. */
function emailsForRole_(role) {
  var users = listUsers_().filter(function (u) { return !u.tampered && u.status === 'approved'; });
  var withRole = users.filter(function (u) { return u.role === role; });
  if (withRole.length === 0) {
    withRole = users.filter(function (u) { return u.role === 'admin'; });
  }
  return withRole.map(function (u) { return u.profile.email; }).filter(function (e) { return !!e; });
}

/** Chairman and secretary (admins when neither exists), without duplicates. */
function committeeEmails_() {
  var seen = {};
  return emailsForRole_('chairman').concat(emailsForRole_('secretary')).filter(function (e) {
    var k = e.toLowerCase();
    if (seen[k]) {
      return false;
    }
    seen[k] = true;
    return true;
  });
}

/** All details of an application, for the chairman and secretary. */
function committeeDetailLines_(app, filesCount) {
  var row = app.row;
  var p = app.payload;
  var lines = [
    'Application: ' + row.app_no + ' - ' + typeLabel_(row.type),
    'Submitted: ' + formatDateTime_(row.created_at),
    '',
    'Applicant: ' + p.applicant.name,
    'Flat: ' + p.applicant.flatNo,
    'Mobile: ' + p.applicant.mobile,
    'Email: ' + p.applicant.email,
    ''
  ];
  fieldLines_(row.type, p.fields, null).forEach(function (l) { lines.push(l); });
  if (typeof filesCount === 'number' && filesCount > 0) {
    lines.push('Documents: ' + filesCount + ' (open the app to see them; documents are never sent by email)');
  }
  return lines;
}

/** Chairman and secretary: a new application was submitted. */
function mailCommitteeNewApplication_(app, filesCount) {
  var row = app.row;
  var to = committeeEmails_().join(',');
  var subject = 'Alaya Belmonte: new ' + typeLabel_(row.type) + ' application ' + row.app_no +
    ' (flat ' + app.payload.applicant.flatNo + ')';
  var issue = isIssueType_(row.type);
  if (issue) {
    subject = 'Alaya Belmonte: new complaint ' + row.app_no + ' (flat ' + app.payload.applicant.flatNo + ')';
  }
  var lines;
  if (getSettings_().detailedEmails) {
    lines = [issue ? 'A resident reported a problem.' : 'A new application needs a decision.', ''].concat(committeeDetailLines_(app, filesCount));
    if (row.payment_status === 'Pending') {
      var due = paymentAmountDue_(row.type);
      var label = formType_(row.type).paymentLabel || 'Payment';
      lines.push('');
      lines.push(label + ' to collect: ' + (due ? rupees_(due) : 'amount as decided by the committee') +
        '. Enter the amount received when you approve.');
    }
  } else {
    lines = ['A new ' + typeLabel_(row.type) + ' application ' + row.app_no + ' needs a decision.'];
  }
  if (row.final_status === 'Pending') {
    lines.push('');
    lines.push(getSettings_().approvalRule === 'BOTH'
      ? 'The chairman and the secretary both need to approve.'
      : 'One approval, from the chairman or the secretary, is enough.');
  }
  lines.push('');
  lines.push(issue ? 'Add action steps, resolve or reject it in the app:' : 'Approve or reject in the app:');
  lines.push(applicationLink_(row.app_no));
  return sendMail_(to, subject, lines.join('\n') + mailFooter_());
}

/** Chairman and secretary: an application was approved or rejected. */
function mailCommitteeDecision_(app) {
  var row = app.row;
  var p = app.payload;
  var to = committeeEmails_().join(',');
  var by = roleLabel_(p.decidedByRole);
  var subject = 'Alaya Belmonte: ' + row.app_no + ' ' + row.final_status.toLowerCase() + (by ? ' by the ' + by.toLowerCase() : '');
  var lines = [typeLabel_(row.type) + ' application ' + row.app_no + ' is ' + row.final_status +
    (by ? ' (decided by the ' + by.toLowerCase() + ')' : '') + '.'];
  if (getSettings_().detailedEmails) {
    lines.push('');
    committeeDetailLines_(app, null).forEach(function (l) { lines.push(l); });
    var payLine = paymentLine_(app);
    if (payLine) {
      lines.push(payLine);
    }
    if (p.remarks) {
      lines.push('');
      lines.push('Remarks: ' + p.remarks);
    }
  }
  lines.push('');
  lines.push('Open in the app:');
  lines.push(applicationLink_(row.app_no));
  return sendMail_(to, subject, lines.join('\n') + mailFooter_());
}

/* ------------------------------------------------------------------ */
/* Complaints                                                          */
/* ------------------------------------------------------------------ */

var ISSUE_STATUS_TEXT_ = {
  'In Progress': 'The committee is working on it.',
  Resolved: 'The committee has marked it as resolved.',
  Rejected: 'The committee could not take it up.',
  'Not Resolved': 'It is open again.'
};

/** Resident: their complaint changed status. Includes the committee's note (and the reason for a rejection). */
function mailIssueUpdate_(app) {
  var row = app.row;
  var p = app.payload;
  var status = row.issue_status;
  var step = (p.steps || [])[(p.steps || []).length - 1] || {};
  var lines = ['Your complaint ' + row.app_no + ' is now: ' + status + '. ' + (ISSUE_STATUS_TEXT_[status] || '')];
  if (step.note) {
    lines.push('');
    lines.push((status === 'Rejected' ? 'Reason' : 'Note from the committee') + ':');
    lines.push(step.note);
  }
  if (status === 'Resolved') {
    lines.push('');
    lines.push('Is the problem solved? Please tell us in the app (one tap), so we can close it or look again:');
  } else {
    lines.push('');
    lines.push('Follow every step in the app:');
  }
  lines.push(applicationLink_(row.app_no));
  return sendMail_(p.applicant.email, 'Alaya Belmonte: complaint ' + row.app_no + ' - ' + status, lines.join('\n') + mailFooter_());
}

/** Chairman and secretary: the resident says a resolved complaint is not solved. */
function mailCommitteeIssueReopened_(app, feedback) {
  var row = app.row;
  var p = app.payload;
  var lines = ['The resident says complaint ' + row.app_no + ' (flat ' + p.applicant.flatNo + ') is NOT solved. It is open again.'];
  if (getSettings_().detailedEmails && feedback.comment) {
    lines.push('');
    lines.push('Resident\'s comment:');
    lines.push(feedback.comment);
  }
  lines.push('');
  lines.push('Open it in the app:');
  lines.push(applicationLink_(row.app_no));
  return sendMail_(committeeEmails_().join(','), 'Alaya Belmonte: complaint ' + row.app_no + ' not solved', lines.join('\n') + mailFooter_());
}

/* ------------------------------------------------------------------ */
/* Supervisor                                                          */
/* ------------------------------------------------------------------ */

/** Supervisor: a vehicle sticker was approved. Flat and vehicle details only. */
function mailStickerApproved_(app) {
  var row = app.row;
  var f = app.payload.fields || {};
  var to = emailsForRole_('supervisor').join(',');
  var lines = ['Vehicle sticker application ' + row.app_no + ' (flat ' + app.payload.applicant.flatNo + ') is approved.'];
  if (getSettings_().detailedEmails) {
    lines.push('');
    fieldLines_(row.type, f, ['vehicleType', 'vehicleNumber', 'makeModel', 'colour']).forEach(function (l) { lines.push(l); });
  }
  lines.push('');
  lines.push('Please issue the sticker and mark it Issued in the app:');
  lines.push(appLink_('stickers'));
  return sendMail_(to, 'Alaya Belmonte: sticker to issue - ' + row.app_no, lines.join('\n') + mailFooter_());
}

/* ------------------------------------------------------------------ */
/* Maintenance dues                                                    */
/* ------------------------------------------------------------------ */

/** Emails of the approved residents linked to a flat. */
function residentEmailsForFlat_(flatNo) {
  return listUsers_().filter(function (u) {
    return !u.tampered && u.status === 'approved' && u.profile.flatNo === flatNo;
  }).map(function (u) { return u.profile.email; }).filter(function (e) { return !!e; });
}

/** Residents of the flat: a maintenance payment was recorded, with a link to the receipt. */
function mailDuesReceipt_(payment) {
  var to = residentEmailsForFlat_(payment.flatNo).join(',');
  var lines = ['A maintenance payment for flat ' + payment.flatNo + ' was received. Thank you.'];
  if (getSettings_().detailedEmails) {
    lines.push('');
    lines.push('Receipt: ' + payment.paymentId);
    lines.push('Year: ' + payment.fy);
    lines.push('For: ' + formatMonthList_(payment.months));
    lines.push('Amount: ' + rupees_(payment.amount) + ' (' + payment.mode + (payment.reference ? ', ref ' + payment.reference : '') + ')');
    lines.push('Received on: ' + formatDate_(payment.receivedOn));
  }
  lines.push('');
  lines.push('Your receipt (download or print):');
  lines.push(appLink_('dues/receipt/' + payment.paymentId));
  lines.push('');
  lines.push('Your maintenance for the year:');
  lines.push(appLink_('my-dues'));
  return sendMail_(to, 'Alaya Belmonte: maintenance receipt ' + payment.paymentId + ' (flat ' + payment.flatNo + ')', lines.join('\n') + mailFooter_());
}

/** Chairman and secretary: a resident reported a maintenance payment to confirm. */
function mailCommitteeDuesSubmitted_(payment) {
  var lines = ['Flat ' + payment.flatNo + ' reported a maintenance payment (' + payment.mode + '). Please check it in the bank / UPI app or the cash book, and approve or reject it.'];
  if (getSettings_().detailedEmails) {
    lines.push('');
    lines.push('Payment: ' + payment.paymentId);
    lines.push('Year: ' + payment.fy);
    lines.push('For: ' + formatMonthList_(payment.months));
    lines.push('Amount: ' + rupees_(payment.amount) + ' (' + payment.mode + (payment.reference ? ', ref ' + payment.reference : '') + ')');
    lines.push('Paid on: ' + formatDate_(payment.receivedOn));
    lines.push('Screenshot: ' + (payment.proofFileId ? 'yes (open it in the app)' : 'no'));
  }
  if (payment.occupancyUnconfirmed) {
    lines.push('');
    lines.push('The resident says they are the ' + payment.occupancy.toLowerCase() + '. Approving the payment also confirms this.');
  }
  lines.push('');
  lines.push('Open this payment to approve or reject it:');
  lines.push(appLink_('dues?review=' + payment.paymentId));
  return sendMail_(committeeEmails_().join(','), 'Alaya Belmonte: maintenance payment to confirm (flat ' + payment.flatNo + ')', lines.join('\n') + mailFooter_());
}

/** Chairman and secretary: a resident said whether they own or rent their flat. */
function mailCommitteeOccupancy_(flatNo, name, occupancy) {
  var lines = [
    (name && getSettings_().detailedEmails ? name : 'A resident') + ' of flat ' + flatNo + ' says they are the ' + occupancy.toLowerCase() + '. This sets their maintenance rate.',
    '',
    'Open the app to confirm or correct it:',
    appLink_('dues?review=occupancy')
  ];
  return sendMail_(committeeEmails_().join(','), 'Alaya Belmonte: owner or tenant to confirm (flat ' + flatNo + ')', lines.join('\n') + mailFooter_());
}

/** Residents of the flat: their reported payment was not accepted. */
function mailDuesRejected_(payment) {
  var to = residentEmailsForFlat_(payment.flatNo).join(',');
  var lines = [
    'The maintenance payment ' + payment.paymentId + ' for flat ' + payment.flatNo + ' (' + rupees_(payment.amount) + ') could not be confirmed.',
    '',
    'Reason: ' + payment.rejectReason,
    '',
    'Please check the details and report it again, or contact the society office:',
    appLink_('my-dues')
  ];
  return sendMail_(to, 'Alaya Belmonte: maintenance payment ' + payment.paymentId + ' not confirmed', lines.join('\n') + mailFooter_());
}

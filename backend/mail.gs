/**
 * Emails. They contain NO personal data: only the application number, type,
 * status (and flat number for the supervisor) and a link to the app.
 * MailApp sends from the owner account; a free account can send to about
 * 100 recipients a day. When the quota is used up, emails are skipped and
 * logged; the status is always visible in the app.
 */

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

function mailFooter_() {
  return '\n\nOpen the app to see the details:\n' + getSettings_().appUrl +
    '\n\nThis is an automatic message from the Alaya Belmonte society app. Please do not reply.';
}

/**
 * Applicant: final status changed. Includes the committee's remarks (written
 * by the committee, not personal data of the applicant).
 */
function mailStatusChange_(email, appNo, type, status, remarks) {
  var subject = 'Alaya Belmonte: application ' + appNo + ' is ' + status;
  var body = 'Your ' + typeLabel_(type) + ' application ' + appNo + ' is now: ' + status + '.';
  if (remarks && (status === 'Approved' || status === 'Rejected')) {
    body += '\n\nRemarks from the committee:\n' + remarks;
  }
  if (status === 'Approved' && type === 'liftUsage') {
    body += '\n\nOpen the app to see and print your lift permit.';
  }
  return sendMail_(email, subject, body + mailFooter_());
}

/** Emails of approved users with a role; falls back to the admins if nobody has it yet. */
function emailsForRole_(role) {
  var users = listUsers_().filter(function (u) { return !u.tampered && u.status === 'approved'; });
  var withRole = users.filter(function (u) { return u.role === role; });
  if (withRole.length === 0) {
    withRole = users.filter(function (u) { return u.role === 'admin'; });
  }
  return withRole.map(function (u) { return u.profile.email; }).filter(function (e) { return !!e; });
}

/** Supervisor: a vehicle sticker was approved. Only app no and flat no. */
function mailStickerApproved_(appNo, flatNo) {
  var to = emailsForRole_('supervisor').join(',');
  var body = 'Vehicle sticker application ' + appNo + ' (flat ' + flatNo + ') is approved.\n' +
    'Please issue the sticker and mark it Issued in the app (Stickers screen).' + mailFooter_();
  return sendMail_(to, 'Alaya Belmonte: sticker to issue - ' + appNo, body);
}

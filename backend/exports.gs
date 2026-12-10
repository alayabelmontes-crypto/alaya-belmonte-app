/**
 * Exports.
 *
 *  - exportApplications (chairman, secretary, admin): every detail of the
 *    applications matching the list filters, page by page, for the app to
 *    write an Excel file. The committee already sees these details in the app.
 *  - exportDues (chairman, secretary, admin): every maintenance payment of a
 *    year, with how it was paid, notes and void entries.
 *  - adminExport (admin only): a full backup in parts (summary, users,
 *    applications, dues, audit log, document bytes) that the app packs into
 *    a ZIP. The backup holds decrypted personal data: it is written to the
 *    audit log and the admin is warned to keep the file safe.
 *
 * Everything is paged so that no call comes near Apps Script's 6-minute limit.
 */

var EXPORT_PAGE_SIZE_ = 100;
/** Document bytes per adminExport 'files' call (before base64). */
var EXPORT_FILE_BATCH_BYTES_ = 3 * 1024 * 1024;
var EXPORT_PARTS_ = ['summary', 'users', 'applications', 'dues', 'audit', 'files'];
var FILE_ID_LIST_PATTERN_ = /^[0-9a-f]{32}(,[0-9a-f]{32}){0,49}$/;

function pageOf_(list, page) {
  var p = page || 1;
  return { slice: list.slice((p - 1) * EXPORT_PAGE_SIZE_, p * EXPORT_PAGE_SIZE_), page: p, pageSize: EXPORT_PAGE_SIZE_, total: list.length };
}

/** Files of every application, read once: { appNo: [file, ...] }. */
function filesByApp_() {
  var out = {};
  readTable_('Files').forEach(function (r) {
    if (!r.app_no) {
      return;
    }
    try {
      (out[r.app_no] = out[r.app_no] || []).push(fileFromRow_(r));
    } catch (err) {
      if (!(err instanceof TamperError)) {
        throw err;
      }
      console.error(err.message);
    }
  });
  return out;
}

/** Everything about one application, as plain data. */
function exportAppView_(app, files) {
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
    closedAt: r.closed_at,
    daysTaken: r.days_taken,
    applicant: { name: p.applicant.name, email: p.applicant.email, mobile: p.applicant.mobile, flatNo: p.applicant.flatNo },
    fields: p.fields || {},
    remarks: p.remarks || '',
    supervisorRemarks: p.supervisorRemarks || '',
    payment: p.payment || null,
    approvedAt: r.final_status === 'Approved' ? (p.approvedAt || '') : '',
    decidedByRole: p.decidedByRole || '',
    steps: p.steps || [],
    feedbacks: p.feedbacks || [],
    history: p.history || [],
    legacy: p.legacy || null,
    files: (files || []).map(function (f) {
      return { fileId: f.id, field: f.fieldKey, name: f.name, mimeType: f.mimeType, sizeBytes: f.sizeBytes, deleted: f.deleted };
    })
  };
}

function exportAppPage_(rows, page) {
  var pg = pageOf_(rows, page);
  var files = filesByApp_();
  var items = [];
  pg.slice.forEach(function (r) {
    try {
      items.push(exportAppView_(appFromRow_(r), files[r.app_no]));
    } catch (err) {
      if (!(err instanceof TamperError)) {
        throw err;
      }
      console.error(err.message);
      items.push({ appNo: r.app_no, type: r.type, createdAt: r.created_at, tampered: true });
    }
  });
  return { items: items, total: pg.total, page: pg.page, pageSize: pg.pageSize };
}

/** data: list filters + page. */
function exportApplications_(data, ctx) {
  var out = exportAppPage_(appRowsMatching_(data), data.page);
  if (out.page === 1) {
    audit_(ctx, 'export_applications', '', 'ok', {
      total: out.total, type: data.type || '', status: data.status || '', from: data.from || '', to: data.to || '', flat: data.flatNo ? 'yes' : ''
    });
  }
  return out;
}

/** Every payment of one year (voids included), with details. data { fy? }. */
function exportDues_(data, ctx) {
  var fy = data.fy || currentFy_();
  var read = duesRows_(fy, null);
  var payments = read.rows.map(function (r) { return duesPaymentView_(r, true); });
  payments.sort(function (a, b) { return a.paymentId.localeCompare(b.paymentId); });
  audit_(ctx, 'export_dues', '', 'ok', { fy: fy, payments: payments.length });
  return { fy: fy, year: duesYear_(fy), payments: payments, tampered: read.tampered };
}

/* ------------------------------------------------------------------ */
/* Admin backup                                                        */
/* ------------------------------------------------------------------ */

/** data { part, page?, fileIds? ("id,id,...") }. */
function adminExport_(data, ctx) {
  switch (data.part) {
    case 'summary':
      return backupSummary_(ctx);
    case 'users':
      return backupUsers_(data.page);
    case 'applications':
      return exportAppPage_(readTable_('Applications').sort(function (a, b) { return a.app_no.localeCompare(b.app_no); }), data.page);
    case 'dues':
      return backupDues_(data.page);
    case 'audit':
      return backupAudit_(data.page);
    case 'files':
      return backupFiles_(data.fileIds, ctx);
    default:
      throw new ApiError(400, 'Unknown export part.');
  }
}

function backupSummary_(ctx) {
  var files = readTable_('Files').filter(function (r) { return r.app_no && r.deleted !== 'true'; });
  var summary = {
    generatedAt: nowIso_(),
    society: FORM_CONFIG.society.name,
    pageSize: EXPORT_PAGE_SIZE_,
    counts: {
      users: readTable_('Users').length,
      applications: readTable_('Applications').length,
      dues: readTable_('Dues').length,
      audit: readTable_('AuditLog').length,
      files: files.length
    },
    fileBytes: files.reduce(function (n, r) { return n + (Number(r.size_bytes) || 0); }, 0),
    settings: getSettings_()
  };
  audit_(ctx, 'admin_export', '', 'ok', { counts: summary.counts });
  return summary;
}

function backupUsers_(page) {
  var pg = pageOf_(listUsers_(), page);
  return {
    items: pg.slice.map(function (u) {
      if (u.tampered) {
        return { tampered: true, row: u._row };
      }
      var p = u.profile || {};
      return {
        email: p.email || '', name: p.name || '', mobile: p.mobile || '', flatNo: p.flatNo || '',
        requestedFlatNo: p.requestedFlatNo || '', role: u.role, status: u.status, createdAt: u.createdAt
      };
    }),
    total: pg.total, page: pg.page, pageSize: pg.pageSize
  };
}

function backupDues_(page) {
  var pg = pageOf_(readTable_('Dues'), page);
  return {
    items: pg.slice.map(function (r) {
      if (!verifyRowMac_('Dues', r)) {
        return { paymentId: r.payment_id, tampered: true };
      }
      try {
        return duesPaymentView_(r, true);
      } catch (err) {
        return { paymentId: r.payment_id, tampered: true };
      }
    }),
    total: pg.total, page: pg.page, pageSize: pg.pageSize
  };
}

function backupAudit_(page) {
  var emails = {};
  listUsers_().forEach(function (u) {
    if (!u.tampered) {
      emails[u.idx] = (u.profile && u.profile.email) || '';
    }
  });
  var pg = pageOf_(readTable_('AuditLog'), page);
  return {
    items: pg.slice.map(function (r) {
      var details = null;
      if (r.enc_details) {
        try {
          details = decryptJson(r.enc_details);
        } catch (err) {
          details = { error: 'could not be decrypted' };
        }
      }
      return { ts: r.ts, actor: emails[r.actor_idx] || (r.actor_idx ? 'unknown user' : ''), role: r.role, action: r.action, appNo: r.app_no, result: r.result, details: details };
    }),
    total: pg.total, page: pg.page, pageSize: pg.pageSize
  };
}

/**
 * Document bytes, decrypted and checked, up to about 3 MB per call; the ids
 * not reached are returned in `remaining` for the next call.
 */
function backupFiles_(fileIds, ctx) {
  if (!FILE_ID_LIST_PATTERN_.test(fileIds || '')) {
    throw new ApiError(400, 'fileIds must be a comma-separated list of up to 50 document ids.');
  }
  var ids = fileIds.split(',');
  var out = [];
  var bytesSoFar = 0;
  var i = 0;
  for (; i < ids.length; i++) {
    if (out.length && bytesSoFar >= EXPORT_FILE_BATCH_BYTES_) {
      break;
    }
    var file = findFile_(ids[i]);
    if (!file || file.deleted || !file.row.app_no) {
      out.push({ fileId: ids[i], error: 'not available' });
      continue;
    }
    try {
      var cipher = DriveApp.getFileById(file.row.drive_file_id).getBlob().getDataAsString();
      var bytes = decryptBytes_(cipher);
      if (sha256Hex_(bytes) !== file.row.sha256) {
        throw new TamperError('checksum');
      }
      bytesSoFar += bytes.length;
      out.push({ fileId: file.id, appNo: file.row.app_no, field: file.fieldKey, name: file.name, mimeType: file.mimeType, dataBase64: Utilities.base64Encode(bytes) });
    } catch (err) {
      console.error('Backup of file ' + ids[i] + ' failed: ' + err.message);
      out.push({ fileId: ids[i], appNo: file.row.app_no, name: file.name, error: 'failed its integrity check' });
    }
  }
  audit_(ctx, 'admin_export_files', '', 'ok', { count: i });
  return { files: out, remaining: ids.slice(i) };
}

/**
 * Encrypted documents. Files can only be opened through the app.
 *
 *  1. uploadFile: the app sends base64 (photos already compressed to about
 *     300 KB; PDFs up to 2 MB). The server checks the type, the real file
 *     signature (magic bytes) and the size, ENCRYPTS the bytes (AES + MAC,
 *     same as the Sheet) and saves them in the private Drive folder as
 *     <random id>.bin. The file is "staged" to the uploader until
 *     submitApplication attaches it.
 *  2. getFileToken: checks role and ownership, returns a one-time token
 *     valid for 2 minutes (HMAC-signed, nonce kept in CacheService).
 *  3. downloadFile: spends the token, decrypts, returns base64 + MIME type.
 *     Every download is written to the audit log.
 *
 * No Drive sharing is ever changed; Drive never sees the plain file or its name.
 */

var MIME_BY_KIND_ = {
  image: ['image/jpeg', 'image/png', 'image/webp'],
  pdf: ['application/pdf']
};
var FILE_TOKEN_TTL_MS_ = 2 * 60 * 1000;
var MAX_STAGED_PER_USER_ = 9;
var STAGED_MAX_AGE_MS_ = 24 * 60 * 60 * 1000;
var FILE_ID_PATTERN = /^[0-9a-f]{32}$/;

/* ------------------------------------------------------------------ */
/* Checks                                                              */
/* ------------------------------------------------------------------ */

function u8_(bytes, i) {
  return bytes[i] & 0xff;
}

/** True if the bytes really are the claimed type. */
function magicBytesMatch_(bytes, mimeType) {
  function starts(sig, offset) {
    for (var i = 0; i < sig.length; i++) {
      if (u8_(bytes, (offset || 0) + i) !== sig[i]) {
        return false;
      }
    }
    return true;
  }
  if (bytes.length < 12) {
    return false;
  }
  switch (mimeType) {
    case 'image/jpeg': return starts([0xff, 0xd8, 0xff]);
    case 'image/png': return starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case 'image/webp': return starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8);
    case 'application/pdf': return starts([0x25, 0x50, 0x44, 0x46, 0x2d]);
    default: return false;
  }
}

function fileFieldSpec_(type, fieldKey) {
  var spec = (formType_(type).files || []).filter(function (f) { return f.key === fieldKey; })[0];
  if (!spec) {
    throw new ApiError(400, 'This application does not take that document.');
  }
  return spec;
}

function maxBytesFor_(mimeType) {
  var settings = getSettings_();
  if (mimeType === 'application/pdf') {
    return Math.min(FORM_CONFIG.limits.pdfMaxMb, settings.maxUploadMb) * 1024 * 1024;
  }
  return FORM_CONFIG.limits.imageMaxKb * 1024;
}

function sha256Hex_(bytes) {
  return bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, bytes));
}

function newFileId_() {
  return bytesToHex_(randomBytes_(16));
}

/* ------------------------------------------------------------------ */
/* Files rows                                                          */
/* ------------------------------------------------------------------ */

/**
 * Files rows have no row_mac column; instead the encrypted meta
 * ({ name, field, type, appNo, owner }) repeats the values that matter, and
 * every read checks them against the plain columns. A hand-edited row is refused.
 */
function fileFromRow_(row) {
  var meta;
  try {
    meta = decryptJson(row.enc_original_name);
  } catch (err) {
    throw new TamperError('Files row ' + row._row + ' failed to decrypt');
  }
  if (meta.appNo !== row.app_no || meta.owner !== row.uploaded_by_idx || meta.drive !== row.drive_file_id) {
    throw new TamperError('Files row ' + row._row + ' failed its integrity check');
  }
  return {
    row: row,
    meta: meta,
    id: row.file_id,
    fieldKey: meta.field,
    name: meta.name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes) || 0,
    deleted: row.deleted === 'true'
  };
}

function saveFileRow_(file) {
  file.row.enc_original_name = encryptJson(file.meta);
  file.row.key_version = currentKeyVersion_();
  var written = writeRow_('Files', file.row);
  file.row._row = written._row;
  return file;
}

function filesForApp_(appNo) {
  var out = [];
  readTable_('Files').forEach(function (r) {
    if (r.app_no !== appNo) {
      return;
    }
    try {
      out.push(fileFromRow_(r));
    } catch (err) {
      if (!(err instanceof TamperError)) {
        throw err;
      }
      console.error(err.message);
    }
  });
  return out;
}

function findFile_(fileId) {
  if (!FILE_ID_PATTERN.test(fileId || '')) {
    return null;
  }
  var row = findRow_('Files', 'file_id', fileId);
  return row ? fileFromRow_(row) : null;
}

function folder_() {
  return DriveApp.getFolderById(requireProp_(CONFIG.PROP.FOLDER_ID));
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

/** data: { type, fieldKey, mimeType, fileName, dataBase64 } -> { fileId, sizeBytes } */
function uploadFile_(data, ctx) {
  var spec = fileFieldSpec_(data.type, data.fieldKey);
  var allowed = [];
  spec.accept.forEach(function (kind) { allowed = allowed.concat(MIME_BY_KIND_[kind] || []); });
  return stageUpload_(data, ctx, allowed, data.type, data.fieldKey);
}

/**
 * Checks, encrypts and stores an upload, staged to the uploader until it is
 * attached (to an application, or to a maintenance payment for type 'dues').
 */
function stageUpload_(data, ctx, allowed, type, fieldKey) {
  // Residents upload for their flat; the office (chairman, secretary, admin) may have none.
  if (ctx.role === 'resident' && !ctx.user.profile.flatNo) {
    throw new ApiError(409, 'Your account is not linked to a flat yet. Please contact the society admin.');
  }
  if (allowed.indexOf(data.mimeType) < 0) {
    throw new ApiError(400, allowed.indexOf('application/pdf') >= 0
      ? 'Only photos (JPEG, PNG, WebP) or PDF files are allowed.'
      : 'Only photos (JPEG, PNG, WebP) are allowed.');
  }
  var bytes;
  try {
    bytes = Utilities.base64Decode(data.dataBase64);
  } catch (err) {
    throw new ApiError(400, 'The file could not be read.');
  }
  if (bytes.length > maxBytesFor_(data.mimeType)) {
    throw new ApiError(413, data.mimeType === 'application/pdf'
      ? 'The PDF is too large (maximum ' + Math.min(FORM_CONFIG.limits.pdfMaxMb, getSettings_().maxUploadMb) + ' MB).'
      : 'The photo is too large.');
  }
  if (!magicBytesMatch_(bytes, data.mimeType)) {
    throw new ApiError(400, 'The file is not a valid ' + (data.mimeType === 'application/pdf' ? 'PDF' : 'photo') + '.');
  }

  // Encrypt and store outside the lock (slow for a 2 MB PDF); only the row write is locked.
  var fileId = newFileId_();
  var blob = Utilities.newBlob(encryptBytes_(bytes), 'application/octet-stream', fileId + '.bin');
  var driveFile = folder_().createFile(blob);
  var file = {
    row: {
      file_id: fileId,
      app_no: '',
      drive_file_id: driveFile.getId(),
      mime_type: data.mimeType,
      size_bytes: String(bytes.length),
      sha256: sha256Hex_(bytes),
      uploaded_by_idx: ctx.idx,
      created_at: nowIso_(),
      deleted: 'false'
    },
    meta: {
      name: data.fileName || 'document',
      field: fieldKey,
      type: type,
      appNo: '',
      owner: ctx.idx,
      drive: driveFile.getId()
    }
  };
  withLock_(function () {
    var staged = readTable_('Files').filter(function (r) {
      return r.uploaded_by_idx === ctx.idx && !r.app_no && r.deleted !== 'true';
    });
    if (staged.length >= MAX_STAGED_PER_USER_) {
      driveFile.setTrashed(true);
      throw new ApiError(429, 'Too many unsent documents. Submit your application or payment, or try again tomorrow.');
    }
    saveFileRow_(file);
    ensureRetentionTrigger_();
  });
  return { fileId: fileId, sizeBytes: bytes.length };
}

/**
 * Checks the files named in a submission: each must be staged by this user
 * for this type and field, within the per-field and per-application limits,
 * and every required document must be there. Returns the file objects.
 */
function checkStagedFiles_(type, filesByField, ctx) {
  var specs = formType_(type).files || [];
  var byKey = {};
  specs.forEach(function (s) { byKey[s.key] = s; });
  Object.keys(filesByField).forEach(function (key) {
    if (!byKey[key] || !Array.isArray(filesByField[key])) {
      throw new ApiError(400, 'Unexpected document: ' + key);
    }
  });
  var out = [];
  var seen = {};
  specs.forEach(function (s) {
    var ids = filesByField[s.key] || [];
    if (s.required && ids.length === 0) {
      throw new ApiError(400, s.label + ' is required.');
    }
    if (ids.length > s.max) {
      throw new ApiError(400, 'Too many files for ' + s.label + ' (maximum ' + s.max + ').');
    }
    ids.forEach(function (id) {
      if (typeof id !== 'string' || seen[id]) {
        throw new ApiError(400, 'Bad request.');
      }
      seen[id] = true;
      var f = findFile_(id);
      if (!f || f.deleted || f.row.app_no || f.row.uploaded_by_idx !== ctx.idx ||
        f.meta.type !== type || f.meta.field !== s.key) {
        throw new ApiError(400, 'A document was not found. Please add it again.');
      }
      out.push(f);
    });
  });
  if (out.length > FORM_CONFIG.limits.filesPerApplication) {
    throw new ApiError(400, 'At most ' + FORM_CONFIG.limits.filesPerApplication + ' files per application.');
  }
  return out;
}

function attachFiles_(files, appNo) {
  files.forEach(function (f) {
    f.row.app_no = appNo;
    f.meta.appNo = appNo;
    saveFileRow_(f);
  });
}

/**
 * Who may open a file: the applicant, or chairman/secretary/admin. Supervisor
 * and security never. A payment screenshot: the committee, or residents of that flat.
 */
function assertCanOpenFile_(file, ctx) {
  if (!file || file.deleted) {
    throw new ApiError(404, 'Document not found.');
  }
  if (!file.row.app_no) {
    if (file.row.uploaded_by_idx !== ctx.idx) {
      throw new ApiError(404, 'Document not found.');
    }
    return;
  }
  if (DUES_ID_PATTERN.test(file.row.app_no)) {
    var payment = findRow_('Dues', 'payment_id', file.row.app_no);
    var committee = ['chairman', 'secretary', 'admin'].indexOf(ctx.role) >= 0;
    if (!payment || !(committee || (ctx.role === 'resident' && payment.flat_no === ctx.user.profile.flatNo))) {
      throw new ApiError(404, 'Document not found.');
    }
    return;
  }
  assertCanView_(loadApp_(file.row.app_no), ctx);
}

function signFileToken_(body) {
  return base64UrlEncode_(hmacBytes_('file|' + body, CONFIG.KEYS.FILE_TOKEN));
}

function getFileToken_(data, ctx) {
  var file = findFile_(data.fileId);
  assertCanOpenFile_(file, ctx);
  var nonce = bytesToHex_(randomBytes_(16));
  var body = base64UrlEncode_(utf8Bytes_(JSON.stringify({
    f: file.id, u: ctx.idx, e: Date.now() + FILE_TOKEN_TTL_MS_, n: nonce
  })));
  CacheService.getScriptCache().put('ft:' + nonce, '1', Math.ceil(FILE_TOKEN_TTL_MS_ / 1000) + 10);
  return { token: body + '.' + signFileToken_(body), expiresInSec: FILE_TOKEN_TTL_MS_ / 1000 };
}

function readFileToken_(token, ctx) {
  var parts = String(token).split('.');
  if (parts.length !== 2 || !constantTimeEquals_(signFileToken_(parts[0]), parts[1])) {
    throw new ApiError(403, 'This document link is not valid.');
  }
  var payload;
  try {
    payload = JSON.parse(Utilities.newBlob(base64UrlDecode_(parts[0])).getDataAsString());
  } catch (err) {
    throw new ApiError(403, 'This document link is not valid.');
  }
  if (payload.u !== ctx.idx) {
    throw new ApiError(403, 'This document link is not valid.');
  }
  if (!(payload.e > Date.now())) {
    throw new ApiError(403, 'This document link has expired. Please open it again.');
  }
  var cache = CacheService.getScriptCache();
  var key = 'ft:' + payload.n;
  if (!cache.get(key)) {
    throw new ApiError(403, 'This document link was already used. Please open it again.');
  }
  cache.remove(key);
  return payload;
}

function downloadFile_(data, ctx) {
  // Spending the one-time token is locked so two parallel calls cannot both use it.
  var payload = withLock_(function () { return readFileToken_(data.token, ctx); });
  var file = findFile_(payload.f);
  // Check again: the role or the file may have changed since the token was issued.
  assertCanOpenFile_(file, ctx);
  var cipher = DriveApp.getFileById(file.row.drive_file_id).getBlob().getDataAsString();
  var bytes;
  try {
    bytes = decryptBytes_(cipher);
  } catch (err) {
    throw new TamperError('File ' + file.id + ' failed its integrity check');
  }
  if (sha256Hex_(bytes) !== file.row.sha256) {
    throw new TamperError('File ' + file.id + ' does not match its checksum');
  }
  audit_(ctx, 'download_file', file.row.app_no, 'ok', { fileId: file.id });
  return { mimeType: file.mimeType, name: file.name, dataBase64: Utilities.base64Encode(bytes) };
}

/* ------------------------------------------------------------------ */
/* Key rotation and retention                                          */
/* ------------------------------------------------------------------ */

/** Called by rotateKeys() for each Files row: re-encrypts the bytes in Drive. */
function rotateFileBytes_(row, target) {
  if (row.deleted === 'true') {
    return;
  }
  var driveFile = DriveApp.getFileById(row.drive_file_id);
  var bytes = decryptBytes_(driveFile.getBlob().getDataAsString());
  driveFile.setContent(encryptBytes_(bytes, target));
}

function isClosed_(row) {
  return row.final_status === 'Approved' || row.final_status === 'Rejected' ||
    row.issue_status === 'Resolved' || row.issue_status === 'Rejected';
}

/**
 * Daily: deletes the bytes of files older than photoRetentionDays whose
 * application is closed, and documents staged but never submitted (1 day).
 * Runs from a time trigger; safe to run by hand.
 */
function runRetention() {
  var started = Date.now();
  var days = getSettings_().photoRetentionDays;
  var cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  var stagedCutoff = new Date(Date.now() - STAGED_MAX_AGE_MS_).toISOString();
  var apps = {};
  readTable_('Applications').forEach(function (r) { apps[r.app_no] = r; });
  // A payment screenshot is kept until the payment has been reviewed (then the same retention applies).
  readTable_('Dues').forEach(function (r) {
    if (r.status !== 'Pending') {
      apps[r.payment_id] = { final_status: 'Approved' };
    }
  });
  var deleted = 0;
  var candidates = readTable_('Files').filter(function (r) {
    if (r.deleted === 'true') {
      return false;
    }
    if (!r.app_no) {
      return r.created_at < stagedCutoff;
    }
    return r.created_at < cutoff && apps[r.app_no] && isClosed_(apps[r.app_no]);
  });
  for (var i = 0; i < candidates.length; i++) {
    if (Date.now() - started > 4.5 * 60 * 1000) {
      break;
    }
    withLock_(function () {
      var row = findRowAt_('Files', candidates[i]._row);
      if (row.file_id !== candidates[i].file_id || row.deleted === 'true') {
        return;
      }
      try {
        DriveApp.getFileById(row.drive_file_id).setTrashed(true);
      } catch (err) {
        console.warn('Drive file already gone for ' + row.file_id);
      }
      row.deleted = 'true';
      writeRow_('Files', row);
      deleted++;
    });
  }
  console.log('Retention: ' + deleted + ' file(s) deleted.');
  scriptProps_().setProperty(RETENTION_LAST_RUN_PROP_, JSON.stringify({ at: nowIso_(), deleted: deleted }));
  return deleted;
}

var RETENTION_TRIGGER_PROP_ = 'RETENTION_TRIGGER';
/** When the clean-up job last ran, for the admin's system screen. */
var RETENTION_LAST_RUN_PROP_ = 'RETENTION_LAST_RUN';

/** Creates the daily retention trigger once (checked cheaply through a property). */
function ensureRetentionTrigger_() {
  var props = scriptProps_();
  if (props.getProperty(RETENTION_TRIGGER_PROP_)) {
    return;
  }
  var exists = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'runRetention'; });
  if (!exists) {
    ScriptApp.newTrigger('runRetention').timeBased().everyDays(1).atHour(2).create();
  }
  props.setProperty(RETENTION_TRIGGER_PROP_, 'daily 02:00');
}

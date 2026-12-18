/**
 * Web app entry point. Every request is:
 *   POST, Content-Type: text/plain (avoids the CORS preflight), body {action, token, data}
 * Every response is JSON:
 *   { ok: true, data: ... }  or  { ok: false, error: { code, message } }
 *
 * Error codes follow HTTP meanings (400, 401, 403, 404, 409, 413, 429, 500, 503).
 * Apps Script always answers HTTP 200, so the client reads `ok` and `error.code`.
 *
 * For every action the server checks, in order: request shape, session
 * (signature, expiry, session_version, role, row integrity), rate limit,
 * account status, role, input schema. Writes run under the script lock.
 */

var ALL_STATUSES_ = ['approved', 'pending', 'blocked'];

/**
 * The permission table. Fields:
 *   public    true = no session needed
 *   statuses  account statuses allowed (default: approved only)
 *   roles     effective roles allowed (default: all roles)
 *   realRoles roles checked against the REAL role instead (ignores "test as role")
 *   schema    input schema (no schema = no input allowed)
 *   lock      run under the script lock
 *   rate      extra rate-limit bucket
 */
function actionTable_() {
  var bool = { type: 'boolean' };
  var appNoRule = { type: 'string', required: true, pattern: APP_NO_PATTERN, max: 20, upper: true, label: 'Application number' };
  var dateRule = { type: 'string', pattern: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/, max: 10 };
  return {
    ping: { public: true, handler: function () { return { pong: true, apiVersion: CONFIG.API_VERSION }; } },
    login: {
      public: true,
      rate: 'loginGlobal',
      schema: { idToken: { type: 'string', required: true, max: 4096, trim: false } },
      handler: login_
    },
    me: { statuses: ALL_STATUSES_, handler: me_ },
    logout: { statuses: ALL_STATUSES_, lock: true, handler: logout_ },
    registerProfile: {
      statuses: ['pending'],
      lock: true,
      schema: {
        name: { type: 'string', required: true, min: 2, max: 80, pattern: PATTERNS.personName, label: 'Name' },
        mobile: { type: 'string', required: true, mobile: true, pattern: PATTERNS.mobile, max: 10, label: 'Mobile number' },
        flatNo: { type: 'string', required: true, flat: true, max: 12, label: 'Flat number' },
        occupancy: { type: 'string', enumValues: OCCUPANCIES, label: 'Owner or tenant' }
      },
      handler: registerProfile_
    },
    switchMode: {
      realRoles: MODE_ROLES_,
      schema: { mode: { type: 'string', required: true, enumValues: ['committee', 'resident'], label: 'Mode' } },
      handler: switchMode_
    },
    switchTestRole: {
      realRoles: ['admin'],
      schema: { role: { type: 'string', enumValues: ROLES } },
      handler: switchTestRole_
    },
    adminGetSettings: {
      roles: ['admin'],
      schema: {},
      handler: adminGetSettings_
    },
    adminUpdateSettings: {
      roles: ['admin'],
      lock: true,
      schema: { settings: { type: 'object', required: true, maxKeys: 12, label: 'Settings' } },
      handler: adminUpdateSettings_
    },
    adminAuditLog: {
      roles: ['admin'],
      schema: {
        page: { type: 'integer', min: 1, max: 100000 },
        action: { type: 'string', max: 40, pattern: /^[a-z_]+$/ },
        appNo: { type: 'string', pattern: APP_NO_PATTERN, max: 20, upper: true },
        result: { type: 'string', enumValues: ['ok', 'invalid', 'problems'] },
        email: { type: 'string', max: 254, label: 'Email' },
        from: dateRule,
        to: dateRule
      },
      handler: adminAuditLog_
    },
    adminSystemStatus: {
      roles: ['admin'],
      schema: {},
      handler: adminSystemStatus_
    },
    adminIntegrityScan: {
      roles: ['admin'],
      rate: 'export',
      schema: {},
      handler: adminIntegrityScan_
    },
    adminRepairDues: {
      roles: ['admin'],
      lock: true,
      schema: {
        paymentId: { type: 'string', required: true, pattern: DUES_ID_PATTERN, max: 20, upper: true, label: 'Receipt number' },
        action: { type: 'string', required: true, enumValues: ['review', 'void'], label: 'Action' },
        reason: { type: 'string', max: 300, label: 'Reason' }
      },
      handler: adminRepairDues_
    },
    migrationGet: {
      roles: ['admin'],
      schema: {},
      handler: migrationGet_
    },
    migrationAnalyse: {
      roles: ['admin'],
      lock: true,
      schema: { source: { type: 'string', required: true, max: 300, label: 'Old sheet link' } },
      handler: migrationAnalyse_
    },
    migrationSavePlan: {
      roles: ['admin'],
      lock: true,
      schema: { plan: { type: 'object', required: true, maxKeys: 3, label: 'Plan' } },
      handler: migrationSavePlan_
    },
    migrationRun: {
      roles: ['admin'],
      rate: 'export',
      schema: { dryRun: { type: 'boolean' } },
      handler: migrationRun_
    },
    migrationArchive: {
      roles: ['admin'],
      lock: true,
      schema: {
        confirm: { type: 'string', required: true, max: 10, label: 'Confirmation' },
        trashUploads: { type: 'boolean' }
      },
      handler: migrationArchive_
    },
    adminExport: {
      roles: ['admin'],
      rate: 'export',
      schema: {
        part: { type: 'string', required: true, enumValues: EXPORT_PARTS_ },
        page: { type: 'integer', min: 1, max: 100000 },
        fileIds: { type: 'string', max: 1700, pattern: FILE_ID_LIST_PATTERN_ }
      },
      handler: adminExport_
    },
    adminListUsers: {
      roles: ['admin'],
      schema: { status: { type: 'string', enumValues: USER_STATUSES } },
      handler: adminListUsers_
    },
    adminSetUser: {
      roles: ['admin'],
      lock: true,
      schema: {
        userId: { type: 'string', required: true, pattern: PATTERNS.userId },
        status: { type: 'string', enumValues: USER_STATUSES },
        role: { type: 'string', enumValues: ROLES },
        flatNo: { type: 'string', flat: true, max: 12, label: 'Flat number' },
        occupancy: { type: 'string', enumValues: OCCUPANCIES, label: 'Owner or tenant' },
        forceLogout: bool
      },
      handler: adminSetUser_
    },
    adminAddUser: {
      roles: ['admin'],
      lock: true,
      schema: {
        email: { type: 'string', required: true, pattern: PATTERNS.email, max: 254, lower: true, label: 'Email' },
        role: { type: 'string', required: true, enumValues: ROLES, label: 'Role' },
        name: { type: 'string', min: 2, max: 80, pattern: PATTERNS.personName, label: 'Name' },
        flatNo: { type: 'string', flat: true, max: 12, label: 'Flat number' }
      },
      handler: adminAddUser_
    },
    adminTransferAdmin: {
      roles: ['admin'],
      lock: true,
      schema: {
        email: { type: 'string', required: true, pattern: PATTERNS.email, max: 254, lower: true, label: 'Email' },
        removeMe: bool
      },
      handler: adminTransferAdmin_
    },

    /* Phase 3: applications and documents */
    submitApplication: {
      roles: ['resident'],
      lock: true,
      schema: {
        type: { type: 'string', required: true, enumValues: applicationTypes_() },
        fields: { type: 'object', required: true, maxKeys: 20 },
        files: { type: 'object', maxKeys: 5 },
        payment: { type: 'object', maxKeys: 4, label: 'Payment' }
      },
      handler: submitApplication_
    },
    uploadFile: {
      roles: ['resident'],
      rate: 'upload',
      schema: {
        type: { type: 'string', required: true, enumValues: applicationTypes_() },
        fieldKey: { type: 'string', required: true, max: 40, pattern: /^[A-Za-z]+$/ },
        mimeType: { type: 'string', required: true, enumValues: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] },
        fileName: { type: 'string', max: 120 },
        dataBase64: { type: 'string', required: true, max: 3 * 1024 * 1024, trim: false, pattern: /^[A-Za-z0-9+\/]+={0,2}$/ }
      },
      handler: uploadFile_
    },
    myApplications: { roles: ['resident'], handler: myApplications_ },
    getApplication: {
      roles: ['resident', 'chairman', 'secretary', 'admin'],
      schema: { appNo: appNoRule },
      handler: getApplication_
    },
    homeSummary: {
      roles: ['chairman', 'secretary', 'admin'],
      schema: {},
      handler: homeSummary_
    },
    listApplications: {
      roles: ['chairman', 'secretary', 'admin'],
      schema: {
        type: { type: 'string', enumValues: applicationTypes_() },
        status: { type: 'string', enumValues: ['Pending', 'Approved', 'Rejected', 'In Progress', 'Resolved', 'Not Resolved', 'Open', 'ToAct'] },
        flatNo: { type: 'string', flat: true, max: 12, label: 'Flat number' },
        appNo: { type: 'string', pattern: APP_NO_PATTERN, max: 20, upper: true },
        from: dateRule,
        to: dateRule,
        page: { type: 'integer', min: 1, max: 100000 },
        pageSize: { type: 'integer', min: 1, max: PAGE_SIZE_MAX_ }
      },
      handler: listApplications_
    },
    exportApplications: {
      roles: ['chairman', 'secretary', 'admin'],
      rate: 'export',
      schema: {
        type: { type: 'string', enumValues: applicationTypes_() },
        status: { type: 'string', enumValues: ['Pending', 'Approved', 'Rejected', 'In Progress', 'Resolved', 'Not Resolved', 'Open'] },
        flatNo: { type: 'string', flat: true, max: 12, label: 'Flat number' },
        appNo: { type: 'string', pattern: APP_NO_PATTERN, max: 20, upper: true },
        from: dateRule,
        to: dateRule,
        page: { type: 'integer', min: 1, max: 100000 }
      },
      handler: exportApplications_
    },
    decide: {
      roles: ['chairman', 'secretary', 'admin'],
      lock: true,
      schema: {
        appNo: appNoRule,
        chairmanDecision: { type: 'string', enumValues: DECISIONS },
        secretaryDecision: { type: 'string', enumValues: DECISIONS },
        paymentStatus: { type: 'string', enumValues: PAYMENT_STATUSES },
        decision: { type: 'string', enumValues: DECISIONS },
        payment: { type: 'object', maxKeys: 3 },
        remarks: { type: 'string', max: 1000, multiline: true, label: 'Remarks' }
      },
      handler: decide_
    },
    getFileToken: {
      roles: ['resident', 'chairman', 'secretary', 'admin'],
      schema: { fileId: { type: 'string', required: true, pattern: FILE_ID_PATTERN } },
      handler: getFileToken_
    },
    downloadFile: {
      roles: ['resident', 'chairman', 'secretary', 'admin'],
      schema: { token: { type: 'string', required: true, max: 400, trim: false } },
      handler: downloadFile_
    },

    /* Society issues: committee steps, resident feedback. */
    issueUpdate: {
      roles: ['chairman', 'secretary', 'admin'],
      lock: true,
      schema: {
        appNo: appNoRule,
        action: { type: 'string', required: true, enumValues: ISSUE_ACTIONS },
        note: { type: 'string', required: true, max: 1000, multiline: true, label: 'Note' }
      },
      handler: issueUpdate_
    },
    issueFeedback: {
      roles: ['resident'],
      lock: true,
      schema: {
        appNo: appNoRule,
        resolved: { type: 'boolean', required: true },
        rating: { type: 'integer', min: 1, max: 5 },
        comment: { type: 'string', max: 1000, multiline: true, label: 'Comment' }
      },
      handler: issueFeedback_
    },

    /* Committee dashboard (totals only). */
    dashboard: {
      roles: ['chairman', 'secretary', 'admin'],
      schema: {
        fy: { type: 'string', pattern: FY_PATTERN, max: 7, label: 'Year' },
        fresh: { type: 'boolean' }
      },
      handler: dashboard_
    },

    /* Society maintenance dues. */
    exportDues: {
      roles: ['chairman', 'secretary', 'admin'],
      rate: 'export',
      schema: { fy: { type: 'string', pattern: FY_PATTERN, max: 7, label: 'Year' } },
      handler: exportDues_
    },
    duesOverview: {
      roles: ['chairman', 'secretary', 'admin'],
      schema: { fy: { type: 'string', pattern: FY_PATTERN, max: 7, label: 'Year' } },
      handler: duesOverview_
    },
    duesFlat: {
      roles: ['resident', 'chairman', 'secretary', 'admin'],
      schema: {
        fy: { type: 'string', pattern: FY_PATTERN, max: 7, label: 'Year' },
        flatNo: { type: 'string', flat: true, max: 12, label: 'Flat number' }
      },
      handler: duesFlat_
    },
    duesPayment: {
      roles: ['resident', 'chairman', 'secretary', 'admin'],
      schema: { paymentId: { type: 'string', required: true, pattern: DUES_ID_PATTERN, max: 20, upper: true, label: 'Receipt number' } },
      handler: duesPayment_
    },
    recordDues: {
      roles: DUES_REVIEW_ROLES,
      lock: true,
      schema: {
        fy: { type: 'string', required: true, pattern: FY_PATTERN, max: 7, label: 'Year' },
        flatNo: { type: 'string', required: true, flat: true, max: 12, label: 'Flat number' },
        plan: { type: 'string', required: true, enumValues: DUES_PLANS, label: 'Plan' },
        months: { type: 'string', max: 100, label: 'Months' },
        amount: { type: 'integer', required: true, min: 1, max: 10000000, label: 'Amount' },
        mode: { type: 'string', required: true, enumValues: PAYMENT_MODES, label: 'Paid by' },
        reference: { type: 'string', max: 60, label: 'Reference' },
        receivedOn: dateRule,
        notes: { type: 'string', max: 300, multiline: true, label: 'Notes' },
        occupancy: { type: 'string', enumValues: OCCUPANCIES, label: 'Owner or tenant' },
        lateFee: { type: 'integer', min: 0, max: 10000000, label: 'Late fee' },
        fileId: { type: 'string', pattern: FILE_ID_PATTERN, label: 'File' }
      },
      handler: recordDues_
    },
    duesSettings: {
      roles: ['chairman', 'secretary', 'admin'],
      schema: {},
      handler: getDuesSettings_
    },
    updateDuesSettings: {
      roles: DUES_REVIEW_ROLES,
      lock: true,
      schema: { settings: { type: 'object', required: true, maxKeys: 8, label: 'Settings' } },
      handler: updateDuesSettings_
    },
    duesInbox: {
      roles: ['chairman', 'secretary', 'admin'],
      handler: duesInbox_
    },
    reviewDues: {
      roles: DUES_REVIEW_ROLES,
      lock: true,
      schema: {
        paymentId: { type: 'string', required: true, pattern: DUES_ID_PATTERN, max: 20, upper: true, label: 'Receipt number' },
        decision: { type: 'string', required: true, enumValues: DUES_REVIEW_DECISIONS, label: 'Decision' },
        reason: { type: 'string', max: 300, label: 'Reason' },
        fileId: { type: 'string', pattern: FILE_ID_PATTERN, label: 'File' }
      },
      handler: reviewDues_
    },
    setOccupancy: {
      roles: ['resident'],
      lock: true,
      schema: { occupancy: { type: 'string', required: true, enumValues: OCCUPANCIES, label: 'Owner or tenant' } },
      handler: setOccupancy_
    },
    uploadDuesProof: {
      roles: ['resident'],
      rate: 'upload',
      schema: {
        mimeType: { type: 'string', required: true, enumValues: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] },
        fileName: { type: 'string', max: 120 },
        dataBase64: { type: 'string', required: true, max: 3 * 1024 * 1024, trim: false, pattern: /^[A-Za-z0-9+\/]+={0,2}$/ }
      },
      handler: uploadDuesProof_
    },
    uploadDuesOfficeFile: {
      roles: DUES_REVIEW_ROLES,
      rate: 'upload',
      schema: {
        mimeType: { type: 'string', required: true, enumValues: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] },
        fileName: { type: 'string', max: 120 },
        dataBase64: { type: 'string', required: true, max: 3 * 1024 * 1024, trim: false, pattern: /^[A-Za-z0-9+\/]+={0,2}$/ }
      },
      handler: uploadDuesOfficeFile_
    },
    submitDues: {
      roles: ['resident'],
      lock: true,
      schema: {
        fy: { type: 'string', required: true, pattern: FY_PATTERN, max: 7, label: 'Year' },
        plan: { type: 'string', required: true, enumValues: DUES_PLANS, label: 'Plan' },
        months: { type: 'string', max: 100, label: 'Months' },
        mode: { type: 'string', required: true, enumValues: RESIDENT_PAY_MODES, label: 'Paid by' },
        occupancy: { type: 'string', enumValues: OCCUPANCIES, label: 'Owner or tenant' },
        reference: { type: 'string', max: 40, pattern: /^[A-Za-z0-9\-\/ ]+$/, label: 'Payment reference' },
        paidOn: dateRule,
        proofFileId: { type: 'string', pattern: FILE_ID_PATTERN, label: 'Screenshot' }
      },
      handler: submitDues_
    },
    voidDues: {
      roles: DUES_REVIEW_ROLES,
      lock: true,
      schema: {
        paymentId: { type: 'string', required: true, pattern: DUES_ID_PATTERN, max: 20, upper: true, label: 'Receipt number' },
        reason: { type: 'string', required: true, max: 300, label: 'Reason' }
      },
      handler: voidDues_
    },

    /* Security: check a lift permit (scanned QR code or typed application number). */
    verifyPermit: {
      roles: ['security', 'admin'],
      schema: { code: { type: 'string', required: true, max: 200, label: 'Permit code' } },
      handler: verifyPermit_
    },

    /* Chairman / secretary: check the "verify" QR on a letter, permit or maintenance receipt. */
    verifyDocument: {
      roles: ['chairman', 'secretary', 'admin'],
      schema: { code: { type: 'string', required: true, max: 200, label: 'Code' } },
      handler: verifyDocument_
    },

    /* Supervisor: approved vehicle stickers only (flat and vehicle details). */
    supervisorList: {
      roles: ['supervisor', 'admin'],
      schema: { stickerStatus: { type: 'string', enumValues: STICKER_STATUSES } },
      handler: supervisorList_
    },
    updateSticker: {
      roles: ['supervisor', 'admin'],
      lock: true,
      schema: {
        appNo: appNoRule,
        stickerStatus: { type: 'string', required: true, enumValues: STICKER_STATUSES, label: 'Sticker status' },
        remarks: { type: 'string', max: 500, label: 'Remarks' }
      },
      handler: updateSticker_
    }
  };
}

function doPost(e) {
  var ctx = null;
  var actionName = null;
  clearSettingsCache_();
  startPropsMemo_();
  try {
    var request = parseRequest_(e);
    actionName = request.action;
    var table = actionTable_();
    if (!Object.prototype.hasOwnProperty.call(table, actionName)) {
      throw new ApiError(400, 'Unknown action.');
    }
    var spec = table[actionName];

    if (spec.public) {
      rateLimit_(spec.rate || 'publicGlobal', 'all');
    } else {
      ctx = authenticate_(request.token);
      rateLimit_('api', ctx.idx);
      if (spec.rate) {
        rateLimit_(spec.rate, ctx.idx);
      }
      authorize_(spec, ctx, actionName);
    }

    var data;
    if (spec.schema) {
      data = validate_(request.data, spec.schema);
    } else if (Object.keys(request.data).length > 0) {
      throw new ApiError(400, 'Bad request.');
    } else {
      data = {};
    }

    var run = function () { return spec.handler(data, ctx); };
    var result = spec.lock ? withLock_(run) : run();
    return jsonOut_({ ok: true, data: result === undefined ? null : result });
  } catch (err) {
    if (err instanceof TamperError) {
      auditQuiet_(ctx, 'tamper', '', 'denied', { action: actionName, detail: err.message });
    }
    return jsonOut_({ ok: false, error: toClientError_(err) });
  } finally {
    endPropsMemo_();
  }
}

/** Status and role checks. Denials are written to the audit log. */
function authorize_(spec, ctx, actionName) {
  var statuses = spec.statuses || ['approved'];
  if (statuses.indexOf(ctx.user.status) < 0) {
    auditQuiet_(ctx, 'access_denied', '', 'denied', { action: actionName, status: ctx.user.status });
    throw new ApiError(403, ctx.user.status === 'blocked'
      ? 'Your account is blocked. Please contact the society office.'
      : 'Your account is waiting for approval.');
  }
  var allowed = spec.realRoles ? spec.realRoles.indexOf(ctx.realRole) >= 0
    : !spec.roles || spec.roles.indexOf(ctx.role) >= 0;
  if (!allowed) {
    auditQuiet_(ctx, 'access_denied', '', 'denied', { action: actionName });
    throw new ApiError(403, 'You do not have permission to do this.');
  }
}

/** GET is not used by the app. Return a minimal, information-free answer. */
function doGet() {
  return jsonOut_({ ok: false, error: { code: 405, message: 'Use POST.' } });
}

/** Parses and shape-checks the request body. */
function parseRequest_(e) {
  if (!e || !e.postData || typeof e.postData.contents !== 'string') {
    throw new ApiError(400, 'Bad request.');
  }
  if (e.postData.contents.length > CONFIG.MAX_BODY_BYTES) {
    throw new ApiError(413, 'Request is too large.');
  }
  var body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (parseErr) {
    throw new ApiError(400, 'Bad request.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'Bad request.');
  }
  if (typeof body.action !== 'string' || !/^[a-zA-Z]{1,40}$/.test(body.action)) {
    throw new ApiError(400, 'Bad request.');
  }
  if (body.token !== undefined && body.token !== null && (typeof body.token !== 'string' || body.token.length > 2048)) {
    throw new ApiError(400, 'Bad request.');
  }
  if (body.data !== undefined && body.data !== null && (typeof body.data !== 'object' || Array.isArray(body.data))) {
    throw new ApiError(400, 'Bad request.');
  }
  return { action: body.action, token: body.token || null, data: body.data || {} };
}

/**
 * Converts any thrown value into a safe client error. Details of unexpected
 * errors are logged server-side only; the client never sees stack traces.
 */
function toClientError_(err) {
  if (err instanceof ApiError) {
    return { code: err.code, message: err.message };
  }
  console.error('Unhandled error: ' + (err && err.stack ? err.stack : String(err)));
  return { code: 500, message: 'Something went wrong. Please try again.' };
}

/**
 * Migration from the society's old Google Form + Sheet (admin only).
 *
 * Run it from the app (Admin -> Migration) or, for very large sheets, from
 * the Apps Script editor (migrateNow). Steps:
 *
 *  1. migrationAnalyse: opens the old spreadsheet (link or ID; the account that
 *     runs this script must be able to open it). Reads ONLY the column headings
 *     and the distinct values of an "application type" column, and suggests a
 *     plan: which application type each tab holds and which new field each
 *     column fills. Columns it cannot place are kept as "old form data".
 *  2. migrationSavePlan: the admin checks and corrects the plan.
 *  3. migrationRun { dryRun: true }: checks every row; writes nothing.
 *  4. migrationRun: imports in batches, resumable (each call stops after a time
 *     budget; call again until done). Personal data is encrypted like any new
 *     application; uploads are copied from Drive, encrypted, into the private
 *     folder. No emails are sent. Old permits get no QR code.
 *  5. migrationArchive: only after the admin confirms: renames the old
 *     spreadsheet "ARCHIVED ..." and protects every tab; optionally moves the
 *     old uploads (only those copied) to the Drive trash.
 *
 * The old spreadsheet is only read until step 5. Every row is recorded in the
 * Migration tab under a keyed hash of its content (never the content itself),
 * so running again never imports a row twice, and a skipped row corrected in
 * the old sheet is picked up by the next run.
 */

var MIGRATION_PLAN_PROP_ = 'MIGRATION_PLAN';
var MIGRATION_STATE_PROP_ = 'MIGRATION_STATE';
var MIGRATION_MAX_FILE_BYTES_ = 10 * 1024 * 1024;
var MIGRATION_FILE_FIELD_ = 'migrated';
var MIGRATION_MAX_TABS_ = 15;
var MIGRATION_MAX_COLS_ = 80;
var MIGRATION_MAX_TYPE_VALUES_ = 30;
var MIGRATION_CORE_TARGETS_ = ['ignore', 'legacy', 'timestamp', 'email', 'name', 'mobile', 'flatNo', 'block', 'status', 'remarks'];
/** Targets a tab may use only once. */
var MIGRATION_SINGLE_TARGETS_ = ['timestamp', 'email', 'name', 'mobile', 'flatNo', 'block', 'status', 'remarks'];
var MIGRATION_STOP_WORDS_ = ['the', 'of', 'a', 'an', 'your', 'please', 'enter', 'optional', 'and', 'or', 'to', 'is', 'for', 'e', 'g', 'eg', 'if', 'any', 'in', 'on'];

/* ------------------------------------------------------------------ */
/* Source spreadsheet                                                  */
/* ------------------------------------------------------------------ */

/** "https://docs.google.com/spreadsheets/d/<id>/edit#gid=0" or "<id>" -> "<id>". */
function sourceIdFrom_(text) {
  var s = String(text || '').trim();
  var m = /\/spreadsheets\/d\/([-\w]{20,100})/.exec(s);
  var id = m ? m[1] : s;
  if (!/^[-\w]{20,100}$/.test(id)) {
    throw new ApiError(400, 'Paste the link of the old Google Sheet (or its ID).');
  }
  if (id === scriptProps_().getProperty(CONFIG.PROP.SHEET_ID)) {
    throw new ApiError(400, "That is the app's own data spreadsheet. Paste the link of the OLD sheet.");
  }
  return id;
}

function openSource_(id) {
  try {
    return SpreadsheetApp.openById(id);
  } catch (err) {
    throw new ApiError(404, 'The old sheet could not be opened. Check the link, and that it is shared with (or owned by) the account that runs the app.');
  }
}

/** All values of a tab: { headers: [...], rows: [[...], ...] } (rows start at sheet row 2). */
function readSourceTab_(sh) {
  var lastRow = sh.getLastRow();
  var lastCol = Math.min(sh.getLastColumn(), MIGRATION_MAX_COLS_);
  if (lastRow < 1 || lastCol < 1) {
    return { headers: [], rows: [] };
  }
  var values = sh.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0].map(function (h) { return String(h === null || h === undefined ? '' : h).trim(); });
  return { headers: headers, rows: values.slice(1) };
}

function headerSig_(headers) {
  return sha256Hex_(Utilities.newBlob(JSON.stringify(headers)).getBytes()).slice(0, 16);
}

/* ------------------------------------------------------------------ */
/* Value conversion                                                    */
/* ------------------------------------------------------------------ */

function isDate_(v) {
  return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime());
}

function cellText_(v) {
  if (v === null || v === undefined) {
    return '';
  }
  if (isDate_(v)) {
    return v.toISOString();
  }
  return String(v).trim();
}

/** "dd/mm/yyyy[ hh:mm[:ss]]" (Indian sheets) or ISO -> Date, read as IST. Null if not a date. */
function parseSourceDate_(v) {
  if (isDate_(v)) {
    return v;
  }
  var s = cellText_(v);
  if (!s) {
    return null;
  }
  var m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
  if (m) {
    var day = Number(m[1]);
    var month = Number(m[2]);
    if (month > 12 || day > 31 || day < 1 || month < 1) {
      return null;
    }
    var t = Date.UTC(Number(m[3]), month - 1, day, Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)) - 330 * 60000;
    var d = new Date(t);
    return isNaN(d.getTime()) ? null : d;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    var d2 = new Date(Date.parse(s + 'T00:00:00Z') - 330 * 60000);
    return isNaN(d2.getTime()) ? null : d2;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    var d3 = new Date(Date.parse(s));
    return isNaN(d3.getTime()) ? null : d3;
  }
  return null;
}

/** Date -> "YYYY-MM-DD" in IST. */
function istDate_(d) {
  return new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 10);
}

function selectValue_(raw, options) {
  var v = raw.toLowerCase();
  var i;
  for (i = 0; i < options.length; i++) {
    if (options[i].toLowerCase() === v) {
      return options[i];
    }
  }
  var hits = options.filter(function (o) {
    return new RegExp('(^|[^a-z0-9])' + o.toLowerCase().replace(/[^a-z0-9]+/g, '[^a-z0-9]*') + '($|[^a-z0-9])').test(v);
  });
  return hits.length === 1 ? hits[0] : raw;
}

/** A form field value from an old cell: dates, mobiles and choices normalised, anything else kept as text. */
function fieldValue_(spec, v) {
  if (spec.type === 'date') {
    var d = parseSourceDate_(v);
    return d ? istDate_(d) : cellText_(v);
  }
  var s = cellText_(v).slice(0, 2000);
  if (!s) {
    return '';
  }
  if (spec.type === 'mobile') {
    return normaliseMobile_(s);
  }
  if (spec.type === 'select' && spec.options) {
    return selectValue_(s, spec.options);
  }
  if (spec.type === 'vehicleNo') {
    return s.toUpperCase().replace(/[\s\-]+/g, '');
  }
  if (spec.type === 'email') {
    return s.toLowerCase();
  }
  return s;
}

/** Old status text -> new status. Issues: Pending / In Progress / Resolved / Rejected. */
function mapOldStatus_(raw, issue) {
  var s = String(raw || '').toLowerCase();
  if (!s) {
    return '';
  }
  if (/reject|declin|denied|not approved|cancel/.test(s)) {
    return 'Rejected';
  }
  if (issue) {
    if (/resolv|closed|done|fixed|complete|solved/.test(s)) {
      return 'Resolved';
    }
    if (/progress|working|assigned|ongoing/.test(s)) {
      return 'In Progress';
    }
    return 'Pending';
  }
  if (/approv|accept|granted|issued|done|complete/.test(s)) {
    return 'Approved';
  }
  return 'Pending';
}

/* ------------------------------------------------------------------ */
/* Plan: suggestions                                                   */
/* ------------------------------------------------------------------ */

/** Lower-case words without stop words and brackets, plurals reduced ("Photos (up to 3)" -> ["photo"]). */
function words_(text) {
  return String(text || '').toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[^a-z0-9]+/).filter(function (w) {
    return w && MIGRATION_STOP_WORDS_.indexOf(w) < 0;
  }).map(function (w) {
    return w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w;
  });
}

function typeFromText_(text) {
  var s = String(text || '').toLowerCase();
  if (/vehicle|sticker|parking sticker/.test(s)) return 'vehicleSticker';
  if (/rent|tenant|agreement|lease/.test(s)) return 'rentAgreement';
  if (/lift|shift|moving|relocat/.test(s)) return 'liftUsage';
  if (/issue|complain|problem|grievance/.test(s)) return 'issue';
  if (/maint|renov|repair|interior|work/.test(s)) return 'maintenance';
  return '';
}

function tabTypeGuess_(name) {
  var s = String(name).toLowerCase();
  if (/report|setting|summary|dashboard|config|lookup/.test(s)) return 'skip';
  if (/vehicle|sticker/.test(s) && /rent|tenant/.test(s)) return 'column';
  return typeFromText_(s) || 'skip';
}

/** All field targets a type list can use: { 'f:key': spec }. */
function fieldTargets_(types) {
  var out = {};
  types.forEach(function (t) {
    (formType_(t).fields || []).forEach(function (f) { out['f:' + f.key] = f; });
  });
  return out;
}

function fileTargets_(types) {
  var out = {};
  types.forEach(function (t) {
    (formType_(t).files || []).forEach(function (f) { out['file:' + f.key] = f; });
  });
  return out;
}

/** The label whose words all appear in the heading, preferring the longest. */
function bestLabelMatch_(heading, specs) {
  var hw = words_(heading);
  var best = '';
  var bestLen = 0;
  Object.keys(specs).forEach(function (target) {
    var lw = words_(specs[target].label);
    if (lw.length && lw.every(function (w) { return hw.indexOf(w) >= 0; }) && lw.length > bestLen) {
      best = target;
      bestLen = lw.length;
    }
  });
  return best;
}

function guessTarget_(heading, types) {
  var h = String(heading || '').toLowerCase();
  if (!h.trim()) return 'ignore';
  var has = function (re) { return re.test(h); };
  var other = has(/tenant|contractor|owner of vehicle/);
  if (has(/time ?stamp|submitted (at|on)|submission (date|time)/)) return 'timestamp';
  if (has(/e-?mail/) && !other) return 'email';
  if (has(/status/) && !has(/sticker/)) return 'status';
  if (has(/remark|committee comment|admin comment|office use|reason for reject/)) return 'remarks';
  if (has(/upload|attach|photo|picture|image|scan|document|proof|copy|file/)) {
    return bestLabelMatch_(heading, fileTargets_(types)) || 'file:any';
  }
  var field = bestLabelMatch_(heading, fieldTargets_(types));
  if (field) return field;
  if (!other && has(/mobile|phone|contact|whats ?app/)) return 'mobile';
  if (has(/block|wing|tower|building/) && !has(/flat|house|unit|apartment/)) return 'block';
  if (has(/flat|house no|unit|apartment|door/)) return 'flatNo';
  if (!other && has(/name/) && !has(/vehicle|model|make|company/)) return 'name';
  return 'legacy';
}

/** Distinct non-empty values of a column, or null if there are too many (not a type column). */
function distinctValues_(rows, col) {
  var seen = {};
  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var v = cellText_(rows[i][col]).slice(0, 100);
    if (v && !seen[v]) {
      seen[v] = true;
      out.push(v);
      if (out.length > MIGRATION_MAX_TYPE_VALUES_) {
        return null;
      }
    }
  }
  return out;
}

/**
 * The column that says each row's application type: the one whose values name
 * a type in the most rows (a "Tenant name" column only covers rent rows), with
 * a small bonus for a heading such as "Application type".
 */
function guessTypeColumn_(headers, rows) {
  var filled = rows.filter(function (r) { return r.some(function (v) { return cellText_(v) !== ''; }); });
  if (!filled.length) return -1;
  var best = -1;
  var bestScore = 0;
  headers.forEach(function (h, c) {
    var values = distinctValues_(filled, c);
    if (!values || !values.length) return;
    var covered = filled.filter(function (r) { return typeFromText_(cellText_(r[c])); }).length / filled.length;
    var score = covered + (/type|apply|application|purpose|request|category/.test(h.toLowerCase()) ? 0.25 : 0);
    if (covered > 0 && score > bestScore) {
      best = c;
      bestScore = score;
    }
  });
  return best;
}

function suggestTab_(name, data) {
  var type = tabTypeGuess_(name);
  var tab = { type: type, cols: [], defaultStatus: 'Pending' };
  var types = type === 'column' ? ['vehicleSticker', 'rentAgreement'] : (type === 'skip' ? [] : [type]);
  if (type === 'column') {
    tab.typeCol = guessTypeColumn_(data.headers, data.rows);
    if (tab.typeCol < 0) {
      tab.type = 'skip';
      delete tab.typeCol;
    } else {
      tab.typeMap = {};
      (distinctValues_(data.rows, tab.typeCol) || []).forEach(function (v) {
        var t = typeFromText_(v);
        tab.typeMap[v] = t || 'skip';
        if (t && types.indexOf(t) < 0) types.push(t);
      });
    }
  }
  var used = {};
  tab.cols = data.headers.map(function (h, c) {
    if (tab.typeCol === c) return 'ignore';
    if (tab.type === 'skip') return 'legacy';
    var t = guessTarget_(h, types);
    if ((MIGRATION_SINGLE_TARGETS_.indexOf(t) >= 0 || t.indexOf('f:') === 0) && used[t]) {
      t = 'legacy';
    }
    used[t] = true;
    return t;
  });
  return tab;
}

/* ------------------------------------------------------------------ */
/* Plan: storage and checks                                            */
/* ------------------------------------------------------------------ */

function loadPlan_() {
  var raw = scriptProps_().getProperty(MIGRATION_PLAN_PROP_);
  return raw ? JSON.parse(raw) : null;
}

function savePlan_(plan) {
  var json = JSON.stringify(plan);
  if (json.length > 8500) {
    throw new ApiError(400, 'The plan is too large. Mark unneeded tabs as "Skip".');
  }
  scriptProps_().setProperty(MIGRATION_PLAN_PROP_, json);
}

function loadMigrationState_() {
  try {
    return JSON.parse(scriptProps_().getProperty(MIGRATION_STATE_PROP_) || '{}');
  } catch (err) {
    return {};
  }
}

function saveMigrationState_(state) {
  scriptProps_().setProperty(MIGRATION_STATE_PROP_, JSON.stringify(state));
}

function validTarget_(target) {
  if (MIGRATION_CORE_TARGETS_.indexOf(target) >= 0 || target === 'file:any') {
    return true;
  }
  var types = applicationTypes_();
  if (target.indexOf('f:') === 0) {
    return !!fieldTargets_(types)[target];
  }
  if (target.indexOf('file:') === 0) {
    return !!fileTargets_(types)[target];
  }
  return false;
}

/** Checks one tab's plan against its headers; returns the clean copy. */
function checkTabPlan_(name, input, data) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new ApiError(400, 'Tab "' + name + '": plan is not valid.');
  }
  var types = applicationTypes_();
  var type = input.type;
  if (type !== 'skip' && type !== 'column' && types.indexOf(type) < 0) {
    throw new ApiError(400, 'Tab "' + name + '": choose what it holds.');
  }
  var out = { sig: headerSig_(data.headers), type: type, cols: [], defaultStatus: 'Pending' };
  if (type === 'skip') {
    return out;
  }
  var issue = type !== 'column' && isIssueType_(type);
  var statuses = issue ? ['Pending', 'In Progress', 'Resolved', 'Rejected'] : ['Pending', 'Approved', 'Rejected'];
  if (type === 'column') {
    statuses = ['Pending', 'Approved', 'Rejected'];
  }
  out.defaultStatus = statuses.indexOf(input.defaultStatus) >= 0 ? input.defaultStatus : 'Pending';
  if (type === 'column') {
    if (typeof input.typeCol !== 'number' || Math.floor(input.typeCol) !== input.typeCol || input.typeCol < 0 || input.typeCol >= data.headers.length) {
      throw new ApiError(400, 'Tab "' + name + '": choose the column that says the application type.');
    }
    out.typeCol = input.typeCol;
    out.typeMap = {};
    var map = input.typeMap || {};
    if (typeof map !== 'object' || Array.isArray(map) || Object.keys(map).length > MIGRATION_MAX_TYPE_VALUES_) {
      throw new ApiError(400, 'Tab "' + name + '": application types are not valid.');
    }
    Object.keys(map).forEach(function (k) {
      if (k.length > 100 || (map[k] !== 'skip' && types.indexOf(map[k]) < 0)) {
        throw new ApiError(400, 'Tab "' + name + '": application types are not valid.');
      }
      out.typeMap[k] = map[k];
    });
  }
  if (!Array.isArray(input.cols) || input.cols.length !== data.headers.length) {
    throw new ApiError(409, 'Tab "' + name + '" has changed in the old sheet. Analyse it again.');
  }
  var used = {};
  input.cols.forEach(function (t, i) {
    if (typeof t !== 'string' || !validTarget_(t)) {
      throw new ApiError(400, 'Tab "' + name + '", column ' + (i + 1) + ': not a valid choice.');
    }
    if (MIGRATION_SINGLE_TARGETS_.indexOf(t) >= 0 || t.indexOf('f:') === 0) {
      if (used[t]) {
        throw new ApiError(400, 'Tab "' + name + '": two columns fill the same field (column ' + (used[t]) + ' and ' + (i + 1) + ').');
      }
      used[t] = i + 1;
    }
    out.cols.push(t);
  });
  if (!used.timestamp) {
    throw new ApiError(400, 'Tab "' + name + '": choose the column with the date the form was sent (Timestamp).');
  }
  if (!used.flatNo) {
    throw new ApiError(400, 'Tab "' + name + '": choose the column with the flat number.');
  }
  return out;
}

/** The plan as the app shows it: each tab with headings, row count and choices. */
function planView_(plan, ss) {
  var tabs = ss.getSheets().slice(0, MIGRATION_MAX_TABS_).map(function (sh) {
    var name = sh.getName();
    var data = readSourceTab_(sh);
    var p = plan.tabs[name] || suggestTab_(name, data);
    var view = {
      name: name,
      headers: data.headers,
      rows: data.rows.filter(function (r) { return r.some(function (v) { return cellText_(v) !== ''; }); }).length,
      changed: !!(plan.tabs[name] && plan.tabs[name].sig && plan.tabs[name].sig !== headerSig_(data.headers)),
      type: p.type,
      cols: p.cols.length === data.headers.length ? p.cols : suggestTab_(name, data).cols,
      defaultStatus: p.defaultStatus || 'Pending'
    };
    if (p.type === 'column' || typeof p.typeCol === 'number') {
      view.typeCol = typeof p.typeCol === 'number' ? p.typeCol : -1;
    }
    var typeCol = typeof p.typeCol === 'number' ? p.typeCol : guessTypeColumn_(data.headers, data.rows);
    if (typeCol >= 0) {
      view.typeValues = distinctValues_(data.rows, typeCol) || [];
      view.typeMap = {};
      view.typeValues.forEach(function (v) {
        view.typeMap[v] = (p.typeMap && p.typeMap[v]) || typeFromText_(v) || 'skip';
      });
    }
    return view;
  });
  return { sourceId: plan.sourceId, sourceName: ss.getName(), stickersIssued: plan.stickersIssued !== false, tabs: tabs };
}

/* ------------------------------------------------------------------ */
/* Rows -> applications                                                */
/* ------------------------------------------------------------------ */

function MigrationSkip(reason, ignored) {
  this.reason = reason;
  this.ignored = !!ignored;
}

/** Drive file IDs in a Form upload cell ("https://drive.google.com/open?id=...", comma-separated). */
function driveIdsIn_(text) {
  var out = [];
  var re = /(?:[?&]id=|\/d\/)([-\w]{20,100})/g;
  var m;
  while ((m = re.exec(String(text || ''))) !== null) {
    if (out.indexOf(m[1]) < 0) out.push(m[1]);
  }
  return out;
}

function rowKey_(tabName, row) {
  return blindIndex('migration|' + tabName + '|' + JSON.stringify(row.map(cellText_)));
}

/**
 * One old row -> { app, uploads: [{ field, id }] }. Throws MigrationSkip.
 */
function buildMigratedApp_(tabName, tab, headers, row, rowNo, plan) {
  var type = tab.type;
  if (type === 'column') {
    var tv = cellText_(row[tab.typeCol]).slice(0, 100);
    type = (tab.typeMap || {})[tv];
    if (!type || type === 'skip') {
      throw new MigrationSkip(tv ? 'Application type set to skip' : 'Application type is empty', !!tv);
    }
  }
  var form = formType_(type);
  var issue = isIssueType_(type);
  var specs = {};
  (form.fields || []).forEach(function (f) { specs[f.key] = f; });
  var fileKeys = (form.files || []).map(function (f) { return f.key; });

  var got = { fields: {}, legacy: {}, uploads: [] };
  var block = '';
  tab.cols.forEach(function (target, c) {
    var v = row[c];
    var text = cellText_(v);
    if (target === 'ignore' || (text === '' && target !== 'timestamp')) {
      return;
    }
    if (target === 'legacy') {
      got.legacy[(headers[c] || 'Column ' + (c + 1)).slice(0, 100)] = isDate_(v) ? istDate_(v) : text.slice(0, 2000);
    } else if (target === 'timestamp') {
      got.timestamp = parseSourceDate_(v);
    } else if (target === 'block') {
      block = text.toUpperCase();
    } else if (target.indexOf('f:') === 0) {
      var key = target.slice(2);
      if (specs[key]) {
        got.fields[key] = fieldValue_(specs[key], v);
      } else {
        got.legacy[(headers[c] || 'Column ' + (c + 1)).slice(0, 100)] = text.slice(0, 2000);
      }
    } else if (target.indexOf('file:') === 0) {
      var fk = target.slice(5);
      var field = fileKeys.indexOf(fk) >= 0 ? fk : MIGRATION_FILE_FIELD_;
      driveIdsIn_(text).forEach(function (id) { got.uploads.push({ field: field, id: id }); });
    } else {
      got[target] = text;
    }
  });

  if (!got.timestamp) {
    throw new MigrationSkip('Timestamp is missing or not a date');
  }
  var flatText = got.flatNo || '';
  if (block && flatText && !/[A-Za-z]/.test(flatText)) {
    flatText = block + '-' + flatText;
  }
  var flatNo = normaliseFlat_(flatText);
  if (!isFlat_(flatNo)) {
    throw new MigrationSkip(flatText ? 'Flat number not recognised' : 'Flat number is empty');
  }
  var email = String(got.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    email = '';
  }

  var created = got.timestamp.toISOString();
  var status = mapOldStatus_(got.status, issue) || tab.defaultStatus || 'Pending';
  if (issue && status === 'Approved') {
    status = 'Resolved';
  }
  if (!issue && ['Pending', 'Approved', 'Rejected'].indexOf(status) < 0) {
    status = 'Pending';
  }
  var payApplies = !issue && paymentRequired_(type);
  var decision = issue ? '' : status;
  var payment = issue ? 'Not Required' : (payApplies ? (status === 'Approved' ? 'Verified' : 'Pending') : 'Not Required');
  var finalStatus = issue ? '' : computeFinalStatus_(decision, decision, payment, 'ANY');
  var issueClosed = issue && (status === 'Resolved' || status === 'Rejected');
  var note = 'Imported from the old Google Form (' + tabName + ', row ' + rowNo + ')';

  var app = {
    row: {
      app_no: '',
      type: type,
      created_at: created,
      updated_at: created,
      applicant_idx: email ? blindIndex(email) : '',
      flat_idx: blindIndex(flatNo),
      chairman_decision: decision,
      secretary_decision: decision,
      payment_status: payment,
      final_status: finalStatus,
      issue_status: issue ? status : '',
      closed_at: issueClosed ? created : '',
      days_taken: '',
      sticker_status: type === 'vehicleSticker' ? (finalStatus === 'Approved' && plan.stickersIssued !== false ? 'Issued' : 'Pending') : '',
      permit_status: type === 'liftUsage' ? 'None' : ''
    },
    payload: {
      applicant: { name: String(got.name || '').slice(0, 80), email: email, mobile: got.mobile ? normaliseMobile_(got.mobile) : '', flatNo: flatNo },
      fields: got.fields,
      remarks: String(got.remarks || '').slice(0, 2000),
      steps: [],
      feedbacks: [],
      supervisorRemarks: '',
      history: [{ ts: created, role: 'system', by: 'Migration', action: 'migrated', note: note }],
      lastNotifiedStatus: issue ? status : finalStatus,
      legacy: got.legacy,
      migratedFrom: { tab: tabName, row: rowNo }
    }
  };
  if (issue && status !== 'Pending') {
    app.payload.steps.push({
      ts: created, role: 'system',
      action: status === 'Resolved' ? 'resolve' : (status === 'Rejected' ? 'reject' : 'update'),
      status: status, note: app.payload.remarks || 'Status from the old form'
    });
    if (status === 'Resolved') {
      app.payload.resolvedCount = 1;
    }
  }
  if (finalStatus === 'Approved') {
    app.payload.approvedAt = created;
  }
  if (finalStatus === 'Approved' || finalStatus === 'Rejected') {
    app.payload.decidedByRole = 'migration';
  }
  return { app: app, uploads: got.uploads, type: type };
}

/** Copies one old upload into the private folder (encrypted). Returns the file object or throws an Error with a short reason. */
function copyOldUpload_(upload, type, owner) {
  var src;
  try {
    src = DriveApp.getFileById(upload.id);
  } catch (err) {
    throw new Error('upload not found or no access');
  }
  if (src.getSize() > MIGRATION_MAX_FILE_BYTES_) {
    throw new Error('upload larger than 10 MB');
  }
  var blob = src.getBlob();
  var mime = String(blob.getContentType() || '').toLowerCase();
  if (mime === 'image/jpg') mime = 'image/jpeg';
  if (MIME_BY_KIND_.image.indexOf(mime) < 0 && MIME_BY_KIND_.pdf.indexOf(mime) < 0) {
    throw new Error('upload type not supported (only photos and PDF)');
  }
  var bytes = blob.getBytes();
  if (!magicBytesMatch_(bytes, mime)) {
    throw new Error('upload is not a valid photo or PDF');
  }
  var fileId = newFileId_();
  var driveFile = folder_().createFile(Utilities.newBlob(encryptBytes_(bytes), 'application/octet-stream', fileId + '.bin'));
  return {
    row: {
      file_id: fileId,
      app_no: '',
      drive_file_id: driveFile.getId(),
      mime_type: mime,
      size_bytes: String(bytes.length),
      sha256: sha256Hex_(bytes),
      uploaded_by_idx: owner,
      // The retention clock starts at the import, not at the old upload date.
      created_at: nowIso_(),
      deleted: 'false'
    },
    meta: { name: String(src.getName() || 'document').slice(0, 200), field: upload.field, type: type, appNo: '', owner: owner, drive: driveFile.getId() },
    drive: driveFile
  };
}

/* ------------------------------------------------------------------ */
/* Migration log (Migration tab)                                       */
/* ------------------------------------------------------------------ */

function migrationLog_() {
  var byKey = {};
  readTable_('Migration').forEach(function (r) { byKey[r.source_key] = r; });
  return byKey;
}

function writeLog_(log, entry) {
  var prev = log[entry.source_key];
  if (prev && prev.status === entry.status && prev.reason === entry.reason && prev.source_row === entry.source_row && prev.files === entry.files) {
    return;
  }
  entry.created_at = nowIso_();
  if (prev) {
    entry._row = prev._row;
  }
  var written = writeRow_('Migration', entry);
  log[entry.source_key] = written;
}

/* ------------------------------------------------------------------ */
/* Run                                                                 */
/* ------------------------------------------------------------------ */

function emptyTotals_() {
  return { rows: 0, imported: 0, already: 0, skipped: 0, ignored: 0, files: 0, filesFailed: 0 };
}

/**
 * data { dryRun?, budgetSec? }. Returns { done, dryRun, tabs: { name: totals }, problems: [{ tab, reason, rows }] }.
 */
function migrationRun_(data, ctx) {
  var plan = loadPlan_();
  if (!plan || !plan.planSaved) {
    throw new ApiError(409, 'Save the migration plan first.');
  }
  var state = loadMigrationState_();
  if (state.archivedAt && !data.dryRun) {
    throw new ApiError(409, 'The old sheet was already archived.');
  }
  var dry = !!data.dryRun;
  var started = Date.now();
  var budgetMs = Math.min(Math.max(Number(data.budgetSec) || 40, 5), 300) * 1000;
  var ss = openSource_(plan.sourceId);
  var log = migrationLog_();
  var out = { done: true, dryRun: dry, tabs: {}, problems: [] };
  var problemMap = {};
  var importedNow = 0;

  function problem(tab, reason, rowNo) {
    var k = tab + '|' + reason;
    if (!problemMap[k]) {
      problemMap[k] = { tab: tab, reason: reason, rows: [], count: 0 };
      out.problems.push(problemMap[k]);
    }
    problemMap[k].count++;
    if (problemMap[k].rows.length < 50) problemMap[k].rows.push(rowNo);
  }

  var names = Object.keys(plan.tabs);
  for (var t = 0; t < names.length && out.done; t++) {
    var name = names[t];
    var tab = plan.tabs[name];
    if (tab.type === 'skip') continue;
    var sh = ss.getSheetByName(name);
    if (!sh) {
      problem(name, 'Tab not found in the old sheet', 0);
      continue;
    }
    var src = readSourceTab_(sh);
    if (headerSig_(src.headers) !== tab.sig) {
      throw new ApiError(409, 'Tab "' + name + '" has changed in the old sheet. Analyse it again.');
    }
    var totals = out.tabs[name] = emptyTotals_();
    for (var i = 0; i < src.rows.length; i++) {
      var row = src.rows[i];
      var rowNo = i + 2;
      if (!row.some(function (v) { return cellText_(v) !== ''; })) continue;
      totals.rows++;
      var key = rowKey_(name, row);
      var prev = log[key];
      if (prev && prev.status === 'imported') {
        totals.already++;
        continue;
      }
      if (!dry && Date.now() - started > budgetMs) {
        out.done = false;
        break;
      }
      var built;
      try {
        built = buildMigratedApp_(name, tab, src.headers, row, rowNo, plan);
      } catch (err) {
        if (!(err instanceof MigrationSkip)) throw err;
        if (err.ignored) {
          totals.ignored++;
        } else {
          totals.skipped++;
          problem(name, err.reason, rowNo);
        }
        if (!dry) {
          writeLog_(log, { source_key: key, source_tab: name, source_row: String(rowNo), status: err.ignored ? 'ignored' : 'skipped', app_no: '', files: '', reason: err.reason });
        }
        continue;
      }
      if (dry) {
        totals.imported++;
        totals.files += built.uploads.length;
        continue;
      }
      var copied = [];
      var failures = [];
      built.uploads.forEach(function (u) {
        try {
          copied.push(copyOldUpload_(u, built.type, built.app.row.applicant_idx));
        } catch (err) {
          failures.push(err.message);
        }
      });
      try {
        withLock_(function () {
          var app = built.app;
          app.row.app_no = nextAppNo_();
          var written = writeRow_('Applications', (function () {
            app.row.enc_payload = encryptJson(app.payload);
            app.row.key_version = currentKeyVersion_();
            return app.row;
          })());
          app.row._row = written._row;
          copied.forEach(function (f) {
            f.row.app_no = app.row.app_no;
            f.meta.appNo = app.row.app_no;
            saveFileRow_(f);
          });
          writeLog_(log, {
            source_key: key, source_tab: name, source_row: String(rowNo), status: 'imported', app_no: app.row.app_no,
            files: copied.length + '/' + built.uploads.length,
            reason: failures.length ? failures.filter(function (f, k) { return failures.indexOf(f) === k; }).join('; ').slice(0, 300) : ''
          });
          // An earlier attempt at the same row (before it was corrected) no longer counts as a problem.
          Object.keys(log).forEach(function (k) {
            var e = log[k];
            if (k !== key && e.source_tab === name && e.source_row === String(rowNo) && (e.status === 'skipped' || e.status === 'ignored')) {
              writeLog_(log, { source_key: k, source_tab: name, source_row: e.source_row, status: 'replaced', app_no: '', files: '', reason: '' });
            }
          });
        });
      } catch (err) {
        copied.forEach(function (f) {
          try { f.drive.setTrashed(true); } catch (e) { console.warn('Could not trash ' + f.row.file_id); }
        });
        throw err;
      }
      importedNow++;
      totals.imported++;
      totals.files += copied.length;
      totals.filesFailed += failures.length;
      failures.forEach(function (f) { problem(name, 'Imported, but an ' + f, rowNo); });
    }
  }
  if (!dry) {
    state.lastRunAt = nowIso_();
    if (out.done) {
      state.doneAt = state.doneAt || nowIso_();
    }
    saveMigrationState_(state);
    if (importedNow) {
      clearDashboardCache_();
    }
  }
  audit_(ctx, dry ? 'migration_check' : 'migration_run', '', 'ok', {
    imported: importedNow, done: out.done, skipped: out.problems.reduce(function (n, p) { return n + p.count; }, 0)
  });
  return out;
}

/** Totals from the Migration tab (what has really been imported so far). */
function migrationReport_() {
  var tabs = {};
  var problems = {};
  readTable_('Migration').forEach(function (r) {
    var t = tabs[r.source_tab] = tabs[r.source_tab] || { imported: 0, skipped: 0, ignored: 0, files: 0, filesFailed: 0 };
    if (r.status === 'imported') {
      t.imported++;
      var m = /^(\d+)\/(\d+)$/.exec(r.files || '');
      if (m) {
        t.files += Number(m[1]);
        t.filesFailed += Number(m[2]) - Number(m[1]);
      }
    } else if (r.status === 'ignored') {
      t.ignored++;
    } else if (r.status === 'replaced') {
      return;
    } else {
      t.skipped++;
    }
    if (r.reason) {
      var reason = r.status === 'imported' ? 'Imported, but: ' + r.reason : r.reason;
      var k = r.source_tab + '|' + reason;
      var p = problems[k] = problems[k] || { tab: r.source_tab, reason: reason, rows: [], count: 0 };
      p.count++;
      if (p.rows.length < 50) p.rows.push(Number(r.source_row));
    }
  });
  return { tabs: tabs, problems: Object.keys(problems).map(function (k) { return problems[k]; }) };
}

/* ------------------------------------------------------------------ */
/* API handlers                                                        */
/* ------------------------------------------------------------------ */

function migrationTargets_() {
  return {
    core: MIGRATION_CORE_TARGETS_,
    types: applicationTypes_().map(function (t) {
      var f = formType_(t);
      return {
        type: t,
        fields: (f.fields || []).map(function (x) { return x.key; }),
        files: (f.files || []).map(function (x) { return x.key; })
      };
    })
  };
}

/** data {} -> { plan (with headings, or null), state, report, targets } */
function migrationGet_() {
  var plan = loadPlan_();
  var view = null;
  var error = '';
  if (plan) {
    try {
      view = planView_(plan, openSource_(plan.sourceId));
      view.saved = !!plan.planSaved;
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      error = err.message;
    }
  }
  return { plan: view, error: error, state: loadMigrationState_(), report: migrationReport_(), targets: migrationTargets_() };
}

/** data { source } -> same as migrationGet. Starts a new plan from suggestions. */
function migrationAnalyse_(data, ctx) {
  var id = sourceIdFrom_(data.source);
  var state = loadMigrationState_();
  var old = loadPlan_();
  if (state.archivedAt && old && old.sourceId === id) {
    throw new ApiError(409, 'This sheet was already migrated and archived.');
  }
  var ss = openSource_(id);
  var plan = { v: 1, sourceId: id, stickersIssued: true, tabs: {}, planSaved: false };
  ss.getSheets().slice(0, MIGRATION_MAX_TABS_).forEach(function (sh) {
    var d = readSourceTab_(sh);
    var s = suggestTab_(sh.getName(), d);
    s.sig = headerSig_(d.headers);
    plan.tabs[sh.getName()] = s;
  });
  savePlan_(plan);
  if (!old || old.sourceId !== id) {
    saveMigrationState_({});
  }
  audit_(ctx, 'migration_analyse', '', 'ok', { tabs: Object.keys(plan.tabs).length });
  return migrationGet_();
}

/** data { plan: { stickersIssued, tabs: { name: { type, typeCol?, typeMap?, defaultStatus, cols } } } } */
function migrationSavePlan_(data, ctx) {
  var current = loadPlan_();
  if (!current) {
    throw new ApiError(409, 'Analyse the old sheet first.');
  }
  var input = data.plan;
  var tabsIn = input.tabs;
  if (!tabsIn || typeof tabsIn !== 'object' || Array.isArray(tabsIn) || Object.keys(tabsIn).length > MIGRATION_MAX_TABS_) {
    throw new ApiError(400, 'The plan is not valid.');
  }
  if (input.stickersIssued !== undefined && typeof input.stickersIssued !== 'boolean') {
    throw new ApiError(400, 'The plan is not valid.');
  }
  var ss = openSource_(current.sourceId);
  var plan = { v: 1, sourceId: current.sourceId, stickersIssued: input.stickersIssued !== false, tabs: {}, planSaved: true };
  var importing = 0;
  Object.keys(tabsIn).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) {
      throw new ApiError(409, 'Tab "' + String(name).slice(0, 60) + '" is not in the old sheet. Analyse it again.');
    }
    plan.tabs[name] = checkTabPlan_(name, tabsIn[name], readSourceTab_(sh));
    if (plan.tabs[name].type !== 'skip') importing++;
  });
  if (!importing) {
    throw new ApiError(400, 'Choose at least one tab to import.');
  }
  savePlan_(plan);
  audit_(ctx, 'migration_plan', '', 'ok', { tabs: Object.keys(plan.tabs).map(function (n) { return n + ': ' + plan.tabs[n].type; }) });
  return migrationGet_();
}

/** data { confirm: 'ARCHIVE', trashUploads? } */
function migrationArchive_(data, ctx) {
  if (data.confirm !== 'ARCHIVE') {
    throw new ApiError(400, 'Type ARCHIVE to confirm.');
  }
  var plan = loadPlan_();
  var state = loadMigrationState_();
  if (!plan || !state.doneAt) {
    throw new ApiError(409, 'Finish the import before archiving the old sheet.');
  }
  if (state.archivedAt) {
    throw new ApiError(409, 'The old sheet is already archived.');
  }
  var ss = openSource_(plan.sourceId);
  var trashed = 0;
  var trashFailed = 0;
  if (data.trashUploads) {
    var log = migrationLog_();
    Object.keys(plan.tabs).forEach(function (name) {
      var tab = plan.tabs[name];
      var sh = ss.getSheetByName(name);
      if (tab.type === 'skip' || !sh) return;
      var src = readSourceTab_(sh);
      src.rows.forEach(function (row) {
        var entry = log[rowKey_(name, row)];
        var m = entry && entry.status === 'imported' ? /^(\d+)\/(\d+)$/.exec(entry.files) : null;
        if (!m || m[1] !== m[2] || m[2] === '0') return;
        tab.cols.forEach(function (target, c) {
          if (target.indexOf('file:') !== 0) return;
          driveIdsIn_(cellText_(row[c])).forEach(function (id) {
            try {
              DriveApp.getFileById(id).setTrashed(true);
              trashed++;
            } catch (err) {
              trashFailed++;
            }
          });
        });
      });
    });
  }
  var name = ss.getName();
  if (name.indexOf('ARCHIVED') !== 0) {
    ss.rename('ARCHIVED ' + todayIst_() + ' - ' + name);
  }
  var protectedTabs = 0;
  ss.getSheets().forEach(function (sh) {
    var p = sh.protect().setDescription('Archived after moving to the society app. Do not edit.');
    try {
      p.removeEditors(p.getEditors());
      if (p.canDomainEdit()) p.setDomainEdit(false);
    } catch (err) {
      p.setWarningOnly(true);
    }
    protectedTabs++;
  });
  state.archivedAt = nowIso_();
  saveMigrationState_(state);
  audit_(ctx, 'migration_archive', '', 'ok', { tabs: protectedTabs, uploadsTrashed: trashed, trashFailed: trashFailed });
  return { archivedAt: state.archivedAt, tabs: protectedTabs, uploadsTrashed: trashed, trashFailed: trashFailed, name: ss.getName() };
}

/* ------------------------------------------------------------------ */
/* Apps Script editor                                                  */
/* ------------------------------------------------------------------ */

/**
 * Run from the Apps Script editor for very large sheets: imports for up to
 * about 5 minutes with the saved plan. Run again until it says "done".
 */
function migrateNow() {
  var ctx = { idx: '', role: 'system', user: { profile: { name: 'Migration' } } };
  var r = migrationRun_({ budgetSec: 280 }, ctx);
  var n = 0;
  Object.keys(r.tabs).forEach(function (k) { n += r.tabs[k].imported; });
  console.log((r.done ? 'Done. ' : 'Not finished: run migrateNow again. ') + n + ' row(s) imported in this run. ' +
    r.problems.length + ' kind(s) of problem; see Admin -> Migration in the app.');
  return r.done;
}

/**
 * Small helpers shared by all files. Functions ending in "_" are private:
 * Apps Script hides them from the Run menu and from google.script.run.
 */

/** An error whose message is safe to show to the client. */
function ApiError(code, message) {
  this.name = 'ApiError';
  this.code = code;
  this.message = message;
}
ApiError.prototype = Object.create(Error.prototype);
ApiError.prototype.constructor = ApiError;

/**
 * Script Properties. During an API request they are read once (one call for
 * all of them) and kept for the rest of the request: reading them one by one
 * costs a round trip each in Apps Script. Writes go to the real store at once
 * and update the copy.
 */
var PROPS_MEMO_ = null;

function scriptProps_() {
  return PROPS_MEMO_ || PropertiesService.getScriptProperties();
}

function startPropsMemo_() {
  var real = PropertiesService.getScriptProperties();
  var values = real.getProperties();
  var memo = {
    getProperty: function (key) {
      return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : null;
    },
    getProperties: function () {
      var copy = {};
      Object.keys(values).forEach(function (k) { copy[k] = values[k]; });
      return copy;
    },
    setProperty: function (key, value) {
      real.setProperty(key, value);
      values[key] = String(value);
      return memo;
    },
    setProperties: function (props, deleteAllOthers) {
      real.setProperties(props, deleteAllOthers);
      if (deleteAllOthers) {
        values = {};
      }
      Object.keys(props).forEach(function (k) { values[k] = String(props[k]); });
      return memo;
    },
    deleteProperty: function (key) {
      real.deleteProperty(key);
      delete values[key];
      return memo;
    }
  };
  PROPS_MEMO_ = memo;
}

function endPropsMemo_() {
  PROPS_MEMO_ = null;
}

function requireProp_(name) {
  var value = scriptProps_().getProperty(name);
  if (!value) {
    throw new Error('Missing Script Property: ' + name + '. Run setupAll() first.');
  }
  return value;
}

/** Opened spreadsheet and tabs, kept for the rest of the request (opening is slow in Apps Script). */
var SS_CACHE_ = { id: null, ss: null, tabs: {} };

function spreadsheet_() {
  var id = requireProp_(CONFIG.PROP.SHEET_ID);
  if (SS_CACHE_.id !== id) {
    SS_CACHE_ = { id: id, ss: SpreadsheetApp.openById(id), tabs: {} };
  }
  return SS_CACHE_.ss;
}

function sheet_(name) {
  if (!Object.prototype.hasOwnProperty.call(SHEETS, name)) {
    throw new Error('Unknown sheet: ' + name);
  }
  var ss = spreadsheet_();
  var sh = SS_CACHE_.tabs[name] || ss.getSheetByName(name);
  if (!sh) {
    sh = addMissingTab_(ss, name);
  }
  SS_CACHE_.tabs[name] = sh;
  return sh;
}

/**
 * A tab added in a later version (for example Dues) is created the first
 * time it is needed, with its header row, so an update needs no manual step.
 */
function addMissingTab_(ss, name) {
  var headers = SHEETS[name];
  var sh;
  try {
    sh = ss.insertSheet(name);
  } catch (err) {
    // Another request created it a moment ago.
    sh = ss.getSheetByName(name);
    if (!sh) {
      throw err;
    }
    return sh;
  }
  sh.getRange(1, 1, 1, headers.length).setValues([headers]);
  sh.setFrozenRows(1);
  sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
  return sh;
}

function nowIso_() {
  return new Date().toISOString();
}

/**
 * Prevents formula injection: any text that a spreadsheet could treat as a
 * formula is prefixed with an apostrophe. Applied to every plain-text value
 * written to the Sheet.
 */
function safeCell_(value) {
  if (typeof value !== 'string') {
    return value;
  }
  if (/^[=+\-@\t\r]/.test(value)) {
    return "'" + value;
  }
  return value;
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/* ------------------------------------------------------------------ */
/* Table helpers: rows as objects keyed by the SHEETS headers.          */
/* ------------------------------------------------------------------ */

/**
 * Converts a cell read from the Sheet to the string form the app uses.
 * Google Sheets sometimes turns text such as "2026-05" or "2026-12-10" into
 * a real date (for example when a cell lost its plain-text format). Such a
 * value no longer matches the row signature, so date-only columns are turned
 * back into the exact text the app wrote: months "yyyy-MM", other dates
 * "yyyy-MM-dd". The date is read at noon UTC, which gives the right calendar
 * day for any spreadsheet time zone between UTC-12 and UTC+12.
 */
function cellToString_(value, header) {
  if (header && Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    var day = new Date(value.getTime() + 12 * 3600 * 1000).toISOString().slice(0, 10);
    if (header === 'months') {
      return day.slice(0, 7);
    }
    if (/(_on|_date)$/.test(header)) {
      return day;
    }
  }
  return normaliseCell_(value);
}

/** Reads all data rows of a tab as objects with a _row (1-based sheet row) field. */
function readTable_(name) {
  var headers = SHEETS[name];
  var sh = sheet_(name);
  var last = sh.getLastRow();
  if (last < 2) {
    return [];
  }
  var values = sh.getRange(2, 1, last - 1, headers.length).getValues();
  return values.map(function (row, i) {
    var obj = { _row: i + 2 };
    headers.forEach(function (h, c) { obj[h] = cellToString_(row[c], h); });
    return obj;
  });
}

/** Finds the first row whose column equals value. Returns the row object or null. */
function findRow_(name, column, value) {
  var headers = SHEETS[name];
  var col = headers.indexOf(column);
  if (col < 0) {
    throw new Error('Unknown column ' + column);
  }
  var sh = sheet_(name);
  var last = sh.getLastRow();
  if (last < 2) {
    return null;
  }
  var keys = sh.getRange(2, col + 1, last - 1, 1).getValues();
  for (var i = 0; i < keys.length; i++) {
    if (cellToString_(keys[i][0], column) === value) {
      var row = sh.getRange(i + 2, 1, 1, headers.length).getValues()[0];
      var obj = { _row: i + 2 };
      headers.forEach(function (h, c) { obj[h] = cellToString_(row[c], h); });
      return obj;
    }
  }
  return null;
}

/** Object -> array in header order; every value is written as text and made formula-safe. */
function toSheetRow_(name, obj) {
  return SHEETS[name].map(function (h) {
    var v = obj[h];
    return safeCell_(v === null || v === undefined ? '' : String(v));
  });
}

/** Empty rows below the data that are kept in plain-text format before each append. */
var TEXT_ROWS_AHEAD_ = 20;

/** Writes a row object. Adds key_version/row_mac when the tab has them. Returns the sheet row number. */
function writeRow_(name, obj) {
  var headers = SHEETS[name];
  var copy = {};
  headers.forEach(function (h) { copy[h] = obj[h] === undefined ? '' : obj[h]; });
  if (headers.indexOf('row_mac') >= 0) {
    if (!copy.key_version) {
      copy.key_version = currentKeyVersion_();
    }
    copy.row_mac = rowMac_(name, copy);
  }
  var sh = sheet_(name);
  var values = [toSheetRow_(name, copy)];
  var rowNumber = obj._row;
  // Plain-text format first, so Sheets stores every value exactly as written
  // (never as a date or number) and the row signature keeps matching.
  if (rowNumber) {
    sh.getRange(rowNumber, 1, 1, headers.length).setNumberFormat('@').setValues(values);
  } else {
    sh.getRange(sh.getLastRow() + 1, 1, TEXT_ROWS_AHEAD_, headers.length).setNumberFormat('@');
    sh.appendRow(values[0]);
    rowNumber = sh.getLastRow();
  }
  copy._row = rowNumber;
  if (name === 'Dues') {
    clearDuesYearCache_(copy.fy);
  }
  return copy;
}

/** Runs fn while holding the script lock (all writes go through this). */
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) {
    throw new ApiError(503, 'The server is busy. Please try again in a moment.');
  }
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

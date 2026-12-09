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

function scriptProps_() {
  return PropertiesService.getScriptProperties();
}

function requireProp_(name) {
  var value = scriptProps_().getProperty(name);
  if (!value) {
    throw new Error('Missing Script Property: ' + name + '. Run setupAll() first.');
  }
  return value;
}

function spreadsheet_() {
  return SpreadsheetApp.openById(requireProp_(CONFIG.PROP.SHEET_ID));
}

function sheet_(name) {
  if (!Object.prototype.hasOwnProperty.call(SHEETS, name)) {
    throw new Error('Unknown sheet: ' + name);
  }
  var sh = spreadsheet_().getSheetByName(name);
  if (!sh) {
    throw new Error('Sheet tab missing: ' + name + '. Run setupSheets().');
  }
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

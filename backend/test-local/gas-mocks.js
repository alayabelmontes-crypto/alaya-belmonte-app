'use strict';
/**
 * In-memory mocks of the Apps Script services the backend uses, so the .gs
 * files can be unit-tested with Node in CI. Behaviour follows the Apps Script
 * documentation (e.g. byte arrays are Java-style signed bytes, -128..127).
 */
const nodeCrypto = require('node:crypto');

const toSigned = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));
const toBuffer = (value) =>
  typeof value === 'string' ? Buffer.from(value, 'utf8') : Buffer.from(value.map((b) => (b < 0 ? b + 256 : b)));

function createPropertiesStore() {
  let data = {};
  return {
    getProperty: (k) => (Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null),
    setProperty(k, v) { data[k] = String(v); return this; },
    setProperties(obj, deleteAllOthers) {
      if (deleteAllOthers) data = {};
      for (const k of Object.keys(obj)) data[k] = String(obj[k]);
      return this;
    },
    getProperties: () => ({ ...data }),
    deleteProperty(k) { delete data[k]; return this; },
    getKeys: () => Object.keys(data),
  };
}

function createSheet(name) {
  const rows = []; // array of arrays
  let frozen = 0;
  const width = () => rows.reduce((m, r) => Math.max(m, r.length), 0);
  const sheet = {
    getName: () => name,
    getLastRow: () => rows.length,
    getLastColumn: () => width(),
    getFrozenRows: () => frozen,
    getMaxRows: () => Math.max(1000, rows.length),
    setFrozenRows(n) { frozen = n; return sheet; },
    appendRow(values) { rows.push([...values]); return sheet; },
    protect() {
      const p = {
        _editors: ['someone@example.invalid'], _domain: true, _description: '',
        setDescription(d) { p._description = d; sheet._protection = p; return p; },
        getEditors: () => [...p._editors],
        removeEditors(list) { p._editors = p._editors.filter((e) => !list.includes(e)); return p; },
        canDomainEdit: () => p._domain,
        setDomainEdit(v) { p._domain = !!v; return p; },
        setWarningOnly() { return p; },
      };
      sheet._protection = p;
      return p;
    },
    getRange(row, col, numRows = 1, numCols = 1) {
      return {
        getValues() {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const src = rows[row - 1 + r] || [];
            const line = [];
            for (let c = 0; c < numCols; c++) {
              const v = src[col - 1 + c];
              line.push(v === undefined ? '' : v);
            }
            out.push(line);
          }
          return out;
        },
        setValues(values) {
          if (values.length !== numRows || values.some((v) => v.length !== numCols)) {
            throw new Error('The number of rows or columns in the data does not match the range.');
          }
          for (let r = 0; r < numRows; r++) {
            const target = rows[row - 1 + r] || (rows[row - 1 + r] = []);
            for (let c = 0; c < numCols; c++) target[col - 1 + c] = values[r][c];
          }
          return this;
        },
        setNumberFormat() {
          return this;
        },
      };
    },
    _rows: rows,
  };
  return sheet;
}

function createDriveItem(id, name) {
  return {
    _access: 'PRIVATE',
    _editors: [],
    _viewers: [],
    getId: () => id,
    getName: () => name,
    getSharingAccess() { return this._access; },
    getEditors() { return this._editors; },
    getViewers() { return this._viewers; },
  };
}

function createGas() {
  const props = createPropertiesStore();
  const spreadsheets = new Map();
  const driveItems = new Map();
  const logs = [];
  const fetches = [];
  const cache = new Map();
  const triggers = [];
  const mails = [];
  let seq = 0;

  function newSpreadsheet(name) {
    const id = 'ss_' + String(++seq).padStart(41, '0');
    const sheets = [createSheet('Sheet1')];
    const ss = {
      getId: () => id,
      getName: () => name,
      rename(n) { name = n; return ss; },
      getSheets: () => [...sheets],
      getSheetByName: (n) => sheets.find((s) => s.getName() === n) || null,
      insertSheet(n) {
        if (sheets.some((s) => s.getName() === n)) throw new Error('A sheet with the name "' + n + '" already exists.');
        const s = createSheet(n);
        sheets.push(s);
        return s;
      },
      deleteSheet(s) {
        if (sheets.length === 1) throw new Error('You can\'t remove all the sheets in a document.');
        sheets.splice(sheets.indexOf(s), 1);
      },
    };
    spreadsheets.set(id, ss);
    driveItems.set(id, createDriveItem(id, name));
    return ss;
  }

  const gas = {
    PropertiesService: { getScriptProperties: () => props },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256', MD5: 'md5' },
      Charset: { UTF_8: 'utf8' },
      getUuid: () => nodeCrypto.randomUUID(),
      computeDigest: (alg, value) => toSigned(nodeCrypto.createHash(alg).update(toBuffer(value)).digest()),
      computeHmacSha256Signature: (value, key) =>
        toSigned(nodeCrypto.createHmac('sha256', toBuffer(key)).update(toBuffer(value)).digest()),
      base64Encode: (value) => toBuffer(value).toString('base64'),
      base64Decode: (s) => toSigned(Buffer.from(s, 'base64')),
      base64EncodeWebSafe: (value) => toBuffer(value).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: (s) => toSigned(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
      newBlob: (data, contentType, name) => ({
        getDataAsString: () => toBuffer(data).toString('utf8'),
        getBytes: () => toSigned(toBuffer(data)),
        getContentType: () => contentType || null,
        getName: () => name || null,
      }),
    },
    SpreadsheetApp: {
      create: (name) => newSpreadsheet(name),
      openById(id) {
        const ss = spreadsheets.get(id);
        if (!ss) throw new Error('Unexpected error while getting the method or property openById on object SpreadsheetApp.');
        return ss;
      },
    },
    DriveApp: {
      Access: { PRIVATE: 'PRIVATE', ANYONE: 'ANYONE', ANYONE_WITH_LINK: 'ANYONE_WITH_LINK', DOMAIN: 'DOMAIN' },
      createFolder(name) {
        const id = 'folder_' + ++seq;
        const f = createDriveItem(id, name);
        f.createFile = (blob) => {
          const fid = 'file_' + ++seq;
          const file = createDriveItem(fid, blob.getName());
          let content = blob.getDataAsString();
          file._trashed = false;
          file._parent = id;
          file.getBlob = () => gas.Utilities.newBlob(content, blob.getContentType(), blob.getName());
          file.setContent = (c) => { content = String(c); return file; };
          file.setTrashed = (t) => { file._trashed = !!t; return file; };
          file._content = () => content;
          driveItems.set(fid, file);
          return file;
        };
        driveItems.set(id, f);
        return f;
      },
      /** Test-only: a plain (unencrypted) file such as an old Google Form upload. */
      __addFile(name, mimeType, buffer, size) {
        const id = 'src' + String(++seq).padStart(30, '0');
        const f = createDriveItem(id, name);
        f._trashed = false;
        f.getSize = () => (size !== undefined ? size : buffer.length);
        f.getBlob = () => ({ getBytes: () => toSigned(buffer), getContentType: () => mimeType, getName: () => name });
        f.setTrashed = (t) => { f._trashed = !!t; return f; };
        driveItems.set(id, f);
        return f;
      },
      getFolderById(id) {
        const f = driveItems.get(id);
        if (!f) throw new Error('No item with the given ID could be found.');
        return f;
      },
      getFileById(id) {
        const f = driveItems.get(id);
        if (!f) throw new Error('No item with the given ID could be found.');
        return f;
      },
    },
    ContentService: {
      MimeType: { JSON: 'application/json', TEXT: 'text/plain' },
      createTextOutput(content) {
        return {
          _mime: 'text/plain',
          setMimeType(m) { this._mime = m; return this; },
          getContent: () => content,
          getMimeType() { return this._mime; },
        };
      },
    },
    UrlFetchApp: {
      // Tests replace __fetchHandler to simulate Google's tokeninfo endpoint.
      fetch(url, options) {
        fetches.push({ url, options });
        const { code, body } = gas.__fetchHandler(url, options || {});
        return { getResponseCode: () => code, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)) };
      },
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cache.has(k) ? cache.get(k) : null),
        put: (k, v) => { cache.set(k, String(v)); },
        remove: (k) => { cache.delete(k); },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        waitLock: () => undefined,
        releaseLock: () => undefined,
      }),
    },
    ScriptApp: {
      getProjectTriggers: () => [...triggers],
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger(fn) {
        const builder = {
          timeBased: () => builder,
          after: () => builder,
          everyDays: () => builder,
          atHour: () => builder,
          create() {
            const t = { getHandlerFunction: () => fn };
            triggers.push(t);
            return t;
          },
        };
        return builder;
      },
    },
    MailApp: {
      getRemainingDailyQuota: () => gas.__mailQuota,
      sendEmail(message) {
        if (gas.__mailQuota < 1) throw new Error('Service invoked too many times for one day: email.');
        gas.__mailQuota -= 1;
        mails.push(message);
      },
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => gas.__ownerEmail }) },
    Logger: { log: (...a) => logs.push(a.join(' ')) },
    console: {
      log: (...a) => logs.push(a.join(' ')),
      info: (...a) => logs.push(a.join(' ')),
      warn: (...a) => logs.push(a.join(' ')),
      error: (...a) => logs.push(a.join(' ')),
    },
    // Test-only handles (not part of Apps Script).
    __props: props,
    __spreadsheets: spreadsheets,
    __drive: driveItems,
    __logs: logs,
    __fetches: fetches,
    __cache: cache,
    __triggers: triggers,
    __mails: mails,
    __mailQuota: 100,
    __ownerEmail: 'owner@example.invalid',
    __fetchHandler: () => ({ code: 500, body: 'no handler' }),
  };
  return gas;
}

module.exports = { createGas, toSigned, toBuffer };

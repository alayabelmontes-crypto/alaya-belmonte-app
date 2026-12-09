'use strict';
/**
 * Loads every backend .gs file into one fresh V8 context with the mocks,
 * the same way Apps Script shares one global scope between files.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createGas } = require('./gas-mocks');

const BACKEND_DIR = path.join(__dirname, '..');

function loadBackend(extraGlobals = {}) {
  const gas = createGas();
  const context = vm.createContext({ ...gas, ...extraGlobals });
  const files = fs
    .readdirSync(BACKEND_DIR)
    .filter((f) => f.endsWith('.gs'))
    .sort();
  for (const file of files) {
    const code = fs.readFileSync(path.join(BACKEND_DIR, file), 'utf8');
    vm.runInContext(code, context, { filename: file });
  }
  return { ctx: context, gas };
}

module.exports = { loadBackend };

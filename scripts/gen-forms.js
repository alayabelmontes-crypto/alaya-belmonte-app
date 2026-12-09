#!/usr/bin/env node
'use strict';
/**
 * Copies the single form definition (app/.../form-config.json) into
 * backend/forms_config.gs so the server validates exactly what the app shows.
 *   node scripts/gen-forms.js          write the file
 *   node scripts/gen-forms.js --check  fail if it is out of date (used in CI)
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'app/src/app/features/applications/form-config.json');
const out = path.join(root, 'backend/forms_config.gs');

const config = JSON.parse(fs.readFileSync(src, 'utf8'));
const content =
  '/**\n * GENERATED from app/src/app/features/applications/form-config.json by scripts/gen-forms.js.\n' +
  ' * Do not edit by hand: change the JSON, then run `node scripts/gen-forms.js`.\n */\n' +
  'var FORM_CONFIG = ' + JSON.stringify(config, null, 2) + ';\n';

if (process.argv.includes('--check')) {
  const current = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (current !== content) {
    console.error('backend/forms_config.gs is out of date. Run: node scripts/gen-forms.js');
    process.exit(1);
  }
  console.log('forms_config.gs is up to date.');
} else {
  fs.writeFileSync(out, content);
  console.log('Wrote ' + path.relative(root, out));
}

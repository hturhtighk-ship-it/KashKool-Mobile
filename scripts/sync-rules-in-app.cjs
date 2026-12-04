'use strict';

/*
 * Keeps the Firestore rules shown inside the app identical to the rules
 * file that is actually deployed.
 *
 *   node scripts/sync-rules-in-app.cjs          write the rules into index.html
 *   node scripts/sync-rules-in-app.cjs --check  fail if index.html is out of date
 */

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const rulesPath = path.join(root, 'firestore.rules');
const htmlPath = path.join(root, 'index.html');

function escapeHtml(value) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* The long explanation at the top of the rules file is useful in the repo
   but would flood the settings dialog, so only the rules themselves travel
   into the app. */
function stripLeadingComment(text) {
  const trimmed = text.replace(/^\s+/, '');
  if (!trimmed.startsWith('/*')) return trimmed;
  const end = trimmed.indexOf('*/');
  if (end < 0) return trimmed;
  return trimmed.slice(end + 2).replace(/^\s+/, '');
}

function buildBlock(rules) {
  return '<pre id="cloudRulesText">' + escapeHtml(stripLeadingComment(rules)) + '</pre>';
}

function main() {
  const checkOnly = process.argv.includes('--check');
  if (!fs.existsSync(rulesPath)) {
    console.error('FAIL firestore.rules is missing');
    process.exitCode = 1;
    return;
  }

  const rules = fs.readFileSync(rulesPath, 'utf8');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const block = buildBlock(rules);
  const pattern = /<pre id="cloudRulesText">[\s\S]*?<\/pre>/;

  if (!pattern.test(html)) {
    console.error('FAIL index.html has no <pre id="cloudRulesText"> block');
    process.exitCode = 1;
    return;
  }

  const current = html.match(pattern)[0];
  if (current === block) {
    console.log('OK   in-app Firestore rules match firestore.rules');
    return;
  }

  if (checkOnly) {
    console.error('FAIL in-app Firestore rules differ from firestore.rules');
    console.error('     run: node scripts/sync-rules-in-app.cjs');
    process.exitCode = 1;
    return;
  }

  fs.writeFileSync(htmlPath, html.replace(pattern, block), 'utf8');
  console.log('OK   in-app Firestore rules updated from firestore.rules');
}

main();

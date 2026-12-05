'use strict';

/*
 * KashKool — asset measurement and budget
 * ----------------------------------------
 * The application is a pile of plain files, so nothing stops a file from
 * quietly growing every week. This script measures what the page really
 * loads and compares it with a recorded baseline.
 *
 *   node scripts/measure-assets.cjs           measure and compare
 *   node scripts/measure-assets.cjs --update  accept the current sizes
 *   node scripts/measure-assets.cjs --json    print the numbers as JSON
 */

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const BUDGET_PATH = path.join(root, 'scripts', 'asset-budget.json');
const DEFAULT_ALLOWED_GROWTH = 0.15;

function indexReferences() {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const refs = [];
  for (const match of html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
    refs.push(match[1]);
  }
  for (const match of html.matchAll(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)) {
    const href = match[1];
    if (/\.(?:css|js)$/i.test(href)) refs.push(href);
  }
  return refs
    .filter((ref) => !/^(?:https?:|data:|\/\/|#)/i.test(ref))
    .map((ref) => ref.replace(/^\.\//, ''));
}

function normalizedByteLength(content) {
  // Git may check text files out with CRLF on Windows. Count their canonical
  // LF form so the same source has the same budget on every CI platform.
  const crlf = String.fromCharCode(13) + String.fromCharCode(10);
  const lf = String.fromCharCode(10);
  const cr = String.fromCharCode(13);
  const normalized = String(content).split(crlf).join(lf).split(cr).join(lf);
  return Buffer.byteLength(normalized, 'utf8');
}

function measure() {
  const files = [];
  for (const ref of indexReferences()) {
    const absolute = path.join(root, ref);
    if (!fs.existsSync(absolute)) continue;
    const content = fs.readFileSync(absolute, 'utf8');
    files.push({ file: ref, bytes: normalizedByteLength(content) });
  }
  files.sort((a, b) => b.bytes - a.bytes);
  const total = files.reduce((sum, item) => sum + item.bytes, 0);
  return { files, total, count: files.length };
}

function readBudget() {
  try {
    const budget = JSON.parse(fs.readFileSync(BUDGET_PATH, 'utf8'));
    return {
      allowedGrowth: Number.isFinite(budget.allowedGrowth)
        ? budget.allowedGrowth
        : DEFAULT_ALLOWED_GROWTH,
      files: budget.files && typeof budget.files === 'object' ? budget.files : {},
    };
  } catch (e) {
    return { allowedGrowth: DEFAULT_ALLOWED_GROWTH, files: {} };
  }
}

function writeBudget(result) {
  const budget = {
    allowedGrowth: readBudget().allowedGrowth,
    files: Object.fromEntries(result.files.map((item) => [item.file, item.bytes])),
  };
  fs.writeFileSync(BUDGET_PATH, JSON.stringify(budget, null, 2) + '\n', 'utf8');
  return budget;
}

/* Files that grew past the allowed margin are reported. */
function compare(result, budget) {
  const allowed = budget.allowedGrowth;
  const grown = [];
  for (const item of result.files) {
    const previous = budget.files[item.file];
    if (!previous) continue;
    if (item.bytes <= previous) continue;
    const growth = (item.bytes - previous) / previous;
    if (growth > allowed) {
      grown.push({
        file: item.file,
        previous,
        current: item.bytes,
        growth: Math.round(growth * 1000) / 10,
      });
    }
  }
  return grown;
}

function kilobytes(bytes) {
  return Math.round((bytes / 1024) * 10) / 10;
}

function main() {
  const args = process.argv.slice(2);
  const result = measure();

  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (args.includes('--update')) {
    writeBudget(result);
    console.log(`OK   asset budget updated (${result.count} files, ${kilobytes(result.total)} KB)`);
    return;
  }

  console.log('KashKool asset report');
  console.log('----------------------');
  for (const item of result.files) {
    console.log(`${String(kilobytes(item.bytes)).padStart(9)} KB  ${item.file}`);
  }
  console.log('----------------------');
  console.log(`${String(result.count).padStart(9)} files  ${kilobytes(result.total)} KB total`);

  const budget = readBudget();
  const grown = compare(result, budget);
  if (!grown.length) {
    console.log(`OK   every file stays inside the ${Math.round(budget.allowedGrowth * 100)}% budget`);
    return;
  }
  console.error('FAIL files grew past the budget:');
  for (const item of grown) {
    console.error(
      `     ${item.file}: ${kilobytes(item.previous)} KB -> ${kilobytes(item.current)} KB (+${item.growth}%)`,
    );
  }
  console.error('     run: node scripts/measure-assets.cjs --update   (only when the growth is intended)');
  process.exitCode = 1;
}

module.exports = { measure, compare, readBudget, writeBudget, indexReferences, normalizedByteLength, BUDGET_PATH };

if (require.main === module) main();

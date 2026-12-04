'use strict';

/*
 * Builds the folder Cloudflare publishes.
 *   node scripts/collect-web-assets.cjs
 *
 * The web app is plain files with no build step, so "building" means copying
 * the shell (index.html, the service worker, the web manifest) and the whole
 * assets/ tree into web/. Nothing else (tests, scripts, the Electron code,
 * the Firestore rules) reaches the public site.
 */

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'web');
const outName = path.basename(outDir);

const SHELL_FILES = ['index.html', 'kashkool-sw.js', 'kashkool.webmanifest'];
const TREES = ['assets'];

function toPosix(relativePath) {
  return relativePath.split(path.sep).join('/');
}

function copyFile(relativePath) {
  const from = path.join(root, relativePath);
  const to = path.join(outDir, relativePath);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  return toPosix(relativePath);
}

function copyTree(relativeDir) {
  const from = path.join(root, relativeDir);
  const copied = [];
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const relativePath = toPosix(path.join(relativeDir, entry.name));
    if (entry.isDirectory()) copied.push(...copyTree(relativePath));
    else copied.push(copyFile(relativePath));
  }
  return copied;
}

/* The service worker precaches a list of files. Every one of them has to be
   inside the published folder, otherwise the app starts offline-broken. */
function serviceWorkerShellFiles() {
  const source = fs.readFileSync(path.join(root, 'kashkool-sw.js'), 'utf8');
  const match = source.match(/const\s+SHELL_FILES\s*=\s*\[([\s\S]*?)\];/);
  if (!match) return [];
  return [...match[1].matchAll(/'([^']+)'/g)]
    .map(entry => entry[1])
    .filter(entry => entry.startsWith('./') && entry.length > 2)
    .map(entry => entry.slice(2));
}

function main() {
  if (path.dirname(outDir) !== root || outName !== 'web') {
    console.error('Refusing to clean anything outside the project web folder.');
    process.exit(1);
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  const copied = new Set();
  for (const file of SHELL_FILES) copied.add(copyFile(file));
  for (const tree of TREES) for (const file of copyTree(tree)) copied.add(file);

  const missing = serviceWorkerShellFiles().filter(file => !copied.has(file));
  if (missing.length) {
    console.error('These service worker files are missing from the web bundle:');
    for (const file of missing) console.error('  - ' + file);
    process.exit(1);
  }

  let total = 0;
  for (const file of copied) total += fs.statSync(path.join(outDir, file)).size;
  console.log(
    `Web bundle ready: ${copied.size} files, ${Math.round(total / 1024)} KiB in ${outName}/`
  );
}

main();

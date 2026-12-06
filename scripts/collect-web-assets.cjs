'use strict';

/*
 * Builds the folder Cloudflare publishes.
 *   node scripts/collect-web-assets.cjs
 *
 * The web app is plain files with no build step, so "building" means copying
 * the shell (index.html, the service worker, the web manifest) and the whole
 * assets/ tree into web/. Nothing else (tests, scripts, the Electron code,
 * the Firestore rules) reaches the public site.
 *
 * The build also stamps the copied service worker with a hash of the shell.
 * The worker only re-installs when its own bytes change, so a build that
 * changes index.html or a script has to change the worker too, otherwise the
 * installed app keeps serving the shell it cached during the first run.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'web');
const outName = path.basename(outDir);

const SHELL_FILES = ['index.html', 'kashkool-sw.js', 'kashkool.webmanifest'];
const TREES = ['assets'];

/* The worker carries this placeholder until the build gives it a real stamp. */
const STAMP_PLACEHOLDER = 'BUILDSTAMP';

/* The files whose content decides the identity of the offline cache. The
   desktop server uses the same list, see desktop/main.cjs. */
const STAMP_FILES = ['index.html', 'kashkool-sw.js', 'kashkool.webmanifest'];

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

/* Every style and script of the app is part of the offline shell, so every
   one of them has to move the cache identity when it changes. */
function listShellAssets() {
  const found = [];
  const walk = (directory, prefix) => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const relativePath = prefix ? prefix + '/' + entry.name : entry.name;
      if (entry.isDirectory()) walk(path.join(directory, entry.name), relativePath);
      else if (/\.(?:css|js)$/i.test(entry.name)) found.push(relativePath);
    }
  };
  walk(path.join(root, 'assets'), 'assets');
  return found.sort();
}

/* The shell as a list of path and content pairs. The order does not matter,
   computeShellStamp sorts the list itself. */
function shellStampEntries() {
  const files = STAMP_FILES.concat(listShellAssets()).sort();
  return files.map(relativePath => ({
    path: relativePath,
    content: fs.readFileSync(path.join(root, relativePath)),
  }));
}

/* A short hash of the shell. The same shell always produces the same stamp,
   and any change in any shell file produces a different one. */
function computeShellStamp(entries) {
  const hash = crypto.createHash('sha256');
  const sorted = entries.slice().sort((left, right) => {
    if (left.path === right.path) return 0;
    return left.path < right.path ? -1 : 1;
  });
  for (const entry of sorted) {
    hash.update(entry.path);
    hash.update('\u0000');
    hash.update(entry.content);
    hash.update('\u0000');
  }
  return hash.digest('hex').slice(0, 8);
}

/* Write the real stamp into the copied worker. A published worker with the
   placeholder left in it would never invalidate its cache. */
function stampServiceWorker(stamp) {
  const workerPath = path.join(outDir, 'kashkool-sw.js');
  const source = fs.readFileSync(workerPath, 'utf8');
  const placeholders = source.split(STAMP_PLACEHOLDER).length - 1;
  if (placeholders !== 1) {
    console.error(
      `The service worker must carry exactly one ${STAMP_PLACEHOLDER} placeholder (found ${placeholders}).`
    );
    process.exit(1);
  }

  const stamped = source.replace(STAMP_PLACEHOLDER, stamp);
  if (stamped.includes(STAMP_PLACEHOLDER)) {
    console.error('The service worker still carries the build placeholder after stamping.');
    process.exit(1);
  }
  if (!/const CACHE_NAME = 'kashkool-shell-[0-9][0-9A-Za-z.+-]*-[0-9a-f]{8}';/.test(stamped)) {
    console.error('The stamped service worker does not carry a version and a content stamp.');
    process.exit(1);
  }

  fs.writeFileSync(workerPath, stamped, 'utf8');
  return stamped;
}

/* The worker and package.json have to agree on the release, otherwise the
   cache identity of two releases of the same version would collide. */
function checkReleaseVersion() {
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  const source = fs.readFileSync(path.join(root, 'kashkool-sw.js'), 'utf8');
  if (!source.includes(`const CACHE_NAME = 'kashkool-shell-${version}-`)) {
    console.error(`The service worker cache version does not match package.json (${version}).`);
    process.exit(1);
  }
  return version;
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

  checkReleaseVersion();
  const stamp = computeShellStamp(shellStampEntries());
  stampServiceWorker(stamp);

  let total = 0;
  for (const file of copied) total += fs.statSync(path.join(outDir, file)).size;
  console.log(
    `Web bundle ready: ${copied.size} files, ${Math.round(total / 1024)} KiB in ${outName}/ (shell ${stamp})`
  );
}

module.exports = {
  STAMP_PLACEHOLDER,
  STAMP_FILES,
  computeShellStamp,
  listShellAssets,
  shellStampEntries,
  serviceWorkerShellFiles,
};

if (require.main === module) main();

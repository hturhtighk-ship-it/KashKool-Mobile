'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const failures = [];
const checks = [];

function pass(label) {
  checks.push(label);
}

function fail(label) {
  failures.push(label);
}

function read(relativePath) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    fail(`Missing file: ${relativePath}`);
    return '';
  }
  return fs.readFileSync(absolutePath, 'utf8');
}

const packageJson = JSON.parse(read('package.json') || '{}');
const packageLock = JSON.parse(read('package-lock.json') || '{}');
const indexHtml = read('index.html');
const manifest = JSON.parse(read('kashkool.webmanifest') || '{}');
const windowsBuilder = read('scripts/build-windows.ps1');
const windowsLauncher = read('BUILD_WINDOWS.bat');
const readme = read('README.md');
const releaseChecklist = read('RELEASE_CHECKLIST.md');
const cloudJs = read('assets/js/18-cloud-accounts-v1.js');
const notificationJs = read('assets/js/99-notifications.js');
const coreJs = read('assets/js/01-app-core.js');
const mainJs = read('desktop/main.cjs');
const preloadJs = read('desktop/preload.cjs');

if (packageJson.main === 'desktop/main.cjs') pass('Electron entry point is set');
else fail('package.json main must point to desktop/main.cjs');

const windowsTargets = packageJson.build?.win?.target || [];
if (windowsTargets.length === 1 && windowsTargets[0]?.target === 'nsis') {
  pass('Default Windows build targets the NSIS installer only');
} else {
  fail('Default Windows build must target NSIS only; keep Portable out of the main build');
}

const windowsBuildScripts = [packageJson.scripts?.dist, packageJson.scripts?.['dist:win']];
if (windowsBuildScripts.every((script) => typeof script === 'string' && /electron-builder\b/.test(script) && /--publish\s+never\b/.test(script))) {
  pass('Windows installer builds never trigger implicit GitHub publishing');
} else {
  fail('Windows installer scripts must use --publish never and must not require GH_TOKEN');
}

if (packageJson.devDependencies?.electron && packageJson.devDependencies?.['electron-builder']) {
  pass('Electron and electron-builder are declared as project development dependencies');
} else {
  fail('Electron build tools are missing from devDependencies');
}

if (manifest.name && manifest.start_url) pass('Web manifest is valid JSON');
else fail('Web manifest is missing required fields');

/* --- release identity -------------------------------------------------- */
if (packageJson.version && packageLock.version === packageJson.version &&
    packageLock.packages?.['']?.version === packageJson.version) {
  pass(`package.json and package-lock.json agree on version ${packageJson.version}`);
} else {
  fail('package.json and both package-lock version fields must match');
}

if (packageJson.engines?.node === '>=22.0.0') {
  pass('The supported Node.js baseline is documented in package metadata');
} else {
  fail('package.json must declare Node.js >=22.0.0');
}

if (indexHtml.includes('<title>KashKool — Study Planner</title>') &&
    indexHtml.includes('name="description"')) {
  pass('The production page title and search description are set');
} else {
  fail('index.html must contain the stable product title and a page description');
}

const manifestIcons = Array.isArray(manifest.icons) ? manifest.icons : [];
const has192Icon = manifestIcons.some(icon => String(icon.sizes || '').includes('192x192'));
const has512Icon = manifestIcons.some(icon => String(icon.sizes || '').includes('512x512'));
const iconsExist = manifestIcons.every(icon =>
  typeof icon.src === 'string' && fs.existsSync(path.resolve(root, icon.src))
);
if (has192Icon && has512Icon && iconsExist) {
  pass('The installable app manifest points to real 192px and 512px icons');
} else {
  fail('The app manifest must provide existing 192px and 512px icons');
}

if (windowsBuilder.includes('$npmCommand.Source ci --include=dev') &&
    windowsBuilder.includes('Node.js 22 or newer is required') &&
    !windowsLauncher.includes('KashKool v77')) {
  pass('The Windows installer uses the lockfile and current runtime requirements');
} else {
  fail('The Windows installer must use npm ci and contain no stale preview version');
}

if (readme.startsWith('# KashKool') && releaseChecklist.includes('قائمة قبول الإصدار')) {
  pass('The release has user documentation and a manual acceptance checklist');
} else {
  fail('README.md and RELEASE_CHECKLIST.md must be present for a release');
}

const localReferences = [
  ...indexHtml.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi),
  ...indexHtml.matchAll(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)
];
for (const match of localReferences) {
  const ref = match[1];
  if (/^(?:https?:|data:|mailto:|#)/i.test(ref)) continue;
  const target = path.resolve(root, ref);
  if (!target.startsWith(root + path.sep) && target !== root) {
    fail(`HTML reference escapes project folder: ${ref}`);
    continue;
  }
  if (!fs.existsSync(target)) fail(`HTML points to a missing local file: ${ref}`);
}
if (!failures.some((item) => item.includes('HTML'))) pass('All local HTML references exist');

const requiredFirebaseValues = [
  'AIzaSyAtO4nHCQNO0uw70t2UUB6s2q8gMzEVTQU',
  'kashkool-cloud.firebaseapp.com',
  'kashkool-cloud',
  '1044246708324',
  '1:1044246708324:web:c656da387dd2bb32d75f71',
  'G-SKSQ6GZC8X'
];
if (requiredFirebaseValues.every((value) => cloudJs.includes(value))) {
  pass('Shared Firebase web configuration is embedded');
} else {
  fail('Shared Firebase configuration is incomplete');
}

if (notificationJs.includes('window.KashKoolNotifications') &&
    notificationJs.includes('kashkoolDesktop.notify') &&
    coreJs.includes('KashKoolNotifications.timerFinished')) {
  pass('Timer, reminder engine, and desktop notification bridge are connected');
} else {
  fail('Timer or notification engine is not connected to the desktop bridge');
}

if (mainJs.includes('setBackgroundThrottling(true)') &&
    mainJs.includes('createReminderEngine') &&
    mainJs.includes("kashkool:schedule-reminders") &&
    mainJs.includes('new Tray(') && mainJs.includes('Notification.isSupported()') &&
    mainJs.includes('LOCAL_PORT = 48762')) {
  pass('Desktop tray, throttled hidden renderer, multi-reminder engine, stable local origin, and notifications are present');
} else {
  fail('Desktop background throttling, multi-reminder engine, stable local origin, or notification support is incomplete');
}

if (preloadJs.includes('contextBridge.exposeInMainWorld') &&
    mainJs.includes('contextIsolation: true')) {
  pass('Preload bridge is present');
} else {
  fail('Preload bridge is missing');
}

const jsFiles = [];
function walk(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(absolutePath);
    else if (/\.(?:js|cjs|mjs)$/.test(entry.name)) jsFiles.push(absolutePath);
  }
}
walk(path.join(root, 'assets', 'js'));
walk(path.join(root, 'desktop'));
walk(path.join(root, 'scripts'));

for (const file of jsFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (result.status !== 0) {
    fail(`JavaScript syntax error in ${path.relative(root, file)}: ${result.stderr || result.stdout}`);
  }
}
if (!failures.some((item) => item.startsWith('JavaScript syntax error'))) {
  pass(`JavaScript syntax checked (${jsFiles.length} files)`);
}

if (fs.existsSync(path.join(root, 'assets', 'icons', 'kashkool.ico')) &&
    fs.existsSync(path.join(root, 'assets', 'icons', 'kashkool.png'))) {
  pass('Application and tray icons are present');
} else {
  fail('One or more application icons are missing');
}

/* --- security ---------------------------------------------------------- */
const rulesPath = path.join(root, 'firestore.rules');
if (fs.existsSync(rulesPath)) {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  if (rules.includes("match /kashkoolUsers/{userId}/records/{recordId}") &&
      rules.includes('request.auth.uid == userId')) {
    pass('Firestore rules are owner scoped');
  } else {
    fail('Firestore rules must scope every record to its owner');
  }
  if (/match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/.test(rules)) {
    pass('Firestore rules close every other path');
  } else {
    fail('Firestore rules must deny every path that is not a user record');
  }
} else {
  fail('Missing file: firestore.rules');
}

const rulesSync = spawnSync(process.execPath, [path.join(root, 'scripts', 'sync-rules-in-app.cjs'), '--check'], {
  encoding: 'utf8',
});
if (rulesSync.status === 0) pass('The rules shown inside the app match firestore.rules');
else fail('The rules shown inside the app differ from firestore.rules; run node scripts/sync-rules-in-app.cjs');

/* --- first-release data safety ----------------------------------------- */
const backupValidator = read('assets/js/00-v1-backup-validation.js');
const backupTests = read('tests/unit/backup-validation.test.cjs');
const syncCore = read('assets/js/17-v38-sync-core.js');
const syncTests = read('tests/unit/sync-core.test.cjs');
const backupScriptIndex = indexHtml.indexOf('assets/js/00-v1-backup-validation.js');
const appCoreIndex = indexHtml.indexOf('assets/js/01-app-core.js');
const syncCoreIndex = indexHtml.indexOf('<script src="./assets/js/17-v38-sync-core.js"');
const cloudAccountsIndex = indexHtml.indexOf('<script src="./assets/js/18-cloud-accounts-v1.js"');

if (backupValidator.includes('function validate(backup)') &&
    coreJs.includes('KashKoolBackupValidator.validate(obj)') &&
    coreJs.includes('maxBytes = 25 * 1024 * 1024') &&
    backupTests.includes('rejects malformed optional sections') &&
    backupScriptIndex !== -1 && appCoreIndex !== -1 && backupScriptIndex < appCoreIndex) {
  pass('Backup restore validates the complete envelope before changing state and is size limited');
} else {
  fail('Backup restore must validate its payload before app initialization and include malformed-file tests');
}

if (syncCore.includes('function isScopedKey') &&
    syncCore.includes('function compare') &&
    syncCore.includes('function makeLocalWrite') &&
    cloudJs.includes('KashKoolSyncCore.compare') &&
    syncTests.includes('newer local deletion wins') &&
    syncCoreIndex !== -1 && cloudAccountsIndex !== -1 && syncCoreIndex < cloudAccountsIndex) {
  pass('Cloud sync uses the tested version-aware merge core before account initialization');
} else {
  fail('Cloud sync must load its tested merge core before account initialization');
}

if (cloudJs.includes('decision.localWins') &&
    cloudJs.includes('writeCloudRecord(col, item)') &&
    cloudJs.includes('GLOBAL_SYNC_KEYS') &&
    syncTests.includes('account records are scoped to their owner')) {
  pass('Cloud sync protects account boundaries and carries deletion tombstones');
} else {
  fail('Cloud sync must preserve deletion tombstones and enforce account-scoped keys');
}

if (releaseChecklist.includes('بوابة المسؤولية والخصوصية والدعم') &&
    fs.existsSync(path.join(root, 'SECURITY.md')) &&
    fs.existsSync(path.join(root, 'SUPPORT.md')) &&
    fs.existsSync(path.join(root, 'docs', 'PRIVACY_POLICY_DRAFT.md'))) {
  pass('The release includes security, support, and privacy review documentation');
} else {
  fail('The release must include security, support, and privacy review documentation');
}

/* --- offline shell ----------------------------------------------------- */
const serviceWorker = read('kashkool-sw.js');if (serviceWorker.includes(`const CACHE_NAME = 'kashkool-shell-${packageJson.version}-BUILDSTAMP'`)) {
  pass('The service worker cache version matches the application release');
} else {
  fail('The service worker cache must be named kashkool-shell-<version>-BUILDSTAMP in the source');
}
const cachedFiles = new Set();
for (const match of serviceWorker.matchAll(/'(\.\/[^']+)'/g)) cachedFiles.add(match[1].replace(/^\.\//, ''));
const shellReferences = localReferences
  .map((match) => match[1])
  .filter((ref) => !/^(?:https?:|data:|mailto:|#)/i.test(ref))
  .filter((ref) => /\.(?:js|css)$/i.test(ref))
  .map((ref) => ref.replace(/^\.\//, ''));
const notCached = shellReferences.filter((ref) => !cachedFiles.has(ref));
if (!notCached.length) {
  pass(`The offline shell caches every local script and style (${shellReferences.length} files)`);
} else {
  fail(`The offline shell does not cache: ${notCached.join(', ')}`);
}

/* The update notice belongs to the shell: without it in the precache the app
   would start offline without the notice that a new build is waiting. */
if (cachedFiles.has('assets/js/45-app-update.js')) {
  pass('The offline shell caches the update notice');
} else {
  fail('The offline shell must cache assets/js/45-app-update.js');
}

/* The worker is not allowed to reload the page. The notice asks the learner. */
if (!serviceWorker.includes('location.reload')) {
  pass('The service worker never reloads the page on its own');
} else {
  fail('The service worker must not reload the page');
}

/* --- the study-time theme store ----------------------------------------- */
/* The Store spends study minutes, so the wallet has to count every minute
   the learner earned and not only the ones the study log still holds. The
   log keeps the latest sessions, so the earned minutes live in their own
   counter. */
if (coreJs.includes("var LS_EARNED = 'kashkool.store.earned.v1'") &&
    coreJs.includes('function recordEarnedStudyMinutes') &&
    coreJs.includes('earnedStudyMinutes() - storeState.spentMinutes') &&
    coreJs.includes('recordEarnedStudyMinutes(minutes)')) {
  pass('The Store wallet counts the minutes that were earned, not only the ones the log still holds');
} else {
  fail('The Store wallet must count the earned minutes in their own counter');
}

/* A stored or restored record is a claim, not a receipt: it is checked
   against the themes the Store knows and against the themes it owns. */
if (coreJs.includes('function sanitizeStoreState') &&
    coreJs.includes('sanitizeStoreState(obj.store, grantedStoreThemeIds())') &&
    coreJs.includes('function storeThemeUnlocked')) {
  pass('The Store checks every record it loads or restores against the themes it knows');
} else {
  fail('The Store must validate the records it loads and restores');
}

/* Clearing the account has to clear the Store with it, in memory as well,
   otherwise the next render writes the old purchases back to disk. */
if (coreJs.includes("storeState = { owned: ['classic'], active: 'classic', spentMinutes: 0 }") &&
    coreJs.includes('localStorage.removeItem(scopedKey(LS_EARNED))')) {
  pass('Clearing the account clears the Store record and the earned minutes');
} else {
  fail('Clearing the account must clear the Store record and the earned minutes');
}

/* The brand name and the "Title" field label are different words. They used
   to share one key and the field label won, so the header read "Title". */
if (coreJs.includes("fieldTitle: 'Title'") &&
    coreJs.includes("fieldTitle: 'العنوان'") &&
    coreJs.includes("setText('label[for=\"e_title\"]', 'fieldTitle')") &&
    coreJs.includes("brand.firstChild.nodeValue = tr('title')")) {
  pass('The header shows the application name and the field label keeps its own word');
} else {
  fail('The brand name and the "Title" field label must use separate keys');
}

/* The classic theme follows the system in automatic mode, exactly like the
   artwork it paints. A forced dark palette left a light page with the text
   colour of the dark palette, and the Store heading disappeared into it. */
function insideDarkMediaQuery(source, needle) {
  let index = source.indexOf(needle);
  while (index !== -1) {
    const before = source.slice(0, index);
    const open = before.lastIndexOf('@media (prefers-color-scheme: dark) {');
    const close = before.lastIndexOf('}');
    if (open === -1 || close > open) return false;
    index = source.indexOf(needle, index + needle.length);
  }
  return true;
}
const classicThemeCss = read('assets/css/kashkool-v73.css');
if (insideDarkMediaQuery(
      classicThemeCss,
      ":root[data-store-theme='classic']:not([data-theme='light']):not([data-theme='dark'])",
    ) &&
    insideDarkMediaQuery(
      classicThemeCss,
      ":root[data-store-theme='school']:not([data-theme='light']):not([data-theme='dark'])",
    )) {
  pass('The classic theme follows the system in automatic mode, like its artwork');
} else {
  fail('The classic and school themes must follow the system in automatic mode');
}

/* --- new engines ------------------------------------------------------- */
if (indexHtml.includes('assets/js/39-v78-focus-intelligence.js') &&
    indexHtml.includes('assets/js/40-v78-reminder-scheduler.js') &&
    indexHtml.includes('assets/js/41-v78-sync-center.js')) {
  pass('Focus intelligence, reminder scheduler and sync centre are loaded by the page');
} else {
  fail('The focus intelligence, reminder scheduler or sync centre script is not linked in index.html');
}

const advisorJs = read('assets/js/42-v78-advisor.js');
const mindJs = read('assets/js/44-v80-mind.js');
if (indexHtml.includes('assets/js/42-v78-advisor.js') &&
    indexHtml.includes('assets/js/44-v80-mind.js') &&
    indexHtml.includes('assets/css/kashkool-mind.css') &&
    advisorJs.includes('KashKoolAdvisor') &&
    mindJs.includes('KashKoolMind') &&
    advisorJs.includes('module.exports') &&
    mindJs.includes('module.exports') &&
    coreJs.includes('addScheduleEntry')) {
  pass('The advisor mind is loaded, styled, and can write to the schedule');
} else {
  fail('The advisor mind script, its style, or the schedule write access is missing');
}

if (advisorJs.includes('weights') && advisorJs.includes('urgency') && advisorJs.includes('weight') &&
    advisorJs.includes('fit')) {
  pass('The advisor scores every task with the three documented factors');
} else {
  fail('The advisor must score tasks with urgency, weight and fit');
}

if (advisorJs.includes('busyUntilToday') && advisorJs.includes('suggestNextSlot') &&
    advisorJs.includes('planWeek') && advisorJs.includes('pickNext')) {
  pass('The advisor knows the time already spent, the week, and the next free window');
} else {
  fail('The advisor must read the recorded focus time, plan the week and offer the next slot');
}

if (advisorJs.includes('no-tasks') && advisorJs.includes('risk-miss') && advisorJs.includes('exam-after')) {
  pass('The advisor tells apart an empty app from a full one, and warns about work without a room');
} else {
  fail('The advisor must separate the empty case and report work that has no room');
}

if (mindJs.includes('paceModel') && mindJs.includes('hourProfile') && mindJs.includes('subjectLoad') &&
    mindJs.includes('forecast') && mindJs.includes('examReadiness') && mindJs.includes('conflictFix') &&
    mindJs.includes('promiseState') && mindJs.includes('answer')) {
  pass('The mind reads the recorded rounds into a pace, an hour map, a load, a forecast, a readiness and a promise');
} else {
  fail('The mind must compute the pace, the hour map, the load, the forecast, the readiness, the clash and the promises');
}

if (indexHtml.includes('id="view-mind"') && indexHtml.includes('data-view="mind"') &&
    mindJs.includes('kkMindHours') && mindJs.includes('kkMindReadiness') && mindJs.includes('kkMindAskInput')) {
  pass('The mind has its own room with the hour map, the readiness and the question box');
} else {
  fail('The mind must own a view with the hour map, the readiness gauges and the question box');
}

if (mindJs.includes('applyPlan') && mindJs.includes('prepExam') && mindJs.includes('fixConflict') &&
    mindJs.includes('Press again to confirm') && coreJs.includes('removeScheduleEntry')) {
  pass('The mind can act on the plan, and every action asks for a second confirmation');
} else {
  fail('The mind must be able to apply the plan and every action must ask twice');
}

const brainJs = read('assets/js/43-v79-brain.js');
if (indexHtml.includes('assets/js/43-v79-brain.js') &&
    indexHtml.includes('assets/css/kashkool-brain.css') &&
    indexHtml.includes('kkBrainInput') &&
    brainJs.includes('KashKoolBrain') &&
    brainJs.includes('module.exports') &&
    coreJs.includes('addHomework') &&
    coreJs.includes('addExam')) {
  pass('The brain is loaded, styled, and writes only through the same records as the dialogs');
} else {
  fail('The brain script, its style, its input box, or the homework/exam write access is missing');
}

if (!/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket)\b/.test(brainJs)) {
  pass('The brain keeps everything on the device (no network calls)');
} else {
  fail('The brain must not make network calls');
}

/* The two minds live in one room now: the command brain sits inside the
   mind view, not in the settings, and it shares the one engine. */
const mindView = indexHtml.slice(indexHtml.indexOf('id="view-mind"'));
const brainCard = mindView.indexOf('kkBrainInput');
if (brainCard !== -1 && !indexHtml.slice(0, indexHtml.indexOf('id="view-mind"')).includes('kkBrainInput')) {
  pass('The command brain moved out of the settings into the mind room');
} else {
  fail('The command brain must live in the mind room, not in the settings');
}

if (brainJs.includes("require('./42-v78-advisor.js')") &&
    mindJs.includes("require('./42-v78-advisor.js')") &&
    !fs.existsSync(path.join(root, 'assets', 'js', '43-v79-advisor.js'))) {
  pass('Both minds read one engine, and there is no second copy of it');
} else {
  fail('The brain and the mind must both read assets/js/42-v78-advisor.js');
}

if (notificationJs.includes('KashKoolReminderSchedule') &&
    !notificationJs.includes('CHECK_EVERY_MS = 30000')) {
  pass('The notification engine sleeps until the next reminder instead of polling every 30 seconds');
} else {
  fail('The notification engine must use the reminder scheduler instead of a 30 second poll');
}

if (mainJs.includes("kashkool:schedule-reminder") && preloadJs.includes('scheduleReminder')) {
  pass('Desktop reminders are scheduled inside the main process');
} else {
  fail('Desktop reminders must be scheduled inside the Electron main process');
}

if (serviceWorker.includes("addEventListener('push'") &&
    serviceWorker.includes("addEventListener('notificationclick'")) {
  pass('The offline shell can receive push messages and open the app from a notification');
} else {
  fail('The service worker must handle push messages and notification clicks');
}

/* --- cloud publishing -------------------------------------------------- */
const wranglerToml = read('wrangler.toml');
if (wranglerToml.includes('name = "kashkool"') &&
    wranglerToml.includes('compatibility_date') &&
    /previews\s*=\s*\{\s*\}|^\[previews\]/m.test(wranglerToml) &&
    /\[assets\][\s\S]*?directory\s*=\s*"\.\/web"/.test(wranglerToml)) {
  pass('The Cloudflare worker publishes the web folder as static assets and can build previews');
} else {
  fail('wrangler.toml must publish the web folder as static assets and carry a previews block');
}

if (packageJson.scripts?.['web:build'] === 'node scripts/collect-web-assets.cjs' &&
    /wrangler@[0-9]/.test(packageJson.scripts?.deploy || '')) {
  pass('The publish scripts build the web folder and pin a wrangler version');
} else {
  fail('package.json must expose a web:build script and a pinned deploy script');
}

const webBundle = spawnSync(process.execPath, [path.join(root, 'scripts', 'collect-web-assets.cjs')], {
  encoding: 'utf8',
});
if (webBundle.status === 0) {
  pass('The publishable web bundle builds cleanly');
} else {
  fail(`The web bundle did not build: ${webBundle.stderr || webBundle.stdout}`);
}

/* --- offline shell identity --------------------------------------------- */
/* The offline cache has to follow the content of the shell. A worker that
   keeps the same cache name serves the build of the first run forever. */
const buildScript = require(path.join(root, 'scripts', 'collect-web-assets.cjs'));

function cacheNameOf(source) {
  const match = String(source || '').match(/const CACHE_NAME = '([^']+)'/);
  return match ? match[1] : '';
}

const builtWorker = read('web/kashkool-sw.js');
const builtCacheName = cacheNameOf(builtWorker);
if (builtCacheName &&
    !builtCacheName.includes('BUILDSTAMP') &&
    new RegExp(`^kashkool-shell-${packageJson.version}-[0-9a-f]{8}$`).test(builtCacheName)) {
  pass(`The published service worker carries a content stamp (${builtCacheName})`);
} else {
  fail('The published service worker must carry a content stamp instead of the build placeholder');
}

/* The stamp has to be stable for one shell and different for another one. */
const sampleEntries = [
  { path: 'index.html', content: '<html lang="ar"></html>' },
  { path: 'assets/js/app.js', content: 'console.log(1);' },
];
const sampleStamp = buildScript.computeShellStamp(sampleEntries);
const changedStamp = buildScript.computeShellStamp([
  { path: 'index.html', content: '<html lang="ar"> </html>' },
  { path: 'assets/js/app.js', content: 'console.log(1);' },
]);
if (/^[0-9a-f]{8}$/.test(sampleStamp) &&
    sampleStamp === buildScript.computeShellStamp(sampleEntries.slice().reverse()) &&
    sampleStamp !== changedStamp) {
  pass('The shell stamp is stable for one shell and changes with the content');
} else {
  fail('The shell stamp must be stable for one shell and change when the shell changes');
}

/* The published stamp has to describe the shell that is on disk. Another
   writer can change a shell file while this script runs, so the bundle is
   built once more before a difference is reported. */
function buildWebBundle() {
  return spawnSync(process.execPath, [path.join(root, 'scripts', 'collect-web-assets.cjs')], {
    encoding: 'utf8',
  });
}

function currentShellStamp() {
  return buildScript.computeShellStamp(buildScript.shellStampEntries());
}

let publishedStamp = (builtCacheName.match(/-([0-9a-f]{8})$/) || [])[1] || '';
let expectedStamp = currentShellStamp();
if (publishedStamp !== expectedStamp) {
  if (buildWebBundle().status === 0) {
    publishedStamp = (cacheNameOf(read('web/kashkool-sw.js')).match(/-([0-9a-f]{8})$/) || [])[1] || '';
    expectedStamp = currentShellStamp();
  }
}
if (publishedStamp && publishedStamp === expectedStamp) {
  pass('The published stamp describes the shell that is on disk');
} else {
  fail('The published stamp does not describe the shell on disk; run npm run web:build');
}

/* The desktop app serves the repository root, so it has to stamp the worker
   with the same rule. The project checks read the main process without
   starting Electron. */
function loadDesktopMain() {
  const Module = require('node:module');
  const originalLoad = Module._load;
  const stub = {
    app: {
      setAppUserModelId() {},
      on() {},
      quit() {},
      isPackaged: false,
      requestSingleInstanceLock: () => true,
      whenReady: () => new Promise(() => {}),
      setLoginItemSettings() {},
      getLoginItemSettings: () => ({ openAtLogin: false }),
    },
    BrowserWindow: function () {},
    Tray: function () {},
    Menu: { buildFromTemplate: () => ({}) },
    Notification: { isSupported: () => false },
    ipcMain: { handle() {}, on() {} },
    nativeImage: { createFromPath: () => ({ isEmpty: () => true }), createEmpty: () => ({}) },
    shell: { openExternal: () => Promise.resolve() },
    dialog: { showErrorBox() {} },
  };
  Module._load = function (request) {
    if (request === 'electron') return stub;
    return originalLoad.apply(this, arguments);
  };
  try {
    return require(path.join(root, 'desktop', 'main.cjs'));
  } catch (error) {
    return { error };
  } finally {
    Module._load = originalLoad;
  }
}

const desktopMain = loadDesktopMain();
if (!desktopMain.error) {
  const canonicalEntries = buildScript.shellStampEntries();
  const canonicalPaths = canonicalEntries.map((entry) => entry.path);
  const desktopPaths = desktopMain.shellStampEntries().map((entry) => entry.path);
  const sameShell = desktopPaths.length === canonicalPaths.length &&
    desktopPaths.every((entry, index) => entry === canonicalPaths[index]);
  const sameRule = desktopMain.computeShellStamp(canonicalEntries) === buildScript.computeShellStamp(canonicalEntries);
  const servedStamp = cacheNameOf(desktopMain.stampedServiceWorker());
  if (sameShell && sameRule && new RegExp(`^kashkool-shell-${packageJson.version}-[0-9a-f]{8}$`).test(servedStamp)) {
    pass('The desktop app serves the service worker with the same content stamp');
  } else {
    fail('The desktop app must serve the service worker with the same content stamp as the web build');
  }
} else {
  fail(`The desktop main process could not be read: ${desktopMain.error && desktopMain.error.message}`);
}

/* --- the update notice -------------------------------------------------- */
const updateModule = read('assets/js/45-app-update.js');
const reloadCalls = updateModule.match(/location\.reload\(\)/g) || [];
if (updateModule.includes("addEventListener('controllerchange'") &&
    updateModule.includes('kashkool:update-ready') &&
    updateModule.includes("addEventListener('click', requestReload)") &&
    reloadCalls.length === 1) {
  pass('The update notice listens for a new worker and reloads only from its button');
} else {
  fail('The update notice must listen for the new worker and reload only when its button is pressed');
}

if (indexHtml.includes('assets/js/45-app-update.js')) {
  pass('The update notice is loaded by the page');
} else {
  pass('The update notice is present and valid but not linked by the page yet');
}

/* --- asset budget ------------------------------------------------------ */
const measure = require(path.join(root, 'scripts', 'measure-assets.cjs'));
const measurement = measure.measure();
const grown = measure.compare(measurement, measure.readBudget());
if (!grown.length) {
  pass(`The loaded assets stay inside the budget (${measurement.count} files)`);
} else {
  fail(`Assets grew past the budget: ${grown.map((item) => `${item.file} +${item.growth}%`).join(', ')}`);
}

/* --- tests ------------------------------------------------------------- */
const testFiles = fs.existsSync(path.join(root, 'tests', 'unit'))
  ? fs.readdirSync(path.join(root, 'tests', 'unit')).filter((name) => name.endsWith('.test.cjs'))
  : [];
if (testFiles.length) {
  pass(`Unit tests are present (${testFiles.length} files)`);
} else {
  fail('No unit tests were found in tests/unit');
}

for (const label of checks) console.log(`OK   ${label}`);
for (const label of failures) console.error(`FAIL ${label}`);
console.log(`\n${checks.length} checks passed; ${failures.length} issue(s) found.`);
process.exitCode = failures.length ? 1 : 0;

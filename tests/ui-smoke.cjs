'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function startServer() {
  const server = http.createServer((request, response) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname); }
    catch (error) { response.writeHead(400).end(); return; }
    const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const target = path.resolve(ROOT, relative);
    if (target !== ROOT && !target.startsWith(ROOT + path.sep)) {
      response.writeHead(403).end();
      return;
    }
    fs.stat(target, (statError, stats) => {
      if (statError || !stats.isFile()) {
        response.writeHead(404).end('Not found');
        return;
      }
      response.writeHead(200, {
        'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      fs.createReadStream(target).pipe(response);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => {
    resolve({ server, url: 'http://127.0.0.1:' + server.address().port + '/' });
  }));
}

async function main() {
  assert.ok(fs.existsSync(path.join(ROOT, 'index.html')), 'Run npm run web:build before UI smoke tests');
  const { server, url } = await startServer();
  let browser;
  try {
    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const context = await browser.newContext({
      viewport: { width: 1365, height: 900 },
      serviceWorkers: 'block'
    });
    await context.addInitScript(() => {
      localStorage.setItem('kashkool.onboarding.v1.default', JSON.stringify({ done: true }));
    });
    const page = await context.newPage();
    const pageErrors = [];
    const badResponses = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('response', response => {
      if (response.url().startsWith(url) && response.status() >= 400) {
        badResponses.push(response.status() + ' ' + response.url());
      }
    });
    await page.route('https://**/*', route => route.abort());
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.locator('#view-dashboard').waitFor({ state: 'attached', timeout: 30000 });
    await page.evaluate(() => window.KashKoolCore.goTo('dashboard'));
    await page.locator('#view-dashboard').waitFor({ state: 'visible', timeout: 10000 });

    const initial = await page.evaluate(() => ({
      language: document.documentElement.lang,
      direction: document.documentElement.dir,
      nodes: document.getElementsByTagName('*').length,
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth
    }));
    assert.equal(initial.direction, 'rtl');
    assert.ok(initial.nodes < 25000, 'DOM should stay within the smoke-test node budget');
    assert.ok(initial.documentWidth <= initial.viewportWidth + 24,
      'Dashboard should not create substantial horizontal overflow');

    for (const view of ['today', 'pomo', 'mind', 'settings']) {
      await page.evaluate(name => window.KashKoolCore.goTo(name), view);
      await page.locator('#view-' + view).waitFor({ state: 'visible', timeout: 10000 });
    }

    // Opening the Store is an in-app view change, not a full-screen reload.
    let documentNavigations = 0;
    page.on('framenavigated', frame => {
      if (frame === page.mainFrame()) documentNavigations += 1;
    });
    await page.locator('#moreNavBtn').click();
    await page.locator('#moreNavMenu [data-view="store"]').click();
    await page.locator('#view-store').waitFor({ state: 'visible', timeout: 10000 });
    const storeNavigation = await page.evaluate(() => ({
      transitionRunning: window.KashKoolPageTransitions.isRunning(),
      url: window.location.href,
      visible: !document.getElementById('view-store').hidden
    }));
    assert.equal(storeNavigation.visible, true, 'Store should open as an in-app view');
    assert.equal(storeNavigation.transitionRunning, false,
      'Store should not start the full-screen curtain that resembles a page reload');
    assert.equal(documentNavigations, 0, 'Opening Store must not navigate or reload the document');

    // The replay control lives in Settings, so return there after the Store
    // navigation assertion instead of trying to click a hidden settings node.
    await page.evaluate(() => window.KashKoolCore.goTo('settings'));
    await page.locator('#view-settings').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('#kkTourReplayBtn').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('#kkTourReplayBtn').click();
    await page.locator('#kkTour').waitFor({ state: 'visible', timeout: 10000 });
    await page.keyboard.press('Escape');
    await page.locator('#kkTour').waitFor({ state: 'hidden', timeout: 10000 });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => window.KashKoolCore.goTo('dashboard'));
    await page.locator('#view-dashboard').waitFor({ state: 'visible' });
    const mobile = await page.evaluate(() => ({
      width: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      nodes: document.getElementsByTagName('*').length
    }));
    assert.ok(mobile.documentWidth <= mobile.width + 32,
      'Mobile dashboard should not create substantial horizontal overflow');
    assert.deepEqual(badResponses, [], 'All local application assets should load');
    assert.deepEqual(pageErrors, [], 'The UI should not produce uncaught page errors');

    console.log('UI smoke passed:', JSON.stringify({
      desktop: initial,
      mobile,
      pageErrors: pageErrors.length,
      badResponses: badResponses.length
    }));
    await context.close();
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});

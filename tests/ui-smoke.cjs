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
  // Background Firestore updates must never reload the app without consent.
  const cloudAccountsSource = fs.readFileSync(
    path.join(ROOT, 'assets/js/18-cloud-accounts-v1.js'),
    'utf8',
  );
  const remoteReloadPolicy = cloudAccountsSource.match(
    /function showRemoteUpdateNotice\(\) \{([\s\S]*?)\n  \}\n  function requestRemoteReload/,
  );
  assert.ok(remoteReloadPolicy, 'Cloud sync must expose a user-controlled update notice');
  assert.match(remoteReloadPolicy[1], /refresh\.addEventListener\('click'/,
    'The cloud update notice must wait for an explicit refresh click');
  assert.match(remoteReloadPolicy[1], /location\.reload\(\)/,
    'The explicit refresh button must still apply incoming cloud updates');
  assert.doesNotMatch(remoteReloadPolicy[1], /setTimeout\s*\([^)]*location\.reload/,
    'The update notice must not schedule an automatic reload');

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

    // Mind v88 is a complete redesigned room, not only a new analytics tile.
    await page.evaluate(() => window.KashKoolCore.goTo('mind'));
    await page.locator('#view-mind .kkMind-pageHead').waitFor({ state: 'visible', timeout: 10000 });
    const mindSurface = await page.evaluate(() => ({
      sections: document.querySelectorAll('#view-mind .kkMind-section').length,
      insights: !!document.querySelector('#view-mind #kkMindIntel'),
      hourChart: !!document.querySelector('#view-mind #kkMindHours'),
      plan: !!document.querySelector('#view-mind #kkMindPlan'),
      attention: !!document.querySelector('#view-mind #kkMindLoad'),
      exams: !!document.querySelector('#view-mind #kkMindReadiness'),
      learning: !!document.querySelector('#view-mind #kkMindLearning'),
      commitments: !!document.querySelector('#view-mind #kkMindPromise'),
      ask: !!document.querySelector('#view-mind #kkMindAskInput'),
      commands: !!document.querySelector('#view-mind #kkBrainInput'),
      advice: !!document.querySelector('#view-mind #kkMindAdvice'),
      width: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth
    }));
    assert.equal(mindSurface.sections, 4, 'Mind must have four clear, named work areas');
    for (const part of ['insights', 'hourChart', 'plan', 'attention', 'exams', 'learning', 'commitments', 'ask', 'commands', 'advice']) {
      assert.equal(mindSurface[part], true, 'Mind v88 must keep the ' + part + ' surface connected');
    }
    assert.ok(mindSurface.documentWidth <= mindSurface.width + 24,
      'The redesigned Mind dashboard must not create desktop horizontal overflow');

    // Every application view must have one navigation entry. The More menu
    // keeps its entries inside named groups; no duplicate or orphaned links.
    const navigationStructure = await page.evaluate(() => {
      const menu = document.getElementById('moreNavMenu');
      const views = Array.from(document.querySelectorAll('#kashkool-main .view'))
        .map(section => section.id.replace(/^view-/, ''));
      const navItems = Array.from(document.querySelectorAll('nav.tabs .tab[data-view]'));
      const navViews = navItems.map(item => item.dataset.view);
      const counts = navViews.reduce((result, view) => {
        result[view] = (result[view] || 0) + 1;
        return result;
      }, {});
      const learningItem = menu && menu.querySelector('[data-view="learning"]');
      const directItems = menu
        ? Array.from(menu.children).filter(child => child.matches('.tab[data-view]'))
        : [];
      return {
        views,
        navViews,
        missingViews: views.filter(view => !counts[view]),
        duplicateViews: Object.keys(counts).filter(view => counts[view] !== 1),
        directMenuItems: directItems.length,
        learningGroup: learningItem && learningItem.closest('.navGroup')
          ? learningItem.closest('.navGroup').querySelector('.navGroup__label')?.dataset.navGroup || ''
          : '',
        mindCount: counts.mind || 0,
        learningText: learningItem ? learningItem.textContent.trim() : ''
      };
    });
    assert.deepEqual(navigationStructure.missingViews, [],
      'Every main view must be reachable from navigation');
    assert.deepEqual(navigationStructure.duplicateViews, [],
      'A view must not appear more than once in navigation');
    assert.equal(navigationStructure.directMenuItems, 0,
      'More menu items must remain inside a named navigation group');
    assert.equal(navigationStructure.learningGroup, 'planner',
      'Learning OS belongs in the Planner navigation group');
    assert.equal(navigationStructure.mindCount, 1,
      'Mind must not be duplicated in the More menu');
    assert.equal(navigationStructure.learningText, '✧ منظومة التعلّم',
      'Learning OS must start with its Arabic label');

    await page.locator('#langBtn').click();
    await page.waitForFunction(() =>
      document.documentElement.lang === 'en' &&
      document.querySelector('#moreNavMenu [data-view="learning"]')?.textContent.trim() === '✧ Learning OS'
    );
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'ltr',
      'Switching to English must set the document direction to LTR');
    assert.equal(
      (await page.locator('#moreNavMenu [data-view="learning"]').textContent()).trim(),
      '✧ Learning OS',
      'Learning OS navigation label must follow the English interface'
    );
    await page.locator('#langBtn').click();
    await page.waitForFunction(() =>
      document.documentElement.lang === 'ar' &&
      document.querySelector('#moreNavMenu [data-view="learning"]')?.textContent.trim() === '✧ منظومة التعلّم'
    );
    assert.equal(await page.evaluate(() => document.documentElement.dir), 'rtl',
      'Switching to Arabic must set the document direction to RTL');
    assert.equal(
      (await page.locator('#moreNavMenu [data-view="learning"]').textContent()).trim(),
      '✧ منظومة التعلّم',
      'Learning OS navigation label must follow the Arabic interface'
    );

    await page.locator('#moreNavBtn').click();
    await page.locator('#moreNavMenu [data-view="learning"]').click();
    await page.locator('#view-learning').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('#view-learning .los-shell').waitFor({ state: 'attached', timeout: 10000 });
    await page.evaluate(() => window.KashKoolCore.goTo('settings'));
    await page.locator('#view-settings').waitFor({ state: 'visible', timeout: 10000 });

    // The account chip must open the account manager. This guards the
    // cloud API name used by the click handler and the local fallback dialog.
    await page.locator('#accountBtn').click();
    await page.locator('#dlgAccounts[open]').waitFor({ state: 'visible', timeout: 10000 });
    const accountDialogState = await page.locator('#dlgAccounts').evaluate(dialog => ({
      open: dialog.open,
      modal: dialog.matches(':modal'),
      heading: document.getElementById('accountsTitle')?.textContent.trim() || ''
    }));
    assert.equal(accountDialogState.open, true,
      'Clicking the account chip must open the account dialog');
    assert.equal(accountDialogState.modal, true,
      'The account dialog must open as a modal dialog');
    assert.ok(accountDialogState.heading.length > 0,
      'The account dialog must show its heading');
    await page.locator('#dlgAccounts .dlgClose').click();
    await page.locator('#dlgAccounts[open]').waitFor({ state: 'hidden', timeout: 10000 });

    // Opening the Store is an in-app view change, not a full-screen reload.
    let documentNavigations = 0;
    page.on('framenavigated', frame => {
      if (frame === page.mainFrame()) documentNavigations += 1;
    });
    const appearanceBeforeStore = await page.evaluate(() => ({
      storeTheme: document.documentElement.getAttribute('data-store-theme'),
      mode: document.documentElement.getAttribute('data-theme'),
    }));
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

    // Opening the Store must not repaint the whole application either. A
    // change of the appearance mode while the Store opens restyles every
    // surface and reads like a browser refresh.
    const appearanceAfterStore = await page.evaluate(() => ({
      storeTheme: document.documentElement.getAttribute('data-store-theme'),
      mode: document.documentElement.getAttribute('data-theme'),
    }));
    assert.equal(appearanceAfterStore.storeTheme, appearanceBeforeStore.storeTheme,
      'Opening Store must not change the Store theme');
    assert.equal(appearanceAfterStore.mode, appearanceBeforeStore.mode,
      'Opening Store must not repaint the whole application');

    // The Store is a page inside the application: it shows the app name, it
    // shows its gallery, and it does not repaint the whole application when
    // it opens. A repaint of everything reads like a browser refresh.
    const storeSurface = await page.evaluate(() => ({
      brand: document.querySelector('.brand') ? document.querySelector('.brand').firstChild.nodeValue : '',
      storeTheme: document.documentElement.getAttribute('data-store-theme'),
      mode: document.documentElement.getAttribute('data-theme'),
      cards: document.querySelectorAll('#storeGrid .storeCard').length,
    }));
    assert.equal(storeSurface.brand, 'الكشكول',
      'The header must show the app name, not a generic field label');
    assert.equal(storeSurface.storeTheme, 'classic');
    assert.ok(storeSurface.cards >= 10, 'The Store must show its theme gallery');

    // The wallet counts the minutes that were earned, and a purchase spends them.
    await page.evaluate(() => {
      localStorage.setItem(
        'kashkool.study.stats.v1.default',
        JSON.stringify([{ at: Date.now(), minutes: 180, subjectId: '' }]),
      );
      window.KashKoolCore.goTo('store');
    });
    await page.waitForTimeout(300);
    const wallet = await page.evaluate(() => ({
      balance: document.getElementById('storeBalance').textContent,
      buyDisabled: document.querySelector('#storeGrid [data-store-buy="school"]').disabled,
    }));
    assert.equal(wallet.balance, '3 س', 'Three hours of study must be three spendable hours');
    assert.equal(wallet.buyDisabled, false, 'A theme the learner can afford must stay buyable');

    await page.locator('#storeGrid [data-store-buy="school"]').click();
    await page.waitForTimeout(400);
    const purchase = await page.evaluate(() => ({
      balance: document.getElementById('storeBalance').textContent,
      state: JSON.parse(localStorage.getItem('kashkool.store.v1.default') || 'null'),
      storeTheme: document.documentElement.getAttribute('data-store-theme'),
      mode: document.documentElement.getAttribute('data-theme'),
    }));
    assert.equal(purchase.balance, '1 س', 'A two hour theme must spend two hours of the wallet');
    assert.deepEqual(purchase.state.owned, ['classic', 'school']);
    assert.equal(purchase.state.active, 'school');
    assert.equal(purchase.state.spentMinutes, 120);
    assert.equal(purchase.storeTheme, 'school');
    assert.equal(purchase.mode, 'light', 'A Store theme keeps its own light or dark identity');

    // While a Store theme is active the light and dark control cannot change
    // it. It must say so instead of storing a mode the screen does not follow.
    await page.evaluate(() => document.getElementById('themeBtn').click());
    await page.waitForTimeout(200);
    const toggle = await page.evaluate(() => ({
      mode: document.documentElement.getAttribute('data-theme'),
      stored: localStorage.getItem('kashkool.theme'),
      settings: (JSON.parse(localStorage.getItem('kashkool.settings.v1.default') || '{}') || {}).theme,
    }));
    assert.equal(toggle.mode, 'light', 'A Store theme keeps its own colours');
    assert.equal(toggle.stored, null, 'The toggle must not store a mode the screen does not follow');
    assert.notEqual(toggle.settings, 'dark', 'The stored appearance must not contradict the screen');

    // Clearing the account has to clear the Store with it. The old record used
    // to stay in memory and was written back to disk on the next render.
    await page.evaluate(() => window.KashKoolCore.goTo('settings'));
    await page.locator('#view-settings').waitFor({ state: 'visible', timeout: 10000 });
    page.once('dialog', dialog => dialog.accept());
    await page.locator('#resetDataBtn').click();
    await page.waitForTimeout(500);
    const afterReset = await page.evaluate(() => ({
      state: JSON.parse(localStorage.getItem('kashkool.store.v1.default') || 'null'),
      storeTheme: document.documentElement.getAttribute('data-store-theme'),
      earned: localStorage.getItem('kashkool.store.earned.v1.default'),
    }));
    assert.deepEqual(afterReset.state.owned, ['classic'],
      'Clearing the account must clear the purchased themes');
    assert.equal(afterReset.state.active, 'classic');
    assert.equal(afterReset.state.spentMinutes, 0);
    assert.equal(afterReset.storeTheme, 'classic');
    assert.equal(afterReset.earned, null, 'Clearing the account must clear the earned minutes');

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
    await page.evaluate(() => window.KashKoolCore.goTo('mind'));
    await page.locator('#view-mind').waitFor({ state: 'visible' });
    const mobileMind = await page.evaluate(() => ({
      width: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      sections: document.querySelectorAll('#view-mind .kkMind-section').length,
      planVisible: !document.getElementById('kkMindPlan').hidden
    }));
    assert.equal(mobileMind.sections, 4, 'All Mind areas must remain present on mobile');
    assert.ok(mobileMind.documentWidth <= mobileMind.width + 32,
      'Redesigned Mind must not create substantial mobile horizontal overflow');
    await page.evaluate(() => window.KashKoolCore.goTo('dashboard'));
    await page.locator('#view-dashboard').waitFor({ state: 'visible' });
    const mobile = await page.evaluate(() => ({
      width: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      nodes: document.getElementsByTagName('*').length
    }));
    assert.ok(mobile.documentWidth <= mobile.width + 32,
      'Mobile dashboard should not create substantial horizontal overflow');

    // V89 responsive matrix: visit every app view at desktop, laptop, tablet,
    // common phone, and narrow phone widths. This catches layout regressions
    // that a dashboard-only viewport assertion would miss.
    const responsiveViews = await page.locator('#kashkool-main > .view').evaluateAll(nodes =>
      nodes.map(node => node.id.replace(/^view-/, ''))
    );
    const responsiveProfiles = [
      { name: 'desktop', width: 1440, height: 960 },
      { name: 'laptop', width: 1024, height: 768 },
      { name: 'tablet', width: 768, height: 1024 },
      { name: 'phone', width: 390, height: 844 },
      { name: 'small-phone', width: 320, height: 740 },
    ];
    const responsiveResults = [];
    for (const profile of responsiveProfiles) {
      await page.setViewportSize({ width: profile.width, height: profile.height });
      for (const viewName of responsiveViews) {
        await page.evaluate(name => window.KashKoolCore.goTo(name), viewName);
        await page.locator('#view-' + viewName).waitFor({ state: 'visible', timeout: 10000 });
        // Let the app's intentional page-transition animation settle before
        // measuring the layout; intermediate transforms are not final geometry.
        await page.waitForTimeout(450);
        const layout = await page.evaluate(() => {
          const active = Array.from(document.querySelectorAll('#kashkool-main > .view'))
            .find(node => !node.hidden);
          const nav = document.querySelector('nav.tabs');
          const brand = document.querySelector('.brand');
          const actions = document.querySelector('.mastActions');
          const rect = node => {
            if (!node) return null;
            const box = node.getBoundingClientRect();
            return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height };
          };
          const brandBox = rect(brand);
          const actionsBox = rect(actions);
          const headerOverlap = !!(brandBox && actionsBox &&
            brandBox.left < actionsBox.right && brandBox.right > actionsBox.left &&
            brandBox.top < actionsBox.bottom && brandBox.bottom > actionsBox.top);
          return {
            width: window.innerWidth,
            documentWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
            activeView: active ? active.id : '',
            viewWidth: active ? active.getBoundingClientRect().width : 0,
            nav: rect(nav),
            navPosition: nav ? getComputedStyle(nav).position : '',
            headerOverlap,
            mainWidth: document.getElementById('kashkool-main')?.getBoundingClientRect().width || 0,
            bodyBox: rect(document.body),
            wrapBox: rect(document.querySelector('.wrap')),
            overflowNodes: Array.from(document.querySelectorAll('body *')).map(node => {
              const box = node.getBoundingClientRect();
              const style = getComputedStyle(node);
              return {
                tag: node.tagName.toLowerCase(),
                id: node.id || '',
                className: typeof node.className === 'string' ? node.className.slice(0, 90) : '',
                left: Math.round(box.left),
                right: Math.round(box.right),
                width: Math.round(box.width),
                position: style.position,
                display: style.display
              };
            }).filter(item => item.display !== 'none' &&
              (item.right > window.innerWidth + 1 || item.left < -1) &&
              item.width > 0).sort((a, b) => b.right - a.right).slice(0, 30),
            htmlScrollWidth: document.documentElement.scrollWidth,
            bodyScrollWidth: document.body.scrollWidth,
            htmlClientWidth: document.documentElement.clientWidth,
            wrapStyle: (() => {
              const el = document.querySelector('.wrap');
              const style = el ? getComputedStyle(el) : null;
              return style ? {
                width: style.width,
                maxWidth: style.maxWidth,
                boxSizing: style.boxSizing,
                overflowX: style.overflowX,
                marginLeft: style.marginLeft,
                paddingLeft: style.paddingLeft,
                paddingRight: style.paddingRight
              } : null;
            })()
          };
        });
        assert.ok(layout.documentWidth <= profile.width + 8,
          profile.name + '/' + viewName + ' must not cause page-level horizontal overflow (' +
          layout.documentWidth + 'px on a ' + profile.width + 'px viewport; html=' + layout.htmlScrollWidth + ' body=' + layout.bodyScrollWidth + ' wrap=' + JSON.stringify(layout.wrapStyle) + '; overflow=' + JSON.stringify(layout.overflowNodes) + ')');
        assert.ok(layout.viewWidth <= profile.width + 8,
          profile.name + '/' + viewName + ' must stay inside the viewport');
        assert.equal(layout.headerOverlap, false,
          profile.name + '/' + viewName + ' must keep the brand and header controls separated');
        if (profile.width <= 700) {
          assert.equal(layout.navPosition, 'fixed',
            profile.name + ' must retain the thumb-friendly bottom navigation');
          assert.ok(layout.nav && layout.nav.left >= 0 && layout.nav.right <= profile.width + 1 &&
            layout.nav.bottom <= profile.height + 1,
            profile.name + ' bottom navigation must stay inside the visible screen');
        }
        responsiveResults.push(profile.name + '/' + viewName);
      }
    }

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

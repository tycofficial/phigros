'use strict';
// node tests/release-import-browser.cjs <site-url> <local-chart-root>
// Under the root supply <song id>.0/{EZ,HD,IN,AT}.json (as applicable) and one audio file per song.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const [base, root] = process.argv.slice(2);
if (!base || !root) throw Error('Supply the site URL and local 4.1.0.1 chart directory.');

const songs = [
  ['STARGAZERS.proxime', 'STARGAZERS', ['EZ','HD','IN','AT']],
  ['OMG.DopamnevszEnsEn', 'OMG', ['EZ','HD','IN']],
  ['InvertedWorld.ARForest', 'Inverted World', ['AT']]
];
function filesFor(id, tiers) {
  const dir = path.resolve(root, id + '.0');
  const audio = fs.readdirSync(dir).find(name => /\.(ogg|m4a|wav|mp3)$/i.test(name));
  if (!audio) throw Error('Missing local audio in ' + dir);
  return [...tiers.map(tier => path.join(dir, tier + '.json')), path.join(dir, audio)];
}
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--autoplay-policy=no-user-gesture-required','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try {
    const context = await browser.newContext({viewport:{width:1280, height:720}, serviceWorkers:'allow'});
    const page = await context.newPage();
    page.setDefaultTimeout(90000);
    page.on('pageerror', error => console.error('Page error:', error.message));
    async function openUpdates() {
      await page.goto(base, {waitUntil:'domcontentloaded'});
      await page.waitForFunction(() => window.PhiOfflineNext?.modules.StorageManager.mode() === 'persistent');
      for (let click = 0; click < 3 && !await page.locator('#refCollection').isVisible(); click++) {
        await page.locator('#refHome').click({position:{x:100, y:100}});
      }
      await page.locator('[data-collection="release-4.1"]').click();
      await page.locator('#libraryView').waitFor();
    }
    async function upload(id, files, expectedText) {
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.locator(`[data-release-song="${id}"]`).click()
      ]);
      await chooser.setFiles(files);
      await page.locator('#dialog:not(.hidden)').waitFor();
      assert((await page.locator('#dialogBody').innerText()).includes(expectedText), await page.locator('#dialogBody').innerText());
      await page.locator('#dialogClose').click();
      console.log(id, path.basename(files[0]), expectedText);
    }
    await openUpdates();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    const shell = await page.evaluate(async () => {
      const runtime = JSON.parse(document.getElementById('phiBuildMetadata').textContent).runtime;
      const cacheName = 'tycphigros-app-' + runtime.slice(runtime.indexOf('pages-'));
      const present = await caches.has(cacheName);
      const cache = await caches.open(cacheName);
      const urls = new Set([location.href, new URL('index.html', location.href).href]);
      for (const element of document.querySelectorAll('script[src],link[rel="stylesheet"],link[as="script"]')) {
        const url = new URL(element.src || element.href);
        if (url.origin === location.origin) urls.add(url.href);
      }
      const missing = [];
      for (const url of urls) if (!(await cache.match(url))) missing.push(url);
      return {present, cacheName, missing, count:urls.size};
    });
    assert(shell.present, shell.cacheName);
    assert.deepEqual(shell.missing, []);
    console.log(shell.cacheName, 'contains all', shell.count, 'entry and code URLs');
    assert.equal(await page.locator('#chartList .releaseChartImport').count(), 3);
    await upload(songs[0][0], filesFor(songs[1][0], ['EZ']), '成功导入：0');
    assert.equal(await page.locator('#chartList .card').count(), 0);

    for (const [id, name, tiers] of songs) {
      for (const [i, tier] of tiers.entries()) {
        await upload(id, filesFor(id, [tier]), '成功导入：1');
        const remaining = page.locator(`[data-release-song="${id}"]`);
        assert.equal(await remaining.count(), i + 1 === tiers.length ? 0 : 1);
        if (await remaining.count()) assert(!await remaining.innerText().then(t => t.includes(tier)));
      }
      const card = page.getByRole('button', {name, exact:true}).and(page.locator('#chartList .card'));
      await card.click();
      const tier = tiers.at(-1);
      await page.locator(`#libraryFocusDifficulty [data-tier="${tier}"]`).click();
      await page.locator('#libraryFocusPlay').click();
      await page.waitForFunction(({id,tier}) => {
        const engine = window.__phiEngine;
        return engine?.running && !engine.starting && engine.record.meta.releaseSongId === id &&
          engine.record.meta.difficultyClass === tier && engine.musicCurrentTime() > 0.1;
      }, {id,tier}, {timeout:90000}).catch(async error => {
        console.error(await page.evaluate(() => ({
          toast:document.querySelector('#toast').textContent, title:document.querySelector('#libraryFocusTitle').textContent,
          record:window.__phiEngine?.record.meta, running:window.__phiEngine?.running, time:window.__phiEngine?.musicCurrentTime()
        })));
        throw error;
      });
      const notes = await page.evaluate(() => __phiEngine.total);
      assert.equal(notes, {STARGAZERS:1908, OMG:951, 'Inverted World':1074}[name]);
      console.log(name, tier, 'running with', notes, 'notes');
      await openUpdates();
    }
    await page.waitForFunction(() => document.querySelectorAll('#chartList .card').length === 3);
    assert.equal(await page.locator('[data-release-song]').count(), 0);
    for (const [, name, tiers] of songs) {
      await page.getByRole('button', {name, exact:true}).and(page.locator('#chartList .card')).click();
      const persisted = await page.locator('#libraryFocusDifficulty [data-tier]').evaluateAll(
        buttons => buttons.map(button => button.dataset.tier)
      );
      assert.deepEqual(persisted.sort(), [...tiers].sort(), name);
    }
    await page.locator('#refLibraryBack').click();
    await page.locator('[data-collection="collection-vivid-stasis"]').click();
    for (const name of ['Fixations Toward the Stars', 'valor/starcross', 'STARGAZERS']) {
      await page.locator('#chartList .card').filter({hasText:name}).first().waitFor();
    }
    console.log('Eight imported difficulties persist. Both migrated songs and STARGAZERS appear in vivid/stasis.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });

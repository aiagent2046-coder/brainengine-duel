/* Offline UI smoke test. Run after building dist/; requires playwright-core 1.58.2. */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { spawnSync } = require('node:child_process');
const { chromium } = require('playwright-core');

const root = path.resolve(__dirname, '..');
const chrome = process.env.CHROME_BIN || [
  '/usr/bin/google-chrome', '/opt/google/chrome/chrome'
].find(candidate => fs.existsSync(candidate));
assert(chrome, 'Set CHROME_BIN to a headless Chrome executable.');

// Keep the actual game loop, DOM events, and fixed-step simulation. Only the
// browser frame clock is under test control. DOM clicks avoid Playwright waiting
// for animation frames while the clock is stopped.
async function openGame(context, filename, pilot = false) {
  const page = await context.newPage();
  await page.addInitScript(() => {
    const pending = new Map();
    let now = performance.now(), id = 0;
    window.requestAnimationFrame = callback => {
      pending.set(++id, callback);
      return id;
    };
    window.cancelAnimationFrame = key => pending.delete(key);
    window.runFrames = (count, interval = 200) => {
      for (let i = 0; i < count; i++) {
        const frame = Array.from(pending.values());
        pending.clear();
        now += interval;
        for (const callback of frame) callback(now);
      }
    };
  });
  await page.goto(pathToFileURL(path.join(root, 'dist', filename)).href);
  await page.evaluate(skipDrawing => {
    window.runFrames(1, 16);
    // The main game test exercises real rendering throughout. Skip rasterizing
    // hundreds of extra frames during the two simulated pilot matches.
    if (skipDrawing) {
      for (const method of ['drawImage', 'fill', 'fillText', 'fillRect', 'stroke', 'strokeText']) {
        CanvasRenderingContext2D.prototype[method] = () => {};
      }
    }
  }, pilot);
  return page;
}

async function click(page, selector) {
  await page.evaluate(css => {
    const item = document.querySelector(css);
    if (!item?.getClientRects().length || item.disabled) throw new Error('Inactive control ' + css);
    item.click();
  }, selector);
}

async function inspectGame(context) {
  const page = await openGame(context, 'BrainEngine-Duel.html');
  // Complete the tutorial by blocking, countering, interrupting a heal and recovering.
  await click(page, '#train');
  await page.evaluate(() => window.runFrames(5));
  await page.keyboard.down('Space');
  await page.evaluate(() => window.runFrames(6));
  await page.keyboard.up('Space');
  await page.keyboard.press('j');
  await page.evaluate(() => window.runFrames(8));
  await page.keyboard.press('j');
  await page.evaluate(() => window.runFrames(6));
  assert.equal(await page.locator('#rhp').textContent(), '66', 'The tutorial heal was not interrupted.');
  await page.keyboard.press('l');
  await page.evaluate(() => window.runFrames(12));
  assert.equal(await page.locator('#php').textContent(), '88', 'Tutorial healing did not restore 24 HP.');
  await click(page, '#advance');
  // The CPU opens with a kick. Block it, release and strike well inside
  // the counter window. A normal punch would leave the rival on 90 HP.
  await page.keyboard.down('Space');
  await page.evaluate(() => window.runFrames(13, 100));
  await page.keyboard.up('Space');
  assert.equal(await page.locator('#php').textContent(), '100', 'The opening kick was not blocked.');
  await page.keyboard.press('j');
  await page.evaluate(() => window.runFrames(5, 100));
  assert.equal(await page.locator('#rhp').textContent(), '76', 'The counter must deal 24 damage.');
  await page.keyboard.press('p');
  const frozen = await page.locator('#timer').textContent();
  await page.evaluate(() => window.runFrames(20));
  assert.equal(await page.locator('#timer').textContent(), frozen, 'The clock ran during pause.');
  await click(page, '#analysis');
  // The second interval contains a held guard and the entire counter.
  assert.equal(await page.locator('#moment').inputValue(), '1');
  const actions = await page.locator('#timeline').innerText();
  assert.match(actions, /Контратака.*24 HP/, 'Missing the actual counter in fight review');
  await page.evaluate(() => {
    const select = document.querySelector('#moment');
    select.value = '0';
    select.dispatchEvent(new Event('change'));
  });
  assert.match(await page.locator('#timeline').innerText(), /Блок/, 'Missing the initial guard');
  await page.close();
}

async function assertBlinded(page) {
  for (const selector of ['#analysis', '#adapt', '#inspector']) {
    assert(!await page.locator(selector).isVisible(), 'Pilot exposed ' + selector);
  }
}

async function finishSeries(page) {
  // A passive participant should lose two rounds. Explicit polling also
  // lets any real-time intermission timers run between frame batches.
  for (let round = 1; round <= 2; round++) {
    await page.waitForFunction(() => {
      window.runFrames(12);
      const next = document.querySelector('#overlay #advance');
      return next?.getClientRects().length && !next.disabled;
    }, undefined, { polling: 25 });
    assert.equal(await page.locator('#php').textContent(), '0', 'CPU did not win by knockout.');
    await click(page, '#overlay #advance');
    const survey = page.locator('#modal[open] input[name="enjoyment"]').first();
    assert.equal(await survey.isVisible(), round === 2, 'Expected a survey after two CPU wins.');
  }
}

async function inspectPilot(context, temporaryDirectory) {
  const page = await openGame(context, 'BrainEngine-Duel-Pilot.html', true);
  await page.evaluate(() => { document.querySelector('#participant').value = '1'; });
  await click(page, '#confirm');
  await assertBlinded(page);
  for (let series = 0; series < 2; series++) {
    await finishSeries(page);
    await assertBlinded(page);
    await click(page, 'input[name="enjoyment"][value="4"] + span');
    await click(page, 'input[name="fairness"][value="4"] + span');
    await click(page, '#confirm');
  }

  await click(page, 'input[name="rematch"][value="1"] + span');
  await page.evaluate(() => {
    const reason = document.querySelector('#reason');
    reason.value = 'Offline CI test of both opponents.';
    reason.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await click(page, '#confirm');
  const downloaded = page.waitForEvent('download');
  await click(page, '#download');
  const download = await downloaded;
  assert.equal(await download.failure(), null, 'The pilot JSON must download successfully.');
  const destination = path.join(temporaryDirectory, 'pilot.json');
  await download.saveAs(destination);
  const record = JSON.parse(fs.readFileSync(destination, 'utf8'));
  assert.equal(record.format, 'brainengine-duel/arcade-1');
  assert.equal(record.participant, 1);
  assert.equal(record.rematch, 'A');
  assert.equal(record.series.length, 2);
  assert.deepEqual(record.series.map(series => series.mode), ['A', 'B']);
  for (const series of record.series) {
    assert.equal(series.enjoyment, 4);
    assert.equal(series.fairness, 4);
    assert.deepEqual([...new Set(series.turns.map(row => row.round))], [1, 2]);
    assert.ok(series.timeline.some(row => row.side === 'rival' && row.outcome === 'hit'));
    assert.ok(series.timeline.every(row => row.outcome !== 'pending' && row.endTick >= row.tick));
    assert.equal(series.turns.at(-1).player_hp, 0, 'The final knockout must appear in the export.');
    assert.equal(new Set(series.turns.map(row => row.round + ':' + row.tick)).size,
      series.turns.length, 'An exported decision must appear exactly once.');
  }
  const report = spawnSync('python3', [path.join(root, 'tools/pilot_report.py'), destination], {
    cwd: root, encoding: 'utf8', timeout: 20000
  });
  if (report.error) throw report.error;
  assert.equal(report.status, 0, 'pilot_report.py rejected the UI export:\n' + report.stderr);
  assert.match(report.stdout, /Paired playtests: 1\/12/);
  assert.match(report.stdout, /Player timeline \(1\/1 series\)/);
  await assertBlinded(page);
  await page.close();
}

(async () => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'brainengine-browser-'));
  let browser;
  const errors = [], remoteRequests = [];
  try {
    browser = await chromium.launch({
      executablePath: chrome, headless: true,
      args: ['--no-sandbox', '--disable-background-networking', '--disable-component-update']
    });
    const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1100, height: 900 } });
    context.setDefaultTimeout(15000);
    await context.setOffline(true);
    await context.route(/^https?:\/\//, route => route.abort());
    context.on('request', request => {
      if (/^(?:https?|wss?):/.test(request.url())) remoteRequests.push(request.url());
    });
    context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
    await inspectGame(context);
    await inspectPilot(context, temporaryDirectory);
    assert.deepEqual(errors, [], 'The standalone pages must produce no uncaught browser errors.');
    assert.deepEqual(remoteRequests, [], 'Standalone games must not attempt network requests.');
    console.log('PASS: tutorial, offline play, block and counter, pause, hidden forecasts, complete paired pilot, validated JSON export.');
  } finally {
    if (browser) await browser.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

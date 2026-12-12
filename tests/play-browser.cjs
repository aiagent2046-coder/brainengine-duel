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

async function inspectGame(context) {
  const page = await context.newPage();
  await page.goto(pathToFileURL(path.join(root, 'dist/BrainEngine-Duel.html')).href);
  await page.locator('.move[data-move="attack"]').waitFor({ state: 'visible' });
  assert(await page.locator('#analysis').isDisabled(), 'Analysis must wait for a resolved turn.');
  assert(!await page.locator('#inspector').isVisible(), 'Current prediction must be hidden.');
  const initialTurn = await page.locator('#turn').innerText();

  // All three inputs share one browser task, so even a fast timer cannot resolve between them.
  const input = await page.evaluate(() => {
    const key = (value, repeat) => document.dispatchEvent(new KeyboardEvent('keydown', {
      key: value, code: 'Digit' + value, repeat, bubbles: true, cancelable: true
    }));
    key('1', true);
    const repeatIgnored = !document.querySelector('.move[data-move="attack"]').disabled;
    key('1', false);
    key('1', true);
    key('2', false);
    return {
      repeatIgnored,
      locked: Array.from(document.querySelectorAll('.move')).every(button => button.disabled)
    };
  });
  assert(input.repeatIgnored, 'A held-key repeat must not start a fresh turn.');
  assert(input.locked, 'Submitting a turn must lock every action until the exchange resolves.');
  await page.waitForFunction(before => {
    const turn = document.querySelector('#turn');
    const button = document.querySelector('.move[data-move="attack"]');
    return turn.textContent !== before && !button.disabled;
  }, initialTurn);
  assert.match(await page.locator('#turn').innerText(), /(?:\D|^)0?2\s*\/\s*12/,
    'Repeated/overlapping input must resolve exactly one turn.');
  assert(!await page.locator('#analysis').isDisabled(), 'Resolved turns must enable analysis.');
  assert(!await page.locator('#inspector').isVisible(), 'Analysis must remain opt-in.');
  await page.locator('#analysis').click();
  await page.locator('#inspector').waitFor({ state: 'visible' });
  assert((await page.locator('#inspector').innerText()).trim().length > 0, 'Analysis must contain the past result.');
  await page.close();
}

async function assertBlinded(page) {
  assert(!await page.locator('#analysis').isVisible(), 'Pilot must hide the prediction inspector control.');
  assert(!await page.locator('#adapt').isVisible(), 'Pilot must hide the adaptation switch.');
  assert(!await page.locator('#inspector').isVisible(), 'Pilot must not expose predictions.');
}

async function finishSeries(page) {
  let decisions = 0, advances = 0;
  for (let step = 0; step < 45; step++) {
    await page.waitForFunction(() => {
      const shown = el => el && el.getClientRects().length > 0;
      return shown(document.querySelector('#modal[open] input[name="enjoyment"]')) ||
        shown(document.querySelector('#advance')) ||
        Array.from(document.querySelectorAll('.move:not(:disabled)')).some(shown);
    });
    if (await page.locator('#modal[open] input[name="enjoyment"]').first().isVisible()) {
      assert.equal(advances, 3, 'Each series must finish all three rounds before its survey.');
      assert(decisions > 0 && decisions <= 36, 'Each series must contain 1–36 decisions.');
      return;
    }
    if (await page.locator('#advance').isVisible()) {
      advances++;
      assert(advances <= 3, 'Unexpected extra round.');
      await page.locator('#advance').click();
      continue;
    }
    const order = ['attack', 'block', 'dodge', 'idle', 'heal'];
    let move = page.locator('.move[data-move="' + order[decisions % order.length] + '"]');
    if (await move.isDisabled()) move = page.locator('.move[data-move="attack"]');
    const before = await page.locator('#turn').innerText();
    await move.click();
    decisions++;
    await page.waitForFunction(turn => {
      const advance = document.querySelector('#advance');
      return (advance && advance.getClientRects().length > 0) ||
        document.querySelector('#turn').textContent !== turn;
    }, before);
  }
  throw new Error('Pilot did not reach its survey within three rounds.');
}

async function inspectPilot(context, temporaryDirectory) {
  const page = await context.newPage();
  await page.addInitScript(() => {
    const original = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay, ...args) => original(callback, Math.min(Number(delay) || 0, 2), ...args);
  });
  await page.goto(pathToFileURL(path.join(root, 'dist/BrainEngine-Duel-Pilot.html')).href);
  await page.locator('#modal[open] select#participant').waitFor({ state: 'visible' });
  await page.locator('#participant').selectOption('1');
  await page.locator('#confirm').click();
  await assertBlinded(page);

  for (let series = 0; series < 2; series++) {
    await finishSeries(page);
    await assertBlinded(page);
    await page.locator('input[name="enjoyment"][value="4"] + span').click();
    await page.locator('input[name="fairness"][value="4"] + span').click();
    await page.locator('#confirm').click();
  }

  await page.locator('input[name="rematch"][value="1"] + span').click();
  await page.locator('#reason').fill('Offline CI: completed both series and compared opponents.');
  await page.locator('#confirm').click();
  const downloaded = page.waitForEvent('download');
  await page.locator('#download').click();
  const download = await downloaded;
  assert.equal(await download.failure(), null, 'The pilot JSON must download successfully.');
  const destination = path.join(temporaryDirectory, 'pilot.json');
  await download.saveAs(destination);
  const record = JSON.parse(fs.readFileSync(destination, 'utf8'));
  assert.equal(record.format, 'brainengine-duel/pilot-1');
  assert.equal(record.participant, 1);
  assert.equal(record.rematch, 'A');
  assert.equal(record.series.length, 2);
  assert.deepEqual(record.series.map(series => series.mode), ['A', 'B']);
  for (const series of record.series) {
    assert.equal(series.enjoyment, 4);
    assert.equal(series.fairness, 4);
    assert(series.turns.length > 0 && series.turns.length <= 36);
    assert.equal(new Set(series.turns.map(turn => turn.round + ':' + turn.turn)).size,
      series.turns.length, 'An exported decision must appear exactly once.');
  }
  const report = spawnSync('python3', [path.join(root, 'tools/pilot_report.py'), destination], {
    cwd: root, encoding: 'utf8', timeout: 20000
  });
  if (report.error) throw report.error;
  assert.equal(report.status, 0, 'pilot_report.py rejected the UI export:\n' + report.stderr);
  assert.match(report.stdout, /Paired playtests: 1\/12/);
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
    console.log('PASS: offline play, single-turn input, hidden forecasts, complete paired pilot, validated JSON export.');
  } finally {
    if (browser) await browser.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

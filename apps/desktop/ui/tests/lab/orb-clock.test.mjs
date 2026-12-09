/* The lab's clock is paused before the setup runs, so a setup that takes over a second of real time cannot break it (L-code-58). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { clockedContext, whereOf } from './orb-clock.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

test('a page made by a setup slower than the pause time still leaves the page clock at 1000', async () => {
  const browser = await chromium.launch();
  try {
    /* 1.1 s of real time: longer than the 1000 ms the pause waits for */
    let page;
    const ctx = await clockedContext(browser, {}, async (c) => { page = await c.newPage(); await new Promise((r) => setTimeout(r, 1100)); });
    await page.goto('data:text/html,');
    assert.equal(await page.evaluate(() => Date.now()), 1000);
    await page.clock.runFor(500);
    assert.equal(await page.evaluate(() => Date.now()), 1500);
  } finally { await browser.close(); }
});

test('an error row names where it was thrown', () => {
  const e = new Error('boom\nsecond line');
  const w = whereOf(e);
  assert.match(w, /^boom \| at /);
  assert.ok(!w.includes('second line'));
  assert.equal(whereOf('plain'), 'plain');
});

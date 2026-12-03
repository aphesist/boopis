// @vitest-environment node
/* The proof of the lab's button.rule (tests/lab/probe-v7.js; docs/kit/RULES.md, section 8) on the real kit: the first run's model step
   at the owner's smallest window, 960 x 640, drawn with the kit's own stylesheets. The current layout passes; the layout the owner
   photographed (the actions side by side as `flex: 1 1 0`, and a Button free to shrink below its label) fails. Bare fixtures of the rule's
   other defects (a label off the centre, a disabled button that changes size, a group of unequal heights) stand beside them. */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupPage } from '../components/v7/setup-page/setup-page';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright') as typeof import('playwright');
const PROBE = fileURLToPath(new URL('../../tests/lab/probe-v7.js', import.meta.url));
const KIT_CSS = fileURLToPath(new URL('../components/v7/kit-v7.css', import.meta.url));

/** the kit's stylesheet with its @imports followed (what the app loads), without the web fonts */
function inline(file: string): string {
  return readFileSync(file, 'utf8').replace(/@import\s+['"]([^'"]+)['"];?/g, (_m, rel: string) => (/^https?:/.test(rel) ? '' : inline(resolve(dirname(file), rel))));
}
const CSS = inline(KIT_CSS);
/** what the owner photographed: the short window's actions as flex items of no basis, and a Button that may shrink below its label */
const OLD = '@media (max-height: 760px) and (min-width: 640px) { .k7-setup[data-flow] .k7-setup__acts { display: flex; flex-direction: row; } .k7-setup[data-flow] .k7-setup__acts > [data-kit~="Button"] { width: auto; flex: 1 1 0; } } .k7-btn { min-width: 0; }';

const modelStep = setupPage({
  title: 'A model to think with', flow: true, lede: 'Use a plan you already pay for, or a key.',
  bodyHTML: '<p style="margin:0;height:200px">tiles</p>',
  actions: [{ label: 'Use Gemini', primary: true, value: 'use', disabled: true }, { label: 'Use the free models', value: 'free' }],
  error: 'The provider did not accept that key.', skip: { label: 'Skip setup', value: 'skip' }
});

interface Found { check: string; msg: string }
let browser: import('playwright').Browser;
beforeAll(async () => { browser = await chromium.launch(); }, 60_000);
afterAll(async () => { await browser?.close(); });

async function rule(html: string, css: string, size = { width: 960, height: 640 }): Promise<string[]> {
  const p = await browser.newPage({ viewport: size, reducedMotion: 'reduce' });
  try {
    await p.setContent('<!doctype html><meta charset="utf-8"><style>' + CSS + css + '</style><div data-ui="v7" data-theme="dark" style="position:fixed;inset:0">' + html + '</div>');
    await p.addScriptTag({ path: PROBE });
    const r = await p.evaluate(() => (window as unknown as { __labProbeV7: { run(o: object): { findings: Found[] } } }).__labProbeV7.run({ scope: 'body', checks: ['button.rule'], targets: {} }));
    return r.findings.filter((f) => f.check === 'button.rule').map((f) => f.msg);
  } finally { await p.close(); }
}

describe('button.rule on the first run\'s model step', () => {
  it('passes the current layout at 960 x 640 and at 1280 x 840', async () => {
    expect(await rule(modelStep, '')).toEqual([]);
    expect(await rule(modelStep, '', { width: 1280, height: 840 })).toEqual([]);
  });
  it('fails the old layout (the actions as `flex: 1 1 0`, a Button free to shrink): a label touching its pill\'s edges', async () => {
    const found = await rule(modelStep, OLD);
    expect(found.length, found.join('\n')).toBeGreaterThan(0);
    expect(found.some((m) => /narrower than its label plus its padding|from the (left|right) edge/.test(m)), found.join('\n')).toBe(true);
  });
  it('the Button alone: in a flex row too narrow for it, it keeps its label and padding, and the old Button does not', async () => {
    const row = '<div style="display:flex;width:80px"><button class="k7-reset k7-btn" data-kit="Button" data-variant="secondary" data-size="36" type="button"><span class="k7-btn__label">Use the free models</span></button></div>';
    expect(await rule(row, '')).toEqual([]);
    expect((await rule(row, '.k7-btn { min-width: 0; flex: 0 1 auto; }')).length).toBeGreaterThan(0);
  });
});

describe('button.rule on its other defects', () => {
  const btn = (label: string, extra = '', attrs = ''): string => '<button class="k7-reset k7-btn" data-kit="Button" data-variant="secondary" data-size="36" type="button"' + attrs + ' style="' + extra + '"><span class="k7-btn__label">' + label + '</span></button>';
  it('flags a label off the button\'s centre, passes it centred', async () => {
    expect((await rule(btn('Approve', 'justify-content:flex-start;width:200px;padding-left:20px;padding-right:20px'), '')).some((m) => /off the button's horizontal centre/.test(m))).toBe(true);
    expect(await rule(btn('Approve', 'width:200px'), '')).toEqual([]);
  });
  it('flags a disabled button that changes size, passes one that keeps it', async () => {
    const css = '.k7-btn:disabled { padding: 0 var(--sp-6); }';
    expect((await rule(btn('Approve', '', ' disabled'), css)).some((m) => /^disabled it is/.test(m))).toBe(true);
    expect(await rule(btn('Approve', '', ' disabled'), '')).toEqual([]);
  });
  it('flags a group of unequal heights, a row whose middles are apart, unequal widths side by side and stacked', async () => {
    expect((await rule('<div style="display:flex;align-items:center">' + btn('A') + btn('B', 'height:28px') + '</div>', '')).some((m) => /differ in height/.test(m))).toBe(true);
    expect((await rule('<div style="display:flex;flex-direction:column;align-items:flex-start">' + btn('Use Claude') + btn('Back') + '</div>', '')).some((m) => /stacked, they differ in width/.test(m))).toBe(true);
    expect((await rule('<div style="display:flex;align-items:flex-start">' + btn('A') + btn('B', 'margin-top:4px') + '</div>', '')).some((m) => /middles are/.test(m))).toBe(true);
    expect((await rule('<div style="display:flex;gap:8px">' + btn('Use Claude') + btn('Back') + '</div>', '')).some((m) => /side by side, they differ in width/.test(m))).toBe(true);
    expect(await rule('<div style="display:flex;align-items:center;gap:8px">' + btn('A', 'width:80px') + btn('B', 'width:80px') + '</div>', '')).toEqual([]);
    expect(await rule('<span class="k7-acts">' + btn('Use Claude') + btn('Back') + '</span>', ''), 'the kit\'s Actions group').toEqual([]);
    expect((await rule('<div style="display:flex;align-items:center;gap:8px"><span>Saved</span>' + btn('Use Claude') + btn('Back') + '</div>', '')), 'buttons among other content are not held to one width').toEqual([]);
  });
});

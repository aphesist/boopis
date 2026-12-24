import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Browser, Page } from 'playwright';
import { kit, stack } from '@boopis/ui';

const { chromium } = createRequire(import.meta.url)('playwright') as typeof import('playwright');
function inline(file: string): string {
  return readFileSync(file, 'utf8').replace(/@import\s+['"]([^'"]+)['"];?/g, (_m, rel: string) => inline(resolve(dirname(file), rel)));
}
const SHEETS = resolve(__dirname, '../styles/index.ts');
const CSS = [...readFileSync(SHEETS, 'utf8').matchAll(/^import '([^']+\.css)'/gm)].map((m) => m[1] ?? '')
  .filter((x) => !/fonts|\/(modules|host)\//.test(x)).map((x) => inline(resolve(dirname(SHEETS), x))).join('\n');

vi.setConfig({ testTimeout: 60_000 });

interface Look { theme?: 'dark' | 'light'; motion?: boolean; forced?: boolean; width?: number; height?: number; first?: string }
let browser: Browser, page: Page | undefined;
beforeAll(async () => { browser = await chromium.launch(); }, 60_000);
afterEach(async () => { await page?.close(); page = undefined; });
afterAll(async () => { await browser?.close(); });

async function draw(html: string, o: Look = {}): Promise<Page> {
  await page?.close();
  page = await browser.newPage({ viewport: { width: o.width ?? 900, height: o.height ?? 820 }, reducedMotion: o.motion ? 'no-preference' : 'reduce', forcedColors: o.forced ? 'active' : 'none' });
  await page.setContent('<!doctype html><meta charset="utf-8"><style>' + (o.first ?? '') + '</style><style>' + CSS + '</style><div id="hx-app" data-ui="v7" data-theme="' + (o.theme ?? 'dark') + '" style="position:relative">' + html + '</div>');
  return page;
}
const css = (p: Page, sel: string, prop: string, pseudo?: string): Promise<string> =>
  p.locator(sel).first().evaluate((e, [k, ps]) => getComputedStyle(e, ps || null).getPropertyValue(k ?? '').trim(), [prop, pseudo ?? '']);
const boxOf = async (p: Page, sel: string, n = 0): Promise<{ x: number; y: number; width: number; height: number }> => {
  const b = await p.locator(sel).nth(n).boundingBox(); if (!b) throw new Error('not drawn: ' + sel); return b;
};
const clear = (colour: string): boolean => /^(transparent|rgba\(.*, 0\))$/.test(colour);
const BOTS = ['kai', 'nina', 'moss', 'iris', 'hex'].map((id) => ({ id, name: id }));

describe('drawn corners', () => {
  const sq = (mode: string, inner = '', own = ''): string => '<div data-t="' + mode + '" data-sq-on data-sq-mode="' + mode + '" style="--sq-clip: inset(9px);' + own + '">' + inner + '</div>';
  it('a frame and a surface are never clipped to their corner, so what they hold may reach past the edge; a leaf and the slab are', async () => {
    const p = await draw(['frame', 'surface', 'clip', 'slab'].map((m) => sq(m)).join(''));
    const clip = (m: string): Promise<string> => css(p, '[data-t="' + m + '"]', 'clip-path');
    expect([await clip('frame'), await clip('surface')]).toEqual(['none', 'none']);
    expect(await clip('clip')).not.toBe('none'); expect(await clip('slab')).not.toBe('none');
  });
  it('a bound element that says no line or fill of its own never shows its container\'s, stands positioned, and gives way to a part\'s own', async () => {
    const p = await draw(sq('surface', '<i data-t="in" data-sq-mode="frame"></i>', '--sq-bg: red; --sq-line: red') + kit.html.card({ rows: [{ label: 'a' }] }));
    expect(clear(await css(p, '[data-t="in"]', '--sq-bg'))).toBe(true); expect(clear(await css(p, '[data-t="in"]', '--sq-line'))).toBe(true);
    expect(await css(p, '[data-t="in"]', 'position')).not.toBe('static');
    expect(clear(await css(p, '[data-kit~="Card"]', '--sq-bg'))).toBe(false);
    const q = await draw('<i id="own" class="own" data-sq-mode="frame"></i>', { first: '.own { --sq-bg: red; }' });
    expect(await css(q, '#own', '--sq-bg'), 'even one declared before the engine\'s sheet').toBe('red');
  });
});

describe('scrollers', () => {
  it('a wheel at a scroller\'s end moves nothing behind it, and a hidden bar takes no column', async () => {
    const p = await draw('<div style="height:3000px"><div class="ui-scroll" id="a" style="height:100px"><p style="height:400px">x</p></div><div class="ui-scroll ui-scroll--bare" id="b" style="height:100px;width:200px"><p style="height:400px">x</p></div></div>');
    await p.locator('#a').evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await p.locator('#a').hover(); await p.mouse.wheel(0, 300); await p.waitForTimeout(150);
    expect(await p.evaluate(() => scrollY)).toBe(0);
    expect(await p.locator('#b').evaluate((e: HTMLElement) => e.offsetWidth - e.clientWidth)).toBe(0);
  });
  it('the bar\'s fade reaches the scroller alone, not the subtrees it holds', async () => {
    const p = await draw('<div class="ui-scroll" data-scrolling id="a" style="height:80px"><div id="in"><b>x</b></div></div>');
    await p.waitForTimeout(60);
    const fade = (sel: string): Promise<number> => css(p, sel, '--sb-a').then(Number);
    expect(await fade('#a')).toBeGreaterThan(0);
    expect(await fade('#in > b')).toBe(0);
  });
});

describe('a stack of bots', () => {
  it('overlaps by one share of an orb at any size, every orb whole, the next and the "+N" on top', async () => {
    const share = async (size: number): Promise<number> => {
      const p = await draw(stack({ members: BOTS, size, max: 3, still: true }));
      const a = await boxOf(p, 'orb-avatar', 0), b = await boxOf(p, 'orb-avatar', 1);
      expect(b.x).toBeLessThan(a.x + a.width);
      for (const k of ['clip-path', 'mask-image', '-webkit-mask-image']) expect(await css(p, ':has(> orb-avatar)', k)).toBe('none');
      const more = await boxOf(p, '[data-more]'), top = await p.evaluate(([x, y]) => document.elementFromPoint(x ?? 0, y ?? 0)?.hasAttribute('data-more'), [more.x + 2, more.y + more.height / 2]);
      expect(more.x).toBeLessThan(b.x + b.width); expect(top).toBe(true);
      return (a.x + a.width - b.x) / a.width;
    };
    expect(await share(18)).toBeCloseTo(await share(48), 1);
    const p = await draw(kit.html.avatar({ variant: 'stack', members: BOTS, size: 48, max: 3 })), a = await boxOf(p, 'orb-avatar', 0), b = await boxOf(p, 'orb-avatar', 1);
    expect((a.x + a.width - b.x) / a.width, 'the kit\'s own stacks take the same step').toBeCloseTo(await share(48), 1);
  });
});

describe('pressing', () => {
  const scaled = async (html: string, sel: string): Promise<boolean> => {
    const p = await draw('<div style="padding:40px">' + html + '</div>');
    await p.locator(sel).first().hover(); await p.mouse.down(); await p.waitForTimeout(80);
    return (await css(p, sel, 'transform')) !== 'none';
  };
  const B = '[data-kit~="Button"]', go = kit.html.button({ label: 'Go' });
  it('scales a Button on its own, and only colours one set in a container\'s corner', async () => {
    expect(await scaled(go, B)).toBe(true);
    expect(await scaled(kit.html.notice({ text: 'Saved', actions: [{ label: 'Undo' }] }), B), 'Notice').toBe(false);
    expect(await scaled(kit.html.systemLine({ variant: 'error', text: 'Stopped', action: 'Start it again' }), B), 'SystemLine').toBe(false);
    expect(await scaled(kit.html.menu({ label: 'x', entries: [{ label: 'a' }], foot: go }), B), 'Menu\'s foot').toBe(false);
    expect(await scaled(kit.html.queue({ items: ['One'] }), B), 'Queue').toBe(false);
    expect(await scaled(kit.html.askCard({ ask: 'Deploy?', answers: [{ label: 'Yes' }] }), '[data-kit~="Chip"]'), 'a Block').toBe(false);
  });
  it('never scales the anchor of an open menu', async () => { expect(await scaled(kit.html.button({ label: 'Go', attrs: { 'aria-expanded': 'true' } }), B)).toBe(false); });
});

describe('the focus ring', () => {
  const reach = async (html: string, sel: string): Promise<number> => {
    const p = await draw(html);
    await p.keyboard.press('Shift'); await p.locator(sel).first().focus();
    expect(await css(p, sel, 'outline-style'), sel).not.toBe('none');
    return parseFloat(await css(p, sel, 'outline-offset')) + parseFloat(await css(p, sel, 'outline-width'));
  };
  it('stands inside a control that fills a track, a row or a box that clips', async () => {
    const line = [{ text: 'a' }];
    const CASES: ReadonlyArray<readonly [string, string]> = [
      [kit.html.segmented({ label: 'x', value: 'a', items: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }), '[data-kit-part~="SegmentedItem"]'],
      [kit.html.scrollFrame({ body: 'words', label: 'Words' }), '[tabindex="0"]'],
      [kit.html.turnFoot({ kind: 'session', label: 'Checkpoint 3', model: 'opus' }), 'button'],
      [kit.html.disclosure({ summary: 'Read 6 files', steps: [{ text: 'a' }] }), 'button'],
      ['<div data-kit="Well">' + kit.html.hoverBar({ label: 'x', actions: [{ value: 'copy', icon: 'copy', label: 'Copy' }] }) + '</div>', '[data-act]'],
      [kit.html.menu({ label: 'x', entries: [{ label: 'a' }], foot: kit.html.button({ label: 'Go' }) }), '[data-kit~="Button"]'],
      [kit.html.card({ rows: [{ label: 'Model', action: 'opens' }] }), '[role="button"]'],
      [kit.html.diffView({ path: 'a.ts', lines: line }), '[tabindex="0"]']
    ];
    for (const [html, sel] of CASES) expect(await reach(html, sel), sel).toBeLessThanOrEqual(0);
  });
  it('of the kit gives way to a component\'s own, even one declared before it', async () => {
    const p = await draw('<button id="own" class="own">x</button>', { first: '.own:focus-visible { outline: 7px solid red; }' });
    await p.keyboard.press('Shift'); await p.locator('#own').focus();
    expect(await css(p, '#own', 'outline-width')).toBe('7px');
  });
});

describe('a sweep over words', () => {
  const LINES: ReadonlyArray<readonly [string, string]> = [['StatusLine', kit.html.statusLine({ kind: 'system', phrase: 'Reading', working: true })], ['Orbit', kit.html.orbit({ label: 'Connecting' })], ['StatusWord', kit.html.statusWord({ text: 'running', pulse: true })]];
  it('never masks, clips or fades the words themselves, moving or at rest', async () => {
    for (const [name, html] of LINES.slice(0, 2)) for (const motion of [true, false]) {
      const p = await draw(html, { motion }), words = ':has(> [data-text])';
      for (const k of ['mask-image', '-webkit-mask-image', 'clip-path', 'filter']) expect(await css(p, words, k), name + ' ' + k).toBe('none');
      expect(await css(p, words, 'opacity')).toBe('1');
      expect(await css(p, words, '-webkit-text-fill-color')).toBe(await css(p, words, 'color'));
    }
  });
  it('keeps its bright copy on the words: the window and the copy in it move against each other on one clock', async () => {
    for (const [name, html] of LINES.slice(0, 2)) {
      const p = await draw(html, { motion: true });
      const off = await p.locator('[data-text]').first().evaluate((e: HTMLElement) => {
        const all = e.getAnimations({ subtree: true });
        return [0.1, 0.35, 0.8].map((at) => {
          for (const a of all) { a.pause(); const d = a.effect?.getComputedTiming().duration as number; a.currentTime = d * at; }
          const x = (pseudo?: string): number => new DOMMatrix(getComputedStyle(e, pseudo).transform).m41;
          return { window: Math.abs(x()), apart: Math.abs(x() + x('::before')) };
        });
      });
      expect(Math.max(...off.map((o) => o.window)), name + ' moves').toBeGreaterThan(1);
      for (const o of off) expect(o.apart, name).toBeLessThan(0.5);
      const clocks = await p.locator('[data-text]').first().evaluate((e) => e.getAnimations({ subtree: true }).map((a) => { const t = a.effect?.getComputedTiming(); return [t?.duration, t?.delay, t?.iterations].join(); }));
      expect(new Set(clocks).size, name).toBe(1); expect(clocks).toHaveLength(2);
    }
  });
  it('stands over the line a drawn corner paints on the box around it', async () => {
    const p = await draw('<div data-t data-sq-on data-sq-mode="frame">' + (LINES[0]?.[1] ?? '') + '</div>', { motion: true });
    expect(Number(await css(p, ':has(> [data-text])', 'z-index'))).toBeGreaterThan(Number(await css(p, '[data-t]', 'z-index', '::after')));
  });
});

describe('under reduced motion', () => {
  const running = (p: Page, sel = '#hx-app'): Promise<{ props: string[]; loops: boolean; delay: number; duration: number }[]> => p.locator(sel).first().evaluate((e) => e.getAnimations({ subtree: true }).map((a) => {
    const k = a.effect as KeyframeEffect, t = k.getTiming();
    return { props: [...new Set(k.getKeyframes().flatMap((f) => Object.keys(f)).filter((x) => !/^(offset|easing|composite|computedOffset)$/.test(x)))], loops: t.iterations === Infinity, delay: t.delay ?? 0, duration: Number(t.duration) };
  }));
  it('a live thing rests', async () => {
    const html = kit.html.statusWord({ text: 'running', pulse: true }) + kit.html.statusLine({ kind: 'system', phrase: 'Reading', working: true }) + kit.html.listRow({ title: 'a', working: true });
    expect((await running(await draw(html, { motion: true }))).length).toBeGreaterThan(0);
    expect(await running(await draw(html))).toEqual([]);
  });
  it('a loader breathes where it stands, it does not freeze', async () => {
    const loops = (await running(await draw(kit.html.orbit({})), '[data-kit~="Orbit"]')).filter((a) => a.loops && a.props.join() === 'opacity');
    expect(loops.length).toBeGreaterThan(0);
  });
  it('the first run\'s page fades in as one: nothing travels, nothing waits', async () => {
    const all = (await running(await draw(kit.html.setupPage({ title: 'Hi', lede: 'A minute.', mark: 'hero', enter: 'hello', actions: [{ label: 'Go', value: 'go' }], skip: { label: 'Skip', value: 'skip' } })))).filter((a) => !a.loops);
    expect(all.length).toBeGreaterThan(3);
    expect(new Set(all.map((a) => a.props.join())), 'only opacity').toEqual(new Set(['opacity']));
    expect(new Set(all.map((a) => a.delay + '/' + a.duration)).size, 'together').toBe(1);
  });
});

describe('parts with a trap in their CSS', () => {
  it('ScrollFrame: nothing on the frame or its edges box cuts the blur off from what it sits over', async () => {
    const p = await draw(kit.html.scrollFrame({ body: 'words', look: 'blur' }));
    for (const sel of ['[data-kit~="ScrollFrame"]', ':has(> [data-edge])']) for (const [k, none] of [['opacity', '1'], ['filter', 'none'], ['mask-image', 'none'], ['clip-path', 'none']] as const) expect(await css(p, sel, k), sel + ' ' + k).toBe(none);
  });
  it('SelectedMark: an outline\'s box holds the whole ring its filter draws and takes no more room for it; a circle\'s ring is no outline or border', async () => {
    const face = '<b style="display:block;width:28px;height:28px"></b>', M = '[data-kit~="SelectedMark"]';
    const p = await draw('<div id="host" style="display:inline-block;line-height:0">' + kit.html.selectedMark({ variant: 'contour', on: true, face }) + '</div>' + kit.html.selectedMark({ variant: 'contour', on: true, round: true, face }));
    const ring = parseFloat(await css(p, M, '--sel-gap')) + parseFloat(await css(p, M, '--sel-w')), mark = await boxOf(p, M), inner = await boxOf(p, M + ' > b'), host = await boxOf(p, '#host');
    expect(ring).toBeGreaterThan(0);
    expect(inner.x - mark.x).toBeGreaterThanOrEqual(ring); expect(host.width).toBeCloseTo(inner.width, 1);
    const round = p.locator(M).nth(1);
    expect(await round.evaluate((e) => { const c = getComputedStyle(e, '::after'); return [c.boxShadow !== 'none', c.outlineStyle, c.borderTopStyle]; })).toEqual([true, 'none', 'none']);
  });
  it('InlineChip: a reference too long for its line keeps its words on the line\'s baseline', async () => {
    const p = await draw('<p style="width:200px;margin:0">at ' + kit.html.inlineChip({ kind: 'reference', text: 'src/a/very/long/path/that/never/ends/in/this/line/at/all.ts' }) + '</p>'), chip = p.locator('p > *');
    const off = await chip.evaluate((e: HTMLElement) => { const was = e.getBoundingClientRect().top; e.style.overflow = 'visible'; return [e.scrollWidth > e.clientWidth, Math.abs(e.getBoundingClientRect().top - was)]; });
    expect(off[0], 'it is cut').toBe(true); expect(off[1]).toBeLessThan(0.5);
  });
  it('Avatar: a mark wider than its box stays centred on it', async () => {
    const p = await draw('<style>boopis-logo { display: block; width: 180px; height: 20px; }</style><div style="padding:100px">' + kit.html.avatar({ variant: 'logomark' }) + '</div>');
    const box = await boxOf(p, '[data-kit~="Avatar"]'), mark = await boxOf(p, 'boopis-logo');
    expect(mark.width).toBeGreaterThan(box.width);
    expect(mark.x + mark.width / 2).toBeCloseTo(box.x + box.width / 2, 0);
  });
  it('Rail: a room\'s "+N" stands right beside its orbs, on their middle and inside the tile, on either rail', async () => {
    for (const size of ['a', 'b'] as const) {
      const p = await draw(kit.html.rail({ size, bots: [], groups: [{ name: 'crew', members: BOTS }] }));
      const tile = await boxOf(p, 'button:has([data-more])'), more = await boxOf(p, '[data-more]'), orbs = await Promise.all([0, 1, 2].map((i) => boxOf(p, 'button:has([data-more]) orb-avatar', i)));
      const right = Math.max(...orbs.map((b) => b.x + b.width));
      expect(more.x + more.width).toBeLessThanOrEqual(tile.x + tile.width + 0.5);
      expect(more.x).toBeGreaterThanOrEqual(right - 1); expect(more.x - right).toBeLessThan(4);
      expect(more.y + more.height / 2).toBeCloseTo(tile.y + tile.height / 2, 0);
      expect(more.height).toBeLessThanOrEqual((orbs[0]?.height ?? 0) / 2 + 1);
    }
  });
  it('ListRow: the main bot\'s row paints nothing across the column, hovered or open: its tile answers the pointer', async () => {
    for (const current of [false, true]) {
      const p = await draw(kit.html.listRow({ variant: 'head', title: 'boopis', bot: { id: 'boopis', name: 'boopis' }, current }));
      const row = '[data-kit~="ListRow"]', tile = row + ' > *';
      expect(clear(await css(p, tile, 'background-color'))).toBe(true);
      await p.locator(tile).hover(); await p.waitForTimeout(60);
      expect(clear(await css(p, row, 'background-color'))).toBe(true); expect(clear(await css(p, row, '--sq-bg'))).toBe(true);
      expect(clear(await css(p, tile, 'background-color'))).toBe(false);
    }
  });
  it('Field: a shake gives no scroller a sideways scroll', async () => {
    const p = await draw('<div id="s" style="width:300px;overflow:auto;padding:8px">' + kit.html.field({ id: 'f', label: 'Key' }) + '</div>');
    expect(await p.evaluate(() => { const s = document.getElementById('s') as HTMLElement, b = document.getElementById('f')?.parentElement as HTMLElement; b.setAttribute('data-shake', ''); b.style.transform = 'translateX(30px)'; return s.scrollWidth - s.clientWidth; })).toBe(0);
  });
  it('Field: a search draws no clear button of the platform\'s', async () => {
    const p = await draw(kit.html.field({ id: 'f', kind: 'search', label: 'Find', value: 'dock' })), f = p.locator('#f');
    await f.hover(); await p.waitForTimeout(60);
    const asSearch = await f.screenshot();
    expect(await f.getAttribute('type')).toBe('search');
    await f.evaluate((e) => { e.setAttribute('type', 'text'); });
    expect(asSearch.equals(await f.screenshot())).toBe(true);
  });
  it('Tiles: a lab\'s open tile shows that it is open in both themes (a `none` in a list of shadows would void them all)', async () => {
    for (const theme of ['dark', 'light'] as const) {
      const p = await draw(kit.html.tiles({ variant: 'labs', label: 'Labs', tiles: [{ label: 'A', value: 'a', opens: true, chosen: true }] }), { theme });
      expect(await css(p, '[aria-expanded="true"]', 'box-shadow'), theme).not.toBe('none');
    }
  });
  it('Tiles: a lab with no status word stands at the height of one that has it', async () => {
    const p = await draw(kit.html.tiles({ variant: 'labs', label: 'Labs', tiles: [{ label: 'One', value: 'a', word: { text: 'Signed in' } }, { label: 'Two', value: 'b' }] }), { height: 1000 });
    const y = (words: string): Promise<number> => p.getByText(words, { exact: true }).boundingBox().then((b) => b?.y ?? NaN);
    expect(await y('Two')).toBeCloseTo(await y('One'), 0);
  });
  it('SetupPage: what went wrong stands under the actions and moves nothing the person is looking at', async () => {
    const at = async (error?: string): Promise<number[]> => { const p = await draw(kit.html.setupPage({ title: 'Hi', lede: 'x', bodyHTML: '<p>card</p>', actions: [{ label: 'Go', value: 'go' }], ...(error ? { error } : {}) })); return [(await boxOf(p, '[data-setup="go"]')).y, (await boxOf(p, 'h1')).y]; };
    expect(await at('The key was refused.')).toEqual(await at());
    await at('The key was refused.');
    const said = await boxOf(page as Page, '[role="alert"]'), go = await boxOf(page as Page, '[data-setup="go"]');
    expect(said.y).toBeGreaterThanOrEqual(go.y + go.height);
  });
  it('Mark: with forced colours, which draw no underline of ours, an explained label shows its sign; else it does not', async () => {
    const html = kit.html.card({ rows: [{ label: 'Smart', explain: 'Picks a model' }] });
    const seen = async (forced: boolean): Promise<boolean> => (await draw(html, { forced })).locator('[data-explain] svg').isVisible();
    expect([await seen(true), await seen(false)]).toEqual([true, false]);
  });
  it('Well: selecting code takes no line number with it', async () => {
    const p = await draw(kit.html.well({ text: 'let a;\nlet b;', start: 41 }));
    expect(await p.evaluate(() => { getSelection()?.selectAllChildren(document.querySelector('pre') as Element); return getSelection()?.toString().replace(/\s+/g, ' ').trim(); })).toBe('let a; let b;');
  });
  it('Dock: a press on its black goes no further, though no control stands there', async () => {
    const p = await draw('<button id="under" style="position:absolute;inset:0;width:100%;height:300px">under</button><div style="position:absolute;top:100px;left:300px">' + kit.html.dock({ bots: BOTS }) + '</div>');
    const black = await p.evaluate(() => {
      const path = document.querySelector('[data-kit~="Dock"] svg path') as SVGPathElement, m = path.getScreenCTM() as DOMMatrix, b = path.getBBox(), body = (document.querySelector('[data-kit~="Dock"]') as HTMLElement).getBoundingClientRect();
      const inside: { hit: string; shoulder: boolean }[] = [];
      for (let x = b.x + 1; x < b.x + b.width; x += 3) for (let y = b.y + 2; y < b.y + b.height; y += 6) {
        if (!path.isPointInFill(new DOMPoint(x, y))) continue;
        const at = new DOMPoint(x, y).matrixTransform(m);
        inside.push({ hit: document.elementFromPoint(at.x, at.y)?.id ?? '', shoulder: at.x < body.left || at.x > body.right });
      }
      return { points: inside.length, shoulders: inside.filter((i) => i.shoulder).length, through: inside.filter((i) => i.hit === 'under').length, beside: document.elementFromPoint(body.left - 60, body.top + 10)?.id };
    });
    expect(black.shoulders).toBeGreaterThan(0);
    expect([black.through, black.beside]).toEqual([0, 'under']);
  });
});

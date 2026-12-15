// @vitest-environment jsdom
/* StatusLine: its tests at the kit's two unit levels (docs/kit/TERMS.md). Story: its props drawn as markup and states. Scene: its
   behaviour in jsdom, keys and clicks to events and ARIA. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { kit } from '../index';
import { contract } from './status-line';

const V7 = join(__dirname, '..'), UI = join(V7, '..', '..', '..');
const sheet = (...p: string[]): string => readFileSync(join(...p), 'utf8');
/* a block `@media <query> { … }` by its braces: `keep` puts its rules in the sheet unconditionally, otherwise it is dropped */
function media(css: string, query: string, keep: boolean): string {
  for (let at = css.indexOf('@media ' + query); at >= 0; at = css.indexOf('@media ' + query)) {
    const open = css.indexOf('{', at);
    let depth = 1, i = open + 1;
    for (; depth; i++) depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
    css = css.slice(0, at) + (keep ? css.slice(open + 1, i - 1) : '') + css.slice(i);
  }
  return css;
}
/* the effect off, on an engine in full motion: every mask and clip declaration gone, every @supports branch gone, the motion block's
   rules applied and the reduced-motion ones not. What is left is what an engine that draws none of the effect shows */
const effectOff = (css: string): string => media(media(css.replace(/@supports[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, ''), '(prefers-reduced-motion: reduce)', false), '(prefers-reduced-motion: no-preference)', true)
  .replace(/(?:-webkit-)?(?:mask(?:-[a-z]+)?|background-clip|text-fill-color)\s*:[^;}]*;?/g, '');
const KIT_CSS = ['status-line/status-line.css', 'tool-row/tool-row.css', 'orbit/orbit.css', 'status-word/status-word.css', 'chip/chip.css'];
const ALPHA = (c: string): number => { const m = /rgba?\(([^)]*)\)/.exec(c); const v = m?.[1]?.split(/[ ,/]+/).filter(Boolean) ?? []; return v.length > 3 ? Number(v[3]) : m ? 1 : 0; };
/* every stylesheet the app loads, for the scan below */
const cssFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? cssFiles(join(dir, d.name)) : d.name.endsWith('.css') ? [join(dir, d.name)] : []);

const put = <T extends HTMLElement>(n: T): T => { document.body.replaceChildren(n); return n; };
const EX: Parameters<typeof kit.html.statusLine>[0] = { phrase: 'Reading the tests' };
beforeEach(() => { document.body.replaceChildren(); });

describe('story: StatusLine', () => {
  it('draws the component its contract names (data-kit="StatusLine")', () => {
    const el = put(kit.statusLine(EX));
    expect(el.matches('[data-kit~="StatusLine"]') || !!el.querySelector('[data-kit~="StatusLine"]')).toBe(true);
    expect(contract.name).toBe('StatusLine');
  });
  it('a polite status that shimmers while it works; inside the pill it has no live region', () => {
    const s = put(kit.statusLine({ kind: 'system', phrase: 'Reading the tests' }));
    expect([s.getAttribute('role'), s.getAttribute('aria-live'), s.hasAttribute('data-working')]).toEqual(['status', 'polite', true]);
    expect(s.querySelector('.k7-shimmer')?.textContent).toBe('Reading the tests');
    const p = put(kit.statusLine({ kind: 'system', phrase: 'Done', working: false, inPill: true }));
    expect([p.hasAttribute('role'), p.hasAttribute('data-working')]).toEqual([false, false]);
  });
  it('the words of every shimmer are real text in --text-dim, and still read with the effect\'s CSS off (masks, clips, @supports)', () => {
    const style = document.createElement('style');
    style.textContent = effectOff(sheet(UI, 'src', 'styles', 'tokens.v7.css') + KIT_CSS.map((f) => sheet(V7, f)).join('\n'));
    document.head.appendChild(style);
    try {
      for (const theme of ['dark', 'light']) {
        const root = put(document.createElement('div'));
        root.dataset.ui = 'v7'; root.dataset.theme = theme;
        root.innerHTML = kit.html.statusLine({ kind: 'system', phrase: 'Putting a team together' }) +
          kit.html.toolRow({ kind: 'edit', tool: 'Edit', target: 'src/billing.ts', state: 'running' }) +
          kit.html.toolRow({ variant: 'bot', tool: 'terminal', target: 'pnpm test', state: 'running' }) +
          kit.html.orbit({ label: 'Connecting' }) + kit.html.statusWord({ text: 'retrying', live: true }) +
          '<span data-rest style="color: var(--text-dim)">rest</span>';
        const rest = getComputedStyle(root.querySelector('[data-rest]') as HTMLElement).color;
        expect(ALPHA(rest), theme + ': the rest colour resolves to a visible token').toBeGreaterThan(0.5);
        const words = [...root.querySelectorAll<HTMLElement>('.k7-shimmer')];
        expect(words.map((w) => w.textContent)).toEqual(['Putting a team together', 'Edit', 'terminal', 'Connecting', 'retrying']);
        for (const w of words) {
          const cs = getComputedStyle(w);
          expect([w.firstChild?.nodeType, w.firstChild?.textContent], theme + ': the words are the element\'s own text node').toEqual([Node.TEXT_NODE, w.textContent]);
          expect(cs.color, theme + ': "' + String(w.textContent) + '" is painted in --text-dim').toBe(rest);
          expect(cs.getPropertyValue('-webkit-text-fill-color') || cs.color).not.toMatch(/transparent|rgba\(0, 0, 0, 0\)/);
          const glint = w.querySelector('.k7-shimmer__glint') as HTMLElement;
          expect([glint.getAttribute('aria-hidden'), glint.textContent, glint.dataset.text]).toEqual(['true', '', w.textContent]);
        }
      }
    } finally { style.remove(); }
  });
  it('no stylesheet paints words only through a mask or a clip (the effect is always added over plain words)', () => {
    const bad = cssFiles(join(UI, 'src')).flatMap((f) => (readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
      .match(/(?:(?:-webkit-)?(?:background|mask)-clip\s*:\s*text|text-fill-color\s*:\s*transparent|(?:^|[{;\s])color\s*:\s*transparent)[^;}]*/g) ?? []).map((d) => f.slice(UI.length + 1) + ': ' + d.trim()));
    expect(bad).toEqual([]);
  });
  it('the glint\'s copy is the words, escaped once: quotes and ampersands survive the attribute', () => {
    const s = put(kit.statusLine({ kind: 'system', phrase: 'Reading "notes" & <tests>' }));
    const w = s.querySelector('.k7-shimmer') as HTMLElement;
    expect([w.textContent, (w.querySelector('.k7-shimmer__glint') as HTMLElement).dataset.text]).toEqual(['Reading "notes" & <tests>', 'Reading "notes" & <tests>']);
    expect(put(kit.statusLine({ kind: 'system', phrase: 'Done', working: false })).querySelector('.k7-shimmer, .k7-shimmer__glint')).toBeNull();
  });
});

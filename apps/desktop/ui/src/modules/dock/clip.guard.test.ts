import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..', '..');
const SRC = join(ROOT, 'src');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const rel = (p: string): string => relative(ROOT, p).split('\\').join('/');
const read = (p: string): string => readFileSync(join(ROOT, p), 'utf8');
const SOURCES = walk(SRC).map(rel).filter((p) => /\.(ts|css)$/.test(p) && !/\.test\.ts$/.test(p) && !p.startsWith('src/lab/') && !p.startsWith('src/vendor/'));
const CLIP_CSS = /(?:^|[{;\s])clip\s*:/;
const CLIP_TS = /\.style\.clip\s*=|setProperty\(\s*['"]clip['"]|\[\s*['"]clip['"]\s*\]\s*=/;
const writesClip = (p: string, l: string): boolean => (p.endsWith('.css') ? CLIP_CSS : CLIP_TS).test(l);
const HALF = /translate(?:X|3d)?\(\s*(?:calc\()?\s*-50%|translate\s*:\s*-50%/;

describe('the legacy clip property and clip-path in the dock', () => {
  it('the legacy clip is written nowhere', () => {
    const users = SOURCES.filter((p) => read(p).split('\n').some((l) => writesClip(p, l) && !/^\s*(\/\/|\*|\/\*)/.test(l)));
    expect(users.sort()).toEqual([]);
  });
  it('the dock has no clip-path', () => {
    const DOCK = SOURCES.filter((p) => p.startsWith('src/modules/dock/') || p.startsWith('src/components/v7/dock/'));
    const bad = DOCK.filter((p) => read(p).split('\n').some((l) => /clip-path|clipPath/.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l) && !/^\s{3}\S/.test(l)));
    expect(bad).toEqual([]);
  });
});

describe('nothing in the dock is centred with a transform', () => {
  const DOCK = SOURCES.filter((p) => p.startsWith('src/modules/dock/'));
  it('no -50% translation in the dock styles or scripts', () => {
    const bad = DOCK.flatMap((p) => read(p).split('\n').map((l, i) => [l, i + 1] as const).filter(([l]) => HALF.test(l) && !/^\s*(\/\/|\*|\/\*)/.test(l) && !/^\s{3}\S/.test(l)).map(([, n]) => p + ':' + n));
    expect(bad).toEqual([]);
  });
  it('the Dock is centred on the anchor by layout', () => {
    const css = read('src/modules/dock/dock.css');
    const rule = /^\.dk > \.k7-dock \{([^}]*)\}/m.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/margin-inline:\s*auto/);
    expect(rule).toMatch(/left:\s*-100vw/);
    expect(rule).toMatch(/right:\s*-100vw/);
    expect(rule).not.toMatch(/transform|translate\s*:\s*-50%/);
  });
});

describe('a bot past what fits stays drawn', () => {
  it('the row never hides an orb with `hidden` or `display: none`', () => {
    const ts = read('src/modules/dock/index.ts'), css = read('src/modules/dock/dock.css') + read('src/components/v7/dock/dock.css');
    expect(ts).not.toMatch(/\.hidden\s*=/);
    expect(css.split('\n').filter((l) => /k7-dock__orb[^{]*\{[^}]*display:\s*none/.test(l))).toEqual([]);
    const out = /^\.dk \.k7-dock__orb\[data-out\] \{([^}]*)\}/m.exec(css)?.[1] ?? '';
    expect(out).toMatch(/position:\s*absolute/);
    expect(out).toMatch(/opacity:\s*0/);
    expect(out).not.toMatch(/display|visibility/);
  });
});

describe('what the motion writes', () => {
  it('each item’s place is its own transform, whole: the kit’s translate and scale of custom properties are off in the live dock', () => {
    const css = read('src/modules/dock/dock.css'), ts = read('src/modules/dock/index.ts');
    expect(css).toMatch(/^\.dk \.k7-dock__orb, \.dk \.k7-dock__row > \[data-more\], \.dk \.k7-dock__cap, \.dk \.k7-dock__ask \{ translate: none; scale: none; \}/m);
    expect(ts).toMatch(/el\.style\.transform = tf/);
  });
  it('the dock’s box takes no pointer of its own: only what is drawn does', () => {
    const css = read('src/modules/dock/dock.css').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const sel of ['\\.dk', '\\.dk > \\.k7-dock']) expect(new RegExp('^' + sel + ' \\{[^}]*pointer-events: none;', 'm').test(css), sel).toBe(true);
  });
});

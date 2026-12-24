#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const SRC = join(here, '..', 'src', 'styles', 'tokens.v7.json');
const OUT = join(here, '..', 'src', 'styles', 'tokens.v7.css');
const t = JSON.parse(readFileSync(SRC, 'utf8'));

const R = '[data-ui="v7"]';
const DARK = `${R}, ${R}[data-theme="dark"], ${R} [data-theme="dark"]`;
const LIGHT = `${R}[data-theme="light"], ${R} [data-theme="light"]`;
const lightAnd = (s) => `${R}[data-theme="light"]${s}, ${R}[data-theme="light"] ${s}, ${R} [data-theme="light"]${s}, ${R} [data-theme="light"] ${s}`;

const dark = [], light = [], both = [];
const cur = Object.values(t.color).find((v) => v.css === '--current');
for (const v of Object.values(t.color)) {
  if ('value' in v) both.push(`${v.css}: ${v.value};`);
  else { dark.push(`${v.css}: ${v.dark};`); light.push(`${v.css}: ${v.light};`); }
}
for (const v of Object.values(t.font)) if (v.css) both.push(`${v.css}: ${v.value};`);
for (const [, s] of Object.entries(t.font.scale)) both.push(`${s.css}: ${s.size}px;`, `${s.css.replace('--fs', '--lh')}: ${s.line}px;`);
for (const v of Object.values(t.radius)) both.push(`${v.css}: ${typeof v.value === 'number' && v.css !== '--corner-smoothing' ? v.value + 'px' : v.value};`);
for (const p of Object.values(t.nesting.pads)) both.push(`${p.css}: ${p.calc || p.value + 'px'};`);
for (const [k, v] of Object.entries(t.space.steps)) both.push(`${k}: ${v}px;`);
for (const v of Object.values(t.size)) if (v.css && typeof v.value === 'number') both.push(`${v.css}: ${v.value}px;`);
for (const [k, v] of Object.entries(t.motion.easings)) both.push(`${k}: ${v.value};`);
for (const [k, v] of Object.entries(t.motion.durations)) both.push(`${k}: ${v.value};`);
for (const [k, v] of Object.entries(t.mark)) if (k.startsWith('--')) both.push(`${k}: ${v};`);
both.push(`--shadow-composer: ${t.elevation.composer.value};`);
for (const [k, v] of Object.entries(t.elevation.light)) if (k.startsWith('--')) light.push(`${k}: ${v};`);
both.push('--find-hit: color-mix(in srgb, var(--accent) 24%, transparent);', '--find-hit-now: color-mix(in srgb, var(--accent) 48%, transparent);');
dark.push('--shadow-inline: none;', '--shadow-pop: none;', '--shadow-modal: none;', '--shadow-window: none;');

dark.push('--look-bone: #efece6;', '--look-ink: #42424d;');
light.push('--look-bone: #ddd2bd;', '--look-ink: #1c1c24;');

dark.push('--sel-ground: var(--bg-3);', '--sel-step: .12;');
light.push('--sel-ground: var(--bg-3);', '--sel-step: -.12;');
dark.push('--hold-a: .35;', '--hold-a-on: .47;');
light.push('--hold-a: .47;', '--hold-a-on: .36;');
both.push('--sel-w: 1.5px;', '--sel-gap: 2px;', '--sel-pad: 5px;');
both.push('--progress-h: 4px;');
both.push('--drawer-run: 10%;');
for (const [list, hex] of [[dark, cur?.dark], [light, cur?.light]]) {
  if (!/^#[0-9a-f]{8}$/i.test(hex ?? '')) throw new Error('--current must be #rrggbbaa for --current-alpha, got ' + hex);
  list.push(`--current-alpha: ${+(parseInt(hex.slice(7, 9), 16) / 255).toFixed(4)};`);
}

const SPRINGS = {
  smooth: [592, 'linear(0, 0.0013 0.7%, 0.0051 1.4%, 0.0115 2.15%, 0.0202 2.9%, 0.0316 3.7%, 0.0459 4.55%, 0.083 6.4%, 0.1179 7.9%, 0.162 9.65%, 0.358 16.9%, 0.4493 20.45%, 0.4951 22.35%, 0.5373 24.2%, 0.5769 26.05%, 0.6131 27.85%, 0.6459 29.6%, 0.6765 31.35%, 0.7049 33.1%, 0.7319 34.9%, 0.7568 36.7%, 0.7802 38.55%, 0.8022 40.45%, 0.8227 42.4%, 0.8445 44.7%, 0.8645 47.1%, 0.8829 49.6%, 0.8992 52.15%, 0.9141 54.85%, 0.9274 57.65%, 0.9499 63.75%, 0.966 70%, 0.9782 77.05%, 0.9886 87.2%, 0.995 99.95%, 1)'],
  snappy: [539, 'linear(0, 0.0014 0.8%, 0.0059 1.65%, 0.0135 2.55%, 0.0239 3.45%, 0.0375 4.4%, 0.0535 5.35%, 0.0735 6.4%, 0.0967 7.5%, 0.1376 9.25%, 0.1898 11.3%, 0.407 19.25%, 0.5021 22.9%, 0.5498 24.85%, 0.5927 26.7%, 0.6331 28.55%, 0.671 30.4%, 0.7034 32.1%, 0.7337 33.8%, 0.7618 35.5%, 0.7878 37.2%, 0.8123 38.95%, 0.8348 40.7%, 0.8558 42.5%, 0.8753 44.35%, 0.8964 46.6%, 0.9152 48.9%, 0.932 51.3%, 0.9467 53.75%, 0.9597 56.35%, 0.9707 59.05%, 0.9801 61.9%, 0.988 64.95%, 0.9994 71.9%, 1.0051 80.35%, 1.0063 88.3%, 1.005 99.95%, 1)'],
  bouncy: [557, 'linear(0, 0.0017 0.85%, 0.0071 1.75%, 0.0158 2.65%, 0.0282 3.6%, 0.0445 4.6%, 0.0637 5.6%, 0.0867 6.65%, 0.1133 7.75%, 0.1617 9.55%, 0.2234 11.65%, 0.2857 13.65%, 0.4705 19.45%, 0.5762 22.95%, 0.6285 24.8%, 0.6753 26.55%, 0.7191 28.3%, 0.7588 30%, 0.7935 31.6%, 0.8245 33.15%, 0.854 34.75%, 0.8809 36.35%, 0.9053 37.95%, 0.9279 39.6%, 0.9485 41.3%, 0.9667 43%, 0.9842 44.9%, 0.9997 46.9%, 1.0128 48.95%, 1.0234 51.05%, 1.032 53.25%, 1.0384 55.55%, 1.0428 57.95%, 1.0453 60.55%, 1.0455 65.05%, 1.041 70.4%, 1.0158 88.7%, 1.0049 99.95%, 1)']
};
for (const [k, [ms, curve]] of Object.entries(SPRINGS)) both.push(`--ease-${k}: ${curve};`, `--dur-${k}: ${ms}ms;`);
both.push('--ease-motion: var(--ease-smooth);', '--dur-motion: var(--dur-smooth);');
const MOTION = (k) => `[data-motion="${k}"] ${R}, ${R}[data-motion="${k}"] { --ease-motion: var(--ease-${k}); --dur-motion: var(--dur-${k}); }`;

dark.push('--composer-line: var(--line-strong);', '--float-line: var(--line);', '--bubble-ring: var(--hair);', '--knob: #f5f5f5e6;', '--knob-sh: none;',
  '--track-off: var(--fill-2);', '--seg-on: var(--current);', '--seg-on-sh: none;', '--card-line: var(--hair);');
light.push('--composer-line: #1c1c1c14;', '--float-line: #1c1c1c0d;', '--bubble-ring: transparent;', '--knob: #ffffff;', '--knob-sh: 0 1px 2px #0000002e, 0 0 0 .5px #0000000f;',
  '--track-off: #1c1c1c1f;', '--seg-on: var(--bg-3);', '--seg-on-sh: inset 0 0 0 var(--hl) var(--line), var(--shadow-inline);', '--card-line: var(--float-line);');

const NAMED = {
  '--pad-bubble-y': 7, '--pad-bubble-x': 12,
  '--pad-row-y': 6, '--pad-row-x': 8,
  '--pad-btn': 16, '--pad-btn-card': 14, '--pad-btn-s': 12,
  '--pad-chip': 14,
  '--pad-set-x': 16, '--pad-set-y': 6,
  '--pad-nav-y': 7, '--pad-nav-x': 9,
  '--pad-set-page': 28, '--pad-set-gap': 22,
  '--pad-tip-y': 4, '--pad-tip-x': 6,
  '--pad-pill-y': 8, '--pad-pill-end': 14, '--pad-pill-start': 8,
  '--pad-kbd': 5,
  '--pad-inline': 7,
  '--pad-code-y': 1, '--pad-code-x': 5,
  '--pad-line': 10, '--pad-line-act': 3,
  '--pad-queue': 4,
  '--pad-text': 4,
  '--gap-hair': 2,
  '--gap-xs': 3, '--gap-s': 6, '--gap-row': 10,
  '--pad-chrome': 56,
  '--gutter': 30, '--gm': 22,
  '--pad-chip-mode': 10,
  '--pad-sel-start': 7, '--pad-sel-end': 5, '--gap-sel': 4,
  '--pad-need-start': 7, '--pad-need-end': 9,
  '--pad-field': 12, '--pad-field-y': 8,
  '--gap-label': 6
};
for (const [k, v] of Object.entries(NAMED)) both.push(`${k}: ${v}px;`);
both.push('--search-pill-w: 300px;', '--notch-h: 60px;', '--diff-n: 36px;', '--diff-g: 16px;', '--notch-ctl: 24px;', '--composer-max-h: 204px;', '--menu-w: 240px;', '--menu-list-w: 360px;', '--options-w: 372px;', '--pop-w: 260px;', '--on-danger: #ffffff;', '--logo-box: 72px;', '--logo-w: 32px;', '--tick: 6px;', '--seg-item-h: 26px;', '--kbd-h: 20px;', '--switch-w: 32px;', '--switch-h: 20px;', '--knob-d: 16px;', '--line-h: 26px;', '--line-h-act: 32px;', '--item-h: 60px;',
  '--item-mark: 40px;', '--session-h: 44px;', '--compact-h: 36px;', '--badge-h: 18px;', '--dot: 8px;', '--letter: 20px;', '--icon-s: 16px;',
  '--flag-ring: 2.5px;', '--hold-ring: 2px;', '--focus-w: 2px;', '--focus-off: 2px;', '--mark-gap-ch: 7ch;', '--tools-w: 520px;', '--sb-open-w: 300px;',
  // HAZARD: overflow-clip-margin takes no calc(), so the sum of --focus-w and --focus-off is written out as one length.
  '--focus-reach: 4px;',
  '--rail-b-w: 64px;', '--tile-b: 44px;', '--pane-orb: 64px;', '--dk-row-h: 72px;', '--dk-compact-h: 48px;', '--dk-open-w: 640px;', '--dk-open-h: 432px;',
  '--dk-row-max: 640px;', '--dk-compact-max: 380px;', '--dk-orb: 40px;', '--dk-orb-hover: 52px;', '--dk-orb-near: 46px;', '--dk-orb-compact: 24px;',
  '--dk-gap: 14px;', '--dk-gap-compact: 8px;', '--dk-r-compact: 24px;', '--dk-inset: 8px;', '--dk-cap-min: 150px;', '--dk-ask-gap-compact: 5px;', '--hl: 1px;');
both.push('--file-w: 260px;',
  '--composer-w: 720px;', '--composer-w-pane: 600px;',
  '--composer-bottom: 24px;', '--composer-above-dock: 96px;',
  '--thread-top: 72px;',
  '--pad-pane-top: 64px;', '--pane-sec-top: 14px;',
  '--pad-empty-list: 18px;',
  '--pad-pane-top-session: 58px;',
  '--name-top: 14px;', '--orb-main: 44px;', '--pane-stack: 32px;',
  '--hover-ctl: 28px;', '--step-dot: 7px;',
  '--stop-glyph: 10px;', '--r-stop: 2px;',
  '--wc-w: 32px;', '--wc-h: 28px;', '--icon-l: 18px;',
  '--find-w: 360px;', '--well-thread-h: 240px;',
  '--pad-wide: 18px;', '--wide-h: 640px;', '--wide-head: 52px;',
  '--palette-h: 520px;',
  '--setup-mark-y: 98px;', '--setup-head-y: 196px;', '--setup-lede-w: 420px;', '--setup-card-w: 520px;', '--setup-gap: 28px;',
  '--setup-scene-w: 760px;', '--setup-scene-h: 300px;', '--setup-hero-w: 240px;', '--setup-hero-h: 160px;', '--setup-hero-logo: 96px;',
  '--setup-acts-y: 640px;', '--setup-acts-w: 288px;', '--setup-skip-x: 24px;', '--setup-skip-y: 20px;',
  '--ns-q-w: 440px;', '--chat-head-orb-w: 88px;', '--chat-head-orb-h: 72px;', '--tile-h: 100px;',
  '--stagger: 55ms;', '--ease-travel: cubic-bezier(.32, 0, .12, 1);',
  '--scroll-size: 8px;', '--scroll-thumb: 6px;', '--scroll-thumb-active: 8px;', '--scroll-thumb-min: 32px;',
  '--scroll-thumb-color: color-mix(in srgb, var(--text) 24%, transparent);', '--scroll-thumb-color-active: color-mix(in srgb, var(--text) 40%, transparent);',
  '--scroll-idle: 800ms;',
  '--scroll-edge: 28px;', '--scroll-edge-blur: 1px;', '--scroll-edge-tint: 50%;',
  '--field-lines-max: 8;',
  '--dur-spin: 700ms;',   
  '--dur-handoff: 450ms;',
  '--dur-orbit: 1100ms;', '--orbit-w: 28px;', '--orbit-dot: 8px;', '--orbit-sat: 4px;',
  '--screen-ratio: 16 / 10;', '--screen-thumb: calc(var(--ctl) * 2);',
  '--dur-land: 680ms;', '--dur-pick: 660ms;', '--pick-arc: 40px;',
  '--dur-travel: 640ms;',
  '--delay-step-you: 80ms;', '--delay-step-say: 400ms;', '--step-line: 500ms;', '--step-card: 400ms;',
  '--delay-open-side: 140ms;', '--delay-open-pill: 260ms;', '--delay-open-composer: 320ms;', '--delay-open-words: 520ms;',
  '--dur-dip-edge: 90ms;', '--dur-dip-gap: 60ms;',
  '--dur-morph: 380ms;','--dur-morph-fade: 110ms;', '--delay-morph-body: 200ms;', '--delay-morph-fade: 220ms;', '--delay-morph-wake: 600ms;', '--delay-morph-happy: 900ms;', '--delay-morph-tab: 1300ms;',
  '--dur-word: 350ms;',
  '--dur-dip: 160ms;',
  '--dur-shake: 500ms;', '--ease-shake: linear(0, -0.28, -0.529, -0.735, -0.886, -0.975, -1, -0.962, -0.866, -0.721, -0.537, -0.329, -0.109, 0.107, 0.307, 0.479, 0.613, 0.704, 0.747, 0.741, 0.69, 0.599, 0.475, 0.326, 0.165, 0, -0.157, -0.298, -0.413, -0.498, -0.548, -0.562, -0.541, -0.487, -0.405, -0.302, -0.185, -0.062, 0.06, 0.173, 0.269, 0.345, 0.396, 0.42, 0.417, 0.388, 0.337, 0.267, 0.184, 0.093, 0, -0.088, -0.167, -0.232, -0.28, -0.308, -0.316, -0.304, -0.274, -0.228, -0.17, -0.104, -0.035, 0.034, 0.097, 0.151, 0.194, 0.223, 0.236, 0.234, 0.218, 0.189, 0.15, 0.103, 0.052, 0, -0.05, -0.094, -0.131, -0.158, -0.173, -0.178, -0.171, -0.154, -0.128, -0.096, -0.058, -0.019, 0.019, 0.055, 0.085, 0.109, 0.125, 0.133, 0.132, 0.123, 0.107, 0.084, 0.058, 0.029, 0);',
  '--ns-top: 64px;', '--ns-bottom: 250px;', '--ns-wait-w: 520px;', '--ns-wait-top: 40px;', '--ns-mark: 72px;', '--ns-logo: 44px;', '--offer-w: 470px;', '--ns-offer-top: 22px;');

const css = `/* Generated from tokens.v7.json by scripts/build-tokens-v7.mjs. Do not edit: run \`pnpm tokens\`. */
${DARK} { color-scheme: dark;
  ${dark.join('\n  ')}
}
${LIGHT} { color-scheme: light;
  ${light.join('\n  ')}
}
${R} {
  ${both.join('\n  ')}
}
/* one device pixel (elevation.hairline) */
@media (min-resolution: 1.5dppx) { ${R} { --hl: 0.625px; } }
@media (min-resolution: 2dppx) { ${R} { --hl: 0.5px; } }
/* the motion a person chooses: the root's data-motion swaps the standard curve on every v7 root under it */
${MOTION('snappy')}
${MOTION('bouncy')}
/* theme customization (section 18): corners C, rounder */
${R}[data-radii="c"], ${R} [data-radii="c"] { --r-bubble: 22px; --r-dialog: 24px; --r-menu: 18px; --r-card: 16px; --r-tile: 16px; --r-field: 12px; --r-nav: 10px; --r-tip: 8px; --r-composer: 22px; }
/* theme customization (section 18): the light shadows B (hairline + half) and C (flat); A is the standard */
${lightAnd('[data-shadow="b"]')} {
  --shadow-inline: 0 2px 6px -1px #1c1c1c0d, 0 0 0 0.5px #1c1c1c1f; --shadow-pop: 0 6px 14px -3px #1c1c1c12, 0 0 0 0.5px #1c1c1c24;
  --shadow-modal: 0 12px 24px -6px #1c1c1c14, 0 0 0 0.5px #1c1c1c24; --float-line: #1c1c1c1f; }
${lightAnd('[data-shadow="c"]')} {
  --shadow-inline: 0 0 0 0.5px #1c1c1c24; --shadow-pop: 0 0 0 0.5px #1c1c1c2e; --shadow-modal: 0 0 0 0.5px #1c1c1c2e; --float-line: #1c1c1c2e; }
/* reduced motion (motion.reduced): durations to 1 ms; the loops stop in the components */
@media (prefers-reduced-motion: reduce) {
  ${R} { --dur-press: 1ms; --dur-1: 1ms; --dur-out: 1ms; --dur-pop: 1ms; --dur-2: 1ms; --dur-dot: 1ms; --dur-slide: 1ms; --dur-3: 1ms; --mark-dur-in: 1ms; --mark-dur-out: 1ms; --stagger: 0ms; --dur-smooth: 1ms; --dur-snappy: 1ms; --dur-bouncy: 1ms; }
}
`;

if (process.argv.includes('--check')) {
  const now = readFileSync(OUT, 'utf8');
  if (now !== css) { console.error('tokens.v7.css is out of date: run pnpm tokens'); process.exit(1); }
  console.log('tokens.v7.css is current');
} else {
  writeFileSync(OUT, css);
  console.log('wrote', OUT);
}

/* journeys.md from the journeys' JSON: one row per journey and engine against PLAN.md section 2, then the R1, R5 and R10
   findings, the strips and the variant table. node tests/perf/journey-report.mjs DIR (DIR holds journeys-<engine>.json). */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] || '.';
const ENGINES = ['chromium', 'webkit-cpu', 'webkit'];
const data = Object.fromEntries(ENGINES.filter((e) => existsSync(join(dir, `journeys-${e}.json`))).map((e) => [e, JSON.parse(readFileSync(join(dir, `journeys-${e}.json`), 'utf8'))]));
/* J15's G4 comes from a run of its own (journeys-j15-<engine>.json: baseline and orbs-static, the orb worker wrapped and counted
   apart); its frame times stay the main run's, which had no wrapper */
const rest = {};
for (const e of Object.keys(data)) { const f = join(dir, `journeys-j15-${e}.json`); if (!existsSync(f)) continue; rest[e] = JSON.parse(readFileSync(f, 'utf8')); const b = rest[e].variants.baseline && rest[e].variants.baseline.j15; if (b && b.timing.g4) data[e].variants.baseline.j15.timing.g4 = b.timing.g4; }
const NAMES = Array.from({ length: 16 }, (_, i) => 'j' + (i + 1));
const pf = (ok) => (ok === null ? 'n/a' : ok ? 'pass' : '**fail**');
const L = [];
const longOf = (j) => (j.timing && j.timing.long ? j.timing.long : j.probe && !j.probe.error ? { count: j.probe.long, max: j.probe.longMax, probe: true } : null);

function g1(j) {
  const t = j.timing; if (!t || !t.runs) return ['error: ' + (t && t.error || 'no run').slice(0, 80), null];
  const lg = longOf(j);
  const ok = t.over20 === 0 && t.pctOver <= 5 && (!lg || lg.max <= 50);
  return [`p95 ${t.p95} / max ${t.max} ms, >20 ms: ${t.over20}, over budget ${t.pctOver}%, long ${lg ? lg.count + (lg.count ? ' (max ' + lg.max + ')' : '') + (lg.probe ? ' probe' : '') : '-'}`, ok];
}
function g2(j) {
  const s = j.sample; if (!s) return ['-', null]; if (s.error) return ['error: ' + s.error.slice(0, 80), null];
  const g = s.g2; if (g.minSteps === null) return ['nothing moved', null];
  const ok = g.minSteps >= 5 && g.maxJump <= 24 && (g.maxFirst ?? 0) <= 1 && !g.pops.length;
  return [`steps min ${g.minSteps}, jump max ${g.maxJump} px, first change frame ${g.maxFirst ?? '-'}, snaps ${g.snaps.length}, late ${g.pops.length}`, ok];
}
function g3(j) { const g = j.timing && j.timing.g3; if (!g) return ['', null]; return [`${g.sharePct}% of frames moved, max/median step ${g.maxOverMedian} (${g.maxStep}/${g.medianStep} px)`, g.sharePct >= 90 && g.maxOverMedian <= 2]; }
/* the orb drift is exempt (owner, 4 Dec): G4 is judged on everything else; the orbs' own main-thread scheduling is shown beside it */
function g4(j) {
  const g = j.timing && j.timing.g4; if (!g) return ['', null];
  if (!g.other) return [`rAF ${g.raf}, timers ${g.timeouts + g.intervals}, infinite animations ${g.infinite} (10 s, ${g.orbsInView} orbs in view)`, g.raf === 0 && g.timeouts + g.intervals === 0 && g.infinite === 0];
  return [`everything but the orbs: rAF ${g.other.raf}, timers ${g.other.timers}, infinite animations ${g.infinite}; the orbs on the page: rAF ${g.orbs.raf}, timers ${g.orbs.timers} (10 s, ${g.orbsInView} orbs in view)`, g.other.raf === 0 && g.other.timers === 0 && g.infinite === 0];
}

const first = Object.values(data)[0];
L.push('# Journeys baseline (P0)', '');
L.push(`Measured ${first ? first.when.slice(0, 10) : '?'} by \`apps/desktop/ui/tests/perf\` (\`run.mjs --journeys\`), the e2e build on the mock provider, ${first ? first.window : ''}, under Xvfb.`);
L.push('Engines: ' + Object.entries(data).map(([e, d]) => `\`${e}\` (${d.engine}, timing median of ${d.repeat})`).join(', ') + '.');
L.push('Thresholds are PLAN.md section 2: G1 no frame over 20 ms, at most 5% over the 60 Hz budget (16.7 ms + 1 ms jitter), no long task over 50 ms;',
  'G2 every mover at least 5 intermediate positions, no one-frame jump over 24 px, the first change within one frame, nothing moving again after it settled;',
  'G3 the scroll position moves on at least 90% of frames while scrolling, no step over twice the median; G4 no rAF, timer or infinite animation at rest.', '');
L.push('How to read it:',
  '- G1 is the timing run (no sampling). Long tasks: Chromium\'s longtask observer; WebKitGTK has none, so its column is the busy probe\'s gaps over 50 ms, from a run of its own ("probe").',
  '- G2 comes from a second, identical run that reads every mover\'s box after layout each frame (a ResizeObserver tick). "First change frame" 1 means the change is in the first frame after the input. A step is a distinct position between start and end (an entering surface: a distinct opacity). Movers: the title pill, `.bt-col`/`.ss-col`, the composer zones, the dock, `.hx-right`, the notice, the sidebar and rail, the dialog card, menus, palette, tooltip, popover.',
  '- G3 wheel input: Chromium, CDP `Input.synthesizeScrollGesture` with a mouse source at 2500 px/s (100 px per 40 ms; Playwright\'s own wheel steps are not animated in headless Chromium, so they measure the input, not the page). WebKitGTK, real X wheel clicks (XTest buttons 4 and 5, one every 40 ms) into the window, so GTK and WebKit handle them as a mouse wheel.',
  '- Xvfb has no GPU and WebKitGTK\'s rAF is not tied to a display there (it runs past 60 fps when the main thread is free), so absolute numbers are for comparing builds, not machines (README).', '');

L.push('## Summary', '', '| Journey | Engine | G1 frames | G1 | G2 motion | G2 | G3 scroll | G3 | G4 rest | G4 |', '|---|---|---|---|---|---|---|---|---|---|');
for (const n of NAMES) for (const [e, d] of Object.entries(data)) {
  const j = d.variants.baseline && d.variants.baseline[n]; if (!j) continue;
  const a = g1(j), b = g2(j), c = g3(j), f = g4(j);
  const extra = n === 'j1' && j.timing && j.timing.interactiveMs !== undefined ? ` (interactive at ${j.timing.interactiveMs} ms)` : '';
  L.push(`| ${n.toUpperCase()} | ${e} | ${a[0]}${extra} | ${pf(a[1])} | ${b[0]} | ${pf(b[1])} | ${c[0]} | ${pf(c[1])} | ${f[0]} | ${pf(f[1])} |`);
}
L.push('', 'What each journey drives:', '');
for (const n of NAMES) { const j = Object.values(data).map((d) => d.variants.baseline && d.variants.baseline[n]).find((x) => x && x.timing && x.timing.label); const note = Object.values(data).map((d) => d.variants.baseline[n] && (d.variants.baseline[n].timing || {}).note).find(Boolean); if (j) L.push(`- ${j.timing.label}.` + (note ? ' ' + note + '.' : '')); }

L.push('', '## G2 detail: what snapped and what moved late', '');
for (const n of NAMES) {
  const rows = Object.entries(data).map(([e, d]) => [e, d.variants.baseline[n] && d.variants.baseline[n].sample]).filter(([, s]) => s && s.g2 && (s.g2.snaps.length || s.g2.pops.length || s.g2.noChange.length));
  if (!rows.length) continue;
  L.push(`**${n.toUpperCase()}**`);
  for (const [e, s] of rows) L.push(`- ${e}: ` + [s.g2.snaps.length ? 'snapped: ' + [...new Set(s.g2.snaps)].join('; ') : '', s.g2.pops.length ? 'moved again after settling: ' + [...new Set(s.g2.pops)].join('; ') : '', s.g2.noChange.length ? 'no mover changed after: ' + [...new Set(s.g2.noChange)].join(', ') : ''].filter(Boolean).join('. '));
  const seg = (Object.values(data)[0].variants.baseline[n].sample || {}).segs;
  if (seg && seg.length) L.push(`- first input in Chromium ("${seg[0].label}"), per mover (class, steps, largest jump px, first frame): ` + Object.entries(seg[0].movers).map(([m, v]) => `${m} ${v.cls} ${v.steps}/${v.jump}/${v.first}`).join(', '));
  L.push('');
}

L.push('## R1: animated properties other than transform and opacity', '', 'Every `document.getAnimations()` entry seen in a frame of the sample runs (transitions, CSS animations, WAAPI), by element and property. Discrete `visibility`/`display` transitions are left out.', '');
const r1 = new Map();
for (const [e, d] of Object.entries(data)) for (const n of NAMES) { const s = d.variants.baseline[n] && d.variants.baseline[n].sample; for (const v of (s && s.r1) || []) { const k = v.el + ' | ' + v.prop; const x = r1.get(k) || { el: v.el, prop: v.prop, kind: v.kind, j: new Set(), e: new Set() }; x.j.add(n.toUpperCase()); x.e.add(e); r1.set(k, x); } }
L.push('| Element | Property | Kind | Journeys | Engines |', '|---|---|---|---|---|');
for (const x of [...r1.values()].sort((a, b) => b.j.size - a.j.size)) L.push(`| \`${x.el}\` | \`${x.prop}\` | ${x.kind} | ${[...x.j].join(' ')} | ${[...x.e].join(', ')} |`);
const filt = new Set(); for (const d of Object.values(data)) for (const n of NAMES) for (const f of ((d.variants.baseline[n] || {}).sample || {}).r1filter || []) filt.add(f);
L.push('', 'Animated `filter` (allowed on small leaves only), element and area: ' + ([...filt].join('; ') || 'none') + '.', '');

L.push('## R5: scrollers with a mask or a clip-path', '', 'Every element with `overflow` auto or scroll whose computed `mask-image` or `clip-path` is not `none`, scanned before each input of every journey.', '');
const r5 = new Map();
for (const [e, d] of Object.entries(data)) for (const n of NAMES) { const s = d.variants.baseline[n] && d.variants.baseline[n].sample; for (const v of (s && s.r5) || []) { const x = r5.get(v.el) || { ...v, j: new Set(), e: new Set() }; x.j.add(n.toUpperCase()); x.e.add(e); if (v.scrolls) x.scrolls = true; if (v.shown) x.shown = true; r5.set(v.el, x); } }
L.push('| Scroller | mask-image | clip-path | Overflows | Journeys | Engines |', '|---|---|---|---|---|---|');
for (const x of r5.values()) L.push(`| \`${x.el}\` | \`${x.mask}\` | \`${x.clip}\` | ${x.scrolls ? 'yes' : 'no'} | ${[...x.j].join(' ')} | ${[...x.e].join(', ')} |`);

const red = data.chromium;
L.push('', '## R10: reduced motion (Chromium, `prefers-reduced-motion: reduce`)', '');
if (red) {
  L.push('Per input and mover: animated (intermediate positions), dipped (position snapped under an opacity dip), snapped (neither). R10 wants a dip, never a snap. WebKitGTK is not run: the runner has no switch for the media query (WebKitGTK may follow `gtk-enable-animations`; not verified).', '', '| Journey | animated | dipped | snapped | What snapped |', '|---|---|---|---|---|');
  for (const n of NAMES) { const r = red.variants.baseline[n] && red.variants.baseline[n].reduced; if (!r) continue; if (r.error) { L.push(`| ${n.toUpperCase()} | error: ${r.error.slice(0, 80)} | | | |`); continue; } L.push(`| ${n.toUpperCase()} | ${r.counts.animated} | ${r.counts.dipped} | ${r.counts.snapped} | ${[...new Set(r.snapped)].slice(0, 10).join('; ')}${r.snapped.length > 10 ? '; ...' : ''} |`); }
} else L.push('No Chromium run.');

L.push('', '## G4 detail (J15)', '');
for (const [e, d] of Object.entries(data)) { const g = d.variants.baseline.j15 && d.variants.baseline.j15.timing && d.variants.baseline.j15.timing.g4; if (!g) continue; L.push(`- ${e}: rAF ${g.raf}, timeouts ${g.timeouts}, interval ticks ${g.intervals}, infinite animations ${g.infinite}${g.infiniteList.length ? ' (' + g.infiniteList.join('; ') + ')' : ''}; by source: ${g.by.map(([k, c]) => `\`${k}\` ${c}`).join(', ') || 'nothing'}.`); }
L.push('', 'G4 is judged on everything but the ambient orbs\' drift, the one exemption at rest (owner, 4 December: the worker, alternate frames, paused when hidden or off-screen). A source counts as the orbs\' when its source-mapped file names an orb (`components/orb-*`, `vendor/orb-avatar`). The drift\'s own cost, over the same 10 s: the worker is wrapped by the harness (its draw calls and its timer and rAF callbacks timed inside it), and the main thread\'s busy time comes from the busy probe in the same window, with and without the orbs (`orbs-static` holds every orb still).', '');
L.push('| Engine | Orbs | Worker frames/s that drew | Canvases repainted/s | Worker script ms/s | Posts to the worker | Main thread busy ms/s | Same with orbs-static | Main-thread long tasks |', '|---|---|---|---|---|---|---|---|---|');
for (const e of Object.keys(data)) {
  const g = data[e].variants.baseline.j15 && data[e].variants.baseline.j15.timing && data[e].variants.baseline.j15.timing.g4; if (!g || !g.drift) continue;
  const st = rest[e] && rest[e].variants['orbs-static'] && rest[e].variants['orbs-static'].j15 && rest[e].variants['orbs-static'].j15.timing; const sd = st && st.g4 && st.g4.drift;
  const d = g.drift;
  L.push(`| ${e} | ${d.mode} | ${d.workerFramesPerS ?? '-'} | ${d.canvasesPerS ?? '-'} | ${d.workerMsPerS ?? '-'} | ${d.postsToWorker} | ${d.mainBusyMsPerS} | ${sd ? sd.mainBusyMsPerS : '-'} | ${d.mainLong} |`);
}
L.push('');

L.push('## Frame strips', '', 'One JPEG per journey with visible motion and engine, from the first input marked for it: Chromium, CDP screencast frames (a frame only when the screen changed) from 40 ms before the input; WebKitGTK, ffmpeg x11grab at 30 fps, every second frame from the input (about 66 ms apart, 800 ms). Offsets are from the input; the grab\'s clock is quantised to its 33 ms frames.', '');
for (const [e, d] of Object.entries(data)) { const s = NAMES.map((n) => [n, d.variants.baseline[n] && d.variants.baseline[n].strip]).filter(([, x]) => x); if (s.length) L.push(`- ${e}: ` + s.map(([n, x]) => x.error ? `${n} (none: ${x.error})` : `[${n}](strips/${e}/${n}.jpg)`).join(', ')); }

const vf = join(dir, 'journeys-variants-webkit-cpu.json');
if (existsSync(vf)) {
  const v = JSON.parse(readFileSync(vf, 'utf8'));
  L.push('', '## Suspects ranked (webkit-cpu, J6 and J8, one cause off at a time)', '', `Timing runs, median of ${v.repeat}. Variants (\`variants.mjs\`): \`no-mask\` (every mask off), \`no-squircle-clip\` (the squircle clip-paths off), \`orbs-static\` (every orb still), \`no-resnap\` (the squircle re-snap pass never runs), \`no-sb-alpha\` (\`--sb-a\` held at one value, so its inherited transition never runs).`, '');
  L.push('| Journey | Variant | p50 | p95 | max | >20 ms | over budget | fps | G3 moved | G3 max/median | p95 vs baseline |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const n of ['j6', 'j8']) {
    const base = v.variants.baseline && v.variants.baseline[n] && v.variants.baseline[n].timing;
    for (const [name, vs] of Object.entries(v.variants)) { const t = vs[n] && vs[n].timing; if (!t) continue; if (!t.runs) { L.push(`| ${n.toUpperCase()} | ${name} | error: ${(t.error || '').slice(0, 60)} | | | | | | | | |`); continue; } const g = t.g3; L.push(`| ${n.toUpperCase()} | ${name} | ${t.p50} | ${t.p95} | ${t.max} | ${t.over20} | ${t.pctOver}% | ${t.fps} | ${g ? g.sharePct + '%' : '-'} | ${g ? g.maxOverMedian : '-'} | ${base && name !== 'baseline' ? (t.p95 - base.p95 >= 0 ? '+' : '') + (t.p95 - base.p95).toFixed(1) + ' ms' : ''} |`); }
  }
}
const out = join(dir, 'journeys.md');
const prev = existsSync(out) ? readFileSync(out, 'utf8') : '';
/* a hand-written part after this marker survives a regeneration */
const keep = prev.includes('<!-- notes -->') ? prev.slice(prev.indexOf('<!-- notes -->')) : '';
writeFileSync(out, L.join('\n') + '\n' + (keep ? '\n' + keep : ''));
console.log('written', out);

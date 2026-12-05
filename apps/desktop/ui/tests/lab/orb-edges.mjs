/* orb.edges's verdict (ported from the character probes' edges.py), shared by `pnpm lab:orbs` (abaFrame runs in the page, so it closes
   over nothing) and tests/lab/orb3-residual.test.mjs, which proves it on orb3's own frames and on a speckle, a jitter and a refit. */

/** one frame's A-B-A pixels from three RGBA frames, oldest first: alpha moved by more than 24 and came back within 4. `iso`: those whose
    four neighbours held still (8 or less). `coh`: a coherent reversal, see below */
export function abaFrame(p2, p1, d, w, h) {
  let aba = 0, iso = 0, moved = 0, sign = 0, mixed = false, x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let i = 3; i < d.length; i += 4) {
    if (p1[i] !== p2[i]) moved++;
    const u = Math.abs(p1[i] - p2[i]), v = Math.abs(d[i] - p2[i]);
    if (!(u > 24 && v <= 4)) continue;
    aba++;
    const q = i >> 2, x = q % w, y = (q / w) | 0, s = p1[i] > p2[i] ? 1 : -1;
    if (sign && s !== sign) mixed = true;
    sign = s; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    let nb = 0;
    for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + ax, Y = y + ay; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const k = (Y * w + X) * 4 + 3; nb = Math.max(nb, Math.abs(p1[k] - p2[k])); }
    if (nb <= 8) iso++;
  }
  /* coherent (docs/UI-LAB.md): one stretch of edge stepped one way and back while the orb moved: every A-B-A pixel the same way, all in
     a band 2 px thick (rows or columns), none lone, more pixels changed in that step. A rigid solid's outline does this; a speckle does not */
  const coh = aba > 0 && !mixed && iso === 0 && (x1 - x0 <= 1 || y1 - y0 <= 1) && moved > aba;
  return { aba, iso, coh };
}

/** the findings for one state's frames: `orbs` from SETUP, `S` one array per frame of each orb's numbers (STAT in orbs.mjs) */
export function judge(orbs, S) {
  const out = [];
  for (const o of orbs) {
    const f = S.map((fr) => fr[o.j]);
    const restFrames = f.filter((x) => x.rest).length;
    const restChanged = f.filter((x) => x.rest && x.ch);
    /* motion: the shape went out and came back as a whole, moved on by more than 0.15 of its perimeter, or reversed coherently */
    const turnaround = (x) => { const per = 3.6 * Math.max(x.a, 1) ** 0.5; return (x.d1 > 2 && x.d2 < 0.5 * x.d1) || x.d2 > 0.15 * per || x.coh; };
    let shimmer = 0, motion = 0, lone = 0, jumps = 0, refits = 0;
    for (const x of f) if (x.aba) { if (turnaround(x)) motion += x.aba; else shimmer += x.aba; }
    for (const x of f) lone += x.iso;
    for (let i = 1; i < f.length; i++) { if (f[i].x !== f[i - 1].x || f[i].y !== f[i - 1].y) jumps++; if (f[i].w !== f[i - 1].w) refits++; }
    if (restChanged.length) out.push({ check: 'orb.rest', el: o.el, msg: `a bot at rest changed pixels in ${restChanged.length} of ${restFrames} resting frames (up to ${Math.max(...restChanged.map((x) => x.ch))} px); at rest it changes 0` });
    const bad = [];
    if (shimmer) bad.push(`${shimmer} px of shimmer (A-B-A while the shape holds)`);
    if (lone) bad.push(`${lone} lone flipping px`);
    if (jumps) bad.push(`the canvas jumped ${jumps} time${jumps > 1 ? 's' : ''}`);
    if (refits) bad.push(`its backing store refit ${refits} time${refits > 1 ? 's' : ''}`);
    if (bad.length) out.push({ check: 'orb.edges', el: o.el, msg: bad.join('; ') + ` in ${f.length} frames` + (motion ? ` (and ${motion} px in motion, reported only)` : '') });
  }
  return out;
}

/** one frame's numbers for one canvas (STAT's, outside the page): `prev` holds the two frames before */
export function statOf(d, w, h, prev) {
  let ch = 0, d1 = 0, d2 = 0, sa = 0, r = { aba: 0, iso: 0, coh: false };
  const [p1, p2] = prev;
  for (let i = 3; i < d.length; i += 4) sa += d[i];
  if (p1 && p1.length === d.length) {
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] !== p1[i] || d[i + 1] !== p1[i + 1] || d[i + 2] !== p1[i + 2] || d[i + 3] !== p1[i + 3]) ch++;
      if (p2 && p2.length === d.length) { d1 += Math.abs(p1[i + 3] - p2[i + 3]); d2 += Math.abs(d[i + 3] - p2[i + 3]); }
    }
    if (p2 && p2.length === d.length) r = abaFrame(p2, p1, d, w, h);
  }
  return { ch, ...r, d1: d1 / 255, d2: d2 / 255, a: sa / 255, rest: 0, x: 0, y: 0, w };
}

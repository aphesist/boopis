/* orb.edges's verdict (ported from the character probes' edges.py), shared by `pnpm lab:orbs` (frameStats runs in the page, so it closes
   over nothing) and tests/lab/orb3-residual.test.mjs, which proves each guard of the coherent reversal on orb3's frames and fixtures. */

/** one frame's numbers for one canvas from three RGBA frames, newest `d`, then `p1`, then `p2` (either may be null). A-B-A: alpha moved by
    more than 24 and came back within 4. `iso`: A-B-A pixels whose four neighbours held still. `coh`, `px`: a coherent reversal, below */
export function frameStats(d, p1, p2, w, h, off = {}) {
  let ch = 0, d1 = 0, d2 = 0, sa = 0;
  for (let i = 3; i < d.length; i += 4) sa += d[i];
  const per = 3.6 * Math.sqrt(Math.max(sa / 255, 1));
  const out = { ch: 0, aba: 0, iso: 0, coh: false, px: [], d1: 0, d2: 0, a: sa / 255 };
  if (!p1 || p1.length !== d.length) return out;
  for (let i = 0; i < d.length; i += 4) if (d[i] !== p1[i] || d[i + 1] !== p1[i + 1] || d[i + 2] !== p1[i + 2] || d[i + 3] !== p1[i + 3]) ch++;
  out.ch = ch;
  if (!p2 || p2.length !== d.length) return out;
  const n = w * h, isA = new Uint8Array(n), inR = new Uint8Array(n), px = [];
  let sign = 0, mixed = false, edge = true, mov1 = 0, mov2 = 0, iso = 0;
  for (let q = 0; q < n; q++) {
    const a2 = p2[q * 4 + 3], a1 = p1[q * 4 + 3], a0 = d[q * 4 + 3], u = Math.abs(a1 - a2), v = Math.abs(a0 - a2);
    d1 += u; d2 += v;
    if (u > 4 && v <= u / 2) inR[q] = 1;   /* the reversing stretch: moved and came most of the way back */
    if (u > 24 && v <= 4) {
      isA[q] = 1; px.push(q);
      const s = a1 > a2 ? 1 : -1;
      if (sign && s !== sign) mixed = true;
      sign = s;
      if (!((a2 > 0 && a2 < 255) || (a0 > 0 && a0 < 255))) edge = false;
    }
  }
  for (const q of px) {
    const x = q % w, y = (q / w) | 0;
    let nb = 0;
    for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + ax, Y = y + ay; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const k = (Y * w + X) * 4 + 3; nb = Math.max(nb, Math.abs(p1[k] - p2[k])); }
    if (nb <= 8) iso++;
  }
  /* whole-shape motion: pixels other than the A-B-A ones whose alpha moved by 8 or more, in either of the frame's two steps */
  for (let q = 0; q < n; q++) if (!isA[q]) { if (Math.abs(p1[q * 4 + 3] - p2[q * 4 + 3]) >= 8) mov1++; if (Math.abs(d[q * 4 + 3] - p1[q * 4 + 3]) >= 8) mov2++; }
  /* one run: every A-B-A pixel in one 8-connected stretch of reversing pixels */
  let runs = 0;
  if (px.length) {
    const seen = new Uint8Array(n);
    for (const s of px) {
      if (seen[s]) continue;
      runs++; seen[s] = 1;
      const st = [s];
      while (st.length) {
        const q = st.pop(), x = q % w, y = (q / w) | 0;
        for (let ay = -1; ay <= 1; ay++) for (let ax = -1; ax <= 1; ax++) { const X = x + ax, Y = y + ay; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const k = Y * w + X; if (!seen[k] && (inR[k] || isA[k])) { seen[k] = 1; st.push(k); } }
      }
    }
  }
  /* coherent (docs/UI-LAB.md): one way, on the silhouette, one run, at most 0.15 of the perimeter, while the whole shape moved by 0.2 of it */
  const coh = px.length > 0 && (off.mixed || !mixed) && (off.edge || edge) && (off.run || runs === 1) && (off.size || px.length <= 0.15 * per)
    && (off.moving || Math.max(mov1, mov2) >= 0.2 * per);
  return { ch, aba: px.length, iso, coh, px: coh ? px : [], d1: d1 / 255, d2: d2 / 255, a: sa / 255 };
}

/* a coherent reversal is motion at most RECUR times in a state's frames, and never twice on one pixel: an outline that turns over is
   rare (orb3's flat bodies: at most 3 in 48 frames, no pixel twice); a flicker that keeps coming back is shimmer */
const RECUR = 4;

/** the findings for one state's frames: `orbs` from SETUP, `S` one array per frame of each orb's numbers (frameStats, plus rest, x, y, w) */
export function judge(orbs, S, off = {}) {
  const out = [];
  for (const o of orbs) {
    const f = S.map((fr) => fr[o.j]);
    const restFrames = f.filter((x) => x.rest).length;
    const restChanged = f.filter((x) => x.rest && x.ch);
    /* motion: the shape went out and came back as a whole, or moved on by more than 0.15 of its perimeter */
    const turnaround = (x) => { const per = 3.6 * Math.max(x.a, 1) ** 0.5; return (x.d1 > 2 && x.d2 < 0.5 * x.d1) || x.d2 > 0.15 * per; };
    let shimmer = 0, motion = 0, lone = 0, jumps = 0, refits = 0, reversals = 0;
    const reversed = new Set();
    for (const x of f) {
      if (!x.aba) continue;
      let ok = turnaround(x);
      if (!ok && x.coh) {
        const again = x.px.some((q) => reversed.has(q));
        ok = off.recur || (!again && reversals < RECUR);
        reversals++;
        for (const q of x.px) reversed.add(q);
      }
      if (ok) motion += x.aba; else shimmer += x.aba;
    }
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

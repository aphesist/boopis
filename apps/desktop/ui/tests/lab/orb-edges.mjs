/* orb.edges's verdict (ported from the character probes' edges.py), shared by `pnpm lab:orbs` (frameStats runs in the page, so it closes
   over nothing) and tests/lab/orb3-residual.test.mjs, which proves each guard of the coherent reversal on orb3's frames and fixtures. */

/* the limits, from orb3 3.0.2's own frames across sizes, zoom and reactions (docs/UI-LAB.md, "A coherent reversal"), with a margin */
export const LIMITS = { size: 0.15, move: 0.1, recur: 8, near: 2 };

/** one frame's numbers for one canvas from three RGBA frames, newest `d`, then `p1`, then `p2` (either may be null). A-B-A: alpha moved by
    more than 24 and came back within 4. `iso`: A-B-A pixels whose four neighbours held still. `coh`, `px`, `g`: the coherent reversal */
export function frameStats(d, p1, p2, w, h, off = {}, lim = { size: 0.15, move: 0.1 }) {
  let ch = 0, sa = 0;
  for (let i = 3; i < d.length; i += 4) sa += d[i];
  const per = 3.6 * Math.sqrt(Math.max(sa / 255, 1));
  const out = { ch: 0, aba: 0, iso: 0, coh: false, px: [], a: sa / 255 };
  if (!p1 || p1.length !== d.length) return out;
  for (let i = 0; i < d.length; i += 4) if (d[i] !== p1[i] || d[i + 1] !== p1[i + 1] || d[i + 2] !== p1[i + 2] || d[i + 3] !== p1[i + 3]) ch++;
  out.ch = ch;
  if (!p2 || p2.length !== d.length) return out;
  const n = w * h, A = (f, q) => f[q * 4 + 3], px = [];
  const inR = new Uint8Array(n), isA = new Uint8Array(n);
  let sign = 0, mixed = false;
  for (let q = 0; q < n; q++) {
    const u = Math.abs(A(p1, q) - A(p2, q)), v = Math.abs(A(d, q) - A(p2, q));
    if (u > 4 && v <= u / 2) inR[q] = 1;   /* the reversing stretch: moved and came most of the way back */
    if (u > 24 && v <= 4) { isA[q] = 1; px.push(q); const s = A(p1, q) > A(p2, q) ? 1 : -1; if (sign && s !== sign) mixed = true; sign = s; }
  }
  out.aba = px.length;
  if (!px.length) return out;
  const nbrs = (q, fn) => { const x = q % w, y = (q / w) | 0; for (let ay = -1; ay <= 1; ay++) for (let ax = -1; ax <= 1; ax++) { if (!ax && !ay) continue; const X = x + ax, Y = y + ay; if (X >= 0 && Y >= 0 && X < w && Y < h && fn(Y * w + X)) return true; } return false; };
  let iso = 0;
  for (const q of px) {
    const x = q % w, y = (q / w) | 0;
    let nb = 0;
    for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + ax, Y = y + ay; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const k = Y * w + X; nb = Math.max(nb, Math.abs(A(p1, k) - A(p2, k))); }
    if (nb <= 8) iso++;
  }
  out.iso = iso;
  /* the body: the largest 8-connected region of p1 at least 200 opaque; its outline: partly covered pixels (8 to 254) touching it */
  const body = new Uint8Array(n);
  {
    const lab = new Int32Array(n).fill(-1);
    let best = -1, bestN = 0, id = 0;
    for (let s = 0; s < n; s++) {
      if (lab[s] >= 0 || A(p1, s) < 200) continue;
      const st = [s];
      let c = 0;
      lab[s] = id;
      while (st.length) { const q = st.pop(); c++; nbrs(q, (k) => { if (lab[k] < 0 && A(p1, k) >= 200) { lab[k] = id; st.push(k); } return false; }); }
      if (c > bestN) { bestN = c; best = id; }
      id++;
    }
    for (let q = 0; q < n; q++) if (best >= 0 && lab[q] === best) body[q] = 1;
  }
  const part = (v) => v >= 8 && v <= 254;
  const onOutline = (q, f) => part(A(f, q)) && nbrs(q, (k) => body[k] === 1);
  /* on the silhouette: partly covered in one of the three frames, within 2 px of the body and of an empty pixel (under 8) there; an
     outline that steps out over empty pixels and back is one, a pixel inside the body or a flash off it is not */
  const within2 = (q, fn) => { const x = q % w, y = (q / w) | 0; for (let ay = -2; ay <= 2; ay++) for (let ax = -2; ax <= 2; ax++) { const X = x + ax, Y = y + ay; if (X >= 0 && Y >= 0 && X < w && Y < h && fn(Y * w + X)) return true; } return false; };
  const edge = px.every((q) => within2(q, (k) => body[k] === 1) && [p2, p1, d].some((f) => part(A(f, q)) && within2(q, (k) => A(f, k) < 8)));
  /* one run: every A-B-A pixel in one 8-connected stretch of reversing pixels */
  const seen = new Uint8Array(n);
  let runs = 0;
  for (const s of px) {
    if (seen[s]) continue;
    runs++; seen[s] = 1;
    const st = [s];
    while (st.length) { const q = st.pop(); nbrs(q, (k) => { if (!seen[k] && (inR[k] || isA[k])) { seen[k] = 1; st.push(k); } return false; }); }
  }
  /* in motion: outline pixels away from the reversing stretch and its 1 px fringe whose alpha moved by 8 or more, in either step;
     particles, glyphs and the flicker's own fringe are not the body's outline */
  let mov1 = 0, mov2 = 0;
  for (let q = 0; q < n; q++) {
    if (inR[q] || isA[q] || nbrs(q, (k) => inR[k] === 1 || isA[k] === 1)) continue;
    const on1 = onOutline(q, p1);
    if ((on1 || onOutline(q, p2)) && Math.abs(A(p1, q) - A(p2, q)) >= 8) mov1++;
    if ((on1 || onOutline(q, d)) && Math.abs(A(d, q) - A(p1, q)) >= 8) mov2++;
  }
  const g = { mixed, edge, runs, size: px.length / per, move: Math.max(mov1, mov2) / per };
  out.g = g;
  out.coh = (off.mixed || !mixed) && (off.edge || edge) && (off.run || runs === 1) && (off.size || g.size <= lim.size) && (off.moving || g.move >= lim.move);
  if (out.coh) out.px = px.map((q) => [q % w, (q / w) | 0]);
  return out;
}

/** the findings for one state's frames: `orbs` from SETUP, `S` one array per frame of each orb's numbers (frameStats, plus rest, x, y, w).
    An A-B-A frame is shimmer unless it is a coherent reversal: at most `recur` of those, none within `near` px of an earlier one */
export function judge(orbs, S, off = {}, lim = LIMITS) {
  const out = [];
  for (const o of orbs) {
    const f = S.map((fr) => fr[o.j]);
    const restFrames = f.filter((x) => x.rest).length;
    const restChanged = f.filter((x) => x.rest && x.ch);
    let shimmer = 0, motion = 0, lone = 0, jumps = 0, refits = 0, reversals = 0;
    const seen = [];
    for (const x of f) {
      if (!x.aba) continue;
      let ok = x.coh;
      if (ok) {
        /* one that comes back, at its spot or beside it (a crawl), or one too many, is a flicker */
        const near = x.px.some(([a, b]) => seen.some(([c, e]) => Math.max(Math.abs(a - c), Math.abs(b - e)) <= lim.near));
        ok = off.recur || (!near && reversals < lim.recur);
        reversals++;
        seen.push(...x.px);
      }
      if (ok) motion += x.aba; else shimmer += x.aba;
    }
    for (const x of f) lone += x.iso;
    for (let i = 1; i < f.length; i++) { if (f[i].x !== f[i - 1].x || f[i].y !== f[i - 1].y) jumps++; if (f[i].w !== f[i - 1].w) refits++; }
    if (restChanged.length) out.push({ check: 'orb.rest', el: o.el, msg: `a bot at rest changed pixels in ${restChanged.length} of ${restFrames} resting frames (up to ${Math.max(...restChanged.map((x) => x.ch))} px); at rest it changes 0` });
    const bad = [];
    if (shimmer) bad.push(`${shimmer} px of shimmer (A-B-A that is no coherent reversal)`);
    if (lone) bad.push(`${lone} lone flipping px`);
    if (jumps) bad.push(`the canvas jumped ${jumps} time${jumps > 1 ? 's' : ''}`);
    if (refits) bad.push(`its backing store refit ${refits} time${refits > 1 ? 's' : ''}`);
    if (bad.length) out.push({ check: 'orb.edges', el: o.el, msg: bad.join('; ') + ` in ${f.length} frames` + (motion ? ` (and ${motion} px of coherent reversal, reported only)` : '') });
  }
  return out;
}

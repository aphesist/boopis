export const LIMITS = { size: 0.15, move: 0.1, recur: 8, near: 2 };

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
    if (u > 4 && v <= u / 2) inR[q] = 1;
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
  const within2 = (q, fn) => { const x = q % w, y = (q / w) | 0; for (let ay = -2; ay <= 2; ay++) for (let ax = -2; ax <= 2; ax++) { const X = x + ax, Y = y + ay; if (X >= 0 && Y >= 0 && X < w && Y < h && fn(Y * w + X)) return true; } return false; };
  const edge = px.every((q) => within2(q, (k) => body[k] === 1) && [p2, p1, d].some((f) => part(A(f, q)) && within2(q, (k) => A(f, k) < 8)));
  const seen = new Uint8Array(n);
  let runs = 0;
  for (const s of px) {
    if (seen[s]) continue;
    runs++; seen[s] = 1;
    const st = [s];
    while (st.length) { const q = st.pop(); nbrs(q, (k) => { if (!seen[k] && (inR[k] || isA[k])) { seen[k] = 1; st.push(k); } return false; }); }
  }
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

export function judge(orbs, S, bare = []) {
  const out = [];
  for (const o of orbs) {
    const f = S.map((fr) => fr[o.j]);
    const restFrames = f.filter((x) => x.rest).length;
    const restChanged = f.filter((x) => x.rest && x.ch);
    let jumps = 0, refits = 0;
    for (let i = 1; i < f.length; i++) { if (f[i].x !== f[i - 1].x || f[i].y !== f[i - 1].y) jumps++; if (f[i].w !== f[i - 1].w) refits++; }
    if (restChanged.length) out.push({ check: 'orb.rest', el: o.el, msg: `a bot at rest changed pixels in ${restChanged.length} of ${restFrames} resting frames (up to ${Math.max(...restChanged.map((x) => x.ch))} px); at rest it changes 0` });
    const b = bare[o.j], bad = [];
    if (!b) bad.push('no bare render');
    else if (b.bad.length) bad.push(`differs from the bare orb3 in ${b.bad.length} of ${f.length} frames: ${b.detail}` + (b.exact ? '' : ` (the replay was not exact: ${b.why})`));
    if (b && b.policy && b.policy.length) bad.push(`the runtime's schedule broke its policy: ${b.policy.slice(0, 3).join('; ')}${b.policy.length > 3 ? ` (and ${b.policy.length - 3} more)` : ''}`);
    if (jumps) bad.push(`the canvas jumped ${jumps} time${jumps > 1 ? 's' : ''}`);
    if (refits) bad.push(`its backing store refit ${refits} time${refits > 1 ? 's' : ''}`);
    if (!bad.length) continue;
    const aba = f.filter((x) => x.aba), lone = f.reduce((n, x) => n + x.iso, 0);
    const shape = aba.length ? `; its A-B-A frames: ${aba.length}, ${aba.filter((x) => x.coh).length} coherent reversals, ${lone} lone px` : '';
    out.push({ check: 'orb.edges', el: o.el, msg: bad.join('; ') + ` in ${f.length} frames` + shape });
  }
  return out;
}

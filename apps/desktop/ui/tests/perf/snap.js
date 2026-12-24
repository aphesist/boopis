(function (root) {
  const LIMIT = 24, STILL = 0.5, SIDE = 3, MIN_FRAMES = 3;
  function snapFrames(d) {
    const out = [];
    for (let s = 0; s < d.length; s++) {
      if (!(d[s] > STILL)) continue;
      let e = s;
      while (e + 1 < d.length && d[e + 1] > STILL) e++;
      let peak = s;
      for (let i = s; i <= e; i++) if (d[i] > d[peak]) peak = i;
      const rises = peak - s >= SIDE, settles = e - peak >= SIDE;
      for (let i = s; i <= e; i++) {
        if (!(d[i] > LIMIT)) continue;
        const lo = Math.min(d[i - 1] || 0, d[i + 1] || 0) < d[i] / 4;
        if (lo || e - s + 1 < MIN_FRAMES || !rises || !settles) out.push(i);
      }
      s = e;
    }
    return out;
  }
  function worstSnap(d) {
    let w = null;
    for (const i of snapFrames(d)) if (!w || d[i] > w.px) w = { px: +d[i].toFixed(1), frame: i };
    return w;
  }
  const d4 = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]), Math.abs(a[3] - b[3]));
  const same = (a, b, tol) => (a === null) === (b === null) && (a === null || d4(a, b) <= tol);
  const moverStats = (s) => {
    const a = s[0], z = s[s.length - 1];
    const moved = !same(a, z, 0.5), opA = a ? a[4] : 0, opZ = z ? z[4] : 0, faded = Math.abs(opA - opZ) > 0.02;
    let first = null, bursts = 0, still = 99, minOp = 1;
    const pos = new Set(), ops = new Set(), disp = [0];
    const eop = (x) => (x && !x[5] ? x[4] : 0), vis = (x) => eop(x) > 0.05;
    let seen = vis(a), last = seen ? a : null, wasCovered = false;
    for (let i = 1; i < s.length; i++) {
      const p = s[i - 1], q = s[i];
      const ch = !same(p, q, 0.5) || Math.abs((p ? p[4] : 0) - (q ? q[4] : 0)) > 0.005;
      if (q && q[5]) wasCovered = true;
      const unseen = !vis(p) && !vis(q) && !!(p && p[5] || q && q[5]), reveal = vis(q) && !vis(p) && wasCovered;
      const elsewhere = reveal && seen && !!last && !same(q, last, 0.5);
      if (!unseen && (ch || (reveal && !seen) || elsewhere)) { if (first === null) first = i; if (still >= 4 || !bursts || elsewhere) bursts++; }
      if (ch) still = 0; else still++;
      const o = p || q;
      disp.push(elsewhere ? d4(last, q) : p && q ? (Math.max(eop(p), eop(q)) > 0.05 ? d4(p, q) : 0) : o && eop(o) >= 0.5 ? Math.min(o[2], o[3]) : 0);
      if (vis(q)) { seen = true; last = q; wasCovered = false; }
      if (!q) continue;
      minOp = Math.min(minOp, q[4]);
      if (!same(q, a, 0.5) && !same(q, z, 0.5)) pos.add(q.slice(0, 4).map((v) => Math.round(v * 2)).join(','));
      if (q[4] > Math.min(opA, opZ) + 0.01 && q[4] < Math.max(opA, opZ) - 0.01) ops.add(q[4].toFixed(3));
    }
    const changed = moved || faded, both = !!(a && z);
    const steps = both && moved ? pos.size : Math.max(pos.size, ops.size);
    const dip = minOp < Math.min(opA || 1, opZ || 1) - 0.1;
    const cls = !changed ? 'still' : steps > 0 ? 'animated' : dip ? 'dipped' : 'snapped';
    const snap = worstSnap(disp), jump = Math.max(0, ...disp);
    return { moved, faded, changed, steps, posSteps: pos.size, opSteps: ops.size, jump: +jump.toFixed(1), snapPx: snap ? snap.px : 0,
      snapAt: snap ? snap.frame : null, disp: disp.map((v) => +v.toFixed(1)), first, bursts, snapped: changed && steps === 0,
      cls, minOp: +minOp.toFixed(2), travel: a && z ? Math.round(d4(a, z)) : null };
  };
  root.__perfSnap = { snapFrames, worstSnap, moverStats, LIMIT };
})(globalThis);

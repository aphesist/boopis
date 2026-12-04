/* G2's 24 px limit as the lead reads it (4 Dec, PLAN.md section 2). A classic script: run.mjs puts it in the page before journeys.js,
   and node imports it for snap.test.mjs, so both use this one copy through globalThis.__perfSnap. */
(function (root) {
  const LIMIT = 24, STILL = 0.5, SIDE = 3, MIN_FRAMES = 3;
  /* d[i] is how far the mover moved in frame i (px, >= 0). A move is a run of frames over 0.5 px (the harness's tolerance) */
  function snapFrames(d) {
    const out = [];
    for (let s = 0; s < d.length; s++) {
      if (!(d[s] > STILL)) continue;
      let e = s;
      while (e + 1 < d.length && d[e + 1] > STILL) e++;
      let peak = s;
      for (let i = s; i <= e; i++) if (d[i] > d[peak]) peak = i;
      /* motion over 24 px a frame passes only if it rises over at least 3 moving frames before the peak and settles over 3 after */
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
  /* the largest snap and its frame, or null */
  function worstSnap(d) {
    let w = null;
    for (const i of snapFrames(d)) if (!w || d[i] > w.px) w = { px: +d[i].toFixed(1), frame: i };
    return w;
  }
  root.__perfSnap = { snapFrames, worstSnap, LIMIT };
})(globalThis);

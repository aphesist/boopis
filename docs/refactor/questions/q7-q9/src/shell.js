// Page-side helpers shared by the clip pages: animation stepping, easing, a scripted cursor.
export function installStepper() {
  const starts = new Map();
  window.stepAnim = (T) => {
    for (const a of document.getAnimations()) {
      if (!starts.has(a)) starts.set(a, T);
      const t = (T - starts.get(a)) * 1000, end = a.effect.getComputedTiming().endTime;
      // an animation that reached its end is finished (and so removed), not held paused: a held one blocks the next transition
      if (t >= end) a.finish(); else { a.pause(); a.currentTime = t; }
    }
  };
}
export const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u));
// path: [{t, x, y}] waypoints in seconds; the cursor eases between them.
export function cursorAt(path, T) {
  if (T <= path[0].t) return path[0];
  for (let i = 1; i < path.length; i++) {
    if (T <= path[i].t) { const a = path[i - 1], b = path[i], u = ease((T - a.t) / (b.t - a.t)); return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u }; }
  }
  return path[path.length - 1];
}
export const CURSOR = '<svg width="16" height="22" viewBox="0 0 16 22"><path d="M1.5 1.5v16l4.2-3.9 2.9 6.6 2.6-1.2-2.9-6.4h5.6z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg>';
export const head = `<meta charset="utf-8"><link rel="stylesheet" href="/kit/boopis-ui.css">
<link rel="stylesheet" href="/fonts/geist/latin-400.css"><link rel="stylesheet" href="/fonts/geist/latin-500.css"><link rel="stylesheet" href="/fonts/geist/latin-600.css">
<link rel="stylesheet" href="/fonts/geist-mono/latin-400.css"><link rel="stylesheet" href="/fonts/geist-mono/latin-500.css">`;
// Resolves once the kit's stylesheet has defined its tokens (pages read them in script).
export async function tokensReady() {
  while (!getComputedStyle(document.documentElement).getPropertyValue('--bg-2').trim()) await new Promise((r) => requestAnimationFrame(r));
}

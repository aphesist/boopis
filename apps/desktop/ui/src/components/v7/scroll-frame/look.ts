/* WebKit draws backdrop-filter only on composited layers, yet accepts it without them (WebKitGTK cpu): the engine's own
   `(-webkit-transform-3d)` says whether it composites (scroll-edge/look-check.md). Never decided by the user agent. */

export type EdgeLook = 'strip' | 'blur';

/** what the check reads; a test passes its own */
export interface LookEnv {
  CSS?: { supports(prop: string, value: string): boolean } | undefined;
  matchMedia?: ((q: string) => { matches: boolean }) | undefined;
}

/** the look this engine can draw now (not cached) */
export function detectEdgeLook(env: LookEnv = globalThis as LookEnv): EdgeLook {
  try {
    const css = env.CSS;
    const accepts = !!css && (css.supports('backdrop-filter', 'blur(1px)') || css.supports('-webkit-backdrop-filter', 'blur(1px)'));
    return accepts && !!env.matchMedia && env.matchMedia('(-webkit-transform-3d)').matches ? 'blur' : 'strip';
  } catch { return 'strip'; }
}

/* the compositing mode is chosen before the page exists and cannot change while it runs, so one answer serves the session */
let cached: EdgeLook | null = null;
/** the look for this session, checked once */
export function edgeLook(): EdgeLook { return (cached ??= detectEdgeLook()); }
/** forget the cached answer (tests) */
export function forgetEdgeLook(): void { cached = null; }

/** say the look on the root once (`data-edge-look`), which every frame without a forced look follows */
export function applyEdgeLook(root: Element | null = typeof document === 'undefined' ? null : document.documentElement): EdgeLook {
  const look = edgeLook();
  if (root && root.getAttribute('data-edge-look') !== look) root.setAttribute('data-edge-look', look);
  return look;
}

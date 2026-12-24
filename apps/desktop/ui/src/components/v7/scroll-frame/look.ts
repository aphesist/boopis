export type EdgeLook = 'strip' | 'blur';

export interface LookEnv {
  CSS?: { supports(prop: string, value: string): boolean } | undefined;
  matchMedia?: ((q: string) => { matches: boolean }) | undefined;
}

// HAZARD: WebKitGTK without compositing accepts backdrop-filter and draws nothing; only (-webkit-transform-3d) tells the two apart.
export function detectEdgeLook(env: LookEnv = globalThis as LookEnv): EdgeLook {
  try {
    const css = env.CSS;
    const accepts = !!css && (css.supports('backdrop-filter', 'blur(1px)') || css.supports('-webkit-backdrop-filter', 'blur(1px)'));
    return accepts && !!env.matchMedia && env.matchMedia('(-webkit-transform-3d)').matches ? 'blur' : 'strip';
  } catch { return 'strip'; }
}

let cached: EdgeLook | null = null;
export function edgeLook(): EdgeLook { return (cached ??= detectEdgeLook()); }
export function forgetEdgeLook(): void { cached = null; }

export function applyEdgeLook(root: Element | null = typeof document === 'undefined' ? null : document.documentElement): EdgeLook {
  const look = edgeLook();
  if (root && root.getAttribute('data-edge-look') !== look) root.setAttribute('data-edge-look', look);
  return look;
}

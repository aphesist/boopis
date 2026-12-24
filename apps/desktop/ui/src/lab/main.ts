const q = new URLSearchParams(location.search);
if (q.get('manifest')) {
  void import('./registry').then((m) => { (window as unknown as Record<string, unknown>)['__labManifest'] = m.manifest(); document.documentElement.dataset['labReady'] = '1'; });
} else if (q.get('orbbare')) {
  void import('./orb-bare').then((m) => m.startOrbBare());
} else if (q.get('frame')) {
  try { for (const k of Object.keys(localStorage)) if (k.startsWith('hx.')) localStorage.removeItem(k); } catch { }
  if (q.get('reduced') === '1') {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (m: string): MediaQueryList => (/prefers-reduced-motion:\s*reduce/.test(m) ? { ...real(m), matches: true, media: m } as MediaQueryList : real(m));
    document.documentElement.dataset['labReduced'] = '1';
  }
  void import('./frame').then((m) => m.startFrame());
} else {
  void import('./gallery').then((m) => m.startGallery());
}

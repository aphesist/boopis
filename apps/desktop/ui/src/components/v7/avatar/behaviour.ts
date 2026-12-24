export function wireRestOrb(w: HTMLElement): void {
  const o = w.querySelector('orb-avatar');
  if (!o) return;
  w.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch' || o.getAttribute('reaction') !== 'pose') return;
    w.dataset['awake'] = '';
    o.setAttribute('reaction', 'idle'); o.setAttribute('idle-motion', 'lively');
  });
  w.addEventListener('pointerleave', () => {
    if (!('awake' in w.dataset)) return;
    delete w.dataset['awake'];
    o.setAttribute('reaction', 'pose'); o.setAttribute('idle-motion', 'off');
  });
}

const TYPE_MS = 700;
const PAGE = 8;

export function wireMenu(m: HTMLElement): void {
  let typed = '', timer = 0;
  m.addEventListener('keydown', (e) => {
    const rows = [...m.querySelectorAll<HTMLElement>('[data-kit~="MenuRow"]:not([aria-disabled="true"]), [data-kit~="OptionRow"]')];
    const i = rows.indexOf(document.activeElement as HTMLElement);
    const last = rows.length - 1;
    const n = ({ ArrowDown: i + 1, ArrowUp: i < 0 ? last : i - 1, Home: 0, End: last } as Record<string, number>)[e.key];
    if (n != null && rows.length) { e.preventDefault(); rows[(n + rows.length) % rows.length]?.focus(); return; }
    if ((e.key === 'PageDown' || e.key === 'PageUp') && rows.length) { e.preventDefault(); rows[Math.max(0, Math.min(last, (i < 0 ? 0 : i) + (e.key === 'PageDown' ? PAGE : -PAGE)))]?.focus(); return; }
    if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const k = e.key.toLowerCase();
      window.clearTimeout(timer); timer = window.setTimeout(() => { typed = ''; }, TYPE_MS);
      const again = typed.length > 0 && [...typed].every((c) => c === k);
      typed = again ? k : typed + k;
      const nameOf = (x: HTMLElement): string => (x.querySelector('.k7-mrow__name, .k7-orow__label')?.textContent ?? x.textContent ?? '').trim().toLowerCase();
      const from = typed.length === 1 ? i + 1 : Math.max(0, i);
      const hit = rows.slice(from).concat(rows.slice(0, from)).find((x) => nameOf(x).startsWith(typed));
      if (hit) { e.preventDefault(); hit.focus(); }
    }
  });
}

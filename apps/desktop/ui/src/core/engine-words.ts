export const STORE_ITEM = 'data-store-item';

export const STORE_COMPONENTS: readonly string[] = ['host/connectors.ts'];

export function storeItem(html: string): string {
  return `<div ${STORE_ITEM} style="display:contents">${html}</div>`;
}

export function engineWordsIn(root: Node): string[] {
  const found: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n instanceof Element) {
      if (n.closest('[' + STORE_ITEM + ']')) continue;
      for (const a of ['aria-label', 'title', 'placeholder', 'alt']) {
        const v = n.getAttribute(a);
        if (v && /hermes/i.test(v)) found.push(v);
      }
    } else if (/hermes/i.test(n.textContent ?? '') && !n.parentElement?.closest('[' + STORE_ITEM + ']')) {
      found.push((n.textContent ?? '').trim());
    }
  }
  return found;
}

import { commands } from './bindings';
import { asHostError } from './bridge';

export function webLinkOf(target: EventTarget | null): string | null {
  const a = target instanceof Element ? target.closest('a[href]') : null;
  const href = a?.getAttribute('href') ?? '';
  return /^https?:\/\//i.test(href) ? href : null;
}

export function wireExternalLinks(open: (url: string) => Promise<unknown> = (url) => commands.openExternal(url), fail: (e: unknown) => void = () => undefined, root: Document = document): () => void {
  const onClick = (e: MouseEvent): void => {
    if (e.defaultPrevented || e.button !== 0) return;
    const url = webLinkOf(e.target);
    if (!url) return;
    e.preventDefault();
    open(url).catch((err: unknown) => { fail(asHostError(err)); });
  };
  root.addEventListener('click', onClick);
  return () => { root.removeEventListener('click', onClick); };
}

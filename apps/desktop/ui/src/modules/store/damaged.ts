import { kit } from '@boopis/ui';
import type { StoreProvider, StoreRepair } from '../../data';
import { errorText, repairedWords } from './model';

export function damagedNotice(store: Pick<StoreProvider, 'repairInstalled'>, done: (words: string) => Promise<void> | void, failed: (words: string) => void): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = kit.html.notice({ tone: 'owe', text: 'The list of what is installed cannot be read.', actions: [{ label: 'Rebuild it', value: 'repair' }], attrs: { 'data-store-damaged': '' } });
  const notice = host.firstElementChild as HTMLElement;
  kit.wire(host);
  notice.querySelector('[data-value="repair"]')?.addEventListener('click', () => {
    store.repairInstalled().then((r: StoreRepair) => done(repairedWords(r))).catch((e: unknown) => { failed(errorText(e)); });
  });
  return notice;
}

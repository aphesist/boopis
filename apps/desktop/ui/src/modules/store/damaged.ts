import { kit } from '@boopis/ui';
import type { StoreProvider } from '../../data';
import { errorText, repairedWords } from './model';

export function damagedCard(store: Pick<StoreProvider, 'repairInstalled'>, done: (words: string) => Promise<void> | void, failed: (words: string) => void): HTMLElement {
  const host = document.createElement('div');
  host.dataset['storeDamaged'] = '';
  host.innerHTML = kit.html.card({ variant: 'settings', rows: [{
    label: 'The list of what is installed cannot be read', sub: 'A rebuilt list misses engine plugins, older versions and unknown items.',
    control: kit.html.button({ label: 'Rebuild it', size: 28, attrs: { 'data-store-rebuild': '' } })
  }] });
  kit.wire(host);
  host.querySelector('[data-store-rebuild]')?.addEventListener('click', () => {
    store.repairInstalled().then((r) => done(repairedWords(r))).catch((e: unknown) => { failed(errorText(e)); });
  });
  return host;
}

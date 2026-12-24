import { kit } from '@boopis/ui';
import { KEYGROUPS } from '../shell/keymap';
import { fill, pageEl } from './page';
import type { Page } from './page';
import { section } from './rows';

export function keyboardPage(): Page {
  const { el, body } = pageEl('keys', 'Keyboard');
  fill(body, KEYGROUPS.map(([group, rows]) => section(group, rows.map(([label, spec]) => ({ label, wrap: true, control: kit.html.kbdSpec(spec) })))).join('') +
    '<p class="k7-page__note">Every action is also in the palette.</p>');
  return { el };
}

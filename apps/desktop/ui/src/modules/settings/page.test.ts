// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { data, setProvider } from '../../data';
import type { Bot, DataProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { withSettings } from '../../lab/settings-fixtures';
import { mountSettings, openSettings, resetSettings } from './index';
import { fill, flushPage, pageEl } from './page';

const row = (id: string, words: string): string => '<div data-key="' + id + '"><i></i><b>' + words + '</b></div>';
let page: ReturnType<typeof pageEl>;
beforeEach(() => {
  document.body.innerHTML = '<dialog open></dialog>';
  page = pageEl('bots', 'Bots');
  document.querySelector('dialog')?.append(page.el);
});

describe('a part of a Settings page', () => {
  it('is drawn once even while the page is hidden; after that it keeps what it is given and draws only the last of it when the page shows', () => {
    page.el.hidden = true;
    fill(page.body, row('a', 'one'));
    expect(page.body.textContent).toBe('one');
    fill(page.body, row('a', 'two'));
    fill(page.body, row('a', 'three'));
    expect(page.body.textContent).toBe('one');
    page.el.hidden = false;
    flushPage(page.el);
    expect(page.body.textContent).toBe('three');
  });
  it('waits too while the dialog itself is closed', () => {
    fill(page.body, row('a', 'one'));
    document.querySelector('dialog')?.removeAttribute('open');
    fill(page.body, row('a', 'two'));
    expect(page.body.textContent).toBe('one');
  });
  it('in sight is patched: a row that stays keeps its element, and so its orb', () => {
    fill(page.body, row('a', 'one') + row('b', 'two'));
    const face = page.body.querySelector('[data-key="b"] i');
    fill(page.body, row('b', 'changed'));
    expect(page.body.textContent).toBe('changed');
    expect(page.body.querySelector('[data-key="b"] i')).toBe(face);
  });
});

describe('a page of Settings', () => {
  const tick = (ms = 80): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
  const boot = (patch: (p: DataProvider) => DataProvider = (p) => p): void => {
    localStorage.clear(); resetSettings();
    setProvider(withSettings(patch(createMockProvider({ simulate: false }))));
    document.body.innerHTML = '<dialog id="hx-settings"></dialog>';
    mountSettings(document.getElementById('hx-settings') as HTMLDialogElement);
  };
  const rows = (): number => document.querySelectorAll('.k7-dialog__page > :not([hidden]) [data-part="bots"] .k7-row[data-bot]').length;
  it('is asked again each time it shows: what it reads moved while it was away', async () => {
    let list: Bot[] = [];
    boot((p) => ({ ...p, bots: { ...p.bots, snapshot: () => ({ ...p.bots.snapshot(), bots: list }) } }));
    openSettings('bots'); await tick();
    expect(rows()).toBe(0);
    openSettings('general'); await tick();
    list = createMockProvider({ simulate: false }).bots.snapshot().bots.slice(0, 2);
    openSettings('bots'); await tick();
    expect(rows()).toBe(2);
  });
  it('has what changed while it was away as it shows, before anything is read again', async () => {
    boot();
    openSettings('bots'); await tick();
    const had = rows();
    openSettings('general'); await tick();
    data().bots.archive(data().bots.snapshot().bots.at(-1)?.id ?? '');
    openSettings('bots');
    expect(rows()).toBe(had - 1);
  });
});

// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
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

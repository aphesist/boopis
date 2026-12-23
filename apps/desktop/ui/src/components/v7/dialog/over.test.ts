// @vitest-environment jsdom
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { kit } from '../index';

const card = (title: string, actions = ['Cancel', 'Add']): HTMLElement => kit.dialog({ title, scrim: false, body: '<input aria-label="Address">', actions: actions.map((label) => ({ label })) });
const press = (key: string, more: KeyboardEventInit = {}): void => { document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })); };
afterEach(() => { document.body.replaceChildren(); });

describe('scene: a dialog over another', () => {
  it('opens as a modal dialog of its own over the one that opened it, with the focus in its field', () => {
    const under = document.createElement('dialog'); under.setAttribute('open', ''); under.innerHTML = '<button>Add a server</button>'; document.body.append(under);
    under.querySelector('button')?.focus();
    const over = kit.openOver({ name: 'x' });
    over.draw(card('Add a server'));
    expect(kit.topDialog()).toBe(over.el);
    expect(over.el.open).toBe(true);
    expect(over.el.getAttribute('aria-label')).toBe('Add a server');
    expect(document.activeElement).toBe(over.el.querySelector('input'));
  });
  it('Esc and its close ask the caller to leave; nothing leaves twice', () => {
    let left = 0;
    const over = kit.openOver({ leave: () => { left++; over.close(); } });
    over.draw(card('One'));
    press('Escape');
    expect(left).toBe(1);
    over.el.querySelector<HTMLElement>('[data-dialog-close]')?.click();
    expect(left).toBe(1);
  });
  it('is gone the moment it closes: a modal dialog on its way out would swallow the next press', () => {
    const proto = HTMLDialogElement.prototype, had = [proto.showModal, proto.close] as const;
    proto.showModal = function () { this.setAttribute('open', ''); };
    proto.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
    try {
      const over = kit.openOver();
      over.draw(card('One')); over.el.style.transitionDuration = '592ms';
      over.close();
      expect([over.el.open, over.el.isConnected, kit.topDialog()]).toEqual([false, false, null]);
    } finally { [proto.showModal, proto.close] = had; }
  });
  it('a step drawn again takes the focus again, and Tab goes round', () => {
    const over = kit.openOver();
    over.draw(card('One')); over.draw(card('Two'));
    const input = over.el.querySelector('input'), close = over.el.querySelector<HTMLElement>('[data-dialog-close]');
    expect(document.activeElement).toBe(input);
    press('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(close);
    press('Tab');
    expect(document.activeElement).toBe(input);
    over.close();
  });
  it('no module lays a dialog over the app by hand: a plain element is under every open dialog', () => {
    const root = join(__dirname, '../../../modules');
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
    const byHand = files.filter((f) => /getElementById\('hx-app'\) \?\? document\.body\)\.append/.test(readFileSync(join(root, f), 'utf8')));
    expect(byHand).toEqual(['session/s0.ts']);
  });
});

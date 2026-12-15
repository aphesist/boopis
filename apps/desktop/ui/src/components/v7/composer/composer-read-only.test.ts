/* Composer, read only (a recording, the first run's Try it): its text cannot be edited, and every mark answers a press and the keyboard */
import { describe, expect, it } from 'vitest';
import { kit } from '@boopis/ui';

describe('scene: Composer, read only', () => {
  it('the text is not editable; each mark is a stop of its own and asks on a press, Enter, Space or Alt+Down', () => {
    document.body.replaceChildren();
    const c = kit.composer({ kind: 'session', readOnly: true, text: 'refactor the billing helpers and ship it' });
    document.body.append(c);
    const t = c.querySelector<HTMLElement>('.k7-composer__text') as HTMLElement;
    expect(t.getAttribute('contenteditable')).toBe('false');
    expect(t.getAttribute('aria-readonly')).toBe('true');
    kit.composerMarks(t, (s) => [{ at: s.indexOf('the billing helpers'), text: 'the billing helpers' }, { at: s.indexOf('ship it'), text: 'ship it' }]);
    const marks = [...t.querySelectorAll<HTMLElement>('[data-kit~="Mark"]')];
    expect(marks.map((m) => m.tabIndex)).toEqual([0, 0]);
    const asked: string[] = [];
    c.addEventListener('ui:mark', (e) => { asked.push((e as CustomEvent<{ text: string }>).detail.text); });
    marks[0]!.click();
    for (const key of ['Enter', ' ']) marks[1]!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    marks[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true }));
    expect(asked).toEqual(['the billing helpers', 'ship it', 'ship it', 'the billing helpers']);
  });
});

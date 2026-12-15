/* Composer, text only (the first run's Try it, where nothing is sent): the text and its marks, and no control that would do nothing */
import { describe, expect, it } from 'vitest';
import { kit } from '@boopis/ui';

describe('scene: Composer, text only', () => {
  it('no "+", mic, send or Stop; Enter sends nothing and keeps the text; a mark still asks', () => {
    document.body.replaceChildren();
    const c = kit.composer({ kind: 'session', textOnly: true, text: 'ship it' });
    document.body.append(c);
    const t = c.querySelector<HTMLElement>('.k7-composer__text') as HTMLElement;
    expect(c.querySelector('[data-plus], [data-mic], [data-send], [data-stop], .k7-composer__listen')).toBeNull();
    let sent = 0, asked = 0;
    c.addEventListener('ui:send', () => { sent++; });
    c.addEventListener('ui:mark', () => { asked++; });
    const e = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    t.dispatchEvent(e);
    expect(e.defaultPrevented, 'no new line either').toBe(true);
    expect(sent).toBe(0);
    expect(t.textContent).toBe('ship it');
    kit.composerMarks(t, () => [{ at: 0, text: 'ship it' }]);
    t.querySelector<HTMLElement>('[data-kit~="Mark"]')?.click();
    expect(asked).toBe(1);
  });
});

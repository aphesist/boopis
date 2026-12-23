// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { kit } from '@boopis/ui';

it('is empty again once everything typed is deleted: the line break the browser leaves behind goes, and a line the person broke stays', () => {
  const t = kit.composer({ kind: 'bot' }).querySelector<HTMLElement>('.k7-composer__text')!;
  const left = (inputType: string, ...nodes: Node[]): number => { t.replaceChildren(...nodes); t.dispatchEvent(new InputEvent('input', { bubbles: true, inputType })); return t.childNodes.length; };
  const br = (): Node => document.createElement('br');
  expect(left('deleteContentBackward', document.createTextNode(''), br())).toBe(0);
  expect(left('insertLineBreak', br(), br())).toBe(2);
});

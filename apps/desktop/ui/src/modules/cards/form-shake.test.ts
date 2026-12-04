// @vitest-environment jsdom
/* The form card's wrong-entry shake (L-motion-13): every failed submit shakes each wrong field's red edge, a repeat too; typing never does. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { kit } from '@boopis/ui';
import { setProvider } from '../../data';
import type { FormSpec, FormsSource } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { createCard } from './index';
import { useFormsHost } from './forms-host';
import { FORM_SPECS } from '../../lab/fixtures';

const host: FormsSource = {
  submit: () => Promise.resolve(), cancel: () => Promise.resolve(), signin: () => Promise.resolve(),
  pickerItems: () => [], pickFolder: () => Promise.resolve(null), can: { signin: true, upload: true, folder: false }
} as FormsSource;
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const save = (c: HTMLElement): HTMLElement => Array.from(c.querySelectorAll<HTMLElement>('.k7-ask__answers .k7-chip')).find((x) => x.textContent?.includes('Save key')) as HTMLElement;

beforeAll(() => { setProvider(createMockProvider({ simulate: false })); });
beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); useFormsHost(host); document.body.replaceChildren(); });
afterEach(() => { useFormsHost(null); vi.restoreAllMocks(); });

describe('scene: a failed submit shakes (L-motion-13)', () => {
  it('each failed submit shakes the wrong field\'s box, a repeat again; typing does not', async () => {
    const shake = vi.spyOn(kit, 'shake').mockReturnValue(null);
    const c = createCard('form', { ...FORM_SPECS['credential'], id: 'f-shake' } as FormSpec as never, { size: 'inline' });
    document.body.append(c);
    const box = c.querySelector('[data-field="key"] .k7-field__box');
    const input = c.querySelector('input[data-secret="key"]') as HTMLInputElement;
    save(c).click(); await tick();
    expect(shake.mock.calls).toEqual([[box]]);
    save(c).click(); await tick();
    expect(shake).toHaveBeenCalledTimes(2);
    for (const v of ['n', 'no', 'nope']) { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); }
    expect(c.querySelector('[data-field="key"] .k7-field[data-error], [data-field="key"][data-error]')).not.toBeNull();
    expect(shake).toHaveBeenCalledTimes(2);
  });
});

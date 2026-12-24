import { el } from '../../core/dom';
import { announce, kit, lookOf, repaintLook, rollLook } from '@boopis/ui';
import { data } from '../../data';
import type { Bot } from '../../data';
import { lookPicker, lookWords, offeredShapes } from './look-picker';
import type { LookValue } from './look-picker';
import { bot, S } from './model';

const SAVE_AFTER = 400;
const sentence = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function saveLook(id: string, look: LookValue): Promise<void> {
  const admin = data().bots.admin;
  if (admin) return admin.saveOwn(id, { look: { shape: look.shape, color: look.color } });
  data().bots.update(id, { look: { shape: look.shape, color: look.color } });
  return Promise.resolve();
}

export interface LookEditor { kids: HTMLElement[]; meta: string }
export function lookEditor(b: Bot, onMeta: (words: string) => void): LookEditor {
  const saved = (): LookValue => lookOf(bot(b.id) ?? b);
  const dice = kit.iconButton({ icon: 'dice', label: 'Surprise me with a colour and shape', tip: 'Surprise me', variant: 'ghost', attrs: { 'data-look-dice': '' } });
  const err = el('p', { class: 'bt-sheet__error', role: 'alert', hidden: true });
  let timer = 0, wanted: LookValue | null = null;

  const show = (look: LookValue): void => { repaintLook(document, b.id, look); onMeta(lookWords(look)); };
  function save(): void {
    const look = wanted; wanted = null;
    if (!look) return;
    const before = saved();
    if (look.shape === before.shape && look.color === before.color) return;
    saveLook(b.id, look).then(() => { err.hidden = true; }).catch((e: unknown) => {
      const back = saved();
      picker.set(back); show(back);
      err.textContent = 'boopis did not save its look: ' + sentence(e); err.hidden = false;
    });
  }
  function choose(look: LookValue): void {
    show(look);
    wanted = look; err.hidden = true;
    window.clearTimeout(timer); timer = window.setTimeout(save, SAVE_AFTER);
  }
  const picker = lookPicker({ value: saved(), class: 'bt-look--sheet', aside: dice, onPick: (_what, look) => choose(look) });
  dice.addEventListener('click', () => {
    const others = (S.bots.length ? S.bots : data().bots.snapshot().bots).filter((x) => x.id !== b.id).map((x) => lookOf(x));
    const look = rollLook({ shapes: offeredShapes(), taken: others, avoid: picker.value });
    picker.set(look); choose(look);
    announce('Look: ' + lookWords(look));
  });
  return {
    kids: [picker.el, err],
    meta: lookWords(saved())
  };
}

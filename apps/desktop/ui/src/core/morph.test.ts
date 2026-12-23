// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { morph, patch } from './morph';

describe('keyed reconciliation (owner test 1, 15)', () => {
  it('keeps the focus ring\'s pointer mark on a focused element and its parent (modality.ts)', () => {
    const host = document.createElement('div'); document.body.appendChild(host);
    host.innerHTML = '<div data-key="row" class="r"><button id="go">Go</button></div>';
    const row = host.querySelector('[data-key="row"]') as HTMLElement, go = host.querySelector('#go') as HTMLButtonElement;
    go.focus(); row.setAttribute('data-ring-off', ''); go.setAttribute('data-ring-off', '');
    morph(host, '<div data-key="row" class="r2"><button id="go">Go now</button></div>');
    expect(host.querySelector('#go')).toBe(go);
    expect(document.activeElement).toBe(go);
    expect(go.hasAttribute('data-ring-off') && row.hasAttribute('data-ring-off')).toBe(true);
    expect(row.className).toBe('r2');
    host.remove();
  });
  it('keeps matching elements, writes what differs, inserts and removes the rest', () => {
    const host = document.createElement('div');
    host.innerHTML = '<p data-bot="a">A <orb-avatar shape="circle" color="#111" reaction="idle"></orb-avatar></p><p data-bot="b">B</p>';
    const a = host.querySelector('[data-bot="a"]'), orb = host.querySelector('orb-avatar') as Element;
    orb.setAttribute('reaction', 'working');
    morph(host, '<p data-bot="a" class="x">A2 <orb-avatar shape="star" color="#111" reaction="idle"></orb-avatar></p><p data-bot="c">C</p>');
    expect(host.querySelector('[data-bot="a"]')).toBe(a);
    expect(host.querySelector('orb-avatar')).toBe(orb);
    expect(orb.getAttribute('shape')).toBe('star');
    expect(orb.getAttribute('reaction')).toBe('working');
    expect(a?.className).toBe('x');
    expect(a?.firstChild?.nodeValue).toBe('A2 ');
    expect(host.querySelector('[data-bot="b"]')).toBeNull();
    expect(host.querySelector('[data-bot="c"]')?.textContent).toBe('C');
  });
  it('a keyed node that is gone from the middle is removed and the ones after it keep their elements and their orbs (QA W2-07)', () => {
    const host = document.createElement('div');
    const tile = (id: string): string => '<button data-bot="' + id + '"><orb-avatar shape="circle" color="#111"></orb-avatar></button>';
    host.innerHTML = tile('a') + tile('b') + tile('c') + tile('d');
    const before = new Map([...host.querySelectorAll('[data-bot]')].map((e) => [e.getAttribute('data-bot'), e]));
    const orbs = new Map([...host.querySelectorAll('[data-bot]')].map((e) => [e.getAttribute('data-bot'), e.querySelector('orb-avatar')]));
    morph(host, tile('a') + tile('c') + tile('d'));
    expect([...host.children].map((e) => e.getAttribute('data-bot'))).toEqual(['a', 'c', 'd']);
    for (const id of ['a', 'c', 'd']) {
      expect(host.querySelector('[data-bot="' + id + '"]'), id).toBe(before.get(id));
      expect(host.querySelector('[data-bot="' + id + '"] orb-avatar'), id + ' orb').toBe(orbs.get(id));
    }
  });
});

describe('patch', () => {
  const mount = (html: string): HTMLElement => { const t = document.createElement('template'); t.innerHTML = html; const el = t.content.firstElementChild as HTMLElement; document.body.replaceChildren(el); return el; };
  it('writes the root\'s attributes and the text that changed, and keeps every node that stays, listeners and all', () => {
    const el = mount('<ul class="rows" data-count="2"><li data-key="a">atlas <b>idle</b></li><li data-key="b">iris</li></ul>');
    const a = el.querySelector('[data-key="a"]') as HTMLElement, word = a.querySelector('b') as HTMLElement, text = word.firstChild;
    let clicks = 0;
    a.addEventListener('click', () => { clicks++; });
    expect(patch(el, '<ul class="rows on" data-count="3"><li data-key="a">atlas <b>working</b></li><li data-key="b">iris</li><li data-key="c">moss</li></ul>')).toBe(true);
    expect([el.className, el.dataset['count']]).toEqual(['rows on', '3']);
    expect(el.querySelector('[data-key="a"]')).toBe(a);
    expect(a.querySelector('b')).toBe(word);
    expect(word.firstChild).toBe(text);
    expect(text?.nodeValue).toBe('working');
    expect([...el.children].map((c) => c.textContent)).toEqual(['atlas working', 'iris', 'moss']);
    a.click();
    expect(clicks).toBe(1);
  });
  it('drops a keyed child that went and keeps the ones after it', () => {
    const el = mount('<ul><li data-key="a">a</li><li data-key="b">b</li><li data-key="c">c</li></ul>');
    const c = el.querySelector('[data-key="c"]');
    patch(el, '<ul><li data-key="a">a</li><li data-key="c">c2</li></ul>');
    expect(el.querySelector('[data-key="c"]')).toBe(c);
    expect(el.textContent).toBe('ac2');
  });
  it('takes a built element too, and says false for another kind of element (the caller replaces it)', () => {
    const el = mount('<p title="x">one</p>');
    const next = document.createElement('p'); next.textContent = 'two';
    expect(patch(el, next)).toBe(true);
    expect([el.textContent, el.hasAttribute('title')]).toEqual(['two', false]);
    expect(patch(el, '<div>three</div>')).toBe(false);
    expect(el.textContent).toBe('two');
  });
  it('leaves what the motion primitives own: presence\'s hidden, a dialog\'s open, a drawer\'s state and a partner\'s translate', () => {
    const el = mount('<div><section data-key="s">s</section><aside data-key="d" class="k7-drawer">d</aside><dialog data-key="g">g</dialog></div>');
    const s = el.querySelector('section') as HTMLElement, d = el.querySelector('aside') as HTMLElement, g = el.querySelector('dialog') as HTMLDialogElement;
    s.setAttribute('data-presence', 'hidden'); s.hidden = true;
    d.dataset['drawer'] = 'open'; d.setAttribute('data-built', ''); s.style.translate = '-178px';
    g.setAttribute('data-presence', ''); g.setAttribute('open', ''); g.setAttribute('data-leaving', '');
    patch(el, '<div><section data-key="s">s2</section><aside data-key="d" class="k7-drawer">d2</aside><dialog data-key="g">g2</dialog></div>');
    expect([s.hidden, s.dataset['presence'], s.style.translate, s.textContent]).toEqual([true, 'hidden', '-178px', 's2']);
    expect([d.dataset['drawer'], d.hasAttribute('data-built'), d.textContent]).toEqual(['open', true, 'd2']);
    expect([g.hasAttribute('open'), g.hasAttribute('data-leaving'), g.textContent]).toEqual([true, true, 'g2']);
  });
  it('leaves the selected mark where it stands: its group, the item it is at and its tile keep what the kit wrote', async () => {
    const { kit } = await import('../components/v7/index');
    Object.assign(globalThis, { CSS: { supports: (p: string) => p === 'anchor-name' } });
    const view = (on: string): string => '<div role="radiogroup" class="g">' + ['a', 'b'].map((v) => '<button role="radio" data-value="' + v + '" aria-checked="' + String(v === on) + '">' + v + '</button>').join('') + kit.html.selectedMark({ variant: 'tile' }) + '</div>';
    const g = kit.wire(mount(view('a'))), tile = g.lastElementChild as HTMLElement, [a, b] = [...g.querySelectorAll('button')];
    expect([g.hasAttribute('data-sel-group'), a?.hasAttribute('data-sel-at'), tile.hasAttribute('data-at')]).toEqual([true, true, true]);
    patch(g, view('a'));
    expect([g.hasAttribute('data-sel-group'), a?.hasAttribute('data-sel-at'), tile.hasAttribute('data-at'), g.lastElementChild === tile]).toEqual([true, true, true, true]);
    patch(g, view('b'));
    await Promise.resolve();
    expect([a?.hasAttribute('data-sel-at'), b?.hasAttribute('data-sel-at'), tile.hasAttribute('data-at')]).toEqual([false, true, true]);
  });
  const orb = (id: string, look: string): string => '<span class="ui-orb" data-bot="' + id + '"><orb-avatar ' + look + '></orb-avatar></span>';
  it('a lone orb becomes the next bot\'s in place: the same element, all of the new bot\'s look and state', () => {
    const el = mount('<div class="k7-status">' + orb('iris', 'shape="circle" color="#111" reaction="done" data-glance') + '<span>iris is replying</span></div>');
    const was = el.querySelector('.ui-orb'), drawn = el.querySelector('orb-avatar');
    let gone = false;
    const seen = new MutationObserver((l) => { gone ||= l.some((m) => [...m.removedNodes].some((n) => n === was || n === drawn)); });
    seen.observe(el, { childList: true, subtree: true });
    patch(el, '<div class="k7-status">' + orb('moss', 'shape="star" color="#222" reaction="working"') + '<span>moss is replying</span></div>');
    gone ||= seen.takeRecords().some((m) => m.removedNodes.length > 0);
    expect([el.querySelector('.ui-orb') === was, el.querySelector('orb-avatar') === drawn, gone]).toEqual([true, true, false]);
    expect([was?.getAttribute('data-bot'), drawn?.getAttribute('shape'), drawn?.getAttribute('color'), drawn?.getAttribute('reaction')]).toEqual(['moss', 'star', '#222', 'working']);
    expect(el.textContent).toBe('moss is replying');
  });
  it('among several orbs each keeps to its own bot: one that left goes, and none turns into another', () => {
    const el = mount('<div>' + orb('a', 'color="#111"') + orb('b', 'color="#222"') + '</div>'), b = el.lastElementChild;
    patch(el, '<div>' + orb('b', 'color="#222"') + '</div>');
    expect([el.children.length, el.firstElementChild === b]).toEqual([1, true]);
  });
});

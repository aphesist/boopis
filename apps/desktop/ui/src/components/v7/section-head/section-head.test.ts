// @vitest-environment jsdom
/* SectionHead: its tests at the kit's two unit levels (docs/kit/TERMS.md). Story: its props drawn as markup and states. Scene: its
   behaviour in jsdom, keys and clicks to events and ARIA. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { kit } from '../index';
import { contract } from './section-head';

const put = <T extends HTMLElement>(n: T): T => { document.body.replaceChildren(n); return n; };
const EX: Parameters<typeof kit.html.sectionHead>[0] = { title: 'Today' };
beforeEach(() => { document.body.replaceChildren(); });

describe('story: SectionHead', () => {
  it('draws the component its contract names (data-kit="SectionHead")', () => {
    const el = put(kit.sectionHead(EX));
    expect(el.matches('[data-kit~="SectionHead"]') || !!el.querySelector('[data-kit~="SectionHead"]')).toBe(true);
    expect(contract.name).toBe('SectionHead');
  });
  it('a heading; a folding one holds a button that says whether it is open', () => {
    const h = put(kit.sectionHead({ title: 'Today', count: '4' }));
    expect(h.tagName).toBe('H3');
    expect(h.querySelector('.k7-shead__count')?.textContent).toBe('4');
    const f = put(kit.sectionHead({ title: 'Settled', disclosure: true, collapsed: true }));
    expect(f.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
  });
});

describe('story: SectionHead (2c)', () => {
  it('a lab\'s head: its lead, its title strong, its note behind an info button named by it', () => {
    const el = document.createElement('div');
    el.innerHTML = kit.html.sectionHead({ title: 'Anthropic', strong: true, leadHTML: '<i data-mark></i>', info: 'Its terms.', level: 2 });
    const h = el.firstElementChild as HTMLElement;
    expect(h.tagName).toBe('H2');
    expect(h.hasAttribute('data-strong')).toBe(true);
    expect(h.querySelector('.k7-shead__lead [data-mark]')).toBeTruthy();
    const info = h.querySelector('[data-kit-part="SectionInfo"]');
    expect(info?.getAttribute('aria-label')).toBe('Its terms.');
    expect(info?.getAttribute('data-tip')).toBe('Its terms.');
    expect(info?.hasAttribute('data-tip-wrap')).toBe(true);
  });
});

describe('look: SectionHead', () => {
  /* the chevron (16) on the 20 line was pinned to its top, 2 px above the row's middle (L-shell-10); the lab's geometry.center skips a
     flex-start item, so this keeps it from coming back unseen */
  it('a folding head\'s chevron is centred on the line, not pinned to its top or foot', () => {
    const css = readFileSync(join(__dirname, 'section-head.css'), 'utf8');
    const rules = [...css.matchAll(/([^{}]*\.k7-shead__chev[^{}]*)\{([^}]*)\}/g)].map((m) => m[2]);
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) expect(r).not.toMatch(/align-self\s*:\s*(?!\s|center)/);
  });
});

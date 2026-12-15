// @vitest-environment jsdom
/* The first run's lock (lock.ts): the Sessions part holds everything but its step, the bot's part holds Sessions, the end or an error frees it. */
import { beforeEach, describe, expect, it } from 'vitest';
import { setProvider } from '../../data';
import { createMockProvider } from '../../data/mock-provider';
import { boardFirstRunBots } from '../../lab/board-fixtures';
import { ledger, meetBoopis, startParts, writeLedger } from './ledger';
import { installLock, lockHold, showSwitch, syncLock } from './lock';
import { runFirstRunAgain } from './again';

const SHELL = '<div id="hx-app"><header id="hx-chrome"><div class="k7-chrome__start"></div><div class="k7-chrome__end"><span class="k7-chrome__wc"></span></div></header><div id="hx-seg"><button id="hx-tab-session"></button></div><div id="hx-btn-new"></div><div id="hx-sidebar-list"></div><div id="hx-foot"></div><section id="hx-view-session"><div class="ss-new__zone"></div></section></div>';
beforeEach(() => { localStorage.clear(); lockHold.off = false; document.body.innerHTML = SHELL; setProvider(boardFirstRunBots(false)(createMockProvider())); });

describe('story: the first run is locked until it finishes', () => {
  it('Sessions: no switch, nothing but the step; the bot\'s part: Sessions locked; the end frees everything', () => {
    startParts(false); installLock(); syncLock();
    const app = document.getElementById('hx-app') as HTMLElement;
    expect(app.getAttribute('data-first-run')).toBe('sessions');
    for (const id of ['hx-seg', 'hx-btn-new', 'hx-sidebar-list', 'hx-foot']) expect(document.getElementById(id)?.hasAttribute('inert'), id).toBe(true);
    expect(document.querySelector('.k7-chrome__wc')?.hasAttribute('inert'), 'the window\'s glyphs stay').toBe(false);
    showSwitch();
    expect(document.getElementById('hx-seg')?.hasAttribute('data-shown')).toBe(true);
    writeLedger({ sessions: 'done' }); meetBoopis(); syncLock();
    expect(app.getAttribute('data-first-run')).toBe('bots');
    expect(document.getElementById('hx-tab-session')?.getAttribute('aria-disabled')).toBe('true');
    expect(document.getElementById('hx-seg')?.hasAttribute('inert')).toBe(false);
    writeLedger({ bots: 'done' }); syncLock();
    expect(app.hasAttribute('data-first-run')).toBe(false);
    expect(document.querySelectorAll('[inert]').length).toBe(0);
  });
  it('never traps: an error in the sequence frees it, and a finished or older profile is never locked', () => {
    startParts(false); installLock(); syncLock();
    window.dispatchEvent(new Event('error'));
    expect(document.getElementById('hx-app')?.hasAttribute('data-first-run')).toBe(false);
    lockHold.off = false; localStorage.clear(); syncLock();
    expect(ledger()).toEqual({ sessions: 'done', bots: 'done' });
    expect(document.getElementById('hx-app')?.hasAttribute('data-first-run')).toBe(false);
  });
  it('a replay from the boopis bot plays the Sessions part locked again', () => {
    writeLedger({ sessions: 'done', bots: 'done' }); installLock(); syncLock();
    expect(document.getElementById('hx-app')?.hasAttribute('data-first-run')).toBe(false);
    runFirstRunAgain('test');
    expect(document.getElementById('hx-app')?.getAttribute('data-first-run')).toBe('sessions');
    writeLedger({ sessions: 'done', bots: 'done' });   /* played through: its copy ends */
  });
  it('a relaunch in the bot\'s part (pick-up question standing) comes back locked: Sessions, New, Settings, Store and Search take nothing', () => {
    writeLedger({ sessions: 'done', bots: 'todo' }); meetBoopis();   /* the record a relaunch finds mid-way, before anything else runs */
    document.body.innerHTML = SHELL.replace('<div id="hx-foot"></div>', '<div id="hx-foot"><button id="hx-btn-store"></button><button id="hx-btn-settings"></button></div>').replace('<div class="k7-chrome__start"></div>', '<div class="k7-chrome__start"><button id="hx-btn-left"></button></div><div class="k7-chrome__centre"><button id="hx-btn-search"></button></div>');
    installLock(); syncLock();
    expect(document.getElementById('hx-app')?.getAttribute('data-first-run')).toBe('bots');
    for (const id of ['hx-tab-session', 'hx-btn-new', 'hx-btn-left', 'hx-btn-store', 'hx-btn-settings', 'hx-btn-search']) expect(document.getElementById(id)?.closest('[inert]'), id).toBeTruthy();
  });
});


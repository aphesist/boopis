/* The journeys J1-J16 (PLAN.md section 5), driven as a person would: clicks, keys and wheel input on the real e2e build.
   Seeding goes through the provider (`__hx.data()`), never through src/. Loaded after journeys.js. */
(() => {
  const P = window.__perf, J = P && P.J;
  if (!J || P.scenarios.j2) return;
  const S = P.scenarios, H = P.H, sleep = P.sleep, act = J.act;
  const $ = (sel) => { for (const e of document.querySelectorAll(sel)) { const r = e.getBoundingClientRect(); if (r.width > 0 && r.height > 0) return e; } return null; };
  const need = (sel) => { const e = $(sel); if (!e) throw new Error('not on screen: ' + sel); return e; };
  const until = async (fn, ms = 5000) => {
    const t = performance.now();
    while (performance.now() - t < ms) { const v = fn(); if (v) return v; await sleep(50); }
    throw new Error('timed out waiting');
  };
  /* a click as the pointer makes it: pointer and mouse events at the element's centre, then click */
  const tap = (el) => {
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    el.dispatchEvent(new PointerEvent('pointerover', o)); el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new MouseEvent('mousedown', o));
    el.dispatchEvent(new PointerEvent('pointerup', o)); el.dispatchEvent(new MouseEvent('mouseup', o)); el.click();
  };
  const key = (k, mods = {}, el = document.activeElement || document.body) => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, code: k.length === 1 ? 'Key' + k.toUpperCase() : k, bubbles: true, cancelable: true, ...mods }));
    el.dispatchEvent(new KeyboardEvent('keyup', { key: k, bubbles: true, ...mods }));
  };
  const byText = (sel, re) => [...document.querySelectorAll(sel)].find((e) => re.test(e.textContent || e.getAttribute('aria-label') || '') && e.getBoundingClientRect().width > 0);
  const type = (ed, text) => {
    ed.focus();
    if (ed.isContentEditable) document.execCommand('insertText', false, text);
    else { ed.value = text; ed.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' })); }
  };
  const botRow = (name) => byText('#hx-list-bots .bt-rows .k7-lrow', new RegExp('^\\s*' + name + '\\b'));
  const toBots = async () => { if (H().state.tab !== 'bots') { tap(need('#hx-tab-bots')); await sleep(900); } };
  const closeRight = async () => { if (H().state.right !== 'closed') { H().setState({ right: 'closed' }); await sleep(700); } };
  /* six bots in one room: made through the provider once, then opened from the sidebar */
  const room6 = async () => {
    const g = H().data().groups;
    let room = g.snapshot().groups.find((x) => x.name === 'perf six');
    if (!room) room = await g.create({ name: 'perf six', bots: ['kai', 'nina', 'moss', 'iris', 'hex', 'nimbus'] });
    await toBots();
    tap(await until(() => byText('.bt-group-rows .k7-lrow', /perf six/))); await sleep(1200);
    await closeRight();
  };
  const send = async (label, text, o) => {
    type(need('.bt-room:not([hidden]) .k7-composer__text, .bt-composer .k7-composer__text'), text); await sleep(60);
    await act(label, () => tap(need('.bt-composer button[aria-label="Send"], .bt-composer [data-kit~="IconButton"][aria-label="Send"]')), o);
  };
  const resize = (from, to, steps) => window.__perfNative('resize', { from, to, steps, ms: 16 });
  const J_ = (n, def) => { S[n] = Object.assign({ journey: true }, def); };

  J_('j1', { label: 'J1 launch to interactive (the boot, recorded from the first frame)', boot: true, run: async () => {} });
  J_('j2', {
    label: 'J2 Sessions and Bots tab switch, by the segmented control (x2)', movers: ['listS', 'listB', 'viewS', 'viewB', 'segThumb', 'pill', 'dock', 'col', 'ssCol'],
    run: async () => {
      for (let i = 0; i < 2; i++) {
        await act('to Bots', () => tap(need('#hx-tab-bots')), { strip: i === 0 }); await sleep(900);
        await act('to Sessions', () => tap(need('#hx-tab-session'))); await sleep(900);
      }
    }
  });
  J_('j3', {
    label: 'J3 open a bot\'s chat from the sidebar (atlas, iris, moss)', movers: ['col', 'composer', 'pill', 'right', 'viewB'],
    setup: async () => { await toBots(); await closeRight(); },
    run: async () => { for (const b of ['atlas', 'iris', 'moss']) { await act('open ' + b, () => tap(botRow(b)), { strip: b === 'atlas' }); await sleep(1200); } }
  });
  J_('j4', {
    label: 'J4 scroll a 60-message conversation with the wheel (30 turns seeded into a session, up then down)', movers: ['ssComposer', 'pill', 'side'],
    setup: async () => {
      const ss = H().data().sessions;
      const long = 'Here is the next part of the work. The helpers in src/billing now take and return Cents, the rounding happens once at the edge, ' +
        'and the property test splits windows five thousand ways. ';
      for (let i = 0; i < 30; i++) ss.send('s2', (i % 3 ? long : long + long) + '(' + (i + 1) + ')', { model: 'sonnet 5.5', governed: false, smart: false, assume: [] });
      ss.stop('s2');
      /* by id: s1 sits under Needs you now, so a position picks another session */
      tap(need('#hx-list-session .k7-lrow[data-id="s2"]')); await sleep(1500);
    },
    run: async () => {
      const sc = need('#hx-view-session .ss-scroll');
      await act('wheel up', () => J.wheel(sc, -1, 30), { strip: true }); await sleep(300);
      await act('wheel down', () => J.wheel(sc, 1, 30)); await sleep(300);
    }
  });
  J_('j5', {
    label: 'J5 a reply streaming while the bot works (iris: send, think, stream, work, stream)', movers: ['lastMsg', 'sent', 'reply', 'status', 'composer', 'pill'],
    setup: async () => { await toBots(); await closeRight(); tap(botRow('iris')); await sleep(1200); },
    run: async () => { await send('send', 'Check the pricing page at three widths again', { strip: true }); await sleep(9500); }
  });
  J_('j6', {
    label: 'J6 open and close the bot panel from the title pill (kai, a notice up; x2)', movers: ['pill', 'col', 'composer', 'right', 'notice', 'dock'],
    setup: async () => {
      await toBots(); await closeRight(); tap(botRow('kai')); await sleep(1000); await closeRight();
      H().emit('hx:notify', { text: 'perf: a notice that stays up while the panel moves' }); await sleep(600);
    },
    run: async () => {
      for (let i = 0; i < 2; i++) {
        await act('open panel', () => tap(need('#hx-btn-title')), { strip: i === 0 }); await sleep(1200);
        await act('close panel', () => tap(need('#hx-btn-title'))); await sleep(1200);
      }
    }
  });
  J_('j7', {
    label: 'J7 collapse the sidebar to the rail and back, by its button (x2)', movers: ['side', 'rail', 'ssCol', 'ssComposer', 'dock', 'pill', 'listS'],
    run: async () => {
      for (let i = 0; i < 2; i++) {
        await act('to rail', () => tap(need('#hx-btn-left')), { strip: i === 0 }); await sleep(1000);
        await act('open', () => tap(need('#hx-btn-left'))); await sleep(1000);
      }
    }
  });
  J_('j8', {
    label: 'J8 Settings: open, every page (wheel through those that overflow), close', movers: ['dialog', 'page'],
    run: async () => {
      await act('open', () => tap(need('#hx-btn-settings')), { strip: true }); await sleep(1000);
      const over = [];
      for (const id of [...document.querySelectorAll('.k7-dialog__navrow')].map((b) => b.id)) {
        const name = id.replace('hx-set-nav-', '');
        await act('page ' + name, () => tap(need('#' + id))); await sleep(800);
        const pg = need('#hx-settings-page'), extra = pg.scrollHeight - pg.clientHeight;
        if (extra <= 4) continue;
        over.push(name + ' ' + extra + 'px');
        const n = Math.min(30, Math.ceil(extra / 100) + 2);
        await act('wheel down', () => J.wheel(pg, 1, n)); await act('wheel up', () => J.wheel(pg, -1, n));
      }
      S.j8.note = 'pages that overflow at this window: ' + (over.join(', ') || 'none');
      await act('close', () => key('Escape', {}, need('#hx-settings'))); await sleep(900);
    }
  });
  J_('j9', {
    label: 'J9 a tooltip, two menus, the command palette and a popover, each in and out', movers: ['tip', 'menu', 'palette', 'pop'],
    note: 'the popover is opened through __hx.popover on the title pill (the mock has no hover card in view)',
    run: async () => {
      const store = need('#hx-btn-store'), r = store.getBoundingClientRect();
      const pe = (t) => store.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: r.left + 4, clientY: r.top + 4, pointerType: 'mouse' }));
      await act('tip in', () => pe('pointerover'), { strip: true }); await sleep(1400); await act('tip out', () => pe('pointerout')); await sleep(600);
      await act('menu in', () => tap(need('.ss-col [aria-label="More for this answer"]'))); await sleep(700);
      await act('menu out', () => key('Escape')); await sleep(700);
      await act('composer menu in', () => tap(need('.ss-composer [aria-label="Add a file"]'))); await sleep(700);
      await act('composer menu out', () => key('Escape')); await sleep(700);
      await act('palette in', () => key('k', { ctrlKey: true }, document)); await sleep(800); await act('palette out', () => key('Escape')); await sleep(700);
      const c = document.createElement('div'); c.textContent = 'perf popover'; c.style.padding = '12px';
      await act('popover in', () => H().popover.open(need('#hx-btn-title'), c, { label: 'perf' })); await sleep(700);
      await act('popover out', () => H().popover.close()); await sleep(700);
    }
  });
  J_('j10', {
    label: 'J10 New bot: the menu, the dialog, a name, Create, the first message', movers: ['menu', 'dialog', 'col', 'composer', 'pill', 'viewB'],
    setup: async () => { await toBots(); await closeRight(); },
    run: async () => {
      await act('new menu', () => tap(need('#hx-btn-new'))); await sleep(700);
      await act('New bot', () => tap(byText('.k7-menu .k7-mrow', /New bot/)), { strip: true }); await sleep(1300);
      await act('name', () => type(need('#hx-new-bot input[data-new-name]'), 'perfbot')); await sleep(500);
      await act('create', () => tap(need('#hx-new-bot [data-go]'))); await sleep(2200);
      await send('first message', 'Hello, what can you do?'); await sleep(3500);
    }
  });
  J_('j11', {
    label: 'J11 dock: a bot\'s card open and closed, expand, minimise (compact), restore (through __hx.dock)', movers: ['dock', 'ssCol', 'ssComposer'],
    note: 'driven through the e2e dock API, as the existing dock scenarios are; the v7 dock has no pages (no goPage), so none are switched',
    run: async () => {
      const d = H().dock(), b = H().data().bots.snapshot().bots;
      await act('open card', () => d.openSession(b[0].id), { strip: true }); await sleep(900); await act('close card', () => d.closeSession()); await sleep(800);
      await act('expand', () => d.setMode('expanded')); await sleep(900); await act('normal', () => d.setMode('normal')); await sleep(800);
      await act('minimise', () => d.setMode('compact')); await sleep(900); await act('restore', () => d.setMode('normal')); await sleep(900);
    }
  });
  J_('j12', {
    label: 'J12 onboarding: the welcome, the model step, Use, into the app (?firstrun=welcome, the scripted host)', query: 'firstrun=welcome',
    movers: ['setup', 'pill', 'ssCol', 'side', 'dock'],
    run: async () => {
      await act('start', () => tap(need('.hx-first-run [data-setup="start"]')), { strip: true }); await sleep(1300);
      await act('use', () => tap(need('.hx-first-run [data-setup="use"]'))); await sleep(3000);
    }
  });
  J_('j13', {
    label: 'J13 Store: open, wheel down and up, open an item, back, close', movers: ['dialog'],
    run: async () => {
      await act('open', () => tap(need('#hx-btn-store')), { strip: true }); await sleep(1500);
      const body = need('#hx-store .k7-dialog__body');
      await act('wheel down', () => J.wheel(body, 1, 12)); await act('wheel up', () => J.wheel(body, -1, 12));
      await act('open item', () => tap(need('#hx-store [data-store-item-row]'))); await sleep(1500);
      const back = $('#hx-store [data-store-back]'); if (back) { await act('back', () => tap(back)); await sleep(1000); }
      await act('close', () => key('Escape', {}, need('#hx-store'))); await sleep(900);
    }
  });
  J_('j14', {
    label: 'J14 window resize (60 steps of 16 px) and maximise and restore (one step each; no window manager under Xvfb)', movers: ['pill', 'ssCol', 'ssComposer', 'dock', 'side'],
    run: async () => {
      const w0 = innerWidth, land = { land: 'resize' };
      await act('drag narrower', () => resize(w0, w0 - 480, 30), land); await act('drag wider', () => resize(w0 - 480, w0, 30), land); await sleep(500);
      await act('restore down', () => resize(w0, w0 - 480, 1), { ...land, strip: true }); await sleep(900);
      await act('maximise', () => resize(w0 - 480, w0, 1), land); await sleep(900);
    }
  });
  J_('j15', {
    label: 'J15 60 s at rest with six bots in view (a room of six; G4 over 10 s after the recording, rest pass only)', movers: ['col', 'pill'],
    setup: async () => { await room6(); if (J.rest) H().data().run.stop(); },
    run: async () => {
      if (P.mode === 'strip') { await act('at rest', () => {}, { strip: true, span: 1000 }); await sleep(1500); return; }
      await sleep(50000);
    },
    after: async () => { if (J.rest) await J.rest(10000); }
  });
  J_('j16', {
    label: 'J16 a room with six bots replying (two messages)', movers: ['lastMsg', 'sent', 'reply', 'reply2', 'status', 'composer', 'pill'],
    setup: room6,
    run: async () => {
      await send('send', 'Where are we on the 2.4 release?', { strip: true }); await sleep(6500);
      await send('send @kai', '@kai draft the notes'); await sleep(3000);
    }
  });
  P.journeys = () => Object.keys(S).filter((n) => S[n].journey);
})();

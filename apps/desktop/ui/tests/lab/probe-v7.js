/* The v7 lab's in-page checks (docs/UI-LAB.md, "The v7 checks"), ported from the design's render QA
   (docs/design/v7/render-qa.cjs on w31/design-system-v7) onto the lab's story interface: a check names components, and the
   checker passes in which elements are each component (tests/lab/v7.mjs, V7_TARGETS). Plain browser JavaScript, injected after
   probe.js. `window.__labProbeV7.run({ targets, checks, forced })` returns { findings, sigs }:
     geometry.wrap      a single-line control (Segmented item, Chip, Button, Badge, Kbd, SelectorItem, title pill, InlineChip,
                        StatusWord, Tooltip, MenuRow, a blank's countdown) on more than one line, or its text wider than its box
                        without an ellipsis (R-row-1, R-type-11)
     geometry.row       in a MenuRow, ListRow, OptionRow, Row, queue or file row: a text run on two lines, cut without an ellipsis,
                        or running past the row's padding edge (R-row-1)
     geometry.escape    the visible part of an element (after its own clipping ancestors) leaves its story cell, or the window
                        (geometry.contain, extended: R-corner-4, R-overflow-1)
     geometry.padding   left padding != right or top != bottom by more than 0.5 px (R-space-3)
     geometry.align     siblings that share a left edge are more than 0.5 px apart (R-space-4)
     concentric.strict  a control in a container's corner zone: radius = outer - inset (floor 6), equal insets within 0.5 px, never
                        past the container's edge, measured after CSS zoom (R-corner-10)
     mark.rest          a dashed underline at rest outside feedforward, an AskCard or a blank; an info label's mark at rest (section 17)
     sweep              in a still: a status phrase frozen mid-shimmer, or a breath frozen mid-cycle; [data-motion] is exempt (9.2, P4)
     contrast.accent    a derived accent token under 4.5:1 on its surface (section 18), when the theme defines them
     centre             a logomark's eyes off its box's centre line, a SetupPage's mark off its actions' centre line, or a centred Dialog
                        off the window's centre, a Field's end control off the field's middle, or a rail item off the rail's centre
                        axis, by more than 1 px (owner test 1: the hero's eyes 10 px right, the Settings dialog 70 high, the dice 5 low,
                        the collapsed rail's pill and foot 10 px left)
     geometry.edges     the fields of a form column ([data-edges]) not sharing their left and right edges within 1 px (owner test 1, 11)
     geometry.apart     a message's hover actions overlapping their bubble (owner test 1, 20a)
   and the same-component signatures (`sigs`: [class, geometry]) the checker compares across every render. */
(() => {
  const r1 = (n) => Math.round(n * 10) / 10;
  const px = (v) => parseFloat(v) || 0;
  const SKIP = 'svg, canvas, orb-avatar, boopis-logo, script, style, template, .hx-probe, #__lab_probe, .ui-sr, .k7-sr, .sr-only';   /* .k7-sr: the kit's screen-reader text (6f), clipped to nothing as .ui-sr is */
  const vis = (el) => { const r = el.getBoundingClientRect(); if (!(r.width > 0.5 && r.height > 0.5)) return false; return !el.checkVisibility || el.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  const matches = (el, s) => { if (!s) return false; try { return el.matches(s); } catch { return false; } };
  const all = (root, s) => { if (!s) return []; try { return [...root.querySelectorAll(s)]; } catch { return []; } };
  const describe = (el) => {
    const part = (e) => { let s = e.tagName.toLowerCase(); if (e.id && !/\d{3,}|-[a-z0-9]{6,}$/.test(e.id)) s += '#' + e.id; const cls = [...e.classList].filter((c) => !/^is-|^lab-/.test(c)).slice(0, 2); if (cls.length) s += '.' + cls.join('.'); const k = e.getAttribute('data-kit'); if (k) s += '[' + k + ']'; return s; };
    const parts = [];
    for (let e = el, i = 0; e && e.nodeType === 1 && i < 3; e = e.parentElement, i++) { parts.unshift(part(e)); if (e.id && i > 0) break; }
    return parts.join(' > ');
  };
  const text = (el) => (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: r1(r.left + scrollX), y: r1(r.top + scrollY), w: r1(r.width), h: r1(r.height) }; };
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  /* how many lines a text takes: the distinct line centres of its text rects (its own text nodes, or all of it) */
  function lines(el, own) {
    const rects = [];
    const rg = document.createRange();
    if (own) { for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) { rg.selectNodeContents(n); rects.push(...rg.getClientRects()); } }
    else {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) { if (!n.textContent.trim() || (n.parentElement && n.parentElement.closest(SKIP))) continue; rg.selectNodeContents(n); rects.push(...rg.getClientRects()); }
    }
    const mids = rects.filter((r) => r.width > 1 && r.height > 4).map((r) => r.top + r.height / 2).sort((a, b) => a - b);
    let n = 0, last = -1e9;
    for (const t of mids) { if (t - last > 6) n++; last = t; }
    return n;
  }
  const textRight = (el) => { const rg = document.createRange(); rg.selectNodeContents(el); let tr = 0; for (const r of rg.getClientRects()) tr = Math.max(tr, r.right); return tr; };
  /* the zoom an element is drawn at (CSS zoom on it or an ancestor): its drawn width over its layout width */
  const zoomOf = (el) => { const r = el.getBoundingClientRect(); return el.offsetWidth ? r.width / el.offsetWidth : 1; };
  /* the corner radius as drawn: after zoom, capped at half the box */
  const radiusOf = (el, corner = 'borderTopRightRadius') => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); const v = px(cs[corner]) * zoomOf(el); return Math.min(v, r.height / 2, r.width / 2); };
  const transparent = (c) => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c) || /\/ 0\)$/.test(c);
  /* a shell: a surface that is drawn (a fill, a border, or the squircle layer's fill) */
  const shelled = (el) => {
    const cs = getComputedStyle(el);
    if (!transparent(cs.backgroundColor) || (cs.backgroundImage && cs.backgroundImage !== 'none' && !/text/.test(cs.backgroundClip))) return true;
    if (px(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none' && !transparent(cs.borderTopColor)) return true;
    if (el.hasAttribute('data-sq-on')) { const b = getComputedStyle(el, '::before'); if (b.content !== 'none' && !transparent(b.backgroundColor)) return true; }
    return false;
  };

  function run(o) {
    const T = o.targets || {};
    const want = new Set(o.checks || ['geometry.wrap', 'geometry.row', 'geometry.escape', 'geometry.padding', 'geometry.align', 'concentric.strict', 'mark.rest', 'sweep', 'contrast.accent', 'centre', 'geometry.edges', 'geometry.apart', 'button.rule']);
    const scope = o.scope ? document.querySelector(o.scope) : (window.__lab && window.__lab.scope && window.__lab.scope()) || document.body;
    if (!scope) return { findings: [], sigs: [] };
    /* the story's cell: a stage state's cell (or the scope it names apart from the cell), an app state's window */
    const cell = document.querySelector('.lab-cell');
    const root = window.__lab && window.__lab.app ? null : (cell && (scope.contains(cell) || scope === cell) ? cell : scope);
    const out = [];
    const seen = new Set();
    const add = (check, el, msg, extra) => {
      const key = check + '|' + describe(el) + '|' + msg.replace(/-?[\d.]+(px| px|dpx)?/g, 'N');
      if (seen.has(key)) return; seen.add(key);
      out.push({ check, el: describe(el), label: text(el), msg, rect: rectOf(el), key, ...extra });
    };
    const inScope = (el) => scope.contains(el) && !el.closest(SKIP) && vis(el);

    /* geometry.wrap */
    if (want.has('geometry.wrap')) for (const el of all(scope, T.wrap)) {
      if (!inScope(el) || !text(el)) continue;
      /* a source runs with its sentence and wraps with it: the boards' `.cite` is `display: inline` and is not among their nowrap pieces
         (kit.css: `.chip, .btn, .badge2, .kbd, .refchip, .you ... { white-space: nowrap }`), boards 12 and K02 (REPASS rule 7, 6f) */
      if (el.matches('.k7-cite')) continue;
      /* a note tooltip (the kit's Tooltip `wrap`, 2c: a lab's terms behind its info button) wraps at the pop's width by design */
      if (el.matches('.k7-tip[data-wrap]')) continue;
      const cs = getComputedStyle(el);
      const n = lines(el);
      if (n > 1) add('geometry.wrap', el, 'a single-line control on ' + n + ' lines');
      else if (el.scrollWidth > el.clientWidth + 1 && cs.textOverflow !== 'ellipsis' && cs.display !== 'inline') add('geometry.wrap', el, 'its text is ' + (el.scrollWidth - el.clientWidth) + 'px wider than its box, with no ellipsis');
    }

    /* geometry.row */
    if (want.has('geometry.row')) for (const row of all(scope, T.row)) {
      if (!inScope(row)) continue;
      const rr = row.getBoundingClientRect(), rcs = getComputedStyle(row);
      const right = rr.right - px(rcs.paddingRight) * zoomOf(row) + 0.5;
      const menu = T.menu ? row.closest(T.menu) : null;
      for (const el of [row, ...row.querySelectorAll('*')]) {
        if (!vis(el) || el.closest(SKIP) || !ownText(el)) continue;
        if (el !== row && T.menu && el.closest(T.menu) !== menu) continue;   /* a menu inside the row is its own */
        if (el.closest('.wrap-ok, [data-wrap-ok]')) continue;
        const cs = getComputedStyle(el);
        if (lines(el, true) > 1) add('geometry.row', el, 'wraps onto two lines in its row ' + describe(row));
        else if (cs.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1 && cs.display !== 'inline') add('geometry.row', el, 'cut without an ellipsis in its row ' + describe(row));
        let lim = Infinity;
        for (let a = el; a && a !== row; a = a.parentElement) { const c = getComputedStyle(a); if (c.overflowX !== 'visible') lim = Math.min(lim, a.getBoundingClientRect().right + 0.5); }
        const tr = Math.min(textRight(el), lim);
        if (tr > right) add('geometry.row', el, 'runs ' + r1(tr - right + 0.5) + 'px past the padding edge of its row ' + describe(row));
      }
    }

    /* geometry.escape: the visible part of every element stays inside the cell (a stage state) and the window */
    if (want.has('geometry.escape')) {
      const R = root ? root.getBoundingClientRect() : null;
      const W = document.documentElement.clientWidth;
      const csCache = new Map();
      const gcs = (e) => { let c = csCache.get(e); if (!c) { c = getComputedStyle(e); csCache.set(e, c); } return c; };
      let n = 0;
      for (const el of scope.querySelectorAll('*')) {
        if (++n > 6000) break;
        if (el.closest(SKIP) && !matches(el, 'svg, orb-avatar, canvas')) continue;
        if (matches(el, 'svg *')) continue;
        if (T.escapeOk && el.closest(T.escapeOk)) continue;
        if (!vis(el)) continue;
        const r = el.getBoundingClientRect();
        let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom, fixedAt = null;
        for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
          const c = gcs(a);
          if (c.position === 'fixed' && !fixedAt) fixedAt = a;
          if (a === root) break;
          if (c.overflowX === 'visible' && c.overflowY === 'visible' && (!c.clipPath || c.clipPath === 'none') && c.contain.indexOf('paint') < 0) continue;
          const ar = a.getBoundingClientRect(); x0 = Math.max(x0, ar.left); y0 = Math.max(y0, ar.top); x1 = Math.min(x1, ar.right); y1 = Math.min(y1, ar.bottom);
        }
        if (gcs(el).position === 'fixed') fixedAt = el;
        if (x1 - x0 <= 0.5 || y1 - y0 <= 0.5) continue;
        if (x0 < -0.5 || x1 > W + 0.5) { add('geometry.escape', el, 'its visible part leaves the window by ' + r1(Math.max(-x0, x1 - W)) + 'px'); continue; }
        if (fixedAt && (y0 < -0.5 || y1 > innerHeight + 0.5)) { add('geometry.escape', el, 'a fixed layer leaves the window by ' + r1(Math.max(-y0, y1 - innerHeight)) + 'px'); continue; }
        if (R && !fixedAt && root.contains(el) && (x0 < R.left - 0.5 || x1 > R.right + 0.5 || y0 < R.top - 0.5 || y1 > R.bottom + 0.5)) {
          add('geometry.escape', el, 'its visible part leaves its story cell by ' + r1(Math.max(R.left - x0, x1 - R.right, R.top - y0, y1 - R.bottom)) + 'px');
        }
      }
    }

    /* geometry.padding */
    if (want.has('geometry.padding')) for (const el of all(scope, T.padding)) {
      if (!inScope(el)) continue;
      /* board K02 (src-k02, the main bot first in the Bots list): its 44 orb stands 6 under the row's top and its name 12 over the row's
         foot, as the board draws them: the board wins (REPASS rule 7) */
      if (el.matches('.k7-lrow[data-variant="head"]')) continue;
      const cs = getComputedStyle(el);
      const L = px(cs.paddingLeft), Rp = px(cs.paddingRight), Tp = px(cs.paddingTop), B = px(cs.paddingBottom);
      if (Math.abs(L - Rp) > 0.5 || Math.abs(Tp - B) > 0.5) add('geometry.padding', el, `uneven padding ${Tp}/${Rp}/${B}/${L} (top/right/bottom/left): left must equal right and top bottom; an asymmetric inset is an inner element`);
    }

    /* geometry.align */
    if (want.has('geometry.align')) for (const [box, kids] of T.align || []) for (const b of all(scope, box)) {
      if (!inScope(b)) continue;
      const ks = [...b.children].filter((k) => matches(k, kids) && vis(k) && !/absolute|fixed/.test(getComputedStyle(k).position));
      const ls = ks.map((k) => k.getBoundingClientRect().left);
      if (ls.length > 1 && Math.max(...ls) - Math.min(...ls) > 0.5) {
        const lo = Math.min(...ls), off = ks[ls.findIndex((l) => Math.abs(l - lo) > 0.5)];
        add('geometry.align', off || b, 'the rows of ' + describe(b) + ' do not share a left edge: spread ' + r1(Math.max(...ls) - lo) + 'px');
      }
    }
    if (want.has('geometry.align') && T.diffComment) for (const dv of all(scope, T.diffView)) {
      const code = dv.querySelector(T.diffCode), cm = dv.querySelector(T.diffComment);
      if (code && cm && vis(cm) && Math.abs(code.getBoundingClientRect().left - cm.getBoundingClientRect().left) > 0.5) add('geometry.align', cm, 'a DiffView comment is ' + r1(cm.getBoundingClientRect().left - code.getBoundingClientRect().left) + 'px off the code column');
    }

    /* concentric.strict (R-corner-10). At rest a control with no shell of its own is skipped: it is checked when forced (hover) */
    if (want.has('concentric.strict')) for (const kid of all(scope, T.corner)) {
      if (!inScope(kid)) continue;
      /* boards 11 and S17 (screens.js `chrome`): the key chips at the end of the search hint, as the boards draw them (REPASS rule 7) */
      if (kid.matches('.k7-search-hint .k7-kbd')) continue;
      if (!o.forced && !shelled(kid)) continue;
      if (px(getComputedStyle(kid).borderTopRightRadius) === 0 && px(getComputedStyle(kid).borderTopLeftRadius) === 0) continue;
      let box = kid.parentElement;
      while (box && box !== document.body && !(shelled(box) && radiusOf(box) > 0)) box = box.parentElement;
      if (!box || box === document.body || matches(box, T.region)) continue;
      const k = kid.getBoundingClientRect(), b = box.getBoundingClientRect();
      const iL = k.left - b.left, iR = b.right - k.right, iT = k.top - b.top, iB = b.bottom - k.bottom;
      if (Math.min(iL, iR, iT, iB) < -0.5) { add('concentric.strict', kid, 'runs past its container ' + describe(box), { container: rectOf(box) }); continue; }
      const corners = [['top-left', iL, iT, 'borderTopLeftRadius'], ['top-right', iR, iT, 'borderTopRightRadius'], ['bottom-right', iR, iB, 'borderBottomRightRadius'], ['bottom-left', iL, iB, 'borderBottomLeftRadius']];
      for (const [name, h, v, prop] of corners) {
        const R0 = radiusOf(box, prop);
        if (R0 <= 0 || h >= R0 - 0.5 || v >= R0 - 0.5) continue;   /* not in this corner's zone */
        const kr = radiusOf(kid, prop), kidPill = kr >= Math.min(k.width, k.height) / 2 - 0.5, boxPill = R0 >= Math.min(b.width, b.height) / 2 - 0.5;
        if (Math.abs(h - v) > 0.5) { add('concentric.strict', kid, `in the ${name} corner of ${describe(box)}: insets ${r1(h)}px and ${r1(v)}px are not equal`, { container: rectOf(box) }); break; }
        if (kidPill && boxPill) continue;   /* a pill in a pill on equal insets */
        const wantR = Math.max(6, R0 - v);
        if (Math.abs(kr - wantR) > 0.5) { add('concentric.strict', kid, `in the ${name} corner of ${describe(box)}: radius ${r1(kr)}px, the corner wants ${r1(wantR)}px (${r1(R0)} - ${r1(v)}, floor 6)`, { container: rectOf(box) }); break; }
      }
    }

    /* mark.rest (section 17): only at rest, never under a forced state */
    if (want.has('mark.rest') && !o.forced) {
      for (const el of scope.querySelectorAll('*')) {
        if (el.closest(SKIP) || !ownText(el) && !matches(el, T.mark)) continue;
        const cs = getComputedStyle(el);
        const dashedLine = /underline/.test(cs.textDecorationLine) && cs.textDecorationStyle === 'dashed';
        const dashedBorder = cs.borderBottomStyle === 'dashed' && px(cs.borderBottomWidth) > 0 && cs.borderTopStyle !== 'dashed' && !transparent(cs.borderBottomColor);
        /* the v7 Mark draws its dashes as a background layer (section 17.1), so it says when they show: --mark-dashes is 1 */
        const drawn = matches(el, T.mark) && cs.getPropertyValue('--mark-dashes').trim() === '1';
        if (!dashedLine && !dashedBorder && !drawn) continue;
        if (!vis(el)) continue;
        if (T.infoMark && matches(el, T.infoMark)) { add('mark.rest', el, 'an info label\'s mark shows at rest: it shows only on hover or focus'); continue; }
        if (T.markContext && el.closest(T.markContext)) continue;
        add('mark.rest', el, 'a dashed mark at rest outside feedforward, an AskCard or a blank (a heading or static text never carries one)');
      }
    }

    /* sweep: in a still (the checker's static load is reduced motion) nothing is frozen mid-shimmer or mid-breath */
    if (want.has('sweep') && !o.forced) {
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      for (const el of scope.querySelectorAll('*')) {
        if (el.closest(SKIP) || el.closest('[data-motion]') || !vis(el)) continue;
        const cs = getComputedStyle(el);
        const clipText = /text/.test(cs.backgroundClip) || /text/.test(cs.webkitBackgroundClip || '');
        if (clipText && /gradient/.test(cs.backgroundImage) && ownText(el)) add('sweep', el, 'a status phrase frozen mid-sweep: a gradient clipped to its text in a still');
        else if (reduced && cs.animationName !== 'none' && cs.animationIterationCount === 'infinite' && cs.animationPlayState !== 'paused' && (matches(el, T.live) || ownText(el) || el.children.length === 0)) add('sweep', el, 'a breath frozen mid-cycle: "' + cs.animationName + '" still loops in a still');
      }
    }

    /* centre: what the kit centres is centred. The eyes are read from the logo's own drawing (its shadow root's eye paths, the layer
       shown), so a box that holds the mark off its centre and a drawing off its box both show; a glance moves them well under 1 px */
    if (want.has('centre')) {
      const eyesOf = (logo) => {
        const es = logo.shadowRoot ? [...logo.shadowRoot.querySelectorAll('g.y:not(.f) path.e')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0) : [];
        const r = es.length ? { left: Math.min(...es.map((e) => e.left)), right: Math.max(...es.map((e) => e.right)), top: Math.min(...es.map((e) => e.top)), bottom: Math.max(...es.map((e) => e.bottom)) } : logo.getBoundingClientRect();
        return { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 };
      };
      const mid = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
      for (const box of scope.querySelectorAll('.k7-logomark')) {
        const logo = box.querySelector('boopis-logo');
        if (!logo || !vis(box)) continue;
        /* across only: the eyes' height in their box is the drawing's (they sit on the letters' band, and a glance or a pose moves them up and down) */
        const dx = eyesOf(logo).x - mid(box).x;
        if (Math.abs(dx) > 1) add('centre', box, `the logomark's eyes sit ${r1(dx)}px off its box's centre line`);
      }
      for (const pg of scope.querySelectorAll('[data-kit~="SetupPage"]')) {
        const box = pg.querySelector('[data-kit-part~="SetupMark"] .k7-logomark'), acts = pg.querySelector('[data-kit-part~="SetupActions"]');
        const logo = box && box.querySelector('boopis-logo');
        if (!logo || !acts || !vis(box) || !vis(acts)) continue;
        const dx = eyesOf(logo).x - mid(acts).x;
        if (Math.abs(dx) > 1) add('centre', box, `the mark's eyes sit ${r1(dx)}px off the actions' centre line`);
      }
      /* the head row (the Bots list's first): its orb as it is drawn (the box, less the pose's overhang that the layout holds as the orb's
         margin) lies inside the row, has the same space over it as the name has under it (1 px), and the orb and the name stand on the
         row's middle line */
      for (const row of scope.querySelectorAll('.k7-lrow[data-variant="head"]')) {
        const orb = row.querySelector(':scope > .ui-orb'), name = row.querySelector(':scope > .k7-lrow__title');
        if (!orb || !name || !vis(row) || !vis(orb)) continue;
        const R = row.getBoundingClientRect(), O = orb.getBoundingClientRect(), N = name.getBoundingClientRect(), bleed = parseFloat(getComputedStyle(orb).marginTop) || 0;
        const over = O.top - bleed - R.top, under = R.bottom - N.bottom;
        if (O.left < R.left - 0.5 || O.right > R.right + 0.5 || over < -0.5 || O.bottom + bleed > N.top + 0.5) add('centre', row, 'the head row\'s orb, drawn with its pose\'s overhang, leaves the row or reaches the name');
        if (Math.abs(over - under) > 1) add('centre', row, `the head row has ${r1(over)}px over its orb and ${r1(under)}px under its name`);
        const dx = O.left + O.width / 2 - (R.left + R.width / 2), dn = N.left + N.width / 2 - (R.left + R.width / 2);
        if (Math.abs(dx) > 1 || Math.abs(dn) > 1) add('centre', row, `the head row's orb sits ${r1(dx)}px and its name ${r1(dn)}px off the row's middle line`);
      }
      /* a dialog placed at the window's centre (data-place="centre": Settings, owner test 1): its box's centre is the window's */
      for (const d of document.querySelectorAll('[data-place="centre"]')) {
        if (!vis(d)) continue;
        /* the card is what is placed: a dialog element that stretches to the window is centred by its box and has its card at the top */
        const card = d.querySelector(':scope > .k7-dialog') || d;
        const c = mid(card), dx = c.x - innerWidth / 2, dy = c.y - innerHeight / 2;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) add('centre', card, `the dialog's centre sits ${r1(dx)}px, ${r1(dy)}px from the window's`);
      }
      /* a control set at a Field's end (the new bot's dice, owner test 1, 11): inside the box, on its middle */
      for (const c of scope.querySelectorAll('.k7-field__box[data-end] > .k7-ib')) {
        const box = c.parentElement;
        if (!vis(c) || !vis(box)) continue;
        const a = c.getBoundingClientRect(), b = box.getBoundingClientRect();
        const dy = (a.top + a.height / 2) - (b.top + b.height / 2);
        if (Math.abs(dy) > 1) add('centre', c, `the control at the field's end sits ${r1(dy)}px off the field's middle`);
        if (a.left < b.left - 0.5 || a.right > b.right + 0.5 || a.top < b.top - 0.5 || a.bottom > b.bottom + 0.5) add('centre', c, 'the control at the field\'s end leaves the field\'s box');
      }
      /* the rail's one centre axis (owner test 1, 12): the toggle over it, the tab switch, every tile, orb and cluster, the rule and the
         foot's buttons sit on the rail's middle line, within 1 px */
      for (const rl of scope.querySelectorAll('[data-kit~="Rail"]')) {
        if (!vis(rl)) continue;
        const rr = rl.getBoundingClientRect(), axis = rr.left + rr.width / 2;   /* the whole rail's middle: the toggle's */
        if (rl.offsetWidth - rl.clientWidth > 0.5) add('centre', rl, `a scrollbar's column takes ${rl.offsetWidth - rl.clientWidth}px of the rail, so what it centres sits off the toggle's axis`);
        const items = [...rl.querySelectorAll(':scope > .k7-seg, .k7-tile, .k7-tile > .ui-orb, .k7-rail__tri, .k7-rail__rule, .k7-rail__foot > .k7-ib')];
        /* the sidebar toggle stands over the rail where the rail takes room (from 640 px; under it the sidebar is a drawer) */
        const toggle = innerWidth >= 640 && document.querySelector('#hx-chrome .k7-chrome__start > .k7-ib');
        if (toggle && vis(toggle) && toggle.getBoundingClientRect().right <= rr.right + 1) items.push(toggle);
        for (const it of items) {
          if (!vis(it)) continue;
          const b = it.getBoundingClientRect(), dx = b.left + b.width / 2 - axis;
          if (Math.abs(dx) > 1) add('centre', it, `sits ${r1(dx)}px off the rail's centre axis`);
        }
      }
    }

    /* geometry.edges: the fields of one form column share their left and right edges (owner test 1, 11: the new bot's Name ended 32
       px short of the others). A column marks itself `data-edges`; each Field's box, SelectorItem and Segmented in it is measured */
    if (want.has('geometry.edges')) {
      for (const col of scope.querySelectorAll('[data-edges]')) {
        if (!vis(col)) continue;
        const boxes = [...col.querySelectorAll('.k7-field__box, .k7-field > .k7-sel, .k7-field > .k7-seg')].filter(vis);
        if (boxes.length < 2) continue;
        const r0 = boxes[0].getBoundingClientRect();
        for (const b of boxes.slice(1)) {
          const r = b.getBoundingClientRect();
          if (Math.abs(r.left - r0.left) > 1 || Math.abs(r.right - r0.right) > 1) add('geometry.edges', b, `its edges (${r1(r.left)}, ${r1(r.right)}) are not the column's first field's (${r1(r0.left)}, ${r1(r0.right)})`);
        }
      }
    }

    /* geometry.apart: a message's hover actions never touch its bubble (owner test 1, 20a: Copy and the more button sat on the bubble's
       edge); they stand outside it by the kit's gap */
    if (want.has('geometry.apart')) {
      for (const bar of scope.querySelectorAll('.k7-hoverbar')) {
        const host = bar.closest('[data-hx-turn], [data-turn], .k7-msg, [data-kit~="Bubble"]') || bar.parentElement;
        const bub = host && (host.matches('[data-kit~="Bubble"]') ? host : host.querySelector('[data-kit~="Bubble"]'));
        if (!bub || !vis(bar) || !vis(bub)) continue;
        const a = bar.getBoundingClientRect(), b = bub.getBoundingClientRect();
        const meets = a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
        if (meets) add('geometry.apart', bar, 'the hover actions overlap their bubble');
      }
      /* the title pill never meets the chrome's other items (QA on 0.1.10: at 960 and 1000 px it covered Search) */
      for (const pill of scope.querySelectorAll('#hx-chrome .k7-chrome .k7-title')) {   /* the app's (the shell fits it, chrome.ts fitChrome) */
        if (!vis(pill)) continue;
        const a = pill.getBoundingClientRect();
        for (const it of pill.closest('.k7-chrome').querySelectorAll('.k7-chrome__end > *, .k7-chrome__start > *')) {
          if (!vis(it)) continue;
          const b = it.getBoundingClientRect();
          if (a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5) add('geometry.apart', pill, 'the title pill overlaps ' + describe(it));
        }
      }
    }

    /* button.rule: the Button's rule (docs/kit/RULES.md, section 8). The label is centred, and never touches or crosses the padding; a
       button is never narrower than its label plus its padding; a disabled button keeps the size and place it has enabled; the buttons
       of one group share a height and their edges line up (a row's tops and bottoms, a column's left and right) */
    if (want.has('button.rule')) {
      for (const b of scope.querySelectorAll('.k7-btn')) {
        if (!inScope(b)) continue;
        const cs = getComputedStyle(b), z = zoomOf(b), r = b.getBoundingClientRect();
        const padL = px(cs.paddingLeft) * z, padR = px(cs.paddingRight) * z;
        const items = [...b.children].filter((c) => !c.matches('.k7-btn__sweep') && c.getBoundingClientRect().width > 0);
        if (items.length) {
          const boxes = items.map((c) => c.getBoundingClientRect());
          const lo = Math.min(...boxes.map((x) => x.left)), hi = Math.max(...boxes.map((x) => x.right));
          const label = b.querySelector('.k7-btn__label') || items[0], lb = label.getBoundingClientRect();
          const need = hi - lo + padL + padR;
          if (need > r.width + 0.5 || b.scrollWidth > b.clientWidth + 1) add('button.rule', b, `the button is ${r1(Math.max(need - r.width, b.scrollWidth - b.clientWidth))}px narrower than its label plus its padding`);
          else if (lo < r.left + padL - 0.5 || hi > r.right - padR + 0.5) add('button.rule', b, `the label stands ${r1(lo - r.left)}px from the left edge and ${r1(r.right - hi)}px from the right, inside a padding of ${r1(padL)}px`);
          const dx = (lo + hi) / 2 - (r.left + r.right) / 2, dy = (lb.top + lb.bottom) / 2 - (r.top + r.bottom) / 2;
          if (Math.abs(dx) > 1) add('button.rule', b, `the label sits ${r1(dx)}px off the button's horizontal centre`);
          if (Math.abs(dy) > 1) add('button.rule', b, `the label sits ${r1(dy)}px off the button's vertical centre`);
        }
        /* disabled keeps its size and place: the same button enabled, measured, and put back */
        const nat = b.disabled, aria = b.getAttribute('aria-disabled') === 'true' && !b.hasAttribute('data-busy');
        if (nat || aria) {
          if (nat) b.disabled = false; else b.removeAttribute('aria-disabled');
          const q = b.getBoundingClientRect();
          if (nat) b.disabled = true; else b.setAttribute('aria-disabled', 'true');
          if (Math.abs(q.width - r.width) > 0.5 || Math.abs(q.height - r.height) > 0.5 || Math.abs(q.left - r.left) > 0.5 || Math.abs(q.top - r.top) > 0.5) add('button.rule', b, `disabled it is ${r1(r.width)} x ${r1(r.height)} at ${r1(r.left)}, ${r1(r.top)}; enabled ${r1(q.width)} x ${r1(q.height)} at ${r1(q.left)}, ${r1(q.top)}`);
        }
      }
      /* a group: the buttons (a split counts as one) that are siblings share a height, and a row's middles are level. A group that is only
         buttons (an action group: a dialog's foot, a pane's, the ways of an offer, a row's actions) is one width too, in a row or a stack,
         and a stack stands on one axis; buttons set among other content (a Notice's words and its actions) are held to height and row only */
      const seenParent = new Set();
      for (const b of scope.querySelectorAll('.k7-btn, .k7-split')) {
        const par = b.parentElement;
        if (!par || seenParent.has(par) || par.classList.contains('k7-split')) continue;
        seenParent.add(par);
        const group = [...par.children].filter((c) => c.matches('.k7-btn, .k7-split') && inScope(c));
        if (group.length < 2) continue;
        const only = [...par.children].every((c) => c.matches('.k7-btn, .k7-split') || !vis(c));
        /* sizes are the layout's (a pressed button is drawn at .96, which is not its size); places are the drawn middles, which a scale about the middle keeps */
        const z0 = zoomOf(group[0]);
        const ds = group.map((g) => { const r = g.getBoundingClientRect(); return { w: g.offsetWidth * z0, h: g.offsetHeight * z0, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 }; });
        const d0 = ds[0];
        const rows = [];
        for (const d of ds) { const row = rows.find((q) => Math.abs(q[0].y - d.y) < Math.min(q[0].h, d.h) / 2); if (row) row.push(d); else rows.push([d]); }
        const stack = rows.length === ds.length;
        for (const [i, g] of group.entries()) {
          if (i === 0) continue;
          const d = ds[i], row = rows.find((q) => q.includes(d)), mate = row[0];
          if (Math.abs(d.h - d0.h) > 0.5) add('button.rule', g, `the buttons of one group differ in height: ${r1(d0.h)} and ${r1(d.h)}`);
          else if (Math.abs(d.y - mate.y) > 0.5) add('button.rule', g, `side by side, their middles are ${r1(Math.abs(d.y - mate.y))}px apart`);
          if (!only) continue;
          if (Math.abs(d.w - d0.w) > 0.5) add('button.rule', g, `${stack ? 'stacked' : 'side by side'}, they differ in width: ${r1(d0.w)} and ${r1(d.w)}`);
          else if (stack && Math.abs(d.x - d0.x) > 0.5) add('button.rule', g, `stacked, their middles are ${r1(Math.abs(d.x - d0.x))}px apart`);
        }
      }
      /* a SetupPage's actions stand on the page's own axis */
      for (const pg of scope.querySelectorAll('[data-kit~="SetupPage"]')) {
        const acts = pg.querySelector('[data-kit-part~="SetupActions"]');
        if (!acts || !vis(acts) || !acts.querySelector('.k7-btn')) continue;
        const a = acts.getBoundingClientRect(), p = pg.getBoundingClientRect();
        /* the page's axis is the middle of what it lays out in: a page that scrolls has a scrollbar, which is no part of it */
        const dx = (a.left + a.right) / 2 - (p.left + pg.clientLeft + pg.clientWidth / 2);
        if (Math.abs(dx) > 1) add('button.rule', acts, `the actions' centre is ${r1(dx)}px off the page's axis`);
      }
    }

    /* contrast.accent: the derived accent tokens on their surfaces, when the theme defines them */
    if (want.has('contrast.accent') && o.accentPairs) {
      /* the v7 root's tokens where there is one (the kit's stories), else the document's */
      const rs = getComputedStyle(document.querySelector('[data-ui="v7"]') || document.documentElement);
      const p = document.createElement('i'); p.style.cssText = 'position:fixed;left:-99px;top:0;width:1px;height:1px'; document.documentElement.appendChild(p);
      const rgb = (v) => { p.style.color = ''; p.style.color = v; const m = /rgba?\(([^)]+)\)/.exec(getComputedStyle(p).color); return m ? m[1].split(/[ ,/]+/).filter(Boolean).map(Number) : null; };
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
      for (const [fg, bg] of o.accentPairs) {
        const a = rs.getPropertyValue(fg).trim(), b = rs.getPropertyValue(bg).trim();
        if (!a || !b) continue;
        const ca = rgb(a), cb = rgb(b);
        if (!ca || !cb) continue;
        const L1 = lum(ca), L2 = lum(cb), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
        if (ratio < 4.5) add('contrast.accent', document.documentElement, `${fg} (${a}) on ${bg} (${b}) is ${r1(ratio * 10) / 10}:1, under 4.5:1`);
      }
      p.remove();
    }

    /* same-component signatures, compared across every render by the checker */
    const sigs = [];
    if (o.signatures && T.same) {
      const cs = (el) => getComputedStyle(el);
      const r2 = (v) => String(v).replace(/-?\d+(\.\d+)?px/g, (m) => Math.round(parseFloat(m) * 2) / 2 + 'px');
      const pick = (el, ...k) => r2(k.map((x) => cs(el)[x]).join(' '));
      for (const d of all(document, T.same.dock)) {
        if (!vis(d)) continue;
        const kind = d.getAttribute('data-dk');
        if (!kind) { add('same-component', d, 'a dock drawn outside the one component (no data-dk geometry: the kit\'s Dock draws every dock)'); continue; }
        const row = d.querySelector('[data-kit-part~="DockRow"]'), geom = d.getAttribute('data-geom') || '';
        /* one geometry per kind: its corner and flares and its row's band (the width follows the count, an open card's height its lines) */
        sigs.push(['dock:' + kind, [geom.split(',').slice(kind === 'open' ? 2 : 1).join(','), row ? pick(row, 'height') : 'no row'].join(' | '), describe(d)]);
        if (row) {
          /* the dock's one shape (components/v7/dock/shape.ts): its orbs are one group on the notch's centre axis with the same padding on
             both sides ("N more" stands in the left end slot), and every item stands inside the notch's black as its slab is drawn */
          const kids = [...row.children].filter((k) => k.matches('.k7-dock__orb:not([data-out]), [data-more]')), z = zoomOf(d);
          const boxes = kids.map((k) => k.getBoundingClientRect()), orbBoxes = kids.filter((k) => k.matches('.k7-dock__orb')).map((k) => k.getBoundingClientRect());
          const slab = d.querySelector('.k7-dock__slab path')?.getBoundingClientRect(), dr = d.getBoundingClientRect(), f = parseFloat(cs(d).getPropertyValue('--dk-f')) || 0;
          if (orbBoxes.length && slab && slab.width) {
            const lo = Math.min(...orbBoxes.map((b) => b.left)), hi = Math.max(...orbBoxes.map((b) => b.right));
            const left = (lo - (slab.left + f * z)) / z, right = (slab.right - f * z - hi) / z;
            if (Math.abs(left - right) > 3.5) add('same-component', d, `the dock's bots are off its centre axis: ${r1(left)} px of padding on the left, ${r1(right)} on the right`);
            if (Math.abs((dr.left + dr.right) / 2 - (slab.left + slab.right) / 2) > 1) add('same-component', d, 'the dock\'s slab is not drawn on its box\'s axis');
            for (const [i, b] of boxes.entries()) {
              if (b.left < slab.left + f * z - 1 || b.right > slab.right - f * z + 1 || b.top < slab.top - 1 || b.bottom > slab.bottom + 1) add('same-component', kids[i], 'an item of the dock stands outside its notch');
            }
          }
        }
      }
      for (const c of all(document, T.same.composer)) if (vis(c)) sigs.push(['composer', pick(c, 'borderTopLeftRadius', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'minHeight'), describe(c)]);
      for (const t of all(document, T.same.titlePill)) if (vis(t)) sigs.push(['title-pill', pick(t, 'height', 'borderTopLeftRadius', 'paddingLeft', 'paddingRight'), describe(t)]);
      for (const q of all(document, T.same.askCard)) if (vis(q)) sigs.push(['askcard', pick(q, 'borderTopLeftRadius', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'), describe(q)]);
    }
    return { findings: out, sigs };
  }
  window.__labProbeV7 = { run };
})();

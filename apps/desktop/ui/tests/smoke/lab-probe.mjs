import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, scenario } from './harness.mjs';

const PROBE = join(dirname(fileURLToPath(import.meta.url)), '..', 'lab', 'probe.js');
const page = (body, row) => `<!doctype html><body style="margin:0;background:#111">
<div id="dlg" style="position:absolute;left:40px;top:40px;width:500px;height:400px;background:#222;border-radius:20px">
  <div id="body" style="height:100%;${body}">${row}<div style="height:900px"></div></div></div></body>`;
const row = (w) => `<div style="width:${w}px;display:flex;justify-content:space-between;padding:16px">
  <span style="color:#eee">A source</span><button id="sw" style="width:60px;height:28px;background:#ddd;border:0;border-radius:14px"></button></div>`;
const below = '<button id="far" style="width:80px;height:28px;background:#ddd;border:0">x</button>';

export async function labProbe(env) {
  const s = scenario(env);
  const p = await s.fresh();
  const cuts = async (html) => {
    await p.setContent(html);
    await p.addScriptTag({ path: PROBE });
    return p.evaluate(() => window.__labProbe.run({ scope: '#dlg', checks: ['geometry.contain'] }).findings.filter((f) => /does not scroll that way/.test(f.msg)).map((f) => f.el + ': ' + f.msg));
  };
  await s.safe('lab-probe', async () => {
    const store = await cuts(page('overflow-y:auto;overflow-x:hidden', row(500)));
    check('lab-probe', 'a switch cut at the right edge of a column that only scrolls down is reported (the Store dialog)', store.length === 1 && /16px past its right edge/.test(store[0] ?? ''), store);
    const dialog = await cuts(`<!doctype html><body style="margin:0;background:#111">
<div id="dlg" style="position:absolute;left:40px;top:40px;width:500px;height:400px;background:#222;border-radius:20px;overflow:hidden">
  <div id="body" style="width:100%;height:100%;padding:0 20px;overflow-y:auto">${row(500).replace('padding:16px', 'padding:16px 0')}<div style="height:900px"></div></div></div></body>`);
    check('lab-probe', 'a switch cut by the card, past a scroller wider than the card, is reported (the real Store dialog)', dialog.length === 1 && /cut by .*div#dlg, .*20px past its right edge/.test(dialog[0] ?? ''), dialog);
    check('lab-probe', 'the same switch in a box that scrolls sideways too is not a cut (geometry.hscroll owns that)', (await cuts(page('overflow:auto', row(500)))).length === 0);
    check('lab-probe', 'a row that fits reports nothing', (await cuts(page('overflow-y:auto;overflow-x:hidden', row(420)))).length === 0);
    check('lab-probe', 'what a column scrolls out of view below is not a cut', (await cuts(page('overflow-y:auto;overflow-x:hidden', row(420)).replace('</div></div></body>', below + '</div></div></body>'))).length === 0);
  });
  const chips = async (nudge) => {
    await p.setContent(`<!doctype html><style>
@font-face { font-family: LabSans; src: local("DejaVu Sans"), local("Liberation Sans"), local("Arial"); font-weight: 100 900; }
@font-face { font-family: LabSans; font-style: italic; src: local("DejaVu Sans"), local("Liberation Sans"), local("Arial"); font-weight: 100 900; size-adjust: 80%; }
</style><body style="margin:0;background:#111;color:#eee"><div id="t" style="width:600px;padding:20px">
  <p style="margin:0;font:400 15px/24px LabSans">staging needs <span class="k7-chip-in" data-kit="InlineChip" data-kind="you" style="display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:10px;background:#444;font:500 13px/1 LabSans;vertical-align:${nudge}"><span style="align-self:baseline;line-height:1;text-box:trim-both cap alphabetic;padding-block:calc((20px - 1cap) / 2)">you</span></span> before I deploy.</p></div></body>`);
    await p.addScriptTag({ path: PROBE });
    return p.evaluate(() => window.__labProbe.run({ scope: '#t', checks: ['inline-baseline'] }).findings.map((f) => f.el + ': ' + f.msg));
  };
  await s.safe('lab-probe', async () => {
    const on = await chips('baseline');
    check('lab-probe', 'inline-baseline: a capsule trimmed to its cap height and baseline is on its line, measured in its own face (not an italic one)', on.length === 0, on);
    const off = await chips('-4px');
    check('lab-probe', 'inline-baseline: the same capsule nudged 4px down is off its line', off.length === 1 && /\(a\) its text's baseline is 4 device px below/.test(off[0] ?? ''), off);
  });
  const targets = async (host, display) => {
    const mark = `<span role="button" aria-haspopup="menu" style="display:${display}">it</span><button style="width:24px;height:24px;padding:0;border:0">x</button>`;
    await p.setContent(`<!doctype html><body style="margin:0;background:#111;color:#eee;font:15px/19px sans-serif"><div id="t" style="width:600px;padding:20px">${host.replace('%', mark)}</div></body>`);
    await p.addScriptTag({ path: PROBE });
    return p.evaluate(() => window.__labProbe.run({ scope: '#t', checks: ['geometry.target'] }).findings.map((f) => f.el + ': ' + f.msg));
  };
  await s.safe('lab-probe', async () => {
    const draft = await targets('<div contenteditable="plaintext-only">rename %</div>', 'inline');
    check('lab-probe', 'geometry.target: an inline mark in a composer\'s editable text is 2.5.8\'s inline exception', draft.length === 0, draft);
    const said = await targets('<p>rename %</p>', 'inline');
    check('lab-probe', 'geometry.target: the same mark in a sentence is the inline exception too', said.length === 0, said);
    const block = await targets('<div contenteditable="plaintext-only">rename %</div>', 'inline-block');
    check('lab-probe', 'geometry.target: the mark drawn as an inline-block in the editable text is still measured', block.length === 1 && /span: target .* under --hit-min/.test(block[0] ?? ''), block);
    const bare = await targets('<div>rename %</div>', 'inline');
    check('lab-probe', 'geometry.target: an inline mark outside running text is still measured', bare.length === 1 && /span: target .* under --hit-min/.test(bare[0] ?? ''), bare);
  });
  await s.close();
}

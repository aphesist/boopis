import { CHECKS } from './rules.mjs';

const CHECK = 'same-component';

export function sameComponent(drawn, theme) {
  const byClass = new Map();
  for (const d of [...drawn].sort((a, b) => a.k - b.k)) {
    if (!byClass.has(d.cls)) byClass.set(d.cls, new Map());
    const byGeom = byClass.get(d.cls);
    if (!byGeom.has(d.geom)) byGeom.set(d.geom, []);
    byGeom.get(d.geom).push(d);
  }
  const out = [];
  for (const [cls, byGeom] of byClass) {
    const ranked = [...byGeom].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1));
    const [refGeom, refs] = ranked[0];
    for (const [geom, list] of ranked.slice(1)) for (const d of list) {
      if (d.allowed) continue;
      out.push({
        story: d.story, state: d.state, area: d.area, kind: d.kind, check: CHECK, rule: CHECKS[CHECK].rule, severity: CHECKS[CHECK].severity,
        msg: cls + ' is drawn as [' + geom + '], ' + refs.length + ' other render' + (refs.length > 1 ? 's' : '') + ' (' + refs[0].story + ' / ' + refs[0].state + ') as [' + refGeom + ']',
        el: d.el, label: '', where: [theme + '/1440'], crop: null, board: d.board, rect: null, extra: null
      });
    }
  }
  return out;
}

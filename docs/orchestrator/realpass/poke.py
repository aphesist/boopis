"""poke the running harness: python3 -I poke.py <state.json> js '<script>' | shot <png> | click <x> <y>"""
import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from wd import WD
st = json.loads(Path(sys.argv[1]).read_text()); w = WD(st['port']); w.sid = st['sid']
cmd = sys.argv[2]
if cmd == 'js': print(json.dumps(w.js(sys.argv[3]), indent=1)[:8000])
elif cmd == 'probe': print(json.dumps(w.js((Path(__file__).parent / 'probe.js').read_text(), sys.argv[3]), indent=1)[:8000])
elif cmd == 'shot': w.shot(sys.argv[3]); print('ok')
elif cmd == 'click': w.click_at(float(sys.argv[3]), float(sys.argv[4])); print('ok')
elif cmd == 'tap':
    c = w.js("const e=[...document.querySelectorAll(arguments[0])].find(e=>e.getClientRects().length); if(!e) return null; const r=e.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]", sys.argv[3])
    print('at', c)
    if c: w.click_at(*c)
elif cmd == 'state':
    print(json.dumps(w.js("return {fr: !!document.querySelector('.hx-first-run'), setup: [...document.querySelectorAll('[data-setup]')].filter(e=>e.getClientRects().length).map(e=>e.dataset.setup+':'+e.textContent.trim()), first: [...document.querySelectorAll('[data-first],[data-first-careful],[data-launch],[data-ob] [data-value]')].filter(e=>e.getClientRects().length).map(e=>(e.dataset.first||e.dataset.firstCareful||e.dataset.launch||e.dataset.value)+':'+e.textContent.trim().slice(0,30)+(e.getAttribute('aria-checked')==='true'?'*':'')), tab: window.__hx?.state?.tab, ledger: localStorage.getItem('hx.v7.onboarding'), text: document.body.innerText.replace(/\\s+/g,' ').slice(0,500)}"), indent=1))
elif cmd == 'bots':
    print(json.dumps(w.js("return [[...document.querySelectorAll('#hx-view-bots [data-ob]')].map(e=>e.dataset.ob).join(','), document.querySelector('#hx-view-bots .bt-log, #hx-view-bots')?.innerText.replace(/\\s+/g,' ').slice(-700), [...document.querySelectorAll('#hx-view-bots [data-ob] [data-value], #hx-view-bots [data-ob] button')].filter(e=>e.getClientRects().length && !e.closest('[inert]')).map(e=>e.closest('[data-ob]').dataset.ob+':'+(e.dataset.value||e.getAttribute('data-act')||'')+':'+e.textContent.trim().slice(0,30)), localStorage.getItem('hx.v7.onboarding')]"), indent=1))
elif cmd == 'hold':
    c = w.js("const e=[...document.querySelectorAll(arguments[0])].find(e=>e.getClientRects().length); if(!e) return null; const r=e.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]", sys.argv[3])
    print('at', c)
    w.call("POST", w.s("/actions"), {"actions": [{"type": "pointer", "id": "mouse", "parameters": {"pointerType": "mouse"}, "actions": [
        {"type": "pointerMove", "duration": 60, "origin": "viewport", "x": int(c[0]), "y": int(c[1])}, {"type": "pointerDown", "button": 0},
        {"type": "pause", "duration": int(float(sys.argv[4]) * 1000)}, {"type": "pointerUp", "button": 0}]}]}, timeout=90)
    w.call("DELETE", w.s("/actions"))

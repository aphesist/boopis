"""Press to first drawn change, in the shipped app on a finished home: a real pointer press through WebDriver; in the page a capture listener
takes the pointerdown time, a MutationObserver/animation watch the first change after it, and the next two frames its drawing.
    python3 -B latency.py <AppRun> <out> <root> <rounds>      ms: pointerdown -> frame after the first change"""
import json, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from passapp import PassApp
from pass2 import CENTRE
import statistics as st
ARM = """window.__l={}; const L=window.__l; const mo=new MutationObserver(()=>{ if(L.down&&!L.mut){L.mut=performance.now(); requestAnimationFrame(()=>requestAnimationFrame(()=>{L.drawn=performance.now()}));} if(L.click&&!L.cmut){L.cmut=performance.now(); requestAnimationFrame(()=>requestAnimationFrame(()=>{L.cdrawn=performance.now()}));} });
mo.observe(document.documentElement,{subtree:true,childList:true,attributes:true,characterData:true}); L.mo=mo;
addEventListener('pointerdown',e=>{L.down=performance.now(); L.lag=L.down-e.timeStamp;},{capture:true,once:true});
let last=performance.now(); L.max=0; const f=()=>{const n=performance.now(); if(L.down&&n-L.down<1200){L.max=Math.max(L.max,n-last);} last=n; if(!L.stop) requestAnimationFrame(f)}; requestAnimationFrame(f);
addEventListener('click',()=>{L.click=performance.now();},{capture:true,once:true});"""
READ = "const L=window.__l; L.stop=1; L.mo.disconnect(); return {mut:L.mut-L.down, drawn:L.drawn-L.down, afterClick:L.cdrawn-L.click, clickMut:L.cmut-L.click, lag:L.lag, maxFrame:L.max}"
app, out, root, n = sys.argv[1], Path(sys.argv[2]), sys.argv[3], int(sys.argv[4])
a = PassApp(app, out, root=root); a.start(record=False); w = a.wd
try:
    w.call("POST", w.s("/window/rect"), {"width": 1440, "height": 900}); t = time.time()
    while time.time() - t < 60 and not w.js("return !document.querySelector('.hx-first-run') && document.querySelectorAll('#hx-list-bots [data-value]').length>1"): time.sleep(.5)
    time.sleep(8)
    print("buttons", json.dumps(w.js("return [...document.querySelectorAll('button,[role=tab]')].filter(e=>e.getClientRects().length).map(e=>(e.id||'')+'|'+(e.getAttribute('aria-label')||e.innerText||'').slice(0,24)).slice(0,40)")))
    def esc(): w.keys("\ue00c"); time.sleep(.7)
    steps = [("Sessions tab", "#hx-tab-session", None), ("Bots tab", "#hx-tab-bots", None), ("open kai", '#hx-list-bots [data-value="kai"]', None), ("open boopis", '#hx-list-bots [data-value="boopis"]', None),
             ("Settings", "#hx-btn-settings", esc), ("Store", "#hx-btn-store", esc), ("Search", "#hx-btn-search", esc), ("New (+)", "#hx-btn-new", esc), ("sidebar button", "#hx-btn-left", None), ("sidebar back", "#hx-btn-left", None), ("details panel", "#hx-btn-right", None), ("details back", "#hx-btn-right", None)]
    res = {}
    for i in range(n):
        for name, sel, after in steps:
            c = w.js(CENTRE, sel)
            if not c: res.setdefault(name, []).append(None); continue
            w.move_to(c[0], c[1]); time.sleep(.35); w.js(ARM)
            w.call("POST", w.s("/actions"), {"actions": [{"type": "pointer", "id": "mouse", "parameters": {"pointerType": "mouse"}, "actions": [{"type": "pointerDown", "button": 0}, {"type": "pause", "duration": 60}, {"type": "pointerUp", "button": 0}]}]})
            time.sleep(1.3); r = w.js(READ); res.setdefault(name, []).append(r); w.call("DELETE", w.s("/actions"))
            if after: after()
    (out / "latency.json").write_text(json.dumps(res, indent=1))
    for k, v in res.items():
        v = [x for x in v if x and x.get("afterClick") is not None]
        if not v: print(k, "not measured"); continue
        q = lambda f: "%.0f / %.0f / %.0f" % (min(x[f] for x in v), st.median(x[f] for x in v), max(x[f] for x in v))
        print(f"{k:14} n={len(v)} pointerdown->drawn {q('drawn')}  click->drawn {q('afterClick')}  longest frame in 1.2 s {q('maxFrame')}")
finally: a.close()

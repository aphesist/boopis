"""The app at rest, in a held pass: DOM size, then 60 s with nobody touching it: CPU and memory of the host, the web process, the
network process, the engine and hx.   python3 -B rest_probe.py <pass dir> [seconds] [note]"""
import json, os, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from wd import WD
st = json.loads((Path(sys.argv[1]) / "state.json").read_text()); secs = float(sys.argv[2]) if len(sys.argv) > 2 else 60
w = WD(st["port"]); w.sid = st["sid"]; root = st["root"]; HZ = os.sysconf("SC_CLK_TCK")
dom = w.js("""const all=[...document.querySelectorAll('*')]; const c={}; all.forEach(e=>{const k=e.tagName.toLowerCase(); c[k]=(c[k]||0)+1});
 let sh=0; all.forEach(e=>{if(e.shadowRoot) sh+=e.shadowRoot.querySelectorAll('*').length});
 return {nodes:all.length, shadow:sh, canvases:c.canvas||0, svg:c.svg||0, top:Object.entries(c).sort((a,b)=>b[1]-a[1]).slice(0,8), anim:document.getAnimations().filter(a=>a.playState==='running').map(a=>(a.animationName||a.transitionProperty||'waapi')+' on '+(a.effect&&a.effect.target?a.effect.target.tagName+'.'+String(a.effect.target.className).slice(0,40):'')).slice(0,20)}""")
print("dom", json.dumps(dom))
def procs():
    # descend from the boopis whose XDG folder is this run's: by the pids file
    from pids import stat, cmd
    want = {}
    for l in open(Path(__file__).resolve().parent.parent / "pids.jsonl"):
        r = json.loads(l); s = stat(r["pid"])
        if s and s["start"] == r["start"] and s["state"] != "Z": want[r["pid"]] = cmd(r["pid"])
    return want
def use(p):
    s = open(f"/proc/{p}/stat").read(); f = s[s.rindex(")") + 2:].split(); m = {}
    for l in open(f"/proc/{p}/smaps_rollup"):
        a = l.split()
        if a[0] in ("Rss:", "Pss:", "Private_Dirty:"): m[a[0][:-1]] = int(a[1]) // 1024
    return (int(f[11]) + int(f[12])) / HZ, m
ps = procs(); a = {p: use(p) for p in ps}; t = time.time(); w = None; time.sleep(secs); d = time.time() - t
for p, c in ps.items():
    try: b = use(p)
    except Exception: continue
    print(f"{100*(b[0]-a[p][0])/d:6.1f}% cpu  rss {b[1]['Rss']:4d} MB pss {b[1]['Pss']:4d} MB  {c.replace(root,'~')[-110:] if 'boopis' in c or 'python' in c else c[:90]}")

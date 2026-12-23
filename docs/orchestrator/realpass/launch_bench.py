"""Launch timings, in the packaged app under Xvfb.
    python3 -B launch_bench.py <AppRun> <out> cold <N>                 N launches, each on a fresh home, to Hello's "Let's start"
    python3 -B launch_bench.py <AppRun> <out> warm <N> <root>          on a finished home: launch 1 with no engine running ("dead"),
                                                                        then N-1 quit-and-launch-again with the engine left up ("quit")
Per launch, seconds from the boopis process's own kernel start time: window mapped (xdotool), first screen pixels in the window that are not
the first colour (the 30 fps recording is separate), the page's own paint entries, and each change of what the page shows, polled every 0.1 s."""
import json, os, subprocess, sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from passapp import PassApp
from pass2 import SCREEN, CENTRE
import threading
OFF = time.time() - float(open("/proc/uptime").read().split()[0]); HZ = os.sysconf("SC_CLK_TCK")
STATE = """const vis=e=>!!e&&e.getClientRects().length>0; const L=document.querySelector('.hx-first-run[data-fr-launch]'), F=document.querySelector('.hx-first-run');
const s=document.querySelector('[data-setup="start"]'); const a=document.querySelector('#hx-view-bots.is-active,#hx-view-session.is-active');
let top=null; const t=document.querySelector('#hx-tab-bots')||document.querySelector('#hx-tab-sessions'); if(t&&vis(t)){const r=t.getBoundingClientRect(); const h=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2); top=!!h&&(t.contains(h)||h.contains(t))&&!t.closest('[inert]');}
return {launch:!!L&&vis(L), first:!!F&&vis(F), start:vis(s)&&!s.disabled, app:!!a, tab:top, rows:document.querySelectorAll('#hx-list-bots [data-value]').length,
 text:((F||a||document.body).innerText||'').replace(/\\s+/g,' ').trim().slice(0,170), ready:document.readyState}"""
PERF = """const n=performance.getEntriesByType('navigation')[0]||{}; return {origin:performance.timeOrigin, paint:performance.getEntriesByType('paint').map(p=>[p.name,Math.round(p.startTime)]),
 domInteractive:Math.round(n.domInteractive||0), dcl:Math.round(n.domContentLoadedEventEnd||0), load:Math.round(n.loadEventEnd||0), nodes:document.querySelectorAll('*').length,
 res:performance.getEntriesByType('resource').map(r=>[r.name.split('/').pop().slice(0,50),Math.round(r.startTime),Math.round(r.duration)]).slice(0,60)}"""
def find(name, after):
    for d in os.listdir("/proc"):
        if d.isdigit():
            try:
                s = open(f"/proc/{d}/stat").read()
                if f"({name})" in s:
                    st = OFF + int(s[s.rindex(")") + 2:].split()[19]) / HZ
                    if st > after - 0.05: return int(d), st
            except Exception: pass
def one(a, kind, limit=90):
    win = {}
    t_req = time.time(); stopf = []
    disp, _, xauth = a.display.partition(" "); xe = {**os.environ, "DISPLAY": disp, "XAUTHORITY": xauth}
    def watch():
        while not stopf:
            r = subprocess.run(["xdotool", "search", "--onlyvisible", "--class", "boopis"], env=xe, capture_output=True, text=True).stdout.split()
            if r: win["t"] = time.time(); return
            time.sleep(0.03)
    th = threading.Thread(target=watch); th.start()
    a.wd.new_session(a.app, [], timeout=180); t_sess = time.time()
    a.wd.call("POST", a.wd.s("/window/rect"), {"width": 1440, "height": 900})
    pid, t0 = find("boopis", t_req) or (None, t_req)
    tl, last, done, ok = [], None, None, 0
    while time.time() - t0 < limit:
        try: s = a.wd.js(STATE, timeout=30)
        except Exception as e: s = {"err": str(e)[:80]}
        now = round(time.time() - t0, 2)
        if s != last: tl.append([now, s]); last = s
        fin = s.get("start") if kind == "cold" else (s.get("app") and s.get("tab") and not s.get("first") and s.get("rows", 0) > 0)
        if fin and done is None: done = now
        if not fin: done = None
        if done is not None and now - done > 3: break
        time.sleep(0.08)
    p = a.wd.js(PERF); stopf.append(1); th.join()
    o = p.pop("origin") / 1000
    return {"kind": kind, "video_t0": round(t0 - getattr(a, "rec_t0", t0), 2), "driver_overhead": round(t0 - t_req, 2), "window": round(win.get("t", 0) - t0, 2), "page_origin": round(o - t0, 2), "session_ready": round(t_sess - t0, 2),
            "first_paint": [round(o - t0 + x[1] / 1000, 2) for x in p["paint"]], "interactive": done, "perf": p, "timeline": tl, "load": os.getloadavg()[0]}
def main():
    app, out, kind, n = sys.argv[1], Path(sys.argv[2]), sys.argv[3], int(sys.argv[4]); out.mkdir(parents=True, exist_ok=True); res = []
    # PassApp.start() opens a session itself: take that part out, so the launch is timed here
    import passapp; WD = passapp.WD; real = WD.new_session
    def start(a): 
        WD.new_session = lambda *x, **k: None
        try: a.start(record=True)
        finally: WD.new_session = real
        time.sleep(1)
    def say(r): res.append(r); print(json.dumps({k: v for k, v in r.items() if k not in ("perf",)})[:3000], flush=True); (out / "launches.json").write_text(json.dumps(res, indent=1))
    if kind == "cold":
        for i in range(n):
            a = PassApp(app, out / f"cold-{i+1}")
            try: start(a); say(one(a, "cold"))
            finally: a.close()
    else:
        a = PassApp(app, out / "warm", root=sys.argv[5])
        try:
            start(a); say(one(a, "dead"))
            for i in range(n - 1):
                time.sleep(3); a.wd.quit(); time.sleep(4); say(one(a, "quit"))
        finally: a.close()
main()

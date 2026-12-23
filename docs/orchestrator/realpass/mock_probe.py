"""Route A: the UI's mock journey (?firstrun=journey) in real WebKitGTK (MiniBrowser via WebKitWebDriver), to "How careful"."""
import json, os, socket, subprocess, sys, tempfile, time
from pathlib import Path
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
from wd import WD, start_driver, stop

DIST = sys.argv[1] if len(sys.argv) > 1 else '/home/user/hx-wt/w33-repass/apps/desktop/ui/dist-e2e'
OUT = HERE / 'shots' / 'mock'
OUT.mkdir(parents=True, exist_ok=True)
MB = '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser'
PROBE = (HERE / 'probe.js').read_text()

def free():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

hp, dp = free(), free()
srv = subprocess.Popen([sys.executable, '-I', '-m', 'http.server', str(hp), '--bind', '127.0.0.1', '-d', DIST], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
run = tempfile.mkdtemp(prefix='hx-run-'); os.chmod(run, 0o700)
env = {**os.environ, 'XDG_RUNTIME_DIR': run, 'GDK_BACKEND': 'x11', 'WEBKIT_DISABLE_COMPOSITING_MODE': '1', 'LIBGL_ALWAYS_SOFTWARE': '1'}
drv, disp = start_driver(dp, env, HERE / 'mock-driver.log')
w = WD(dp)
log = []
def note(*a):
    s = ' '.join(str(x) for x in a); print(s, flush=True); log.append(s)
def probe(sel):
    return w.js(PROBE, sel)
def centre(sel):
    return w.js("const e=[...document.querySelectorAll(arguments[0])].find(e=>e.getClientRects().length); if(!e) return null; const r=e.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]", sel)
def wait(sel, t=20):
    end = time.time() + t
    while time.time() < end:
        if centre(sel): return True
        time.sleep(0.2)
    return False
try:
    w.new_session(MB, ['--automation', '--geometry=1440x900'])
    w.call('POST', w.s('/window/rect'), {'width': 1440, 'height': 900})
    url = f'http://127.0.0.1:{hp}/index.html?firstrun=journey'
    w.goto(url); w.js('try{localStorage.clear()}catch(e){}'); w.goto(url)
    note('ua', w.js('return navigator.userAgent'))
    note('viewport', w.js('return [innerWidth, innerHeight]'))
    assert wait('.hx-first-run [data-setup="start"]'), 'no hello'
    time.sleep(1.5); w.shot(OUT / '01-hello.png')
    for sel, name, pause in [('.hx-first-run [data-setup="start"]', '02-model', 2.2), ('.hx-first-run [data-setup="use"]', '03-try', 2.5), ('.hx-first-run [data-setup="skip-try"]', '05-folder', 3.5), ('.ss-new__canvas [data-launch="folder"]', '07-careful', 3.0)]:
        if not wait(sel):
            note('MISSING', sel); w.shot(OUT / (name + '-missing.png')); break
        p = probe(sel); note(name, 'before click', json.dumps(p['items'][0] if p['items'] else p)[:600])
        c = centre(sel); w.click_at(*c); time.sleep(pause); w.shot(OUT / (name + '.png'))
    note('careful', json.dumps(probe('.ss-new__canvas [data-first-careful], .ss-new__canvas [role="radio"]'), indent=1)[:6000])
    note('careful-btn', json.dumps(probe('.ss-new__canvas [data-first="careful"]'), indent=1)[:3000])
    # try a real click on the second row
    rows = w.js("return [...document.querySelectorAll('.ss-new__canvas [data-first-careful]')].filter(e=>e.getClientRects().length).map(e=>{const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,e.getAttribute('aria-checked'),e.className]})")
    note('rows', rows)
    if rows:
        w.click_at(rows[0][0], rows[0][1]); time.sleep(0.8)
        note('after click row2', w.js("return [...document.querySelectorAll('.ss-new__canvas [data-first-careful]')].map(e=>[e.getAttribute('data-first-careful'),e.getAttribute('aria-checked'),e.className])"))
        w.shot(OUT / '08-after-row2.png')
finally:
    (OUT / 'log.txt').write_text('\n'.join(log))
    w.quit(); stop(drv); srv.terminate()

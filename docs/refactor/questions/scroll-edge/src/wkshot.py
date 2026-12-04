#!/usr/bin/python3.12
"""The X screen is grabbed, not a WebKit snapshot, so the still is what the engine really drew (or, with --cpu S, its CPU over S s).
Usage under xvfb-run, GDK_SCALE=2: wkshot.py URL SCRIPT.js OUT_PREFIX WIDTH HEIGHT [--cpu S]  ->  OUT_PREFIX.png/.json"""
import json, os, subprocess, sys, time
import gi
gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gtk, GLib, WebKit2  # noqa: E402

url, script, out, w, h = sys.argv[1], open(sys.argv[2], encoding='utf8').read(), sys.argv[3], int(sys.argv[4]), int(sys.argv[5])
cpu_s = float(sys.argv[sys.argv.index('--cpu') + 1]) if '--cpu' in sys.argv else 0
ucm = WebKit2.UserContentManager()
ucm.register_script_message_handler('pe')
view = WebKit2.WebView(web_context=WebKit2.WebContext.new_ephemeral(), user_content_manager=ucm)
win = Gtk.Window()
win.set_default_size(w, h)
win.add(view)
win.show_all()
res = {}


def ticks_of_children():
    """utime+stime (clock ticks) of every process under this one: the web process and its helpers"""
    me, total = os.getpid(), 0
    kids = {}
    for p in os.listdir('/proc'):
        if p.isdigit():
            try:
                st = open('/proc/%s/stat' % p).read().rsplit(')', 1)[1].split()
                kids.setdefault(int(st[1]), []).append((int(p), int(st[11]) + int(st[12])))
            except OSError:
                pass
    todo = [me]
    while todo:
        for pid, t in kids.get(todo.pop(), []):
            total += t
            todo.append(pid)
    return total


def done_cpu(t0, c0):
    dt = time.monotonic() - t0
    res['cpuPct'] = round(100 * (ticks_of_children() - c0) / os.sysconf('SC_CLK_TCK') / dt, 2)
    res['cpuSeconds'] = round(dt, 1)
    finish()
    return False


def finish():
    open(out + '.json', 'w').write(json.dumps(res))
    Gtk.main_quit()


def grab():
    f = view.get_scale_factor()
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'x11grab', '-video_size', '%dx%d' % (w * f, h * f), '-i', os.environ['DISPLAY'] + '+0,0',
                    '-frames:v', '1', out + '.png'], check=True)
    finish()
    return False


def on_msg(_u, jsr):
    m = json.loads(jsr.get_js_value().to_string())
    if m.get('ready'):
        if not res:
            res['pending'] = True
            view.evaluate_javascript('(async () => { try { const r = await (async () => {' + script + '})(); window.webkit.messageHandlers.pe.postMessage(JSON.stringify({ r })); }'
                                     ' catch (e) { window.webkit.messageHandlers.pe.postMessage(JSON.stringify({ err: String(e && e.stack || e) })); } })()', -1, None, None, None, None, None)
        return
    res.pop('pending', None)
    res.update(m)
    if cpu_s:
        GLib.timeout_add(1500, lambda: (GLib.timeout_add(int(cpu_s * 1000), done_cpu, time.monotonic(), ticks_of_children()), False)[1])
    else:
        GLib.timeout_add(1200, grab)


ucm.connect('script-message-received::pe', on_msg)


def poll():
    if 'r' in res or 'err' in res or res.get('pending'):
        return False
    view.evaluate_javascript("(() => { const ok = window.__hx && document.querySelector('#hx-dock .k7-dock__row') && !document.getElementById('hx-app').classList.contains('is-booting');"
                             " if (ok) window.webkit.messageHandlers.pe.postMessage(JSON.stringify({ ready: true })); })()", -1, None, None, None, None, None)
    return True


view.connect('load-changed', lambda _v, ev: ev == WebKit2.LoadEvent.FINISHED and GLib.timeout_add(500, poll))
view.load_uri(url)
GLib.timeout_add_seconds(120, lambda: (res.setdefault('err', 'timeout'), finish()))
Gtk.main()

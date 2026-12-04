#!/usr/bin/python3.12
"""Load a page in a WebKitGTK webview and grab the X screen once (ffmpeg x11grab) after a wait: what the engine really drew.
Run under xvfb-run with GDK_SCALE=2. Usage: shot.py URL OUT.png WIDTH HEIGHT [WAIT_MS] [JS]"""
import os, subprocess, sys
import gi
gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gtk, GLib, WebKit2  # noqa: E402

url, out, w, h = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
wait = int(sys.argv[5]) if len(sys.argv) > 5 else 1500
js = sys.argv[6] if len(sys.argv) > 6 else ''
view = WebKit2.WebView(web_context=WebKit2.WebContext.new_ephemeral())
win = Gtk.Window()
win.set_default_size(w, h)
win.add(view)
win.show_all()


def grab():
    f = view.get_scale_factor()
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'x11grab', '-video_size', '%dx%d' % (w * f, h * f), '-i', os.environ['DISPLAY'] + '+0,0',
                    '-frames:v', '1', out], check=True)
    Gtk.main_quit()
    return False


def loaded(_v, ev):
    if ev == WebKit2.LoadEvent.FINISHED:
        if js:
            view.evaluate_javascript(js, -1, None, None, None, None, None)
        GLib.timeout_add(wait, grab)


view.connect('load-changed', loaded)
view.load_uri(url)
GLib.timeout_add_seconds(60, Gtk.main_quit)
Gtk.main()

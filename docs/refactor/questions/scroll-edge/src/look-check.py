#!/usr/bin/python3.12
"""Under Xvfb: look-check.py PAGE_URL -> one JSON line: what the check says, and whether the engine really blurred the stripes
(read from the X screen, so it is what was drawn). Run once per renderer switch (WEBKIT_DISABLE_DMABUF_RENDERER=1 and so on)."""
import json, os, subprocess, sys
import gi
gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gtk, GLib, WebKit2  # noqa: E402

ucm = WebKit2.UserContentManager()
ucm.register_script_message_handler('pe')
view = WebKit2.WebView(web_context=WebKit2.WebContext.new_ephemeral(), user_content_manager=ucm)
win = Gtk.Window()
win.set_default_size(200, 80)
win.set_decorated(False)
win.move(0, 0)
win.add(view)
win.show_all()


def on_msg(_u, r):
    res = json.loads(r.get_js_value().to_string())
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'x11grab', '-video_size', '80x20', '-i', os.environ['DISPLAY'] + '+0,0',
                          '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], check=True, capture_output=True).stdout
    row = raw[80 * 8 + 8:80 * 8 + 40]
    res['drawn'] = 'blur' if max(row) - min(row) < 128 else 'nothing'
    print(json.dumps(res))
    Gtk.main_quit()


def loaded(_v, ev):
    if ev == WebKit2.LoadEvent.FINISHED:
        GLib.timeout_add(500, lambda: (view.evaluate_javascript('window.webkit.messageHandlers.pe.postMessage(JSON.stringify(lookCheck()))',
                                                                -1, None, None, None, None, None), False)[1])


ucm.connect('script-message-received::pe', on_msg)
view.connect('load-changed', loaded)
view.load_uri(sys.argv[1])
GLib.timeout_add(20000, Gtk.main_quit)
Gtk.main()

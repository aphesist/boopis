#!/usr/bin/python3.12
"""Loads perf.html in WebKitGTK (the engine Tauri uses on Linux) and prints its one JSON result. Run under xvfb-run with
GDK_SCALE=2 and, for the owner's path, WEBKIT_DISABLE_DMABUF_RENDERER=1 (perf.mjs does). Modelled on apps/desktop/ui/tests/perf/webkit-runner.py,
which waits for the app's own boot and so cannot load a bare page."""
import json, sys
import gi
gi.require_version('Gtk', '3.0')
gi.require_version('WebKit2', '4.1')
from gi.repository import Gtk, GLib, WebKit2  # noqa: E402

url, out = sys.argv[1], sys.argv[2]
shot = sys.argv[3] if len(sys.argv) > 3 else None   # optional: a PNG of the view once the run is over (to check how the ring draws)
ucm = WebKit2.UserContentManager()
ucm.register_script_message_handler('perf')
view = WebKit2.WebView(web_context=WebKit2.WebContext.new_ephemeral(), user_content_manager=ucm)
win = Gtk.Window(); win.set_default_size(1400, 900); win.add(view); win.show_all()
res = {'engine': 'webkitgtk %d.%d.%d' % (WebKit2.get_major_version(), WebKit2.get_minor_version(), WebKit2.get_micro_version())}

def done(_u, jsr):
    res.update(json.loads(jsr.get_js_value().to_string()))
    open(out, 'w').write(json.dumps(res))
    if not shot:
        Gtk.main_quit(); return

    def grab():
        # the X display's root window (WebKit's own snapshot never returns on the CPU path under Xvfb)
        import subprocess
        subprocess.run(['import', '-window', 'root', shot], check=False)
        Gtk.main_quit()
        return False
    GLib.timeout_add(500, grab)

ucm.connect('script-message-received::perf', done)
GLib.timeout_add_seconds(90, lambda: (res.update(error='timeout'), open(out, 'w').write(json.dumps(res)), Gtk.main_quit()))
view.load_uri(url)
Gtk.main()

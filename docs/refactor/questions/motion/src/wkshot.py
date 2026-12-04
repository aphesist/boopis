# Loads a page in WebKitGTK (CPU path), waits for its one message, then grabs the X root window as PNG and prints the message.
import json, sys, subprocess, gi
gi.require_version('Gtk', '3.0'); gi.require_version('WebKit2', '4.1')
from gi.repository import Gtk, GLib, WebKit2
url, shot = sys.argv[1], sys.argv[2]
ucm = WebKit2.UserContentManager(); ucm.register_script_message_handler('perf')
view = WebKit2.WebView(web_context=WebKit2.WebContext.new_ephemeral(), user_content_manager=ucm)
win = Gtk.Window(); win.set_default_size(700, 400); win.move(0, 0); win.add(view); win.show_all()
def done(_u, jsr):
    print(jsr.get_js_value().to_string(), flush=True)
    def grab():
        subprocess.run(['import', '-window', 'root', shot], check=False); Gtk.main_quit(); return False
    GLib.timeout_add(700, grab)
ucm.connect('script-message-received::perf', done)
GLib.timeout_add_seconds(60, lambda: (print('timeout'), Gtk.main_quit()))
view.load_uri(url); Gtk.main()

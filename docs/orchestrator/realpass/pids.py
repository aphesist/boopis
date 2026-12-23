"""Every pid started here, recorded in a file with its start time, and the only way processes are stopped.
A tracker thread records the descendants of the recorded pids, and processes whose command line names this run's own root folder
(the engine daemon leaves the tree), as they appear. Only recorded (pid, start time) pairs > 1 are ever signalled."""
import json, os, signal, threading, time
from pathlib import Path
FILE = Path(__file__).resolve().parent.parent / "pids.jsonl"

def stat(pid):
    try:
        s = Path(f"/proc/{pid}/stat").read_text(); f = s[s.rindex(")") + 2:].split()
        return {"ppid": int(f[1]), "state": f[0], "start": int(f[19])}
    except Exception: return None

def cmd(pid):
    try: return Path(f"/proc/{pid}/cmdline").read_bytes().replace(b"\0", b" ").decode(errors="replace").strip()
    except Exception: return ""

class Tracker:
    def __init__(self, root):
        self.root, self.seen, self.on = str(root), {}, True
        self.t = threading.Thread(target=self.loop, daemon=True); self.t.start()
    def add(self, pid, why="started"):
        st = stat(pid)
        if not st or pid <= 1 or pid == os.getpid() or (pid, st["start"]) in self.seen: return
        c = cmd(pid)[:200]; self.seen[(pid, st["start"])] = c
        with FILE.open("a") as f: f.write(json.dumps({"pid": pid, "start": st["start"], "why": why, "cmd": c, "at": time.time()}) + "\n")
    def scan(self):
        ps = {int(d): stat(int(d)) for d in os.listdir("/proc") if d.isdigit()}
        ps = {p: s for p, s in ps.items() if s}
        mine = {p for (p, st) in self.seen if p in ps and ps[p]["start"] == st}
        grew = True
        while grew:
            new = {p for p, s in ps.items() if s["ppid"] in mine and p not in mine}
            grew = bool(new); mine |= new
            for p in new: self.add(p, "child")
        for p in ps:
            if p > 1 and p not in mine and p != os.getpid() and p != os.getppid() and self.root in cmd(p): self.add(p, "root in cmdline")
    def loop(self):
        while self.on:
            try: self.scan()
            except Exception: pass
            time.sleep(0.3)
    def alive(self):
        return [p for (p, st) in self.seen if (s := stat(p)) and s["start"] == st and s["state"] != "Z"]
    def stop_all(self):
        for sig, n in ((signal.SIGTERM, 24), (signal.SIGKILL, 10)):
            for _ in range(n):
                self.scan(); a = self.alive()
                if not a: break
                if _ in (0, 8):
                    for p in a:
                        assert p > 1
                        try: os.kill(p, sig)
                        except ProcessLookupError: pass
                time.sleep(0.25)
        self.on = False
        return self.alive()

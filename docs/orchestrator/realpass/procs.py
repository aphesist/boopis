"""Every process of one run (root folder in its command line, or a child of one), begin and end at 0.1 s, its CPU seconds and argv.
    python3 -B procs.py <root> <out.jsonl>       (stops when <out.jsonl>.stop appears)
argv only, never an environment. `epoch` = the kernel's start time."""
import json, os, sys, time
from pathlib import Path
root, out = sys.argv[1], Path(sys.argv[2])
HZ = os.sysconf("SC_CLK_TCK"); BOOT = float(next(l.split()[1] for l in open("/proc/stat") if l.startswith("btime")))
import re
off = time.time() - float(open("/proc/uptime").read().split()[0])
live, me = {}, os.getpid()
def rd(p):
    try:
        s = open(f"/proc/{p}/stat").read(); f = s[s.rindex(")") + 2:].split()
        return int(f[1]), int(f[19]), (int(f[11]) + int(f[12])) / HZ
    except Exception: return None
def argv(p):
    try: return [a for a in open(f"/proc/{p}/cmdline", "rb").read().decode(errors="replace").split("\0") if a]
    except Exception: return []
with out.open("w") as f:
    while not Path(str(out) + ".stop").exists():
        now = time.time(); seen = set()
        for d in os.listdir("/proc"):
            if not d.isdigit() or int(d) == me: continue
            p = int(d); s = rd(p)
            if not s: continue
            k = (p, s[1])
            if k in live:
                live[k]["cpu"] = s[2]; seen.add(k)
                if live[k]["n"] < 8: live[k]["n"] += 1; a = argv(p); live[k]["argv"] = a or live[k]["argv"]
                continue
            a = argv(p)
            if any(root in x for x in a) or any(q == s[0] for q, _ in live):
                live[k] = {"pid": p, "ppid": s[0], "epoch": off + s[1] / HZ, "cpu": s[2], "argv": a, "n": 0}; seen.add(k)
        for k in [k for k in live if k not in seen]:
            r = live.pop(k); r["end"] = now; r["argv"] = [x[-200:] if len(x) > 200 else x for x in r["argv"]]; f.write(json.dumps(r) + "\n"); f.flush()
        time.sleep(0.1)
    for r in live.values(): r["end"] = None; r["argv"] = [x[-200:] for x in r["argv"]]; f.write(json.dumps(r) + "\n")

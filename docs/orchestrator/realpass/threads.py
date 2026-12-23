"""CPU per thread of the given pids over N seconds: python3 -B threads.py N pid..."""
import os, sys, time
HZ = os.sysconf("SC_CLK_TCK")
def snap(p):
    o = {}
    for t in os.listdir(f"/proc/{p}/task"):
        try: s = open(f"/proc/{p}/task/{t}/stat").read()
        except Exception: continue
        f = s[s.rindex(")") + 2:].split(); o[t] = (s[s.index("(") + 1:s.rindex(")")], (int(f[11]) + int(f[12])) / HZ, int(open(f"/proc/{p}/task/{t}/status").read().split("voluntary_ctxt_switches:")[1].split()[0]))
    return o
n = float(sys.argv[1]); a = {p: snap(p) for p in sys.argv[2:]}; time.sleep(n)
for p in a:
    b = snap(p); print(p, open(f"/proc/{p}/comm").read().strip())
    for t, (nm, c, v) in sorted(b.items(), key=lambda x: -(x[1][1] - a[p].get(x[0], (0, 0, 0))[1]))[:8]:
        q = a[p].get(t, (nm, 0, 0)); print(f"   {100*(c-q[1])/n:5.1f}%  {(v-q[2])/n:7.0f} wakes/s  {nm}")

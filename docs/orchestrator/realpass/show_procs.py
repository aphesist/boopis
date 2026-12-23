"""Engine command runs by time: python3 -I show_procs.py procs.jsonl t0epoch from to"""
import json,sys,re
rows=[json.loads(l) for l in open(sys.argv[1])]; t0=float(sys.argv[2]); a,b=float(sys.argv[3]),float(sys.argv[4])
rows.sort(key=lambda r:r['epoch'])
for r in rows:
    s=r['epoch']-t0
    if not a<=s<=b: continue
    v=[re.sub(r'\S*/(h/\w+)/','~/',x) for x in r['argv']]
    v=[re.sub(r'~/d/dev.aphesist.boopis/runtime/[^/]+/','RT/',x) for x in v]
    j=' '.join(v)
    if '-c' in v: j=v[0].split('/')[-1]+' -c ... '+' '.join(v[v.index('-c')+2:])
    print(f"{s:7.2f} {((r['end'] or 0)-t0-s) if r['end'] else -1:6.2f}s cpu {r['cpu']:5.2f} {r['pid']}<{r['ppid']} {j[:210]}")

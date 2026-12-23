import json,sys
D=sys.argv[1]
for e,d in (('webkit-cpu','journeys-webkit'),('chromium','journeys-chromium')):
    j=json.load(open(f'{D}/{d}/journeys-{e}.json'))['variants']['baseline']
    print(f'\n{e}\n|j|what|frames|p50|p95|p99|max|fps|% over 16.7|script ms/frame|busy ms/frame|longest task|worst snap|\n|'+'---|'*13)
    for k,v in j.items():
        t=v['timing']; p=v.get('probe') or {}; g=(v.get('sample') or {}).get('g2') or {}; q=t.get
        if 'p99' not in t: print(k,json.dumps(t)[:900]); continue
        print('|'+'|'.join(str(x) for x in (k,q('label','')[:75],q('frames'),q('p50'),q('p95'),q('p99'),q('max'),q('fps'),q('pctOver'),q('scriptMsPerFrame'),p.get('busyMsPerFrame') or q('taskMsPerFrame'),p.get('longMax') or (q('long') or {}).get('max'),str(g.get('worstSnap'))[:60]))+'|')
    r=j['j15'].get('rest'); print('REST',json.dumps(r)[:2500])

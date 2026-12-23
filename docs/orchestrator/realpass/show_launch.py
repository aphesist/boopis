import json,sys
for r in json.load(open(sys.argv[1])):
    print(r['kind'],{k:r[k] for k in ('video_t0','window','page_origin','first_paint','interactive','load')},r['perf']['nodes'])
    for t,s in r['timeline']: print('   ',t,'launch' if s.get('launch') else '', 'app' if s.get('app') else '',s.get('tab'),s.get('rows'),s.get('text','')[:90])

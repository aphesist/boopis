import json,sys,re,pathlib
d=pathlib.Path(sys.argv[1]); ev=[json.loads(l) for l in (d/"events.jsonl").read_text().splitlines()]
b=[e['s'] for e in ev if e['kind']=='build']
w={}
for e in ev:
    if e['kind']=='wait' and e.get('label','').startswith(("Hello's wait","the model wait","the team plan")): w[e['label'][:5]]=e.get('s')
rp=re.findall(r"## Problems.*?\n(.*?)\n\n## Notes", (d/"report.md").read_text(), re.S) if (d/"report.md").exists() else ["(no report)"]
probs=[l for l in (rp[0].splitlines() if rp else []) if l.startswith('- ') or l.startswith('(')]
k={}
for e in ev:
    if e['kind']=='built-sidebar': k.setdefault('kai',[]).append(e['after_s'] if any(r!='boopis' for r in e['rows']) else -e['after_s'])
    if e['kind']=='failed-card-sidebar': k.setdefault('failrows',[]).append(e['rows'])
    if e['kind']=='relaunch-thread': k['rt']=(e.get('live'),e.get('left_to_scroll'))
    if e['kind']=='linger': k['linger']=e['said']
    if e['kind']=='pickup-page': k['pickup']=e['text'][:40]
    if e['kind']=='new-first': k['new']=(e['first'],e['s'])
    if e['kind'] in('done-receipt','relaunch-receipt'): k[e['kind']]=((e.get('row') or {}).get('key'),(e.get('receipt') or {}).get('undo'))
    if e['kind']=='change-it-did': k['chg']=e['composer']
    if e['kind']=='question-at-goals': k['qg']=e['ok']
    if e['kind']=='build-in-view': k['inview']=(e['view'] or {}).get('in_view'); k['folded']=(e.get('folded') or '')[-45:]
print("build",b,"waits",w,k); [print("    ",p[:260]) for p in probs]

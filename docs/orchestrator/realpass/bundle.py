import sys,gzip,json,re
from pathlib import Path
d=Path(sys.argv[1]); fs=[f for f in d.rglob('*') if f.is_file()]; by={}
for f in fs:
    k=f.suffix; a=by.setdefault(k,[0,0,0]); a[0]+=1; a[1]+=f.stat().st_size; a[2]+=len(gzip.compress(f.read_bytes(),6))
for k,v in sorted(by.items(),key=lambda x:-x[1][1]): print(f"{k:8} files {v[0]:4} {v[1]/1024:9.1f} KB gzip {v[2]/1024:8.1f} KB")
print('largest'); [print(f"  {f.stat().st_size/1024:8.1f} KB {f.relative_to(d)}") for f in sorted((f for f in fs if f.suffix!='.map'),key=lambda f:-f.stat().st_size)[:16]]
h=(d/'index.html').read_text(); pre=re.findall(r'(?:src|href)="/?([^"]+\.(?:js|css|woff2))"',h); print('index.html asks at once for',len(pre),'files,',sum((d/p.lstrip("./")).stat().st_size for p in pre)//1024,'KB'); print([ (p.split('/')[-1],(d/p.lstrip("./")).stat().st_size//1024) for p in pre][:70])
# modules: source bytes by the source maps' generated columns

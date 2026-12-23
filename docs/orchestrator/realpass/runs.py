"""Movement in a stretch of a 30 fps pass: for each run of changing frames, how many frames it lasts and how much of the whole change its biggest
frame carries (1.00 = a one-frame cut).  runs.py video start dur"""
import subprocess,sys,tempfile
from pathlib import Path
from PIL import Image,ImageChops
v,s,d=sys.argv[1],float(sys.argv[2]),float(sys.argv[3])
with tempfile.TemporaryDirectory() as t:
    subprocess.run(["ffmpeg","-nostdin","-loglevel","error","-ss",str(s),"-i",v,"-t",str(d),"-vf","fps=30,crop=1140:840:300:60,scale=570:-1,format=gray",f"{t}/f%04d.png"],check=True)
    im=[Image.open(f).copy() for f in sorted(Path(t).glob("*.png"))]
c=[0]+[sum(i*n for i,n in enumerate(ImageChops.difference(a,b).histogram()) if i>6)/(a.width*a.height) for a,b in zip(im,im[1:])]
print(' '.join(f"{x:.2f}" for x in c)); 

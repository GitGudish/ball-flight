"""Finds surveys whose heights are in feet, by comparing with a public height map in metres."""
import pickle,glob,json,math,io,collections,urllib.request,concurrent.futures as cf,numpy as np
from PIL import Image
G=json.load(open('greens.json'));by=collections.defaultdict(list)
for f in glob.glob('out/*.pkl'):
    for i,(n,g) in pickle.load(open(f,'rb'))[0].items():
        if g['fill']>.5:by[n].append((*g['at'],g['z']))
Z=12
import requests,threading
T=threading.local()
def ref(p):
    if not hasattr(T,'s'):T.s=requests.Session()
    n=2**Z;x=(p[1]+180)/360*n;y=(1-math.asinh(math.tan(math.radians(p[0])))/math.pi)/2*n
    for a in range(4):
        try:im=np.asarray(Image.open(io.BytesIO(T.s.get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{int(x)}/{int(y)}.png',timeout=20).content)).convert('RGB')).astype(float);break
        except Exception:
            if a==3:return None
    r,g,b=im[int(y%1*256),int(x%1*256)];return r*256+g+b/256-32768
out={}
by={n:l[::max(1,len(l)//6)][:6] for n,l in by.items()}
with cf.ThreadPoolExecutor(40) as p:
    flat=[a for l in by.values() for a in l];R=dict(zip(flat,p.map(ref,flat)))
    for n,l in by.items():
        h=[(a[2],R[a]) for a in l if R[a] is not None]
        if not h:continue
        z,r=np.array(h).T;m=np.median(np.abs(z-r));f=np.median(np.abs(z*.3048-r));out[n]='ft' if f<m and m>15 and len(h)>=3 else 'm'
        if out[n]=='ft' or min(m,f)>15 or (f<m and m>3):print(n,len(h),'as metres off by %.1f, as feet off by %.1f'%(m,f),out[n])
json.dump(out,open('units.json','w'));print(collections.Counter(out.values()))

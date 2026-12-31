"""Every mapped golf green and course in the area, from Overture Maps, to golf.json."""
import re,json,time,sys,urllib.request
# range-read parquet footers over HTTPS, keep row groups whose bbox stats touch the course
import json,io,urllib.request,time,pyarrow.parquet as pq,shapely
from concurrent.futures import ThreadPoolExecutor
B='https://overturemaps-us-west-2.s3.amazonaws.com/';W,S,E,N=-179.5,17.5,-65,71.5  # the area wanted
class F(io.RawIOBase):
    def __init__(s,k,n): s.k,s.n,s.p,s.c=k,n,0,None
    def readable(s):return True
    def seekable(s):return True
    def tell(s):return s.p
    def seek(s,o,w=0): s.p=o if w==0 else s.p+o if w==1 else s.n+o; return s.p
    def get(s,a,b):
        for i in range(3):
            try:return urllib.request.urlopen(urllib.request.Request(B+urllib.request.quote(s.k),headers={'Range':f'bytes={a}-{b-1}'}),timeout=30).read()
            except Exception as e:
                if i==2:raise
    def read(s,m=-1):
        if m<0:m=s.n-s.p
        a,b=s.p,min(s.n,s.p+m)
        if not s.c or a<s.c[0] or b>s.c[0]+len(s.c[1]):
            lo=a if b-a>2_000_000 or a<s.n-3_000_000 else max(0,s.n-3_000_000);hi=b if lo==a else s.n
            s.c=(lo,s.get(lo,hi))
        d=s.c[1][a-s.c[0]:b-s.c[0]];s.p=b;return d
    def readinto(s,buf): d=s.read(len(buf));buf[:len(d)]=d;return len(d)

t=time.time();K=[];tok=''
import urllib.parse,html
while True:
    u=B+'?list-type=2&prefix='+urllib.parse.quote('release/2026-12-16.0/theme=base/type=land_use/')+(('&continuation-token='+urllib.parse.quote(tok,safe='')) if tok else '')
    x=urllib.request.urlopen(u,timeout=30).read().decode();K+=[(a,int(b)) for a,b in re.findall(r'<Key>([^<]+)</Key>.*?<Size>(\d+)</Size>',x)]
    m=re.search('<NextContinuationToken>([^<]+)',x)
    if not m:break
    tok=html.unescape(m[1])
print('files',len(K),flush=True)
def groups(kn):
    f=pq.ParquetFile(F(*kn));m=f.metadata;hit=[]
    for i in range(m.num_row_groups):
        g=m.row_group(i);st={g.column(j).path_in_schema:g.column(j).statistics for j in range(g.num_columns) if g.column(j).path_in_schema.startswith('bbox.')}
        if st['bbox.xmin'].min<=E and st['bbox.xmax'].max>=W and st['bbox.ymin'].min<=N and st['bbox.ymax'].max>=S: hit.append((kn,i))
    return hit
def rows(a):
    kn,i=a;f=pq.ParquetFile(F(*kn));out=[]
    if 'golf' not in set(f.read_row_group(i,columns=['subtype']).column(0).to_pylist()):return out
    for x in f.read_row_group(i,columns=['geometry','bbox','subtype','class','names','source_tags']).to_pylist():
        b=x['bbox']
        if x['subtype']=='golf' and x['class'] in('green','golf_course') and b['xmin']<=E and b['xmax']>=W and b['ymin']<=N and b['ymax']>=S:
            out.append(dict(cls=x['class'],name=(x['names'] or {}).get('primary'),tags=dict(x['source_tags'] or []),geom=json.loads(shapely.to_geojson(shapely.from_wkb(x['geometry'])))))
    return out
with ThreadPoolExecutor(8) as e:
    H=[h for l in e.map(groups,K) for h in l];print('row groups',len(H),round(time.time()-t),flush=True)
    A=[r for l in e.map(rows,H) for r in l]
json.dump(A,open('golf.json','w'));from collections import Counter
print(len(A),Counter(r['cls'] for r in A),round(time.time()-t),'s')

"""Step 4, optional: slopes from a newer 1 m height map.

    python3 greens4_heights.py CA_SanDiegoCo_D24 all sd.dem"""
import os
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_MAX_RETRY='5',GDAL_HTTP_RETRY_DELAY='1',CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',OPENBLAS_NUM_THREADS='1')
import rasterio,re,pickle,sys
from rasterio.warp import transform
from rasterio.windows import Window
from work import *
def tiles(proj):
    t=[];tok=''
    x=urllib.request.urlopen(f'https://prd-tnm.s3.amazonaws.com/?list-type=2&prefix=StagedProducts/Elevation/1m/Projects/{proj}/TIFF/',timeout=30).read().decode()
    return {(int(z),int(a),int(b)):k for k,z,a,b in re.findall(r'<Key>([^<]+_1M_(\d+)_x(\d+)y(\d+)_[^<]+\.tif)</Key>',x)}
def points(src,ring):
    la,ln=[p[0] for p in ring],[p[1] for p in ring];xs,ys=transform('EPSG:4326',src.crs,ln,la)
    r0,c0=src.index(min(xs)-3,max(ys)+3);r1,c1=src.index(max(xs)+3,min(ys)-3)
    if r0<0 or c0<0 or r1>=src.height or c1>=src.width:return None
    z=src.read(1,window=Window(c0,r0,c1-c0+1,r1-r0+1)).astype(float);R_,C=np.mgrid[r0:r1+1,c0:c1+1]
    X=src.transform.c+(C+.5)*src.transform.a;Y=src.transform.f+(R_+.5)*src.transform.e;ok=(z>-500)&(z<5000);x,y=X[ok],Y[ok]
    if not len(x):return None
    a,b=transform(src.crs,'EPSG:4326',list(x),list(y));return np.array([(*merc(q,p),h) for p,q,h in zip(a,b,z[ok])])
def run(a):
    key,ids=a;out={}
    try:
        with rasterio.open('/vsicurl/https://prd-tnm.s3.amazonaws.com/'+key) as src:
            for i in ids:
                p=points(src,G[i]['ring'])
                if p is not None:out[i]=green(G[i]['ring'],p)
    except Exception as e:print('ERR',key,repr(e)[:150],flush=True)
    return out
def plan(proj,ids):
    T=tiles(proj);J={}
    for i in ids:
        r=G[i]['ring'];la=sum(p[0] for p in r)/len(r);ln=sum(p[1] for p in r)/len(r);zone=11 if ln>-120 else 10
        (x,),(y,)=transform('EPSG:4326',f'EPSG:{26900+zone}',[ln],[la]);k=(zone,int(x//10000),int(y//10000)+1)
        if k in T:J.setdefault(T[k],[]).append(i)
    return J
if __name__=='__main__':
    from multiprocessing import Pool
    proj,sel,outf=sys.argv[1:4]
    ids=[i for i,g in enumerate(G) if g['m2']>=60 and (sel=='all' or any(sel in s for s in g['surveys']))]
    if len(sys.argv)>4:ids=ids[::int(sys.argv[4])]
    J=plan(proj,ids);print(proj,len(ids),'candidates',sum(map(len,J.values())),'in',len(J),'tiles',flush=True);t=time.time();O={}
    with Pool(3) as p:
        for o in p.imap_unordered(run,[(k,l[j:j+40]) for k,l in J.items() for j in range(0,len(l),40)]):O.update(o)
    pickle.dump(O,open(outf,'wb'));print('done',len(O),round(time.time()-t),'s',flush=True)

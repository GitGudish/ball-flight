"""Shared: reads survey points and fits the slope of a green (the plane within 2.5 m of each point)."""
import json,sys,math,re,io,os,time,hashlib,urllib.request,concurrent.futures as cf,numpy as np,laspy
R,M=6378137.0,6371008.8*math.pi/180
BU='https://s3-us-west-2.amazonaws.com/usgs-lidar-public/'
def get(p,tries=5):
    for a in range(tries):
        try:return urllib.request.urlopen(BU+p,timeout=40).read()
        except Exception as e:
            if a==tries-1 or getattr(e,'code',0) in(403,404):raise
            time.sleep(.5*2**a)
def cached(p):
    f='hier/'+hashlib.md5(p.encode()).hexdigest()
    if os.path.exists(f):
        try:return json.load(open(f))
        except ValueError:pass
    d=get(p);t=f+str(os.getpid())+str(time.time());open(t,'wb').write(d);os.replace(t,f);return json.loads(d)
def merc(a,b):return R*math.radians(b),R*math.log(math.tan(math.pi/4+math.radians(a)/2))
def inside(x,y,g):
    c=np.zeros(len(x),bool)
    for a,b in zip(g,np.roll(g,1,0)):c^=((a[1]>y)!=(b[1]>y))&(x<(b[0]-a[0])*(y-a[1])/((b[1]-a[1])or 1e-9)+a[0])
    return c
def fetch(name,rings,pool):
    e=cached(name+'/ept.json')
    if e['dataType']!='laszip' or str(e['srs'].get('horizontal'))!='3857':raise RuntimeError('format '+str(e['srs'].get('horizontal'))+e['dataType'])
    b=e['bounds'];size=b[3]-b[0];bx=np.array([(*(r.min(0)-3),*(r.max(0)+3)) for r in rings])
    def want(k):
        d,x,y,_=map(int,k.split('-'));s=size/2**d;x0=b[0]+x*s;y0=b[1]+y*s
        return bool(((x0<bx[:,2])&(x0+s>bx[:,0])&(y0<bx[:,3])&(y0+s>bx[:,1])).any())
    nodes,todo=set(),['0-0-0-0']
    while todo:
        pages=list(pool.map(lambda k:cached(f'{name}/ept-hierarchy/{k}.json'),todo));todo=[]
        for h in pages:
            for k,n in h.items():
                if want(k):
                    if n==-1:todo.append(k)
                    elif n>0:nodes.add(k)
    def pts(k):
        l=laspy.read(io.BytesIO(get(f'{name}/ept-data/{k}.laz')));m=np.array(l.classification)==2
        p=np.c_[np.array(l.x)[m],np.array(l.y)[m],np.array(l.z)[m]];k=np.zeros(len(p),bool)
        for q in bx:k|=(p[:,0]>q[0])&(p[:,0]<q[2])&(p[:,1]>q[1])&(p[:,1]<q[3])
        return p[k]
    L=list(pool.map(pts,sorted(nodes)));return (np.vstack(L) if L else np.zeros((0,3))),e
def fit(x,y,z):
    A=np.c_[x,y,np.ones(len(x))];k=np.ones(len(x),bool)
    for _ in range(4):
        c=np.linalg.lstsq(A[k],z[k],rcond=None)[0];r=np.abs(z-A@c);k=r<3*max(.01,1.48*np.median(r[k]))
    return c[0],c[1],float(r[k].std() if 0 else np.sqrt((r[k]**2).mean()))
def green(ll,P):
    """ll: outline [[lat,lng]]; P: mercator points."""
    g=np.array(ll);o=g.mean(0);k=M*math.cos(math.radians(o[0]));ring=np.c_[(g[:,1]-o[1])*k,(g[:,0]-o[0])*M]
    mr=np.array([merc(*p) for p in ll]);a,b=mr.min(0)-1,mr.max(0)+1
    Q=P[(P[:,0]>a[0])&(P[:,0]<b[0])&(P[:,1]>a[1])&(P[:,1]<b[1])]
    lat=np.degrees(2*np.arctan(np.exp(Q[:,1]/R))-math.pi/2);lng=np.degrees(Q[:,0]/R);x,y=(lng-o[1])*k,(lat-o[0])*M
    on=inside(x,y,ring);x,y,z=x[on],y[on],Q[on,2]
    area=abs(np.dot(ring[:,0],np.roll(ring[:,1],1))-np.dot(ring[:,1],np.roll(ring[:,0],1)))/2
    x0,y0=np.floor(ring.min(0));cols,rows=(np.ceil(ring.max(0))-(x0,y0)+1).astype(int)
    X,Y=np.meshgrid(x0+np.arange(cols),y0+np.arange(rows));X=X.ravel();Y=Y.ravel();I=inside(X,Y,ring);E=np.full(len(X),np.nan);N=E.copy();rg=[]
    for i in np.where(I)[0]:
        d=np.hypot(x-X[i],y-Y[i])
        for reach in(2.5,3.5):
            m=d<reach
            if m.sum()>=18 and np.linalg.matrix_rank(np.c_[x[m],y[m]]-[x[m].mean(),y[m].mean()])==2:
                E[i],N[i],r=fit(x[m],y[m],z[m]);rg.append(r);break
    return dict(at=[round(o[0],7),round(o[1],7)],x0=int(x0),y0=int(y0),cols=int(cols),rows=int(rows),E=E,N=N,I=I,dens=len(z)/max(area,1),fill=float(np.isfinite(E[I]).mean()) if I.any() else 0,rough=float(np.median(rg)) if rg else 9)
def year(n):
    y=[int(v) for v in re.findall(r'(?<!\d)(20[0-2]\d)(?!\d)',n.replace('LAS_20',''))];b=[2000+int(v) for v in re.findall(r'_[A-D](1\d|2\d)(?!\d)',n)];return min(b or y or [2008])
G=json.load(open('greens.json'))
def course(key,ids):
    """Every green in one place, from its two newest surveys."""
    t=time.time();res={i:[] for i in ids};errs=[]
    with cf.ThreadPoolExecutor(10) as pool:
        for turn in range(5):
            need={}
            for i in ids:
                s=[n for n in G[i]['surveys'] if year(n)>=2011];good=sum(r[1]['fill']>.9 for r in res[i])
                if turn<len(s) and good<2:need.setdefault(s[turn],[]).append(i)
            if not need:break
            for n,l in need.items():
                try:P,e=fetch(n,[np.array([merc(*p) for p in G[i]['ring']]) for i in l],pool)
                except Exception as x:errs.append(f'{n}: {type(x).__name__} {x}'[:160]);continue
                for i in l:res[i].append((n,green(G[i]['ring'],P)))
    import pickle;pickle.dump((res,errs),open(f'out/{key}.tmp','wb'));os.replace(f'out/{key}.tmp',f'out/{key}.pkl')
    return key,len(ids),round(time.time()-t,1),errs

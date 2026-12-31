"""Shared: reads survey points and fits the slope of a green (the plane within 2.5 m of each point)."""
import functools,json,sys,math,re,io,os,time,hashlib,datetime,urllib.request,urllib.error,threading,concurrent.futures as cf
import numpy as np,laspy
R,M=6378137.0,6371008.8*math.pi/180;STEP=2;ENOUGH=9 # grid spacing in metres; survey points per square metre worth reading
BU='https://s3-us-west-2.amazonaws.com/usgs-lidar-public/'
_s={}
def web():
    if os.getpid() not in _s:
        import requests
        s=requests.Session();s.mount('https://',requests.adapters.HTTPAdapter(pool_connections=2,pool_maxsize=16));_s[os.getpid()]=s
    return _s[os.getpid()]
def get(p,tries=6):
    for a in range(tries):
        try:
            r=web().get(BU+p,timeout=40)
            if r.status_code in(403,404):raise FileNotFoundError(p)
            r.raise_for_status();return r.content
        except FileNotFoundError:raise
        except Exception:
            if a==tries-1:raise
            time.sleep(.5*2**a)
@functools.lru_cache(400)
def cached(p):
    h=hashlib.md5(p.encode()).hexdigest();f=f'hier/{h[:2]}/{h}'
    if os.path.exists(f):
        try:return json.load(open(f))
        except ValueError:pass
    d=get(p);os.makedirs(f'hier/{h[:2]}',exist_ok=True);t=f'{f}.{os.getpid()}.{threading.get_ident()}';open(t,'wb').write(d);os.replace(t,f);return json.loads(d)
def merc(a,b):return R*math.radians(b),R*math.log(math.tan(math.pi/4+math.radians(a)/2))
def inside(x,y,g):
    c=np.zeros(len(x),bool)
    for a,b in zip(g,np.roll(g,1,0)):c^=((a[1]>y)!=(b[1]>y))&(x<(b[0]-a[0])*(y-a[1])/((b[1]-a[1])or 1e-9)+a[0])
    return c
def fetch(name,rings,pool,lat):
    e=cached(name+'/ept.json')
    if e['dataType']!='laszip' or str(e['srs'].get('horizontal'))!='3857':raise RuntimeError('format '+str(e['srs'].get('horizontal'))+e['dataType'])
    b=e['bounds'];size=b[3]-b[0];bx=np.array([(*(r.min(0)-2),*(r.max(0)+2)) for r in rings]);k2=math.cos(math.radians(lat))**2
    def want(k):
        d,x,y,_=map(int,k.split('-'));s=size/2**d;x0=b[0]+x*s;y0=b[1]+y*s
        return bool(((x0<bx[:,2])&(x0+s>bx[:,0])&(y0<bx[:,3])&(y0+s>bx[:,1])).any())
    nodes,todo={},['0-0-0-0']
    while todo:
        pages=list(pool.map(lambda k:cached(f'{name}/ept-hierarchy/{k}.json'),todo));todo=[]
        for h in pages:
            for k,n in h.items():
                if want(k):
                    if n==-1:todo.append(k)
                    elif n>0:nodes[k]=n
    # Each level adds detail to the ones above it, so stop once there is plenty.
    use,dens,lv=[],0,{}
    for k,n in nodes.items():lv.setdefault(int(k.split('-')[0]),[]).append((k,n))
    for d in sorted(lv):
        use+=[k for k,_ in lv[d]];s=size/2**d;cols={tuple(k.split('-')[1:3]) for k,_ in lv[d]};dens+=sum(n for _,n in lv[d])/(len(cols)*s*s*k2)
        if dens>ENOUGH:break
    def pts(k):
        l=laspy.read(io.BytesIO(get(f'{name}/ept-data/{k}.laz')));h=l.header;X=l.points.array
        x=X['X']*h.scales[0]+h.offsets[0];y=X['Y']*h.scales[1]+h.offsets[1];m=np.zeros(len(x),bool)
        d,i,j,_=map(int,k.split('-'));s=size/2**d;x0=b[0]+i*s;y0=b[1]+j*s
        for q in bx[(x0<bx[:,2])&(x0+s>bx[:,0])&(y0<bx[:,3])&(y0+s>bx[:,1])]:m|=(x>q[0])&(x<q[2])&(y>q[1])&(y<q[3])
        if not m.any():return None
        m[m]=np.asarray(l.classification)[m]==2
        t=X['gps_time'][m] if 'gps_time' in X.dtype.names else np.zeros(int(m.sum()))
        return np.c_[x[m],y[m],X['Z'][m]*h.scales[2]+h.offsets[2],t]
    L=[p for p in pool.map(pts,use) if p is not None];return np.vstack(L) if L else np.zeros((0,4))
def planes(cx,cy,x,y,z,reach):
    """Rise per metre in x and y and the spread around each centre, ignoring stray returns."""
    K=len(cx);o=np.argsort(x);xs=x[o];a=np.searchsorted(xs,cx-reach);b=np.searchsorted(xs,cx+reach);n=b-a
    c=np.repeat(np.arange(K),n);p=o[np.arange(n.sum())-np.repeat(np.cumsum(n)-n,n)+np.repeat(a,n)] # candidate pairs
    dx=x[p]-cx[c];dy=y[p]-cy[c];w=dx*dx+dy*dy<reach*reach;c,dx,dy,zz=c[w],dx[w],dy[w],z[p[w]];n0=np.bincount(c,minlength=K);keep=np.ones(len(c),bool)
    s=lambda q:np.bincount(c[keep],q[keep],K);A=np.empty((K,3,3));B=np.empty((K,3))
    for _ in range(4):
        nn=np.bincount(c[keep],minlength=K).astype(float)
        A[:,0,0]=s(dx*dx);A[:,0,1]=A[:,1,0]=s(dx*dy);A[:,1,1]=s(dy*dy);A[:,0,2]=A[:,2,0]=s(dx);A[:,1,2]=A[:,2,1]=s(dy);A[:,2,2]=nn
        B[:,0]=s(dx*zz);B[:,1]=s(dy*zz);B[:,2]=s(zz);bad=(n0<18)|(np.abs(np.linalg.det(A))<nn**3*.05);A[bad]=np.eye(3)
        C=np.linalg.solve(A,B[...,None])[...,0];r=np.abs(zz-C[c,0]*dx-C[c,1]*dy-C[c,2]);last=keep
        rc,rr=c[keep],r[keep];q=np.lexsort((rr,rc));rr=rr[q];e=np.cumsum(nn).astype(int);st=e-nn.astype(int);ok=nn>0;md=np.zeros(K)
        md[ok]=(rr[(st+(nn.astype(int)-1)//2)[ok]]+rr[(st+nn.astype(int)//2)[ok]])/2;keep=r<(3*np.maximum(.01,1.48*md))[c]
    sd=np.sqrt(np.bincount(c[keep],r[keep]**2,K)/np.maximum(np.bincount(c[keep],minlength=K),1));f=lambda v:np.where(bad,np.nan,v);return f(C[:,0]),f(C[:,1]),f(sd)
def when(t):
    t=t[t>1e6]
    if len(t)<10:return None
    g=float(np.median(t));y=(datetime.datetime(1980,1,6)+datetime.timedelta(seconds=g+(1e9 if g<1e9 else 0))).year;return y if 2011<=y<=2026 else None
def green(ll,P):
    """ll: outline [[lat,lng]]; P: mercator x, y, height, time."""
    g=np.array(ll);o=g.mean(0);k=M*math.cos(math.radians(o[0]));ring=np.c_[(g[:,1]-o[1])*k,(g[:,0]-o[0])*M]
    mr=np.array([merc(*p) for p in ll]);a,b=mr.min(0)-1,mr.max(0)+1
    Q=P[(P[:,0]>a[0])&(P[:,0]<b[0])&(P[:,1]>a[1])&(P[:,1]<b[1])]
    lat=np.degrees(2*np.arctan(np.exp(Q[:,1]/R))-math.pi/2);lng=np.degrees(Q[:,0]/R);x,y=(lng-o[1])*k,(lat-o[0])*M
    on=inside(x,y,ring);x,y,z,t=x[on],y[on],Q[on,2],Q[on,3];zm=float(np.median(z)) if len(z) else 0;yr=when(t);area=abs(np.dot(ring[:,0],np.roll(ring[:,1],1))-np.dot(ring[:,1],np.roll(ring[:,0],1)))/2;n=len(z)
    x0,y0=np.floor(ring.min(0));cols,rows=(np.ceil((np.ceil(ring.max(0))-(x0,y0)+1)/STEP)).astype(int)
    X,Y=np.meshgrid(x0+STEP*np.arange(cols),y0+STEP*np.arange(rows));X=X.ravel();Y=Y.ravel();I=inside(X,Y,ring);E=np.full(len(X),np.nan,np.float32);N=E.copy();S=E.copy()
    if len(z)>=18 and I.any():
        if n>area*14:q=np.random.default_rng(1).permutation(n)[:int(area*14)];x,y,z=x[q],y[q],z[q]
        for reach in(2.5,3.5):
            w=np.where(I&~np.isfinite(E))[0]
            if len(w):E[w],N[w],S[w]=planes(X[w],Y[w],x,y,z-zm,reach)
    ok=np.isfinite(E);return dict(at=[round(float(o[0]),7),round(float(o[1]),7)],x0=int(x0),y0=int(y0),cols=int(cols),rows=int(rows),E=E,N=N,dens=n/max(area,1),fill=float(ok[I].mean()) if I.any() else 0,rough=float(np.nanmedian(S)) if ok.any() else 9,z=zm,year=yr)
def year(n):
    y=[int(v) for v in re.findall(r'(?<!\d)(20[0-2]\d)(?!\d)',n.replace('LAS_20',''))];b=[2000+int(v) for v in re.findall(r'_[A-D](1\d|2\d)(?!\d)',n)];return min(b or y or [2008])
def sound(g):return g['fill']>=.9 and g['dens']>=.8 and g['rough']<.06
def course(key,items,pool,most=4):
    """Every green in one place, each from its newest sound survey. items: {index: green}"""
    t=time.time();res={};errs=[]
    for turn in range(most):
        need={}
        for i,g in items.items():
            if turn<len(g['surveys']) and not(i in res and sound(res[i][1])):need.setdefault(g['surveys'][turn],[]).append(i)
        for n,l in need.items():
            try:P=fetch(n,[np.array([merc(*p) for p in items[i]['ring']]) for i in l],pool,items[l[0]]['ring'][0][0])
            except Exception as x:errs.append(f'{n}: {type(x).__name__} {x}'[:160]);continue
            for i in l:
                try:g=green(items[i]['ring'],P)
                except Exception as x:errs.append(f'green {i}: {x!r}'[:120]);continue
                if i not in res or sound(g) or g['fill']>res[i][1]['fill']:res[i]=(n,g)
    import pickle;f=f'out/{key}';pickle.dump((res,errs),open(f+'.tmp','wb'),4);os.replace(f+'.tmp',f+'.pkl');return key,len(items),round(time.time()-t,1),errs

"""Greens in the US, the surveys over each, and jobs of nearby greens."""
import json,re,collections,math,sys,time,numpy as np,shapely
from shapely.geometry import shape
from shapely.strtree import STRtree
t=time.time();A=json.load(open('golf.json'));gg=[];area=[];C=[];CN=[]
for a in A:
    g=shape(a['geom'])
    if g.geom_type=='Point' or g.geom_type=='LineString':continue
    if a['cls']=='green':
        if g.geom_type=='MultiPolygon':g=max(g.geoms,key=lambda q:q.area)
        if g.geom_type=='Polygon':gg.append(g)
    else:C.append(g);CN.append(a['name'])
c=shapely.centroid(np.array(gg));X,Y=shapely.get_x(c),shapely.get_y(c);m2=shapely.area(np.array(gg))*111195**2*np.cos(np.radians(Y));_,u=np.unique(np.round(np.c_[X,Y],5),axis=0,return_index=True)
u=u[(m2[u]>=60)&(m2[u]<4000)];print('greens in box',len(gg),'kept',len(u),round(time.time()-t),flush=True)
F=json.load(open('resources.geojson'))['features'];S=[];N=[]
def year(n):
    y=[int(v) for v in re.findall(r'(?<!\d)(20[0-2]\d)(?!\d)',n.replace('LAS_20',''))];b=[2000+int(v) for v in re.findall(r'_[A-D](1\d|2\d)(?!\d)',n)];return min(b or y or [2008])
for f in F:
    try:S.append(shapely.make_valid(shape(f['geometry'])));N.append(f['properties']['name'])
    except Exception:pass
for s in S:shapely.prepare(s)
T=STRtree(S);P=c[u];pi,si=T.query(P,predicate='within');cov=collections.defaultdict(list)
for a,b in zip(pi,si):cov[a].append(N[b])
CT=STRtree(C);ca=shapely.area(np.array(C));pi,ci=CT.query(P,predicate='within');own={}
for a,b in zip(pi,ci):
    if a not in own or ca[b]<ca[own[a]]:own[a]=b
G=[];J=collections.defaultdict(list)
for k,i in enumerate(u):
    s=sorted(cov.get(k,[]),key=year,reverse=True);co=own.get(k,-1);r=[[round(y,7),round(x,7)] for x,y in gg[i].exterior.coords[:-1]]
    G.append(dict(ring=r,m2=int(m2[i]),surveys=s,cid=int(co),course=CN[co] if co>=0 else None))
    if s:J[f'c{co}' if co>=0 else 't%d_%d'%(math.floor(Y[i]*50),math.floor(X[i]*50))].append(k)
json.dump(G,open('greens.json','w'));json.dump(J,open('jobs.json','w'));json.dump([[n,round(p.x,3),round(p.y,3)] for n,p in zip(CN,shapely.centroid(np.array(C)))],open('courses.json','w'))
print('with a survey',sum(bool(g['surveys']) for g in G),'jobs',len(J),'courses mapped',len(C),'with greens',len({g['cid'] for g in G}),'surveys used',len({g['surveys'][0] for g in G if g['surveys']}),round(time.time()-t))
print(collections.Counter(year(g['surveys'][0]) if g['surveys'] else 0 for g in G).most_common(22))

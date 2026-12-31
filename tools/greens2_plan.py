"""Step 2: the greens among them, which surveys cover each, and the list of jobs.

resources.geojson: https://raw.githubusercontent.com/hobuinc/usgs-lidar/master/boundaries/resources.geojson"""
import json,re,collections,shapely
from shapely.geometry import shape,Point,Polygon
from shapely.strtree import STRtree
A=json.load(open('golf.json'))
# Southern California: the ten southern counties, traced loosely; the state line on the east and south.
CA=Polygon([(-121.5,35.80),(-117.63,35.80),(-117.63,35.80),(-116.0,35.80),(-115.65,35.80),(-114.633,35.001),(-114.57,34.83),(-114.43,34.60),(-114.38,34.45),(-114.14,34.30),(-114.14,34.26),(-114.43,34.08),(-114.53,33.93),(-114.50,33.70),(-114.53,33.55),(-114.72,33.40),(-114.70,33.10),(-114.47,32.92),(-114.53,32.76),(-114.72,32.72),(-117.13,32.535),(-117.5,32.5),(-121.5,33.0)])
G=[];seen=set()
for a in A:
    if a['cls']!='green':continue
    g=shape(a['geom'])
    if g.geom_type=='MultiPolygon':g=max(g.geoms,key=lambda q:q.area)
    if g.geom_type!='Polygon' or not CA.contains(g.centroid):continue
    k=(round(g.centroid.x,5),round(g.centroid.y,5))
    if k in seen:continue
    seen.add(k);m2=g.area*111195*111195*__import__('math').cos(g.centroid.y*.01745329);G.append((g,m2))
print('greens in region',len(G),'sizes m2 pct',[round(sorted(m for _,m in G)[int(len(G)*q)]) for q in(.01,.05,.5,.95,.99)])
C=[(shape(a['geom']),a['name']) for a in A if a['cls']=='golf_course' and CA.contains(shape(a['geom']).centroid)]
C=[c for c in C if c[0].geom_type!='Point'];print('course outlines',len(C),'named',sum(bool(n) for _,n in C),'non-area',sum(1 for a in A if a['cls']=='golf_course' and a['geom']['type']=='Point'))
T=STRtree([c[0] for c in C]);own=collections.defaultdict(list)
for i,(g,m) in enumerate(G):
    h=[j for j in T.query(g.centroid) if C[j][0].contains(g.centroid)]
    j=min(h,key=lambda j:C[j][0].area) if h else None
    own[j].append(i)
print('greens outside any outline',len(own.get(None,[])),'courses with greens',len(own)-(None in own),'without',[C[j][1] for j in range(len(C)) if j not in own][:60])
R=json.load(open('resources.geojson'))['features'];S=[]
for f in R:
    try:s=shapely.make_valid(shape(f['geometry']))
    except Exception:continue
    S.append((f['properties']['name'],s,f['properties']['count']))
ST=STRtree([s for _,s,_ in S]);cov=collections.Counter();none=collections.Counter()
def year(n):
    y=[int(v) for v in re.findall(r'(?<!\d)(20[0-2]\d)(?!\d)',n.replace('LAS_20','')) if True];b=[2000+int(v) for v in re.findall(r'_[A-D](1\d|2\d)(?!\d)',n)]
    return min(b or y or [2008])
out=[]
for i,(g,m) in enumerate(G):
    l=sorted({S[j][0] for j in ST.query(g) if S[j][1].intersects(g)},key=year,reverse=True)
    for n in l:cov[(year(n),n)]+=1
    if not l:none['none']+=1
    out.append(dict(ring=[[round(y,7),round(x,7)] for x,y in g.exterior.coords[:-1]],m2=round(m),surveys=l))
for j,l in own.items():
    for i in l:out[i]['course']=(C[j][1] or f'unnamed {j}') if j is not None else None;out[i]['cid']=int(j) if j is not None else -1
json.dump(out,open('greens.json','w'));json.dump([n for _,n in C],open('courses.json','w'))
print('no survey',none['none'])
for k,v in sorted(cov.items(),reverse=True):print(k,v)
import json,collections
G=json.load(open('greens.json'));J=collections.defaultdict(list)
for i,g in enumerate(G):
    if g['surveys'] and g['m2']>=60:
        J[f"c{g['cid']}" if g['cid']>=0 else 't%d_%d'%(g['ring'][0][0]*50,-g['ring'][0][1]*50)].append(i)
json.dump(J,open('jobs.json','w'));print(len(J),'jobs',sum(map(len,J.values())),'greens',max(map(len,J.values())))

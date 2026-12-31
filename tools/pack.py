"""Picks the slopes for each green and writes the files the app reads. python3 pack.py <folder> [socal only]"""
import pickle,glob,json,os,base64,collections,sys,math,shutil,time,numpy as np
from fast import sound,year,M
DEST=sys.argv[1];CELL=.05;SO='../socal/';A={};why=collections.Counter();old=collections.Counter();t=time.time()
YEAR={"USGS_LPC_CA_E_SanDiegoCo_2016_LAS_2017":2017,"CA_SanDiego_2015_C17_1":2015,"CA_SanDiegoCo_D24":2024};FT=json.load(open('units.json')) if os.path.exists('units.json') else {}
kk=lambda ring:(round(sum(p[0] for p in ring)/len(ring),4),round(sum(p[1] for p in ring)/len(ring),4))
def add(ring,course,n,g,y,w):A.setdefault(kk(ring),dict(ring=ring,course=course,n=n,g=g,y=y,w=w))
# Southern California was read from two surveys of each green; ../socal holds that and is optional.
agree=[]
if os.path.exists(SO+'greens.json'):
    SG=json.load(open(SO+'greens.json'));sd=pickle.load(open(SO+'sd.dem','rb'));agree=[]
    def thin(g):
        a=dict(g);r=lambda q:q.reshape(g['rows'],g['cols'])[::2,::2]
        a['E'],a['N']=r(g['E']).ravel(),r(g['N']).ravel();a['cols']=r(g['E']).shape[1];return a
    for f in glob.glob(SO+'out/*.pkl'):
        for i,l in pickle.load(open(f,'rb'))[0].items():
            c=list(l)
            if i in sd:c.insert(0,('CA_SanDiegoCo_D24',sd[i]))
            c=[x for x in c if sound(x[1])]
            if not c:why['poor data']+=1;continue
            w=0
            if len(c)>1:
                a,b=c[0][1],c[1][1];m=np.isfinite(a['E'])&np.isfinite(b['E']);d=100*np.median(np.hypot(a['E'][m]-b['E'][m],a['N'][m]-b['N'][m]));w=int(d>1);agree.append(d)
            add(SG[i]['ring'],('s',SG[i]['cid']) if SG[i]['cid']>=0 else None,c[0][0],thin(c[0][1]),YEAR.get(c[0][0],year(c[0][0])),w)
    print('California',len(A),round(time.time()-t),'s')
if len(sys.argv)<3:
    G=json.load(open('greens.json'))
    for f in glob.glob('out/*.pkl'):
        for i,(n,g) in pickle.load(open(f,'rb'))[0].items():
            if not sound(g):why['poor data']+=1;continue
            if FT.get(n)=='ft':g['E']=g['E']*.3048;g['N']=g['N']*.3048
            y=g['year'] or year(n) # names without a year count as 2008
            if y<2011:why['survey too old or undated']+=1;old[n]+=1;continue
            add(G[i]['ring'],('n',G[i]['cid']) if G[i]['cid']>=0 else None,n,g,y,0)
def steep(g):
    s=np.hypot(g['E'],g['N']);s=s[np.isfinite(s)];return bool((s>.07).mean()>.25)
# An outline drawn after a course was rebuilt doesn't fit an older survey, and the other way round. It shows
# as banks and bunkers inside the green. Where that is common the whole course is suspect.
per=collections.defaultdict(list)
for k,a in A.items():
    a['bad']=steep(a['g'])
    if a['course']:per[a['course']].append(a['bad'])
lost={c for c,l in per.items() if len(l)>=4 and np.mean(l)>.4};files=collections.defaultdict(list);kept=collections.Counter();used=collections.Counter()
q=lambda a:np.where(np.isfinite(a),np.clip(np.round(np.nan_to_num(a)*500),-127,127),-128).astype(np.int8).tobytes()
for k,a in sorted(A.items()):
    if a['course'] in lost:why['course no longer matches its survey']+=1;continue
    if a['bad']:why['outline is not a green in the survey']+=1;continue
    g=a['g'];o=g['at'];kx=M*math.cos(math.radians(o[0]));r=[]
    for la,ln in a['ring']:r+=[round((ln-o[1])*kx*10),round((la-o[0])*M*10)]
    d=dict(a=o,r=r,x=g['x0'],y=g['y0'],c=int(g['cols']),d=2,s=base64.b64encode(q(g['E'])+q(g['N'])).decode())
    if a['y']:d['t']=a['y']
    if a['w']:d['w']=1
    la=math.floor(o[0]/CELL+1e-9);files[f'{math.floor(la*CELL+1e-9)}/{la}_{math.floor(o[1]/CELL+1e-9)}'].append(d);kept[a['course']]+=1;used[a['n']]+=1
shutil.rmtree(DEST,ignore_errors=True);tot=[]
for k,l in files.items():
    os.makedirs(os.path.dirname(f'{DEST}/{k}'),exist_ok=True);s=json.dumps(l,separators=(',',':'));open(f'{DEST}/{k}.json','w').write(s);tot.append(len(s))
json.dump({'kept':[[c and list(c),n] for c,n in kept.items()],'lost':[list(c) for c in lost],'seen':[list(c) for c in per]},open('packed.json','w'))
print('old',old.most_common(8));print('greens',sum(kept.values()),'courses',sum(1 for c in kept if c),'files',len(files),'MB',round(sum(tot)/1e6,1),'largest KB',max(tot)//1000,'left out',dict(why),'courses dropped',len(lost),round(time.time()-t),'s')
x=np.array(agree)
if len(x):print('two surveys',len(x),'median %.2f%%, within 0.6%%: %.0f%%, rebuilt? %.0f%%'%(np.median(x),100*(x<.6).mean(),100*(x>1).mean()))

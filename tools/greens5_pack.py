"""Step 5: picks the best survey for each green and writes the files the app reads.

    python3 greens5_pack.py ../slopes"""
import pickle,glob,json,os,base64,collections,sys,numpy as np
from work import G,year
DEST=sys.argv[1];FEET=set();CELL=.05
sd=pickle.load(open('sd.dem','rb')) if os.path.exists('sd.dem') and os.path.getsize('sd.dem') else {}
# When a survey was flown, where its name says otherwise.
YEAR={"USGS_LPC_CA_E_SanDiegoCo_2016_LAS_2017":2017,"CA_SanDiego_2015_C17_1":2015,"CA_SanDiegoCo_D24":2024}
res={}
for f in glob.glob('out/*.pkl'):res.update(pickle.load(open(f,'rb'))[0])
files=collections.defaultdict(list);why=collections.Counter();used=collections.Counter();agree=[];flag=[];done={};err=[]
def sound(g):return g['fill']>=.9 and g['dens']>=.8 and g['rough']<.06
def options(i):
    c=[(n,g) for n,g in res.get(i,[])]
    if i in sd:c.insert(0,('CA_SanDiegoCo_D24',sd[i]))
    return c,[x for x in c if sound(x[1])]
def steep(g):
    s=np.hypot(g['E'],g['N']);s=s[np.isfinite(s)];return (s>.07).mean()>.25
# An outline drawn after a course was rebuilt doesn't fit an older survey, and the other way round.
# It shows as banks and bunkers inside the green. Where that is common the whole course is suspect.
bad={};per=collections.defaultdict(list)
for i in range(len(G)):
    o=options(i)[1]
    if o:bad[i]=bool(steep(o[0][1]));per[G[i]['cid']].append(i)
lost={c for c,l in per.items() if c>=0 and len(l)>=4 and np.mean([bad[i] for i in l])>.4}
for i in range(len(G)):
    c,good=options(i)
    if not c:why['no survey or too small']+=1;continue
    if not good:why['poor data']+=1;continue
    n,g=good[0];w=0;m=np.isfinite(g['E'])
    if G[i]['cid'] in lost:why['course no longer matches its survey']+=1;continue
    if bad[i]:why['outline is not a green in the survey']+=1;continue
    if len(good)>1:
        b=good[1][1];k=m&np.isfinite(b['E']);u=np.r_[g['E'][k],g['N'][k]];v=np.r_[b['E'][k],b['N'][k]];d=100*np.median(np.hypot(g['E'][k]-b['E'][k],g['N'][k]-b['N'][k]));r=np.corrcoef(u,v)[0,1];agree.append((n,good[1][0],d,r,(u@v)/(v@v)))
        if d>1:w=1;flag.append(i)
    # every second metre; the slopes are averaged over 5 m, so nothing is lost
    C,Rw=g['cols'],g['rows'];E=g['E'].reshape(Rw,C)[::2,::2];N=g['N'].reshape(Rw,C)[::2,::2]
    q=lambda a:np.where(np.isfinite(a),np.clip(np.round(np.nan_to_num(a)*500),-127,127),-128).astype(np.int8).tobytes()
    o=g['at'];import math;M=6371008.8*math.pi/180;kx=M*math.cos(math.radians(o[0]));ring=[]
    for la,ln in G[i]['ring']:ring+=[round((ln-o[1])*kx*10),round((la-o[0])*M*10)]
    a=dict(a=o,r=ring,x=g['x0'],y=g['y0'],c=E.shape[1],d=2,s=base64.b64encode(q(E)+q(N)).decode(),t=YEAR.get(n,year(n)))
    if w:a['w']=1
    files['%d_%d'%(math.floor(o[0]/CELL+1e-9),math.floor(o[1]/CELL+1e-9))].append(a);used[n]+=1;done[i]=n
os.makedirs(DEST,exist_ok=True)
for f in glob.glob(DEST+'/*.json'):os.remove(f)
for k,l in files.items():json.dump(l,open(f'{DEST}/{k}.json','w'),separators=(',',':'))
json.dump(sorted(files),open(DEST+'/index.json','w'),separators=(',',':'))
print('courses dropped',[(G[per[c][0]]['course'],len(per[c]),options(per[c][0])[1][0][0][:26]) for c in lost])
N=json.load(open('courses.json'));cd=collections.Counter(G[i]['cid'] for i in done);print('courses with slopes',sum(1 for c in cd if c>=0),'of',len({g['cid'] for g in G if g['cid']>=0}),'with greens mapped; greens outside a course',cd[-1])
json.dump({'done':done,'flag':flag},open('packed.json','w'))
print('greens',len(done),'files',len(files),'MB',round(sum(os.path.getsize(f) for f in glob.glob(DEST+'/*'))/1e6,2),'largest KB',max(os.path.getsize(f) for f in glob.glob(DEST+'/*'))//1000)
print('left out',dict(why));print('used',used.most_common())
A=collections.defaultdict(list)
for a in agree:A[a[:2]].append(a[2:])
for k,l in sorted(A.items(),key=lambda a:-len(a[1])):l=np.array(l);print(len(l),k[0][:32],'|',k[1][:32],'| median diff %.2f%% corr %.2f scale %.2f | over 1%%: %d'%(*np.median(l,0),(l[:,0]>1).sum()))
x=np.array([a[2] for a in agree]);print('checked',len(x),'median diff %.2f, within 0.6%%: %.0f%%, over 1%%: %.0f%%'%(np.median(x),100*(x<.6).mean(),100*(x>1).mean()))

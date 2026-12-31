"""Reads a random sample again from each green's next survey, to see how far apart two surveys are."""
import os;os.environ['OPENBLAS_NUM_THREADS']='1'
import pickle,random
from fast import *
from multiprocessing import Pool
G=json.load(open('greens.json'));J=json.load(open('jobs.json'));P=None
def go(k):
    global P
    P=P or cf.ThreadPoolExecutor(12);old=pickle.load(open(f'out/{k}.pkl','rb'))[0];it={};pr={}
    for i,(n,g) in old.items():
        s=[m for m in G[i]['surveys'] if year(m)>=2011 and m!=n and year(m)<year(n)]
        if sound(g) and s:it[i]={**G[i],'surveys':s[:1]}
    if not it:return []
    try:course('two_'+k,it,P)
    except Exception:return []
    f=f'out/two_{k}.pkl';new=pickle.load(open(f,'rb'))[0];os.remove(f);r=[]
    for i,(n,g) in new.items():
        a=old[i][1]
        if not sound(g):continue
        m=np.isfinite(a['E'])&np.isfinite(g['E']);d=100*np.hypot(a['E'][m]-g['E'][m],a['N'][m]-g['N'][m]);u=np.r_[a['E'][m],a['N'][m]];v=np.r_[g['E'][m],g['N'][m]];r.append((float(np.median(d)),float(u@v/(v@v)),k))
    return r
if __name__=='__main__':
    K=sorted(k for k in J if os.path.exists(f'out/{k}.pkl') and sum(year(s)>=2011 for s in G[J[k][0]]['surveys'])>1);print('places with two surveys',len(K));random.seed(8)
    with Pool(8) as p:R=[x for l in p.imap_unordered(go,random.sample(K,130)) for x in l]
    a=np.array([r[0] for r in R]);print('greens',len(R),'courses',len({r[2] for r in R}),'median %.2f within 0.6: %.0f%% within 1: %.0f%% scale %.2f'%(np.median(a),100*(a<.6).mean(),100*(a<1).mean(),np.median([r[1] for r in R])))

"""Step 3: slopes from the two newest point surveys of each green, to out/. Safe to stop and rerun."""
from work import *
from multiprocessing import Pool
J=json.load(open('jobs.json'));K=sorted((k for k in J if not os.path.exists(f'out/{k}.pkl')),key=lambda k:-len(J[k]))
def go(k):
    try:return course(k,J[k])
    except Exception as e:return k,len(J[k]),-1,[repr(e)[:200]]
if __name__=='__main__':
    t=time.time();n=0
    with Pool(4) as p:
        for r in p.imap_unordered(go,K):
            n+=r[1]
            if r[3]:print('ERR',r,flush=True)
            if n%7==0 or 1:print(n,round(time.time()-t),r[0],flush=True)
    print('FINISHED',n,round(time.time()-t),flush=True)

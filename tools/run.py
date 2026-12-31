"""Works through every job. Safe to stop and start again. python3 run.py [every nth job] [processes]"""
import os,sys
os.environ['OPENBLAS_NUM_THREADS']='1'
from fast import *
from multiprocessing import Pool
G=json.load(open('greens.json'));J=json.load(open('jobs.json'));P=None
def go(k):
    global P
    P=P or cf.ThreadPoolExecutor(12)
    try:return course(k,{i:G[i] for i in J[k]},P)
    except Exception as e:return k,len(J[k]),-1,[repr(e)[:200]]
if __name__=='__main__':
    nth=int(sys.argv[1]) if len(sys.argv)>1 else 1;t=time.time();n=0
    K=sorted((k for k in J if not os.path.exists(f'out/{k}.pkl')),key=lambda k:G[J[k][0]]['surveys'][0])[::nth];tot=sum(len(J[k]) for k in K);print('to do',tot,flush=True)
    with Pool(int(sys.argv[2]) if len(sys.argv)>2 else 6,maxtasksperchild=400) as p:
        for a,r in enumerate(p.imap_unordered(go,K,chunksize=4 if nth==1 else 1)):
            n+=r[1]
            for e in r[3]:print('ERR',r[0],e,flush=True)
            if a%50==0:print(n,'of',tot,round(time.time()-t),'s',flush=True)
    print('FINISHED',n,round(time.time()-t),flush=True)

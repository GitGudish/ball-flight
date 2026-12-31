"""For surveys where feet.py can't tell: how much does the survey rise when the ground rises a metre? 1 = metres, 3.28 = feet."""
import sys,json,pickle,glob,collections,numpy as np,concurrent.futures as cf
src=open('feet.py').read().split('out={}')[0];exec(src);Z=14
SL=collections.defaultdict(list)
for f in glob.glob('out/*.pkl'):
    for i,(n,g) in pickle.load(open(f,'rb'))[0].items():
        s=np.hypot(g['E'],g['N']);s=s[np.isfinite(s)]
        if len(s):SL[n].append(float(np.median(s))*100)
U=json.load(open('units.json'));C={'USGS_LPC_VA_Sandy_2014_LAS_2015','FL_EscambiaCo_2006','NC_HurFlo_NOAA_15_2020','FL_OkaloosaCo_2008','FL_WaltonAFB_2006-2008'}|{n for n,l in SL.items() if np.median(l)>4.4 or U.get(n)=='ft'}
with cf.ThreadPoolExecutor(40) as p:
    for n in sorted(C):
        l=by[n][::max(1,len(by[n])//50)][:50];h=np.array([(a[2],b) for a,b in zip(l,p.map(ref,l)) if b is not None])
        if len(h)<4:print(n,len(h),'too few, slope %.1f'%np.median(SL[n]));continue
        i,j=np.triu_indices(len(h),1);dr=h[j,1]-h[i,1];dz=h[j,0]-h[i,0];m=np.abs(dr)>max(4,np.percentile(np.abs(dr),60));k=float(np.median(dz[m]/dr[m])) if m.sum()>3 else float('nan')
        q=np.percentile(dz[m]/dr[m],[25,75]) if m.sum()>3 else [0,0];U[n]='ft' if k>2 else 'm' if k<=2 else U.get(n,'m')
        print(n[:44].ljust(44),len(SL[n]),'rise per metre %.2f (%.2f to %.2f), typical slope %.1f%%'%(k,*q,np.median(SL[n])),U[n])
json.dump(U,open('units.json','w'))

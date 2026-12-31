import json,glob,numpy as np
z=np.load('mos.npz');la,lo,VS=z['la'],z['lo'],z['vs'].copy();b=~np.isfinite(VS);VS[b]=600
K=np.pi/180
def gv(x,y):return VS[np.clip(np.round((y-la[0])*60).astype(int),0,len(la)-1),np.clip(np.round((x-lo[0])*60).astype(int),0,len(lo)-1)]
Q=[]
for f in sorted(glob.glob('st/*.json')):
  q=json.load(open(f));o=[r for r in q['obs'] if 31<r[1]<43 and -125<r[0]<-113]
  if len(o)<25:continue
  x,y,v=(np.array([r[i] for r in o],float) for i in(0,1,2));mac=np.array([bool(r[3]) for r in o]);d=np.hypot((x-q['lon'])*np.cos(y*K),y-q['lat'])*111.19
  nr=np.array([int(r[4]) if str(r[4]).lstrip('-').isdigit() else 0 for r in o]);k=(d<250)&(v>=1);q.update(nr=nr[k],x=x[k],y=y[k],v=v[k],mac=mac[k],d=d[k],vs=gv(x[k],y[k]),h=min(25,max(2,q['dep'] or 8)))
  if k.sum()>=25:Q.append(q)
C=[8.5106,2.0992,-.0679,-1.3716,-.1886,.3898]
def live(q):
  m=q['mag']-5;r=np.hypot(q['d'],q['h']);l=np.log(np.hypot(r,6*np.exp(.4*m)));return np.clip(C[0]+C[1]*m+C[2]*m*m+C[3]*l+C[4]*m*l+C[5]*r/100,1,10)
def X(q,a,b,t):
  m=q['mag']-5;r=np.hypot(q['d'],q['h']);l=np.log(np.hypot(r,a*np.exp(b*m)));o=np.ones_like(r);s=np.log(np.clip(q['vs'],180,900)/450)
  c=[o,o*m,o*m*m,l,m*l,r/100]
  if 's' in t:c.append(s)
  if 'S' in t:c.append(s*(l-3))
  if 'h' in t:c.append(o*(q['h']-8)/10)
  if 'e' in t:e=q['x']-(-120.5+(39-q['y'])*.75)>0;c+=[e*1.,e*r/100]
  return np.stack(c,1)
def keep(q):return q['use'] 
def wt(q):
  d=q['d'][q['use']];b=np.digitize(d,[8,15,30,50,80,120,180]);n=np.bincount(b,minlength=8);return 1/np.sqrt(n[b]*(n>0).sum())
for q in Q:q['use']=(live(q)>=2.6)   # past this people who felt nothing do not write in, so reports read high
Q=[q for q in Q if q['use'].sum()>=20]
def fit(E,t,ab=None):
  best=None
  for a,b in ([ab] if ab else [(a,b) for a in(3,6,9) for b in(.2,.5)]):
    A=[];y=[]
    for q in E:u=q['use'];w=wt(q);A.append(X(q,a,b,t)[u]*w[:,None]);y.append(q['v'][u]*w)
    A=np.vstack(A);y=np.concatenate(y);c,*_=np.linalg.lstsq(A,y,rcond=None);s=((A@c-y)**2).sum()
    if best is None or s<best[0]:best=(s,(a,b),c)
  return best[1:]
g=np.array([hash((round(q['lat']*1.5),round(q['lon']*1.5)))%8 for q in Q])
def stats(P):
  r=[]
  for q,p in zip(Q,P):
    u=q['use'];w=wt(q)**2;e=(p-q['v'])[u];r.append((q['mag'],(w*e).sum(),(w*abs(e)).sum(),abs(e[~q['mac'][u]]).mean() if (~q['mac'][u]).sum()>5 else np.nan,(w*(abs(e)<=1)).sum()))
  return np.array(r)
def show(n,P):
  r=stats(P);print(f"{n:22s} miss {r[:,2].mean():.3f} bias {r[:,1].mean():+.2f} quake sd {r[:,1].std():.2f} within1 {r[:,4].mean():.3f} | by mag",*[f"{a}:{r[(r[:,0]>=a)&(r[:,0]<b),2].mean():.2f}" for a,b in((4,5),(5,6),(6,7))],f"| instruments {np.nanmean(r[:,3]):.3f}");return r
def cv(t):
  P=[None]*len(Q)
  for f in range(8):
    ab,c=fit([q for q,k in zip(Q,g) if k!=f],t)
    for i,q in enumerate(Q):
      if g[i]==f:P[i]=np.clip(X(q,*ab,t)@c,1,10)
  return P
if __name__=='__main__':
  print(len(Q),'quakes',sum(q['use'].sum() for q in Q),'points');show('live now',[live(q) for q in Q]);show('flat 3.5',[np.full_like(q['v'],3.5) for q in Q])
  for t in('','s','sS','sh','se','she','sShe'):show('refit '+t,cv(t))
  for t in('s','she'):ab,c=fit(Q,t);print(t,ab,c.round(4).tolist())

import pt,json,numpy as np
from pt import K,gv,X,live
ab,c=pt.fit(pt.Q,'sh');print('sh fit',ab,c.round(4).tolist())
N=[]
for q in json.load(open('noaa.json')):
  o=[r for r in q['obs'] if 31<r[1]<43 and -125<r[0]<-113 and 2<=r[2]<=10]
  if len(o)<5 or q['mag']>=7:continue
  x,y,v=(np.array([r[i] for r in o],float) for i in(0,1,2));d=np.hypot((x-q['lon'])*np.cos(y*K),y-q['lat'])*111.19
  k=d<250;q.update(x=x[k],y=y[k],v=v[k],d=d[k],vs=gv(x[k],y[k]),h=min(25,max(2,q['dep'] or 8)));q['p']=np.clip(X(q,*ab,'sh')@c,1,10);q['pl']=live(q)
  if k.sum()>=5:N.append(q)
def cor(q,H,S,tau,phi,L,sg,mu=0):
  xx=q['x']*np.cos(q['lat']*K)*111.19;yy=q['y']*111.19
  f=lambda i,j:tau**2+phi**2*np.exp(-np.hypot(xx[i][:,None]-xx[j],yy[i][:,None]-yy[j])/L)
  r=q['v']-q['p']-mu;A=f(S,S)+sg**2*np.eye(len(S));return q['p'][H]+mu+f(H,S)@np.linalg.solve(A,r[S])
if __name__=='__main__':
  R=lambda F:np.concatenate([F(q) for q in F0])
  for nm,sel in(('no USGS map',lambda q:not q['map']),('has map',lambda q:q['map'])):
    F0=[q for q in N if sel(q)];print(nm,len(F0),'quakes',sum(len(q['v']) for q in F0),'reports')
    for a,b in((1800,1932),(1932,1960),(1960,1990)):
      G=[q for q in F0 if a<=q['year']<b]
      if G:print(a,b,len(G),'report minus model: new',np.mean([(q['v']-q['p']).mean() for q in G]).round(2),'live',np.mean([(q['v']-q['pl']).mean() for q in G]).round(2),'quake sd',np.std([(q['v']-q['p']).mean() for q in G]).round(2),'within',np.sqrt(np.mean([(q['v']-q['p']).var() for q in G])).round(2))
  F0=[q for q in N if not q['map']];rng=np.random.default_rng(2)
  folds=[rng.permutation(len(q['v']))%5 for q in F0]
  def sc(pred):
    e=[];s=[]
    for q,f in zip(F0,folds):
      z=np.zeros(len(f))
      for k in range(5):
        H=np.where(f==k)[0];S=np.where(f!=k)[0]
        if len(H):z[H]=pred(q,H,S)-q['v'][H]
      e.append(abs(z).mean());s.append((abs(z)<=1).mean())
    n=np.array([len(q['v']) for q in F0]);e=np.array(e);return [round(e.mean(),3)]+[round(e[(n>=a)&(n<b)].mean(),3) for a,b in((5,10),(10,30),(30,999))]+[round(np.mean(s),3)]
  print('hidden reports: all | 5-9 | 10-29 | 30+ | within 1');print('live',sc(lambda q,H,S:q['pl'][H]));print('ground',sc(lambda q,H,S:q['p'][H]))
  for t in((.45,.4,30,.65),(.45,.4,60,.65),(.6,.5,30,.7),(.6,.5,60,.6),(.6,.6,100,.6),(.8,.5,50,.6)):
    print('conditioned',t,sc(lambda q,H,S:cor(q,H,S,*t)))

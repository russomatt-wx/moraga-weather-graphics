import pickle,numpy as np
D=pickle.load(open('D.pkl','rb'));print(len(D),'maps with ruptures')
W=[q for q in D if q['O'] is not None and len(q['O']['v'])>=60];print(len(W),'with >=60 reports')
def X(m,d,vs,h,soil,near=0):
  r=np.hypot(d,h);c=[np.ones_like(r),np.full_like(r,m-7),np.log(r/20),r/100]
  s=np.log(np.clip(vs,180,900)/450)
  if soil>=1:c.append(s)
  if soil>=2:c.append(s*np.log(r/20))
  if soil>=3:c.append((m-7)*np.log(r/20))
  return np.stack(c,1)
def bal(d):  # equal say per distance band, then per quake
  b=np.digitize(d,[5,15,30,50,80,120,180]);n=np.bincount(b,minlength=8);return 1/np.sqrt(n[b]*(n>0).sum())
def fit(E,key,soil):
  best=None
  for h in(4,6,8,10,13,16,20):
    A=[];y=[]
    for q in E:
      o=q[key];w=bal(o['d']);A.append(X(q['mag'],o['d'],o['vs'],h,soil)*w[:,None]);y.append(o['v']*w)
    A=np.vstack(A);y=np.concatenate(y);c,*_=np.linalg.lstsq(A,y,rcond=None);s=((A@c-y)**2).sum()
    if best is None or s<best[0]:best=(s,h,c)
  return best[1:]
P=lambda q,o,hc,soil:X(q['mag'],o['d'],o['vs'],hc[0],soil)@hc[1]
def score(name,key,soil,train,old=False):
  r=[]
  for q in W:
    if old:hc=(8,np.array([6.618,.6585,-1.4546,.2785]));e=X(q['mag'],q['O']['d'],q['O']['vs'],8,0)@hc[1]-q['O']['v']
    else:hc=fit([p for p in train if p['id']!=q['id']],key,soil);e=P(q,q['O'],hc,soil)-q['O']['v']
    w=bal(q['O']['d'])**2;r.append((q['mag'],(w*e).sum(),(w*abs(e)).sum(),(w*(e-(w*e).sum())**2).sum()**.5))
  r=np.array(r);b=r[:,0]>=6.9;print(f"{name:34s} miss {r[:,2].mean():.3f}  M6.9+ {r[b,2].mean():.3f}  scatter {r[:,3].mean():.3f}  bias {r[:,1].mean():+.2f}; quake bias sd {r[:,1].std():.2f}");return r
if __name__=='__main__':
  a=score('live model (old fit)',None,0,D,True)
  score('grid fit, no ground','G',0,D);score('grid fit + ground','G',1,D)
  score('report fit, no ground','O',0,W);b=score('report fit + ground','O',1,W);score('report fit + ground x dist','O',2,W);c=score('  + mag x dist','O',3,W)
  for q,x,y in zip(W,a,b):print(q['mag'],q['year'],q['name'],'old bias/miss',x[1:3].round(2),'new',y[1:3].round(2))
  for s in(0,1,2):print(s,[fit(W,'O',s)[0],*fit(W,'O',s)[1].round(3)]);

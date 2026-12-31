import sys,pt,val,numpy as np
from val import cond
P=pt.cv('sh');T=(.45,.4,30,.7)
b0=val.b
for c in map(float,sys.argv[1:]):
  val.b=(lambda mu:b0(mu,.8,c)) if c>0 else (lambda mu:0*mu)
  rng=np.random.default_rng(5);R={}
  for q,p in zip(pt.Q,P):
    big=q['mac']&(q['nr']>=10);ins=~q['mac'];F=np.where(q['mac']&(q['v']>=2.5)&(q['nr']<10))[0]
    if len(F)<30:continue
    for n in(0,5,15,30):
      S=rng.choice(F,max(n,1),replace=False)
      for nm,H in(('people10+',np.where(big)[0][:300]),('people10+ strong',np.where(big&(p>=4))[0][:300]),('instr',np.where(ins&(p>=1.5))[0][:300]),('instr strong',np.where(ins&(p>=4))[0][:300])):
        if len(H)<5:continue
        m=p[H] if n==0 else cond(q,p,H,S,np.round(q['v'][S]),T)[0];R.setdefault(nm,{}).setdefault(n,[]).append((abs(m-q['v'][H]).mean(),(m-q['v'][H]).mean(),abs(pt.live(q)[H]-q['v'][H]).mean()))
  print('edge c',c)
  for nm,o in R.items():print('  ',nm,len(o[0]),'live %.3f |'%np.mean(o[0],0)[2],'  '.join('%d: %.3f (%+.2f)'%(n,*np.mean(x,0)[:2]) for n,x in o.items()))

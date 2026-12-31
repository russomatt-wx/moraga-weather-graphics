import pt,nt,numpy as np
from math import pi
from pt import K
def Phi(x):  # normal cdf
  t=1/(1+.2316419*abs(x));p=np.exp(-x*x/2)/(2*pi)**.5*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));return np.where(x>=0,1-p,p)
def b(mu,s=.8,c=2.1):
  z=(c-mu)/s;return s*np.exp(-z*z/2)/(2*pi)**.5/np.maximum(1-Phi(z),1e-3)
def cond(q,p,H,S,v,T,corr=True,sg=None):
  tau,phi,L,s0=T;xx=q['x']*np.cos(q['lat']*K)*111.19;yy=q['y']*111.19
  f=lambda i,j:tau**2+phi**2*np.exp(-np.hypot(xx[i][:,None]-xx[j],yy[i][:,None]-yy[j])/L)
  A=np.linalg.inv(f(S,S)+(sg or s0)**2*np.eye(len(S)));mu=p[S].copy();Kss=f(S,S)
  for _ in range(6 if corr else 1):
    r=v-(b(np.clip(mu,1,10)) if corr else 0)-p[S];w=A@r;mu=.5*mu+.5*(p[S]+Kss@w)
  k=f(H,S);var=tau**2+phi**2-np.einsum('ij,jk,ik->i',k,A,k);return np.clip(p[H]+k@w,1,10),np.sqrt(np.maximum(var,0))
if __name__=='__main__':
  P=pt.cv('sh');rng=np.random.default_rng(5)
  print('modern quakes: N felt reports kept (III+), scored on instruments')
  for T in((.45,.4,30,.7),(.5,.4,60,.7),(.6,.5,60,.7)):
    for corr in(True,False):
      out={}
      for q,p in zip(pt.Q,P):
        I=np.where(~q['mac'])[0];F=np.where(q['mac']&(q['v']>=2.5))[0]
        if len(I)<8 or len(F)<30:continue
        I=I[p[I]>=1.5][:300]
        if len(I)<8:continue
        out.setdefault(0,[]).append((abs(p[I]-q['v'][I]).mean(),(p[I]-q['v'][I]).mean(),abs(pt.live(q)[I]-q['v'][I]).mean()))
        for n in(5,15,30):
          S=rng.choice(F,n,replace=False);m,_=cond(q,p,I,S,np.round(q['v'][S]),T,corr);out.setdefault(n,[]).append((abs(m-q['v'][I]).mean(),(m-q['v'][I]).mean(),0))
      print(T,'edge fix' if corr else 'no fix  ',len(out[0]),'quakes',{n:tuple(np.mean(x,0)[:2].round(3)) for n,x in out.items()},'live',np.mean(out[0],0)[2].round(3))
  F0=[q for q in nt.N if not q['map']];folds=[rng.permutation(len(q['v']))%5 for q in F0]
  for T in((.45,.4,30,.7),(.6,.5,60,.7),(.7,.5,60,.7)):
    e=[];cv=[];w1=[]
    for q,f in zip(F0,folds):
      for k in range(5):
        H=np.where(f==k)[0];S=np.where(f!=k)[0]
        if not len(H):continue
        m,s=cond(q,q['p'],H,S,q['v'][S],T,True,1.1 if q['year']<1932 else None);z=m+b(m)-q['v'][H];e.append((abs(z).mean(),len(H)));t=np.sqrt(s**2+(1.1 if q['year']<1932 else .7)**2);cv+=list(abs(z)<=1.2816*t);w1+=list(abs(z)<=1)
    print('old unmapped, hidden reports',T,'miss',np.mean([x[0] for x in e]).round(3),'within1',np.mean(w1).round(3),'80% range holds',np.mean(cv).round(3))

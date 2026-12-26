import os,shutil,json
from matte import *
def pm(n):
    m=matte(n,n not in('fog','haze','mist','newMoon')).astype(np.float32)/255;m[...,:3]*=m[...,3:];return m,matte.core.copy()
def put(H,W,m,x,y,s=1.):
    if s!=1:
        im=Image.fromarray((np.clip(m,0,1)*255+.5).astype(np.uint8),'RGBa');m=np.asarray(im.resize((round(m.shape[1]*s),round(m.shape[0]*s)),Image.LANCZOS)).astype(np.float32)/255
    o=np.zeros((H,W,4),np.float32);h,w=m.shape[:2];x,y=int(x),int(y);a,b,c,d=max(0,y),min(H,y+h),max(0,x),min(W,x+w)
    if b>a and d>c:o[a:b,c:d]=m[a-y:b-y,c-x:d-x]
    return o
over=lambda t,b:t+b*(1-t[...,3:])
def st(m):
    a=m[...,3:];return (np.dstack([np.where(a>.004,m[...,:3]/np.maximum(a,.004),0),a]).clip(0,1)*255+.5).astype(np.uint8)
sunM,sunC=pm('sunny');mo,moC=pm('clearNight')
lb,k=nd.label(moC);big=1+np.argmax(nd.sum(moC,lb,range(1,k+1)));ys,xs=np.where(lb==big)
moon=mo.copy();moon[:,xs.max()+14:]=0;moon[:round(ys.min()+.55*(ys.max()-ys.min())),round(xs.min()+.78*(xs.max()-xs.min())):]=0
def disc(core,r=1):
    ys,xs=np.where(core);return (xs.min()+xs.max())/2,(ys.min()+ys.max())/2,(xs.max()-xs.min())/2
sx,sy,sr=disc(nd.binary_opening(sunC,iterations=14));mx,my,mr=(xs.min()+xs.max())/2,(ys.min()+ys.max())/2,(ys.max()-ys.min())/2
def behind(front,core,night,fx,R,want):
    """The sheet's own sun (or crescent) behind a cloud, at the height where `want` of its disc shows. R: radius / cloud width."""
    P=260;H,W=front.shape[0]+P,front.shape[1]+120;F=put(H,W,front,60,P);ys,xs=np.where(core);cw=xs.max()-xs.min();x0=xs.min()+60
    rr=R*cw;cx=x0+fx*cw;Y,X=np.mgrid[0:H,0:W];C=nd.gaussian_filter(put(H,W,np.dstack([core]*4).astype(np.float32),60,P)[...,3],1)
    for cy in range(int(ys.min()+P-rr*2),H,2):
        d=np.hypot(X-cx,Y-cy)<rr
        if 1-(C*d).sum()/d.sum()<=want:break
    src,ax,ay,ar=(moon,mx,my,mr) if night else (sunM,sx,sy,sr);s=rr/ar
    L=put(H,W,src,cx-ax*s,cy-ay*s,s);bottom=ys.max()+P
    L*=np.clip((bottom-14-Y)/40,0,1)[...,None]             # nothing shines out beneath the cloud
    return over(F,L)
def parts(n):
    """The cloud alone, and its falling drops as separate sprites (left to right)."""
    m,core=pm(n);ys,_=np.where(core);cut=ys.max();W=m.shape[1]
    near=G(nd.binary_dilation(core,iterations=6).astype(np.float32),2)
    cloud=m*near[...,None];rain=m.copy();rain[nd.binary_dilation(core,iterations=7)]=0
    lb,k=nd.label(rain[...,3]>.16);D=[]
    for i,o in enumerate(nd.find_objects(lb)):
        sel=lb==i+1
        if sel.sum()<220 or (o[0].stop-cut)<26 or o[0].stop-o[0].start<30:continue
        g=G(nd.binary_dilation(sel,iterations=4).astype(np.float32),1.5)[...,None]
        a,b,c,d=max(0,o[0].start-9),o[0].stop+9,max(0,o[1].start-9),o[1].stop+9
        D.append(((c+d)/2,(m*g)[a:b,c:d]))
    return cloud,core,cut,sorted(D,key=lambda q:q[0])
def compose(n,spots,s,src=None):
    """Drops from `src` under the cloud of `n`. spots: (x across the cloud 0..1, y below it, which drop)."""
    cl,core,cut,D=parts(n);D=parts(src)[3] if src else D
    D=[q[1] for q in sorted(D,key=lambda q:-(q[1][...,3]).sum())]          # the fullest drops first
    P=150;cl=np.pad(cl,((0,P),(0,0),(0,0)));xs=np.where(core)[1];x0,w=xs.min(),xs.max()-xs.min()
    H,W=cl.shape[:2];o=np.zeros_like(cl)
    for u,y,j in spots:
        d=D[j%min(4,len(D))];o=over(o,put(H,W,d,x0+u*w-d.shape[1]*s/2,cut-10+y,s))
    return over(cl,o)
O={}
use=[n for n in B if n not in('mostlyCloudy','mostlyCloudyNight','partlyCloudyNight','nightShowers','highWinds','hazeLines','severeThunderstorm','wind')]
def job(n):return n,st(pm(n)[0])
from multiprocessing import Pool
with Pool(3) as p:O.update(p.map(job,use))
cd,cdc=pm('cloudy');cn,cnc=pm('cloudyNight');R=.235
O['mostlyCloudy']=st(behind(cd,cdc,0,.36,R,.22))
O['partlyCloudyNight']=st(behind(cn,cnc,1,.27,.27,.70));O['mostlyCloudyNight']=st(behind(cn,cnc,1,.30,.27,.40))
r,rc=pm('rain');h,hc=pm('heavyRain')
O['nightShowers']=st(behind(r,rc,1,.27,.27,.62));O['heavyShowers']=st(behind(h,hc,0,.31,R*.95,.45));O['nightHeavyShowers']=st(behind(h,hc,1,.27,.27,.62))
O['drizzle']=st(compose('lightRain',[(.26,6,0),(.42,34,1),(.56,6,2),(.73,32,0)],.62,'rain'))
O['showersNoSun']=st(compose('rain',[(.17,2,0),(.29,26,1),(.68,2,2),(.80,28,0)],1.05))
def heavy_showers():
    m=compose('rain',[(.10,0,0),(.185,42,1),(.27,2,2),(.355,46,3),(.61,0,1),(.695,44,0),(.78,2,3),(.865,40,2)],1.12)
    H=m.shape[0];ys=np.where(m[...,3].max(1)>.5)[0][0];t=np.clip((np.arange(H)-ys)/170,0,1)[:,None,None]
    white=(m[...,2:3]-m[...,0:1])<.35*m[...,3:];white[np.where(pm('rain')[1])[0].max()-4:]=False                 # the cloud only: a darker base, the lit top kept
    m[...,:3]*=np.where(white,1-.34*t,1);return m
O['heavyShowersNoSun']=st(heavy_showers())
SC={'fullMoon':.80,'newMoon':.80,'lightning':.86,'freezing':.84,'hot':.90,'cold':.90,'clearNight':.88,'alert':.88}
shutil.rmtree('out',ignore_errors=True);os.makedirs('out')
for n,m in O.items():
    im=fit(m,scale=SC.get(n,1));im.save(f'out/{n}.png',optimize=True);im.save(f'out/{n}.webp',quality=92,alpha_quality=100,method=6)
names=list(O);json.dump(names,open('names.json','w'))
W=Image.new('RGB',(9*262,-(-len(names)//9)*262),(9,32,54))
for i,n in enumerate(names):
    im=Image.open(f'out/{n}.png');W.paste(im,((i%9)*262,(i//9)*262),im)
W.save('m1.png');print(len(names),names)

"""Second pass: fuller clouds with more contrast, bolder rain with clear steps, more sun on mostly cloudy, fog with a cloud."""
import re,pickle,os
src=open('make.py').read()
exec(src[:src.index("O={}")])                                       # helpers: pm, put, over, st, behind, parts
from multiprocessing import Pool
if os.path.exists('mat.pkl'):M=pickle.load(open('mat.pkl','rb'))
else:
    with Pool(3) as p:M=dict(zip(B,p.map(pm,B)))
    pickle.dump(M,open('mat.pkl','wb'))
pm=lambda n:(M[n][0].copy(),M[n][1].copy())
yy=lambda H:np.arange(H)[:,None,None]
def grade(m,core,base=0.,lift=1.):
    """Lit tops brighter, undersides deeper; sun, moon and bolts keep their color. base: extra darkness at the bottom."""
    a=np.maximum(m[...,3:],1e-3);c=m[...,:3]/a;L=c.mean(2,keepdims=True);ys=np.where(core)[0];t=np.clip((yy(m.shape[0])-ys.min())/(ys.max()-ys.min()),0,1)
    g=np.clip((L-.56)*1.30+.60,0,1);g=g*(1.05-.12*t)*(1-base*t**1.4)
    warm=np.clip((c[...,0:1]-c[...,2:3]-.02)/.10,0,1);inside=G(nd.binary_dilation(core,iterations=4).astype(np.float32),2)[...,None]
    tint=np.array([.985,1.,1.035],np.float32);n=np.clip(c*(g/np.maximum(L,.05))*tint*lift,0,1);k=inside*(1-warm)
    m=m.copy();m[...,:3]=(c*(1-k)+n*k)*m[...,3:];return m
def tall(m,core,k=1.13):
    h,w=m.shape[:2];H=round(h*k);f=lambda x:np.asarray(Image.fromarray(x).resize((w,H),Image.BICUBIC))
    return np.dstack([f(m[...,i]) for i in range(4)]).clip(0,1),f(core.astype(np.float32))>.5
def cloud(n,base=0.):
    if n in('cloudy','cloudyNight'):m,c=pm(n)
    else:m,c,_,_=parts(n)
    return tall(grade(m,c,base),c)
def sprite(d,sx,sy):
    im=Image.fromarray((np.clip(d,0,1)*255+.5).astype(np.uint8),'RGBa').resize((max(2,round(d.shape[1]*sx)),max(2,round(d.shape[0]*sy))),Image.LANCZOS)
    d=np.asarray(im).astype(np.float32)/255;a=np.clip(d[...,3:]*1.35,0,1);c=d[...,:3]/np.maximum(d[...,3:],1e-3)
    l=c.mean(2,keepdims=True);c=np.clip((c*.62+l*.38)*np.array([.90,1.0,1.10])*1.04,0,1);return np.dstack([c*a,a])
_,_,_,DR=parts('rain');
def clean(d):                                                      # keep the one falling drop, no droplets stuck to its side
    a=d[...,3]>.22;out=0
    for row in a:
        e=np.diff(np.concatenate([[0],row.astype(int),[0]]));out+=max(0,(e==1).sum()-1)
    ys,xs=np.where(a);fit_=np.polyfit(ys,xs,1);return out*3+np.abs(xs-np.polyval(fit_,ys)).max()
DR=[q[1] for q in DR]+[q[1] for q in parts('lightRain')[3]]
hs=[(d[...,3]>.22).any(1).sum() for d in DR];DR=[d for d,h in zip(DR,hs) if h>.62*max(hs)];DR=sorted(DR,key=clean)[:3];print([round(float(clean(d)),1) for d in DR])
def rainy(n,rows,sx,sy,base=0.,back=None):
    """rows: (y below the cloud, [x across the cloud]). back: (night, x, radius, share showing) puts the sun or moon behind."""
    cl,core=cloud(n,base);ys,xs=np.where(core);cut,x0,w=ys.max(),xs.min(),xs.max()-xs.min();P=190
    cl=np.pad(cl,((0,P),(0,0),(0,0)));core=np.pad(core,((0,P),(0,0)));H,W=cl.shape[:2];o=np.zeros_like(cl);j=0
    for y,us in rows:
        for u in us:
            d=sprite(DR[(j*2+1)%len(DR)],sx,sy*(1,.90,1.06)[j%3]);o=over(o,put(H,W,d,x0+u*w-d.shape[1]/2,cut-26+y+(0,7,-4)[j%3]));j+=1
    if back:
        s=behind(cl,core,*back);r=put(s.shape[0],s.shape[1],o,60,260);return over(s,r)
    return over(cl,o)
def bolder(n,k=(9,7),base=0.):
    """Original art with its fine rain thickened so it survives at row size."""
    m,c=pm(n);bot=np.where(c)[0].max();near=G(nd.binary_dilation(c,iterations=5).astype(np.float32),2)[...,None]
    blue=(m[...,2]>m[...,0]*1.12)[...,None]*(yy(m.shape[0])>bot-22 if n not in STORM else yy(m.shape[0])>m.shape[0]*.52)
    r=m*blue*(1-near);f=np.dstack([nd.grey_dilation(r[...,i],size=(5,5)) for i in range(4)]);f=np.dstack([G(f[...,i],1.1) for i in range(4)])
    return over(grade(m,c,base),np.clip(f*1.15,0,1)*(1-near))
STORM=('tstorms','strongTstorms','severeTstorms','nightTstorms')
O={}
for n in B:
    if n in('highWinds','hazeLines','severeThunderstorm','wind'):continue
    m,c=pm(n);O[n]=grade(m,c) if c.any() and n not in('sunny','clearNight','lightning','alert','fullMoon','newMoon','hot','cold','freezing','icy','sunrise','sunset','breezy','fog','haze','mist') else m
for n,b in(('tstorms',.22),('strongTstorms',.30),('severeTstorms',.18),('nightTstorms',.25),('sleet',.1),('hail',.12),('rainSnow',.1),('wintryMix',.1)):O[n]=bolder(n,base=b)
C,Cc=cloud('cloudy');N_,Nc=cloud('cloudyNight')
O['cloudy']=C;O['cloudyNight']=N_
O['mostlyCloudy']=behind(C,Cc,0,.31,.26,.46)
O['partlyCloudyNight']=behind(N_,Nc,1,.27,.29,.72);O['mostlyCloudyNight']=behind(N_,Nc,1,.29,.27,.50)
dz=dict(sx=.92,sy=.62);lt=dict(sx=1.18,sy=.98);md=dict(sx=1.22,sy=1.04);hv=dict(sx=1.26,sy=1.12)
drz=[(6,[.27,.61]),(44,[.42,.77])]
lig=[(2,[.22,.50,.78]),(46,[.34,.62])]
ste=[(0,[.14,.33,.52,.71,.88]),(50,[.22,.41,.60,.78])]
hea=[(-8,[.10,.235,.37,.505,.64,.775,.90]),(54,[.165,.28,.415,.55,.685,.815])]
sho=[(0,[.20,.72]),(48,[.30,.82])]
hsh=[(-4,[.10,.23,.60,.73,.86]),(52,[.165,.295,.665,.795])]
O['drizzle']=rainy('lightRain',drz,**dz)
O['lightRain']=rainy('lightRain',lig,base=.05,**lt)
O['rain']=rainy('rain',ste,base=.20,**md)
O['heavyRain']=rainy('rain',hea,base=.42,**hv)
O['nightRain']=rainy('rain',ste,base=.24,**md)
sun=(0,.31,.25,.60);mn=(1,.27,.28,.66)
O['showers']=rainy('lightRain',sho,back=sun,base=.05,**lt)
O['scatteredShowers']=rainy('lightRain',lig,back=sun,base=.08,**lt)
O['rainLikely']=rainy('rain',ste,back=(0,.31,.24,.48),base=.18,**md)
O['showersNoSun']=rainy('lightRain',sho,base=.12,**lt)
O['heavyShowers']=rainy('rain',hsh,back=(0,.31,.24,.50),base=.34,**hv)
O['heavyShowersNoSun']=rainy('rain',hsh,base=.40,**hv)
O['nightShowers']=rainy('lightRain',sho,back=mn,base=.08,**lt)
O['nightHeavyShowers']=rainy('rain',hsh,back=mn,base=.36,**hv)
# storms: the same clouds and drops, with the sheet's bolt
bolt,_=pm('lightning')
def storm(rows,base,size,back=None,**k):
    m=rainy('rain',rows,base=base,back=back,**k);H,W=m.shape[:2];solid=nd.binary_opening((m[...,3]>.9)&(m[...,0]<=m[...,2]+.08),iterations=9)
    ys,xs=np.where(solid);b=ys.max();h=size*(xs.max()-xs.min());f=h/bolt.shape[0]
    im=Image.fromarray((np.clip(bolt,0,1)*255).astype(np.uint8),'RGBa').resize((round(bolt.shape[1]*f),round(h)),Image.LANCZOS)
    B_=np.asarray(im).astype(np.float32)/255;m=np.pad(m,((0,120),(0,0),(0,0)));return over(put(H+120,W,B_,xs.min()+.51*(xs.max()-xs.min())-B_.shape[1]/2,b-.40*h),m)
O['tstorms']=storm([(0,[.13,.27,.75,.89]),(50,[.19,.68,.82])],.30,.46,**md)
O['strongTstorms']=storm([(-8,[.10,.20,.31,.72,.83,.93]),(50,[.13,.24,.66,.77,.87])],.46,.56,**hv)
O['nightTstorms']=storm([(0,[.13,.27,.75,.89]),(50,[.19,.68,.82])],.30,.46,back=mn,**md)
# fog: the sheet's streaks drifting across the foot of its cloud
def foggy():
    f,_=pm('fog');P=150;m=np.pad(C,((0,P),(30,30),(0,0)));ys,xs=np.where(Cc);H,W=m.shape[:2]
    f=np.asarray(Image.fromarray((np.clip(f,0,1)*255).astype(np.uint8),'RGBa').resize((W-20,round(f.shape[0]*.62)),Image.LANCZOS)).astype(np.float32)/255*.92;L=put(H,W,f,10,ys.max()-105)
    fade=np.clip((ys.max()-6-yy(H))/110,.0,1);return over(L,m*fade)
O['fog']=foggy()
SC=eval(re.search(r"SC=(\{.*?\})",src).group(1));os.makedirs('out2',exist_ok=True)
def save(q):
    n,m=q;im=fit(st(m),scale=SC.get(n,1));im.save(f'out2/{n}.png');im.save(f'out2/{n}.webp',quality=92,alpha_quality=100,method=6)
with Pool(3) as p:p.map(save,O.items())
print(len(O))

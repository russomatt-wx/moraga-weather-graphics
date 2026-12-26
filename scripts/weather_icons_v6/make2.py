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
PAL=np.array([[0x1F,0x68,0xA6],[0x38,0x98,0xDA],[0x5F,0xBE,0xF2],[0xB2,0xE5,0xFC],[0xF6,0xFD,0xFF]],np.float32)/255
VIO=np.array([[0x45,0x4C,0xA0],[0x6E,0x74,0xD2],[0x98,0x9E,0xF0],[0xCF,0xD2,0xFC],[0xFA,0xFA,0xFF]],np.float32)/255
SL=np.tan(np.radians(18))
def water(L,R,pal=PAL,soft=0.):
    """One falling drop, L px long and 2R wide, lit from the upper left: a rounded head thinning to a fine tail,
    clear in the middle, with light gathered along its rim and at the foot, as in real water."""
    q=3;pad=R*2+4;W=int((L*SL+2*pad)*q);H=int((L+2*pad)*q);Y,X=np.mgrid[0:H,0:W]/q
    hx,hy=pad,pad+L-R;c=1/np.hypot(1,SL);dx,dy=X-hx,Y-hy;t=(dx*SL-dy)*c;v=(dx+dy*SL)*c        # t: up the tail, v: across
    T=(L-R)*1.03;u=np.clip(t/T,0,1);half=np.where(t<0,np.sqrt(np.clip(R*R-t*t,0,None)),R*(1-u**.80)**1.0*(1+.55*u*(1-u)))
    e=half-np.abs(v);a=np.clip(e*1.3+.5,0,1)*(t>-R-.5)*(t<T);n=np.clip(v/np.maximum(half,.35),-1,1);head=np.clip(1-t/(R*2.6),0,1)
    rim=np.abs(n)**3;foot=np.exp(-((t+R*.52)/(R*.34))**2)*(1-.5*n*n)
    tone=.42+.16*(1-u)+.30*rim*(1-.35*(n>0))+.44*foot*head-.16*np.exp(-((t-R*.35)/(R*.7))**2)*(1-rim)
    spec=np.exp(-(((n+.36)/.30)**2+((t-R*.42)/(R*.42))**2))
    tone=np.clip(tone+.75*spec,0,1)
    op=np.clip(.84+.16*rim+.40*foot*head+.6*spec,0,1)*(1-u**1.9*.80);a=a*op
    col=np.stack([np.interp(tone,[0,.3,.55,.8,1],pal[:,i]) for i in range(3)],-1)
    o=np.dstack([col*a[...,None],a]).astype(np.float32)
    if soft:o=np.dstack([G(o[...,i],soft*q) for i in range(4)])
    im=Image.fromarray((o.clip(0,1)*255+.5).astype(np.uint8),'RGBa').resize((W//q,H//q),Image.LANCZOS)
    return np.asarray(im).astype(np.float32)/255,hx,hy
def ice(R):
    """A hailstone: cloudy ice, lit from the upper left."""
    q=3;P=int((2*R+6)*q);Y,X=(np.mgrid[0:P,0:P]/q-R-3)/R;d=np.hypot(X,Y);z=np.sqrt(np.clip(1-d*d,0,1))
    l=np.clip((-X*.5-Y*.62+z*.6),0,1);c=np.array([.45,.62,.78])+l[...,None]*np.array([.50,.36,.22])+.22*(np.exp(-((X+.32)**2+(Y+.36)**2)/.05))[...,None]+.10*np.clip(d-.7,0,1)[...,None]
    a=np.clip((1-d)*R*1.2+.5,0,1)*.97;o=np.dstack([np.clip(c,0,1)*a[...,None],a]);im=Image.fromarray((o*255+.5).astype(np.uint8),'RGBa').resize((P//q,P//q),Image.LANCZOS)
    return np.asarray(im).astype(np.float32)/255,R+3,R+3
def fall(shape,cut,x0,w,rows,L,R,pal=PAL,far=True,seed=3,span=None):
    """All the rain of one icon on an empty layer: `rows` in front, and fainter, smaller drops between them behind."""
    H,W=shape;rng=np.random.default_rng(seed);o=np.zeros((H,W,4),np.float32);g=lambda y,u,k:(x0+u*w,cut-18+y,k)
    if far:
        for y,us in rows:
            for p,n in zip(us[:-1],us[1:]):
                if n-p>.30:continue
                d,hx,hy=water(L*.55,R*.60,pal,.5);x,yy_,_=g(y+L*.34+rng.uniform(-5,9),(p+n)/2+.03,1);o=over(o,put(H,W,d*.55,x-hx,yy_+L*.55-hy))
    for y,us in rows:
        for u in us:
            k=rng.uniform(.78,1.16);d,hx,hy=water(L*k,R*(.6+.4*k),pal);x,yy_,_=g(y+rng.uniform(-6,8),u+rng.uniform(-.008,.008),k);o=over(o,put(H,W,d,x-hx,yy_+L*k-hy))
    return o
def rainy(n,rows,L,R,base=0.,back=None,pal=PAL,extra=None,far=True):
    """rows: (y below the cloud, [x across the cloud]). back: (night, x, radius, share showing) puts the sun or moon behind."""
    cl,core=cloud(n,base);ys,xs=np.where(core);cut,x0,w=ys.max(),xs.min(),xs.max()-xs.min();P=220
    cl=np.pad(cl,((0,P),(0,0),(0,0)));core=np.pad(core,((0,P),(0,0)));H,W=cl.shape[:2]
    o=fall((H,W),cut,x0,w,rows,L,R,pal,far)
    for kind,u,y,z in extra or []:
        d,hx,hy=ice(z);o=over(put(H,W,d,x0+u*w-hx,cut+y-hy),o)
    if back:
        s=behind(cl,core,*back);r=put(s.shape[0],s.shape[1],o,60,260);return over(s,r)
    return over(cl,o)
def rerain(n,rows,L,R,x1,base=.1,pal=PAL):
    """Sheet art whose own streaks are replaced: everything below the cloud and left of x1 is redrawn."""
    m,c=pm(n);ys,xs=np.where(c);X=np.arange(m.shape[1])[None,:,None];near=G(nd.binary_dilation(c,iterations=5).astype(np.float32),2)[...,None]
    warm=G(((m[...,0]>m[...,2]*1.02)&(m[...,3]>.25)).astype(np.float32),3)[...,None]*2.2
    keep=np.clip(np.maximum(near,np.maximum(warm.clip(0,1) if x1>=1 else 0,X>xs.min()+x1*(xs.max()-xs.min()))),0,1)
    b=np.median([np.where(c[:,q])[0].max() for q in range(xs.min()+60,xs.max()-60,9) if c[:,q].any()]) if x1<1 else ys.max()-0
    m=np.pad(grade(m*keep,c,base),((0,90),(0,0),(0,0)));return over(m,fall(m.shape[:2],b,xs.min(),xs.max()-xs.min(),rows,L,R,pal))
def tint(m,c):
    q=m.copy();q[...,:3]=np.minimum(q[...,:3]*np.array(c,np.float32),q[...,3:]);return q
def piece(m,k):
    """Resize a finished sprite."""
    im=Image.fromarray((np.clip(m,0,1)*255+.5).astype(np.uint8),'RGBa').resize((round(m.shape[1]*k),round(m.shape[0]*k)),Image.LANCZOS);return np.asarray(im).astype(np.float32)/255
def mixed(rows,items,L,R,base):
    m=rainy('rain',rows,L=L,R=R,base=base,far=False);H,W=m.shape[:2];solid=nd.binary_opening(m[...,3]>.9,iterations=12);ys,xs=np.where(solid);b,x0,w=ys.max(),xs.min(),xs.max()-xs.min()
    for d,u,y in items:m=over(put(H,W,d,x0+u*w-d.shape[1]/2,b+y-d.shape[0]/2),m)
    return m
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
for n,b in(('tstorms',.22),('strongTstorms',.30),('nightTstorms',.25)):O[n]=bolder(n,base=b)
C,Cc=cloud('cloudy');N_,Nc=cloud('cloudyNight')
O['cloudy']=C;O['cloudyNight']=N_
O['mostlyCloudy']=behind(C,Cc,0,.31,.26,.46)
O['partlyCloudyNight']=behind(N_,Nc,1,.27,.29,.72);O['mostlyCloudyNight']=behind(N_,Nc,1,.29,.27,.50)
dz=dict(L=48,R=7.6,far=False);lt=dict(L=80,R=11.2,far=False);md=dict(L=84,R=11.2,far=False);hv=dict(L=92,R=11.8,far=False)
drz=[(8,[.25,.60]),(46,[.41,.76])]
lig=[(2,[.22,.50,.78]),(46,[.34,.62])]
ste=[(0,[.15,.335,.52,.705,.88]),(56,[.235,.42,.605,.785])]
hea=[(-8,[.11,.265,.42,.575,.73,.885]),(58,[.175,.33,.485,.64,.795])]
sho=[(0,[.20,.72]),(48,[.30,.82])]
hsh=[(-4,[.11,.26,.62,.77,.91]),(58,[.175,.325,.685,.835])]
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
O['hail']=rainy('rain',[(0,[.18,.50,.82]),(54,[.34,.68])],L=66,R=9.4,base=.24,far=False,extra=[('i',.12,64,15),('i',.33,30,15),('i',.50,92,16),('i',.66,34,15),('i',.88,70,15)])
O['sleet']=rainy('rain',[(0,[.16,.38,.60,.82]),(56,[.27,.71])],L=72,R=10.0,base=.20,far=False,extra=[('i',.26,34,9),('i',.49,52,10),('i',.70,30,9),('i',.12,88,9),('i',.56,100,9),('i',.90,66,10)])
FL,_=pm('freezing');CO,_=pm('cold')
O['rainSnow']=mixed([(0,[.16,.34,.52]),(54,[.25,.43])],[(piece(FL,.31),.72,74),(piece(FL,.21),.90,34)],76,10.6,.16)
O['wintryMix']=mixed([(0,[.13,.29]),(52,[.21,.37])],[(piece(FL,.27),.545,72),(piece(CO,.66),.82,34)],70,10.2,.16)
O['strongTstorms']=storm([(-8,[.10,.20,.31,.72,.83,.93]),(50,[.13,.24,.66,.77,.87])],.46,.56,**hv)
def severe():
    m=storm([(-8,[.10,.22,.34,.74,.86,.97]),(54,[.15,.27,.68,.80,.91])],.58,.58,pal=VIO,**hv);H,W=m.shape[:2];Y,X=np.mgrid[0:H,0:W]
    warm=np.clip((m[...,0:1]-m[...,2:3])*6,0,1);v=tint(m,(.94,.86,1.02));m=v*(1-warm)+m*warm
    ys,xs=np.where(warm[...,0]>.9);g=.55*np.exp(-(((X-xs.mean())/70)**2+((Y-ys.mean())/85)**2))[...,None]*np.array([.62,.22,.70],np.float32)
    lit=m.copy();lit[...,:3]=np.minimum(m[...,:3]+g*(1-warm)*.55*m[...,3:],m[...,3:]);return lit
O['severeTstorms']=severe()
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

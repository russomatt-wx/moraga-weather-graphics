"""Diablo Labs weather icons from the large source sheets: 256 px files for rows, 512 px (lg/) for the current-conditions icon.
The source sheets are on the claude/weather-icons-proposal branch (weather-icons/source/v7).
Writes the names the site uses: <name>.webp, night/<name>.webp, lg/..., and png/... (192 px) for the Scriptable widget.
Usage: make_weather_icons.py <folder of source sheets> weather-icons/v7"""
import sys,os,numpy as np
from PIL import Image
from scipy import ndimage as nd
SRC,OUT=sys.argv[1],sys.argv[2];[os.makedirs(f'{OUT}/{d}/night',exist_ok=True) for d in ('.','lg','png')]
SHEETS={'00-rain-storm-mostly-cloudy':['rain','heavyRain','tstorms','mostlyCloudy'],'01-daylight':['sunny','mostlySunny','partlyCloudy','cloudy'],
'02-night':['clearNight','mostlyClearNight','partlyCloudyNight','mostlyCloudyNight'],'03-showers-and-fog':['lightRain','showers','nightShowers','fog'],
'04-snow-sleet-hail-and-wind':['snow','sleet','hail','windy']}
# images are premultiplied float RGBA
def over(b,t):return t+b*(1-t[...,3:])
def size(m,w,h):
    im=Image.fromarray((np.clip(m,0,1)*255+.5).astype(np.uint8),'RGBa').resize((max(1,round(w)),max(1,round(h))),Image.LANCZOS);return np.asarray(im).astype(np.float32)/255
def box(m,t=.15):
    ys,xs=np.where(m[...,3]>t);return xs.min(),ys.min(),xs.max()+1,ys.max()+1
def paste(b,t,x,y,under=False):
    """Put t on (or under) b with its corner at x,y; both may hang over the edge."""
    o=np.zeros_like(b);H,W=b.shape[:2];h,w=t.shape[:2];x,y=round(x),round(y);x0,y0,x1,y1=max(x,0),max(y,0),min(x+w,W),min(y+h,H)
    o[y0:y1,x0:x1]=t[y0-y:y1-y,x0-x:x1-x];return over(o,b) if under else over(b,o)
T={}
for f,ns in SHEETS.items():
    a=np.asarray(Image.open(f'{SRC}/{f}.png').convert('RGBA')).astype(np.float32)/255;al=np.clip((a[...,3]-.05)/.93,0,1);p=np.dstack([a[...,:3]*al[...,None],al])
    for i,n in enumerate(ns):
        r,c=divmod(i,2);cx=617 if (f[:2]=='04' and r) else 622 if f[:2]=='00' else 627;cy=640 if (f[:2]=='00') else 627
        q=p[(cy if r else 0):(1254 if r else cy),(cx if c else 0):(1254 if c else cx)].copy()
        lb,k=nd.label(q[...,3]>.06);sz=nd.sum(q[...,3],lb,range(1,k+1))
        for j,s in enumerate(sz,1):                                                             # slivers of the neighbour
            if s<4000:
                ys,xs=nd.find_objects(lb)[j-1]
                if ys.start==0 or xs.start==0 or ys.stop==q.shape[0] or xs.stop==q.shape[1]:q[lb==j]=0
        E=16;h,w=q.shape[:2];Y,X=np.mgrid[0:h,0:w];q*=np.clip(np.minimum.reduce([Y,X,h-1-Y,w-1-X])/E,0,1)[...,None]
        T[n]=np.pad(q,((120,120),(120,120),(0,0)))
def lum(m):return (m[...,:3]@np.array([.3,.6,.1]))/np.maximum(m[...,3],.02)
def step(x,a,b):x=np.clip((x-a)/(b-a),0,1);return x*x*(3-2*x)
for n in ('sunny','mostlySunny','partlyCloudy'):                                               # a cleaner, tighter glow
    m=T[n];warm=step((m[...,0]-m[...,2])/np.maximum(m[...,3],.02),.12,.3);T[n]=m*(1-warm*(1-m[...,3]**1.1))[...,None]
def clearhaze(m,lo,hi,k):
    """Drop the gray haze between flakes or stones, below the solid cloud."""
    solid=nd.binary_opening(m[...,3]>.97,iterations=1);H=m.shape[0];a,b,c,d=box(m);y0=b+(d-b)*k;Y=np.arange(H)[:,None];L=np.maximum(lum(m),nd.gaussian_filter(lum(m),1.2))
    return m*(1-step(Y,y0,y0+26)*(1-step(L,lo,hi)))[...,None]
T['snow']=clearhaze(T['snow'],.42,.66,.56)
O=dict(T)
def parts(m):
    lb,k=nd.label(m[...,3]>.25);sz=nd.sum(m[...,3],lb,range(1,k+1));o=nd.find_objects(lb);r=[]
    for j in np.argsort(-sz):
        if sz[j]<60:continue
        w=nd.binary_dilation(lb==j+1,iterations=3)&((lb==0)|(lb==j+1));s=nd.find_objects(w.astype(int))[0];r.append((s[1].start,s[0].start,(m*w[...,None])[s]))
    return r
sun=T['sunny'];x0,y0,x1,y1=box(sun,.02);sun=sun[y0:y1,x0:x1]
moon=max((q for _,_,q in parts(T['clearNight'])),key=lambda q:q[...,3].sum())
def behind(m,s,cx,cy,w):
    """Sun or moon behind a cloud. cx, cy, w: its centre and width, as shares of the cloud's width."""
    a,b,c,d=box(m);W=c-a;t=size(s,w*W,w*W*s.shape[0]/s.shape[1]);m=np.pad(m,((160,0),(0,0),(0,0)));return paste(m,t,a+cx*W-t.shape[1]/2,b+160+cy*W-t.shape[0]/2,True)
# a bolder bolt that still reads in a 46 px row
def bolt(m):
    r,g,b,a=[m[...,i] for i in range(4)];core=(r>.93)&(g>.66)&(a>.5)&(np.maximum(nd.gaussian_filter(r-b,6),0)>.10);X=np.arange(m.shape[1])[None];core&=nd.binary_dilation(nd.binary_opening(core,iterations=3),iterations=12);core=nd.binary_fill_holes(nd.binary_closing(core,iterations=6))
    big=nd.gaussian_filter(nd.binary_dilation(core,iterations=4).astype(np.float32),1.6);hot=nd.gaussian_filter(core.astype(np.float32),1.5);glow=nd.gaussian_filter(core.astype(np.float32),16)
    m=m.copy();k=np.clip(glow*1.5,0,.75)[...,None];m[...,:3]=np.minimum(m[...,:3]+k*np.array([.75,.36,.03])*m[...,3:],m[...,3:])
    col=np.array([1.,.74,.16])*(1-hot[...,None])+np.array([1.,.97,.80])*hot[...,None];t=np.dstack([col*big[...,None],big]);return over(m,t.astype(np.float32))
O['tstorms']=bolt(T['tstorms'])
def rain(cl,drops,at):
    """drops: sprites; at: (which, x, y, scale), x across the cloud and y below its base in shares of its width."""
    a,b,c,d=box(cl);W=c-a
    m=cl;cl=np.zeros_like(m)
    for i,u,v,k in at:
        s=drops[i%len(drops)][2];s=size(s,s.shape[1]*k,s.shape[0]*k);cl=paste(cl,s,a+u*W-s.shape[1]/2,d+v*W-s.shape[0]/2)
    return over(cl,m)
cl=T['cloudy'];dr=[q for q in parts(T['lightRain'])[1:]];cl=np.pad(cl,((0,160),(0,0),(0,0)))
O['drizzle']=rain(cl,dr,[(0,.22,.05,.58),(1,.41,.07,.58),(0,.60,.05,.58),(1,.79,.06,.58),(1,.30,.17,.58),(0,.50,.19,.58),(1,.69,.17,.58)])
O['showersNoSun']=rain(cl,dr,[(0,.24,.08,1.05),(1,.36,.20,1.15),(0,.68,.08,1.15),(1,.80,.19,1.05)])
O['cloudyNight']=T['cloudy'];O['scatteredShowers']=T['showers'];O['nightRain']=T['rain'];O['heavyShowersNoSun']=T['heavyRain']
S_=(.30,.13,.66);M_=(.20,.10,.36)
O['rainLikely']=behind(T['rain'],sun,.27,.14,.66)
O['heavyShowers']=behind(T['heavyRain'],sun,.24,.12,.64)
O['nightHeavyShowers']=behind(T['heavyRain'],moon,.24,.08,.42);O['nightTstorms']=behind(O['tstorms'],moon,.24,.08,.42);O['nightSnow']=behind(T['snow'],moon,.22,.08,.42)
def horizon(red):
    h,w=sun.shape[:2];q=sun.copy()
    if red:
        l=q.copy();q[...,1]=l[...,1]*.66;q[...,2]=l[...,2]*.30;q[...,0]=np.minimum(l[...,0]*1.03,l[...,3])
    cut=int(h*.56);q=q[:cut]*np.clip((cut-np.arange(cut))/3,0,1)[:,None,None];c=np.zeros((h,int(w*1.16),4),np.float32);H,W=c.shape[:2];c=paste(c,q,(W-w)/2,0)
    Y,X=np.mgrid[0:H,0:W];u=np.abs(X-W/2)/(W/2);e=np.clip(1-u**2.6,0,1);col=np.array([1.,.42,.20] if red else [1.,.76,.25])
    for dy,wd,k,t in ((4,1.,1.,4.2),(30,.66,.62,3.4),(54,.38,.36,2.8)):
        a=np.exp(-((Y-cut-dy)/t)**2)*np.clip(1-(u/wd)**2.4,0,1)*k;c=over(c,np.dstack([(col*.8+.2*np.exp(-(u*2.2)**2)[...,None])*a[...,None],a]).astype(np.float32))
    return np.pad(c,((30,30),(30,30),(0,0)))
O['sunrise']=horizon(False);O['sunset']=horizon(True)
FILL={'clearNight':.84,'mostlyClearNight':.93,'sunny':.97,'mostlySunny':.97}
DAY=dict(sun='sunny',mostlySun='mostlySunny',partly='partlyCloudy',clearing='partlyCloudy',cloudy='mostlyCloudy',overcast='cloudy',fog='fog',drizzle='drizzle',slightRain='lightRain',chance='lightRain',rain='rain',heavyRain='heavyRain',showersSun='showers',showers='showers',showersCloud='showersNoSun',heavyShowersSun='heavyShowers',heavyShowers='heavyShowersNoSun',storm='tstorms',snow='snow',sleet='sleet',hail='hail',windy='windy',rainLikely='rainLikely',sunrise='sunrise',sunset='sunset')
NIGHT=dict(sun='clearNight',mostlySun='mostlyClearNight',partly='partlyCloudyNight',clearing='partlyCloudyNight',cloudy='mostlyCloudyNight',showersSun='nightShowers',slightRain='nightShowers',chance='nightShowers',showers='nightShowers',storm='nightTstorms',snow='nightSnow',heavyShowersSun='nightHeavyShowers')
JOBS=[(k,v) for k,v in DAY.items()]+[('night/'+k,v) for k,v in NIGHT.items()]
def save(job):
    name,n=job;m=O[n]
    a,b,c,d=box(m);w,h=c-a,d-b
    for z,p in ((256,OUT),(512,OUT+'/lg'),(192,OUT+'/png')):
        k=z*.955*FILL.get(n,1)/max(w,h);g=60;H,W=m.shape[:2];s=np.zeros((h+2*g,w+2*g,4),np.float32);ya,xa=max(b-g,0),max(a-g,0);q=m[ya:d+g,xa:c+g];s[ya-b+g:ya-b+g+q.shape[0],xa-a+g:xa-a+g+q.shape[1]]=q
        s=size(s,s.shape[1]*k,s.shape[0]*k);o=paste(np.zeros((z,z,4),np.float32),s,(z-s.shape[1])/2,(z-s.shape[0])/2)
        im=Image.fromarray((np.clip(o,0,1)*255+.5).astype(np.uint8),'RGBa').convert('RGBA');im.save(f'{p}/{name}.png',optimize=True) if z==192 else im.save(f'{p}/{name}.webp',quality=90,method=6)
from multiprocessing import Pool
if __name__=='__main__':
    with Pool(4) as p:p.map(save,JOBS)
    print(len(JOBS))

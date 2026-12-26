import numpy as np,os
from PIL import Image
from scipy import ndimage as nd
from cut import B
G=nd.gaussian_filter
def ss(x,a,b):
    t=np.clip((x-a)/(b-a),0,1);return t*t*(3-2*t)
def matte(n,solid=True):
    a=np.asarray(Image.open(f'hi/{n}.png').convert('RGB')).astype(np.float32);h,w,_=a.shape
    # panel color: smooth surface through the pixels that are plainly background
    dark=(a[...,0]<26)&(a.max(2)<82); dark&=~nd.binary_dilation(a.max(2)>105,iterations=10)
    wt=dark.astype(np.float32);bg=np.empty_like(a)
    prof=np.array([[np.median(a[y][dark[y]],0) if dark[y].sum()>12 else [np.nan]*3 for y in range(h)]])[0]
    for c in range(3):
        ok=~np.isnan(prof[:,c]);prof[:,c]=np.interp(np.arange(h),np.arange(h)[ok],prof[ok,c])
        res=np.where(dark,a[...,c]-prof[:,c][:,None],0);num=G(res,26);den=G(wt,26)
        bg[...,c]=G(prof[:,c],6)[:,None]+num/(den+.05)
    d=a-bg;lift=np.maximum(d.max(2),0)
    warm=(a[...,0]-a[...,2])>45
    # glows and drops: just enough coverage to hold their color, so they melt into any dark background
    al=np.clip(np.maximum(lift-np.where(warm|(n in('fog','haze','mist','newMoon')),9,15),0)*1.12/np.maximum(255-bg.max(2),1),0,1)
    core=np.zeros((h,w),bool)
    if solid:                                    # clouds, suns, moons, bolts: opaque inside, even in the shade
        m=np.where(warm,a[...,0]>205,lift>42)
        core=nd.binary_fill_holes(nd.binary_closing(m,iterations=5))
        core=nd.binary_opening(core,iterations=9)
        al=np.maximum(al,G(nd.binary_erosion(core,iterations=2).astype(np.float32),1.6))
    rgb=np.where(al[...,None]>.02,(a-(1-al[...,None])*bg)/np.maximum(al[...,None],.02),0)
    # edge fade so no crop edge ever shows
    yy,xx=np.mgrid[0:h,0:w];e=np.minimum(np.minimum(xx,w-1-xx),np.minimum(yy,h-1-yy))
    al=al*np.clip(e/10,0,1)
    al[:70,-70:]*=np.where(np.add.outer(np.arange(70),-np.arange(70)+69)[:, ::1]<60,0,1) if n in('severeTstorms','nightSnow') else 1
    lb,k=nd.label(al>.05);sz=nd.sum(al,lb,range(1,k+1))
    al=np.where((lb>0)&np.isin(lb,[j+1 for j,v in enumerate(sz) if v<45]),0,al)
    matte.core=core
    return np.dstack([np.clip(rgb,0,255),al*255]).astype(np.uint8)
def fit(m,size=256,box=240,thr=38,scale=1.):
    al=m[...,3]>thr;lab,k=nd.label(al);sz=nd.sum(al,lab,range(1,k+1)) if k else []
    keep=np.isin(lab,[i+1 for i,s in enumerate(sz) if s>60]);ys,xs=np.where(keep)
    x0,x1,y0,y1=xs.min(),xs.max()+1,ys.min(),ys.max()+1
    k=min(box/(x1-x0),box/(y1-y0))*scale;f=m.astype(np.float32)/255;f[...,:3]*=f[...,3:]
    pad=int(size/k)+4;f=np.pad(f,((pad,pad),(pad,pad),(0,0)));cx,cy=(x0+x1)/2+pad,(y0+y1)/2+pad;r=size/2/k
    im=Image.fromarray((f*255+.5).astype(np.uint8),'RGBa').resize((size,size),Image.LANCZOS,box=(cx-r,cy-r,cx+r,cy+r))
    return im.convert('RGBA')

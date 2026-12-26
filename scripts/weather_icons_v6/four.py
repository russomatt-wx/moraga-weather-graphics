import numpy as np
from PIL import Image,ImageDraw
im=Image.open('/root/.claude/uploads/966fad08-d59d-50db-9009-8cbb04a8941a/e3ea8216-image.png').convert('RGBA')
a=np.asarray(im).astype(np.float32)/255;al=np.clip((a[...,3]-.04)/.95,0,1)
p=np.dstack([a[...,:3]*al[...,None],al]);N={'rain':(0,0),'heavyRain':(0,1),'tstorms':(1,0),'mostlyCloudy':(1,1)}
for n,(r,c) in N.items():
    q=p[r*640:(r*640+640 if r==0 else 1254),c*622:(622 if c==0 else 1254)]
    ys,xs=np.where(q[...,3]>.15);b=q[ys.min():ys.max()+1,xs.min():xs.max()+1];h,w=b.shape[:2];z=1024;k=(z*.95)/max(h,w)
    i=Image.fromarray((b*255+.5).astype(np.uint8),'RGBa').resize((round(w*k),round(h*k)),3);o=Image.new('RGBa',(z,z));o.paste(i,((z-i.width)//2,(z-i.height)//2))
    o=o.resize((256,256),Image.LANCZOS).convert('RGBA');o.save(f'out3/{n}.png');o.save(f'out3/{n}.webp',quality=92,method=6);print(n,w,h)
W=Image.new('RGBA',(1360,860),(10,32,56,255))
for x,n in enumerate(N):
    for y,d in enumerate(('out2','out3')):
        i=Image.open(f'{d}/{n}.png').convert('RGBA');W.alpha_composite(i,(30+x*335,10+y*280))
        s=i.resize((138,138),Image.LANCZOS);W.alpha_composite(s,(20+x*335+y*155,600))
W.convert('RGB').save('four.png')

import numpy as np;from PIL import Image
z=np.load('mos.npz');v=z['vs'].copy();v[~np.isfinite(v)]=600;v=v[::-1];lv=np.clip(np.round(np.log(np.clip(v,150,1000)/150)/np.log(1000/150)*31),0,31).astype('u1')
im=Image.fromarray(lv*8,'L').quantize(32) if False else Image.fromarray(lv*8);im.save('ground.png',optimize=True);import os;print(im.size,os.path.getsize('ground.png'),'lat',z['la'][0],z['la'][-1],'lon',z['lo'][0],z['lo'][-1])

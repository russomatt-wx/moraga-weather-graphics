import ncnn,numpy as np,time,sys
from PIL import Image
def net(n):
    x=ncnn.Net();x.opt.use_vulkan_compute=False;x.opt.num_threads=4;x.opt.use_fp16_arithmetic=x.opt.use_fp16_storage=x.opt.use_bf16_storage=False
    x.load_param(f'm/models/{n}.param');x.load_model(f'm/models/{n}.bin');return x
def up(x,im):
    a=np.ascontiguousarray(np.asarray(im.convert('RGB')))
    m=ncnn.Mat.from_pixels(a,ncnn.Mat.PixelType.PIXEL_RGB,im.width,im.height);m.substract_mean_normalize([],[1/255]*3)
    e=x.create_extractor();e.input('data',m);r,o=e.extract('output')
    return Image.fromarray((np.clip(np.array(o).transpose(1,2,0),0,1)*255).astype(np.uint8))

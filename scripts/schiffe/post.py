# Gischt um den Rumpf + webp
import sys,glob,os
import numpy as np
from PIL import Image,ImageFilter
rng=np.random.default_rng(3); src,dst=sys.argv[1:3]
for f in sorted(glob.glob(src+'/*-?.png')):
    im=Image.open(f).convert('RGBA'); a=np.array(im)[...,3]; w,h=im.size; u=h/112
    solid=Image.fromarray(((a>248)*255).astype('uint8'))
    near=np.array(solid.filter(ImageFilter.GaussianBlur(3*u))).astype(float)/255; far=np.array(solid.filter(ImageFilter.GaussianBlur(7*u))).astype(float)/255
    def noise(s): return np.array(Image.fromarray((rng.random((max(2,int(h/s)),max(2,int(w/s))))*255).astype('uint8')).resize((w,h),Image.BICUBIC)).astype(float)/255
    n=.55*noise(9*u)+.45*noise(4*u)
    foam=np.clip(near*1.5,0,1)*np.clip((n-.28)*2.6,0,1)*.85+np.clip(far*1.6,0,1)*np.clip((n-.5)*3,0,1)*.35
    foam=np.clip(foam,0,.9)
    base=np.zeros((h,w,4),'uint8'); base[...,:3]=(226,240,248); base[...,3]=(foam*255).astype('uint8')
    out=Image.alpha_composite(Image.fromarray(base),im)
    out.save(os.path.join(dst,os.path.basename(f)[:-4]+'.webp'),quality=82,method=6)

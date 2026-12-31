import glob,numpy as np
# one ground-stiffness grid from the official maps, median where they overlap
la=np.arange(31,43.01,1/60);lo=np.arange(-126.5,-112.99,1/60);S=[]
for f in sorted(glob.glob('*.npz')):
  if f=='mos.npz':continue
  z=np.load(f)
  if not z['vs'].size:continue
  y,x,v=z['lat'],z['lon'],z['vs'];i=np.abs(y[:,None]-la).argmin(0);j=np.abs(x[:,None]-lo).argmin(0)
  g=v[np.ix_(i,j)].copy();g[(la<y.min()-.01)|(la>y.max()+.01)]=np.nan;g[:,(lo<x.min()-.01)|(lo>x.max()+.01)]=np.nan;S.append((f,g))
A=np.stack([g for _,g in S]);med=np.nanmedian(A,0);n=np.isfinite(A).sum(0);print('coverage',np.isfinite(med).mean().round(3),'maps',len(S))
for f,g in S:
  k=np.isfinite(g)&(abs(med-600)>1);r=np.log(g[k]/med[k]);print(f[:26],k.sum(),'diff',np.median(r).round(3),'abs',np.abs(r).mean().round(3),end=' | ')
np.savez_compressed('mos.npz',la=la,lo=lo,vs=med.astype('f4'));print()
for nm,a,b in(('SF bay mud Foster City',37.555,-122.26),('Twin Peaks',37.75,-122.45),('Moraga',37.835,-122.13),('San Jose',37.33,-121.89),('Yosemite',37.74,-119.57),('El Centro',32.79,-115.56),('Sacramento',38.58,-121.49)):print(nm,med[abs(la-a).argmin(),abs(lo-b).argmin()].round())

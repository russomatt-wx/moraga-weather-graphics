from PIL import Image,ImageDraw,ImageFilter
import numpy as np, json,math
from scipy.ndimage import gaussian_filter
import contourpy
from pathlib import Path
import argparse,tempfile,urllib.request
# Development-only asset builder: fetches public USGS and Natural Earth
# geodata on demand, not part of production page publication.
parser=argparse.ArgumentParser(description="Rebuild Earthquake Watch elevation tint and contours")
parser.add_argument("--input-dir",type=Path,help="Optional cached raw exports; otherwise download documented sources")
parser.add_argument("--output-dir",type=Path,help="Output folder (defaults to earthquakes-data)")
args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
out=args.output_dir or root/"earthquakes-data"
out.mkdir(parents=True,exist_ok=True)
data=json.loads((root/"earthquakes-data"/"relief.json").read_text())
temp=tempfile.TemporaryDirectory(prefix="dwl-terrain-") if args.input_dir is None else None
cache=args.input_dir or Path(temp.name)
cache.mkdir(parents=True,exist_ok=True)
land_url="https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson"
def download(url,target):
    if not target.exists():urllib.request.urlretrieve(url,target)
    return target
land=json.loads(download(land_url,cache/"land.json").read_text())["features"]
sources={name:data[i]["elevationSource"] for i,name in enumerate(["wide","bay"])}
for i,name in enumerate(["wide","bay"]):
    download(data[i]["source"],cache/["california-wide-relief-merc.png","bay-relief-merc.png"][i])
    download(sources[name],cache/(name+"-dem.tif"))
def merc(lon,lat):return lon*20037508.342789244/180,6378137*math.log(math.tan(math.pi/4+math.radians(lat)/2))
stops=np.array([0,100,350,700,1200,1800,2500,3500,4500],float)
colors=np.array([[51,78,72],[55,83,75],[66,87,77],[82,97,82],[101,110,94],[121,120,100],[143,132,112],[170,156,133],[190,180,159]],float)
new=[]
for i,d in enumerate(data):
 name=['wide','bay'][i];raw=cache/['california-wide-relief-merc.png','bay-relief-merc.png'][i]
 source=np.asarray(Image.open(raw).convert('L')).astype(float);dem=np.asarray(Image.open(cache/(name+'-dem.tif'))).astype(float);H,W=dem.shape
 assert source.shape==dem.shape
 [[lat0,lon0],[lat1,lon1]]=d['bounds'];x0,y0=merc(lon0,lat0);x1,y1=merc(lon1,lat1)
 def p(lon,lat):
  x,y=merc(lon,max(-85,min(85,lat)));return ((x-x0)/(x1-x0)*W,(y1-y)/(y1-y0)*H)
 mask=Image.new('L',(W,H));md=ImageDraw.Draw(mask)
 for f in land:
    g=f['geometry'];ps=g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
    for poly in ps:
      ring=poly[0];xs=[v[0] for v in ring];ys=[v[1] for v in ring]
      if max(xs)<lon0 or min(xs)>lon1 or max(ys)<lat0 or min(ys)>lat1:continue
      md.polygon([p(*v[:2]) for v in ring],fill=255)
      for hole in poly[1:]:md.polygon([p(*v[:2]) for v in hole],fill=0)
 landmask=np.array(mask)>0
 valid=np.isfinite(dem)&(dem>=-100)&(dem<= (1600 if name=='bay' else 4800))&landmask
 safe=np.where(valid,np.clip(dem,0,4500),0)
 # Smooth only for hillshade derivative, not for elevation colors. Invalid DEM
 # pixels remain neutral and are excluded from the contours.
 smooth=gaussian_filter(safe,.85)/(gaussian_filter(valid.astype(float),.85)+1e-6)
 latitude=2*np.arctan(np.exp((y1-(np.arange(H)+.5)/H*(y1-y0))/6378137))-np.pi/2
 px=(x1-x0)/W*np.cos(latitude)[:,None];py=(y1-y0)/H*np.cos(latitude)[:,None]
 dy,dx=np.gradient(smooth);dx=dx/np.maximum(1,px)*1.4;dy=dy/np.maximum(1,py)*1.4
 shade=(.5*dx+.5*dy+.7071)/np.sqrt(1+dx*dx+dy*dy)
 hill=np.clip((source-209)/46,0,1)**.9
 # Emphasize ridge and valley contrasts while retaining the true USGS shaded
 # relief and terrain-derived NW illumination. Muted hypsometric tint.
 fac=np.clip(.56+.68*hill+.79*(shade-.7071),.40,1.49)
 fac=np.where(valid,fac,.6+.65*hill)
 base=np.stack([np.interp(safe,stops,colors[:,j]) for j in range(3)],axis=-1)
 base=np.where(valid[:,:,None],base,np.array([65,79,77])[None,None,:])
 rgb=np.clip(base*fac[:,:,None],0,255).astype(np.uint8);tile=Image.fromarray(rgb)
 ocean=Image.new('RGB',(W,H),'#0a1c2b');ocean.paste(tile,(0,0),mask)
 # Render a crisp but restrained coastline; matching vector boundaries remain
 # separately available in the existing basemap.
 file=['california-topography.jpg','bay-topography.jpg'][i]
 ocean.save(out/file,quality=85,optimize=True,progressive=True)
 d={**d,'file':file,'elevationSource':sources[name],'attribution':'USGS 3DEP elevation and shaded relief; Natural Earth land mask; Diablo Labs colorization'}
 if name=='bay':
  cg=contourpy.contour_generator(z=np.ma.masked_array(smooth,mask=~valid),line_type='Separate')
  contour=Image.new('RGBA',(W,H));cd=ImageDraw.Draw(contour)
  count=0
  for l in range(100,1300,100):
   for pts in cg.lines(l):
    if len(pts)<12:continue
    count+=1;cd.line([tuple(p) for p in pts],fill=(229,216,181,115 if l%500==0 else 64),width=2 if l%500==0 else 1)
  contour.save(out/'bay-contours.png',optimize=True)
  d['contoursFile']='bay-contours.png';d['contourIntervalMeters']=100
  print('Contours',count)
 new.append(d)
 print(name,'land',np.sum(landmask),'valid land',np.sum(valid),'elevation max',np.max(safe),file,flush=True)
(out/'relief.json').write_text(json.dumps(new,separators=(',',':'))+'\n')
if temp is not None:temp.cleanup()

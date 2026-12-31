import json,csv,numpy as np,pt,collections,os,shutil
from fit import W,fit as lf
R='/home/user/moraga-weather-graphics/';hc=lf(W,'O',1);print('line',hc[0],hc[1].round(4).tolist())
D=os.path.join(R,'earthquakes-data');os.makedirs(D,exist_ok=True)
out={};K=np.pi/180
def add(i,lat,lon,rows):
  s=[]
  for x,y,v,w in rows:
    if v<2 or v>10 or not(31<=y<=43 and -126.5<=x<=-113):continue
    if np.hypot((x-lon)*np.cos(y*K),y-lat)*111.19>250:continue
    s.append([round(y,2),round(x,2),round(v,1),w])
  s.sort(key=lambda r:(r[3],-r[2]));s=s[:250]
  if len(s)>=2:out[i]=s
for q in json.load(open('noaa.json')):
  if q['map'] or q['mag']>=7:continue
  add(q['id'],q['lat'],q['lon'],[(r[0],r[1],r[2],1.1 if q['year']<1932 else .7) for r in q['obs']])
A={f['id']:f for f in json.load(open('all.json'))};n=0
for i,o in json.load(open('dyfi.json')).items():
  if i in out:continue
  x,y,_=A[i]['geometry']['coordinates'];add(i,y,x,[(r[0],r[1],r[2],.4 if r[3]>=10 else .55 if r[3]>=3 else .8) for r in o]);n+=i in out
from places import place
HAND={'CARRIZO':(32.87,-116.08),'PARADISE VALLEY':(32.69,-117.07)}   # placed from the USGS account, Professional Paper 1527
def pick(y,m,d=None,skip=()):
  s={}
  for r in csv.DictReader(open('../noaa/sheet1.xml.csv')):
    if r['YEAR']==y and r['MONTH']==m and r['MMI'] and r['CITY_LAT'] and r['STATE'] in('CA','NV','AZ','') and r['CITY'] not in skip:
      p=HAND.get(r['CITY']) or place(r['CITY'],r['STATE'],float(r['CITY_LAT']),float(r['CITY_LON']))
      if p:s[r['CITY']]=(p[1],p[0],float(r['MMI']),1.1)
  print(y,s);return list(s.values())
add('cdmg18920224072000000',32.55,-115.65,pick('1892.0','2.0'))
add('official18380625200000000',37.3,-122.15,pick('1838.0','6.0',skip=('SAN FRANCISCO REGION',))+[(-121.89,36.60,6,1.1)])
s=json.dumps({'source':'NOAA NCEI/WDS U.S. Earthquake Intensity Database 1638-1985; USGS Did You Feel It?','reports':out},separators=(',',':'));open(D+'/shaking-reports.json','w').write(s);shutil.copy('ground.png',D+'/shaking-ground.png')
import gzip;print(len(out),'quakes',sum(map(len,out.values())),'reports',len(s),'bytes, gz',len(gzip.compress(s.encode())),'dyfi quakes',n)

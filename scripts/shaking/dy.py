import json,urllib.request,concurrent.futures as cf
g=lambda u:json.loads(urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'DiabloWeatherLab/1.0'}),timeout=25).read())
A=[f for f in json.load(open('all.json')) if 'shakemap' not in f['properties']['types'] and ',dyfi,' in f['properties']['types'] and f['properties']['mag']<7]
def one(f):
  try:
    c=g(f"https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&eventid={f['id']}")['properties']['products']['dyfi'][0]['contents'];k=[k for k in('dyfi_geo_1km.geojson','dyfi_geo_10km.geojson') if k in c]
    if not k:return f['id'],None,sorted(c)[:8]
    o=[]
    for z in g(c[k[0]]['url'])['features']:
      p=z['properties'];r=z['geometry']['coordinates'][0];x=sum(a[0] for a in r[:4])/4;y=sum(a[1] for a in r[:4])/4;o.append([round(x,3),round(y,3),p['cdi'],p['nresp']])
    return f['id'],o,k[0]
  except Exception as e:return f['id'],None,str(e)[:60]
with cf.ThreadPoolExecutor(8) as p:R=list(p.map(one,A))
json.dump({i:o for i,o,_ in R if o},open('dyfi.json','w'));print(len(A),sum(bool(o) for _,o,_ in R),[x for x in R if not x[1]][:4])

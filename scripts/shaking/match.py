import csv,json,datetime as dt,math,collections,sys
from places import place,n as PN
def f(x):
  try:return float(x)
  except:return None
G=collections.defaultdict(list);src=collections.Counter();flag=collections.Counter()
for r in csv.DictReader(open('../noaa/sheet1.xml.csv')):
  a,o=f(r['CITY_LAT']),f(r['CITY_LON']);la,lo=f(r['LATITUDE']),f(r['LONGITUDE'])
  if la is None:la,lo=a,o
  if la is None or not(30<la<44 and -127<lo<-112):continue
  if a is not None and o is not None:
    pl=place(r['CITY'],r['STATE'],a,o)
    if pl is None:continue
    a,o=pl
  k=tuple(f(r[c]) for c in('YEAR','MONTH','DAY','HOUR','MINUTE','SECOND','LOCAL_TO_UTC'))+(la,lo,f(r['MAGNITUDE']))
  G[k].append((o,a,f(r['MMI']),r['CITY'],r['SOURCE'],r['UNPUB_OR_GROUPED_INT']))
ev=json.load(open('all.json'));E0=dt.datetime(1970,1,1);by=collections.defaultdict(list)
for e in ev:
  p=e['properties'];t=E0+dt.timedelta(milliseconds=p['time']);x,y,d=e['geometry']['coordinates'];q=dict(id=e['id'],t=t,mag=p['mag'],lat=y,lon=x,dep=d,place=p['place'],map='shakemap' in p['types']);by[t.date()].append(q)
off=collections.Counter();M=collections.defaultdict(list);un=0
for k,o in G.items():
  Y,mo,d,h,mi,s,z,la,lo,mg=k
  if not(Y and mo and d):un+=1;continue
  try:t=dt.datetime(int(Y),int(mo),int(d),int(h or 0),int(mi or 0),int(s or 0))
  except ValueError:un+=1;continue
  best=None
  for dd in(-1,0,1):
    for q in by.get((t+dt.timedelta(days=dd)).date(),[]):
      km=math.hypot((q['lon']-lo)*math.cos(la*math.pi/180),q['lat']-la)*111.2
      if km>120:continue
      if h is None:
        if dd==0 or q['t'].year<1900:c=2+km/60
        else:continue
      else:
        m=(q['t']-t).total_seconds()/60;c=min(abs(m),abs(m-60*(z or 0)),abs(m+60*(z or 0)));
        if c>(25 if q['t'].year<1932 else 4):continue
        off['utc' if c==abs(m) else 'local+' if c==abs(m-60*(z or 0)) else 'local-']+=1;c=c/3+km/60
      if best is None or c<best[0]:best=(c,q)
  if best:M[best[1]['id']]+=o
  else:un+=1
Q={q['id']:q for v in by.values() for q in v};out=[]
for i,o in M.items():
  q=dict(Q[i]);t=q.pop('t');q['time']=(t-E0).total_seconds()*1000;q['year']=t.year
  seen={}
  for x,y,v,c,s,g in o:
    if x is None or v is None or not 1<=v<=12:continue
    seen.setdefault((round(x,2),round(y,2)),[]).append((x,y,v,c,s,g))
  q['obs']=[max(v,key=lambda r:r[2]) if len(v)==1 else (v[0][0],v[0][1],sum(r[2] for r in v)/len(v),v[0][3],v[0][4],v[0][5]) for v in seen.values()];out.append(q)
json.dump(out,open('noaa.json','w'));print(dict(PN));print('groups',len(G),'unmatched',un,'time basis',off,'quakes',len(out))
N=[q for q in out if not q['map']];print('no USGS map, matched:',len(N),'with n+ reports',{n:sum(len(q['obs'])>=n for q in N) for n in(1,3,5,10,30,100)},'M5+ 10+',sum(len(q['obs'])>=10 and q['mag']>=5 for q in N))
print('with map & reports',sum(q['map'] and len(q['obs'])>=10 for q in out))
print(collections.Counter(r[4] for q in out for r in q['obs']).most_common(12),collections.Counter(r[5] for q in out for r in q['obs']).most_common(5))
for q in sorted(out,key=lambda q:q['time']):
  if q['id'] in('official18380625200000000','ushis92','ushis161','cdmg18920224072000000','ushis32','cdmg18121208150000000'):print(q['year'],q['mag'],q['place'],len(q['obs']),[(r[3],r[2]) for r in q['obs']][:40])
print([(k[0:3],k[7:],len(o),[(r[3],r[2]) for r in o][:12]) for k,o in G.items() if k[0] in(1812,1838)])

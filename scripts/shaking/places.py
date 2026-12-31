import json,collections,math
D='../noaa/gn/geonamescache/data/';G=collections.defaultdict(list)
for c in json.load(open(D+'cities500.json')).values():
  if c['countrycode']=='US':G[(c['name'].upper(),c['admin1code'])].append((c['population'],c['latitude'],c['longitude']))
CO={(c['name'].upper().replace(' COUNTY',''),c['state']) for c in json.load(open(D+'us_counties.json'))}
FIX=CO|{(n,'CA') for n in('FIREBAUGH','CHOWCHILLA','OAKHURST')}|{('WINNEMUCCA','NV')}
n=collections.Counter()
def place(city,st,lat,lon):   # corrected (lat, lon), or None when the location cannot be trusted
  g=G.get((city,st))
  if not g:n['not listed, kept']+=1;return lat,lon
  if min(math.hypot((lon-o)*88,(lat-a)*111) for _,a,o in g)<=12:n['ok']+=1;return lat,lon
  if (city,st) in FIX:n['corrected']+=1;_,a,o=max(g);return a,o
  n['dropped']+=1;return None

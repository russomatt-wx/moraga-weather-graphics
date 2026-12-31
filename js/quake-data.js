// Observed USGS earthquake catalog and ShakeMap products.
// https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php
// https://earthquake.usgs.gov/fdsnws/event/1/
// https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson_detail.php
// These bounds are rectangular study areas, not an administrative CA boundary.
// California includes offshore, bordering states and Mexico.
export const REGION_BOUNDS = Object.freeze({
  california: Object.freeze([31, -125, 43, -113]),
  bay: Object.freeze([36.65, -123.4, 38.85, -120.8]),
  eastBay: Object.freeze([37.35, -122.48, 38.25, -121.35]),
});
export const PERIODS = Object.freeze({day:86400000, week:604800000, month:2592000000});
export const HISTORY_START = Date.UTC(1769,0,1); // the first earthquake USGS lists here is from 1769
// Before instruments: times, places and magnitudes are estimated from what people wrote down.
export const INSTRUMENTAL_START = Date.UTC(1900,0,1);
export const HISTORY_MIN_MAG = 4;
export const DEFAULT_NEAR_KM = 25;
export const STALE_MS = 5 * 60 * 1000;
const USGS = 'https://earthquake.usgs.gov';
const EARTH_RADIUS = 6371.0088;
const number = (value) => (typeof value === 'number' && Number.isFinite(value)) ? value : null;
const parsedNumber = (value) => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value)) ? Number(value) : null;
const string = (value, fallback='') => typeof value === 'string' && value.trim() ? value : fallback;

function usgsURL(value, kind) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'earthquake.usgs.gov' || url.port || url.username || url.password) return null;
    if (kind === 'detail' && !(/^\/earthquakes\/feed\/v1\.0\/detail\/[\w.-]+\.geojson$/.test(url.pathname) || url.pathname === '/fdsnws/event/1/query')) return null;
    if (kind === 'event' && !/^\/earthquakes\/eventpage\/[\w.-]+(?:\/[^?#]*)?$/.test(url.pathname)) return null;
    if (kind === 'product' && !/^\/product\/shakemap\//.test(url.pathname)) return null;
    return url.href;
  } catch { return null; }
}

export function normalizeEvent(feature) {
  if (feature?.type !== 'Feature' || feature.geometry?.type !== 'Point' || !Array.isArray(feature.geometry.coordinates)) return null;
  const p = feature.properties;
  if (!p || !['earthquake',''].includes(string(p.type))) return null;
  const [lon,lat,depth] = feature.geometry.coordinates.map(number);
  const id = string(feature.id), time = number(p.time), updated = number(p.updated);
  if (!id || !/^[\w.-]+$/.test(id) || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat)>90 || Math.abs(lon)>180 || time === null || !Number.isFinite(new Date(time).getTime())) return null;
  // Preserve a reported negative depth and null unknown magnitudes; never coerce unknown values to zero.
  const mag = number(p.mag);
  return {
    id, lat, lon, depth:depth ?? null, mag,
    place:string(p.place,'Location unavailable'), time, updated,
    url:usgsURL(p.url,'event') || `${USGS}/earthquakes/eventpage/${encodeURIComponent(id)}`,
    detail:usgsURL(p.detail,'detail') || `${USGS}/fdsnws/event/1/query?format=geojson&eventid=${encodeURIComponent(id)}`,
    status:string(p.status), alert:['green','yellow','orange','red'].includes(p.alert)?p.alert:null,
    mmi:number(p.mmi), cdi:number(p.cdi), felt:number(p.felt),
    tsunami:p.tsunami === 1
  };
}

export function parseGeoJSON(payload) {
  if (payload?.type !== 'FeatureCollection' || !Array.isArray(payload.features)) throw new Error('Invalid USGS GeoJSON response');
  // Metadata.status is optional on bundled files but must not report an error.
  if (Number.isFinite(payload.metadata?.status) && payload.metadata.status >=400) throw new Error('USGS reported an error');
  const eventMap = new Map();
  let invalidCount=0;
  for (const feature of payload.features) {
    const event=normalizeEvent(feature);
    if (!event) { invalidCount++; continue; }
    const previous=eventMap.get(event.id);
    if (!previous || (event.updated ?? event.time) >= (previous.updated ?? previous.time)) eventMap.set(event.id,event);
  }
  const events=[...eventMap.values()].sort((a,b)=>b.time-a.time || a.id.localeCompare(b.id));
  const generated=number(payload.metadata?.generated);
  return {events,generated,invalidCount};
}
export function freshness(generated, now=Date.now()) {
  const timestamp=number(generated);
  if (timestamp === null || !Number.isFinite(new Date(timestamp).getTime()) || timestamp > now+STALE_MS) return {stale:true,ageMs:null,label:'Source time unavailable'};
  const ageMs=Math.max(0,now-timestamp);
  const stale=ageMs>STALE_MS;
  return {stale,ageMs,label:stale?'Feed delayed':'Feed current'};
}
async function getJSON(url,{fetchImpl=fetch,signal,timeoutMs=15000,emptyOK=false}={}) {
  let controller = typeof AbortController==='function' ? new AbortController() : null;
  let timer;
  const abort = () => controller?.abort(signal?.reason);
  if(signal?.aborted) abort();
  if(controller) {
    signal?.addEventListener('abort',abort,{once:true});
    timer=setTimeout(()=>controller.abort(),timeoutMs);
  }
  try {
    const response=await fetchImpl(url,{signal: controller?.signal ?? signal,cache:'no-store',headers:{Accept:'application/json'}});
    if(response.status===204 && emptyOK) return {type:'FeatureCollection',features:[],metadata:{generated:Date.now()}};
    if(!response.ok) throw new Error(`USGS request failed (HTTP ${response.status})`);
    return await response.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort',abort);
  }
}

export async function loadRecent({period='day',fetchImpl=fetch,signal,now=Date.now()}={}) {
  if (!Object.hasOwn(PERIODS,period)) throw new RangeError('Unknown earthquake period');
  const payload=await getJSON(`${USGS}/earthquakes/feed/v1.0/summary/all_${period}.geojson`,{fetchImpl,signal});
  const parsed=parseGeoJSON(payload);
  const health=freshness(parsed.generated,now);
  // The feed's actual generation time defines the observation window. This avoids
  // suggesting that a stale feed proves quiet conditions up through the present.
  const end=parsed.generated === null || parsed.generated>now+STALE_MS ? null : parsed.generated;
  const start=end===null?null:end-PERIODS[period];
  const events=parsed.events.filter(e=>inRegion(e,'california') && (start===null || e.time>=start && e.time<=end));
  return {...parsed, ...health, events,start,end,period, source:'USGS live feed'};
}

export function parseHistorySnapshot(payload) {
  const parsed=parseGeoJSON(payload);
  let end = number(payload.metadata?.catalogEnd);
  try {
    const url=new URL(payload.metadata?.url);
    if(url.hostname==='earthquake.usgs.gov' && url.pathname==='/fdsnws/event/1/query'){
      const requestedEnd=Date.parse(url.searchParams.get('endtime'));
      if(end===null && Number.isFinite(requestedEnd))end=requestedEnd;
    }
  } catch {}
  // Prefer explicit query end; an export date is not a coverage guarantee.
  const queryEnd=end;
  return {...parsed,events:parsed.events.filter(e=>inRegion(e,'california') && e.mag!==null && e.mag>=HISTORY_MIN_MAG && e.time>=HISTORY_START && (queryEnd===null || e.time <= queryEnd)), start:HISTORY_START,end:queryEnd,complete:queryEnd!==null,stale:true,source:'Saved USGS catalog snapshot',label:'Saved catalog — not a live query'};
}

const sameQuake=(a,b)=>Math.abs(a.time-b.time)<3000 && Math.abs(a.lat-b.lat)<.3 && Math.abs(a.lon-b.lon)<.3;
// Newer records replace saved ones by id, and by origin when USGS has since given the earthquake another preferred id.
export function mergeHistory(saved,changes) {
  const ids=new Set(changes.map(e=>e.id));
  return [...saved.filter(e=>!ids.has(e.id) && !changes.some(c=>sameQuake(e,c))),...changes].sort((a,b)=>b.time-a.time);
}
// The full query takes USGS 10-15 s. With a snapshotUrl the saved catalog goes to onSnapshot at once and
// USGS is asked only for records added or revised since it was saved. The full query runs when that cannot be complete.
export async function loadHistory({fetchImpl=fetch,signal,now=Date.now(),pageSize=5000,maxPages=4,snapshotUrl,onSnapshot}={}) {
  if(!Number.isInteger(pageSize)||pageSize<1||pageSize>20000||!Number.isInteger(maxPages)||maxPages<1) throw new RangeError('Invalid page limit');
  const [south,west,north,east]=REGION_BOUNDS.california;
  const params=new URLSearchParams({
    format:'geojson',starttime:new Date(HISTORY_START).toISOString(),
    endtime:new Date(now).toISOString(),minmagnitude:String(HISTORY_MIN_MAG),eventtype:'earthquake',
    minlatitude:String(south),maxlatitude:String(north),minlongitude:String(west),maxlongitude:String(east),
    orderby:'time-asc',limit:String(pageSize),nodata:'204'
  });
  const inScope=e=>inRegion(e,'california') && e.mag!==null && e.mag>=HISTORY_MIN_MAG && e.time>=HISTORY_START && e.time<=now;
  const query=()=>getJSON(`${USGS}/fdsnws/event/1/query?${params}`,{fetchImpl,signal,emptyOK:true,timeoutMs:22000});
  let snapshot=null,snapshotError=null;
  if(snapshotUrl) {
    try { snapshot=parseHistorySnapshot(await getJSON(snapshotUrl,{fetchImpl,signal})); }
    catch(error) { if(signal?.aborted) throw error; snapshotError=error; }
    if(snapshot) onSnapshot?.(snapshot);
  }
  try {
    if(snapshot?.complete && snapshot.events.length) {
      params.set('updatedafter',new Date(Math.min(snapshot.end,snapshot.generated ?? snapshot.end)).toISOString());
      const page=await query(),parsed=parseGeoJSON(page);
      if(page.features.length < pageSize) return {events:mergeHistory(snapshot.events,parsed.events.filter(inScope)),generated:parsed.generated ?? now,start:HISTORY_START,end:now,complete:true,invalidCount:snapshot.invalidCount+parsed.invalidCount,stale:false,source:'Saved USGS catalog, updated from USGS ComCat',label:'Catalog query complete'};
      params.delete('updatedafter');
    }
    let complete=false,generated=null,invalidCount=0;
    const all=new Map();
    for(let i=0;i<maxPages;i++) {
      params.set('offset',String(i*pageSize+1));
      const page=await query();
      const parsed=parseGeoJSON(page);
      generated=parsed.generated ?? generated;
      invalidCount+=parsed.invalidCount;
      let newCount=0;
      for(const e of parsed.events) {
        if(!all.has(e.id)) newCount++;
        if(!all.has(e.id)||(e.updated ?? e.time)>=(all.get(e.id).updated ?? all.get(e.id).time)) all.set(e.id,e);
      }
      if(page.features.length < pageSize){ complete=true; break; }
      if(newCount === 0) break;
    }
    return {events:[...all.values()].filter(inScope).sort((a,b)=>b.time-a.time),generated,start:HISTORY_START,end:now,complete,invalidCount,stale:false,source:'USGS ComCat query',label:complete?'Catalog query complete':'Partial catalog result — page limit or duplicate results reached'};
  } catch(error) {
    if(signal?.aborted || !snapshotUrl) throw error;
    if(snapshot) return {...snapshot,fallbackReason:error.message};
    throw new Error(`USGS catalog unavailable; saved catalog unavailable (${snapshotError?.message})`);
  }
}
export function inRegion(event,region='california') {
  const [south,west,north,east]=REGION_BOUNDS[region] || REGION_BOUNDS.california;
  return Number.isFinite(event?.lat) && Number.isFinite(event?.lon) && event.lat>=south && event.lat<=north && event.lon>=west && event.lon<=east;
}
export function filterEvents(events,{region='california',minMagnitude=2.5,fault=null,nearKm=DEFAULT_NEAR_KM}={}) {
  if (minMagnitude!==null && !Number.isFinite(minMagnitude)) throw new RangeError('Invalid minimum magnitude');
  return events.filter(e=>inRegion(e,region) &&
    (minMagnitude===null || (e.mag!==null && Number.isFinite(e.mag) && e.mag>=minMagnitude)) &&
    (!fault || withinFaultKm(e,fault,nearKm)));
}
const rad=d=>d*Math.PI/180;
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
export function distanceKm(lat1,lon1,lat2,lon2) {
  const a=Math.sin(rad(lat2-lat1)/2)**2+Math.cos(rad(lat1))*Math.cos(rad(lat2))*Math.sin(rad(lon2-lon1)/2)**2;
  return 2*EARTH_RADIUS*Math.asin(Math.sqrt(clamp(a,0,1)));
}
function bearing(lat1,lon1,lat2,lon2) {
  return Math.atan2(Math.sin(rad(lon2-lon1))*Math.cos(rad(lat2)),
    Math.cos(rad(lat1))*Math.sin(rad(lat2))-Math.sin(rad(lat1))*Math.cos(rad(lat2))*Math.cos(rad(lon2-lon1)));
}
// Shortest great-circle distance to a catalog point from each finite fault segment.
// Surface epicentral proximity only; no inference about a rupture's causative fault,
// subsurface fault geometry, or future earthquake probability.
function segmentDistance(event,a,b) {
  const [lon1,lat1]=a,[lon2,lat2]=b;
  if(![lon1,lat1,lon2,lat2].every(Number.isFinite))return Infinity;
  const length=distanceKm(lat1,lon1,lat2,lon2)/EARTH_RADIUS;
  const p=distanceKm(lat1,lon1,event.lat,event.lon)/EARTH_RADIUS;
  if(length<1e-10)return p*EARTH_RADIUS;
  const diff=bearing(lat1,lon1,event.lat,event.lon)-bearing(lat1,lon1,lat2,lon2);
  const along=Math.atan2(Math.sin(p)*Math.cos(diff),Math.cos(p));
  if(along<0 || along>length) return Math.min(p*EARTH_RADIUS,distanceKm(lat2,lon2,event.lat,event.lon));
  return Math.abs(Math.asin(clamp(Math.sin(p)*Math.sin(diff),-1,1)))*EARTH_RADIUS;
}
// Coarse spherical-cap rejection avoids evaluating every segment's great-circle
// distance for every historical event. A cap centered on a segment endpoint
// with radius=segment length+threshold is conservative by triangle inequality.
const MASK_CACHE=new WeakMap();
function preparedFault(fault,nearKm) {
  const cached=MASK_CACHE.get(fault);
  if(cached?.nearKm===nearKm)return cached.segments;
  const segments=[];
  function visit(g) {
    if(!g)return;
    if(g.type==='FeatureCollection') {g.features.forEach(visit);return;}
    if(g.type==='Feature'){visit(g.geometry);return;}
    if(g.type==='GeometryCollection'){g.geometries.forEach(visit);return;}
    const lines=g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[];
    for(const points of lines)for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i];
      if(![a[0],a[1],b[0],b[1]].every(Number.isFinite))continue;
      const cap=(distanceKm(a[1],a[0],b[1],b[0])+nearKm)/EARTH_RADIUS;
      const latCap=cap*180/Math.PI;
      const lonCap=Math.abs(a[1])+latCap>=90?180:Math.asin(clamp(Math.sin(cap)/Math.cos(rad(a[1])),-1,1))*180/Math.PI;
      segments.push({a,b,latCap,lonCap});
    }
  }
  visit(fault);
  MASK_CACHE.set(fault,{nearKm,segments});
  return segments;
}
export function withinFaultKm(event,fault,nearKm=DEFAULT_NEAR_KM) {
  if(!Number.isFinite(nearKm)||nearKm<0||!Number.isFinite(event?.lat)||!Number.isFinite(event?.lon)||!fault)return false;
  for(const {a,b,latCap,lonCap} of preparedFault(fault,nearKm)){
    if(Math.abs(event.lat-a[1])>latCap+1e-9)continue;
    const diff=Math.abs(((event.lon-a[0]+540)%360)-180);
    if(diff>lonCap+1e-9)continue;
    if(segmentDistance(event,a,b)<=nearKm)return true;
  }
  return false;
}
export function distanceToFaultKm(event,fault) {
  if (!Number.isFinite(event?.lat) || !Number.isFinite(event?.lon) || !fault) return Infinity;
  if (fault.type==='FeatureCollection') return fault.features.reduce((nearest,f)=>Math.min(nearest,distanceToFaultKm(event,f)),Infinity);
  if (fault.type==='GeometryCollection') return fault.geometries.reduce((nearest,g)=>Math.min(nearest,distanceToFaultKm(event,g)),Infinity);
  const g=fault.type==='Feature'?fault.geometry:fault;
  if (!g) return Infinity;
  const lines=g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[];
  let nearest=Infinity;
  for(const points of lines) {
    for(let i=1;i<points.length;i++)nearest=Math.min(nearest,segmentDistance(event,points[i-1],points[i]));
  }
  return nearest;
}

// A few USGS maps of old quakes were drawn for another place than the quake's own USGS location (1922 Parkfield: 198 km off, near Oxnard)
// or for a very different size. Those are not shown.
const MAP_OFF_KM=40,MAP_OFF_MAG=.8;
function misplaced(payload,p){
  const [lon,lat]=payload.geometry?.coordinates||[],la=parsedNumber(p.latitude),lo=parsedNumber(p.longitude),mag=parsedNumber(p.magnitude),own=payload.properties.mag;
  return la!==null&&lo!==null&&Number.isFinite(lat)&&Number.isFinite(lon)&&distanceKm(lat,lon,la,lo)>MAP_OFF_KM||mag!==null&&Number.isFinite(own)&&Math.abs(mag-own)>=MAP_OFF_MAG;
}
export function parseShakeMap(payload) {
  const maps=payload?.properties?.products?.shakemap;
  if(!Array.isArray(maps))return null;
  // Respect the USGS preferred product order, but skip deleted products and
  // products without a true intensity overlay and its own official legend.
  for(const product of [...maps].sort((a,b)=>(parsedNumber(b.preferredWeight)??0)-(parsedNumber(a.preferredWeight)??0))) {
    if(product?.status==='DELETE' || !product?.properties || !product.contents)continue;
    const p=product.properties;
    if(misplaced(payload,p))continue;
    const south=parsedNumber(p['minimum-latitude']),west=parsedNumber(p['minimum-longitude']);
    const north=parsedNumber(p['maximum-latitude']),east=parsedNumber(p['maximum-longitude']);
    if ([south,west,north,east].some(v=>v===null) || south>=north || west>=east || south < -90 || north > 90 || west < -180 || east > 180)continue;
    // Older products call the overlay ii_overlay.png and carry no legend file; the colors are the same.
    const current=product.contents['download/intensity_overlay.png'],older=!current&&product.contents['download/ii_overlay.png'];
    const imageUrl=usgsURL((current||older)?.url,'product');
    const legendUrl=usgsURL(product.contents['download/mmi_legend.png']?.url,'product');
    if(!imageUrl || (!legendUrl && !older))continue;
    const worldUrl=usgsURL(product.contents['download/intensity_overlay.pngw']?.url,'product');
    return {imageUrl,legendUrl,worldUrl,bounds:[[south,west],[north,east]],source:string(product.source,'USGS'),updated:number(product.updateTime),
      maxMMI:parsedNumber(p.maxmmi),status:string(p['review-status'] || p['map-status']),
      detailUrl:usgsURL(payload.properties?.url,'event')};
  }
  return null;
}
export async function loadShakeMap(event,{fetchImpl=fetch,signal}={}) {
  const detail=usgsURL(event?.detail,'detail');
  if(!detail)throw new Error('No verified USGS event detail URL');
  const payload=await getJSON(detail,{fetchImpl,signal});
  return parseShakeMap(payload);
}

// The summary feed is refreshed by USGS once per minute. Keep the polling
// lifecycle explicit so hidden tabs stop network work and wake immediately.
// The caller owns pending-request cancellation and current mode/filter state.
export function createRecentPoller({refresh,isVisible,shouldPoll=()=>true,intervalMs=60000,schedule=setInterval,cancel=clearInterval}={}){
  if(typeof refresh!=='function'||typeof isVisible!=='function'||!Number.isFinite(intervalMs)||intervalMs<=0)throw new TypeError('Invalid polling configuration');
  let timer=null,active=false;
  const clear=()=>{if(timer!==null){cancel(timer);timer=null;}};
  const tick=()=>{if(active&&isVisible()&&shouldPoll())return refresh();};
  const sync=(immediate=false)=>{if(!active)return;if(!isVisible()){clear();return;}if(immediate){clear();tick();}if(timer===null)timer=schedule(tick,intervalMs);};
  return {start(){if(active)return;active=true;sync();},visibilityChanged(){sync(isVisible());},wake(){sync(true);},stop(){active=false;clear();}};
}

// Two response windows may be identical even though metadata.generated moved
// forward by a minute. Retain the existing marker/list DOM in that case.
export function sameRecentEvents(a,b){
  if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length)return false;
  const fields=['id','lat','lon','depth','mag','place','time','updated','status','felt','mmi','cdi','alert','tsunami','url','detail'];
  return a.every((e,i)=>fields.every(k=>e[k]===b[i]?.[k]));
}

// Cartographic size is a bounded, continuous screen-radius scale of the
// reported earthquake magnitude. It is deliberately not physical energy,
// rupture size, shaking intensity, or a radius of earthquake impacts.
// From M5 up, each whole magnitude is about 1.35-1.4 times as wide as the one below, in Recent and History alike.
// Below M7 the dots are drawn smaller on a statewide map, so faults and names stay readable, and reach full size by zoom 10.
export function magnitudeMarkerRadius(magnitude,zoom=10){
  if(!Number.isFinite(magnitude))return 3;
  const full=2.6+.62*Math.exp(.41*magnitude);
  const wide=magnitude>=7?1:magnitude>6.7?.72+.28*(magnitude-6.7)/.3:.72+.18*Math.max(0,Math.min(1,(5-magnitude)/2.5));
  const near=Math.max(0,Math.min(1,((Number.isFinite(zoom)?zoom:6)-6.5)/3.5));
  return Math.max(3,Math.min(22,full*(wide+(1-wide)*near)));
}
// One color per whole magnitude: ivory, lime, yellow, orange, red and, from 7, violet. No blue or cyan: those are the faults.
export const MAGNITUDE_COLORS=[[7,'#c56cf5'],[6,'#ee4b48'],[5,'#f5973a'],[4,'#f7dc6f'],[3,'#a9d86e'],[-Infinity,'#efe8d2']];
export function magnitudeMarkerColor(magnitude){
  if(!Number.isFinite(magnitude))return '#9eb0bd';
  return MAGNITUDE_COLORS.find(([from])=>magnitude>=from)[1];
}

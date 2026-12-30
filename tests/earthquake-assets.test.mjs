import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const asset=name=>JSON.parse(readFileSync(new URL('../earthquakes-data/'+name,import.meta.url),'utf8'));
const validLine=line=>Array.isArray(line)&&line.length>=2&&line.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&p[0]>=-129&&p[0]<=-110&&p[1]>=28&&p[1]<=45);
test('real CGS named major and supplementary fault groups are distinct and map-scale',()=>{
 const a=asset('earthquake-faults.json'),b=asset('earthquake-secondary-faults.json');
 assert.equal(a.features.length,5);assert.equal(b.features.length,5);
 const features=[...a.features,...b.features];
 assert.deepEqual(new Set(features.map(f=>f.properties.id)),new Set(['san-andreas','hayward','calaveras','garlock','san-jacinto','concord-green-valley','greenville','san-gregorio','rodgers-creek','west-napa']));
 for(const f of features){assert.equal(f.geometry.type,'MultiLineString');assert(f.geometry.coordinates.every(validLine));assert(f.properties.sourceUrl.startsWith('https://gis.conservation.ca.gov/'));assert(f.geometry.coordinates.some(l=>l.some(p=>p[0]===f.properties.label[0]&&p[1]===f.properties.label[1])));}
});
test('statewide generalized and Bay detailed non-interactive CGS geometry preserves trace coverage metadata',()=>{
 const a=asset('earthquake-fault-network.json').features[0],b=asset('earthquake-bay-fault-network.json').features[0];
 assert.equal(a.properties.sourceRecordCount,29043);assert.equal(b.properties.sourceRecordCount,1618);
 assert.equal(a.properties.displayMinimumTraceKm,.8);assert.equal(b.properties.displayMinimumTraceKm,0);
 assert.equal(a.geometry.coordinates.length,8338);assert.equal(b.geometry.coordinates.length,984);
 assert(a.geometry.coordinates.every(validLine));assert(b.geometry.coordinates.every(validLine));
});
test('real USGS terrain and DEM source manifest has local elevation files and Bay contours',()=>{
 const a=asset('relief.json');assert.equal(a.length,2);for(const x of a){assert(x.source.startsWith('https://basemap.nationalmap.gov/'));assert(x.elevationSource.startsWith('https://elevation.nationalmap.gov/'));assert(readFileSync(new URL('../earthquakes-data/'+x.file,import.meta.url)).length>10000);}
 assert.equal(a[1].contourIntervalMeters,100);assert(readFileSync(new URL('../earthquakes-data/'+a[1].contoursFile,import.meta.url)).length>10000);
});
test('detailed terrain lists exactly the tiles that exist, at each zoom it offers',()=>{
 const a=asset('terrain.json');assert(a.source.startsWith('https://basemap.nationalmap.gov/'));assert(a.elevationSource.startsWith('https://elevation.nationalmap.gov/'));
 const files=readdirSync(new URL('../earthquakes-data/terrain/',import.meta.url),{recursive:true}).map(f=>f.replaceAll('\\','/')).filter(f=>f.endsWith('.webp')).map(f=>f.slice(0,-5)).sort();
 assert.deepEqual([...a.tiles].sort(),files);
 assert.deepEqual([...new Set(files.map(f=>Number(f.split('/')[0])))].sort(),[a.minZoom,8,a.maxZoom]);
 // Los Angeles, San Diego, Fresno, Eureka and Lone Pine.
 for(const [lat,lon] of [[34.05,-118.24],[32.72,-117.16],[36.74,-119.79],[40.8,-124.1],[36.6,-118.06]])for(const z of [7,8,9]){const n=2**z,r=lat*Math.PI/180;assert(files.includes([z,Math.floor((lon+180)/360*n),Math.floor((1-Math.asinh(Math.tan(r))/Math.PI)/2*n)].join('/')));}
});
test('the saved history is one complete M4+ catalog',()=>{
 const a=asset('earthquake-history.json'),q=new URL(a.metadata.url).searchParams;
 assert.equal(q.get('minmagnitude'),'4');assert.equal(q.get('endtime'),a.metadata.archiveEnd);assert.equal(a.features.length,a.metadata.count);
 assert.equal(new Set(a.features.map(f=>f.id)).size,a.features.length);assert(a.features.every(f=>f.properties.mag>=4&&f.properties.type==='earthquake'));
 assert(a.features.filter(f=>f.properties.mag>=5).length>=715);
});

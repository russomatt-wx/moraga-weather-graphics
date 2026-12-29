/* Diablo Labs — Weather Map (map.html).
   Data: map-data/norcal_temp.json, built every 30 minutes by scripts/temp_map.py from NOAA's RTMA rapid
   update analysis (2.5 km temperature / feels like; 5 km dew point, wind, gusts, cloud, visibility, land mask).
   Live readings: the site's worker /observations?city=<id>, cached per phone as dwl-obs-<id>. */
(function(){
'use strict';
var $=function(id){return document.getElementById(id)};
var esc=function(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]})};
var THEME=document.documentElement.dataset.theme||'navy',LIGHT=THEME==='light';

// ---------- Color scales (temperature matches the rest of the site) ----------
function ramp(stops){return function(v){if(!isFinite(v))return null;if(v<=stops[0][0])return stops[0][1];for(var k=1;k<stops.length;k++)if(v<=stops[k][0]){var a=stops[k-1],b=stops[k],w=(v-a[0])/(b[0]-a[0]);return a[1].map(function(x,i){return Math.round(x+(b[1][i]-x)*w)})}return stops[stops.length-1][1];}}
// Statewide temperature standard, -20 to 130 °F. Fixed: a temperature always has the same color, whatever is in view.
// Values beyond the ends keep the end color; the legend marks them and readouts always print the real value.
var hx=function(h){return [parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)]};
// Temperature colors: one fixed scale everywhere (field, markers, legend, inspector), never stretched by place,
// date, zoom or model. Anchors are interpolated smoothly; the 50s are green, 60s-70s yellow, 80s orange, 90s+ red.
var DIVT=ramp([[-20,'#2B2D8F'],[-12,'#2F6FD0'],[-6,'#5FB0E6'],[-2,'#BFE3F2'],[0,'#F2F2EE'],[2,'#F6D9B5'],[6,'#F3A45C'],[12,'#E5562F'],[20,'#9E1530']].map(function(a){return [a[0],hx(a[1])]}));
// Temperature (°F): one fixed scale for the field, bubbles, legend and inspector, never stretched to the view.
// The legend covers -20 to 130; past those the colors keep going (paler below, deeper above) instead of clamping.
var T_MIN=-20,T_MAX=130,TEMP_ST=[[-40,'#FCF1F8'],[-20,'#F5D7E9'],[-10,'#D9B9E5'],[0,'#A99BE8'],[10,'#806FD1'],[20,'#6484DF'],[30,'#477FE0'],[40,'#28B8DB'],[50,'#24C96B'],[55,'#39D65D'],[60,'#F0DC32'],[70,'#F5A52E'],[80,'#ED6332'],[90,'#DF303D'],[100,'#C92D49'],[110,'#BD258D'],[120,'#A922B8'],[130,'#8E1CA5'],[150,'#5A1270']],TEMP=ramp(TEMP_ST.map(function(a){return [a[0],hx(a[1])]}));
var DEW=ramp([[0,[146,104,66]],[20,[186,142,84]],[32,[208,190,118]],[42,[132,196,104]],[52,[38,172,132]],[60,[28,138,190]],[68,[70,86,200]],[76,[132,56,170]]]);
// Rain per period (inches) and chance of rain (%)
// Accumulated rain: fixed inch anchors, same everywhere in the state; under .01" is dry and left uncolored.
var RAIN_ST=[[.01,'#D8F0FF'],[.05,'#80C9F2'],[.1,'#35A9DB'],[.25,'#35B878'],[.5,'#9BCB45'],[.75,'#F1D43B'],[1,'#F49A32'],[1.5,'#EA542D'],[2,'#C91F32']],RAIN=ramp(RAIN_ST.map(function(a){return [a[0],hx(a[1])]}));
var RAINT_ST=[[.01,'#D8F0FF'],[.05,'#80C9F2'],[.1,'#35A9DB'],[.25,'#35B878'],[.5,'#9BCB45'],[.75,'#F1D43B'],[1,'#F49A32'],[1.5,'#EA542D'],[2,'#C91F32'],[3,'#A0298A'],[4,'#7E3BB5'],[6,'#B58AE0'],[8,'#EAD6FA']],RAINT=ramp(RAINT_ST.map(function(a){return [a[0],hx(a[1])]}));
// Radar look (rate at one moment, inches per hour), colored by precipitation type like simulated-radar maps.
var RR_ST=[[.004,'#A8E89A'],[.02,'#4CC85A'],[.05,'#1F9A3E'],[.1,'#F2D833'],[.2,'#F59A2B'],[.35,'#E5372B'],[.6,'#B3123D']],
 SN_ST=[[.004,'#CFE8FF'],[.02,'#86BDF2'],[.05,'#4682E3'],[.1,'#2A4FBF'],[.2,'#1D2A86']],
 MX_ST=[[.004,'#F8CDE2'],[.03,'#E98BBB'],[.1,'#C8478F']],
 RR_R=ramp(RR_ST.map(function(a){return [a[0],hx(a[1])]})),RR_S=ramp(SN_ST.map(function(a){return [a[0],hx(a[1])]})),RR_M=ramp(MX_ST.map(function(a){return [a[0],hx(a[1])]}));
// Type at a point: of the four surrounding grid cells that have precipitation, the type carrying the most
// interpolation weight. Dry neighbours don't vote, so snow areas don't get a rain-colored fringe.
// Observed radar (dBZ), colored by NOAA's precipitation flag.
var DBZ_ST=[[5,'#A8E89A'],[15,'#4CC85A'],[25,'#1F9A3E'],[35,'#F2D833'],[45,'#F59A2B'],[55,'#E5372B'],[65,'#B3123D']],
 DBZ_R=ramp(DBZ_ST.map(function(a){return [a[0],hx(a[1])]})),DBZ_S=ramp([[5,'#CFE8FF'],[15,'#86BDF2'],[25,'#4682E3'],[35,'#2A4FBF'],[45,'#1D2A86']].map(function(a){return [a[0],hx(a[1])]})),
 DBZ_M=ramp([[5,'#F8CDE2'],[30,'#E98BBB'],[55,'#C8478F']].map(function(a){return [a[0],hx(a[1])]}));
var dbzWord=function(v,t){return (v<20?'Light':v<40?'Moderate':v<50?'Heavy':'Very heavy')+' '+(t===2?'snow':t===3?'hail or mix':'rain')};
var rrType=function(lat,lon){var f=F.ty;if(!f)return 1;var fy=(f.north-lat)/f.step,fx=(lon-f.west)/f.step;if(fx<0||fy<0||fx>f.nx-1||fy>f.ny-1)return 1;
 var x0=Math.floor(fx),y0=Math.floor(fy),x1=Math.min(x0+1,f.nx-1),y1=Math.min(y0+1,f.ny-1),dx=fx-x0,dy=fy-y0,w=[0,0,0,0],
 add=function(x,y,q){var t=f.a[y*f.nx+x];if(t>0&&t<4)w[t]+=q};add(x0,y0,(1-dx)*(1-dy));add(x1,y0,dx*(1-dy));add(x0,y1,(1-dx)*dy);add(x1,y1,dx*dy);
 return w[2]>w[1]&&w[2]>=w[3]?2:w[3]>w[1]&&w[3]>w[2]?3:1};
var rrWord=function(v,ty){return (ty===2?(v<.04?'Light':v<.1?'Moderate':'Heavy'):(v<.1?'Light':v<.3?'Moderate':'Heavy'))+' '+(ty===2?'snow':ty===3?'mix / ice':'rain')};
var CHANCE=ramp([[0,[150,190,220]],[30,[90,160,220]],[60,[40,110,210]],[100,[30,50,170]]]);
var RH=ramp([[0,[160,98,52]],[20,[204,150,78]],[40,[214,204,120]],[60,[96,188,120]],[80,[30,150,180]],[100,[40,84,190]]]);
var WIND=ramp([[0,[44,74,120]],[4,[48,128,190]],[9,[40,184,170]],[14,[132,206,84]],[20,[250,212,60]],[28,[246,140,40]],[38,[222,52,60]],[50,[196,56,176]]]);
var CLOUD=ramp([[0,[150,165,182]],[100,[236,241,247]]]);
var FOG=ramp([[0,[255,255,255]],[1,[236,240,246]],[3,[196,208,222]],[7,[150,168,190]]]);
var css=function(c){return 'rgb('+c.join(',')+')'};
function lum(c){return (.299*c[0]+.587*c[1]+.114*c[2])/255}
function relLum(c){var q=c.map(function(v){v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)});return .2126*q[0]+.7152*q[1]+.0722*q[2]}
function contrast(a,b){var x=relLum(a)+.05,y=relLum(b)+.05;return x>y?x/y:y/x}
function inkDark(c){return contrast(c,[11,23,36])>=contrast(c,[255,255,255])}
var U=window.DWLUnits;function tempDisp(f){return U?U.tempF(f):f}function windDispMph(mph){return U?U.windMph(mph):mph}function windDispKt(kt){return U?U.windKt(kt):kt}
var DIRS=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
function compass(d){return isFinite(d)?DIRS[Math.round(((d%360)+360)%360/22.5)%16]:''}
function rhOf(t,td){if(!isFinite(t)||!isFinite(td))return NaN;var tc=(t-32)*5/9,dc=(td-32)*5/9;return Math.max(0,Math.min(100,100*Math.exp(17.625*dc/(243.04+dc))/Math.exp(17.625*tc/(243.04+tc))));}
function feels(t,td,w){if(!isFinite(t))return NaN;if(!isFinite(td))return t;var c=(t-32)*5/9,d=(td-32)*5/9,e=6.105*Math.exp(17.27*d/(237.7+d)),at=c+.33*e-.7*Math.max(0,w||0)/2.23694-4;return at*9/5+32;}

var ICON={an:'<path d="M4 12h16" stroke-dasharray="2 2"/><path d="M4 17c3-9 5-9 8-5s5 4 8-6"/>',d24:'<path d="M12 3v4M12 17v4"/><path d="M5 12a7 7 0 0 1 12-5l2-2v5h-5l2-2a5 5 0 0 0-9 4"/><path d="M19 12a7 7 0 0 1-12 5l-2 2v-5h5l-2 2a5 5 0 0 0 9-4"/>',or:'<path d="M12 12l6-6"/><path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5"/><path d="M12 7.5a4.5 4.5 0 1 0 4.5 4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
 t850:'<path d="M10 13.8V5a2 2 0 0 1 4 0v8.8a4 4 0 1 1-4 0z"/><path d="M17 4h4M17 8h3"/>',z500:'<path d="M3 15c3-5 6-5 9-1s6 4 9-1"/><path d="M3 10c3-5 6-5 9-1s6 4 9-1"/>',th:'<path d="M4 5h16M4 19h16"/><path d="M12 7v10M9 10l3-3 3 3M9 14l3 3 3-3"/>',
 r700:'<path d="M12 3.5s-6 6.6-6 11a6 6 0 0 0 12 0c0-4.4-6-11-6-11z"/><path d="M9 15h6"/>',w250:'<path d="M3 9h12a3 3 0 1 0-3-3M3 14h16a3 3 0 1 1-3 3"/>',rr:'<path d="M12 12l7-7"/><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/>',rp:'<path d="M8 4s-3.5 4-3.5 6.5a3.5 3.5 0 0 0 7 0C11.5 8 8 4 8 4z"/><path d="M16.5 10s-3 3.4-3 5.6a3 3 0 0 0 6 0c0-2.2-3-5.6-3-5.6z"/>',pp:'<path d="M7 16a4 4 0 0 1 .4-8A6 6 0 0 1 19 9.5a3.5 3.5 0 0 1-.5 6.5"/><path d="M9 19l-1 2M13 19l-1 2M17 19l-1 2"/>',
 t:'<path d="M14 14.5V5a2 2 0 1 0-4 0v9.5a4 4 0 1 0 4 0z"/>',
 fl:'<path d="M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0z"/><path d="M17.5 7.5h3M17.5 11h2"/>',
 td:'<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
 rh:'<path d="M8 4s4 4.4 4 7.4a4 4 0 0 1-8 0C4 8.4 8 4 8 4z"/><path d="M16.5 10s3.5 3.8 3.5 6.4a3.5 3.5 0 0 1-7 0c0-2.6 3.5-6.4 3.5-6.4z"/>',
 ws:'<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h7"/>',
 wg:'<path d="M3 7h9a2.5 2.5 0 1 0-2.5-2.5M3 11h14a3 3 0 1 1-3 3"/><path d="M15 17l-2 4M19 17l-2 4M11 17l-2 4"/>',
 cc:'<path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 11a3.5 3.5 0 0 0 1 7z"/>',
 vis:'<path d="M3 9h18M5 13h14M3 17h18M7 5h10"/>'};
var ico=function(k){return '<svg viewBox="0 0 24 24" aria-hidden="true">'+ICON[k]+'</svg>'};
var RTMA_T='NOAA RTMA 2.5 km analysis',RTMA_C='NOAA RTMA analysis (5 km)';
// The working layer catalogue: only layers whose data the pipeline really provides.
var LAYERS=[
 {k:'t',cat:'Temperature',name:'Temperature',tab:'Temp',col:TEMP,alpha:235,iso:5,unit:'°F',hi:'Warmest',lo:'Coldest',src:RTMA_T,
  live:function(o){return o.temperature_f},about:'Air temperature 2 m above ground. Colors are NOAA’s analysis, nudged toward nearby public and our own stations at similar elevation. Bubbles are estimates for places; a bubble with a small dot is a station reading. Contour lines (every 5°) can be turned on under Map options.'},
 {k:'fl',cat:'Temperature',name:'Feels like',tab:'Feels',col:TEMP,alpha:235,iso:5,unit:'°F',hi:'Warmest',lo:'Coldest',src:RTMA_T,
  live:function(o){return feels(o.temperature_f,o.dew_point_f,o.wind_mph||0)},about:'Apparent temperature: the air temperature adjusted for wind and humidity at every temperature, so a breezy day feels cooler and a humid one warmer.'},
 {k:'d24',cat:'Temperature',name:'24-hour change',tab:'24h change',col:DIVT,alpha:function(v){return Math.round(Math.min(225,90+Math.abs(v)*12))},iso:5,signed:true,unit:'°F',fixed:[-20,20],hi:'Biggest warm-up',lo:'Biggest cool-down',src:'NOAA RTMA 2.5 km analysis vs. 24 hours earlier',
  about:'How much warmer or colder it is than at the same time yesterday. Now: NOAA analysis compared with the analysis 24 hours earlier. Forecast steps: our forecast for that time compared with 24 hours before it.'},
 {k:'an',cat:'Temperature',name:'Temperature anomaly',tab:'Anomaly',col:DIVT,alpha:function(v){return Math.round(Math.min(225,90+Math.abs(v)*12))},iso:5,signed:true,unit:'°F',fixed:[-20,20],hi:'Most above normal',lo:'Most below normal',src:'Vs. NOAA 1991–2020 normals for this hour and date',
  about:'How far the temperature is above or below normal for this place, date and hour. Normals: NOAA\u2019s 1991–2020 U.S. Climate Normals (about 550 stations in and around California), spread across the map with elevation taken into account. Works for now and for every forecast hour.'},
 {k:'td',cat:'Temperature',name:'Dew point',tab:'Dew pt',col:TEMP,alpha:235,iso:5,unit:'°F',hi:'Most humid',lo:'Driest',src:RTMA_C,
  live:function(o){return o.dew_point_f},about:'How much moisture is in the air. Above 60° feels muggy; a dew point close to the temperature means dew, frost or fog.'},
 {k:'rh',cat:'Temperature',name:'Humidity',tab:'Humidity',col:RH,alpha:185,unit:'%',hi:'Most humid',lo:'Driest',fixed:[0,100],src:RTMA_C+', from temperature and dew point',
  live:function(o){return isFinite(o.humidity_pct)?o.humidity_pct:rhOf(o.temperature_f,o.dew_point_f)},about:'Relative humidity. Under 20% is very dry (fire weather); near 100% means saturated air, often fog or drizzle.'},
 {k:'ws',cat:'Wind',name:'Wind',tab:'Wind',col:WIND,alpha:178,unit:'mph',hi:'Windiest',fixed:[0,40],src:RTMA_C,arrows:true,
  live:function(o){return o.wind_mph},about:'Sustained wind 10 m above ground. Arrows point where the wind is blowing.'},
 {k:'wg',cat:'Wind',name:'Gusts',tab:'Gusts',col:WIND,alpha:178,unit:'mph',hi:'Strongest gust',fixed:[0,50],src:RTMA_C,arrows:true,
  live:function(o){return o.wind_gust_mph},about:'Peak wind gusts. Arrows show the wind direction.'},
 {k:'cc',cat:'Sky & visibility',name:'Clouds',tab:'Clouds',col:CLOUD,alpha:function(v){return Math.round(Math.min(1,v/100)*225)},unit:'%',fixed:[0,100],dark:true,src:RTMA_C,
  about:'Total cloud cover from NOAA’s analysis of satellite and station data. Clear areas show the map.'},
 {k:'vis',cat:'Sky & visibility',name:'Fog & visibility',tab:'Fog',col:FOG,alpha:function(v){return v>=7?0:Math.round(Math.pow((7-v)/7,.75)*235)},unit:'mi',lo:'Lowest visibility',fixed:[0,7],dark:true,src:RTMA_C,
  about:'Shown only where visibility drops below 7 miles. Bright white is dense fog (under ¼ mile).'},
 {k:'rp',cat:'Rain',name:'Rainfall',tab:'Rain',col:RAIN,alpha:function(v){return v<.01?0:215},unit:'in',hi:'Wettest',fixed:[.01,2],fcOnly:true,src:'ECMWF ensemble',
  about:'Forecast rain for each timeline period (3 hours for the first two days, then 6 hours): the median of the ensemble’s 50 runs (half came in wetter, half drier), on a 25 km grid. Where fewer than half the runs bring rain, the median is dry. Snow counts as melted water. Forecast only; there is no current rainfall layer.'},
 {k:'ra',cat:'Rain',name:'Total rainfall',tab:'Total',col:RAINT,alpha:function(v){return v<.01?0:215},unit:'in',hi:'Wettest',fixed:[.01,8],fcOnly:true,src:'ECMWF ensemble',
  about:'Forecast rain added up from now through the time on the timeline. Each of the ensemble’s 50 runs is totaled on its own, and the map shows the median total (half the runs came in wetter, half drier), on a 25 km grid. Tap a spot to also see a wetter case (1 run in 10 came in at least this wet). Snow counts as melted water. Forecast only.'},
 {k:'or',cat:'Rain',name:'Observed radar',tab:'Radar',obs:true,col:DBZ_R,colAt:function(v,lat,lon){var t=F.oty?val(F.oty,lat,lon):1;return t===2?DBZ_S(v):t===3?DBZ_M(v):DBZ_R(v)},alpha:function(v){return v<5?0:215},unit:'dBZ',fixed:[5,65],src:'NOAA MRMS radar mosaic',
  about:'Observed radar: what the NEXRAD Doppler radars are seeing, merged by NOAA (MRMS) and shown at the lowest scan level. Colored by NOAA’s precipitation flag: green to red for rain, blue for snow, pink for hail or mixed. Shown at “Now” only, with the scan time; hidden once the latest scan is more than 30 minutes old. Coverage is thinner behind mountains and far offshore.'},
 {k:'rr',cat:'Rain',name:'Forecast radar',tab:'Fcst radar',col:RR_R,colAt:function(v,lat,lon){var t=rrType(lat,lon);return t===2?RR_S(v):t===3?RR_M(v):RR_R(v)},alpha:function(v){return v<.004?0:225},unit:'in/hr',fixed:[.004,.6],fcOnly:true,src:'ECMWF main run',
  about:'Forecast precipitation rate, drawn like radar: how hard rain or snow is falling at that moment in ECMWF’s main forecast run (one run, not the ensemble), using the model’s own precipitation type. Green to red for rain, blue for snow, pink for a mix or ice. It is a model forecast on a 25 km grid, not observed radar and not simulated reflectivity.'},
 {k:'t850',cat:'Upper level analysis',ua:true,name:'850 hPa temperature',tab:'850 T',col:ramp([[-25,'#F7B0D8'],[-21.25,'#E477BB'],[-18.75,'#B94EAE'],[-16.25,'#813B9C'],[-13.75,'#4B3997'],[-11.25,'#2453B3'],[-8.75,'#3275C8'],[-6.25,'#5296D8'],[-3.75,'#78B8E5'],[-1.25,'#A7D6E8'],[1.25,'#6FCBA8'],[3.75,'#4DB870'],[6.25,'#8CCB45'],[8.75,'#C8DA45'],[11.25,'#F2D04E'],[13.75,'#F5A047'],[16.25,'#ED8039'],[18.75,'#E76633'],[21.25,'#D94D32'],[23.75,'#BF3438'],[26.25,'#A12643'],[30,'#781B48']].map(function(a){return [a[0],hx(a[1])]})),alpha:205,iso:5,unit:'°C',fixed:[-25,30],fcOnly:true,src:'ECMWF main run',
  about:'Air temperature at the 850 hPa pressure level, roughly 5,000 ft above sea level: an upper-air temperature, not the temperature at the ground. Forecasters use it for snow levels and heat. ECMWF main run, 25 km grid.'},
 {k:'z500',cat:'Upper level analysis',ua:true,name:'500 hPa heights',tab:'500 hgt',col:ramp([[510,'#3B3FA0'],[528,'#3F7FD6'],[540,'#45B7C9'],[552,'#8CD07A'],[564,'#E8D24A'],[576,'#F2963A'],[588,'#D9452E'],[600,'#9E1C3A']].map(function(a){return [a[0],hx(a[1])]})),alpha:170,iso:6,unit:'dam',fixed:[510,600],fcOnly:true,src:'ECMWF main run',
  about:'Height of the 500 hPa pressure surface (about 18,000 ft), in decameters. Low heights mark troughs and storms; high heights mark ridges and warm, settled weather. Contours every 6 dam. ECMWF main run.'},
 {k:'th',cat:'Upper level analysis',ua:true,name:'1000–500 hPa thickness',tab:'Thickness',col:ramp([[480.0,'#FFF8FD'],[489.12,'#FFD5ED'],[498.24,'#F58ACB'],[507.36,'#BD68D9'],[518.76,'#6954D6'],[530.16,'#2368FF'],[539.28,'#008EE6'],[549.54,'#00B76D'],[558.66,'#A8D900'],[567.78,'#FFDD00'],[576.9,'#FF9400'],[586.02,'#F33218'],[594.0,'#C90020']].map(function(a){return [a[0],hx(a[1])]})),alpha:205,iso:6,unit:'dam',fixed:[480,600],fcOnly:true,src:'ECMWF main run',
  about:'Depth of the air between the 1000 and 500 hPa pressure levels, in decameters: a measure of how warm the lower half of the atmosphere is. Below about 540 dam (solid blue line) rain tends to turn to snow near sea level; higher values mean a warmer air mass. Contours every 6 dam. ECMWF main run.'},
 {k:'r700',cat:'Upper level analysis',ua:true,name:'700 hPa humidity',tab:'700 RH',col:ramp([[0,'#8A6A4A'],[30,'#B9A67A'],[50,'#A8C98A'],[70,'#4FB36B'],[90,'#1F8A5A'],[100,'#11704C']].map(function(a){return [a[0],hx(a[1])]})),alpha:function(v){return v<30?90:v<60?150:200},unit:'%',fixed:[0,100],fcOnly:true,src:'ECMWF main run',
  about:'Relative humidity at the 700 hPa level (about 10,000 ft). Deep green shows the mid-level moisture that storms need; brown shows dry air aloft. ECMWF main run.'},
 {k:'w250',cat:'Upper level analysis',ua:true,name:'250 hPa wind (jet stream)',tab:'250 wind',col:ramp([[50,'#9FD2F2'],[70,'#4FA3E3'],[90,'#3C6AD6'],[110,'#7A4BD0'],[130,'#C04FB8'],[150,'#E2557A'],[180,'#F08A3C']].map(function(a){return [a[0],hx(a[1])]})),alpha:function(v){return v<50?0:200},unit:'kt',fixed:[50,180],fcOnly:true,src:'ECMWF main run',
  about:'Wind speed at 250 hPa (about 34,000 ft), in knots: the jet stream. Only 50 kt and above is shaded. ECMWF main run.'},
 {k:'pp',cat:'Rain',name:'Chance of rain',tab:'Rain %',col:CHANCE,alpha:function(v){return v<10?0:Math.round(Math.min(1,.35+v/150)*215)},unit:'%',hi:'Most likely rain',fixed:[0,100],fcOnly:true,src:'ECMWF ensemble',
  about:'Chance of at least 0.01 inch of rain in each timeline period: the share of the ensemble’s 50 runs that produce it. Forecast only.'}];
var BY={};LAYERS.forEach(function(l){BY[l.k]=l});
var alphaOf=function(l,v){return typeof l.alpha==='function'?l.alpha(v):(l.k==='ws'&&v<1?90:l.alpha)};

var DATA_URLS=['https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/map-data/norcal_temp.json','map-data/norcal_temp.json'];
var OBS='https://moraga-live-observations.russo-matt.workers.dev/observations?city=';
var q=new URLSearchParams(location.search),locs=window.DWL_LOCATIONS||[];
var home=(window.DWL_LOC||{})[q.get('loc')||(window.DWLPlace&&DWLPlace.get())]||null;
var cur=BY[q.get('layer')]||null,WANT=cur&&cur.k;if(!cur){try{cur=BY[localStorage.getItem('dwl-map-layer')]}catch(_){}}cur=cur||BY.t;
if(home)$('tm-back').href='index.html?city='+encodeURIComponent(home.key)+'#local';
var DESK=window.matchMedia('(min-width: 900px)');

// ---------- Map + basemap ----------
var map=L.map('map',{zoomControl:false,attributionControl:false,minZoom:4,maxZoom:12,maxBounds:[[31.0,-126.8],[43.4,-107.0]],maxBoundsViscosity:.8,zoomSnap:.25,zoomDelta:.5,tap:false})
 .setView(home?[home.lat,home.lon]:(window.innerWidth<600?[36.6,-119.3]:[37.25,-119.3]),home?10:(window.innerWidth<600?5.5:6.5));
[['field',320],['iso',326],['roads',330],['arrows',340],['labels',450]].forEach(function(p){map.createPane(p[0]);map.getPane(p[0]).style.zIndex=p[1];map.getPane(p[0]).style.pointerEvents='none'});
var PM='basemap/california.pmtiles',theme;
// Phones have a hard per-page memory limit (iOS reloads the page past it), so on small screens the map keeps
// fewer off-screen tiles, draws the color field a little smaller and pre-draws less.
var LEAN=!DESK.matches,KEEP=LEAN?1:2;
var TDPR=Math.min(window.devicePixelRatio||1,2); // 3x tiles triple basemap memory on iPhones for no visible gain
try{theme=protomapsL.leafletLayer({url:PM,flavor:LIGHT?'light':THEME==='black'?'black':'dark',lang:'en'})}catch(_){theme=protomapsL.leafletLayer({url:PM,flavor:LIGHT?'light':'dark',lang:'en'})}
protomapsL.leafletLayer({url:PM,devicePixelRatio:TDPR,keepBuffer:KEEP,paintRules:theme.paintRules,labelRules:[],backgroundColor:theme.backgroundColor,maxZoom:13}).addTo(map);
// Borders and highways sit above the color field, drawn with our own styles so they read clearly on any color.
var zi=function(st){return function(z){for(var i=1;i<st.length;i++)if(z<=st[i][0]){var a=st[i-1],b=st[i],t=(z-a[0])/(b[0]-a[0]);return a[1]+(b[1]-a[1])*Math.max(0,Math.min(1,t))}return st[st.length-1][1]}};
var INK=LIGHT?{hw:'rgba(40,52,66,.62)',cas:'rgba(255,255,255,.6)',maj:'rgba(40,52,66,.3)',mn:'rgba(40,52,66,.16)',st:'#3a4d63',stc:'rgba(255,255,255,.85)',co:'rgba(25,35,50,.28)'}
 :{hw:'rgba(232,222,200,.66)',cas:'rgba(0,0,0,.38)',maj:'rgba(226,232,240,.24)',mn:'rgba(226,232,240,.13)',st:'#e4eef8',stc:'rgba(2,9,18,.62)',co:'rgba(225,238,250,.26)'};
// State and national lines: ~2-2.5 px core on a dark casing so they read over icy pink and magenta alike.
var stW=zi(window.innerWidth<600?[[5,1.5],[6.5,1.8],[9,2.1],[12,2.4]]:[[5,1.8],[6.5,2.1],[9,2.4],[12,2.6]]),isState=function(z,f){var d=f.props.kind_detail;return typeof d==='number'&&d<=4};
var hwW=zi([[5,.9],[7,1.3],[9,1.8],[11,2.4],[13,3.1]]),isHw=function(z,f){return f.props.kind==='highway'&&!/link/.test(f.props.kind_detail||'')};
var lineRules=[
 {dataLayer:'earth',symbolizer:new protomapsL.LineSymbolizer({color:LIGHT?'rgba(30,60,90,.45)':'rgba(215,232,248,.5)',width:zi([[5,.7],[9,1.1],[12,1.4]])})},
 {dataLayer:'boundaries',minzoom:7,symbolizer:new protomapsL.LineSymbolizer({color:INK.co,width:zi([[7,.5],[11,.8]]),dash:[4,3]}),filter:function(z,f){return f.props.kind_detail===6}},
 {dataLayer:'roads',minzoom:7.5,symbolizer:new protomapsL.LineSymbolizer({color:INK.maj,width:zi([[7.5,.5],[11,1.1],[13,1.6]])}),filter:function(z,f){var d=f.props.kind_detail;return f.props.kind==='major_road'&&(d==='trunk'||d==='primary')}},
 {dataLayer:'roads',minzoom:10,symbolizer:new protomapsL.LineSymbolizer({color:INK.mn,width:zi([[10,.5],[13,1]])}),filter:function(z,f){return f.props.kind==='major_road'&&!/trunk|primary/.test(f.props.kind_detail||'')||f.props.kind==='minor_road'&&z>=11}},
 {dataLayer:'roads',symbolizer:new protomapsL.LineSymbolizer({color:INK.cas,width:function(z){return hwW(z)+1.2}}),filter:isHw},
 {dataLayer:'roads',symbolizer:new protomapsL.LineSymbolizer({color:INK.hw,width:hwW}),filter:isHw},
 {dataLayer:'boundaries',symbolizer:new protomapsL.LineSymbolizer({color:INK.stc,width:function(z){return stW(z)+2.6}}),filter:isState},
 {dataLayer:'boundaries',symbolizer:new protomapsL.LineSymbolizer({color:INK.st,width:stW}),filter:isState}];
protomapsL.leafletLayer({url:PM,devicePixelRatio:TDPR,keepBuffer:KEEP,paintRules:lineRules,labelRules:[],pane:'roads',maxZoom:13}).addTo(map);
// Route badges: blue interstate, white US route, green state route.
// Route shields drawn in the shape of the real signs: Interstate (red/white/blue), US route (black and white),
// California state route (green spade).
var NET={'US:I':1,'US:US':1,'US:CA':1},netOf=function(f){return NET[f.props.network]?f.props.network:null};
function shieldPath(c,n,w,h){var x=w/2,y=h/2;c.beginPath();
 if(n==='US:I'){c.moveTo(-x,-y+2);c.quadraticCurveTo(-x/2,-y-1.5,0,-y+1.5);c.quadraticCurveTo(x/2,-y-1.5,x,-y+2);c.lineTo(x,-1);c.quadraticCurveTo(x,y-2,0,y+1);c.quadraticCurveTo(-x,y-2,-x,-1);}
 else if(n==='US:US'){c.moveTo(-x+2.5,-y);c.lineTo(x-2.5,-y);c.quadraticCurveTo(x-2,-y+2.5,x,-y+3);c.lineTo(x,y-6);c.quadraticCurveTo(x,y-1,0,y+1);c.quadraticCurveTo(-x,y-1,-x,y-6);c.lineTo(-x,-y+3);c.quadraticCurveTo(-x+2,-y+2.5,-x+2.5,-y);}
 else{c.moveTo(-x,-y+1.5);c.quadraticCurveTo(-x,-y,-x+2,-y);c.lineTo(x-2,-y);c.quadraticCurveTo(x,-y,x,-y+1.5);c.bezierCurveTo(x-1.5,-y+5,x+1,y-3,0,y+1);c.bezierCurveTo(-x-1,y-3,-x+1.5,-y+5,-x,-y+1.5);}
 c.closePath()}
function drawShield(c,n,t,w,h){c.save();c.shadowColor='rgba(0,0,0,.45)';c.shadowBlur=2;
 if(n==='US:I'){shieldPath(c,n,w+2.4,h+2.4);c.fillStyle='#fff';c.fill();c.shadowBlur=0;shieldPath(c,n,w,h);c.fillStyle='#1c4c9c';c.fill();
  c.save();c.clip();c.fillStyle='#c8102e';c.fillRect(-w,-h,2*w,h/2+4.6);c.fillStyle='#fff';c.fillRect(-w,-h/2+4.6,2*w,1.1);c.restore();c.fillStyle='#fff';var ty=3;}
 else if(n==='US:US'){shieldPath(c,n,w+2.4,h+2.4);c.fillStyle='#111';c.fill();c.shadowBlur=0;shieldPath(c,n,w,h);c.fillStyle='#fff';c.fill();c.fillStyle='#111';ty=.2;}
 else{shieldPath(c,n,w+2.4,h+2.4);c.fillStyle='#fff';c.fill();c.shadowBlur=0;shieldPath(c,n,w,h);c.fillStyle='#1f7a3a';c.fill();c.fillStyle='#fff';ty=-.8;}
 c.font='800 '+(t.length>2?9.5:10.5)+'px Inter, system-ui, sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText(t,0,ty);c.restore()}
var shieldSym={place:function(c,g,f){var n=netOf(f),t=String(f.props.shield_text||'');if(!n||!t||t.length>3||!g[0]||!g[0].length)return;
 var a=g[0][Math.floor(g[0].length/2)],h=n==='US:I'?21:18,w=t.length>2?25:t.length>1?(n==='US:I'?20:19):17;
 return [{anchor:a,bboxes:[{minX:a.x-w/2-2,minY:a.y-h/2-2,maxX:a.x+w/2+2,maxY:a.y+h/2+2}],draw:function(ctx){drawShield(ctx,n,t,w,h)},deduplicationKey:n+t,deduplicationDistance:140}]}};
var shieldRule={dataLayer:'roads',minzoom:7,symbolizer:shieldSym,
 filter:function(z,f){if(townsOff)return false;var n=netOf(f);return !!n&&!!f.props.shield_text&&(n==='US:I'||z>=8)&&(z>=9||n!=='US:CA')&&(f.props.kind==='highway'||f.props.kind==='major_road')}};
// Basemap place names and highway shields are drawn on canvas, where bubbles can't avoid them, so they're hidden
// while value bubbles are showing (our bubbles carry the place names) and shown for the radar layers.
var OURS=new Set(),normName=function(n){return String(n||'').toLowerCase().replace(/[^a-z]/g,'')};
var labelRules=theme.labelRules.map(function(r){if(r.dataLayer!=='places')return r;var f0=r.filter;
 return Object.assign({},r,{filter:function(z,f){if(f0&&!f0(z,f))return false;var p=f.props||{};if(townsOff)return false;if(map.getZoom()<8&&p.kind!=='region'&&p.kind!=='country')return false;return true}})});
labelRules.push(shieldRule);
var labelLayer=protomapsL.leafletLayer({url:PM,devicePixelRatio:TDPR,keepBuffer:KEEP,paintRules:[],labelRules:labelRules,pane:'labels',maxZoom:13,className:'tm-labels'}).addTo(map);
var scaleCtl=L.control.scale({position:'bottomleft',imperial:true,metric:false,maxWidth:100}).addTo(map);
function placeScale(){var c=map.getContainer().querySelector('.leaflet-bottom.leaflet-left');if(!c)return;if(DESK.matches){c.style.bottom='';return}
 var d=$('tm-dock').getBoundingClientRect(),mi=$('mi'),top=d.top;if(!mi.hidden){var r=mi.getBoundingClientRect();top=Math.min(top,r.top)}c.style.bottom=Math.max(0,window.innerHeight-top+4)+'px'}
function focusOn(lat,lon){var t=document.querySelector('.tm-top').getBoundingClientRect().bottom,W=window.innerWidth,H=window.innerHeight,bot=H,right=W;
 ['#tm-dock','#mi'].forEach(function(sel){var e=document.querySelector(sel);if(!e||e.hidden)return;var r=e.getBoundingClientRect();if(!r.width)return;if(DESK.matches&&r.left>W*.35)right=Math.min(right,r.left);else bot=Math.min(bot,r.top)});
 try{map.panInside(L.latLng(lat,lon),{paddingTopLeft:[24,t+24],paddingBottomRight:[W-right+24,H-bot+24]})}catch(_){}}
function refreshLabels(){try{labelLayer.clearLayout();labelLayer.rerenderTiles()}catch(_){}}
if(home)L.marker([home.lat,home.lon],{icon:L.divIcon({className:'',html:'<div class="tm-pin"></div>',iconSize:[16,16]}),interactive:false,zIndexOffset:-100}).addTo(map);

// ---------- Fields ----------
var D=null,F={},NOW={},rawT=null,E=null,fcI=0,fcSteps=[],fcCache={},lastInspect=null;
function field(a,nx,ny,step,scale,nearest){return {a:a,nx:nx,ny:ny,step:step,scale:scale||1,nearest:!!nearest}}
function val(f,lat,lon){if(!f||!D)return NaN;var fy=((f.north!=null?f.north:D.north)-lat)/f.step,fx=(lon-(f.west!=null?f.west:D.west))/f.step;
 if(fx<0||fy<0||fx>f.nx-1||fy>f.ny-1)return NaN;var M=D.missing,g=function(x,y){var v=f.a[y*f.nx+x];return v===M?NaN:v/f.scale};
 if(f.nearest)return g(Math.round(fx),Math.round(fy));
 var x0=Math.floor(fx),y0=Math.floor(fy),x1=Math.min(x0+1,f.nx-1),y1=Math.min(y0+1,f.ny-1),dx=fx-x0,dy=fy-y0;
 var a=g(x0,y0),b=g(x1,y0),c=g(x0,y1),d=g(x1,y1);
 if(!(isFinite(a)&&isFinite(b)&&isFinite(c)&&isFinite(d))){var s=0,n=0;[a,b,c,d].forEach(function(v){if(isFinite(v)){s+=v;n++}});return n?s/n:NaN}
 return a*(1-dx)*(1-dy)+b*dx*(1-dy)+c*(1-dx)*dy+d*dx*dy;}
// The analysis leaves small water patches blank (shoreline coves, bay inlets), which rendered as see-through
// squares. Fill enclosed gaps of up to maxN cells from their edges inward; open ocean and the domain edge stay blank.
function fillHoles(a,nx,ny,M,maxN){var out=a.slice(),seen=new Uint8Array(nx*ny),st=[],comp=[];
 for(var i0=0;i0<nx*ny;i0++){if(seen[i0]||a[i0]!==M)continue;comp.length=0;var edge=false;st.push(i0);seen[i0]=1;
  while(st.length){var i=st.pop(),x=i%nx,y=(i/nx)|0;comp.push(i);if(x===0||y===0||x===nx-1||y===ny-1)edge=true;
   [i-1,i+1,i-nx,i+nx].forEach(function(j,k){if((k===0&&x===0)||(k===1&&x===nx-1)||j<0||j>=nx*ny)return;if(!seen[j]&&a[j]===M){seen[j]=1;st.push(j)}})}
  if(edge||comp.length>maxN)continue;
  for(var pass=0,left=comp.slice();left.length&&pass<20;pass++){var nxt=[],put=[];left.forEach(function(i){var x=i%nx,s=0,n=0;
    for(var dy=-1;dy<=1;dy++)for(var dx=-1;dx<=1;dx++){var xx=x+dx,j=i+dy*nx+dx;if((dx||dy)&&xx>=0&&xx<nx&&j>=0&&j<nx*ny&&out[j]!==M){s+=out[j];n++}}
    if(n)put.push([i,Math.round(s/n)]);else nxt.push(i)});put.forEach(function(q){out[q[0]]=q[1]});left=nxt}}
 return out}
function buildFields(d){d.t=fillHoles(d.t,d.nx,d.ny,d.missing,400);if(d.fl)d.fl=fillHoles(d.fl,d.nx,d.ny,d.missing,400);D=d;F=NOW={};rawT=field(d.t,d.nx,d.ny,d.step);F.t=rawT;if(d.d24){var sm=smoothGrid(fillHoles(d.d24,d.nx,d.ny,d.missing,400),d.nx,d.ny,d.missing),d24a=new Int16Array(sm.length);for(var q=0;q<sm.length;q++)d24a[q]=sm[q]===sm[q]?Math.round(sm[q]):d.missing;F.d24=field(d24a,d.nx,d.ny,d.step)}if(d.fl)F.fl=field(d.fl,d.nx,d.ny,d.step);
 var c=d.coarse;if(!c)return;['td','ws','wg','cc'].forEach(function(k){if(c[k])F[k]=field(c[k],c.nx,c.ny,c.step)});
 if(c.vis)F.vis=field(c.vis,c.nx,c.ny,c.step,c.vis_scale||10);if(c.wd)F.wd=field(c.wd,c.nx,c.ny,c.step,1,true);
 if(c.td){var rh=new Int16Array(c.nx*c.ny);for(var y=0;y<c.ny;y++)for(var x=0;x<c.nx;x++){var i=y*c.nx+x,td=c.td[i],t=val(rawT,d.north-y*c.step,d.west+x*c.step);rh[i]=td===d.missing||!isFinite(t)?d.missing:Math.round(rhOf(t,td))}
  F.rh=field(rh,c.nx,c.ny,c.step);}}

// ---------- Live readings + station correction ----------
// Our neighborhood stations see what a 2.5 km analysis can't (cold hollows, sheltered valleys). The temperature
// field is nudged toward each fresh public or own station within a few km. Third-party Weather Underground
// stations are shown as readings only and never used to adjust the field.
var live={},corrN=0,corrV=0,USED={},FRESH=180*60000;
function fresh(o){if(!o||!isFinite(o.temperature_f))return false;if(!o.observed_utc)return true;var age=Date.now()-Date.parse(o.observed_utc),lim=o.station_selection==='estimate'?8*3600000:FRESH;return age<=lim}
function thirdParty(o){return o&&o.station_selection==='weather_underground'}
// Where each reading was measured: public stations from verification/public_stations.json (NWS station list); the
// site's own station and the third-party Weather Underground stations are fixed here. Readings are drawn at the
// station, never at the neighborhood it serves.
var STN={},WU_POS={KCAMORAG71:[37.82,-122.119,620,'Camino Pablo, Moraga'],KCAWALNU6:[37.921028,-122.072639,116,'Larkey Park'],KCADANVI207:[37.803,-121.934,571,'Camino Tassajara'],
 KCADANVI224:[37.796,-121.97,486,'South Sycamore'],KCABRENT202:[37.957,-121.701,72,'Brentwood'],KCASAUSA60:[37.852,-122.483,16,'Sausalito'],KCASACRA200:[38.574505,-121.445938,39,'East Sacramento']};
Object.keys(WU_POS).forEach(function(id){var p=WU_POS[id];STN[id]={id:id,lat:p[0],lon:p[1],elev_ft:p[2],name:p[3]}});
function niceName(n){n=String(n||'').replace(/^[A-Z]{1,3}\d{3,5}\s+/,'').trim();if(n&&n===n.toUpperCase())n=n.toLowerCase().replace(/\b[a-z]/g,function(c){return c.toUpperCase()});return n}
function loadStations(){return fetch('verification/public_stations.json?t='+Math.floor(Date.now()/3600000)).then(function(r){return r.ok?r.json():null}).then(function(d){if(!d)return;
 Object.keys(d).forEach(function(k){var c=d[k];if(!c||!c.stations)return;c.stations.forEach(function(x){if(isFinite(x.lat)&&isFinite(x.lon)&&!STN[x.id])STN[x.id]={id:x.id,lat:x.lat,lon:x.lon,elev_ft:x.elev_ft,name:niceName(x.name)||x.id}})})}).catch(function(){})}
// Fresh readings with a known position, one per station (several neighborhoods can share one). NOAA estimates the
// observation service falls back to are not observations and are left out.
function obsStations(){var by={};locs.forEach(function(l){var o=live[l.id];if(!fresh(o)||!o.station||o.station_selection==='estimate')return;var st=STN[o.station];if(!st)return;var e=by[o.station];
  if(!e)e=by[o.station]={s:st,o:o,towns:[]};else if(Date.parse(o.observed_utc||0)>Date.parse(e.o.observed_utc||0))e.o=o;e.towns.push(l)});return Object.keys(by).map(function(k){return by[k]})}
function ageMin(o){return o&&o.observed_utc?Math.max(0,Math.round((Date.now()-Date.parse(o.observed_utc))/60000)):null}
function ageTxt(o){var a=ageMin(o);return a==null?'time unknown':a<2?'just now':a<60?a+' min ago':Math.floor(a/60)+' h '+(a%60)+' min ago'}
function srcLabel(o){return thirdParty(o)?'Weather Underground station (third party)':o.station_selection==='configured'?'Our own station':'Public station (NWS network)'}
function applyCorrections(){if(!D)return;var nx=D.nx,ny=D.ny,step=D.step,M=D.missing,Z=TER&&TER.z&&TER.z.length===nx*ny?TER.z:null;
 var num=new Float32Array(nx*ny),den=new Float32Array(nx*ny),S=0.04,R=Math.ceil(3*S/step),cl=Math.cos(38.5*Math.PI/180),n=0;USED={};
 obsStations().forEach(function(e){var o=e.o,st=e.s;if(thirdParty(o))return;
  var cx=Math.round((st.lon-D.west)/step),cy=Math.round((D.north-st.lat)/step);if(cx<0||cy<0||cx>=nx||cy>=ny)return;
  var base=val(rawT,st.lat,st.lon);if(!isFinite(base))return;
  // Compare like with like: the analysis is brought to the station's own height. A station far above or below
  // its grid cell (a ridge-top or canyon site) doesn't represent the cell and is skipped.
  var zs=isFinite(st.elev_ft)?st.elev_ft/3.281:null,zg=Z?Z[cy*nx+cx]:null;if(zs!=null&&zg!=null){if(Math.abs(zs-zg)>250)return;base-=LAPSE*(zs-zg)}
  var r=o.temperature_f-base;if(Math.abs(r)>12)return;
  // Older readings count for less (full weight to 30 minutes, fading to a quarter at 90).
  var a=ageMin(o)||0,wa=a<=30?1:Math.max(.25,1-(a-30)/80),zr=zs!=null?zs:zg;n++;USED[st.id]=1;
  for(var y=Math.max(0,cy-R);y<=Math.min(ny-1,cy+R);y++)for(var x=Math.max(0,cx-R);x<=Math.min(nx-1,cx+R);x++){var q=y*nx+x;if(D.t[q]===M)continue;
   var dla=(D.north-y*step)-st.lat,dlo=((D.west+x*step)-st.lon)*cl,w=Math.exp(-(dla*dla+dlo*dlo)/(2*S*S))*wa;
   // Influence stays at similar elevations: a valley station doesn't reach the ridge above it, or vice versa.
   if(Z&&zr!=null){var dz=Z[q]-zr;w*=Math.exp(-dz*dz/(2*120*120))}if(w<.01)continue;num[q]+=w*r;den[q]+=w;}});
 corrN=n;corrV++;dropField();var t=new Int16Array(nx*ny),fl=D.fl?new Int16Array(nx*ny):null;
 for(var i=0;i<nx*ny;i++){var c=den[i]>0?num[i]/(den[i]+.12):0,v=D.t[i];t[i]=v===M?M:Math.round(v+c);if(fl){var u=D.fl[i];fl[i]=u===M?M:Math.round(u+c)}}
 NOW.t=field(t,nx,ny,step);delete NOW.an;if(fl)NOW.fl=field(fl,nx,ny,step);fcCache={};if(fcI)F=stepFields(fcI);}

// ---------- Painting ----------
var overlay=null,isoLayer=null,isoMinor=null,cache={},renderer=L.canvas({pane:'iso',padding:.3});
// Legend range: the current field plus the ensemble's own range over the forecast (cheap, and keeps the scale
// fixed while the timeline plays).
var rangeCache={};
// Temperature layers always use the full statewide scale, so a color means the same degree everywhere and at
// every time step.
function range(l){if(l.fixed)return l.fixed;if(l.col===TEMP)return [T_MIN,T_MAX];var key=l.k+':'+(D&&D.valid_utc)+':'+fcSteps.length;if(rangeCache[key])return rangeCache[key];var lo=1e9,hi=-1e9,f=NOW[l.k];
 if(f)for(var i=0;i<f.a.length;i++){var v=f.a[i];if(v===D.missing)continue;v/=f.scale;if(v<lo)lo=v;if(v>hi)hi=v}
 var ek=l.k==='fl'?'t':l.k;fcSteps.forEach(function(st){var a=st[ek];if(!a)return;for(var j=0;j<a.length;j++){if(a[j]<lo)lo=a[j];if(a[j]>hi)hi=a[j]}});
 lo=Math.floor(lo/10)*10;hi=Math.ceil(hi/10)*10;if(hi-lo<20)hi=lo+20;var r=[lo,hi];return (rangeCache[key]=r);}
function fieldBox(f){return f.north!=null?{n:f.north,s:f.north-(f.ny-1)*f.step,w:f.west,e:f.west+(f.nx-1)*f.step,own:true}:{n:D.north,s:D.south,w:D.west,e:D.east}}
// Field layer: ONE canvas that stays on the map. Each time step is drawn straight into it (no PNG encode/decode,
// no swapping of image layers), so scrubbing through time never shows the basemap between frames.
// While the slider moves, a lighter image is drawn (still finer than the 2.5 km data); once it rests, the
// full-detail image is computed in small slices between frames and swapped in.
var FieldLayer=L.ImageOverlay.extend({_initImage:function(){var c=this._image=this._url;L.DomUtil.addClass(c,'leaflet-image-layer');
 if(this._zoomAnimated)L.DomUtil.addClass(c,'leaflet-zoom-animated');if(this.options.className)L.DomUtil.addClass(c,this.options.className);c.onselectstart=L.Util.falseFn;c.onmousemove=L.Util.falseFn}});
var fieldCv=null,fieldLayer=null,shownKey=null,shownHi=false,LRU=[],HI={},HIL=[],hiJob=null,fadeNext=false;
function fieldSize(B,W){var mercY=function(la){return Math.log(Math.tan(Math.PI/4+la*Math.PI/360))};return {W:W,H:Math.round(W*(mercY(B.n)-mercY(B.s))/((B.e-B.w)*Math.PI/180)),yN:mercY(B.n),yS:mercY(B.s)}}
function fieldRows(l,f,B,z,p,r0,r1){var W=z.W,H=z.H,yN=z.yN,yS=z.yS;
 for(var r=r0;r<r1;r++){var my=yN-(r+.5)/H*(yN-yS),lat=(2*Math.atan(Math.exp(my))-Math.PI/2)*180/Math.PI;
  for(var c=0;c<W;c++){var lon=B.w+(c+.5)/W*(B.e-B.w),v=val(f,lat,lon);if(!isFinite(v))continue;var a=alphaOf(l,v);if(!a)continue;
   // Model-domain edge (open ocean, Oregon, Nevada, Mexico): fade over the last half degree instead of a hard cut.
   if(B.own)a=Math.round(a*Math.min(1,(lat-B.s)/.5,(B.n-lat)/.5,(lon-B.w)/.5,(B.e-lon)/.5));
   var col=l.colAt?l.colAt(v,lat,lon):l.col(v),k=(r*W+c)*4;p[k]=col[0];p[k+1]=col[1];p[k+2]=col[2];p[k+3]=a;}}}
function fullW(B){return LEAN&&cur.k!=='or'?1400:B.own?1900:1700}
var LOW_MAX=LEAN?12:32,HI_MAX=LEAN?1:2,scrubbed=!LEAN; // forecast steps are pre-drawn on phones only once the timeline is used
function dropField(){cache={};LRU=[]}
function fieldKey(l,i){return D.valid_utc+':'+i+':'+l.k+(l.k==='or'&&RAD?':'+radT():'')+(l.k==='t'||l.k==='fl'||l.k==='an'||i?':'+corrV:'')+(l.k==='an'?':'+(NORM?1:0):'')}
function lowIm(l,f,B,key){var im=cache[key];if(!im){var z=fieldSize(B,Math.round((B.own?1900:1700)/2.6));im=new ImageData(z.W,z.H);fieldRows(l,f,B,z,im.data,0,z.H);cache[key]=im;LRU.push(key);while(LRU.length>LOW_MAX)delete cache[LRU.shift()]}return im}
function paint(){if(cur.k==='an')ensureAn();var l=cur,f=F[l.k];if(!f){if(fieldLayer)fieldLayer.setOpacity(0);return}
 var key=fieldKey(l,fcI),B=fieldBox(f);prefetch();
 if(fadeNext){fadeNext=false;ghost()}
 if(key===shownKey&&fieldLayer){fieldLayer.setOpacity(1);if(!shownHi)hiRes(key,l,f,B);return}
 if(hiJob){clearTimeout(hiJob.t);cancelAnimationFrame(hiJob.f);hiJob=null}
 var im=HI[key];shownHi=!!im;
 if(!im)im=lowIm(l,f,B,key);
 showIm(im,B);shownKey=key;if(!shownHi)hiRes(key,l,f,B);}
function showIm(im,B){var bb=L.latLngBounds([[B.s,B.w],[B.n,B.e]]);
 if(!fieldLayer){fieldCv=document.createElement('canvas');fieldLayer=new FieldLayer(fieldCv,bb,{pane:'field',className:'tm-field'}).addTo(map)}
 else if(!fieldLayer.getBounds().equals(bb))fieldLayer.setBounds(bb);
 if(fieldCv.width!==im.width||fieldCv.height!==im.height){fieldCv.width=im.width;fieldCv.height=im.height}
 fieldCv.getContext('2d').putImageData(im,0,0);fieldLayer.setOpacity(1);}
// Full detail once the slider rests: ~10 ms of rows per frame, so the page stays responsive; dropped if the step changes.
function hiRes(key,l,f,B){if(hiJob&&hiJob.key===key)return;if(hiJob){clearTimeout(hiJob.t);cancelAnimationFrame(hiJob.f)}
 var z=fieldSize(B,fullW(B)),im=null,r=0,job=hiJob={key:key,f:0};
 job.t=setTimeout(function step(){if(hiJob!==job)return;if(!im)im=new ImageData(z.W,z.H);var t0=performance.now();
  while(r<z.H&&performance.now()-t0<10){var r1=Math.min(z.H,r+8);fieldRows(l,f,B,z,im.data,r,r1);r=r1}
  if(r<z.H){job.f=requestAnimationFrame(step);return}
  hiJob=null;HI[key]=im;HIL.push(key);while(HIL.length>(cur.k==='or'?RFR.length+1:HI_MAX))delete HI[HIL.shift()];if(shownKey===key){showIm(im,B);shownHi=true}},220)}
// In idle time, pre-draw the other forecast steps of the chosen layer (nearest first), so scrubbing mostly just
// shows images that are already drawn. Stops as soon as the layer or step changes; one step per idle slot.
var preT=null,preGen=0;function prefetch(){clearTimeout(preT);var g=++preGen;if(!scrubbed)return;preT=setTimeout(function(){if(!E||!D||g!==preGen)return;var l=cur,c=fcI,order=[],j=0;
 for(var d=1;d<(LEAN?6:fcSteps.length);d++)[c+d,c-d].forEach(function(i){if(i>=0&&i<fcSteps.length)order.push(i)});
 var idle=window.requestIdleCallback?function(cb){return requestIdleCallback(cb,{timeout:250})}:function(cb){return setTimeout(cb,40)};
 (function next(){if(g!==preGen||cur!==l)return;while(j<order.length){var i=order[j++],f=stepFields(i)[l.k];if(!f)continue;var k=fieldKey(l,i);if(cache[k]||HI[k])continue;lowIm(l,f,fieldBox(f),k);break}if(j<order.length)idle(next)})()},600)}
// Layer switches cross-fade: a snapshot of the old field fades out ON TOP of the new one, so the basemap never shows through.
function ghost(){if(!fieldLayer||!fieldCv.width||+fieldLayer.options.opacity===0)return;var g=document.createElement('canvas');g.width=fieldCv.width;g.height=fieldCv.height;g.getContext('2d').drawImage(fieldCv,0,0);
 var gl=new FieldLayer(g,fieldLayer.getBounds(),{pane:'field',className:'tm-field-ghost'}).addTo(map);
 requestAnimationFrame(function(){requestAnimationFrame(function(){gl.setOpacity(0)})});setTimeout(function(){map.removeLayer(gl);g.width=g.height=0},330)}
// Isotherms: marching squares on the grid itself, so the lines agree exactly with the colors.
// Contour lines are an option: off by default on phones (a clean map first), on by default on desktop.
var isoOn=DESK.matches;try{var _io=localStorage.getItem('dwl-map-iso');if(_io!==null)isoOn=_io==='1'}catch(_){}
// The lines are traced on a lightly smoothed copy of the grid (two 3x3 averaging passes), so whole-degree steps in
// the data don't draw as boxy stair-steps; the colors themselves are never smoothed.
function smoothGrid(a,nx,ny,M){var g=new Float32Array(nx*ny),h=new Float32Array(nx*ny);for(var i=0;i<g.length;i++)g[i]=a[i]===M?NaN:a[i];
 for(var pass=0;pass<2;pass++){for(var y=0;y<ny;y++)for(var x=0;x<nx;x++){var q=y*nx+x;if(g[q]!==g[q]){h[q]=NaN;continue}var s0=0,n=0;
   for(var dy=-1;dy<=1;dy++){var yy=y+dy;if(yy<0||yy>=ny)continue;for(var dx=-1;dx<=1;dx++){var xx=x+dx;if(xx<0||xx>=nx)continue;var v=g[yy*nx+xx];if(v===v){s0+=v;n++}}}h[q]=s0/n}
  var t=g;g=h;h=t}return g}
function isolines(){if(isoLayer){map.removeLayer(isoLayer);isoLayer=null;isoMinor=null}var l=cur,f=F[l.k];if(!l.iso||!f||(!isoOn&&!l.ua))return;
 // Upper-air charts are their contours (500 hPa heights etc.), so they always draw. The model's 25 km grid is
 // resampled 4x finer and smoothed first, so lines come out as smooth curves without little closed blobs.
 // The on/off switch is for the surface layers.
 var nx=f.nx,ny=f.ny,s=f.step,A;
 if(l.ua){var U=4,ux=(nx-1)*U+1,uy=(ny-1)*U+1,B=new Float32Array(ux*uy);for(var yy=0;yy<uy;yy++){var gy=yy/U,y0=Math.min(ny-2,Math.floor(gy)),dy=gy-y0;for(var xx=0;xx<ux;xx++){var gx=xx/U,x0=Math.min(nx-2,Math.floor(gx)),dx=gx-x0,
   a00=f.a[y0*nx+x0],a01=f.a[y0*nx+x0+1],a10=f.a[(y0+1)*nx+x0],a11=f.a[(y0+1)*nx+x0+1];B[yy*ux+xx]=a00*(1-dx)*(1-dy)+a01*dx*(1-dy)+a10*(1-dx)*dy+a11*dx*dy}}
  A=B;for(var sp=0,np_=l.k==='z500'||l.k==='th'?3:6;sp<np_;sp++)A=smoothGrid(A,ux,uy,NaN);nx=ux;ny=uy;s=s/U}
 else A=smoothGrid(f.a,f.nx,f.ny,D.missing);
 var M=NaN,minor=[],major=[],hot=[],step=l.iso,N0=f.north!=null?f.north:D.north,W0=f.west!=null?f.west:D.west,P=function(x,y){return [N0-y*s,W0+x*s]};
 for(var y=0;y<ny-1;y++)for(var x=0;x<nx-1;x++){var a=A[y*nx+x],b=A[y*nx+x+1],c=A[(y+1)*nx+x+1],d=A[(y+1)*nx+x];
  if(a!==a||b!==b||c!==c||d!==d)continue;var mn=Math.min(a,b,c,d),mx=Math.max(a,b,c,d);if(mx-mn<1e-6)continue;
  for(var L0=Math.ceil((mn+.001)/step)*step;L0<=mx;L0+=step){var Lv=L0,pts=[];
   if((a<Lv)!==(b<Lv))pts.push(P(x+(Lv-a)/(b-a),y));if((b<Lv)!==(c<Lv))pts.push(P(x+1,y+(Lv-b)/(c-b)));
   if((d<Lv)!==(c<Lv))pts.push(P(x+(Lv-d)/(c-d),y+1));if((a<Lv)!==(d<Lv))pts.push(P(x,y+(Lv-a)/(d-a)));
   var out=((l.k==='th'&&Math.abs(L0-540)<.01)||(l.k==='t850'&&Math.abs(L0)<.01))?hot:(l.ua||L0%(step*2)===0)?major:minor;
   if(pts.length===2)out.push(pts);else if(pts.length===4){var ctr=(a+b+c+d)/4;if((ctr<Lv)===(a<Lv)){out.push([pts[0],pts[1]]);out.push([pts[2],pts[3]])}else{out.push([pts[3],pts[0]]);out.push([pts[1],pts[2]])}}}}
 var ink=LIGHT?'#0b1724':'#fff';
 isoMinor=L.polyline(minor,{renderer:renderer,color:ink,opacity:LIGHT?.2:.18,weight:1,interactive:false,smoothFactor:0});
 isoLayer=L.layerGroup([L.polyline(hot,{renderer:renderer,color:l.k==='th'?'#0069C9':ink,opacity:l.k==='th'?.95:.7,weight:l.k==='th'?2.6:1.7,interactive:false,smoothFactor:0}),L.polyline(major,{renderer:renderer,color:ink,opacity:l.ua?(LIGHT?.45:.42):(LIGHT?.32:.3),weight:1.1,interactive:false,smoothFactor:0})]).addTo(map);isoZoom();}
function isoZoom(){if(!isoLayer||!isoMinor)return;var want=map.getZoom()>=8.5;if(want&&!isoLayer.hasLayer(isoMinor))isoLayer.addLayer(isoMinor);else if(!want&&isoLayer.hasLayer(isoMinor))isoLayer.removeLayer(isoMinor);}
map.on('zoomend',isoZoom);

// ---------- Wind arrows ----------
var arrowCv=document.createElement('canvas');arrowCv.className='tm-arrows';map.getPane('arrows').appendChild(arrowCv);
function arrows(){var g=arrowCv.getContext('2d'),sz=map.getSize(),dpr=Math.min(window.devicePixelRatio||1,2),on=cur.arrows&&F.ws&&F.wd;
 if(!on){if(arrowCv.width)arrowCv.width=arrowCv.height=0;return}
 var aw=Math.round(sz.x*dpr),ah=Math.round(sz.y*dpr);if(arrowCv.width!==aw||arrowCv.height!==ah){arrowCv.width=aw;arrowCv.height=ah}arrowCv.style.width=sz.x+'px';arrowCv.style.height=sz.y+'px';
 L.DomUtil.setPosition(arrowCv,map.containerPointToLayerPoint([0,0]));g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,sz.x,sz.y);
 var sp=46;for(var y=sp/2;y<sz.y;y+=sp)for(var x=sp/2+((y/sp|0)%2)*sp/2;x<sz.x;x+=sp){var ll=map.containerPointToLatLng([x,y]),w=val(F.ws,ll.lat,ll.lng),d=val(F.wd,ll.lat,ll.lng);
  if(!isFinite(w)||!isFinite(d)||w<1)continue;var len=Math.min(26,9+w*.9),ang=(d+180)*Math.PI/180;
  g.save();g.translate(x,y);g.rotate(ang);g.lineCap='round';g.lineJoin='round';
  for(var pass=0;pass<2;pass++){g.strokeStyle=pass?'rgba(255,255,255,.92)':'rgba(4,14,26,.55)';g.lineWidth=pass?1.8:4;g.beginPath();g.moveTo(0,len/2);g.lineTo(0,-len/2);g.moveTo(-4.5,-len/2+5.5);g.lineTo(0,-len/2);g.lineTo(4.5,-len/2+5.5);g.stroke();}
  g.restore();}}
map.on('moveend zoomend resize',arrows);map.on('zoomstart',function(){arrowCv.style.opacity=0});map.on('zoomend',function(){arrowCv.style.opacity=1});

// ---------- Header status: analysis valid time and freshness ----------
var lastOk=0;
function status(){loopUI();var el=$('tm-when');if(!D){el.innerHTML='<span class="tm-dot stale"></span>Map data unavailable';return}
 if(!fcI&&cur.k==='or'&&RAD){var ag=radarAge(),rc=ag<=15?'current':ag<=30?'delayed':'stale';el.innerHTML='<span class="tm-dot '+rc+'" aria-hidden="true"></span>'+(RFR.length>1&&RI<RFR.length-1?'Radar loop ':'Observed radar ')+new Date(radT()).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'})+(rc==='current'?'':' · '+(rc==='delayed'?'Delayed':'Out of date, '+(ag<90?Math.round(ag)+' min':Math.round(ag/60*2)/2+' h')+' old'));el.title='NOAA MRMS radar mosaic scan, '+Math.round(ag)+' minutes ago';return}
 if(fcI){var s=fcSteps[fcI],stale=E&&Date.now()-Date.parse(String(E.init_utc).replace(/Z?$/,'Z'))>20*3600000;el.innerHTML='<span class="tm-dot '+(stale?'stale':'fc')+'" aria-hidden="true"></span><span class="long">Forecast · </span>'+fcWhen(s)+' · ECMWF '+runZ()+(stale?' · Out of date':'');el.title='ECMWF '+runZ()+' run, started '+runTxt()+' PT · forecast valid '+new Date(s.ms).toLocaleString('en-US',{timeZone:'America/Los_Angeles'})+', from the run started '+runTxt()+(stale?'. This model run is more than 20 hours old.':'');return}
 var v=new Date(D.valid_utc.replace(/Z?$/,'Z')),age=(Date.now()-v)/60000,cls=age<=60?'current':age<=150?'delayed':'stale',word=cls==='current'?'Current':cls==='delayed'?'Delayed':'Out of date';
 el.innerHTML='<span class="tm-dot '+cls+'" aria-hidden="true"></span>NOAA RTMA<span class="long"> valid</span> '+v.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'})+' · '+word;
 el.title=word+': NOAA analysis valid '+v.toLocaleString('en-US',{timeZone:'America/Los_Angeles'})+' (not a live observation)';}

// ---------- Legend, layer button, explorer ----------
function fmt(l,v){if(!isFinite(v))return '–';if(l.signed){var n=Math.round(tempDisp(v)-tempDisp(0));return (n>0?'+':n<0?'−':'')+Math.abs(n)+'°'}if(l.ua){if(l.k==='t850')return Math.round(U&&U.temp()==='F'?U.tempC(v):v)+(U&&U.temp()==='F'?'°':'°C');if(l.k==='w250')return Math.round(windDispKt(v))+(U&&U.wind()==='mph'?' mph':' kt');return Math.round(v)+(l.k==='r700'?'%':'')}if(l.k==='rp'||l.k==='ra')return v<.005?'0':v<.995?v.toFixed(2).replace(/^0/,''):v.toFixed(1);if(l.k==='vis')return v>=10?'10+':v<1?(Math.round(v*4)/4).toString().replace(/^0/,''):Math.round(v).toString();
 if((l.k==='ws'||l.k==='wg')&&v<1)return 'Calm';if(l.k==='ws'||l.k==='wg')return Math.round(windDispMph(v));if(l.col===TEMP||l.k==='td'||l.k==='t'||l.k==='fl')return Math.round(tempDisp(v))+'°';return Math.round(v)+(l.k==='cc'||l.k==='rh'||l.k==='pp'?'%':'°');}
function rampCss(l,lo,hi){var st=[],n=l.col===TEMP?75:24;for(var i=0;i<=n;i++){var v=lo+(hi-lo)*i/n,c=l.col(v),a=Math.max(alphaOf(l,v)/255,.55);st.push('rgba('+c.join(',')+','+a.toFixed(2)+') '+(i/n*100).toFixed(1)+'%');}return 'linear-gradient(90deg,'+st.join(',')+')';}
function legend(){var l=cur,rg=range(l),lo=rg[0],hi=rg[1];$('tm-ramp').style.background=l.k==='or'?'linear-gradient(90deg,'+DBZ_ST.map(function(a,i){return a[1]+' '+(i/(DBZ_ST.length-1)*100).toFixed(1)+'%'}).join(',')+')':l.k==='rr'?'linear-gradient(90deg,'+RR_ST.map(function(a,i){return a[1]+' '+(i/(RR_ST.length-1)*100).toFixed(1)+'%'}).join(',')+')':l.k==='rp'?'linear-gradient(90deg,'+RAIN_ST.map(function(a,i){return a[1]+' '+(i/(RAIN_ST.length-1)*100).toFixed(1)+'%'}).join(',')+')':l.k==='ra'?'linear-gradient(90deg,'+RAINT_ST.map(function(a,i){return a[1]+' '+(i/(RAINT_ST.length-1)*100).toFixed(1)+'%'}).join(',')+')':rampCss(l,lo,hi);
 var div=l.k==='t850'?10:l.k==='z500'?18:l.k==='th'?30:l.k==='r700'?25:l.k==='w250'?26:l.k==='rp'?.25:l.k==='cc'||l.k==='rh'||l.k==='pp'?25:l.k==='vis'?1:l.col===TEMP?30:(hi-lo>90?20:10),tk=[];for(var t=lo;t<=hi+1e-9;t+=div)tk.push(t);
 var lab=function(t,last){if(l.k==='vis')return t===7?'7+ mi':String(t);if(l.k==='ws'||l.k==='wg')return last?Math.round(windDispMph(t))+' '+(U?U.windUnit():'mph'):String(Math.round(windDispMph(t)));if(l.k==='cc'||l.k==='rh'||l.k==='pp')return t+'%';if(l.k==='rp')return last?'2+ in':String(t).replace(/^0/,'');if(l.k==='ra')return last?'8+ in':String(t).replace(/^0/,'');if(l.k==='rr'||l.k==='or')return t;if(l.k==='t850')return Math.round(U&&U.temp()==='F'?U.tempC(t):t)+(last?(U&&U.temp()==='F'?' °F':' °C'):'');if(l.k==='w250')return Math.round(windDispKt(t))+(last?' '+(U?U.windUnit():'kt'):'');if(l.ua)return Math.round(t)+(last?' '+l.unit:'');if(l.col===TEMP&&i0(t)&&rg.under)return '<'+Math.round(tempDisp(t))+'°';if(l.col===TEMP&&t===hi&&rg.over)return Math.round(tempDisp(t))+'°+';return Math.round(l.col===TEMP||l.k==='td'?tempDisp(t):t)+'°';};var i0=function(t){return t===lo};
 if(l.k==='rp')tk=[.01,.1,.5,1,2];if(l.k==='ra')tk=[.01,.1,.5,1,2,4,8];if(l.k==='rr')tk=['Light','Moderate','Heavy'];if(l.k==='or')tk=['5','25','45','65 dBZ'];
 // Temperature: labels sit at their true place on the (fixed) scale.
 var tt=$('tm-ticks');tt.classList.toggle('abs',l.col===TEMP);
 if(l.col===TEMP)tt.innerHTML=[-20,0,20,40,60,80,100,130].map(function(t){var x=(t-lo)/(hi-lo)*100,d=Math.round(tempDisp(t));return '<span style="left:'+x.toFixed(2)+'%'+(x<=0?';transform:none':x>=100?';transform:translateX(-100%)':'')+'">'+(d<0?'−'+(-d):d)+'°</span>'}).join('');
 else tt.innerHTML=tk.map(function(t,i){return '<span>'+lab(t,i===tk.length-1)+'</span>'}).join('');
 $('tm-ramp').setAttribute('aria-label',l.name+' color scale from '+lab(lo)+' to '+lab(hi,true));
 var v=D?new Date(D.valid_utc.replace(/Z?$/,'Z')).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'}):'';
 $('tm-src').innerHTML=l.k==='d24'&&!F.d24?'<span><b>No 24-hour change for this time</b> · the current forecast run starts later than 24 hours before it</span>':!fcI&&l.k==='or'&&RAD?'<span><b>Observed · NOAA MRMS radar mosaic</b> · scan '+new Date(radT()).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'})+' PT · <i class="mi-sw" style="background:#4682E3"></i>snow <i class="mi-sw" style="background:#E98BBB"></i>hail/mix</span>':!fcI&&l.fcOnly?'<span>Rain is forecast only: move the timeline ahead to see each period</span>':fcI?'<span>'+(F[l.k]?'<b>'+runLbl()+(l.k==='rr'||l.ua?' · main run':' · 50-member ensemble')+'</b> · ':'')+(l.k==='rr'&&F.rr?'Rain or snow falling at '+fcWhen(fcSteps[fcI])+' · <i class="mi-sw" style="background:#4682E3"></i>snow <i class="mi-sw" style="background:#E98BBB"></i>mix</span>'+'<span hidden>':'')+(l.fcOnly&&F[l.k]&&l.k==='ra'?'Total from '+raFrom()+' through '+fcWhen(fcSteps[fcI])+' · uncolored = under .01 in · ':'')+(l.fcOnly&&F[l.k]&&(l.k==='rp'||l.k==='pp')?'Precipitation in the '+(fcSteps[fcI].rh||3)+' hours ending '+fcWhen(fcSteps[fcI])+(l.k==='rp'?' · uncolored = dry (under .01 in)':'')+' · ':'')+(F[l.k]?'initialized '+runTxt()+' PT · '+esc(l.unit):'Not forecast by the ensemble: showing nothing for this hour')+'</span>':'<span>'+esc(l.src)+(v?' · valid '+v:'')+(pubTxt()?' · updated '+pubTxt():'')+' · '+esc(l.unit)+'</span>'+(l.live&&l.k!=='vis'?'<button type="button" class="key stn-tg" id="tm-stn" aria-pressed="'+stnOn+'" title="Show or hide station observations"><i></i>Stations</button>':'');
 if(fcI&&(l.k==='an'||l.k==='d24')&&F[l.k]){var sp=$('tm-src').querySelector('span');if(sp)sp.insertAdjacentHTML('beforeend',l.k==='an'?' · vs. NOAA 1991–2020 normals':' · vs. 24 hours earlier')}
 var tg=$('tm-stn');if(tg)tg.onclick=function(){stnOn=!stnOn;try{localStorage.setItem('dwl-map-stn',stnOn?'1':'0')}catch(_){}tg.setAttribute('aria-pressed',String(stnOn));layout()};
 $('tm-name').innerHTML=esc(l.name)+' <small>California</small>';$('tm-layer-ico').innerHTML=ico(l.k);$('tm-layer-name').textContent=l.tab;
 $('mx-about').textContent=l.about;status();}
function hasLayer(l){if(l.k==='an')return !!D;if(l.obs)return !!D;if(l.ua)return !!E&&!uaFail&&fcSteps.length>1&&(!UA||!!fcSteps[1][l.k]);return !!NOW[l.k]||(l.fcOnly&&!!E&&fcSteps.length>1&&!!fcSteps[1][l.k])}
var CATN={'Temperature':'Thermodynamics','Wind':'Wind','Sky & visibility':'Sky & visibility','Rain':'Precipitation','Upper level analysis':'Upper level analysis'};
ICON.ra=ICON.rp;
var SUB={t:'Air temperature',fl:'With wind & humidity',td:'Moisture in the air',rh:'Relative humidity',ws:'Sustained, 10 m',wg:'Peak gusts',cc:'Total cloud cover',vis:'How far you can see',
 an:'Vs. 1991–2020 normal',d24:'Vs. same time yesterday',rp:'Total per period',ra:'Running total from now',rr:'Model rate · not observed',pp:'At least .01 in',or:'Doppler mosaic · now',t850:'~5,000 ft',z500:'~18,000 ft',th:'Air-mass warmth · 540 line',r700:'~10,000 ft',w250:'Jet stream'};
function timeOk(l){if(l.k==='an')return !!D;if(l.obs)return !fcI&&!!NOW[l.k];return fcI?(!!F[l.k]||(l.ua&&!UA)):(!!NOW[l.k]||!!l.fcOnly)}
function buildExplorer(){var cats=[],box=$('mx-cats');LAYERS.forEach(function(l){if(!hasLayer(l))return;if(cats.indexOf(l.cat)<0)cats.push(l.cat)});
 box.innerHTML=cats.map(function(c){var items=LAYERS.filter(function(l){return l.cat===c&&hasLayer(l)}).map(function(l){var rg=range(l),ok=timeOk(l);
   return '<button type="button" class="mx-item" data-k="'+l.k+'" aria-pressed="'+(l===cur)+'"'+(ok?'':' disabled')+'>'+ico(l.k)+'<b>'+esc(l.name)+'<small>'+esc(ok?SUB[l.k]||'':fcI?'Now only':l.obs?'No recent radar scan':'Not available now')+'</small></b></button>'}).join(''),
   adv=LAYERS.some(function(l){return l.cat===c&&l.adv});
  if(adv)return '<details class="mx-cat mx-adv"'+(cur.adv?' open':'')+'><summary><h3>Advanced · '+esc(CATN[c]||c)+'</h3></summary><div class="mx-grid">'+items+'</div></details>';
  return '<div class="mx-cat"><h3>'+esc(CATN[c]||c)+'</h3><div class="mx-grid">'+items+'</div></div>'}).join('')
  +'<div class="mx-cat mx-opts"><h3>Map options</h3><button type="button" class="mx-tog" id="mx-iso" aria-pressed="'+isoOn+'"><span><b>Contour lines</b><small>Every 5°, smoothed · advanced</small></span><i aria-hidden="true"></i></button></div>';
 $('mx-iso').onclick=function(){isoOn=!isoOn;try{localStorage.setItem('dwl-map-iso',isoOn?'1':'0')}catch(_){}this.setAttribute('aria-pressed',String(isoOn));isolines()};
 box.querySelectorAll('.mx-item').forEach(function(b){b.onclick=function(){if(b.disabled)return;setLayer(b.dataset.k);if(!DESK.matches)explorer(false)}});}
function explorer(open){var mx=$('mx');if(open===undefined)open=mx.hidden;if(open)buildExplorer();mx.hidden=!open;$('tm-layer-btn').setAttribute('aria-expanded',String(open));if(D){layout();extremes()}
 if(open){if(!DESK.matches)closeInspector();var a=mx.querySelector('[aria-pressed="true"]');if(a)a.focus({preventScroll:true});}}
$('tm-layer-btn').onclick=function(){explorer()};$('mx-x').onclick=function(){explorer(false);$('tm-layer-btn').focus()};
function setLayer(k){var L0=BY[k];if(k==='d24'&&!PAST)loadPast();if(k==='an'&&!NORM){loadNormals();}if(L0&&L0.ua&&!UA&&!uaFail&&E){$('tm-src').innerHTML='<span>Loading upper-air data…</span>';loadUA().then(function(){if(fcI)F=stepFields(fcI);buildExplorer();setLayer(k)});return}if(!L0||!hasLayer(L0)||(fcI&&!F[k]&&k!=='d24'&&k!=='an')||(L0.obs&&!NOW[k]))k='t';cur=BY[k];if(fcI)fcExtra(F);
// Rain and the upper-air charts are forecast only: choosing one at "Now" moves the timeline to the first forecast period.
 if((cur.fcOnly||cur.ua)&&!fcI&&fcSteps.length>1){setStep(1);}try{localStorage.setItem('dwl-map-layer',k)}catch(_){}
 var u=new URL(location.href);if(k==='t')u.searchParams.delete('layer');else u.searchParams.set('layer',k);history.replaceState(null,'',u);
 document.querySelectorAll('.mx-item').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.k===k))});
 if(!D)return;fadeNext=true;paint();isolines();legend();layout();arrows();extremes();}

// ---------- Bubbles ----------
var bubbles=L.layerGroup().addTo(map),cityLayer=L.layerGroup().addTo(map),selKey=null;
// Marker size follows zoom: small with the name underneath statewide, a little larger with the name beside it
// from regional zoom in.
function SZ(z){return z<7?{c:26,f:11,cls:' s1'}:z<9?{c:29,f:11.5,cls:' s2'}:{c:32,f:12.5,cls:''}}
function circleW(l,v){var c=SZ(map.getZoom()).c;return (l.k==='cc'||l.k==='vis'||l.k==='rh'||l.k==='rp'||l.k==='ra'||l.k==='pp'||((l.k==='ws'||l.k==='wg')&&v<1))?c+8:c}
function nameW(n,f){return n?Math.round(n.length*(f||12.5)*.6)+8:0}
// pos: where the name sits relative to the circle (r, l, b, t), chosen by layout() to avoid collisions.
function bubble(lat,lon,v,isLive,key,onTap,name,pos,tier){var l=cur,c=l.col(v)||[90,110,130],dark=inkDark(c),z=map.getZoom(),sz=SZ(z),cw=circleW(l,v),wide=cw>sz.c;
 // Name hierarchy: major cities bright, secondary towns softer, neighborhoods smallest; each steps up a level once zoomed in.
 var nt=tier?Math.max(1,Math.min(3,z>=9?tier-1:tier)):1;
 var html='<div class="tm-mk'+sz.cls+' n'+nt+' at-'+(pos||'r')+(key===selKey?' sel':'')+'"><div class="tm-bub'+(isLive?' live':'')+(dark?' dark':'')+(wide?' wide':'')+'" style="background:'+css(c)+'">'+fmt(l,v)+'</div>'+(name?'<span class="tm-nm">'+esc(name)+'</span>':'')+'</div>';
 var m=L.marker([lat,lon],{icon:L.divIcon({className:'',html:html,iconSize:[cw,cw],iconAnchor:[cw/2,cw/2]}),keyboard:true,title:key,riseOnHover:true});
 m.on('click',function(e){L.DomEvent.stopPropagation(e);onTap()});m.on('keypress',function(e){if(e.originalEvent.key==='Enter')onTap()});return m;}
function near(lat,lon,list,d){return list.some(function(o){return Math.abs(o.lat-lat)<d&&Math.abs(o.lon-lon)<d*1.3})}
function locName(l){return l.heading||(l.neighborhood===l.area?l.area:l.neighborhood+', '+l.area)}
function cityVal(c){var l=cur;if(fcI)return val(F[l.k],c.lat,c.lon);if(l.k==='t'||l.k==='fl'||l.k==='rh'){var v=val(F[l.k],c.lat,c.lon);return isFinite(v)?v:c[l.k]}return c[l.k]!=null?c[l.k]:val(F[l.k],c.lat,c.lon)}
// Bigger places first, so the zoomed-out map keeps the names people navigate by.
var MAJOR=['San Francisco','Los Angeles','Sacramento','San Diego','Fresno','Redding','Eureka','Bakersfield','South Lake Tahoe','Palm Springs','Bishop','Death Valley',
 'San Jose','Santa Barbara','Monterey','Barstow','Alturas','Mount Shasta','Chico','Ukiah','Paso Robles','Yosemite Valley','Needles','El Centro','Crescent City','Susanville',
 'Oakland','Santa Rosa','Stockton','Modesto','Riverside','Lancaster','San Luis Obispo','Twentynine Palms','Big Bear Lake','Mammoth Lakes','Truckee','Visalia','Merced','Blythe',
 'Ridgecrest','Lone Pine','Yreka','Weaverville','Quincy','Fort Bragg','Walnut Creek','Long Beach','Coalinga','Three Rivers','Kernville','Tehachapi','Bridgeport','Big Sur',
 'King City','Julian','Baker','Garberville','Chester','Mariposa','Los Banos','Lompoc','Idyllwild','Willows','Jackson','Ojai','San Bernardino','Santa Cruz','Salinas','Napa'];
function rank(n){var i=MAJOR.indexOf(n);return i<0?99:i}
// Generic neighborhood names ("Downtown") repeat across towns, so those show the town instead.
var GENERIC=/^(downtown|central|uptown|midtown|old town|town center|village|city center)$/i;
function shortName(lc){var n=lc.neighborhood;return !n||n===lc.area||GENERIC.test(n.trim())?lc.area:n}
// Each marker is a value circle with its place name beside it. Markers that would overlap are dropped, or keep
// only their circle when the name doesn't fit.
// Modeled markers: the statewide place list (D.cities) and, zoomed in, the site's neighborhoods, each valued from the
// selected analysis or forecast field. Ordered so the zoomed-out map keeps one marker per climate region.
// The biggest metro centers always carry their names, whatever tier the data file gives them.
var METRO=['San Francisco','Oakland','San Jose','Sacramento','Los Angeles','San Diego','Fresno'];
function tierOf(c){if(METRO.indexOf(c.name)>=0)return 1;if(c.tier)return c.tier;var r=rank(c.name);return r<28?1:r<99?2:3}
var TIERZ={1:0,2:6.5,3:8};
// Neighborhood names people recognize: "Moraga", not the street-level name; "Downtown" becomes the town.
// A town's main location (id = town, e.g. danville at Sycamore Valley) is labeled with the town's name.
function townLoc(lc){return !!lc.area&&normName(lc.area)===lc.id}
function locLabel(lc){if(townLoc(lc))return lc.area;var n=lc.short||lc.neighborhood;return !n||/downtown|civic center/i.test(n)||GENERIC.test(n.trim())?lc.area:n}
// all=true: every place in the dataset, whatever the zoom (the comparison set for warmest / coldest).
// Our own towns (the site's locations) are placed and named right after the metro centers from Bay Area zoom in,
// ahead of the data file's neighborhoods and the station readings.
// Every other California city and town (basemap/ca_places.json, from the base map itself, largest first): bigger ones
// from regional zoom, smaller ones as you zoom in. They are always named; one whose name doesn't fit is left out.
var PLACES=[];fetch('basemap/ca_places.json?v=1').then(function(r){return r.ok?r.json():[]}).then(function(a){PLACES=a;if(D){layout();extremes()}}).catch(function(){});
function placeMin(z){return z<7.5?Infinity:z<8.5?100000:z<9.25?40000:z<10?20000:z<10.75?5000:0}
function modelSet(z,all){var out=[],seen=new Set(),cs=D.cities||[],ours=z>=9||all;
 var isOurs=function(c){return locs.some(function(lc){return Math.abs(c.lat-lc.lat)<.02&&Math.abs(c.lon-lc.lon)<.025})};
 cs.forEach(function(c){var t=tierOf(c),own=ours&&t>1&&isOurs(c);if(!all&&!own&&z<TIERZ[t])return;out.push({name:c.name,key:c.name,lat:c.lat,lon:c.lon,r:own?150+rank(c.name)%50:t*100+rank(c.name),c:c})});
 if(ours)locs.forEach(function(lc){if(cs.some(function(c){return Math.abs(c.lat-lc.lat)<.02&&Math.abs(c.lon-lc.lon)<.025}))return;out.push({name:locLabel(lc),key:locName(lc),lat:lc.lat,lon:lc.lon,r:townLoc(lc)?150:180,loc:lc})});
 var pm=placeMin(z);for(var i=0;i<PLACES.length&&PLACES[i][3]>=pm;i++){var q=PLACES[i];out.push({name:q[0],key:q[0],lat:q[1],lon:q[2],r:q[3]>=60000?160+i/PLACES.length:300+i/PLACES.length*90,town:true})}
 out.sort(function(a,b){return a.r-b.r});return out.filter(function(m){var k=normName(m.name);if(seen.has(k))return false;seen.add(k);return true})}
function mval(m){return m.c?cityVal(m.c):val(F[cur.k],m.lat,m.lon)}
// Station observations: a separate, optional layer with its own symbol (a tagged square pinned to the station).
var stnOn=true;try{stnOn=localStorage.getItem('dwl-map-stn')!=='0'}catch(_){}
function obsLayerOn(){return stnOn&&!fcI&&!!cur.live&&cur.k!=='vis'}
// A station reading uses the same round bubble as everything else, with a small dot marking it as a measurement
// (a hollow ring for third-party stations). The inspector spells out observation vs. analysis.
function stnMarker(e,v){var l=cur,c=l.col(v)||[90,110,130],dark=inkDark(c),key='stn:'+e.s.id,wu=thirdParty(e.o),sz=SZ(map.getZoom()),cw=circleW(l,v);
 var html='<div class="tm-mk'+sz.cls+(key===selKey?' sel':'')+'"><div class="tm-bub obs'+(dark?' dark':'')+(wu?' wu':'')+(cw>sz.c?' wide':'')+'" style="background:'+css(c)+'">'+fmt(l,v)+'<i class="tm-od" aria-hidden="true"></i></div></div>';
 var m=L.marker([e.s.lat,e.s.lon],{icon:L.divIcon({className:'',html:html,iconSize:[cw,cw],iconAnchor:[cw/2,cw/2]}),keyboard:true,title:'Station '+e.s.name+' ('+e.s.id+')',riseOnHover:true,zIndexOffset:200});
 m.on('click',function(ev){L.DomEvent.stopPropagation(ev);inspectStn(e.s.id)});m.on('keypress',function(ev){if(ev.originalEvent.key==='Enter')inspectStn(e.s.id)});return m}
// Markers that would overlap are dropped, or keep only their circle when the name doesn't fit.
// Full-screen: hide every panel; one small button brings them back.
function placeFs(){var b=$('tm-fs');if(document.body.classList.contains('tm-full')){b.style.top='';return}b.style.top=Math.round(document.querySelector('.tm-top').getBoundingClientRect().bottom+8)+'px'}
function setFull(on){document.body.classList.toggle('tm-full',on);var b=$('tm-fs');b.setAttribute('aria-pressed',String(on));b.setAttribute('aria-label',on?'Show the map controls':'Full-screen map: hide the controls');
 if(on){closeInspector();explorer(false)}placeFs();layout()}
$('tm-fs').onclick=function(){setFull(!document.body.classList.contains('tm-full'))};
document.addEventListener('keydown',function(e){if(e.key==='Escape'&&document.body.classList.contains('tm-full'))setFull(false)});
// Land/water on the 5 km grid (from the analysis file), so filler values stay on land.
function isLand(lat,lon){var c=D&&D.coarse;if(!c||typeof c.land!=='string')return true;var y=Math.round((D.north-lat)/c.step),x=Math.round((lon-D.west)/c.step);if(y<0||x<0||y>=c.ny||x>=c.nx)return false;return c.land.charAt(y*c.nx+x)==='1'}
// Marker spacing on screen: roomier statewide, closer in at neighborhood scale.
function spacing(z){return z<8?110:z<11?130:150}
// One marker system: round value bubbles. Named places go first (major cities always carry their name; smaller
// towns and neighborhoods get names as you zoom in), then station readings, then the remaining places, then a
// fixed hexagonal grid fills the gaps with plain values. The grid is anchored to the map itself, so it doesn't
// reshuffle while panning. Nothing overlaps: every bubble and name is checked against what's already placed.
function layout(){if(!D)return;placeScale();placeFs();var z=map.getZoom(),b=map.getBounds().pad(.15),l=cur;cityLayer.clearLayers();bubbles.clearLayers();
 // Spacing (m) is kept from other bubbles; names and panels only need a small clearance.
 var boxes=[],hit=function(r,m){m=m||0;return r[0]<V[0]||r[2]>V[2]||r[1]<V[1]||r[3]>V[3]||boxes.some(function(q){var g=q.c?m:Math.min(m,6);return r[0]-g<q[2]&&r[2]+g>q[0]&&r[1]-g<q[3]&&r[3]+g>q[1]})};
 // The screen edges and the floating panels (header, extremes, timeline dock) count as occupied, so no marker or
 // name ends up cut off or hidden underneath them.
 var o=map.containerPointToLayerPoint([0,0]),ms=map.getSize(),V=[o.x+2,o.y+2,o.x+ms.x-2,o.y+ms.y-2];
 ['.tm-top','#tm-dock','#tm-fs','.leaflet-control-scale'].concat(DESK.matches?['#mx']:[]).forEach(function(sel){var e=document.querySelector(sel);if(!e||e.hidden||e.style.visibility==='hidden')return;var r=e.getBoundingClientRect();if(r.width&&r.height)boxes.push([o.x+r.left,o.y+r.top,o.x+r.right,o.y+r.bottom])});
 var sz=SZ(z),lh=Math.round(sz.f*1.25),S=spacing(z),noMk=l.k==='rr'||l.k==='or';
 var skip=function(v){return !isFinite(v)||noMk||(l.k==='vis'&&v>=7)||((l.k==='rp'||l.k==='ra')&&v<.01)||(l.k==='pp'&&v<10)};
 var circ=function(p,cw){var h=cw/2,q=[p.x-h-1,p.y-h-1,p.x+h+1,p.y+h+1];q.c=1;return q};
 // Returns where the name went (r, l, b, t), '' when the bubble is placed without a name, or null if it doesn't fit.
 var PV=[],soon=[],place=function(lat,lon,v,name,gap,must){var p=map.latLngToLayerPoint([lat,lon]),cw=circleW(l,v),h=cw/2,C=circ(p,cw);if(hit(C,gap))return null;PV.push([p.x,p.y,v]);
  if(name){var nw=nameW(name,sz.f)-4,cand={r:[p.x+h,p.y-lh/2,p.x+h+nw,p.y+lh/2],l:[p.x-h-nw,p.y-lh/2,p.x-h,p.y+lh/2],b:[p.x-nw/2,p.y+h,p.x+nw/2,p.y+h+lh],t:[p.x-nw/2,p.y-h-lh,p.x+nw/2,p.y-h]};
   // First choice: a side that also leaves room for the big cities still to come (San Francisco's name used to cover Oakland).
   // If none does, at least leave room for the metro centers.
   for(var pass=0;pass<3;pass++)for(var k in cand)if(!hit(cand[k])&&(pass>1||!soon.some(function(q){var a=cand[k];return (!pass||q.big)&&a[0]<q[2]+6&&a[2]>q[0]-6&&a[1]<q[3]+6&&a[3]>q[1]-6&&(q[0]!==C[0]||q[1]!==C[1])}))){boxes.push(C,cand[k]);return k}if(must){PV.pop();return null}}
  boxes.push(C);return ''};
 var named=function(t){return t<=1||(t===2&&z>=8.5)||(t===3&&z>=9.5)||z>=10.5};
 var model=function(m){if(!b.contains([m.lat,m.lon]))return;var v=mval(m);if(skip(v))return;var t=Math.floor(m.r/100),pos=place(m.lat,m.lon,v,m.town||named(t)?m.name:null,m.town?9:6,m.town);if(pos===null)return;
  bubble(m.lat,m.lon,v,false,m.key,function(){inspectPoint(m.lat,m.lon,m.key)},pos?m.name:null,pos||'r',t).addTo(cityLayer)};
 var set=modelSet(z),i=0;soon=set.filter(function(m){return m.r<161&&b.contains([m.lat,m.lon])}).map(function(m){var q=circ(map.latLngToLayerPoint([m.lat,m.lon]),sz.c);q.big=METRO.indexOf(m.name)>=0;return q});
 var stop=z<10?set.length:set.filter(function(m){return m.r<400}).length;
 for(;i<stop;i++)model(set[i]);
 if(obsLayerOn()&&z>=7.5)obsStations().forEach(function(e){var st=e.s;if(!b.contains([st.lat,st.lon]))return;var v=l.live(e.o);if(!isFinite(v))return;
  var sp=map.latLngToLayerPoint([st.lat,st.lon]),C=circ(sp,circleW(l,v));if(hit(C,4))return;boxes.push(C);PV.push([sp.x,sp.y,v]);stnMarker(e,v).addTo(bubbles)});
 for(;i<set.length;i++)model(set[i]);
 // Gap fill: plain values (analysis or forecast estimates, not observations) on a sparse, map-anchored hexagonal
 // lattice. A point is added only where it tells you something: for temperature-type layers it must differ by at
 // least 2 degrees from every bubble already within 1.6x the spacing, so a uniform area isn't papered with
 // near-identical numbers.
 var DIFF={t:2,fl:2,td:2,d24:2,an:2}[l.k]||0,says=function(x,y,v){if(!DIFF)return true;var R=S*1.25;for(var q=0;q<PV.length;q++){var e=PV[q],dx=e[0]-x,dy=e[1]-y;if(dx*dx+dy*dy<R*R&&Math.abs(e[2]-v)<DIFF)return false}return true};
 var f=F[l.k];if(f&&!noMk){var pb=map.getPixelBounds();[S].forEach(function(G){var hh=G*.866,j0=Math.floor(pb.min.y/hh),j1=Math.ceil(pb.max.y/hh);
  for(var j=j0;j<=j1;j++){var off=(j&1)?G/2:0,x0=Math.floor((pb.min.x-off)/G),x1=Math.ceil((pb.max.x-off)/G);
   for(var x=x0;x<=x1;x++){var ll=map.unproject(L.point(x*G+off,j*hh),z);if(!isLand(ll.lat,ll.lng))continue;var v=val(f,ll.lat,ll.lng);if(skip(v))continue;var lp=map.latLngToLayerPoint(ll);if(!says(lp.x,lp.y,Math.round(v)))continue;
    if(place(ll.lat,ll.lng,v,null,Math.max(4,S*.75-circleW(l,v)))===null)continue;
    (function(la,lo,v){bubble(la,lo,v,false,'grid:'+la.toFixed(3)+','+lo.toFixed(3),function(){inspectPoint(la,lo,placeName(la,lo))},null,'r',4).addTo(cityLayer)})(ll.lat,ll.lng,v)}}})}
 // The basemap's own town names are hidden while value bubbles are showing (ours carry the names), and come back
 // for the radar layers, which have no bubbles.
 if(townsOff!==!noMk){townsOff=!noMk;refreshLabels()}}
var townsOff=false;
map.on('zoomend moveend',function(){layout();extremes()});

// ---------- Location inspector ----------
var dropPin=null;
// ---------- Location inspector ----------
var IC={rn:'<path d="M8 4s-3.5 4-3.5 6.5a3.5 3.5 0 0 0 7 0C11.5 8 8 4 8 4z"/><path d="M16.5 10s-3 3.4-3 5.6a3 3 0 0 0 6 0c0-2.2-3-5.6-3-5.6z"/>',fl:'<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/>',td:'<path d="M12 3.5s-6 6.6-6 11a6 6 0 0 0 12 0c0-4.4-6-11-6-11z"/>',
 rh:'<path d="M12 3.5s-6 6.6-6 11a6 6 0 0 0 12 0c0-4.4-6-11-6-11z"/><path d="M14.4 12.6l-4.8 4.8M10 13h.01M14 17h.01"/>',ws:'<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/>',
 wg:'<path d="M3 7h9a2.5 2.5 0 1 0-2.5-2.5M3 11h14a3 3 0 1 1-3 3M3 15h6M3 19h10"/>',cc:'<path d="M7 18h10a4 4 0 0 0 .5-7.97A6 6 0 0 0 6 9.5 4.25 4.25 0 0 0 7 18z"/>',
 vis:'<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',p:'<path d="M4.5 17a8 8 0 1 1 15 0"/><path d="M12 13l3.5-3.5"/>',
 rg:'<path d="M4 12h16M7 8l-3 4 3 4M17 8l3 4-3 4"/>',st:'<circle cx="12" cy="12" r="1.6"/><path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8"/>'};
function svg(k){return '<svg viewBox="0 0 24 24" aria-hidden="true">'+IC[k]+'</svg>'}
var dim=function(t){return '<small class="mi-dim">'+t+'</small>'};
function tile(ic,k,v,note){return '<div class="mi-t">'+svg(ic)+'<div><span>'+k+'</span><b>'+v+'</b>'+(note?'<em>'+note+'</em>':'')+'</div></div>'}
// Wind: direction rides in the label so the value (speed) fits a narrow tile.
function windTile(ws,wd){return isFinite(ws)&&ws>=1&&isFinite(wd)?['ws','Wind · '+compass(wd),Math.round(ws)+' mph']:['ws','Wind',isFinite(ws)?(ws<1?'Calm':Math.round(ws)+' mph'):'–']}
var KIND={live:'Live station',grid:'NOAA analysis',adj:'Estimated',fc:'Forecast',old:'Old reading'};
// One renderer for every kind of point: the source line says plainly whether a number is measured, analysed,
// estimated or forecast; tapping it opens the provenance.
// Place identity under the name: county and state (basemap/ca_regions.json, US Census outlines) and elevation at
// the exact point (Open-Meteo elevation API, Copernicus 90 m terrain model), or the station's own elevation.
var REG=null,regP=null,ELEV={},geoTok=0;
function loadRegions(){if(!regP)regP=fetch('basemap/ca_regions.json?v=1').then(function(r){return r.ok?r.json():null}).then(function(d){REG=d;return d}).catch(function(){return null});return regP}
function inRings(poly,lon,lat){var inside=false;poly.forEach(function(r){for(var i=0,j=r.length-1;i<r.length;j=i++){var a=r[i],b=r[j];if((a[1]>lat)!==(b[1]>lat)&&lon<(b[0]-a[0])*(lat-a[1])/(b[1]-a[1])+a[0])inside=!inside}});return inside}
function regionAt(lat,lon){if(!REG)return '';var hit=function(list){for(var i=0;i<list.length;i++)for(var k=0;k<list[i].p.length;k++)if(inRings(list[i].p[k],lon,lat))return list[i].n;return ''};
 var st=hit(REG.states);if(st==='California'){var c=hit(REG.counties);return (c?c+' County, ':'')+'California'}return st}
function elevAt(lat,lon){var k=lat.toFixed(3)+','+lon.toFixed(3);if(ELEV[k])return ELEV[k];
 ELEV[k]=fetch('https://api.open-meteo.com/v1/elevation?latitude='+lat.toFixed(3)+'&longitude='+lon.toFixed(3)).then(function(r){return r.ok?r.json():null}).then(function(d){var m=d&&d.elevation&&d.elevation[0];if(typeof m!=='number'||!isFinite(m)){delete ELEV[k];return NaN}return m*3.281}).catch(function(){delete ELEV[k];return NaN});return ELEV[k]}
var MTN='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19l6.5-11 4 6.5 2.5-4L21 19z"/></svg>';
function showGeo(o){var el=$('mi-geo'),t=++geoTok;el.innerHTML='';if(!o.ll)return;var lat=o.ll[0],lon=o.ll[1];
 Promise.all([loadRegions().then(function(){return regionAt(lat,lon)}),isFinite(o.elevFt)?Promise.resolve(o.elevFt):elevAt(lat,lon)]).then(function(x){if(t!==geoTok)return;var reg=x[0],ft=x[1];
  if(!reg&&isFinite(ft)&&ft<=1)reg='Offshore';var parts=[];if(reg)parts.push('<span>'+esc(reg)+'</span>');
  if(isFinite(ft)&&reg!=='Offshore')parts.push('<span class="el">'+MTN+(o.elevFt!=null?'Station elevation ':'Elevation ')+Math.round(ft).toLocaleString('en-US')+' ft</span>');el.innerHTML=parts.join('')})}
function obsRadarTile(lat,lon){if(!F.or)return null;var v=val(F.or,lat,lon);var t=F.oty?val(F.oty,lat,lon):1;t=t===2?2:t===3?3:1;var tm=new Date(radT()).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'});
 if(!(v>=5))return ['rn','Observed radar','No echo','NOAA MRMS · scan '+tm];var c=t===2?DBZ_S(v):t===3?DBZ_M(v):DBZ_R(v);
 return ['rn','Observed radar','<i class="mi-sw" style="background:rgb('+c.join(',')+')"></i>'+dbzWord(v,t),Math.round(v)+' dBZ · NOAA MRMS · scan '+tm]}
function renderInspector(o){if(o.kind!=='fc'&&cur.k==='or'&&o.ll){var ot=obsRadarTile(o.ll[0],o.ll[1]);if(ot)o.sec=[ot].concat(o.sec)}$('mi-title').textContent=o.title;showGeo(o);if(o.ll)setTimeout(function(){focusOn(o.ll[0],o.ll[1]);placeScale()},80);$('mi-srcline').innerHTML='<i class="k-'+o.kind+'"></i><span><b>'+KIND[o.kind]+'</b> · '+esc(o.src)+'</span>';
 $('mi-srcline').setAttribute('aria-label',KIND[o.kind]+', '+o.src+'. Show sources');
 $('mi-temp').textContent=isFinite(o.t)?Math.round(o.t)+'°':'–';$('mi-tlbl').textContent=o.tlbl||'';
 $('mi-grid').innerHTML=o.prim.map(function(a){return tile.apply(null,a)}).join('');$('mi-sec').innerHTML=o.sec.map(function(a){return tile.apply(null,a)}).join('');
 $('mi-near').innerHTML=o.near||'';$('mi-prov').innerHTML=o.prov.map(function(r){return '<div><dt>'+r[0]+'</dt><dd>'+r[1]+'</dd></div>'}).join('');$('mi-note').innerHTML=o.method;openInspector();}
function windTxt(ws,wd,wg){if(!isFinite(ws))return '–';if(ws<1)return 'Calm';return compass(wd)+' '+Math.round(ws)+' mph'}
function gridAt(lat,lon){return {t:val(F.t,lat,lon),raw:val(rawT,lat,lon),fl:val(F.fl,lat,lon),td:val(F.td,lat,lon),ws:val(F.ws,lat,lon),wd:val(F.wd,lat,lon),wg:val(F.wg,lat,lon),cc:val(F.cc,lat,lon),vis:val(F.vis,lat,lon)}}
function visTxt(v){return isFinite(v)?(v>=10?'10+ mi':(v<1?v.toFixed(1):Math.round(v))+' mi'+(v<.6?' · dense fog':v<3?' · fog':'')):'–'}
function km(a,b,c,d){var x=(d-b)*Math.cos((a+c)/2*Math.PI/180),y=c-a;return Math.sqrt(x*x+y*y)*111.2}
function nearby(lat,lon,skipId){var est=fcI?NaN:val(F.t,lat,lon),out=[];obsStations().forEach(function(e){if(e.s.id===skipId)return;var d=km(lat,lon,e.s.lat,e.s.lon);if(d>12)return;out.push({s:e.s,o:e.o,d:d,diff:e.o.temperature_f-est})});
 out.sort(function(a,b){return a.d-b.d});return out.slice(0,5);}
function nearHtml(list){if(!list.length)return '';var more=list.length-1;
 return '<div class="mi-nh"><h3>Nearby station observation'+(list.length>1?'s':'')+'</h3>'+(more?'<button type="button" class="mi-more-btn" id="mi-near-more">'+more+' more</button>':'')+'</div>'
 +list.map(function(n){var c=TEMP(n.o.temperature_f),d=isFinite(n.diff)?(Math.abs(n.diff)<1?' · ≈ estimate':' · '+Math.abs(Math.round(n.diff))+'° '+(n.diff>0?'warmer':'colder')):'';
 return '<button type="button" class="mi-nr" data-id="'+esc(n.s.id)+'"><i class="mi-sq" style="background:'+css(c)+';color:'+(lum(c)>.72?'#0b1724':'#fff')+'">'+Math.round(n.o.temperature_f)+'°</i><span>'+esc(n.s.name)+'<small>'+esc(n.s.id)+' · '+(n.d*.621).toFixed(1)+' mi · '+ageTxt(n.o)+d+(thirdParty(n.o)?' · third-party':'')+'</small></span><svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>'}).join('');}
function openInspector(){explorer(DESK.matches&&!$('mx').hidden);var was=!$('mi').hidden;$('mi').hidden=false;document.body.classList.add('mi-open');dockFit();sheet(was?sheetSt:'med');
 var nm=$('mi-near-more');if(nm)nm.onclick=function(){sheet('exp')};
 $('mi-near').querySelectorAll('.mi-nr').forEach(function(b){b.onclick=function(){var st=STN[b.dataset.id];if(st){map.panTo([st.lat,st.lon]);inspectStn(st.id)}}});if(DESK.matches)$('mi-x').focus({preventScroll:true});}
function closeInspector(){if($('mi').hidden)return;$('mi').hidden=true;$('mi').style.height='';document.body.classList.remove('mi-open');dockFit();if(dropPin){map.removeLayer(dropPin);dropPin=null}lastInspect=null;if(selKey){selKey=null;layout()}}
$('mi-x').onclick=closeInspector;
// Phone bottom sheet with three heights: peek (name, value, badge), medium (metrics and source) and expanded
// (everything, with the methodology open). Drag the handle or header; drag below peek to dismiss.
var sheetSt='med',MI=$('mi');L.DomEvent.disableClickPropagation(MI);L.DomEvent.disableScrollPropagation(MI);
function sheetH(){var top=MI.getBoundingClientRect().top-MI.scrollTop,vh=window.innerHeight,
 pb=parseFloat(getComputedStyle(MI).paddingBottom)||0,b=function(el){return el.getBoundingClientRect().bottom-top},nr=MI.querySelector('.mi-nr');var peek=b(MI.querySelector('.mi-top'))+pb,
 med=Math.max(peek+60,Math.min((nr?b(nr):b($('mi-sec')))+pb,vh*.5));var room=MI.getBoundingClientRect().bottom-(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat'))||0)-10,cap=function(v){return Math.max(60,Math.min(v,room))};
 return {peek:cap(peek),med:cap(med),exp:cap(Math.max(med,Math.min(vh*.82,MI.scrollHeight+2)))}}
// Phones: while the sheet is open the timeline shrinks to a strip under it (still scrubbable, so the sheet follows
// the selected time); it can also be shrunk by hand with its handle.
var dockMin=false;try{dockMin=localStorage.getItem('dwl-dock-min')==='1'}catch(_){}
function dockFit(){var d=$('tm-dock'),small=!DESK.matches&&!$('tm-time').hidden&&(dockMin||window.innerHeight<500||document.body.classList.contains('mi-open'));d.classList.toggle('min',small);
 var none=document.body.classList.contains('mi-open')&&!DESK.matches&&$('tm-time').hidden;d.style.visibility=none?'hidden':'';
 document.documentElement.style.setProperty('--dock-h',(none||DESK.matches?0:d.getBoundingClientRect().height)+'px');}
$('tm-dock-grab').onclick=function(){if(document.body.classList.contains('mi-open')){closeInspector();return}dockMin=!dockMin;try{localStorage.setItem('dwl-dock-min',dockMin?'1':'0')}catch(_){}dockFit();this.setAttribute('aria-expanded',String(!dockMin))};
function sheet(st){sheetSt=st;MI.classList.remove('st-peek','st-med','st-exp');if(DESK.matches){MI.style.height='';return}MI.classList.add('st-'+st);
 if(st!=='exp')$('mi-method').open=false;MI.style.height='auto';var h=sheetH();MI.style.height=h[st]+'px';if(st!=='exp')MI.scrollTop=0;}
$('mi-srcline').onclick=function(){sheet('exp');$('mi-method').open=true;setTimeout(function(){$('mi-more').scrollIntoView({block:'start',behavior:'smooth'})},280)};
(function(){var y0,h0,t0,drag=false,moved=0;function zone(t){return t.closest&&t.closest('.mi-top')&&!t.closest('button')}
 MI.addEventListener('pointerdown',function(e){if(DESK.matches||!zone(e.target))return;drag=true;moved=0;y0=e.clientY;t0=Date.now();h0=MI.getBoundingClientRect().height;MI.classList.add('dragging');try{MI.setPointerCapture(e.pointerId)}catch(_){}});
 window.addEventListener('pointermove',function(e){if(!drag)return;moved=e.clientY-y0;MI.style.height=Math.max(40,Math.min(window.innerHeight*.92,h0-moved))+'px';e.preventDefault()});
 var end=function(e){if(!drag)return;drag=false;MI.classList.remove('dragging');var h=sheetH(),cur=MI.getBoundingClientRect().height,v=moved/Math.max(1,Date.now()-t0),order=['peek','med','exp'];
  if(Math.abs(moved)<6){sheet(sheetSt==='exp'?'med':order[order.indexOf(sheetSt)+1]);return}
  if(cur<h.peek-40||(sheetSt==='peek'&&v>.6)){closeInspector();return}
  var best='peek';order.forEach(function(k){if(Math.abs(h[k]-cur)<Math.abs(h[best]-cur))best=k});
  if(Math.abs(v)>.5){var i=order.indexOf(sheetSt)+(v<0?1:-1);best=order[Math.max(0,Math.min(2,i))]}sheet(best)};
 window.addEventListener('pointerup',end);window.addEventListener('pointercancel',end);
 $('mi-method').addEventListener('toggle',function(){if(DESK.matches||MI.hidden)return;if($('mi-method').open&&sheetSt!=='exp')sheet('exp')});
 window.addEventListener('resize',function(){dockFit();if(!MI.hidden)sheet(sheetSt);syncMapSize()});})();
document.addEventListener('keydown',function(e){if(e.key==='Escape'){if(!$('mi').hidden)closeInspector();else if(!$('mx').hidden&&!DESK.matches)explorer(false)}});
function stamp(iso){return iso?new Date(iso).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'}):''}
function validTxt(){return D?stamp(D.valid_utc.replace(/Z?$/,'Z')):''}
function inspectPoint(lat,lon,title){lastInspect={lat:lat,lon:lon,title:title};if(fcI){inspectForecast(lat,lon,title);return}var g=gridAt(lat,lon);if(!isFinite(g.t)){closeInspector();return}
 if(dropPin)map.removeLayer(dropPin);dropPin=title?null:L.marker([lat,lon],{icon:L.divIcon({className:'',html:'<div class="tm-pin drop"></div>',iconSize:[16,16]}),interactive:false}).addTo(map);
 selKey=title||null;layout();var adj=isFinite(g.raw)?g.t-g.raw:0,adjusted=Math.abs(adj)>=.5,pl=placeName(lat,lon),rh=rhOf(g.t,g.td);
 renderInspector({ll:[lat,lon],title:title||(pl.charAt(0).toUpperCase()+pl.slice(1)),kind:adjusted?'adj':'grid',src:adjusted?'NOAA analysis (station adjusted)':'NOAA 2.5 km analysis · '+validTxt(),t:g.t,tlbl:adjusted?'Estimated':'Analysis',
  prim:[['fl','Feels like',fmt(BY.fl,g.fl)],['td','Dew point',isFinite(g.td)?Math.round(g.td)+'°':'–'],['rh','Humidity',isFinite(rh)?Math.round(rh)+'%':'–'],
   windTile(g.ws,g.wd),['wg','Gusts',isFinite(g.wg)?Math.round(g.wg)+' mph':'–'],['cc','Clouds',isFinite(g.cc)?Math.round(g.cc)+'%':'–']],
  sec:[['vis','Visibility',visTxt(g.vis)],trendTile(lat,lon,g.t)||['p','Pressure',dim('Station readings only')]],
  near:nearHtml(nearby(lat,lon)),
  prov:[['Type','Analysis estimate for this point, not a station reading'],['Source','NOAA RTMA 2.5 km analysis'],['Valid',validTxt()+' PT'],['Updated',(pubTxt()||'–')+' PT'],['Station adjustment',adjusted?(adj>0?'+':'')+Math.round(adj)+'° toward nearby stations at similar elevation (NOAA had '+Math.round(g.raw)+'°)':'None'],['Location',(title?esc(pl)+' · ':'')+lat.toFixed(3)+', '+lon.toFixed(3)]],
  method:'<b>NOAA analysis.</b> NOAA’s Real-Time Mesoscale Analysis blends observations, satellite and a short model run onto a 2.5 km grid every 15 minutes. It is an estimate for this point, not a live reading.'+(adjusted?'<br><br><b>Station adjustment.</b> Public and our own stations that reported in the last 90 minutes nudge the temperature toward what they measured. The analysis is first brought to each station’s height; a station far above or below its grid cell, or reading more than 12° from it, is skipped. The nudge fades over a few miles and with elevation difference, so a valley station doesn’t change the ridge above it, and older readings count for less. Third-party stations are never used.':'')});}
// When the analysis file was published (separate from the time it is valid for).
function pubTxt(){var g=D&&D.generated_utc,d=g?new Date(g):null;return d&&!isNaN(d)?d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'}):''}
// Where the temperature is heading over the next ~3 hours, from the forecast (not the analysis).
function trendTile(lat,lon,t){if(!E||fcSteps.length<2||!isFinite(t))return null;var tg=Date.now()+3*3600000,bi=-1;
 for(var i=1;i<fcSteps.length;i++){if(fcSteps[i].ms<Date.now()+3600000)continue;if(bi<0||Math.abs(fcSteps[i].ms-tg)<Math.abs(fcSteps[bi].ms-tg))bi=i}
 if(bi<0)return null;var v=val(stepFields(bi).t,lat,lon);if(!isFinite(v))return null;var d=v-t;
 return ['t','Trend · next few hours',Math.abs(d)<1?'Steady':(d>0?'↑ Rising ':'↓ Falling ')+Math.abs(Math.round(d))+'°','to '+Math.round(v)+'° by '+fcWhen(fcSteps[bi]).replace(/^\w+ /,'')+' · forecast']}
function cmpTxt(d){return !isFinite(d)?'':Math.abs(d)<1?'about the same as the map estimate':Math.abs(Math.round(d))+'° '+(d>0?'warmer':'colder')+' than the map estimate'}
function inspectStn(id){var e=obsStations().filter(function(x){return x.s.id===id})[0];if(!e){var p=lastInspect;closeInspector();return}var st=e.s,o=e.o;
 if(fcI){inspectPoint(st.lat,st.lon,st.name);lastInspect={stn:id};return}lastInspect={stn:id};
 if(dropPin){map.removeLayer(dropPin);dropPin=null}selKey='stn:'+id;layout();var g=gridAt(st.lat,st.lon),wu=thirdParty(o);
 var td=isFinite(o.dew_point_f)?o.dew_point_f:NaN,rh=isFinite(o.humidity_pct)?o.humidity_pct:rhOf(o.temperature_f,td),est=g.t,diff=isFinite(est)?o.temperature_f-est:NaN;
 var serves=e.towns.map(function(l){return esc(locName(l))+' ('+(km(st.lat,st.lon,l.lat,l.lon)*.621).toFixed(1)+' mi)'}).join(', ');
 var cmp=isFinite(est)?'<div class="mi-cmp">'+svg('rg')+'<span>Map estimate at this spot <b>'+Math.round(est)+'°</b><small>This station reads '+cmpTxt(diff)+'. Stations measure one spot; the map estimates a 2.5 km area, so small differences are normal.</small></span></div>':'';
 renderInspector({ll:[st.lat,st.lon],elevFt:isFinite(st.elev_ft)?st.elev_ft:null,title:st.name,kind:'live',src:st.id+' · '+ageTxt(o),t:o.temperature_f,tlbl:'Observed',
  prim:[['fl','Feels like',fmt(BY.fl,feels(o.temperature_f,td,o.wind_mph||0))],['td','Dew point',isFinite(td)?Math.round(td)+'°':'–'],['rh','Humidity',isFinite(rh)?Math.round(rh)+'%':'–'],
   windTile(o.wind_mph,o.wind_direction_deg),['wg','Gusts',isFinite(o.wind_gust_mph)?Math.round(o.wind_gust_mph)+' mph':'–'],['cc','Clouds',isFinite(g.cc)?Math.round(g.cc)+'%':'–','NOAA']],
  sec:[['vis','Visibility',visTxt(g.vis),'NOAA analysis'],['p','Pressure',isFinite(o.pressure_inhg)?o.pressure_inhg.toFixed(2)+' in':'Not reported']],
  near:cmp+nearHtml(nearby(st.lat,st.lon,id)),
  prov:[['Station',esc(st.name)+' · '+esc(st.id)],['Network',esc(srcLabel(o))],['Observed',(o.observed_utc?stamp(o.observed_utc)+' PT · ':'')+ageTxt(o)],['Status','Reporting (within 3 hours)'],
   ['Elevation',isFinite(st.elev_ft)?Math.round(st.elev_ft)+' ft':'–'],['Serves',serves||'–'],['Map adjustment',wu?'Not used (third-party, shown for reference)':USED[id]?'Used to adjust the map nearby':'Not used right now (elevation or reading out of range)'],
   ['Position',st.lat.toFixed(4)+', '+st.lon.toFixed(4)]],
  method:'<b>Station observation.</b> Measured by '+esc(st.name)+' ('+esc(st.id)+', '+esc(srcLabel(o))+') at the position shown on the map. Readings older than 3 hours are not shown.<br><br><b>Not measured here.</b> Cloud cover and visibility come from NOAA’s 2.5 km analysis.'+(wu?'<br><br><b>Third-party station.</b> Shown for reference only; it never adjusts the map.':'')});}
map.on('click',function(e){if(!D)return;inspectPoint(e.latlng.lat,e.latlng.lng)});


// ---------- 7-day forecast: ECMWF ensemble mean, as a change from now on top of the 2.5 km analysis ----------
// map-eps/norcal_eps.json (scripts/eps_map.py): 50-member mean on a 0.25-degree grid every 3 hours. For each
// step the page takes the ensemble's change since the analysis time and adds it to NOAA's 2.5 km field, so
// terrain detail stays while the weather evolves. The station adjustment fades out over the first hours.
var EPS_URLS=['https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/map-eps/norcal_eps.json','map-eps/norcal_eps.json'];
var EKEYS=['t','td','ws','wg','cc','u','v','t10','t90','rp','r90','ra','a90','pp','p10','p25','rr','ty'];
// Observed radar (map-radar/, scripts/mrms_radar.py): red channel = dBZ x 3, green = type, on a 0.02 degree grid.
var RAD=null,RADF=null,RFR=[],RI=0,loopT=null,RAD_BASE='https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/map-radar/';
function radarAge(){return RAD?(Date.now()-Date.parse(RAD.valid_utc))/60000:Infinity}
function radT(){return RFR[RI]?RFR[RI].t:RAD.valid_utc}
function radImg(u){return new Promise(function(ok,no){var im=new Image();im.crossOrigin='anonymous';im.onload=function(){ok(im)};im.onerror=no;im.src=u})}
// Decode one or more stacked frames (red = dBZ x scale, green = precipitation type) from a PNG.
function radFrames(im,m,n){var c=document.createElement('canvas');c.width=m.nx;c.height=m.ny*n;var g=c.getContext('2d',{willReadFrequently:true});g.drawImage(im,0,0);
 var mk=function(arr,near){return {a:arr,nx:m.nx,ny:m.ny,step:m.step,scale:1,north:m.north,west:m.west,nearest:!!near}},out=[],N=m.nx*m.ny;
 for(var k=0;k<n;k++){var px=g.getImageData(0,k*m.ny,m.nx,m.ny).data,a=new Float32Array(N),t=new Float32Array(N);
  for(var i=0;i<N;i++){a[i]=px[i*4]/(m.scale||3);t[i]=px[i*4+1]}out.push({or:mk(a),oty:mk(t,true)})}return out}
function loadRadar(){var q='?t='+Math.floor(Date.now()/120000);return fetch(RAD_BASE+'radar.json'+q,{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(m){
  if(RAD&&m.valid_utc===RAD.valid_utc)return;return radImg(RAD_BASE+'radar.png'+q).then(function(im){
   var fr=radFrames(im,m,1)[0];stopLoop();RAD=m;RADF=fr;RFR=[];RI=0;radarShown();
   // The last hour (radar_loop.png, oldest first) arrives after the newest scan so radar shows without waiting for it.
   var ts=m.frames||[];if(ts.length>1)radImg(RAD_BASE+'radar_loop.png'+q).then(function(li){if(RAD!==m)return;
    var fs=radFrames(li,m,ts.length);RFR=fs.map(function(f,i){return {t:ts[i],or:f.or,oty:f.oty}});RI=RFR.length-1;loopUI()}).catch(function(){})})})
 .catch(function(){})}
function radarShown(){attachRadar();if(WANT==='or'&&cur.k==='t'&&NOW&&NOW.or&&!fcI){WANT=null;setLayer('or')}else if(cur.k==='or'&&!fcI){dropField();paint();legend();status()}buildExplorer();loopUI()}
function attachRadar(){if(!NOW)return;var f=RFR[RI]||RADF;if(f&&radarAge()<=360){ // keep an older scan (labelled out of date) rather than silently switching layers
 NOW.or=f.or;NOW.oty=f.oty}else{delete NOW.or;delete NOW.oty}}
// ---------- Radar loop: the last hour of scans, shown at Now on the radar layer ----------
function loopOn(){return cur.k==='or'&&!fcI&&RFR.length>1&&NOW&&NOW.or}
function loopUI(){var w=$('tm-rloop');if(!w)return;var on=loopOn();w.hidden=!on;if(!on){stopLoop();if(RFR.length&&RI!==RFR.length-1)showFrame(RFR.length-1);return}
 var sl=$('tm-rl-slider');sl.max=RFR.length-1;sl.value=RI;var mins=Math.round((Date.parse(RFR[RFR.length-1].t)-Date.parse(RFR[RI].t))/60000);
 $('tm-rl-time').textContent=new Date(RFR[RI].t).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Los_Angeles'});
 $('tm-rl-ago').textContent=mins?'−'+mins+' min':'Latest'}
function showFrame(i){RI=Math.max(0,Math.min(RFR.length-1,i|0));attachRadar();if(cur.k==='or'&&!fcI){paint();status()}loopUI()}
function stopLoop(){if(loopT){clearTimeout(loopT);loopT=null}var b=$('tm-rl-play');if(b){b.innerHTML='<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';b.setAttribute('aria-label','Play the last hour of radar')}}
function loopTick(){if(!loopOn()){stopLoop();return}var last=RI>=RFR.length-1;if(!document.hidden)showFrame(last?0:RI+1);loopT=setTimeout(loopTick,RI>=RFR.length-1?1600:650)}
// Upper air (map-eps/norcal_ua.json, ECMWF main run): loaded only when one of those layers is chosen.
var UKEYS=['t850','z500','th','r700','w250'],UA=null,uaFail=false,UA_URLS=['https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/map-eps/norcal_ua.json','map-eps/norcal_ua.json'];
function loadUA(){if(UA)return Promise.resolve(UA);var go=function(i){return fetch(UA_URLS[i]+'?t='+Math.floor(Date.now()/900000),{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json()}).catch(function(){return i+1<UA_URLS.length?go(i+1):null})};
 // The upper-air file and the ensemble file must come from the same model run. When a new run lands while the page
 // is open they can briefly disagree: reload the ensemble once to catch up instead of dropping the layer.
 return go(0).then(function(u){if(!u||!u.steps||!E){uaFail=true;return null}
  if(u.init_utc!==E.init_utc){if(Date.parse(u.init_utc)>Date.parse(E.init_utc)&&!loadUA.retried){loadUA.retried=true;return loadEps(true).then(function(){return E&&E.init_utc===u.init_utc?attachUA(u):(uaFail=true,null)})}
   uaFail=true;setTimeout(function(){uaFail=false;loadUA.retried=false},5*60000);return null}
  return attachUA(u)})}
function attachUA(u){UA=u;var by={};u.steps.forEach(function(x){by[Date.parse(x.valid_utc)]=x});
 fcSteps.forEach(function(st){var x=by[st.ms];if(!x)return;UKEYS.forEach(function(k){if(x[k])st[k]=eArr(x[k],k==='t850'||k==='z500'||k==='th'?10:1)})});fcCache={};return UA}
// Learned calibration (scripts/eps_bias.py): how far the terrain-adjusted ensemble temperature has been from NOAA's
// analysis, per 0.1 degree block and Pacific time of day (buckets centred 1, 7, 13, 19 h). Added to forecast steps.
var BIAS=null,BIAS_URLS=['https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/map-eps/eps_bias.json','map-eps/eps_bias.json'];
function loadBias(){var go=function(i){return fetch(BIAS_URLS[i]+'?t='+Math.floor(Date.now()/900000),{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json()}).catch(function(){return i+1<BIAS_URLS.length?go(i+1):null})};
 return go(0).then(function(b){if(!b||!b.b||b.b.length!==4*b.nx*b.ny)return;var n=b.nx*b.ny,sc=b.scale||10;b.g=[0,1,2,3].map(function(q){var a=new Float32Array(n);for(var j=0;j<n;j++)a[j]=b.b[q*n+j]/sc;return a});BIAS=b})}
function biasGrid(ms){if(!BIAS)return null;var pt=new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'numeric',hourCycle:'h23',timeZone:'America/Los_Angeles'}).formatToParts(new Date(ms)),hr=0;
 pt.forEach(function(p){if(p.type==='hour')hr+=(+p.value)%24;if(p.type==='minute')hr+=p.value/60});
 var C=BIAS.centres_pt||[1,7,13,19],i=3;for(var q=0;q<4;q++)if(hr>=C[q])i=q;var a=C[i],b=i<3?C[i+1]:C[0]+24,hh=hr<C[0]?hr+24:hr,f=(hh-a)/(b-a),g0=BIAS.g[i],g1=BIAS.g[(i+1)%4],o=new Float32Array(g0.length);
 for(var j=0;j<o.length;j++)o[j]=g0[j]*(1-f)+g1[j]*f;return o}
function biasDays(){var h=BIAS&&BIAS.history;if(!h||!h.length)return 'recent days';var d=Math.max(1,Math.round((Date.parse(h[h.length-1][0])-Date.parse(h[0][0]))/864e5));return d+(d===1?' day':' days')}
function bBil(g,lat,lon){var B=BIAS,fy=Math.max(0,Math.min(B.ny-1,(B.north-lat)/B.step)),fx=Math.max(0,Math.min(B.nx-1,(lon-B.west)/B.step)),x0=Math.floor(fx),y0=Math.floor(fy),x1=Math.min(x0+1,B.nx-1),y1=Math.min(y0+1,B.ny-1),dx=fx-x0,dy=fy-y0,n=B.nx;
 return g[y0*n+x0]*(1-dx)*(1-dy)+g[y0*n+x1]*dx*(1-dy)+g[y1*n+x0]*(1-dx)*dy+g[y1*n+x1]*dx*dy}
function loadEps(fresh){var go=function(i){return fetch(EPS_URLS[i]+'?t='+(fresh===true?Date.now():Math.floor(Date.now()/900000)),{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json()}).catch(function(){if(i+1<EPS_URLS.length)return go(i+1);return null})};
 return Promise.all([go(0),loadBias(),TER?Promise.resolve(TER):fetch('basemap/california_terrain.json?v=1').then(function(r){return r.ok?r.json():null}).catch(function(){return null})]).then(function(x){var e=x[0];TER=x[2];
  if(TER&&TER.ens)TER.zsA=Float32Array.from(TER.ens.zs);if(!e||!e.steps||!e.steps.length||!D)return;E=e;prepareEps();
  // prepareEps rebuilds the timeline, so upper-air data has to be attached again (or refetched for a new run).
  if(UA){if(UA.init_utc===E.init_utc)attachUA(UA);else{UA=null;uaFail=false;loadUA.retried=false;if(cur&&cur.ua)return loadUA().then(function(){if(fcI)F=stepFields(fcI);buildExplorer();setLayer(cur.k)})}}});}
// Terrain: z on the map grid and zs, the same terrain averaged over each ensemble box (basemap/california_terrain.json).
var TER=null,LAPSE=0.0117,LAPSE_D=0.006; // deg F per metre: 6.5 C/km for temperature, gentler for dew point
function eArr(a,sc){var o=new Float32Array(a.length);for(var i=0;i<a.length;i++)o[i]=a[i]/sc;return o}
function eBil(arr,lat,lon){var fy=Math.max(0,Math.min(E.ny-1,(E.north-lat)/E.step)),fx=Math.max(0,Math.min(E.nx-1,(lon-E.west)/E.step)),x0=Math.floor(fx),y0=Math.floor(fy),x1=Math.min(x0+1,E.nx-1),y1=Math.min(y0+1,E.ny-1),dx=fx-x0,dy=fy-y0,n=E.nx;
 return arr[y0*n+x0]*(1-dx)*(1-dy)+arr[y0*n+x1]*dx*(1-dy)+arr[y1*n+x0]*(1-dx)*dy+arr[y1*n+x1]*dx*dy;}
// Precipitation, forecast rate and upper air come on a wider grid (E.p) than temperature, so they aren't cut at the
// California line or the coast. Older files without it fall back to the temperature grid.
function PG(){return (E&&E.p)||E}
function pBil(arr,lat,lon){var P=PG(),fy=(P.north-lat)/P.step,fx=(lon-P.west)/P.step;if(fy<0||fx<0||fy>P.ny-1||fx>P.nx-1)return NaN;
 var x0=Math.floor(fx),y0=Math.floor(fy),x1=Math.min(x0+1,P.nx-1),y1=Math.min(y0+1,P.ny-1),dx=fx-x0,dy=fy-y0,n=P.nx;
 return arr[y0*n+x0]*(1-dx)*(1-dy)+arr[y0*n+x1]*dx*(1-dy)+arr[y1*n+x0]*(1-dx)*dy+arr[y1*n+x1]*dx*dy}
function pIdx(lat,lon){var P=PG();return Math.round(Math.max(0,Math.min(P.ny-1,(P.north-lat)/P.step)))*P.nx+Math.round(Math.max(0,Math.min(P.nx-1,(lon-P.west)/P.step)))}
function pField(a,nearest){var P=PG();return {a:a,nx:P.nx,ny:P.ny,step:P.step,scale:1,north:P.north,west:P.west,nearest:!!nearest}}
function prepareEps(){if(!E||!D)return;var ta=Date.parse(D.valid_utc.replace(/Z?$/,'Z')),st=E.steps.map(function(s){var o={ms:Date.parse(s.valid_utc),h:s.h,m:s.members};
  EKEYS.forEach(function(k){if(s[k])o[k]=eArr(s[k],k==='cc'||k==='pp'||k==='p10'||k==='p25'||k==='ty'?1:k==='rp'||k==='r90'||k==='ra'||k==='a90'?100:k==='rr'?1000:E.scale||10)});o.rh=s.rh;return o});
 var i=0;while(i<st.length-1&&st[i+1].ms<=ta)i++;var a=st[i],b=st[Math.min(i+1,st.length-1)],w=b.ms>a.ms?Math.max(0,Math.min(1,(ta-a.ms)/(b.ms-a.ms))):0,ref={};
 EKEYS.forEach(function(k){if(!a[k]||!b[k])return;ref[k]=new Float32Array(a[k].length);for(var j=0;j<a[k].length;j++)ref[k][j]=a[k][j]*(1-w)+b[k][j]*w});E.ref=ref;E.all=st;
 var lim=Date.now()+168*3600000;fcSteps=[{now:true}].concat(st.filter(function(s){return s.ms>ta+20*60000&&s.ms<=lim}));fcCache={};
 if(fcI>=fcSteps.length)fcI=0;F=fcI?stepFields(fcI):NOW;timeline();if(D)buildExplorer();if(fcI){paint();legend();layout();}}
// 24-hour change for a forecast time: that time's temperature minus the temperature 24 hours earlier. The earlier
// grid is the current analysis (exactly a day ahead), another forecast step, or, for a time already past, the
// analysis carried back by the ensemble's own change since then (needs the run to cover that time).
// The analyses every 3 hours over the past day (scripts/temp_map.py), loaded the first time the 24-hour change
// layer is shown on a forecast hour.
var PAST=null,pastP=null;function loadPast(){if(pastP)return pastP;pastP=fetch('https://raw.githubusercontent.com/russomatt-wx/moraga-weather-graphics/map-data/t_past.json?t='+Math.floor(Date.now()/900000),{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json()}).catch(function(){return fetch('map-data/t_past.json').then(function(r){return r.ok?r.json():null}).catch(function(){return null})}).then(function(j){if(j&&j.grids){PAST=j;fcCache={};if(fcI){F=stepFields(fcI);if(cur.k==='d24'){fadeNext=true;paint();isolines();layout();extremes();legend()}}}return PAST});return pastP}
// Temperature anomaly: temperature minus the normal for that place, date and hour. basemap/temp_normals.json
// (scripts/build_normals.py) holds NOAA 1991-2020 normals as a model: yearly mean from elevation and latitude
// plus a local correction, two yearly harmonics for the high and the low, and the shape of the day by month.
// The per-cell parts are worked out once on the map's 2.5 km grid using its own elevation.
var NORM=null,normP=null,NC=null;
function loadNormals(){if(normP)return normP;normP=fetch('basemap/temp_normals.json?v=1').then(function(r){return r.ok?r.json():null}).catch(function(){return null}).then(function(j){if(!j)return null;NORM=j;NC=null;fcCache={};if(fcI)F=stepFields(fcI);if(cur.k==='an'){fadeNext=true;paint();isolines();legend();layout();extremes()}return j});return normP}
function normCells(){if(NC)return NC;if(!NORM||!D||!(TER&&TER.z&&TER.z.length===D.nx*D.ny))return null;var nx=D.nx,ny=D.ny,n=nx*ny,N=NORM,fx=N.fit.x,fn=N.fit.n,Z=TER.z;
 var G=function(k){return {a:N[k],nx:N.nx,ny:N.ny,step:N.step,scale:N.scale,north:N.north,west:N.west}},ks=['xr','x1','x2','x3','x4','nr','n1','n2','n3','n4'],gs={};ks.forEach(function(k){gs[k]=G(k)});
 var c={x0:new Float32Array(n),n0:new Float32Array(n),h:ks.slice(1,5).concat(ks.slice(6)).map(function(){return new Float32Array(n)}),si:new Uint8Array(n)};
 for(var y=0;y<ny;y++){var la=D.north-y*D.step;for(var x=0;x<nx;x++){var k=y*nx+x,lo=D.west+x*D.step,z=Z[k]||0;
  c.x0[k]=fx[0]+fx[1]*z+fx[2]*la+(val(gs.xr,la,lo)||0);c.n0[k]=fn[0]+fn[1]*z+fn[2]*la+(val(gs.nr,la,lo)||0);
  ['x1','x2','x3','x4','n1','n2','n3','n4'].forEach(function(q,i){c.h[i][k]=val(gs[q],la,lo)||0});
  var gy=Math.max(0,Math.min(N.ny-1,Math.round((N.north-la)/N.step))),gx=Math.max(0,Math.min(N.nx-1,Math.round((lo-N.west)/N.step)));c.si[k]=N.shape_idx[gy*N.nx+gx]}}
 return NC=c}
function anFor(t,ms){var c=normCells();if(!c)return null;var M=D.missing,lst=new Date(ms-8*3600000),y0=Date.UTC(lst.getUTCFullYear(),0,1),doy=Math.floor((lst-y0)/864e5);if(doy>364)doy=364;
 var mo=lst.getUTCMonth(),hr=lst.getUTCHours()+lst.getUTCMinutes()/60,h0=Math.floor(hr)%24,h1=(h0+1)%24,fh=hr-Math.floor(hr),w=2*Math.PI*doy/365,H=[Math.cos(w),Math.sin(w),Math.cos(2*w),Math.sin(2*w)],S=NORM.shapes,o=new Int16Array(t.length);
 for(var k=0;k<t.length;k++){if(t[k]===M){o[k]=M;continue}var tx=c.x0[k]+H[0]*c.h[0][k]+H[1]*c.h[1][k]+H[2]*c.h[2][k]+H[3]*c.h[3][k],tn=c.n0[k]+H[0]*c.h[4][k]+H[1]*c.h[5][k]+H[2]*c.h[6][k]+H[3]*c.h[7][k],sh=S[c.si[k]][mo],sv=(sh[h0]*(1-fh)+sh[h1]*fh)/1000;
  o[k]=Math.round(t[k]-(tn+sv*(tx-tn)))}return o}
function ensureAn(){if(!D)return;if(!NORM){loadNormals();return}if(!fcI&&!NOW.an&&NOW.t){var a=anFor(NOW.t.a,Date.parse(D.valid_utc.replace(/Z?$/,'Z')));if(a)NOW.an=field(a,D.nx,D.ny,D.step);F=NOW}}
function d24For(ms,t){var p=ms-864e5,ta=Date.parse(D.valid_utc.replace(/Z?$/,'Z')),M=D.missing,nx=D.nx,ny=D.ny,prev=null;
 var P=PAST&&PAST.grids[new Date(p).toISOString().slice(0,16)+'Z'];
 if(Math.abs(p-ta)<=90*60000)prev=NOW.t.a;
 else if(P&&p<ta){var pf={a:P,nx:PAST.nx,ny:PAST.ny,step:PAST.step,scale:1,north:PAST.north,west:PAST.west};prev=new Int16Array(nx*ny);
  for(var y0=0;y0<ny;y0++){var la0=D.north-y0*D.step;for(var x0=0;x0<nx;x0++){var k0=y0*nx+x0,pv=val(pf,la0,D.west+x0*D.step);prev[k0]=D.t[k0]===M||!isFinite(pv)?M:Math.round(pv)}}}
 else if(p>ta){for(var j=1;j<fcSteps.length;j++)if(fcSteps[j].ms===p){prev=stepFields(j).t.a;break}}
 else if(E&&E.all&&E.ref&&E.ref.t){var e=null;E.all.forEach(function(x){if(x.ms===p)e=x});if(e&&e.t){var dl=new Float32Array(e.t.length);for(var q=0;q<dl.length;q++)dl[q]=e.t[q]-E.ref.t[q];
   prev=new Int16Array(nx*ny);for(var y=0;y<ny;y++){var la=D.north-y*D.step;for(var x=0;x<nx;x++){var k=y*nx+x;prev[k]=D.t[k]===M?M:Math.round(D.t[k]+eBil(dl,la,D.west+x*D.step))}}}}
 if(!prev)return null;var o=new Int16Array(nx*ny);for(var k2=0;k2<o.length;k2++)o[k2]=t[k2]===M||prev[k2]===M?M:t[k2]-prev[k2];return o}
// Anomaly and 24-hour change are worked out only for the layer on screen (they are full-size grids per step).
function fcExtra(o){if(!o||!o._t)return o;var nx=D.nx,ny=D.ny;
 if(cur.k==='an'&&!o.an&&NORM){var a=anFor(o._t,o._ms);if(a)o.an=field(a,nx,ny,D.step)}
 if(cur.k==='d24'&&!o._dT){o._dT=1;var d=d24For(o._ms,o._t);if(d)o.d24=field(d,nx,ny,D.step)}return o}
// Phones run out of memory with every step kept: hold the most recent 24.
var fcSeq=0;function fcKeep(i,o){o._seq=++fcSeq;fcCache[i]=o;var ks=Object.keys(fcCache);while(ks.length>24){var old=null;ks.forEach(function(k){if(+k!==fcI&&fcCache[k]!==o&&(old===null||fcCache[k]._seq<fcCache[old]._seq))old=k});if(old===null)break;delete fcCache[old];ks=Object.keys(fcCache)}return o}
function stepFields(i){if(!i)return NOW;if(fcCache[i])return fcExtra(fcCache[i]);var s=fcSteps[i],ref=E.ref,M=D.missing,h=(s.ms-Date.parse(D.valid_utc.replace(/Z?$/,'Z')))/3600000,decay=Math.exp(-h/6),out={};
 // Near-term: tonight's detailed analysis plus the ensemble's change. Later: the ensemble itself, adjusted for
 // terrain height (cooler on higher ground). The blend shifts from the first to the second over ~6 hours, so
 // tonight's valley-and-ridge pattern doesn't get carried into tomorrow afternoon.
 var wN=TER&&TER.z&&TER.z.length===D.nx*D.ny&&TER.ens&&TER.ens.nx===E.nx&&TER.ens.ny===E.ny?Math.exp(-h/6):1,Z=TER&&TER.z;
 var dl=function(k){if(!s[k]||!ref[k])return null;var o=new Float32Array(s[k].length);for(var j=0;j<o.length;j++)o[j]=s[k][j]-ref[k][j];return o};
 var dT=dl('t'),dTd=dl('td'),dWs=dl('ws'),dWg=dl('wg'),bS=biasGrid(s.ms),bR=bS&&biasGrid(Date.parse(D.valid_utc.replace(/Z?$/,'Z')));
 var nx=D.nx,ny=D.ny,t=new Int16Array(nx*ny);for(var y=0;y<ny;y++){var la=D.north-y*D.step;for(var x=0;x<nx;x++){var k=y*nx+x,r=D.t[k];if(r===M){t[k]=M;continue}var c=NOW.t.a[k],lo=D.west+x*D.step,near=r+(c-r)*decay+(dT?eBil(dT,la,lo):0),bs=bS?bBil(bS,la,lo):0;
  // Calibration: the far term gets the learned bias for that time of day; the near term (analysis + ensemble change)
  // gets only how that bias differs from the bias at analysis time.
  if(bS)near+=bs-bBil(bR,la,lo);
  t[k]=Math.round(wN>=1||!s.t?near:wN*near+(1-wN)*(eBil(s.t,la,lo)+bs+LAPSE*(eBil(TER.zsA,la,lo)-Z[k])))}}
 out.t=field(t,nx,ny,D.step);out._t=t;out._ms=s.ms;fcExtra(out);
 if(s.rr){out.rr=pField(s.rr);if(s.ty)out.ty=pField(s.ty,true)}if(s.rp){out.rp=pField(s.rp);out.pp=pField(s.pp)}if(s.ra){out.ra=pField(s.ra);if(s.a90)out.a90=pField(s.a90)}UKEYS.forEach(function(k){if(s[k])out[k]=pField(s[k])});
 var C=D.coarse;if(C){var n2=C.nx*C.ny,mk=function(){var a=new Int16Array(n2);a.fill(M);return a},td=mk(),ws=mk(),wg=mk(),cc=mk(),wd=mk(),rh=mk(),rp=mk(),pp=mk();
  for(var y2=0;y2<C.ny;y2++){var la2=D.north-y2*C.step;for(var x2=0;x2<C.nx;x2++){var j=y2*C.nx+x2,lo2=D.west+x2*C.step,tt=val(out.t,la2,lo2);if(!isFinite(tt))continue;
   var zc=Z?Z[Math.min(D.ny-1,y2*2)*D.nx+Math.min(D.nx-1,x2*2)]:0,far=function(k){return eBil(s[k],la2,lo2)},mix=function(nearV,farV){return wN>=1?nearV:wN*nearV+(1-wN)*farV};
   if(C.td&&C.td[j]!==M&&dTd){td[j]=Math.round(mix(C.td[j]+eBil(dTd,la2,lo2),far('td')+LAPSE_D*(eBil(TER.zsA,la2,lo2)-zc)));if(td[j]>tt)td[j]=Math.round(tt);rh[j]=Math.round(rhOf(tt,td[j]))}
   if(C.ws&&C.ws[j]!==M&&dWs)ws[j]=Math.max(0,Math.round(mix(C.ws[j]+eBil(dWs,la2,lo2),far('ws'))));
   if(C.wg&&C.wg[j]!==M&&dWg)wg[j]=Math.max(0,Math.round(mix(C.wg[j]+eBil(dWg,la2,lo2),far('wg'))));
   if(s.cc)cc[j]=Math.round(Math.max(0,Math.min(100,eBil(s.cc,la2,lo2))));
   if(s.u&&s.v){var u=eBil(s.u,la2,lo2),v=eBil(s.v,la2,lo2);wd[j]=Math.round((Math.atan2(-u,-v)*180/Math.PI+360)%360)}}}
  if(dTd){out.td=field(td,C.nx,C.ny,C.step);out.rh=field(rh,C.nx,C.ny,C.step)}if(dWs)out.ws=field(ws,C.nx,C.ny,C.step);if(dWg)out.wg=field(wg,C.nx,C.ny,C.step);
  if(s.cc)out.cc=field(cc,C.nx,C.ny,C.step);if(s.u)out.wd=field(wd,C.nx,C.ny,C.step,1,true);
  if(out.td&&out.ws){var fl=new Int16Array(nx*ny);for(var y3=0;y3<ny;y3++){var la3=D.north-y3*D.step;for(var x3=0;x3<nx;x3++){var q3=y3*nx+x3;if(t[q3]===M){fl[q3]=M;continue}var lo3=D.west+x3*D.step;
    fl[q3]=Math.round(feels(t[q3],val(out.td,la3,lo3),val(out.ws,la3,lo3)||0))}}out.fl=field(fl,nx,ny,D.step);}}
 return fcKeep(i,out);}
function runZ(){var r=new Date(E.init_utc.replace(/Z?$/,'Z'));return ('0'+r.getUTCHours()).slice(-2)+'Z'}
function runLbl(){var r=new Date(E.init_utc.replace(/Z?$/,'Z'));return 'ECMWF '+runZ()+' '+r.toLocaleString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})}
function runTxt(){var r=new Date(E.init_utc.replace(/Z?$/,'Z'));return r.toLocaleString('en-US',{weekday:'short',hour:'numeric',timeZone:'America/Los_Angeles'})}
function raFrom(){var f=E&&E.ra_from_utc;if(!f)return 'now';var d=new Date(f.replace(/Z?$/,'Z'));return Math.abs(d-Date.now())<4*36e5?'now':d.toLocaleString('en-US',{weekday:'short',hour:'numeric',timeZone:'America/Los_Angeles'})}
function fcWhen(s,withH){if(!s||s.now)return 'Now';var d=new Date(s.ms),txt=d.toLocaleString('en-US',{weekday:'short',hour:'numeric',timeZone:'America/Los_Angeles'});
 var hh=Math.round((s.ms-Date.now())/3600000);return txt+(withH?' ('+(hh<0?'−'+(-hh):'+'+hh)+'h)':'');}
var playT=null;
function longWhen(s){var d=new Date(s.ms);return d.toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric',timeZone:'America/Los_Angeles'})+' · '+d.toLocaleTimeString('en-US',{hour:'numeric',timeZone:'America/Los_Angeles'})}
function shortWhen(s){var d=new Date(s.ms);return d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'America/Los_Angeles'})+' · '+d.toLocaleTimeString('en-US',{hour:'numeric',timeZone:'America/Los_Angeles'})}
function dayTicks(){var n=fcSteps.length-1,out='',last='';fcSteps.forEach(function(s,i){var d=new Date(s.now?Date.now():s.ms).toLocaleDateString('en-US',{weekday:'short',timeZone:'America/Los_Angeles'});
  if(d!==last){if(i>0&&i/n>.12)out+='<span style="left:'+(i/n*100).toFixed(1)+'%">'+d+'</span>';last=d}});return '<span style="left:0">Now</span>'+out}
function timeline(){var box=$('tm-time');if(fcSteps.length<2){if(!box.hidden){box.hidden=true;dockFit()}return}if(box.hidden){box.hidden=false;setTimeout(dockFit,0)}var sl=$('tm-slider');sl.max=fcSteps.length-1;sl.value=fcI;
 sl.style.setProperty('--pct',(fcI/(fcSteps.length-1)*100)+'%');$('tm-days').innerHTML=dayTicks();
 $('tm-tday').textContent=fcI?(innerWidth<600?shortWhen(fcSteps[fcI]):longWhen(fcSteps[fcI])):'Now';
 var hAh=fcI?Math.round((fcSteps[fcI].ms-Date.now())/3600000):0;
 $('tm-tsub').textContent=fcI?(hAh>=48?'+'+Math.round(hAh/24)+' days':'+'+hAh+' hr'):'Current conditions';$('tm-tsub').className='tm-tsub'+(fcI?' fc':'');
 sl.setAttribute('aria-valuetext',fcI?'Forecast '+fcWhen(fcSteps[fcI],true):'Now, current analysis');
 document.querySelectorAll('.mx-item[data-k="vis"]').forEach(function(b){b.disabled=!!fcI;b.title=fcI?'Fog: current analysis only, no forecast':''});}
// Forecast-only layers (rain, upper air) have nothing at "Now", so the timeline stops at the first forecast step.
function setStep(i){i=Math.max((cur.ua||cur.fcOnly)&&fcSteps.length>1?1:0,Math.min(fcSteps.length-1,i|0));if(i===fcI&&F===stepFields(i))return;scrubbed=true;fcI=i;F=stepFields(i);if(fcI&&cur.k==='or'&&F.rr)cur=BY.rr;if(fcI&&!F[cur.k]&&cur.k!=='d24'&&cur.k!=='an'){cur=BY.t;try{localStorage.setItem('dwl-map-layer','t')}catch(_){}document.querySelectorAll('.mx-item').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.k==='t'))})}
 timeline();status();paint();isoSoon();legend();layout();arrows();extremes();
 if(lastInspect&&!$('mi').hidden){var li=lastInspect;if(li.stn)inspectStn(li.stn);else inspectPoint(li.lat,li.lon,li.title)}}
// One step per screen refresh at most: fast drags skip straight to where the finger is.
var slPend=null;$('tm-slider').addEventListener('input',function(){stopPlay();if(slPend===null)requestAnimationFrame(function(){var v=slPend;slPend=null;setStep(v)});slPend=+this.value});
// Contour lines are redrawn once the timeline rests (old ones are cleared at once, so they never disagree with the colors).
var isoT=null;function isoSoon(){clearTimeout(isoT);if(isoLayer){map.removeLayer(isoLayer);isoLayer=null;isoMinor=null}isoT=setTimeout(isolines,180)}
function stopPlay(){if(playT){clearInterval(playT);playT=null}$('tm-play').innerHTML='<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';$('tm-play').setAttribute('aria-label','Play forecast')}
$('tm-play').onclick=function(){if(playT){stopPlay();return}if(fcI>=fcSteps.length-1)setStep(0);this.innerHTML='<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';this.setAttribute('aria-label','Pause forecast');
 playT=setInterval(function(){if(document.hidden)return;if(fcI>=fcSteps.length-1){stopPlay();return}setStep(fcI+1)},1100);};
// Rain for the period ending at this step: ensemble average, the chance of at least 0.01", and the wetter end
// (1 run in 10 gives more than this).
function radarTile(s,lat,lon){if(!s.rr)return null;var r=pBil(s.rr,lat,lon);if(!(r>=.004))return null;
 var t=s.ty?s.ty[pIdx(lat,lon)]:1;t=t===2?2:t===3?3:1;
 var c=t===2?RR_S(r):t===3?RR_M(r):RR_R(r);
 return ['rn','Radar · at this time','<i class="mi-sw" style="background:rgb('+c.join(',')+')"></i>'+rrWord(r,t),(r<.01?'under .01':r.toFixed(2))+' in/hr · main run']}
function pct(a,lat,lon){return a?Math.round(Math.max(0,Math.min(100,pBil(a,lat,lon)))):NaN}
function precipTiles(s,lat,lon){if(!s.rp||!isFinite(pBil(s.rp,lat,lon)))return [];var a=Math.max(0,pBil(s.rp,lat,lon)),w=s.r90?Math.max(0,pBil(s.r90,lat,lon)):NaN,h=s.rh||3,m=s.m||50;
 var c1=pct(s.pp,lat,lon),c10=pct(s.p10,lat,lon),c25=pct(s.p25,lat,lon),sw=a>=.01?'<i class="mi-sw" style="background:rgb('+RAIN(a).join(',')+')"></i>':'';
 return [['rn','Precip · '+h+' h to '+fcWhen(s).replace(/^\w+ /,''),sw+(a<.005?'Under .01 in':(a<.995?a.toFixed(2):a.toFixed(1))+' in'),'median of '+m+' runs · liquid equivalent'],
  ['rn','Chance of at least',c1+'% · .01"',(isFinite(c10)?c10+'% · .10"':'')+(isFinite(c25)?'   '+c25+'% · .25"':'')],
  ['rg','Wettest 10% of runs',isFinite(w)?(w<.005?'Under .01 in':w.toFixed(2)+' in'):'–','90th percentile, '+m+' members']]}
// Secondary tiles follow the chosen layer: precipitation details for the rain layers, the upper-air value for those.
function secFor(s,lat,lon,lo,hi){var rg=['rg','Likely range',isFinite(lo)?Math.round(lo)+'° – '+Math.round(hi)+'°':'–'],rd=radarTile(s,lat,lon),l=cur;
 if(l.ua){var v=F[l.k]?val(F[l.k],lat,lon):NaN;return [['fl',l.name,fmt(l,v),'upper air, not at the ground · ECMWF '+runZ()+' main run'],rg]}
 if(l.cat==='Rain'){var pt=precipTiles(s,lat,lon),tt=totalTile(s,lat,lon);if(tt&&l.k==='ra')pt=[tt].concat(pt);return (l.k==='rr'?[rd||['rn','Forecast radar','None falling','at this moment · main run']]:[]).concat(pt.length?pt:[['rn','Precipitation','–','not available here']]).concat([rg])}
 return [rg,rainTile(s,lat,lon)||['vis','Visibility',dim('Current analysis only')]].concat([rd]).filter(Boolean)}
function totalTile(s,lat,lon){if(!s.ra||!isFinite(pBil(s.ra,lat,lon)))return null;var a=Math.max(0,pBil(s.ra,lat,lon)),w=s.a90?Math.max(0,pBil(s.a90,lat,lon)):NaN;
 var amt=a<.005?'None':(a<.995?a.toFixed(2):a.toFixed(1))+' in';if(a>=.01)amt='<i class="mi-sw" style="background:rgb('+RAINT(Math.min(a,8)).join(',')+')"></i>'+amt;
 return ['rn','Total rain',amt,'since '+raFrom()+(isFinite(w)&&w>=.05&&w>a+.02?' · up to '+(w<.995?w.toFixed(2):w.toFixed(1))+'"':'')]}
function rainTile(s,lat,lon){if(!s.rp||!isFinite(pBil(s.rp,lat,lon)))return null;var a=Math.max(0,pBil(s.rp,lat,lon)),c=Math.round(Math.max(0,Math.min(100,pBil(s.pp,lat,lon)))),w=s.r90?Math.max(0,pBil(s.r90,lat,lon)):NaN,h=s.rh||3;
 var amt=a<.005?(c>=10?'Likely dry':'None'):(a<.995?a.toFixed(2):a.toFixed(1))+' in';if(a>=.01)amt='<i class="mi-sw" style="background:rgb('+RAIN(a).join(',')+')"></i>'+amt;
 return ['rn','Rain · '+h+' h',amt,c+'% chance'+(isFinite(w)&&w>=.05&&w>a+.02?' · up to '+w.toFixed(2)+'"':'')]}
function inspectForecast(lat,lon,title){var g=gridAt(lat,lon),s=fcSteps[fcI];if(!isFinite(g.t)){closeInspector();return}
 if(dropPin)map.removeLayer(dropPin);dropPin=title?null:L.marker([lat,lon],{icon:L.divIcon({className:'',html:'<div class="tm-pin drop"></div>',iconSize:[16,16]}),interactive:false}).addTo(map);selKey=title||null;layout();
 var r=E.ref,lo=s.t10&&r.t?g.t+eBil(s.t10,lat,lon)-eBil(s.t,lat,lon):NaN,hi=s.t90&&r.t?g.t+eBil(s.t90,lat,lon)-eBil(s.t,lat,lon):NaN,pl=placeName(lat,lon),rh=rhOf(g.t,g.td);
 renderInspector({ll:[lat,lon],title:title||(pl.charAt(0).toUpperCase()+pl.slice(1)),kind:'fc',src:'ECMWF · '+fcWhen(s),t:g.t,tlbl:'Forecast',
  prim:[['fl','Feels like',fmt(BY.fl,g.fl)],['td','Dew point',isFinite(g.td)?Math.round(g.td)+'°':'–'],['rh','Humidity',isFinite(rh)?Math.round(rh)+'%':'–'],
   windTile(g.ws,g.wd),['wg','Gusts',isFinite(g.wg)?Math.round(g.wg)+' mph':'–'],['cc','Clouds',isFinite(g.cc)?Math.round(g.cc)+'%':'–']],
  sec:secFor(s,lat,lon,lo,hi),
  near:'',
  prov:[['Model','ECMWF ensemble, '+(s.m||50)+' members'],['Model run',runLbl()+' · initialized '+runTxt()+' PT'],['Valid',esc(fcWhen(s,true))],['Terrain','Adjusted to 2.5 km elevation'],['Calibration',BIAS?'Temperature corrected by place and time of day, learned from '+biasDays()+' of NOAA analyses':'Not available right now'],['Early hours','Blended from NOAA analysis valid '+validTxt()],['Location',(title?esc(pl)+' · ':'')+lat.toFixed(3)+', '+lon.toFixed(3)]],
  method:'<b>Ensemble mean.</b> ECMWF runs its model '+(s.m||50)+' times with slightly different starting conditions; the value shown is the average of those runs.<br><br><b>Likely range.</b> The middle 80% of the runs: 1 in 10 came in colder than the low end and 1 in 10 warmer than the high end.<br><br><b>Terrain adjustment.</b> The ensemble grid is about 25 km, so temperature and dew point are adjusted to the 2.5 km terrain using elevation.<br><br><b>Calibration.</b> The ensemble has habits, such as running cool in some valleys on sunny afternoons. Each day its forecasts are compared with NOAA’s analysis, and the typical error for each 10 km area and time of day is removed from the temperature.<br><br><b>Days 4 and 5.</b> Beyond 3 days the forecast is less certain and the likely range widens; use it for the trend, not the exact degree.<br><br><b>NOAA analysis.</b> The first hours start from NOAA’s current analysis and nearby live stations, then hand off to the ensemble over about a day.<br><br><b>Forecast, not observation.</b> Nothing here was measured. Visibility has no forecast, and live stations are not shown for future times.'});}

// ---------- Warmest / coldest in view ----------
// A tapped point is named after the closest city or town: "near" within about 6 miles, otherwise distance and direction.
function placeName(lat,lon){var best=null,bd=1e9;(D.cities||[]).concat(PLACES.map(function(q){return {name:q[0],lat:q[1],lon:q[2]}}),locs.map(function(l){var n=shortName(l);return {name:n===l.area?n:n+', '+l.area,lat:l.lat,lon:l.lon}})).forEach(function(c){var d=Math.pow(c.lat-lat,2)+Math.pow((c.lon-lon)*.79,2);if(d<bd){bd=d;best=c}});
 if(!best)return '';// Large cities reach far from their center point (south San Jose is 10 miles from downtown): with no town within
 // about 4 miles, a big city within about 13 (17 for Los Angeles) is the better name.
 if(bd>.0036){var big=null,gd=1;for(var i=0;i<PLACES.length&&PLACES[i][3]>=300000;i++){var q=PLACES[i],e=Math.pow(q[1]-lat,2)+Math.pow((q[2]-lon)*.79,2);if(e<(q[3]>=2e6?.06:.035)&&e<gd){gd=e;big=q}}if(big)return 'near '+big[0]}
 if(bd<.0076)return 'near '+best.name;var b=Math.atan2((lon-best.lon)*.79,lat-best.lat)*180/Math.PI;return Math.round(Math.sqrt(bd)*69)+' mi '+compass(b).replace(/^(N|S|E|W)(?=[NSEW]{2})/,'')+' of '+best.name;}
function shortPlace(lat,lon){var p=placeName(lat,lon);return p.replace(/^near /,'').replace(/^\d+ mi /,'').split(',')[0]}
// Warmest / coldest: compared across the named places in view (the same modeled set the markers use), so the
// callout always names a real place and says it is an estimate.
function extremes(){var box=$('tm-ext');box.innerHTML='';box.classList.remove('glass');if(!D)return;var l=cur,f=F[l.k];if(!f||!(l.hi||l.lo))return;
 var b=map.getBounds(),mx=null,mn=null;
 b=visBounds();var whole=b.getSouth()<33.2&&b.getNorth()>41.4&&b.getWest()<-123.6&&b.getEast()>-114.9,scope=whole?'statewide':'in view';
 if(l.k!=='vis')modelSet(map.getZoom(),true).forEach(function(m){if(!b.contains([m.lat,m.lon]))return;var v=mval(m);if(!isFinite(v))return;if(!mx||v>mx.v)mx={v:v,m:m};if(!mn||v<mn.v)mn={v:v,m:m}});
 // One slim line: label, value and place for the extreme(s), then the scope.
 var chip=function(lbl,e){if(!e)return;var m=e.m,c=l.col(e.v)||[90,110,130],btn=document.createElement('button');btn.type='button';
  btn.innerHTML='<small><b class="lg">'+lbl+'</b><b class="sh" aria-hidden="true">'+(lbl===l.lo?'▼':'▲')+'</b></small><i style="background:'+css(c)+';color:'+(lum(c)>.72?'#0b1724':'#fff')+'">'+fmt(l,e.v)+'</i><span>'+esc(m.name)+'</span>';
  btn.setAttribute('aria-label',lbl+' of the places '+scope+', '+(fcI?'forecast':'estimated')+': '+fmt(l,e.v)+' at '+m.key);
  btn.onclick=function(){map.flyTo([m.lat,m.lon],Math.max(map.getZoom(),10),{duration:.8});map.once('moveend',function(){inspectPoint(m.lat,m.lon,m.key)})};box.appendChild(btn)};
 var slim=function(){if(!box.children.length)return;var em=document.createElement('em');em.className='tm-xs';em.textContent=(scope==='statewide'?'Statewide':'In view')+' · '+(fcI?'forecast':'estimate');box.appendChild(em);box.classList.add('glass')};
 if(l.k==='ws'||l.k==='wg'){if(mx&&mx.v>=10)chip(l.hi,mx);slim();return}
 if(l.k==='rp'||l.k==='ra'||l.k==='pp'){if(mx&&mx.v>=(l.k!=='pp'?.01:10)){chip(l.hi,mx);return}var dr=document.createElement('button');dr.type='button';dr.tabIndex=-1;
  dr.innerHTML='<small>Dry</small><i style="background:var(--live);color:#0b1724">✓</i><span>No rain expected '+(scope==='statewide'?'statewide':'in view')+'</span>';box.appendChild(dr);slim();return}
 if(l.k==='vis'){var s=f.step,x0=Math.max(0,Math.floor((b.getWest()-D.west)/s)),x1=Math.min(f.nx-1,Math.ceil((b.getEast()-D.west)/s)),y0=Math.max(0,Math.floor((D.north-b.getNorth())/s)),y1=Math.min(f.ny-1,Math.ceil((D.north-b.getSouth())/s)),lo=null;
  for(var y=y0;y<=y1;y++)for(var x=x0;x<=x1;x++){var v=f.a[y*f.nx+x];if(v===D.missing)continue;v/=f.scale;if(!lo||v<lo.v)lo={v:v,lat:D.north-y*s,lon:D.west+x*s}}
  if(lo&&lo.v<3){var nm=shortPlace(lo.lat,lo.lon);chip(l.lo,{v:lo.v,m:{name:nm,key:placeName(lo.lat,lo.lon),lat:lo.lat,lon:lo.lon}})}
  else{var nb=document.createElement('button');nb.type='button';nb.tabIndex=-1;nb.innerHTML='<small>Fog</small><i style="background:var(--live);color:#0b1724">✓</i><span>None in view right now</span>';box.appendChild(nb)}slim();return}
 if(l.hi)chip(l.hi,mx);if(l.lo&&mn&&mx&&mn.m!==mx.m)chip(l.lo,mn);slim();}

// ---------- Locate me ----------
var me=null;$('tm-locate').onclick=function(){var btn=this;if(!navigator.geolocation)return;btn.classList.add('busy');
 navigator.geolocation.getCurrentPosition(function(p){btn.classList.remove('busy');var la=p.coords.latitude,lo=p.coords.longitude;
  if(me)map.removeLayer(me);me=L.marker([la,lo],{icon:L.divIcon({className:'',html:'<div class="tm-pin me"></div>',iconSize:[16,16]}),interactive:false}).addTo(map);
  map.flyTo([la,lo],11,{duration:.9});map.once('moveend',function(){if(isFinite(val(F.t,la,lo)))inspectPoint(la,lo,'Your location');})},
  function(){btn.classList.remove('busy')},{enableHighAccuracy:false,timeout:10000,maximumAge:300000});};

// ---------- Loading and refreshing (paused while the tab is hidden) ----------
function loadGrid(i){i=i||0;return fetch(DATA_URLS[i]+'?t='+Math.floor(Date.now()/300000),{cache:'no-store'}).then(function(r){if(!r.ok)throw 0;return r.json()}).catch(function(){if(i+1<DATA_URLS.length)return loadGrid(i+1);throw 0});}
// Readings arrive one by one for ~20 s after opening. Apply them in batches (after a 1.2 s lull, or at least every
// 8 s) rather than one at a time, so the colors don't keep shifting while someone is scrubbing the timeline.
var busyMap=false;map.on('movestart zoomstart',function(){busyMap=true});map.on('moveend zoomend',function(){busyMap=false});
var tRepaint=null,firstPend=0;function liveChanged(){if(!firstPend)firstPend=Date.now();clearTimeout(tRepaint);tRepaint=setTimeout(function(){if(busyMap){liveChanged();return}firstPend=0;if(!D)return;applyCorrections();if(cur.k==='t'||cur.k==='fl'||cur.k==='an'){ensureAn();paint();isolines()}layout();extremes()},Date.now()-firstPend>8000&&!busyMap?0:1200);}
function refreshGrid(first){return loadGrid().then(function(d){lastOk=Date.now();if(D&&d.valid_utc===D.valid_utc)return;buildFields(d);attachRadar();dropField();applyCorrections();if(E)prepareEps();
  if(!NOW[cur.k])cur=BY.t;buildExplorer();setLayer(cur.k);status();var s=$('tm-status');if(s)s.remove();
  })
 .catch(function(){if(first){$('tm-status').textContent='Weather map data is unavailable right now. Please try again shortly.'}status();});}
locs.forEach(function(l){try{var e=JSON.parse(localStorage.getItem('dwl-obs-'+l.id)||'null');if(e&&e.ob&&isFinite(e.ob.temperature_f)&&Date.now()-e.at<3*3600000)live[l.id]=e.ob}catch(_){}});
function fetchObs(){var queue=locs.slice().sort(function(a,b){var c=map.getCenter();return (Math.abs(a.lat-c.lat)+Math.abs(a.lon-c.lng))-(Math.abs(b.lat-c.lat)+Math.abs(b.lon-c.lng))});
 var next=function(){if(document.hidden)return;var l=queue.shift(),chg=false;if(!l)return;
  fetch(OBS+encodeURIComponent(l.id),{cache:'no-store'}).then(function(r){return r.ok?r.json():null}).then(function(o){if(o&&isFinite(o.temperature_f)){var w=live[l.id];chg=!w||w.temperature_f!==o.temperature_f||w.observed_utc!==o.observed_utc;live[l.id]=o;try{localStorage.setItem('dwl-obs-'+l.id,JSON.stringify({at:Date.now(),ob:o}))}catch(_){}}
   else if(!live[l.id]){try{var e=JSON.parse(localStorage.getItem('dwl-obs-'+l.id)||'null');if(e&&e.ob&&isFinite(e.ob.temperature_f)&&Date.now()-e.at<3*3600000){live[l.id]=e.ob;chg=true}}catch(_){}}})
  .catch(function(){}).then(function(){if(chg)liveChanged();next();});};
 for(var k=0;k<6;k++)next();}
loadStations().then(liveChanged);
// Phones open on all of California, fitted into the space between the header and the timeline.
var userMoved=false;map.getContainer().addEventListener('pointerdown',function(){userMoved=true},{passive:true});
// The part of the map not covered by the header, the layers panel (desktop) or the timeline dock.
function clearArea(){var t=document.querySelector('.tm-top').getBoundingClientRect().bottom,d=$('tm-dock').getBoundingClientRect(),mx=$('mx'),l=0;
 if(DESK.matches){if(!mx.hidden)l=mx.getBoundingClientRect().right;return {l:l+4,t:t+2,r:(d.width?d.left:window.innerWidth)-8,b:window.innerHeight-8}} // desktop dock: bottom-right
 return {l:4,t:t+2,r:window.innerWidth-4,b:(d.height?d.top:window.innerHeight)-2}}
function visBounds(){var a=clearArea();return L.latLngBounds(map.containerPointToLatLng([a.l,a.b]),map.containerPointToLatLng([a.r,a.t]))}
// Opens on all of California, fitted into that clear area.
function fitState(){if(home||userMoved)return;map.invalidateSize({animate:false});var a=clearArea(),sz=map.getSize();
 // Keep padding inside the map so a short landscape window can still zoom out far enough to show California.
 var padL=Math.max(4,Math.min(a.l,sz.x*0.18)),padT=Math.max(4,Math.min(a.t,sz.y*0.28)),
  padR=Math.max(8,Math.min(sz.x-a.r,sz.x*0.38)),padB=Math.max(8,Math.min(sz.y-a.b,sz.y*0.36));
 map.fitBounds([[32.55,-124.35],[41.95,-114.2]],{paddingTopLeft:[padL,padT],paddingBottomRight:[padR,padB],animate:false})}
// Leaflet sizes itself from the map box. After a rotate, a split window, or a viewport that does not match
// the window, that box can change without a normal resize, which left a blank strip on one side.
var syncT=null,lastMapW=0,lastMapH=0;
function syncMapSize(){clearTimeout(syncT);syncT=setTimeout(function(){var el=map.getContainer(),w=el.clientWidth,h=el.clientHeight;if(!w||!h||(w===lastMapW&&h===lastMapH))return;
 lastMapW=w;lastMapH=h;map.invalidateSize({animate:false});arrows();if(!userMoved)fitState();else layout()},80)}
window.addEventListener('orientationchange',function(){setTimeout(syncMapSize,250)});
if(window.visualViewport)visualViewport.addEventListener('resize',syncMapSize);
if(window.ResizeObserver)new ResizeObserver(syncMapSize).observe(map.getContainer());
refreshGrid(true).then(function(){fitState()}).then(loadEps).then(function(){setTimeout(fitState,50);if(D&&TER&&TER.z)liveChanged()});fetchObs();loadRadar();
var lastObs=Date.now();
setInterval(function(){if(document.hidden)return;status();if(Date.now()-lastOk>10*60000){refreshGrid().then(loadEps);loadRadar().then(function(){attachRadar();if(cur.k==='or'&&!NOW.or&&!fcI)setLayer('t')})}if(Date.now()-lastObs>10*60000){lastObs=Date.now();fetchObs();}},60000);
document.addEventListener('visibilitychange',function(){if(!document.hidden){status();if(Date.now()-lastOk>10*60000)refreshGrid();if(Date.now()-lastObs>10*60000){lastObs=Date.now();fetchObs();}}});
window.addEventListener('storage',function(e){if(e.key==='dwl-theme')location.reload()});
(function(){var b=$('tm-units');if(!b||!U)return;var paint=function(){b.textContent=U.temp()==='C'?'°C':'°F'};paint();b.onclick=function(){U.setTemp(U.temp()==='C'?'F':'C');U.setWind(U.wind()==='kt'?'mph':'kt');paint();legend();layout();status()};window.addEventListener('dwl-units',function(){paint();legend();layout()})})();
$('tm-rl-play').onclick=function(){if(loopT){stopLoop();return}if(!loopOn())return;stopPlay();this.innerHTML='<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>';this.setAttribute('aria-label','Pause the radar loop');
 if(RI>=RFR.length-1)showFrame(0);loopT=setTimeout(loopTick,650)};
$('tm-rl-slider').addEventListener('input',function(){stopLoop();showFrame(+this.value)});
})();

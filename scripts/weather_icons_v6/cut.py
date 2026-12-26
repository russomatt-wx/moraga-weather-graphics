import sys;from up import *
from scipy import ndimage as nd
# name: x0,x1,y0,y1 on the sheet
B={}
def row(y0,y1,L):
    for n,x0,x1,*y in L:B[n]=(x0,x1,y[0] if y else y0,y[1] if len(y)>1 else y1)
row(80,160,[('sunny',285,393,80,170),('mostlySunny',424,536),('partlyCloudy',558,680),('mostlyCloudy',692,818),('cloudy',828,960),('fog',972,1098),('haze',1112,1238),('windy',1248,1372),('breezy',1384,1498,80,162)])
row(234,321,[('lightRain',282,398),('rain',420,540),('heavyRain',554,680),('showers',696,812),('scatteredShowers',834,950),('rainLikely',972,1092),('tstorms',1112,1234),('strongTstorms',1248,1374),('severeTstorms',1388,1510)])
row(394,475,[('lightSnow',284,408),('snow',434,564),('heavySnow',590,720,394,472),('rainSnow',744,872),('snowShowers',898,1028,394,471),('sleet',1054,1182,394,479),('freezingRain',1208,1340,394,472),('wintryMix',1362,1492,394,473)])
row(547,622,[('lightning',330,398,552,624),('strongThunderstorm',474,604,547,617),('severeThunderstorm',650,790,547,617),('highWinds',838,952),('tornado',1006,1128,547,625),('hail',1176,1310),('alert',1376,1464,547,616)])
row(689,762,[('clearNight',298,388),('mostlyClearNight',432,532),('partlyCloudyNight',564,680),('mostlyCloudyNight',702,820),('cloudyNight',836,956),('nightShowers',980,1092),('nightRain',1112,1234),('nightTstorms',1254,1374),('nightSnow',1390,1508)])
row(843,912,[('sunrise',284,384),('sunset',404,502),('fullMoon',532,600,843,906),('newMoon',648,716,843,906),('mist',760,840),('hazeLines',874,964),('wind',988,1072),('hot',1118,1162),('cold',1218,1260),('freezing',1312,1384),('icy',1416,1496,843,908)])
if __name__=='__main__':
    s=Image.open('src.png').convert('RGB');x=net('realesrgan-x4plus')
    import os;os.makedirs('hi',exist_ok=True)
    for n,(x0,x1,y0,y1) in B.items():
        if len(sys.argv)>1 and n not in sys.argv[1:]:continue
        c=s.crop((x0-6,y0-6,x1+6,y1+6)) # context margin
        h=up(x,c);l=c.resize(h.size,Image.LANCZOS)
        Image.blend(l,h,.7).crop((24,24,h.width-24,h.height-24)).save(f'hi/{n}.png')

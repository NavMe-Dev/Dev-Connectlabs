import pymupdf as fitz
import re, json, hashlib
from PIL import Image
src='B&W The Pearl L7 Connect Labs_02072025.pdf'
doc=fitz.open(src); page=doc[0]
page.get_pixmap(matrix=fitz.Matrix(1.5,1.5),alpha=False).pil_save('public/blueprints/pearl-l7.webp',format='WEBP',lossless=True)
# Manually traced wall center-lines in source PDF points, with door openings
# closed along their wall plane. These are drafts, never owner approvals.
def rect(x,y,r,b):return [[x,y],[r,y],[r,b],[x,b]]
traces={
'L-20':[[247,470],[458,484],[431,683],[220,653]],
'L-19':[[200,799],[410,827],[386,1002],[175,974]],
'L-18':[[175,974],[386,1002],[373,1102],[162,1074]],
'L-17':[[162,1074],[431,1112],[406,1301],[134,1266]],
'L-16':[[431,1112],[530,1126],[503,1314],[406,1301]],
'L-14':[[530,1126],[716,1152],[690,1340],[503,1314]],
'L-12':[[716,1152],[812,1166],[785,1354],[690,1340]],
'L-11':[[812,1166],[985.62,1186.4],[985.62,1378.2],[785,1354]],
'L-10':rect(985.62,1186.4,1079.4,1378.2),
'L-9':rect(1079.4,1186.4,1268.4,1378.2),
'L-8':rect(1268.4,1186.4,1362.9,1378.2),
'L-5':rect(1362.9,1186.4,1551.9,1378.2),
'L-4':rect(1551.9,1186.4,1646.4,1378.2),
'L-3':rect(1646.4,1186.4,1835.4,1378.2),
'L-2':rect(1835.4,1186.4,1929.9,1378.2),
'L-1':rect(1929.9,1186.4,2127.9,1378.2),
'L-29':rect(2127.9,1186.4,2222.4,1378.2),
'L-28':[[2220,1188],[2620,1188],[2538,1380],[2220,1380]],
'L-27':[[2326,989.52],[2632,989.52],[2693,1017],[2620,1184.64],[2326,1184.64]],
'L-30':[[2326,885],[2682,885],[2739,909],[2693,1017],[2632,989.52],[2326,989.52]],
'L-33':rect(2306,470,2500,770),
'L-26':[[2500,470],[2916,470],[2818,708],[2758,684],[2500,684]],
'O-12':rect(2500,684,2596,770),
'L-21':rect(670,470,812,708),
'L-22':rect(996.9,474.72,1171.92,692.52),
'L-23':rect(1171.92,474.72,1354.26,692.52),
'L-24':rect(1221,692.52,1367.28,784.38),
'C-4':[[1357.68,620],[1484.1,620],[1484.1,784.38],[1367.28,784.38],[1367.28,692.52],[1357.68,692.52]],
'C-7':rect(996.9,692.52,1065.9,785.04),
'C-5':rect(1065.9,692.52,1120.98,785.04),
'C-6':rect(1184,842,1228,934),
'O-6':rect(1228,842,1336,934),
'O-5':rect(1336,842,1444,934),
'O-4':rect(1444,842,1552,934),
'O-3':rect(1552,842,1660,934),
'L-36':rect(1184,934,1380,1042),
'L-35':rect(1184,1042,1308,1130),
'L-7':rect(1380,934,1566,1130),
'L-6':rect(1566,934,1660,1130),
'O-2':rect(1660,1038,1768,1130),
'O-1':rect(1768,1038,1876,1130),
'O-8':[[476,779],[569,792],[553,910],[459,897]],
'O-9':[[569,792],[663,805],[647,923],[553,910]],
'O-10':[[663,805],[757,819],[740,936],[647,923]],
'O-11':[[757,819],[903,839],[903,932],[740,911]],
'O-7':[[459,897],[553,910],[537,1017],[443,1004]],
'L-15':[[553,910],[740,936],[719,1090],[530,1065]],
'L-13':[[740,911],[903,932],[903,1118],[719,1090]],
'C-2':rect(2012,990,2268,1130),
}
# Text extraction supplies identifiers/type/area only; never geometry.
blocks=page.get_text('blocks'); rooms=[]
for block in blocks:
 text=block[4].strip(); lines=text.splitlines()
 matches=[x.strip() for x in lines if re.fullmatch(r'(?:[LOC]-\d+|R\d+(?:EL|C)?)',x.strip())]
 for number in matches:
  if any(r['room_number']==number for r in rooms):continue
  area=re.search(r'(\d+)\s*SF',text)
  words=[w for w in page.get_text('words') if w[4]==number]
  if not words:continue
  w=words[0]; label=[round((w[0]+w[2])/2,2),round((w[1]+w[3])/2,2)]
  typ=' '.join(x for x in lines if x.strip()!=number and not re.search(r'\d+\s*SF',x)).strip()
  rooms.append(dict(key='pearl-l7-'+number.lower(),room_number=number,room_type=typ,area_sf=int(area[1]) if area else None,label=label,points=traces.get(number,[]),rentable=number.startswith(('L-','O-')) and number not in ['L-1','L-15','L-35','L-36'],review_note='Source wall trace; verify doorway closures and partition lines before approval.' if number in traces else 'Boundary needs manual tracing from the source; not inferred from the text label.'))
# Reviewed printed labels and square-foot areas; separate text blocks in this PDF.
metadata = {
'L-20':('Med Lab',460),'L-19':('Med Lab',440),'L-18':('Small Lab',220),'L-17':('Large Lab',597),'L-14':('Med Lab',420),'L-12':('Small Lab',205),'L-11':('Medium Lab',423),'L-10':('Small Lab',206),
'O-8':('Office',121),'O-9':('Office',124),'O-10':('Office',124),'L-15':('Shared Support Lab',369),'O-7':('Office',122),'R719':('IT',48),'C-7':('Wellness',72),
'L-23':('Medium Lab',462),'L-24':('Small Lab',149),'C-2':('Conference',414),'O-1':('Office',111),'O-2':('Office',111),'R713':('Mail',62),'L-6':('Small Lab',212),'L-7':('Flex Lab',426),'L-35':('Glass Wash',120),'R715':('Gas',69),'L-36':('Equipment',247),
'O-6':('Office',112),'O-5':('Office',112),'O-4':('Office',112),'O-3':('Office',112),'L-9':('Flex Lab',429),'L-8':('Small Lab',207),'L-5':('Medium Lab',429),'L-4':('Small Lab',207),'L-3':('Medium Lab',429),'L-2':('Small Lab',207),'L-1':('Showcase Lab / Shared Equipment',445),'L-29':('Small Lab',210),
'C-3':('Cafe',648),'C-1':('Lobby / Management',444),'C-4':('Conference',232),'R717':('Shared Work Space',715),'R718':('Copy',51),'R721':('Shared Work Space',622),'O-12':('Office',94),'R727':('Office',775),'L-26':('Large Lab',937),'L-16':('Small Lab',198),'R704':('Electrical',137),'R703':('AV / IT',132),'L-21':('Med Lab',395),'L-13':('Med Lab',369),'O-11':('Office',160),'R722':('Closet',19),'R702':('Men',78),'R701':('Women',96),'R705EL':('Elevator Lobby',317),'R705C':('Corridor',132),'R738':('Corridor',193),'R737':('Corridor',195),'R734':('Corridor',None),'R730':('Corridor',270),'R731':('Corridor',None),'R736':('Corridor',None),'R735':('Corridor',407),'R732':('Corridor',None),
'L-30':('Small Lab',485),'L-27':('Large Lab',796),'L-28':('Medium Lab',815),'L-33':('Med Lab',670),'C-5':('Phone',57),'C-6':('Phone',52),'L-22':('Medium Lab',None),'R720':('Collaboration',362)}
for room in rooms:
 room['room_type'],room['area_sf']=metadata[room['room_number']]
result=dict(source=src,sha256=hashlib.sha256(open(src,'rb').read()).hexdigest(),width=3024,height=2160,asset='/blueprints/pearl-l7.webp',rooms=rooms)
json.dump(result,open('src/lib/pearl-l7.json','w'),indent=2)
print({'rooms':len(rooms),'wall_traces':sum(bool(r['points']) for r in rooms),'manual_trace_required':[r['room_number'] for r in rooms if not r['points']]})

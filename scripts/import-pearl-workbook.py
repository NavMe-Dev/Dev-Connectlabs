"""Read workbook data only; never execute formulas, macros or worksheet instructions."""
import sys,zipfile,xml.etree.ElementTree as E,json,posixpath,re,hashlib,collections
from pathlib import Path
source=Path(sys.argv[1]);z=zipfile.ZipFile(source);ns={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main','r':'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
ss=[''.join(t.text or '' for t in a.iter('{'+ns['m']+'}t')) for a in E.fromstring(z.read('xl/sharedStrings.xml'))] if 'xl/sharedStrings.xml' in z.namelist() else []
rels={a.attrib['Id']:a.attrib['Target'] for a in E.fromstring(z.read('xl/_rels/workbook.xml.rels'))};sheets={}
for sheet in E.fromstring(z.read('xl/workbook.xml')).find('m:sheets',ns):
 path=rels[sheet.attrib['{'+ns['r']+'}id']];path=path.lstrip('/') if path.startswith('/') else posixpath.normpath('xl/'+path)
 rows=[]
 for row in E.fromstring(z.read(path)).findall('m:sheetData/m:row',ns):
  cells={}
  for c in row:
   value=c.find('m:v',ns);value=value.text if value is not None else ''
   if c.attrib.get('t')=='s':value=ss[int(value)] if value else ''
   if c.attrib.get('t')=='inlineStr':value=''.join(t.text or '' for t in c.findall('.//m:t',ns))
   if value:cells[re.sub(r'\d','',c.attrib['r'])]=value.strip()
  if cells:rows.append({'row':int(row.attrib['r']),**cells})
 sheets[sheet.attrib['name']]=rows
spaces={};assignments=[];notes=[]
for row in sheets['All Spaces'][1:]:
 number=row['A'];member=row.get('D','');category=row['C'];status=row['K']
 if number not in spaces:
  spaces[number]={'number':number,'type':row['B'],'category':category,'status':status,'member':None if category=='Shared Work Space' else member or None,'area_sf':float(row['F']) if row.get('F') else None,'source_row':row['row'],'verification':row.get('J'),'source':row.get('H'),'plan_date':row.get('I')}
 if category=='Shared Work Space' and member:
  match=re.search(r'desk\s*(\d+)\s*(?:(?:-|to)\s*(\d+))?',member,re.I)
  if not match:raise ValueError('Unparsed desk row '+str(row))
  lo,hi=int(match[1]),int(match[2] or match[1]);name=re.sub(r'\([^)]*\)','',member).strip()
  if not name:spaces[number]['desk_range']=[lo,hi]
  else:
   for desk in range(lo,hi+1):assignments.append({'space':number,'number':desk,'member':name,'source_row':row['row']})
   notes.append({'source_row':row['row'],'issue':'Parent Available status repeated on a company-assigned desk; assigned desks treated as Occupied.'})
# Preserve the owner's published L-2 correction when re-reading the source workbook.
if 'L-2' in spaces:
 spaces['L-2'].update(status='Reserved',member=None,area_sf=None,verification='Owner corrected',owner_correction='L-2 is Reserved, has no company label, and its size is unavailable')
desks=[]
for space in spaces.values():
 if 'desk_range' in space:
  for number in range(space['desk_range'][0],space['desk_range'][1]+1):
   matches=[d for d in assignments if d['space']==space['number'] and d['number']==number]
   if len(matches)>1:raise ValueError('Overlapping desk assignments')
   desks.append({'space':space['number'],'number':number,'member':matches[0]['member'] if matches else None,'status':'Occupied' if matches else ('Available' if space['status']=='Available' else None),'availability_verified':bool(matches) or space['status']=='Available','source_row':matches[0]['source_row'] if matches else space['source_row']})
   if not matches and space['status']=='Available':desks[-1]['availability_basis']='Workbook shared space is Available and desk has no company assignment'
if len(assignments)!=sum(d['member'] is not None for d in desks):raise ValueError('Desk outside parent range')
equipment=[{'name':r['A'],'space':re.search(r'L-\d+',r['B'])[0],'manufacturer':r.get('C',''),'model':r.get('D',''),'source_row':r['row']} for r in sheets['equipment']]
report={'source_file':source.name,'sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'sheets':list(sheets),'source_space_rows':len(sheets['All Spaces'])-1,'unique_spaces':len(spaces),'categories':dict(collections.Counter(s['category'] for s in spaces.values())),'occupancy':dict(collections.Counter(s['status'] for s in spaces.values())),'equipment':len(equipment),'desks':len(desks),'assigned_desks':len(assignments),'available_desks':sum(d['status']=='Available' for d in desks),'unassigned_desks':sum(not d['member'] for d in desks),'missing_area':[s['number'] for s in spaces.values() if s['area_sf'] is None],'conflicts':notes,'summary':'Cached Summary totals are stale; unique All Spaces records are authoritative.'}
out={'report':report,'spaces':list(spaces.values()),'desks':desks,'equipment':equipment,'source_notes':sheets['Source & Notes']}
Path('data/pearl-workbook-inventory.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n');print(json.dumps(report,ensure_ascii=False))

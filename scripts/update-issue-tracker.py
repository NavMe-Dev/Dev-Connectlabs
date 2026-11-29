#!/usr/bin/env python3
"""Append a dated issue-review sheet without rewriting historical worksheets.

Only the standard library is required. No workbook formulas, macros, links or
attached-document instructions are executed. The source workbook is read-only.
"""
from __future__ import annotations
import argparse
import copy
import hashlib
import io
import json
import re
import zipfile
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import xml.etree.ElementTree as ET

MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
PKG = 'http://schemas.openxmlformats.org/package/2006/relationships'
CT = 'http://schemas.openxmlformats.org/package/2006/content-types'
N = {'m': MAIN}
EXTRA_COLUMNS = ['Updated Timestamp', 'Remarks', 'Issue Status']


def serialized(root, original=b''):
    # Preserve declarations used by Excel's markup-compatibility attributes.
    declarations = {prefix: uri for _, (prefix, uri) in ET.iterparse(io.BytesIO(original), events=['start-ns'])} if original else {}
    if not declarations:
        declarations = {'': MAIN, 'r': REL}
    for prefix, uri in declarations.items():
        if not re.fullmatch(r'ns\d+', prefix):
            ET.register_namespace(prefix, uri)
    result = ET.tostring(root, encoding='utf-8', xml_declaration=True)
    end = result.find(b'>', result.find(b'<', result.find(b'?>') + 2))
    missing = b''
    for prefix, uri in declarations.items():
        name = f'xmlns:{prefix}' if prefix else 'xmlns'
        if not re.search(rb'\s' + re.escape(name.encode()) + rb'=', result[:end]):
            missing += f' {name}="{uri}"'.encode()
    return result[:end] + missing + result[end:]


def cell_text(cell, shared):
    if cell.get('t') == 'inlineStr':
        return ''.join(node.text or '' for node in cell.iter(f'{{{MAIN}}}t'))
    value = cell.find(f'{{{MAIN}}}v')
    value = value.text if value is not None else ''
    return shared[int(value)] if cell.get('t') == 's' and value else value or ''


def inline_cell(row, reference, value, style):
    cell = ET.SubElement(row, f'{{{MAIN}}}c', r=reference, t='inlineStr', s=str(style))
    inline = ET.SubElement(cell, f'{{{MAIN}}}is')
    text = ET.SubElement(inline, f'{{{MAIN}}}t', {'{http://www.w3.org/XML/1998/namespace}space': 'preserve'})
    text.text = re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f]', '', str(value))[:32767]


def add_styles(content):
    root = ET.fromstring(content)
    fonts, fills, styles = [root.find(f'{{{MAIN}}}{name}') for name in ['fonts', 'fills', 'cellXfs']]
    if any(node is None for node in [fonts, fills, styles]):
        raise ValueError('Source workbook has incomplete Excel styles')
    bold = len(fonts)
    font = ET.SubElement(fonts, f'{{{MAIN}}}font')
    ET.SubElement(font, f'{{{MAIN}}}b')
    ET.SubElement(font, f'{{{MAIN}}}sz', val='11')
    ET.SubElement(font, f'{{{MAIN}}}name', val='Calibri')
    fonts.set('count', str(len(fonts)))
    identifiers = {}
    for name, color in [('body', None), ('header', 'FFFFE2C2'), ('verified', 'FFE2EFDA'), ('review', 'FFFFF2CC')]:
        fill_id = 0
        if color:
            fill_id = len(fills)
            pattern = ET.SubElement(ET.SubElement(fills, f'{{{MAIN}}}fill'), f'{{{MAIN}}}patternFill', patternType='solid')
            ET.SubElement(pattern, f'{{{MAIN}}}fgColor', rgb=color)
            ET.SubElement(pattern, f'{{{MAIN}}}bgColor', indexed='64')
        identifiers[name] = len(styles)
        xf = ET.SubElement(styles, f'{{{MAIN}}}xf', numFmtId='0', fontId=str(bold if name != 'body' else 0), fillId=str(fill_id), borderId='0', xfId='0', applyAlignment='1', applyFill='1', applyFont='1')
        ET.SubElement(xf, f'{{{MAIN}}}alignment', wrapText='1', vertical='top')
    fills.set('count', str(len(fills)))
    styles.set('count', str(len(styles)))
    return serialized(root, content), identifiers


def update(source, output, audit_file):
    if source.resolve() == output.resolve():
        raise ValueError('Write an updated copy; the original workbook is preserved')
    audit = json.loads(audit_file.read_text())
    findings = audit['issues']
    now = datetime.now(ZoneInfo('Asia/Kolkata'))
    sheet_name = now.strftime('%Y-%m-%d Review')
    stamp = now.strftime('%Y-%m-%d %H:%M:%S IST (UTC+05:30)')
    with zipfile.ZipFile(source) as original:
        shared = []
        if 'xl/sharedStrings.xml' in original.namelist():
            shared = [''.join(t.text or '' for t in s.iter(f'{{{MAIN}}}t')) for s in ET.fromstring(original.read('xl/sharedStrings.xml'))]
        book_bytes = original.read('xl/workbook.xml')
        book = ET.fromstring(book_bytes)
        rel_bytes = original.read('xl/_rels/workbook.xml.rels')
        relations = ET.fromstring(rel_bytes)
        types_bytes = original.read('[Content_Types].xml')
        types = ET.fromstring(types_bytes)
        sheets = book.find(f'{{{MAIN}}}sheets')
        if sheet_name in [s.get('name') for s in sheets]:
            raise ValueError('A review sheet already exists for this date')
        issue_sheet = next(s for s in sheets if s.get('name') == 'Issues')
        target = next(r.get('Target') for r in relations if r.get('Id') == issue_sheet.get(f'{{{REL}}}id'))
        issue_path = target.lstrip('/') if target.startswith('/') else 'xl/' + target
        content = original.read(issue_path)
        review = ET.fromstring(content)
        rows = review.find(f'{{{MAIN}}}sheetData')
        for row in list(rows):
            if row.get('r') == '1': continue
            identifier = next((c for c in row if c.get('r') == f'A{row.get("r")}'), None)
            if identifier is None or not re.fullmatch(r'CL-\d{3}', cell_text(identifier, shared)):
                rows.remove(row)
        ids = [cell_text(next(c for c in row if c.get('r') == f'A{row.get("r")}'), shared) for row in list(rows)[1:]]
        if set(ids) != set(findings) or len(ids) != len(findings):
            raise ValueError('Audit must cover every original issue exactly once')
        styles, style_ids = add_styles(original.read('xl/styles.xml'))
        for child in list(review):
            if child.tag.split('}')[-1] in ['drawing', 'legacyDrawing', 'legacyDrawingHF', 'tableParts']:
                review.remove(child)
        dimension = review.find(f'{{{MAIN}}}dimension')
        if dimension is None:
            dimension = ET.Element(f'{{{MAIN}}}dimension')
            review.insert(1, dimension)
        dimension.set('ref', f'A1:U{len(rows)}')
        views = review.find(f'{{{MAIN}}}sheetViews')
        for old_view in list(views): views.remove(old_view)
        view = ET.SubElement(views, f'{{{MAIN}}}sheetView', workbookViewId='0')
        ET.SubElement(view, f'{{{MAIN}}}pane', xSplit='1', ySplit='1', topLeftCell='B2', activePane='bottomRight', state='frozen')
        ET.SubElement(view, f'{{{MAIN}}}selection', pane='bottomRight', activeCell='S2', sqref='S2')
        cols = review.find(f'{{{MAIN}}}cols')
        for index, width in [(19, 37), (20, 110), (21, 34)]:
            ET.SubElement(cols, f'{{{MAIN}}}col', min=str(index), max=str(index), width=str(width), customWidth='1')
        for row in rows:
            number = int(row.get('r'))
            if number == 1:
                values = EXTRA_COLUMNS
                row.set('ht', '34')
            else:
                issue_id = cell_text(next(c for c in row if c.get('r') == f'A{number}'), shared)
                finding = findings[issue_id]
                values = [stamp, finding['remarks'], finding['status']]
                row.set('ht', '100')
            row.set('customHeight', '1')
            for col, value in zip('STU', values):
                style = style_ids['header'] if number == 1 else style_ids['verified' if col == 'U' and str(value).startswith('Verified') else 'review' if col == 'U' else 'body']
                inline_cell(row, f'{col}{number}', value, style)
        review.find(f'{{{MAIN}}}autoFilter').set('ref', f'A1:U{len(rows)}')
        sheet_id = max(int(s.get('sheetId')) for s in sheets) + 1
        part = f'xl/worksheets/sheet{sheet_id}.xml'
        while part in original.namelist():
            sheet_id += 1; part = f'xl/worksheets/sheet{sheet_id}.xml'
        rid = 'rId' + str(max(int(r.get('Id')[3:]) for r in relations if r.get('Id', '').startswith('rId')) + 1)
        ET.SubElement(sheets, f'{{{MAIN}}}sheet', name=sheet_name, sheetId=str(sheet_id), attrib={f'{{{REL}}}id': rid})
        ET.SubElement(relations, f'{{{PKG}}}Relationship', Id=rid, Type=REL+'/worksheet', Target='worksheets/'+part.rsplit('/',1)[1])
        ET.SubElement(types, f'{{{CT}}}Override', PartName='/'+part, ContentType='application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml')
        changed = {'xl/workbook.xml': serialized(book,book_bytes), 'xl/_rels/workbook.xml.rels': serialized(relations,rel_bytes), '[Content_Types].xml': serialized(types,types_bytes), 'xl/styles.xml': styles}
        output.parent.mkdir(parents=True, exist_ok=True)
        temporary = output.with_suffix('.tmp.xlsx')
        with zipfile.ZipFile(temporary, 'w', zipfile.ZIP_DEFLATED) as updated:
            for info in original.infolist(): updated.writestr(copy.copy(info),changed.get(info.filename,original.read(info.filename)))
            updated.writestr(part,serialized(review,content))
        with zipfile.ZipFile(temporary) as check:
            if check.testzip(): raise ValueError('Updated workbook failed ZIP integrity')
            for name in original.namelist():
                if name not in changed and original.read(name) != check.read(name):
                    raise ValueError(f'Historical workbook content changed: {name}')
            for name in check.namelist():
                if name.endswith('.xml') or name.endswith('.rels'): ET.fromstring(check.read(name))
        temporary.replace(output)
    report = {'source_sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'output_sha256':hashlib.sha256(output.read_bytes()).hexdigest(),'sheet':sheet_name,'issue_count':len(ids),'new_columns':EXTRA_COLUMNS,'updated_timestamp':stamp,'historical_parts_preserved':True,'output':str(output.resolve())}
    output.with_suffix('.validation.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps(report,indent=2))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',type=Path,required=True)
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--audit',type=Path,required=True)
    args = parser.parse_args()
    update(args.source,args.output,args.audit)

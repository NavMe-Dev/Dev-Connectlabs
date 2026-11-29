#!/usr/bin/env python3
"""Build a private, offline QA delivery from a tracker audit and local evidence.

Requires only Python's standard library. Original workbook sheets and historical
links remain in the copied workbook; linked remote images are never fetched.
Later browser reports/manifests override matching earlier test identities.

Example:
  python3 scripts/generate-regression-report.py \
    --source-workbook /path/to/tracker.xlsx --audit-file /path/to/audit.json \
    --playwright-report final=/path/to/results.json \
    --test-manifest merged=/path/to/test-manifest.json \
    --screenshot-index /path/to/screenshot-index.json \
    --live-report release=/path/to/live.json --build REVISION

Optional --status-manifest JSON supports:
  {"cases":{"TC-001":{"result":"Live verified", "notes":"...",
    "evidence":["local evidence description"], "case_ids":["TC-001"]}},
   "issues":{"CL-001":{"result":"Verified on supplied evidence",
    "notes":"...", "evidence":["..."]}},
   "screenshots":[{"path":"/path/to/image.png", "title":"...",
    "case_ids":["TC-001"], "kind":"Live screenshot"}],
   "changes":["..."], "limits":["..."]}
An override claiming live verification must include explicit evidence. An exact
case result is never inferred from a broadly related fixture test file.
"""
from __future__ import annotations

import argparse
import collections
import csv
import hashlib
import html
import json
import re
import shutil
import sys
import urllib.parse
import zipfile
from datetime import datetime, timezone
from pathlib import Path
import xml.etree.ElementTree as ET

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG = "http://schemas.openxmlformats.org/package/2006/relationships"
CT = "http://schemas.openxmlformats.org/package/2006/content-types"
ET.register_namespace("", MAIN)
ET.register_namespace("r", REL)
IMAGE_TYPES = {".png", ".jpg", ".jpeg", ".webp"}
PRIVATE_IMAGE_NAME = re.compile(r"auth|login|password|credential|recovery|secret|token", re.I)
PASS = {"passed", "pass", "expected"}
SKIP = {"skipped", "skip", "not run"}
DRAFT_CHANGES = [
    "Keep the existing application layout and colors; show compact icon controls with accessible details.",
    "Verify guided-tour transitions, equipment indications, timers, masking, pause/resume and scrollable details.",
    "Improve approved amenity aliases and complete room-code matching while preserving active filters.",
    "Provide an explicit optional kiosk mode with inactivity reset and scoped page controls.",
]
BASE_LIMITS = [
    "Related fixture checks are evidence of covered behavior, not a claim that every historical step passed against production data.",
    "Thirteen historical conversational-assistant cases are superseded while that assistant is disabled. The current enquiry form is verified separately.",
    "Active search/status/category intersections and details-first navigation adapt several historical acceptance criteria.",
    "Native provider rendering, real network timing, physical touch, browser/OS kiosk controls and actual browser zoom require their own evidence.",
    "The source workbook's original historical statuses are preserved. A historical 'Fixed - Needs Retest' is not automatically a verified fix.",
    "Private historical screenshot links remain in the copied workbook. Remote files were not fetched or newly visually verified.",
]


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def source_arg(value):
    label, separator, path = value.partition("=")
    return (label, Path(path)) if separator else (Path(value).stem, Path(value))


def clean_text(value):
    text = str(value if value is not None else "")
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", text)


def escaped(value):
    return html.escape(clean_text(value), quote=True)


def file_name(value):
    value = str(value or "").replace("\\", "/")
    if "/tests/" in value:
        return "tests/" + value.split("/tests/", 1)[1]
    if value.startswith("tests/"):
        return value
    return "tests/" + Path(value).name if value.endswith(".spec.ts") else value


def classify_test(test):
    status = str(test.get("status", "unknown")).lower()
    expected = str(test.get("expected_status", "passed")).lower()
    if status in SKIP:
        return "skipped"
    if status == "passed" and expected == "passed":
        return "passed"
    if status == expected and expected != "passed":
        return "expected failure"
    return "failed"


def browser_tests(document):
    """Read either the standard Playwright JSON format or a flattened manifest."""
    if isinstance(document, dict) and isinstance(document.get("tests"), list):
        for item in document["tests"]:
            yield {
                "file": file_name(item.get("file")), "line": item.get("line"),
                "title": item.get("title", ""), "project": item.get("project", item.get("projectName", "")) or "",
                "status": item.get("status", "unknown"), "expected_status": item.get("expected_status", item.get("expectedStatus", "passed")),
                "duration_ms": item.get("duration_ms", item.get("duration", 0)),
                "attachments": item.get("attachments", []), "retried": bool(item.get("retried", False)),
            }
        return
    def visit(suites):
        for suite in suites:
            for spec in suite.get("specs", []):
                for test in spec.get("tests", []):
                    results = test.get("results") or [{}]
                    result = results[-1]
                    yield {
                        "file": file_name(spec.get("file", suite.get("file"))), "line": spec.get("line"),
                        "title": spec.get("title", ""), "project": test.get("projectName", "") or "",
                        "status": result.get("status", test.get("status", "unknown")),
                        "expected_status": test.get("expectedStatus", "passed"),
                        "duration_ms": result.get("duration", 0), "attachments": result.get("attachments", []),
                        "retried": len(results) > 1 and any(r.get("status") != "passed" for r in results[:-1]),
                    }
            yield from visit(suite.get("suites", []))
    if isinstance(document, dict):
        yield from visit(document.get("suites", []))


def result_label(value):
    if isinstance(value, (dict, list)):
        return json.dumps(value, ensure_ascii=False)
    return clean_text(value)


def parse_extra(label, path, kind):
    doc = read_json(path)
    if not isinstance(doc, dict):
        doc = {"results": doc}
    stats = doc.get("stats", {}) if isinstance(doc.get("stats"), dict) else {}
    errors = doc.get("errors") or []
    writes = doc.get("writes")
    records = doc.get("results", doc.get("reports", doc.get("checks", [])))
    explicit = collections.Counter(
        str(record.get("status", record.get("result", ""))).lower()
        for record in records if isinstance(record, dict)
    ) if isinstance(records, list) else collections.Counter()
    passed = sum(explicit[value] for value in PASS)
    failed = sum(explicit[value] for value in {"fail", "failed", "error"})
    skipped = sum(explicit[value] for value in SKIP)
    result = doc.get("status", doc.get("result", "Recorded; case mapping needed"))
    if "status" not in doc and "result" not in doc and explicit:
        result = "Pass — explicit recorded checks" if passed == len(records) else "Review recorded checks" if failed else "Partial — review recorded check outcomes"
    if errors:
        result = "Review recorded errors"
    note = str(doc.get("note", doc.get("summary", "")))
    if writes is not None:
        note += f"; {len(writes) if isinstance(writes, list) else writes} recorded writes"
    if errors:
        note += f"; {len(errors) if isinstance(errors, list) else 1} recorded errors"
    return doc, {
        "label": label, "kind": kind, "source": path.name,
        "build": doc.get("build", doc.get("version", doc.get("commit", doc.get("source_revision", "")))),
        "result": result_label(result), "passed": passed if explicit else "", "failed": failed if explicit else "", "skipped": skipped if explicit else "", "total": len(records) if isinstance(records, list) else "",
        "duration_ms": stats.get("duration", doc.get("duration_ms", doc.get("durationMs", ""))), "notes": note.strip("; "),
    }


def matched_checks(case, tests):
    wanted = {file_name(re.sub(r":\d+$", "", ref)) for ref in case.get("tests", [])}
    case_id = case.get("TC ID", "")
    return [test for test in tests if test["file"] in wanted or re.search(r"\b" + re.escape(case_id) + r"\b", test["title"])]


def current_case(case, tests, overrides, kiosk_ready, unit_ready=False):
    kind = case.get("kind", "related_coverage")
    applicability = "Current"
    matches = matched_checks(case, tests)
    counts = collections.Counter(test["outcome"] for test in matches)
    unit_refs = [ref for ref in case.get("tests", []) if re.sub(r":\d+$", "", ref).endswith(".test.ts")]
    related = f"{counts['passed']} passed / {counts['failed']} failed / {counts['skipped']} skipped related checks"
    notes = case.get("assessment", "")
    if kind == "disabled_legacy_feature":
        applicability, result = "Superseded", "Superseded — disabled legacy assistant"
        matches = []
        unit_refs = []
    elif kind == "changed_expectation":
        applicability = "Adapted"
        result = "Adapted — related checks pass" if counts["passed"] and not counts["failed"] else "Adapted — review coverage"
    elif kind in {"hardware_soak", "product_device_policy"}:
        applicability = "Kiosk / hardware"
        title = case.get("Title", "").lower()
        if kiosk_ready and ("idle reset" in title or "admin control" in title):
            result = "Pass — optional kiosk mode only"
            matches = [t for t in tests if t["file"].endswith("/kiosk-mode.spec.ts")]
            notes += " Explicit kiosk query only; normal visitor controls are preserved."
        elif kiosk_ready and "right click" in title:
            result = "Partial — app page menu suppression"
            notes += " Cross-origin viewer, long press, native browser and OS restrictions still need a venue check."
        else:
            result = "Manual verification required"
    elif kind in {"live_provider_visual", "partial_coverage", "coverage_gap"}:
        result = "Partial — manual checks remain" if counts["passed"] else "Manual verification required"
    elif counts["failed"]:
        result = "Review — related fixture failures"
    elif counts["passed"]:
        result = "Related fixture checks pass"
    elif unit_ready and unit_refs:
        result = "Related unit contracts pass"
        notes += " Mapped unit contracts are included in the operator-supplied passing unit suite; exact live inventory remains unverified."
    else:
        result = "Not verified — no current mapped result"
    counts = collections.Counter(test["outcome"] for test in matches)
    related = f"{counts['passed']} passed / {counts['failed']} failed / {counts['skipped']} skipped related checks"
    history = case.get("latest_historical_run", {})
    row = {
        "id": case.get("TC ID", ""), "area": case.get("Area", ""), "title": case.get("Title", ""),
        "priority": case.get("Priority", ""), "applicability": applicability, "result": result,
        "evidence_type": "Related fixture coverage" if matches else "Supplied unit contract suite" if unit_ready and unit_refs else "No applicable automatic case proof",
        "related_checks": related, "test_files": sorted({t["file"] for t in matches} | {re.sub(r":\d+$", "", ref) for ref in unit_refs}),
        "mapped_references": case.get("tests", []),
        "tests": [{k: t.get(k) for k in ["file", "line", "title", "outcome", "run"]} for t in matches],
        "historical_result": f"{history.get('Run ID', '')}: {history.get('Result', '')}",
        "issues": [i.get("Issue ID") for i in case.get("linked_issue_details", [])],
        "expected": case.get("Expected Result", ""), "success_criteria": case.get("Success Criteria", ""),
        "notes": notes, "screenshots": [], "explicit_evidence": [], "kind": kind,
    }
    override = overrides.get(row["id"], {})
    if isinstance(override, dict) and override:
        evidence = override.get("evidence") or []
        if isinstance(evidence, str):
            evidence = [evidence]
        claimed = str(override.get("result", result))
        if re.search(r"live verified|production pass|verified fixed", claimed, re.I) and not evidence:
            row["result"] = "Manual verification required"
            row["notes"] += " Live override omitted its evidence; verification claim was not adopted."
        else:
            row["result"] = claimed
            row["explicit_evidence"] = [clean_text(v) for v in evidence]
            row["evidence_type"] = override.get("evidence_type", "Explicit supplied case evidence")
            row["notes"] += " " + str(override.get("notes", ""))
        row["applicability"] = override.get("applicability", row["applicability"])
    return row


def current_issue(issue, cases, override):
    linked_ids = re.findall(r"TC-\d+", issue.get("Linked TC IDs", ""))
    linked = [c for c in cases if c["id"] in linked_ids]
    if linked and all(c["applicability"] == "Superseded" for c in linked):
        current = "Historical behavior superseded"
    elif any(c["result"].startswith("Review") for c in linked):
        current = "Review mapped fixture failures; issue retest needed"
    elif any("Manual" in c["result"] or "Partial" in c["result"] for c in linked):
        current = "Partial evidence; issue retest outstanding"
    elif linked:
        current = "Related checks available; issue retest outstanding"
    else:
        current = "Current issue retest outstanding"
    row = {
        "id": issue.get("Issue ID", ""), "severity": issue.get("Severity", ""),
        "title": issue.get("Title", ""), "historical_status": issue.get("Status", ""),
        "historical_last_result": issue.get("Last Result", ""), "result": current,
        "cases": linked_ids, "expected": issue.get("Expected", ""),
        "notes": "Current case results: " + "; ".join(c["id"] + " — " + c["result"] for c in linked),
        "explicit_evidence": [],
    }
    if isinstance(override, dict) and override:
        evidence = override.get("evidence") or []
        if isinstance(evidence, str): evidence = [evidence]
        claim = str(override.get("result", current))
        if re.search(r"verified|fixed|closed", claim, re.I) and not evidence:
            row["notes"] += " Requested fix/closure override lacked explicit evidence; retained outstanding status."
        else:
            row["result"] = claim
            row["notes"] += " " + str(override.get("notes", ""))
            row["explicit_evidence"] = [clean_text(v) for v in evidence]
    return row


def candidate_images(args, manifest, tests):
    candidates = []
    for record in manifest.get("screenshots", []):
        if isinstance(record, dict): candidates.append(dict(record))
    # Explicitly supplied curated directories take priority over broad runner
    # indexes so a gallery limit cannot omit the latest release screenshots.
    for directory in args.evidence_dir:
        for path in sorted(Path(directory).rglob("*")):
            if path.is_file() and path.suffix.lower() in IMAGE_TYPES:
                candidates.append({"path": str(path), "kind": "Supplied local screenshot"})
    for name in args.screenshot_index:
        doc = read_json(name)
        records = doc if isinstance(doc, list) else doc.get("screenshots", [])
        for record in records:
            if isinstance(record, dict):
                item = dict(record)
                item["path"] = record.get("evidence", record.get("path", record.get("source")))
                candidates.append(item)
    for test in tests:
        for attachment in test.get("attachments", []):
            if str(attachment.get("contentType", "")).startswith("image/") and attachment.get("path"):
                candidates.append({"path": attachment["path"], "title": test["title"], "test_file": test["file"], "kind": "Fixture test attachment"})
    return candidates


def image_case_ids(record, cases):
    explicit = record.get("case_ids", record.get("cases", []))
    if isinstance(explicit, str): explicit = re.findall(r"TC-\d+", explicit)
    found = set(explicit or [])
    title = " ".join(str(record.get(k, "")) for k in ["title", "path", "test", "source"]).lower()
    found.update(re.findall(r"tc-\d+", title, re.I))
    found = {i.upper() for i in found}
    if found:
        return sorted(found), "Explicit case reference"
    for case in cases:
        area = case["area"].lower()
        if case["applicability"] == "Superseded": continue
        if record.get("test_file") in case["test_files"]:
            found.add(case["id"])
        elif (("landing" in area and re.search(r"intro|arrival|landing|cinematic", title)) or
              ("search" in area and re.search(r"search|discovery|filter|amenit", title)) or
              ("room panel" in area and re.search(r"room|details|popup|space-preview", title)) or
              ("2d map" in area and re.search(r"floorplan|blueprint|2d|viewport", title)) or
              ("layout" in area and re.search(r"mobile|phone|tablet|desktop|laptop|portrait|landscape|compact|icon", title)) or
              ("accessibility" in area and re.search(r"accessib|doubled|200", title)) or
              ("kiosk" in title and ("kiosk" in area or "idle reset" in area))):
            found.add(case["id"])
    return sorted(found), "Representative related UI; not exact case proof"


def copy_images(candidates, output, cases, maximum):
    folder = output / "evidence"
    folder.mkdir(parents=True, exist_ok=True)
    images, seen = [], set()
    for candidate in candidates:
        value = candidate.get("path")
        if not value: continue
        path = Path(str(value)).expanduser()
        if not path.is_file() or path.suffix.lower() not in IMAGE_TYPES: continue
        if PRIVATE_IMAGE_NAME.search(str(path)): continue
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if digest in seen: continue
        seen.add(digest)
        stem = re.sub(r"[^A-Za-z0-9._-]+", "-", path.stem).strip("-.")[:78] or "screenshot"
        target = folder / (digest[:10] + "-" + stem + path.suffix.lower())
        shutil.copy2(path, target)
        case_ids, relation = image_case_ids(candidate, cases)
        record = {
            "id": f"IMG-{len(images)+1:03}", "title": clean_text(candidate.get("title", candidate.get("test", path.stem))),
            "path": target.relative_to(output).as_posix(), "cases": case_ids,
            "kind": clean_text(candidate.get("kind", "Supplied local screenshot")),
            "relationship": relation, "sha256": digest,
        }
        images.append(record)
        for case in cases:
            if case["id"] in case_ids: case["screenshots"].append(record["id"])
        if len(images) >= maximum: break
    return images


def column(index):
    result = ""
    while index:
        index, remainder = divmod(index - 1, 26)
        result = chr(65 + remainder) + result
    return result


def worksheet(headers, rows, widths, body_style=0, header_style=0, hyperlinks=None):
    sheet = ET.Element(f"{{{MAIN}}}worksheet")
    ET.SubElement(sheet, f"{{{MAIN}}}dimension", ref=f"A1:{column(len(headers))}{len(rows)+1}")
    views = ET.SubElement(sheet, f"{{{MAIN}}}sheetViews")
    view = ET.SubElement(views, f"{{{MAIN}}}sheetView", workbookViewId="0")
    ET.SubElement(view, f"{{{MAIN}}}pane", ySplit="1", topLeftCell="A2", activePane="bottomLeft", state="frozen")
    cols = ET.SubElement(sheet, f"{{{MAIN}}}cols")
    for index, width in enumerate(widths, 1):
        ET.SubElement(cols, f"{{{MAIN}}}col", min=str(index), max=str(index), width=str(width), customWidth="1")
    data = ET.SubElement(sheet, f"{{{MAIN}}}sheetData")
    for row_index, values in enumerate([headers, *rows], 1):
        row = ET.SubElement(data, f"{{{MAIN}}}row", r=str(row_index), ht="26" if row_index == 1 else "72", customHeight="1")
        for index, value in enumerate(values, 1):
            cell = ET.SubElement(row, f"{{{MAIN}}}c", r=f"{column(index)}{row_index}", t="inlineStr", s=str(header_style if row_index == 1 else body_style))
            inline = ET.SubElement(cell, f"{{{MAIN}}}is")
            text = ET.SubElement(inline, f"{{{MAIN}}}t", {"{http://www.w3.org/XML/1998/namespace}space": "preserve"})
            text.text = clean_text(value)[:32767]
    ET.SubElement(sheet, f"{{{MAIN}}}autoFilter", ref=f"A1:{column(len(headers))}{len(rows)+1}")
    rels = None
    if hyperlinks:
        links = ET.SubElement(sheet, f"{{{MAIN}}}hyperlinks")
        rels = ET.Element(f"{{{PKG}}}Relationships")
        for index, (cell, target) in enumerate(hyperlinks, 1):
            if not re.fullmatch(r"evidence/[A-Za-z0-9._-]+", target):
                raise ValueError("New workbook links must target copied local evidence")
            rid = f"rId{index}"
            ET.SubElement(links, f"{{{MAIN}}}hyperlink", ref=cell, attrib={f"{{{REL}}}id": rid})
            ET.SubElement(rels, f"{{{PKG}}}Relationship", Id=rid, Type=REL + "/hyperlink", Target=target, TargetMode="External")
    return ET.tostring(sheet, encoding="utf-8", xml_declaration=True), ET.tostring(rels, encoding="utf-8", xml_declaration=True) if rels is not None else None


def append_styles(content):
    root = ET.fromstring(content)
    styles = root.find(f"{{{MAIN}}}cellXfs")
    fonts = root.find(f"{{{MAIN}}}fonts")
    if styles is None or fonts is None: return content, 0, 0
    font_id = len(fonts)
    font = ET.SubElement(fonts, f"{{{MAIN}}}font")
    ET.SubElement(font, f"{{{MAIN}}}b")
    ET.SubElement(font, f"{{{MAIN}}}sz", val="11")
    ET.SubElement(font, f"{{{MAIN}}}name", val="Calibri")
    fonts.set("count", str(len(fonts)))
    body_id = len(styles)
    for style_font in [0, font_id]:
        xf = ET.SubElement(styles, f"{{{MAIN}}}xf", numFmtId="0", fontId=str(style_font), fillId="0", borderId="0", xfId="0", applyAlignment="1", applyFont="1")
        ET.SubElement(xf, f"{{{MAIN}}}alignment", wrapText="1", vertical="top")
    styles.set("count", str(len(styles)))
    return ET.tostring(root, encoding="utf-8", xml_declaration=True), body_id, body_id + 1


def write_workbook(source, destination, cases, issues, runs, images, metadata):
    image_map = {image["id"]: image for image in images}
    with zipfile.ZipFile(source) as original:
        workbook = ET.fromstring(original.read("xl/workbook.xml"))
        relationships = ET.fromstring(original.read("xl/_rels/workbook.xml.rels"))
        types = ET.fromstring(original.read("[Content_Types].xml"))
        sheets = workbook.find(f"{{{MAIN}}}sheets")
        if sheets is None: raise ValueError("Source workbook has no sheets")
        original_sheets = [s.attrib.get("name") for s in sheets]
        sheet_id = max(int(s.attrib["sheetId"]) for s in sheets)
        used_paths = set(original.namelist())
        used_ids = {r.attrib.get("Id") for r in relationships}
        styles, body_style, header_style = append_styles(original.read("xl/styles.xml")) if "xl/styles.xml" in used_paths else (None, 0, 0)
        case_rows, case_links = [], []
        for index, case in enumerate(cases, 2):
            pictures = [image_map[i] for i in case["screenshots"] if i in image_map]
            case_rows.append([case["id"], case["area"], case["title"], case["applicability"], case["result"], case["evidence_type"], case["related_checks"], "\n".join(case["test_files"]), case["historical_result"], ", ".join(case["issues"]), case["notes"], case["expected"], case["success_criteria"], "\n".join(p["path"] for p in pictures) or "No screenshot mapped; see notes", "; ".join(case["explicit_evidence"]), metadata["build"]])
            if pictures: case_links.append((f"N{index}", pictures[0]["path"]))
        new_sheets = [
            ("CurrentVerification", ["TC ID", "Area", "Title", "Current applicability", "Current result", "Evidence type", "Related checks", "Mapped test files", "Historical result", "Historical issues", "Current notes / limits", "Historical expected behavior", "Historical success criteria", "Current screenshots (first is linked)", "Explicit supplied evidence", "Build"], case_rows, [12, 20, 52, 22, 40, 30, 35, 64, 25, 24, 100, 90, 90, 70, 70, 24], case_links),
            ("CurrentIssues", ["Issue ID", "Severity", "Title", "Historical status", "Historical last result", "Current disposition", "Cases", "Expected", "Notes", "Explicit evidence"], [[i["id"], i["severity"], i["title"], i["historical_status"], i["historical_last_result"], i["result"], ", ".join(i["cases"]), i["expected"], i["notes"], "; ".join(i["explicit_evidence"])] for i in issues], [12, 16, 75, 28, 28, 56, 28, 90, 110, 70], []),
            ("RunSummary", ["Run", "Evidence type", "Build", "Result", "Pass", "Fail", "Skip", "Total", "Duration ms", "Notes", "Source"], [[r[k] for k in ["label", "kind", "build", "result", "passed", "failed", "skipped", "total", "duration_ms", "notes", "source"]] for r in runs], [30, 30, 24, 48, 12, 12, 12, 12, 18, 110, 55], []),
            ("CurrentScreenshots", ["Image ID", "Title", "Case references", "Evidence type", "Open current local screenshot", "Relationship", "SHA256"], [[i["id"], i["title"], ", ".join(i["cases"]), i["kind"], i["path"], i["relationship"], i["sha256"]] for i in images], [14, 65, 65, 30, 90, 75, 72], [(f"E{n}", i["path"]) for n, i in enumerate(images, 2)]),
        ]
        added = {}
        for name, headers, rows, widths, links in new_sheets:
            if name in original_sheets: raise ValueError(f"Source already contains {name}; use the original historical workbook")
            sheet_id += 1
            number = sheet_id
            while f"xl/worksheets/sheet{number}.xml" in used_paths: number += 1
            part = f"xl/worksheets/sheet{number}.xml"
            used_paths.add(part)
            rid_index = 1
            while f"rId{rid_index}" in used_ids: rid_index += 1
            rid = f"rId{rid_index}"
            used_ids.add(rid)
            ET.SubElement(sheets, f"{{{MAIN}}}sheet", name=name, sheetId=str(sheet_id), attrib={f"{{{REL}}}id": rid})
            ET.SubElement(relationships, f"{{{PKG}}}Relationship", Id=rid, Type=REL + "/worksheet", Target="/" + part)
            ET.SubElement(types, f"{{{CT}}}Override", PartName="/" + part, ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml")
            content, sheet_rels = worksheet(headers, rows, widths, body_style, header_style, links)
            added[part] = content
            if sheet_rels:
                added[f"xl/worksheets/_rels/sheet{number}.xml.rels"] = sheet_rels
        updates = {
            "xl/workbook.xml": ET.tostring(workbook, encoding="utf-8", xml_declaration=True),
            "xl/_rels/workbook.xml.rels": ET.tostring(relationships, encoding="utf-8", xml_declaration=True),
            "[Content_Types].xml": ET.tostring(types, encoding="utf-8", xml_declaration=True),
        }
        if styles is not None: updates["xl/styles.xml"] = styles
        with zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as target:
            for info in original.infolist(): target.writestr(info, updates.get(info.filename, original.read(info.filename)))
            for path, content in added.items(): target.writestr(path, content)
    # Validate the copied original sheet contents and relationship parts byte for
    # byte, rather than relying only on whether a spreadsheet reader opens it.
    with zipfile.ZipFile(source) as before, zipfile.ZipFile(destination) as after:
        for name in before.namelist():
            if name.startswith("xl/worksheets/") and before.read(name) != after.read(name):
                raise ValueError(f"Historical worksheet changed unexpectedly: {name}")
        for name in after.namelist():
            if name.endswith(".xml") or name.endswith(".rels"): ET.fromstring(after.read(name))
    return original_sheets


def csv_safe(value):
    text = result_label(value)
    return "'" + text if text.lstrip().startswith(("=", "+", "-", "@")) else text


def write_csv(path, headers, records):
    with path.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(headers)
        for row in records: writer.writerow([csv_safe(v) for v in row])


def status_class(result):
    text = result.lower()
    if "superseded" in text: return "superseded"
    if "review" in text or "fail" in text: return "review"
    if "partial" in text or "manual" in text or "outstanding" in text or "not verified" in text: return "partial"
    if "pass" in text or "verified" in text: return "pass"
    return "partial"


def safe_external_url(value):
    parsed = urllib.parse.urlsplit(value or "")
    return value if parsed.scheme in {"https", "http"} and parsed.netloc and not parsed.username and not parsed.password else ""


def redact_credentials(value):
    """Never package supplied machine credentials in auxiliary run payloads."""
    if isinstance(value, dict):
        return {key: "[REDACTED]" if re.search(r"password|secret|authorization|cookie|(?:access|refresh|id|api)[_-]?(?:token|key)", key, re.I) else redact_credentials(item) for key, item in value.items()}
    if isinstance(value, list):
        return [redact_credentials(item) for item in value]
    return value


def write_html(path, document):
    meta, cases, issues, images = (document[k] for k in ["metadata", "cases", "issues", "screenshots"])
    image_map = {i["id"]: i for i in images}
    counts = document["counts"]
    image_links = lambda case: " ".join(f'<a href="#{escaped(i)}">{escaped(i)}</a>' for i in case["screenshots"] if i in image_map) or '<span class="muted">No mapped screenshot</span>'
    case_rows = []
    for case in cases:
        detail = f'<details><summary>Evidence and acceptance details</summary><p><b>Expected:</b> {escaped(case["expected"])}</p><p><b>Success criteria:</b> {escaped(case["success_criteria"])}</p><p>{escaped(case["notes"])}</p><p><b>{escaped(case["evidence_type"])}:</b> {escaped(case["related_checks"])}</p><p>{escaped("; ".join(case["test_files"]))}</p><p>{escaped("; ".join(case["explicit_evidence"]))}</p><p class="muted">Historical result: {escaped(case["historical_result"])}</p></details>'
        case_rows.append(f'<tr data-filter-status="{status_class(case["result"])}"><td><b>{escaped(case["id"])}</b><br>{escaped(case["priority"])}</td><td>{escaped(case["title"])}<div class="muted">{escaped(case["area"])}</div>{detail}</td><td>{escaped(case["applicability"])}</td><td><span class="badge {status_class(case["result"])}">{escaped(case["result"])}</span></td><td>{image_links(case)}</td></tr>')
    issue_rows = []
    for issue in issues:
        issue_rows.append(f'<tr data-filter-status="{status_class(issue["result"])}"><td><b>{escaped(issue["id"])}</b><br>{escaped(issue["severity"])}</td><td>{escaped(issue["title"])}<details><summary>Evidence</summary><p>{escaped(issue["notes"])}</p><p><b>Expected:</b> {escaped(issue["expected"])}</p><p>{escaped("; ".join(issue["explicit_evidence"]))}</p></details></td><td>{escaped(issue["historical_status"])}<br><span class="muted">{escaped(issue["historical_last_result"])}</span></td><td><span class="badge {status_class(issue["result"])}">{escaped(issue["result"])}</span></td><td>{escaped(", ".join(issue["cases"]))}</td></tr>')
    gallery = "".join(f'<figure id="{escaped(i["id"])}"><a href="{escaped(urllib.parse.quote(i["path"]))}"><img loading="lazy" src="{escaped(urllib.parse.quote(i["path"]))}" alt="{escaped(i["title"])}"></a><figcaption><b>{escaped(i["id"])} · {escaped(i["title"])}</b><br>{escaped(i["kind"])}<br><span class="muted">{escaped(i["relationship"])}<br>{escaped(", ".join(i["cases"]))}</span></figcaption></figure>' for i in images)
    run_rows = "".join('<tr>' + ''.join(f'<td>{escaped(run[k])}</td>' for k in ["label", "kind", "build", "result", "passed", "failed", "skipped", "notes"]) + '</tr>' for run in document["runs"])
    preview = safe_external_url(meta.get("preview_url"))
    site_link = f'<a href="{escaped(preview)}" rel="noreferrer">Open preview</a>' if preview else ''
    replacements = {
        "TITLE": escaped(meta["title"]), "BUILD": escaped(meta["build"] or "Not supplied"),
        "STAMP": escaped(meta["generated_at"]), "DRAFT": '<p class="notice">DRAFT · Reports may still be incomplete. Do not treat this bundle as a release sign-off.</p>' if meta["draft"] else '',
        "SITE": site_link, "CASECOUNT": str(len(cases)), "ISSUECOUNT": str(len(issues)), "PASSCOUNT": str(counts["browser"].get("passed", 0)), "FAILCOUNT": str(counts["browser"].get("failed", 0)), "SKIPCOUNT": str(counts["browser"].get("skipped", 0)),
        "IMAGECOUNT": str(len(images)), "CASE_ROWS": ''.join(case_rows), "ISSUE_ROWS": ''.join(issue_rows), "GALLERY": gallery or '<p>No current screenshots were supplied.</p>', "RUN_ROWS": run_rows,
        "CHANGES": ''.join('<li>'+escaped(v)+'</li>' for v in document["changes"]), "LIMITS": ''.join('<li>'+escaped(v)+'</li>' for v in document["limits"]),
    }
    template = '''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>@@TITLE@@</title>
<style>:root{color-scheme:light;--ink:#252930;--line:#dce0e4;--accent:#fa6918}*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,sans-serif;color:var(--ink);background:#f5f6f7}main{max-width:1600px;margin:auto;padding:24px}h1{font-size:clamp(26px,4vw,40px);margin:0}h2{margin:0 0 12px}header,.card,section{background:white;border:1px solid var(--line);border-radius:14px;padding:20px;margin-bottom:20px}.muted{color:#5a6570;font-size:13px}.notice{background:#fff1df;border-left:4px solid var(--accent);padding:14px}a{color:#075e90;overflow-wrap:anywhere}nav{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}nav a{border:1px solid var(--line);border-radius:9px;padding:9px 14px;text-decoration:none}.metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:14px}.metric b{display:block;font-size:27px}.tools{display:flex;gap:10px;flex-wrap:wrap;margin:0 0 14px}input,select{font:inherit;border:1px solid #adb6bf;border-radius:8px;padding:10px;max-width:100%}input{flex:1;min-width:200px}.table-wrap{overflow:auto;max-height:75vh}table{width:100%;border-collapse:collapse;text-align:left}th,td{padding:12px;border-bottom:1px solid var(--line);vertical-align:top;min-width:110px}th{background:#f0f3f5;position:sticky;top:0;z-index:1}td:nth-child(2){min-width:280px;max-width:620px}summary{cursor:pointer;color:#075e90;padding-top:8px}details p{margin:8px 0;font-size:13px}.badge{display:inline-block;border-radius:8px;padding:5px 8px;font-size:13px;font-weight:600}.pass{background:#e2eddf;color:#285a22}.review{background:#fbe1df;color:#8a201a}.partial{background:#fff0cb;color:#795600}.superseded{background:#e9e9ee;color:#50505b}.gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:18px}figure{margin:0;border:1px solid var(--line);border-radius:10px;overflow:hidden;scroll-margin:15px}img{display:block;width:100%;height:230px;object-fit:contain;background:#202328}figcaption{padding:12px;overflow-wrap:anywhere}[hidden]{display:none!important}@media(max-width:600px){main{padding:10px}header,section{padding:14px}.metric{padding:14px}.gallery{grid-template-columns:1fr}}
</style><main><header><h1>@@TITLE@@</h1><p class="muted">Build @@BUILD@@ · Generated @@STAMP@@</p>@@DRAFT@@<p>Current evidence is reconciled against the historical tracker. Related fixture coverage, exact supplied case evidence, adapted behavior, and checks still requiring a person are labeled separately.</p><nav><a href="verification.xlsx" download>Workbook · original history + current sheets</a><a href="cases.csv" download>Cases CSV</a><a href="issues.csv" download>Issues CSV</a><a href="verification.json" download>JSON</a><a href="qa-delivery.zip" download>Download complete ZIP</a>@@SITE@@</nav></header>
<div class="metrics"><div class="card metric"><b>@@CASECOUNT@@</b>historical cases reconciled</div><div class="card metric"><b>@@ISSUECOUNT@@</b>historical issues retained</div><div class="card metric"><b>@@PASSCOUNT@@</b>browser checks passed</div><div class="card metric"><b>@@FAILCOUNT@@</b>browser checks failed</div><div class="card metric"><b>@@SKIPCOUNT@@</b>browser checks skipped</div><div class="card metric"><b>@@IMAGECOUNT@@</b>current local screenshots</div></div>
<section><h2>Changes under review</h2><ul>@@CHANGES@@</ul><h2>Evidence limits</h2><ul>@@LIMITS@@</ul></section>
<section id="cases"><h2>Current case verification</h2><div class="tools"><input id="case-search" type="search" aria-label="Search cases" placeholder="Search ID, title, acceptance or notes"><select id="case-filter" aria-label="Filter case evidence"><option value="">All evidence states</option value="pass">Passing related / supplied evidence</option value="partial">Partial / manual</option value="review">Needs review</option value="superseded">Superseded</option></select><span id="case-count" aria-live="polite"></span></div><div class="table-wrap"><table id="case-table"><thead><tr><th>Case</th><th>Behavior and details</th><th>Applicability</th><th>Current result</th><th>Screenshots</th></tr></thead><tbody>@@CASE_ROWS@@</tbody></table></div></section>
<section id="issues"><h2>Current issue reconciliation</h2><div class="tools"><input id="issue-search" type="search" aria-label="Search issues" placeholder="Search issue, severity or notes"><select id="issue-filter" aria-label="Filter issue evidence"><option value="">All evidence states</option value="pass">Explicit supplied verification</option value="partial">Retest / manual</option value="review">Needs review</option value="superseded">Superseded</option></select><span id="issue-count" aria-live="polite"></span></div><div class="table-wrap"><table id="issue-table"><thead><tr><th>Issue</th><th>Behavior</th><th>Historical state</th><th>Current disposition</th><th>Cases</th></tr></thead><tbody>@@ISSUE_ROWS@@</tbody></table></div></section>
<section><h2>Run evidence</h2><div class="table-wrap"><table><thead><tr><th>Run</th><th>Type</th><th>Build</th><th>Result</th><th>Pass</th><th>Fail</th><th>Skip</th><th>Notes</th></tr></thead><tbody>@@RUN_ROWS@@</tbody></table></div></section><section><h2>Current screenshot gallery</h2><p class="muted">Select an image for its original resolution. Representative screenshots do not independently prove every linked case.</p><div class="gallery">@@GALLERY@@</div></section></main>
<script>function bind(kind){const search=document.getElementById(kind+'-search'),filter=document.getElementById(kind+'-filter'),rows=[...document.querySelectorAll('#'+kind+'-table tbody tr')],count=document.getElementById(kind+'-count');function update(){let shown=0;const q=search.value.trim().toLocaleLowerCase();for(const row of rows){row.hidden=!(row.textContent.toLocaleLowerCase().includes(q)&&(!filter.value||row.dataset.filterStatus===filter.value));if(!row.hidden)shown++}count.textContent=shown+' of '+rows.length}search.addEventListener('input',update);filter.addEventListener('change',update);update()}bind('case');bind('issue');</script></html>'''
    for key, value in replacements.items(): template = template.replace("@@" + key + "@@", value)
    path.write_text(template, encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source-workbook", type=Path, required=True)
    parser.add_argument("--audit-file", "--tracker-json", dest="audit_file", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, default=Path("/private/tmp/connectlabs-qa-delivery"))
    parser.add_argument("--playwright-report", "--test-manifest", dest="browser_reports", action="append", default=[], metavar="LABEL=PATH")
    parser.add_argument("--live-report", action="append", default=[], metavar="LABEL=PATH")
    parser.add_argument("--soak-report", action="append", default=[], metavar="LABEL=PATH")
    parser.add_argument("--extra-report", action="append", default=[], metavar="LABEL=PATH")
    parser.add_argument("--status-manifest", type=Path)
    parser.add_argument("--screenshot-index", action="append", default=[], type=Path)
    parser.add_argument("--evidence-dir", action="append", default=[], type=Path)
    parser.add_argument("--max-screenshots", type=int, default=80)
    parser.add_argument("--build", default="")
    parser.add_argument("--title", default="Regression verification")
    parser.add_argument("--preview-url", default="")
    parser.add_argument("--unit-count", type=int)
    parser.add_argument("--unit-files", type=int)
    parser.add_argument("--unit-result", default="Not supplied")
    parser.add_argument("--sql-summary", default="Not supplied")
    parser.add_argument("--handler-summary", default="Not supplied")
    parser.add_argument("--change", action="append", default=[])
    parser.add_argument("--limit", action="append", default=[])
    parser.add_argument("--draft", action="store_true")
    args = parser.parse_args()
    if args.max_screenshots < 1: parser.error("--max-screenshots must be positive")
    output = args.output_dir.expanduser().resolve()
    source = args.source_workbook.expanduser().resolve()
    if source == output / "verification.xlsx": parser.error("Never overwrite the source workbook")
    output.mkdir(parents=True, exist_ok=True)
    audit = read_json(args.audit_file)
    plans = audit.get("audit", {}).get("case_matrix")
    historical_issues = audit.get("normalized", {}).get("issues")
    if not plans or historical_issues is None: parser.error("Audit JSON needs audit.case_matrix and normalized.issues")
    manifest = read_json(args.status_manifest) if args.status_manifest else {}
    merged, runs, extra_docs = {}, [], []
    for value in args.browser_reports:
        label, path = source_arg(value)
        doc = read_json(path)
        batch = list(browser_tests(doc))
        for test in batch:
            test["outcome"] = classify_test(test)
            test["run"] = label
            merged[(test["file"], test["project"], test["title"])] = test
        count = collections.Counter(t["outcome"] for t in batch)
        runs.append({"label": label, "kind": "Fixture browser report", "source": path.name, "build": args.build,
                     "result": "Recorded fixture results", "passed": count["passed"], "failed": count["failed"], "skipped": count["skipped"], "total": len(batch),
                     "duration_ms": doc.get("stats", {}).get("duration", ""), "notes": doc.get("note", "Later records override earlier matching test identities.")})
    tests = list(merged.values())
    for kind, values in [("Live provider evidence", args.live_report), ("Stability soak evidence", args.soak_report), ("Additional supplied evidence", args.extra_report)]:
        for value in values:
            label, path = source_arg(value)
            doc, run = parse_extra(label, path, kind)
            runs.append(run)
            extra_docs.append({"label": label, "kind": kind, "document": doc})
    for label, result in [("Unit tests", args.unit_result), ("Local SQL checks", args.sql_summary), ("Handler / email checks", args.handler_summary)]:
        runs.append({"label": label, "kind": "Supplied validation summary", "source": "CLI summary", "build": args.build, "result": result, "passed": args.unit_count if label == "Unit tests" and args.unit_result.lower() in PASS else "", "failed": "", "skipped": "", "total": args.unit_count if label == "Unit tests" and args.unit_count is not None else "", "duration_ms": "", "notes": f"{args.unit_files} unit files" if label == "Unit tests" and args.unit_files is not None else "Status supplied by report operator; no production database writes implied."})
    kiosk = [t for t in tests if t["file"].endswith("/kiosk-mode.spec.ts")]
    kiosk_ready = len(kiosk) >= 7 and all(t["outcome"] == "passed" for t in kiosk)
    cases = [current_case(case, tests, manifest.get("cases", {}), kiosk_ready, args.unit_result.lower() in PASS) for case in plans]
    issues = [current_issue(issue, cases, manifest.get("issues", {}).get(issue.get("Issue ID"), {})) for issue in historical_issues]
    images = copy_images(candidate_images(args, manifest, tests), output, cases, args.max_screenshots)
    counts = {
        "browser": dict(collections.Counter(t["outcome"] for t in tests)),
        "case_results": dict(collections.Counter(c["result"] for c in cases)),
        "applicability": dict(collections.Counter(c["applicability"] for c in cases)),
        "historical_issue_status": dict(collections.Counter(i["historical_status"] for i in issues)),
        "cases_with_current_screenshots": sum(bool(c["screenshots"]) for c in cases),
        "explicit_case_overrides": len(manifest.get("cases", {})),
        "kiosk_suite_ready": kiosk_ready,
    }
    metadata = {"title": args.title, "build": args.build, "preview_url": args.preview_url,
                "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "draft": args.draft,
                "source_workbook": source.name, "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
                "remote_historical_images_fetched": False,
                "note": "Local private delivery. Historical worksheet content and links are preserved; no report artifact should be published with the application."}
    document = {"metadata": metadata, "counts": counts, "cases": cases, "issues": issues, "runs": runs,
                "screenshots": images, "tests": [{k: v for k, v in t.items() if k != "attachments"} for t in tests],
                "additional_evidence": redact_credentials(extra_docs), "changes": manifest.get("changes", args.change or DRAFT_CHANGES),
                "limits": BASE_LIMITS + manifest.get("limits", []) + args.limit}
    original_names = write_workbook(source, output / "verification.xlsx", cases, issues, runs, images, metadata)
    document["metadata"]["preserved_original_sheets"] = original_names
    (output / "verification.json").write_text(json.dumps(document, indent=2, ensure_ascii=False), encoding="utf-8")
    write_csv(output / "cases.csv", ["TC ID", "Area", "Title", "Applicability", "Result", "Evidence type", "Related checks", "Historical result", "Issues", "Screenshots", "Notes", "Explicit evidence"], [[c["id"], c["area"], c["title"], c["applicability"], c["result"], c["evidence_type"], c["related_checks"], c["historical_result"], "; ".join(c["issues"]), "; ".join(c["screenshots"]), c["notes"], "; ".join(c["explicit_evidence"])] for c in cases])
    write_csv(output / "issues.csv", ["Issue ID", "Severity", "Title", "Historical state", "Historical result", "Current disposition", "Cases", "Notes"], [[i["id"], i["severity"], i["title"], i["historical_status"], i["historical_last_result"], i["result"], "; ".join(i["cases"]), i["notes"]] for i in issues])
    write_csv(output / "screenshots.csv", ["Image ID", "Title", "Case IDs", "Type", "File", "Relationship", "SHA256"], [[i["id"], i["title"], "; ".join(i["cases"]), i["kind"], i["path"], i["relationship"], i["sha256"]] for i in images])
    write_html(output / "index.html", document)
    bundle = ["index.html", "verification.xlsx", "verification.json", "cases.csv", "issues.csv", "screenshots.csv", *[i["path"] for i in images]]
    with zipfile.ZipFile(output / "qa-delivery.zip", "w", zipfile.ZIP_DEFLATED) as archive:
        for name in bundle: archive.write(output / name, name)
    print(json.dumps({"output_dir": str(output), "cases": len(cases), "issues": len(issues), "screenshots": len(images), "counts": counts, "original_sheets_preserved": original_names, "artifacts": ["index.html", "verification.xlsx", "qa-delivery.zip"]}, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, KeyError, zipfile.BadZipFile) as error:
        print(f"Report generation failed: {error}", file=sys.stderr)
        sys.exit(1)

import { describe, expect, it } from "vitest";
import fixture from "../../scripts/fixtures/matterport-equipment-dAEG5d4UhFo.json";
import {
  EQUIPMENT_IMPORT_MODEL,
  EQUIPMENT_SOURCE_TAG_IDS,
  equipmentImportValues,
  parseEquipmentExport,
  planEquipmentImport,
} from "./equipment-import";

// This fixture is the exact validated owner export, not invented equipment.
const scan = {
  id: "existing-scan",
  building_id: "existing-building",
  model_id: EQUIPMENT_IMPORT_MODEL,
};

describe("exact Matterport equipment import", () => {
  it("parses all 21 source records without altering names, descriptions or precision", () => {
    const parsed = parseEquipmentExport(fixture);
    expect(parsed.tags).toHaveLength(21);
    expect(parsed.tags.map((tag) => tag.id)).toEqual([
      ...EQUIPMENT_SOURCE_TAG_IDS,
    ]);
    expect(fixture.nativeTagCount).toBe(25);
    expect(fixture.ignoredTagIds).toHaveLength(4);
    expect(parsed.tags[0]).toMatchObject({
      label: fixture.tags[0].label,
      description: fixture.tags[0].description,
      anchorPosition: fixture.tags[0].anchorPosition,
      stemVector: fixture.tags[0].stemVector,
      stemVisible: true,
      enabled: true,
      color: fixture.tags[0].color,
    });
    expect(parsed.tags[0].source_metadata).toEqual(fixture.tags[0]);
    expect(parsed.tags[0].anchorPosition.x).toBe(-6.335898700294391);
    expect(
      (parsed.tags[0].source_metadata.rawExportRow as Record<string, string>)
        .anchorPosition,
    ).toBe(fixture.tags[0].rawExportRow.anchorPosition);
  });

  it("handles Matterport CSV model metadata, quoted fields and multiline descriptions", () => {
    const header = Object.keys(fixture.tags[0].rawExportRow);
    const cell = (text: string) => `"${text.replace(/"/g, '""')}"`;
    const csv = [
      "#modelSid:dAEG5d4UhFo",
      header.join(","),
      ...fixture.tags.map((tag: { rawExportRow: Record<string, string> }) =>
        header.map((key) => cell(tag.rawExportRow[key])).join(","),
      ),
      header
        .map((key) =>
          cell(
            key === "id"
              ? fixture.ignoredTagIds[0]
              : key === "label"
                ? "Core Lab L-1"
                : "",
          ),
        )
        .join(","),
    ].join("\r\n");
    const parsed = parseEquipmentExport(csv);
    expect(parsed.tags).toHaveLength(21);
    expect(parsed.ignoredTagIds).toEqual([fixture.ignoredTagIds[0]]);
    expect(parsed.tags[0].description).toBe(fixture.tags[0].description);
    expect(parsed.tags[0].source_metadata.rawExportRow).toEqual(
      fixture.tags[0].rawExportRow,
    );
  });

  it("rejects missing, duplicate, cross-model or invalid source data", () => {
    expect(() =>
      parseEquipmentExport({ ...fixture, modelId: "other-model" }),
    ).toThrow(/model/);
    expect(() =>
      parseEquipmentExport({ ...fixture, tags: fixture.tags.slice(1) }),
    ).toThrow(/all 21/);
    expect(() =>
      parseEquipmentExport({
        ...fixture,
        tags: [...fixture.tags, fixture.tags[0]],
      }),
    ).toThrow(/Duplicate/);
    const invalid = structuredClone(fixture);
    Object.assign(invalid.tags[0].anchorPosition, { x: null });
    expect(() => parseEquipmentExport(invalid)).toThrow(/anchor position/);
    invalid.tags[0].anchorPosition.x = Infinity;
    expect(() => parseEquipmentExport(invalid)).toThrow(/anchor position/);
    invalid.tags[0].anchorPosition = fixture.tags[0].anchorPosition;
    Object.assign(invalid.tags[0].stemVector, { y: "1" });
    expect(() => parseEquipmentExport(invalid)).toThrow(/stem vector/);
    expect(() => parseEquipmentExport(fixture.tags)).toThrow(/model/);
    expect(
      parseEquipmentExport(fixture.tags, { modelId: EQUIPMENT_IMPORT_MODEL })
        .tags,
    ).toHaveLength(21);
  });

  it("maps exact source identity and metadata into private equipment, without guessing rooms", () => {
    const parsed = parseEquipmentExport(fixture);
    const values = equipmentImportValues(parsed.tags[0], scan);
    expect(values).toMatchObject({
      scan_id: scan.id,
      building_id: scan.building_id,
      model_id: scan.model_id,
      matterport_tag_id: fixture.tags[0].id,
      name: fixture.tags[0].label,
      description: fixture.tags[0].description,
      position_x: fixture.tags[0].anchorPosition.x,
      position_y: fixture.tags[0].anchorPosition.y,
      position_z: fixture.tags[0].anchorPosition.z,
      stem_vector_x: fixture.tags[0].stemVector.x,
      stem_vector_y: fixture.tags[0].stemVector.y,
      stem_vector_z: fixture.tags[0].stemVector.z,
      review_status: "Pending",
      public_published: false,
      floor_id: null,
      space_id: null,
      source_metadata: fixture.tags[0],
    });
    expect(values).not.toHaveProperty("id");
    expect(values).not.toHaveProperty("status");
  });

  it("plans idempotently by model and original ID without overwriting owner edits", () => {
    const parsed = parseEquipmentExport(fixture);
    const first = planEquipmentImport(parsed, scan, []);
    expect(first.create).toHaveLength(21);
    expect(first.skip).toHaveLength(0);
    const existing = first.create.map((row, index) => ({
      ...row,
      id: `existing-${index}`,
      name: "Owner-edited title",
    }));
    const retry = planEquipmentImport(parsed, scan, existing);
    expect(retry.create).toHaveLength(0);
    expect(retry.skip).toHaveLength(21);
    expect(existing[0].name).toBe("Owner-edited title");
    const partial = planEquipmentImport(parsed, scan, existing.slice(0, 1));
    expect(partial.create).toHaveLength(20);
    expect(partial.skip[0].id).toBe(fixture.tags[0].id);
    expect(() =>
      planEquipmentImport(parsed, { ...scan, model_id: "different" }, []),
    ).toThrow(/different/);
  });
});

import type { Row } from "./types";

export const EQUIPMENT_IMPORT_MODEL = "dAEG5d4UhFo";

// Owner-identified equipment IDs. Room/area tags in the same export are excluded.
// Names, descriptions and positions always come from the export, never this list.
export const EQUIPMENT_SOURCE_TAG_IDS = [
  "qJA5FmV2MOX",
  "2OzywGw0chx",
  "6fH8iqyenKc",
  "adrEiI466gW",
  "ll10BlGjtoI",
  "mqxBCdbyGvK",
  "BijaiAoNZX9",
  "wOl4StvvIMs",
  "IeEaovnCO7e",
  "1rishngQceO",
  "a7ddF9nuNab",
  "BPKhgvhVUVH",
  "r8M5nNQU9i0",
  "5AEVRuBfyth",
  "qliCJVIp3gI",
  "MXUoERby6F5",
  "1xKKvW4nJ4g",
  "StssMA5tDO7",
  "2cQLWJtfsAu",
  "hW4dmOSnxxO",
  "uJlHnDs6Qap",
] as const;

type JsonObject = Record<string, unknown>;
export type EquipmentVector = { x: number; y: number; z: number };
export type EquipmentExportTag = {
  id: string;
  label: string;
  description: string;
  iconId: string;
  anchorPosition: EquipmentVector;
  stemVector: EquipmentVector;
  stemVisible: boolean;
  color: { r: number; g: number; b: number };
  keywords: string[];
  mediaUrl: string;
  attachments: unknown[];
  enabled: boolean;
  source_metadata: JsonObject;
};
export type EquipmentExport = {
  modelId: string;
  tags: EquipmentExportTag[];
  ignoredTagIds: string[];
  sourceFileName?: string;
  sourceSha256?: string;
};

function object(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function parseVector(
  value: unknown,
  field: string,
  id: string,
): EquipmentVector {
  if (
    !object(value) ||
    !["x", "y", "z"].every(
      (key) => typeof value[key] === "number" && Number.isFinite(value[key]),
    )
  )
    throw new Error(`Equipment ${id} has an invalid ${field}.`);
  return { x: value.x as number, y: value.y as number, z: value.z as number };
}

// RFC 4180 cells, including embedded line breaks and escaped quotation marks.
// The parser never trims description/label cells or rounds coordinate values.
function csvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === '"') {
      if (quoted && source[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (quoted || cell === "") quoted = !quoted;
      else
        throw new Error(
          "The equipment CSV contains an invalid quotation mark.",
        );
    } else if (char === "," && !quoted) {
      row.push(cell);
      cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && source[index + 1] === "\n") index++;
      row.push(cell);
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (quoted)
    throw new Error("The equipment CSV contains an unclosed quoted field.");
  row.push(cell);
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function csvExport(text: string): JsonObject {
  const rows = csvRows(text);
  const model = rows.shift()?.[0]?.match(/^#modelSid:(.+)$/)?.[1];
  if (!model)
    throw new Error(
      "The equipment CSV is missing its Matterport model reference.",
    );
  const header = rows.shift();
  if (
    !header ||
    ![
      "id",
      "label",
      "description",
      "anchorPosition",
      "stemVector",
      "stemVisible",
      "color",
      "enabled",
    ].every((field) => header.includes(field))
  )
    throw new Error("The equipment CSV is missing required tag fields.");
  const tags = rows.map((cells) => {
    if (cells.length !== header.length)
      throw new Error(
        "An equipment CSV row has an unexpected number of fields.",
      );
    const raw = Object.fromEntries(
      header.map((key, index) => [key, cells[index]]),
    );
    const tag: JsonObject = { ...raw, rawExportRow: raw };
    // Area tags are intentionally ignored. Their optional metadata need not
    // conform to the equipment schema, and must not prevent equipment import.
    if (!(EQUIPMENT_SOURCE_TAG_IDS as readonly string[]).includes(raw.id))
      return tag;
    for (const key of [
      "anchorPosition",
      "stemVector",
      "color",
      "keywords",
      "attachments",
    ]) {
      const value = raw[key] || "";
      try {
        tag[key] = value
          ? JSON.parse(value)
          : ["keywords", "attachments"].includes(key)
            ? []
            : null;
      } catch {
        throw new Error(
          `Equipment ${raw.id || "tag"} has invalid ${key} data.`,
        );
      }
    }
    for (const key of ["stemVisible", "enabled"]) {
      if (!["true", "false"].includes(raw[key]))
        throw new Error(
          `Equipment ${raw.id || "tag"} has an invalid ${key} flag.`,
        );
      tag[key] = raw[key] === "true";
    }
    return tag;
  });
  return { modelId: model, tags };
}

export function parseEquipmentExport(
  input: string | unknown,
  options: { modelId?: string; requireCompleteInventory?: boolean } = {},
): EquipmentExport {
  let value: unknown = input;
  if (typeof input === "string") {
    const text = input.replace(/^\uFEFF/, "").trimStart();
    if (text.startsWith("#modelSid:")) value = csvExport(input);
    else {
      try {
        value = JSON.parse(input);
      } catch {
        throw new Error(
          "Choose a valid Matterport equipment JSON or CSV export.",
        );
      }
    }
  }
  const envelope = object(value) ? value : {};
  const modelId = String(
    envelope.modelId ||
      envelope.model_id ||
      envelope.modelSid ||
      options.modelId ||
      "",
  );
  if (
    modelId !== EQUIPMENT_IMPORT_MODEL ||
    (options.modelId && options.modelId !== modelId)
  )
    throw new Error("The equipment export does not match model dAEG5d4UhFo.");
  const records = Array.isArray(value) ? value : envelope.tags || envelope.data;
  if (!Array.isArray(records))
    throw new Error("The equipment export does not contain a tag list.");
  const expected = new Set<string>(EQUIPMENT_SOURCE_TAG_IDS);
  const seen = new Set<string>();
  const ignoredTagIds: string[] = [];
  const tags: EquipmentExportTag[] = [];
  for (const source of records) {
    if (
      !object(source) ||
      typeof source.id !== "string" ||
      !source.id ||
      source.id !== source.id.trim()
    )
      throw new Error(
        "Every exported tag must have its original Matterport ID.",
      );
    if (seen.has(source.id))
      throw new Error(`Duplicate Matterport tag ID: ${source.id}.`);
    seen.add(source.id);
    if (!expected.has(source.id)) {
      ignoredTagIds.push(source.id);
      continue;
    }
    const id = source.id;
    if (typeof source.label !== "string" || !source.label.trim())
      throw new Error(`Equipment ${id} is missing its name.`);
    if (typeof source.description !== "string")
      throw new Error(`Equipment ${id} is missing its original description.`);
    if (
      typeof source.enabled !== "boolean" ||
      typeof source.stemVisible !== "boolean"
    )
      throw new Error(
        `Equipment ${id} is missing its original visibility flags.`,
      );
    const color = source.color;
    if (
      !object(color) ||
      !["r", "g", "b"].every(
        (key) =>
          typeof color[key] === "number" &&
          Number.isFinite(color[key]) &&
          Number(color[key]) >= 0 &&
          Number(color[key]) <= 1,
      )
    )
      throw new Error(`Equipment ${id} has an invalid color.`);
    if (
      !Array.isArray(source.keywords) ||
      !source.keywords.every((keyword) => typeof keyword === "string")
    )
      throw new Error(`Equipment ${id} has invalid keywords.`);
    if (!Array.isArray(source.attachments))
      throw new Error(`Equipment ${id} has invalid attachments.`);
    if (
      typeof source.iconId !== "string" ||
      typeof source.mediaUrl !== "string"
    )
      throw new Error(
        `Equipment ${id} is missing its original media metadata.`,
      );
    tags.push({
      id,
      label: source.label,
      description: source.description,
      iconId: source.iconId,
      anchorPosition: parseVector(source.anchorPosition, "anchor position", id),
      stemVector: parseVector(source.stemVector, "stem vector", id),
      stemVisible: source.stemVisible,
      enabled: source.enabled,
      color: {
        r: color.r as number,
        g: color.g as number,
        b: color.b as number,
      },
      keywords: source.keywords as string[],
      mediaUrl: source.mediaUrl,
      attachments: source.attachments,
      // Keep the untouched source values, including raw CSV numeric strings.
      source_metadata: { ...source },
    });
  }
  if (options.requireCompleteInventory !== false) {
    const missing = EQUIPMENT_SOURCE_TAG_IDS.filter((id) => !seen.has(id));
    if (missing.length || tags.length !== EQUIPMENT_SOURCE_TAG_IDS.length)
      throw new Error(
        `The export must contain all 21 identified equipment tags. Missing: ${missing.join(", ") || "none"}.`,
      );
  }
  return {
    modelId,
    tags,
    ignoredTagIds,
    ...(typeof envelope.sourceFileName === "string"
      ? { sourceFileName: envelope.sourceFileName }
      : {}),
    ...(typeof envelope.sourceSha256 === "string"
      ? { sourceSha256: envelope.sourceSha256 }
      : {}),
  };
}

export function equipmentImportValues(
  tag: EquipmentExportTag,
  scan: Row,
): Record<string, unknown> {
  if (scan.model_id !== EQUIPMENT_IMPORT_MODEL || !scan.id || !scan.building_id)
    throw new Error(
      "Select the existing dAEG5d4UhFo scan before importing equipment.",
    );
  return {
    building_id: scan.building_id,
    scan_id: scan.id,
    model_id: scan.model_id,
    floor_id: null,
    space_id: null,
    matterport_tag_id: tag.id,
    name: tag.label,
    description: tag.description,
    keywords: tag.keywords,
    position_x: tag.anchorPosition.x,
    position_y: tag.anchorPosition.y,
    position_z: tag.anchorPosition.z,
    stem_vector_x: tag.stemVector.x,
    stem_vector_y: tag.stemVector.y,
    stem_vector_z: tag.stemVector.z,
    visible: tag.enabled,
    media: tag.mediaUrl ? { url: tag.mediaUrl } : {},
    attachments: tag.attachments,
    source_metadata: tag.source_metadata,
    review_status: "Pending",
    public_published: false,
    private_notes: "",
  };
}

export function planEquipmentImport(
  exported: EquipmentExport,
  scan: Row,
  existing: readonly Row[],
) {
  if (exported.modelId !== scan.model_id)
    throw new Error("The export belongs to a different Matterport model.");
  const present = new Set(
    existing
      .filter(
        (item) =>
          item.building_id === scan.building_id &&
          (item.model_id === exported.modelId || item.scan_id === scan.id),
      )
      .map((item) => String(item.matterport_tag_id || "")),
  );
  const create = exported.tags
    .filter((tag) => !present.has(tag.id))
    .map((tag) => equipmentImportValues(tag, scan));
  const skip = exported.tags.filter((tag) => present.has(tag.id));
  return {
    modelId: exported.modelId,
    total: exported.tags.length,
    create,
    skip,
  };
}

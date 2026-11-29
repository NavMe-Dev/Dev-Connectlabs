import type { Row } from "./types";

export const masterTables = {
  space_categories: "Categories",
  space_types: "Space types",
  amenities: "Amenities",
  buildings: "Buildings",
  floors: "Floors",
  scans: "3D Spaces",
  scan_floors: "Scan floor links",
  spaces: "Spaces",
  desks: "Shared desks",
  companies: "Companies",
  occupancies: "Company assignments",
  equipment: "Equipment",
  markers: "3D markers",
  room_viewpoints: "360° viewpoints",
  blueprints: "Floorplans",
  room_polygons: "Floorplan mappings",
  building_experiences: "Building settings",
} as const;
export type MasterTable = keyof typeof masterTables;
export type MasterField = {
  name: string;
  type: string;
  required: boolean;
  nullable: boolean;
  default: string | null;
  editable: boolean;
  reference?: string | null;
};
export type MasterSchema = {
  version: number;
  tables: { name: MasterTable; fields: MasterField[] }[];
};
export const catalogTables: MasterTable[] = [
  "space_categories",
  "space_types",
  "amenities",
];
export const masterFieldLabels = {
  category_id: "Category",
  scan_id: "3D Space",
  space_id: "Room",
  floor_id: "Floor",
  company_id: "Company",
  blueprint_id: "Floorplan",
  is_active: "Active",
  sort_order: "Display order",
  original_url: "3D Tour URL",
  desk_number: "Desk number",
  availability_verified: "Availability confirmed",
  inventory_company_id: "Workbook company",
  inventory_member_label: "Workbook member",
  area_sf: "Area (sq ft)",
  public_branding: "Publish company logo",
  public_logo_url: "Public logo URL",
  office_number: "Space number",
} as const;
export const fieldLabel = (name: string) =>
  masterFieldLabels[name as keyof typeof masterFieldLabels] ||
  name.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
export function masterValues(
  fields: MasterField[],
  values: Record<string, unknown>,
  editing: boolean,
) {
  const result: Record<string, unknown> = {};
  for (const field of fields.filter((f) => f.editable)) {
    const raw = values[field.name];
    if (raw === undefined || raw === "") {
      if (field.required)
        throw new Error(`${fieldLabel(field.name)} is required.`);
      if (editing && field.nullable) result[field.name] = null;
      else if (editing && field.type === "text") result[field.name] = "";
      continue;
    }
    if (field.type === "boolean") result[field.name] = raw === true;
    else if (
      ["integer", "numeric", "double precision", "real", "bigint"].includes(
        field.type,
      )
    ) {
      const number = Number(raw);
      if (
        !Number.isFinite(number) ||
        (["integer", "bigint"].includes(field.type) &&
          !Number.isInteger(number))
      )
        throw new Error(`${fieldLabel(field.name)} must be a valid number.`);
      result[field.name] = number;
    } else if (["jsonb", "json", "ARRAY"].includes(field.type)) {
      let parsed;
      try {
        parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
      } catch {
        throw new Error(`${fieldLabel(field.name)} must contain valid JSON.`);
      }
      if (field.type === "ARRAY" && !Array.isArray(parsed))
        throw new Error(`${fieldLabel(field.name)} must be a JSON array.`);
      result[field.name] = parsed;
    } else {
      const value = String(raw).trim();
      if (field.required && !value)
        throw new Error(`${fieldLabel(field.name)} is required.`);
      result[field.name] = value;
    }
  }
  return result;
}
export async function saveMasterRecord(
  table: MasterTable,
  buildingId: string,
  values: Record<string, unknown>,
  id?: string,
) {
  const { client } = await import("./client");
  if (!Object.hasOwn(masterTables, table))
    throw new Error("Unknown record type.");
  const payload = {
    ...values,
    ...(table === "buildings" ? {} : { building_id: buildingId }),
  };
  let query = id
    ? client()
        .from(`spatial_${table}`)
        .update(payload)
        .eq("id", id)
        .eq(table === "buildings" ? "id" : "building_id", buildingId)
    : client().from(`spatial_${table}`).insert(payload);
  const { data, error } = await query.select().single();
  if (error) throw error;
  return data as Row;
}
export async function deleteMasterRecord(
  table: MasterTable,
  buildingId: string,
  id: string,
) {
  const { client } = await import("./client");
  if (!Object.hasOwn(masterTables, table))
    throw new Error("Unknown record type.");
  const { data, error } = await client()
    .from(`spatial_${table}`)
    .delete()
    .eq("id", id)
    .eq(table === "buildings" ? "id" : "building_id", buildingId)
    .select("id");
  if (error) throw error;
  if (!data?.length)
    throw new Error("Record unavailable or permission denied.");
}
export function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Invalid SQL number.");
    return String(value);
  }
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return "'" + text.replaceAll("'", "''") + "'";
}
export function exportDML(
  table: MasterTable,
  fields: MasterField[],
  rows: Row[],
) {
  if (!Object.hasOwn(masterTables, table))
    throw new Error("Unknown record type.");
  const quote = (name: string) => '"' + name.replaceAll('"', '""') + '"';
  const columns = fields.filter((f) =>
    rows.some((row) => row[f.name] !== undefined),
  );
  const literal = (value: unknown, field: MasterField) =>
    field.type === "ARRAY" && Array.isArray(value)
      ? value.length
        ? `ARRAY[${value.map(sqlLiteral).join(", ")}]::text[]`
        : "'{}'::text[]"
      : sqlLiteral(value) +
        (["json", "jsonb"].includes(field.type) && value !== null
          ? `::${field.type}`
          : "");
  return (
    `-- Owner-scoped ${masterTables[table]} snapshot. Review before importing.\nBEGIN;\nSET LOCAL standard_conforming_strings = on;\n` +
    rows
      .map(
        (row) =>
          `INSERT INTO public.${quote("spatial_" + table)} (${columns.map((f) => quote(f.name)).join(", ")}) VALUES (${columns.map((f) => literal(row[f.name], f)).join(", ")}) ON CONFLICT DO NOTHING;`,
      )
      .join("\n") +
    "\nCOMMIT;\n"
  );
}
export function downloadFile(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

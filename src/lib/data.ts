import { client } from "./client";
import { resolveOccupancy, businessDate } from "./occupancy";
import type { Entity, Row } from "./types";
export type Data = Record<
  | Entity
  | "scan_floors"
  | "room_viewpoints"
  | "blueprints"
  | "building_experiences"
  | "space_categories"
  | "space_types",
  Row[]
> & { _master_data_ready?: boolean; amenities?: Row[]; desks?: Row[] };
export const emptyData: Data = {
  buildings: [],
  floors: [],
  scans: [],
  spaces: [],
  companies: [],
  equipment: [],
  markers: [],
  occupancies: [],
  scan_floors: [],
  room_viewpoints: [],
  blueprints: [],
  building_experiences: [],
  space_categories: [],
  space_types: [],
};
export async function loadData(): Promise<Data> {
  const entries = await Promise.all(
    Object.keys(emptyData).map(async (key) => {
      const all: Row[] = [];
      for (let page = 0; ; page++) {
        const { data, error } = await client()
          .from(`spatial_${key}`)
          .select("*")
          .order("id")
          .range(page * 500, page * 500 + 499);
        // Equipment is introduced by an additive, review-only migration. Older
        // projects must keep loading until that migration is approved/applied.
        if (
          error &&
          ["equipment", "space_categories", "space_types"].includes(key) &&
          ["42P01", "PGRST205"].includes(String(error.code || ""))
        )
          return [key, []];
        if (error) throw error;
        all.push(...data);
        if (data.length < 500) break;
      }
      return [key, all];
    }),
  );
  const result = Object.fromEntries(entries) as Data;
  if (result.buildings.length) {
    const { data, error } = await client().rpc(
      "spatial_master_data_schema",
      {
        p_building_id: result.buildings[0].id,
      },
      { get: true },
    );
    if (error && !["PGRST202", "42883"].includes(String(error.code)))
      throw error;
    result._master_data_ready = data?.version === 1;
    if (result._master_data_ready) {
      const amenities: Row[] = [];
      for (let page = 0; ; page++) {
        const batch = await client()
          .from("spatial_amenities")
          .select("*")
          .order("id")
          .range(page * 500, page * 500 + 499);
        if (batch.error) throw batch.error;
        amenities.push(...batch.data);
        if (batch.data.length < 500) break;
      }
      result.amenities = amenities;
      if (
        data.tables?.some((table: { name: string }) => table.name === "desks")
      ) {
        const all: Row[] = [];
        for (let page = 0; ; page++) {
          const batch = await client()
            .from("spatial_desks")
            .select("*")
            .order("id")
            .range(page * 500, page * 500 + 499);
          if (batch.error) throw batch.error;
          all.push(...batch.data);
          if (batch.data.length < 500) break;
        }
        result.desks = all;
      }
    }
  }
  return result;
}
// Every account has one Superadmin role within its own private workspace.
// RLS, rather than this UI helper, enforces the account boundary.
export function canManageBuilding(
  data: Data,
  buildingId: string | undefined,
  userId: string,
) {
  return data.buildings.some(
    (building) => building.id === buildingId && building.owner_id === userId,
  );
}

export function occupancy(data: Data, spaceId: string, today = businessDate()) {
  return resolveOccupancy(
    { id: spaceId },
    data.occupancies,
    data.companies,
    today,
  ).active;
}
export function spaceStatus(data: Data, space: Row) {
  return resolveOccupancy(space, data.occupancies, data.companies).status;
}
export function spaceAssignment(
  data: Data,
  space: Row,
  today = businessDate(),
) {
  return resolveOccupancy(space, data.occupancies, data.companies, today)
    .assignment;
}

export class SpaceCategorySchemaError extends Error {
  constructor() {
    super(
      "Saving is unavailable because Category is required but cannot be stored yet. Your entries are kept in this form. Ask your workspace administrator to enable Category saving, then retry.",
    );
    this.name = "SpaceCategorySchemaError";
  }
}

export class SpaceTypeSchemaError extends Error {
  constructor() {
    super(
      "Space Type could not be saved because the database still allows only the old Space Types. Ask your workspace administrator to apply the approved inventory Space Type update, then retry. Your selected value is kept in this form.",
    );
    this.name = "SpaceTypeSchemaError";
  }
}

function missingSpaceCategory(error: { code?: string; message: string }) {
  return (
    ["42703", "PGRST204"].includes(String(error.code || "")) &&
    /category/i.test(error.message)
  );
}

// Check before uploads or related writes. Do not cache failures: after an
// approved migration, retrying the same form must recheck the schema.
export async function ensureSpaceCategoryAvailable() {
  const { error } = await client()
    .from("spatial_spaces")
    .select("category")
    .limit(0);
  if (!error) return;
  if (missingSpaceCategory(error)) throw new SpaceCategorySchemaError();
  throw error;
}
export async function save(
  entity: Entity,
  values: Record<string, unknown>,
  id?: string,
) {
  const query = id
    ? client().from(`spatial_${entity}`).update(values).eq("id", id)
    : client().from(`spatial_${entity}`).insert(values);
  const { data, error } = await query.select().single();
  if (error) {
    if (
      entity === "spaces" &&
      String(error.code) === "23514" &&
      /spatial_spaces_type_check/.test(
        `${error.message} ${error.details || ""}`,
      )
    )
      throw new SpaceTypeSchemaError();
    if (
      entity === "spaces" &&
      "category" in values &&
      missingSpaceCategory(error)
    )
      throw new SpaceCategorySchemaError();
    throw error;
  }
  return data as Row;
}
export async function remove(entity: Entity, id: string) {
  const { data, error } = await client()
    .from(`spatial_${entity}`)
    .delete()
    .eq("id", id)
    .select("id");
  if (error) throw error;
  if (!data.length) throw new Error("Record unavailable or permission denied.");
}
export async function uploadImage(file: File, buildingId: string) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  )
    throw new Error("Choose a JPEG, PNG, or WebP image smaller than 5 MB.");
  // Decode and re-encode rather than trusting the supplied MIME type. Strip metadata,
  // bound dimensions, and avoid storing unnecessarily large original images.
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("This file could not be decoded as an image.");
  }
  const canvas = document.createElement("canvas");
  const ratio = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
  canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    throw new Error("Image processing is unavailable in this browser.");
  }
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (value) =>
        value ? resolve(value) : reject(new Error("Image conversion failed.")),
      "image/webp",
      0.85,
    ),
  );
  if (blob.size > 5 * 1024 * 1024)
    throw new Error(
      "The processed image is too large. Choose a smaller image.",
    );
  const path = `${buildingId}/${crypto.randomUUID()}.webp`;
  const { error } = await client()
    .storage.from("spatial-images")
    .upload(path, blob, { contentType: blob.type, upsert: false });
  if (error) throw error;
  return path;
}

export { occupancyText } from "./occupancy";

export function roomLabel(space: Row) {
  return (
    String(space.name || "").trim() ||
    String(space.office_number || "").trim() ||
    "Space"
  );
}

export function spaceTypeLabel(value: unknown, fallback = "Space") {
  const type = String(value || "").trim();
  if (!type) return fallback;
  if (/^(ciuculation|ciruclation|circulation)$/i.test(type))
    return "Circulation";
  return type.toLowerCase() === "private office" ? "Private Office" : type;
}

export function spaceCompany(data: Data, space: Row) {
  const id = (space.workbook_metadata as Record<string, unknown> | undefined)
    ?.source_file
    ? space.inventory_company_id
    : spaceAssignment(data, space)?.company_id;
  return data.companies.find((c) => c.id === id);
}

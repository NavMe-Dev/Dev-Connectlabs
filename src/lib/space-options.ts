import { client } from "./client";
import type { Row } from "./types";

export type SpaceOptionKind = "category" | "type";

function table(kind: SpaceOptionKind) {
  return kind === "category"
    ? "spatial_space_categories"
    : "spatial_space_types";
}

export async function saveSpaceOption({
  kind,
  buildingId,
  categoryId,
  name,
  id,
}: {
  kind: SpaceOptionKind;
  buildingId: string;
  categoryId?: string;
  name: string;
  id?: string;
}) {
  const normalized = name.trim();
  if (!normalized || normalized.length > 80)
    throw new Error("Enter a name between 1 and 80 characters.");
  if (kind === "type" && !categoryId)
    throw new Error("Choose a Category before adding a Space Type.");
  const values = {
    building_id: buildingId,
    name: normalized,
    ...(kind === "type" ? { category_id: categoryId } : {}),
  };
  const query = id
    ? client().from(table(kind)).update(values).eq("id", id)
    : client().from(table(kind)).insert(values);
  const { data, error } = await query.select().single();
  if (error) {
    if (["42P01", "PGRST205"].includes(String(error.code || "")))
      throw new Error(
        "Category and Space Type management needs the pending Connect Labs space-options migration. The existing options remain available.",
      );
    if (["23505", "409"].includes(String(error.code || "")))
      throw new Error("An option with this name already exists.");
    throw error;
  }
  return data as Row;
}

export async function removeSpaceOption({
  kind,
  buildingId,
  categoryName,
  name,
  id,
  spaces,
}: {
  kind: SpaceOptionKind;
  buildingId: string;
  categoryName?: string;
  name: string;
  id: string;
  spaces: Row[];
}) {
  const used = spaces.some(
    (space) =>
      space.building_id === buildingId &&
      (kind === "category"
        ? space.category === name
        : space.category === categoryName && space.type === name),
  );
  if (kind === "category" && used)
    throw new Error(
      "Category is used by existing spaces and cannot be deleted.",
    );
  if (kind === "type" && !categoryName)
    throw new Error("Choose a Category before deleting a Space Type.");
  if (kind === "type" && used)
    throw new Error(
      "Space Type is used by existing spaces and cannot be deleted.",
    );

  const { data, error } = await client()
    .from(table(kind))
    .delete()
    .eq("id", id)
    .eq("building_id", buildingId)
    .select("id");
  if (error) {
    if (String(error.code || "") === "23503")
      throw new Error(
        "This option is used by existing spaces and cannot be deleted.",
      );
    throw error;
  }
  if (!data?.length)
    throw new Error("Option unavailable or permission denied.");
}

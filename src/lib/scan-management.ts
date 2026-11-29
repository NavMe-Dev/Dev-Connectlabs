import { client } from "./client";
import { parseScan } from "./matterport";
import type { Row } from "./types";

// An offered setup value, never used as a viewer record before the database save.
export const pearlPark = {
  name: "905 Pearl Park",
  url: "https://my.matterport.com/show/?m=msie3zFeryv",
};
export async function saveScan(input: {
  id?: string;
  buildingId: string;
  name: string;
  url: string;
  notes?: string;
  floorIds: string[];
}) {
  const parsed = parseScan(input.url);
  const findExisting = async () => {
    const { data, error } = await client()
      .from("spatial_scans")
      .select("*")
      .eq("building_id", input.buildingId)
      .eq("model_id", parsed.model_id)
      .limit(1);
    if (error) throw error;
    return data[0] as Row | undefined;
  };
  async function reuse(existing: Row) {
    // Reusing must never unlink floors or overwrite the owner's scan metadata.
    if (input.floorIds.length) {
      const { data, error } = await client()
        .from("spatial_scan_floors")
        .select("floor_id")
        .eq("scan_id", existing.id);
      if (error) throw error;
      const floorIds = [
        ...new Set([...data.map((f) => String(f.floor_id)), ...input.floorIds]),
      ];
      const { error: linkError } = await client().rpc("spatial_save_scan", {
        scan_id: existing.id,
        bid: input.buildingId,
        scan_name: existing.name,
        model: existing.model_id,
        url: existing.original_url,
        notes: existing.description || "",
        floor_ids: floorIds,
      });
      if (linkError) throw linkError;
    }
    return existing;
  }
  if (!input.id) {
    const existing = await findExisting();
    if (existing) return reuse(existing);
  }
  const { data: id, error } = await client().rpc("spatial_save_scan", {
    scan_id: input.id || null,
    bid: input.buildingId,
    scan_name: input.name || `3D Space ${parsed.model_id}`,
    model: parsed.model_id,
    url: parsed.original_url,
    notes: input.notes || "",
    floor_ids: input.floorIds,
  });
  if (error) {
    if (!input.id && error.code === "23505") {
      const existing = await findExisting();
      if (existing) return reuse(existing);
    }
    throw error;
  }
  return {
    id,
    building_id: input.buildingId,
    name: input.name || `3D Space ${parsed.model_id}`,
    description: input.notes || "",
    ...parsed,
  } as Row;
}
export function workspaceFailure(error: unknown) {
  const e = error as { code?: string; status?: number; name?: string };
  if (
    e?.status === 401 ||
    [
      "PGRST301",
      "PGRST302",
      "PGRST303",
      "session_not_found",
      "user_not_found",
      "refresh_token_not_found",
    ].includes(e?.code || "") ||
    e?.name === "AuthSessionMissingError"
  )
    return {
      kind: "auth",
      title: "Your sign-in could not be verified",
      hint: "Sign in again to load your private saved 3D Spaces.",
    };
  if (e?.status === 403 || e?.code === "42501")
    return {
      kind: "permission",
      title: "Workspace access denied",
      hint: "Your account cannot read these workspace records. Check account ownership and Supabase permissions.",
    };
  return {
    kind: "data",
    title: "Workspace could not be loaded",
    hint: "The request failed. Retry when the connection is available; this does not mean you have no saved 3D Spaces.",
  };
}

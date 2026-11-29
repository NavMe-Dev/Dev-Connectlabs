import { client, visitorClient } from "./client";
import { emptyData, type Data } from "./data";
import { applyPublicationPreview } from "./publication-preview";
import type { Row } from "./types";

export type ExperienceData = Data & { blueprints: Row[]; polygons: Row[] };
export const emptyExperience: ExperienceData = {
  ...emptyData,
  blueprints: [],
  polygons: [],
};
export type ExperienceFailure = "network" | "denied" | "data";
export class ExperienceLoadError extends Error {
  constructor(public readonly kind: ExperienceFailure) {
    super(
      kind === "network"
        ? "Check your connection and try again."
        : kind === "denied"
          ? "Anonymous access to published building data is not enabled."
          : "The published building data request failed.",
    );
  }
}
export async function loadExperience(
  preview = false,
  {
    signal,
    previousEquipment = [],
  }: {
    signal?: AbortSignal;
    previousEquipment?: Row[];
  } = {},
): Promise<ExperienceData> {
  try {
    const source = preview ? client() : visitorClient();
    const publication = source.rpc("spatial_public_experience", { preview });
    const equipmentQuery = source
      .from("spatial_equipment")
      .select(
        "id,building_id,floor_id,scan_id,model_id,space_id,matterport_tag_id,name,description,keywords,position_x,position_y,position_z,matterport_room_id,manufacturer,equipment_model,review_status,public_published,viewpoint_sweep_id,viewpoint_model_id,viewpoint_rotation_x,viewpoint_rotation_y",
      )
      .order("name");
    // Neither read depends on the other. Start both before waiting so each
    // refresh pays one network round trip while retaining the same RLS/client.
    const [{ data, error }, equipmentResult] = await Promise.all([
      signal ? publication.abortSignal(signal) : publication,
      signal ? equipmentQuery.abortSignal(signal) : equipmentQuery,
    ]);
    if (error) {
      const detail = `${error.code || ""} ${error.message || ""}`;
      if (signal?.aborted) throw new ExperienceLoadError("network");
      console.error("Public experience RPC failed", {
        code: error.code,
        message: error.message,
      });
      throw new ExperienceLoadError(
        /fetch|network|timeout|offline/i.test(detail)
          ? "network"
          : /42501|PGRST301|permission denied|not authorized|unauthorized|forbidden/i.test(
                detail,
              )
            ? "denied"
            : "data",
      );
    }
    if (!data || typeof data !== "object")
      throw new ExperienceLoadError("data");
    const equipment = equipmentResult.error
      ? ["42P01", "PGRST205"].includes(String(equipmentResult.error.code || ""))
        ? []
        : (() => {
            if (!signal?.aborted)
              console.error("Public equipment request failed", {
                code: equipmentResult.error.code,
                message: equipmentResult.error.message,
              });
            const status = equipmentResult.status;
            const temporary = status === 0 || status === 429 || status >= 500;
            return temporary && !preview ? previousEquipment : [];
          })()
      : equipmentResult.data || [];
    const experience = {
      ...emptyExperience,
      ...data,
      equipment,
      companies: [],
      occupancies: [],
    } as ExperienceData;
    // The anonymous RPC returns only published rows and intentionally omits
    // internal publication columns. Restore that known projection fact for
    // shared navigation guards; never infer it for administrator previews.
    if (!preview)
      for (const key of ["buildings", "floors", "spaces"] as const)
        experience[key] = experience[key].map((row) => ({
          ...row,
          public_published: row.public_published ?? true,
        }));
    return preview ? applyPublicationPreview(experience) : experience;
  } catch (error) {
    if (error instanceof ExperienceLoadError) throw error;
    throw new ExperienceLoadError(
      error instanceof TypeError ||
        /fetch|network|timeout|offline/i.test(String(error))
        ? "network"
        : "data",
    );
  }
}
export function safeLink(value: unknown) {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}
export async function approvedImage(
  path: string,
  preview = false,
): Promise<string> {
  const url = safeLink(path);
  if (url) return url;
  const { data, error } = await (preview ? client() : visitorClient()).storage
    .from("spatial-images")
    .createSignedUrl(path, 300);
  if (error) throw error;
  return data.signedUrl;
}
export async function approvedBuildingModel(
  path: string,
  preview = false,
): Promise<string> {
  const { data, error } = await (preview ? client() : visitorClient()).storage
    .from("spatial-models")
    .createSignedUrl(path, 300);
  if (error) throw error;
  return data.signedUrl;
}

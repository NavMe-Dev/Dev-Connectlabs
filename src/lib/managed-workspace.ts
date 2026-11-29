import { client } from "./client";

export const managedSections = [
  "spaces",
  "companies",
  "equipment",
  "enquiries",
] as const;
export type ManagedSection = (typeof managedSections)[number];
export type ManagedPermission = "none" | "view" | "manage";
export type ManagedPermissions = Record<
  ManagedSection | "analytics",
  ManagedPermission
>;
export type ManagedRecord = {
  id: string;
  building_id: string;
  [key: string]: unknown;
};
export type ManagedSectionData = {
  section: ManagedSection;
  access: "view" | "manage";
  buildings: { id: string; name: string }[];
  records: ManagedRecord[];
  configured: boolean;
};

export const managedSectionLabels: Record<ManagedSection, string> = {
  spaces: "Spaces",
  companies: "Companies",
  equipment: "Equipment",
  enquiries: "Enquiries",
};

export function isManagedSection(
  value: string | null,
): value is ManagedSection {
  return managedSections.some((section) => section === value);
}

export async function loadManagedSection(
  section: ManagedSection,
): Promise<ManagedSectionData> {
  const { data, error } = await client().rpc(
    "spatial_user_section",
    { p_section: section },
    { get: true },
  );
  if (error) throw error;
  if (
    !data ||
    data.section !== section ||
    !["view", "manage"].includes(data.access) ||
    typeof data.configured !== "boolean" ||
    !Array.isArray(data.buildings) ||
    !Array.isArray(data.records) ||
    data.buildings.some(
      (row: { id?: unknown; name?: unknown }) =>
        !row || typeof row.id !== "string" || typeof row.name !== "string",
    ) ||
    data.records.some(
      (row: ManagedRecord) =>
        !row ||
        typeof row.id !== "string" ||
        typeof row.building_id !== "string",
    )
  )
    throw new Error("Your section access could not be verified. Please retry.");
  return data as ManagedSectionData;
}

export async function saveManagedRecord(
  section: ManagedSection,
  record: ManagedRecord,
  values: Record<string, unknown>,
): Promise<void> {
  const { error } = await client().rpc("spatial_save_section_record", {
    p_section: section,
    p_building_id: record.building_id,
    p_record_id: record.id,
    p_values: values,
  });
  if (error) throw error;
}

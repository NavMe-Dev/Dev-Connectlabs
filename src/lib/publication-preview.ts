import { spaceAssignment, spaceStatus, type Data } from "./data";
import type { ExperienceData } from "./experience";

const previewKey = "connectlabs-publication-preview";

type PreviewFields = {
  expiresAt: number;
  buildings: Record<string, { image: string | undefined }>;
  floors: Record<string, { image: string | undefined }>;
  spaces: Record<
    string,
    {
      description: string | undefined;
      photos: unknown[];
      published_status: string | undefined;
      published_company: string | undefined;
      published_company_description: string | undefined;
    }
  >;
};

export function savePublicationPreview(data: Data, userId: string) {
  const buildingIds = new Set(
    data.buildings
      .filter((building) => building.owner_id === userId)
      .map((building) => building.id),
  );
  const snapshot: PreviewFields = {
    expiresAt: Date.now() + 10 * 60_000,
    buildings: {},
    floors: {},
    spaces: {},
  };
  for (const building of data.buildings)
    if (buildingIds.has(building.id))
      snapshot.buildings[building.id] = {
        image: building.public_images
          ? String(building.image || "") || undefined
          : undefined,
      };
  for (const floor of data.floors)
    if (buildingIds.has(String(floor.building_id)))
      snapshot.floors[floor.id] = {
        image: floor.public_images
          ? String(floor.image || "") || undefined
          : undefined,
      };
  for (const room of data.spaces) {
    if (!buildingIds.has(String(room.building_id)) || room.archived_at)
      continue;
    const assignment = spaceAssignment(data, room);
    const company = data.companies.find(
      (candidate) => candidate.id === assignment?.company_id,
    );
    snapshot.spaces[room.id] = {
      description: room.public_description ? room.description : undefined,
      photos:
        room.public_images && Array.isArray(room.photos) ? room.photos : [],
      published_status: room.public_occupancy
        ? spaceStatus(data, room)
        : undefined,
      published_company:
        room.public_company && company?.public_published
          ? String(company.public_display_name || "") || undefined
          : undefined,
      published_company_description:
        room.public_company &&
        company?.public_published &&
        company.public_description
          ? String(company.description || "") || undefined
          : undefined,
    };
  }
  sessionStorage.setItem(previewKey, JSON.stringify(snapshot));
}

export function applyPublicationPreview(data: ExperienceData) {
  try {
    const raw = sessionStorage.getItem(previewKey);
    if (!raw) return data;
    const snapshot = JSON.parse(raw) as PreviewFields;
    if (!snapshot.expiresAt || snapshot.expiresAt < Date.now()) {
      sessionStorage.removeItem(previewKey);
      return data;
    }
    return {
      ...data,
      buildings: data.buildings.map((row) => ({
        ...row,
        ...(snapshot.buildings[row.id] || {}),
      })),
      floors: data.floors.map((row) => ({
        ...row,
        ...(snapshot.floors[row.id] || {}),
      })),
      spaces: data.spaces.map((row) => ({
        ...row,
        ...(snapshot.spaces[row.id] || {}),
      })),
    };
  } catch {
    sessionStorage.removeItem(previewKey);
    return data;
  }
}

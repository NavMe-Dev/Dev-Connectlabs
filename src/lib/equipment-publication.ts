import type { Data } from "./data";
import type { Row } from "./types";

// Mirrors spatial_private.equipment_is_public, including relationship checks.
// RLS remains authoritative; this helper only explains status in the Admin UI.
export function equipmentPublicationBlocker(data: Data, item: Row): string {
  if (item.review_status !== "Approved")
    return "Equipment must be approved before publishing.";
  if (item.visible !== true) return "Equipment visibility is disabled.";
  const building = data.buildings.find((row) => row.id === item.building_id);
  if (building?.public_published !== true)
    return "The building is not published.";
  const floor = data.floors.find(
    (row) => row.id === item.floor_id && row.building_id === item.building_id,
  );
  if (floor?.public_published !== true) return "The floor is not published.";
  const scan = data.scans.find(
    (row) =>
      row.id === item.scan_id &&
      row.building_id === item.building_id &&
      row.model_id === item.model_id,
  );
  if (
    !scan ||
    !data.scan_floors.some(
      (row) =>
        row.scan_id === scan.id &&
        row.floor_id === floor.id &&
        row.building_id === item.building_id,
    )
  )
    return "The equipment model and floor association must match a saved scan.";
  if (item.space_id != null) {
    const room = data.spaces.find(
      (row) =>
        row.id === item.space_id &&
        row.building_id === item.building_id &&
        row.floor_id === floor.id,
    );
    if (!room || room.archived_at != null || room.public_published !== true)
      return "The associated space is archived, unavailable or unpublished.";
  }
  return "";
}

export function equipmentIsPublic(data: Data, item: Row) {
  return (
    item.public_published === true && !equipmentPublicationBlocker(data, item)
  );
}

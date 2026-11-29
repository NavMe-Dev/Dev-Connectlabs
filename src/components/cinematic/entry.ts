import type { Data } from "../../lib/data";

// Approved frontend presentation configuration. Geography/exterior assets are
// specific to 905 Pearl Park, so neither a model ID nor an editable name grants
// eligibility. The scan always comes from the existing public response.
export const PEARL_BUILDING_ID = "4db5f210-a003-4408-abfd-dfbf3beb94ad";
export const ARRIVAL_BUILDINGS: Readonly<
  Record<string, { floorNumber: number }>
> = {
  [PEARL_BUILDING_ID]: { floorNumber: 7 },
};

export function publishedArrivalEntry(
  data: Pick<Data, "buildings" | "floors" | "scans" | "scan_floors">,
  buildingId: string,
  preview = false,
  selectedFloorId?: string,
  selectedScanId?: string,
) {
  const configuration = ARRIVAL_BUILDINGS[buildingId];
  if (
    preview ||
    !configuration ||
    !data.buildings.some((building) => building.id === buildingId)
  )
    return undefined;
  const floor = data.floors.find(
    (item) =>
      item.building_id === buildingId &&
      (selectedFloorId
        ? item.id === selectedFloorId
        : item.floor_number === configuration.floorNumber),
  );
  if (!floor) return undefined;
  // Match PublicExperience's normal scan selection order for this floor.
  const scan = data.scans.find(
    (item) =>
      item.building_id === buildingId &&
      (!selectedScanId || item.id === selectedScanId) &&
      data.scan_floors.some(
        (link) => link.scan_id === item.id && link.floor_id === floor.id,
      ),
  );
  if (!scan?.model_id) return undefined;
  return { buildingId, floorId: floor.id, scanId: scan.id };
}

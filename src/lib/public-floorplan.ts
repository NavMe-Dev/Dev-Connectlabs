type FloorLink = { scan_id?: string; floor_id?: string | null };

// Prefer this floor's published drawing. A legacy drawing without a floor can
// only be used when its scan belongs to exactly this one floor.
export function publicFloorplanForFloor<Plan extends FloorLink>(
  blueprints: readonly Plan[],
  scanFloors: readonly FloorLink[],
  scanId: string | undefined,
  floorId: string | undefined,
) {
  if (!scanId || !floorId) return undefined;
  const plans = blueprints.filter((plan) => plan.scan_id === scanId);
  const exact = plans.find((plan) => plan.floor_id === floorId);
  if (exact) return exact;
  const linkedFloors = new Set(
    scanFloors
      .filter((link) => link.scan_id === scanId && link.floor_id)
      .map((link) => link.floor_id),
  );
  return linkedFloors.size === 1 && linkedFloors.has(floorId)
    ? plans.find((plan) => !plan.floor_id)
    : undefined;
}

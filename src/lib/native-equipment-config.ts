// Reviewed native Matterport tag IDs, grouped by the exact model ID.
// Use this only when the source tags have no equipment keyword and no existing
// approved equipment association. Never add room-occupancy marker IDs here.
// This configuration does not create records or modify the source tags.
export const nativeEquipmentTagIdsByModel: Readonly<
  Record<string, readonly string[]>
> = {};

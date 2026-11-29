type RecordRow = Record<string, unknown>;

export function canonicalStatus(
  space: RecordRow,
  occupancies: RecordRow[],
  today = new Date().toISOString().slice(0, 10),
) {
  const history = occupancies.filter((entry) => entry.space_id === space.id);
  const live = history.filter((entry) => !entry.ended_at);
  if (
    live.some(
      (entry) =>
        String(entry.starts_on) <= today &&
        (!entry.ends_on || String(entry.ends_on) > today),
    )
  )
    return "Occupied" as const;
  if (live.some((entry) => String(entry.starts_on) > today))
    return "Reserved" as const;
  if (history.length) return "Available" as const;
  if (space.status === "Available") return "Available" as const;
  if (
    !history.length &&
    (space.status === "Occupied" || space.status === "Reserved")
  )
    return space.status;
  return "Reserved" as const;
}

export function inAssistantScanScope(
  space: RecordRow,
  buildingId: string,
  floorIds: string[],
) {
  return (
    space.building_id === buildingId &&
    !space.archived_at &&
    (!space.floor_id || floorIds.includes(String(space.floor_id)))
  );
}

export function summarizeRooms(rooms: { status: string }[]) {
  return {
    total: rooms.length,
    occupied: rooms.filter((room) => room.status === "Occupied").length,
    available: rooms.filter((room) => room.status === "Available").length,
    reserved: rooms.filter((room) => room.status === "Reserved").length,
  };
}

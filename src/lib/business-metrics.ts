import { businessDate, publishedOccupancyStatus } from "./occupancy";
import type { Row } from "./types";

/** These are inventory measures, not rentable-area or financial occupancy. */
export type RecordedAreaMetrics = {
  occupiedSf: number;
  availableSf: number;
  reservedSf: number;
  classifiedSf: number;
  knownAreaSpaces: number;
  missingAreaSpaces: number;
  unknownStatusSpaces: number;
  occupiedShare: number | null;
};

type AreaSpace = { status: string; area_sf: number | null };

/** Match the analytics SQL without assigning unsupported legacy states to Reserved. */
export function analyticsSpaceStatus(
  space: Row,
  assignments: readonly Row[],
  today = businessDate(),
) {
  if ("published_status" in space)
    return publishedOccupancyStatus(space.published_status);
  if (space.status === "Common" || space.occupancy_source === "inventory")
    return publishedOccupancyStatus(space.status);
  const history = assignments.filter(
    (assignment) => assignment.space_id === space.id,
  );
  const live = history.filter((assignment) => !assignment.ended_at);
  if (
    live.some(
      (assignment) =>
        String(assignment.starts_on) <= today &&
        (!assignment.ends_on || String(assignment.ends_on) > today),
    )
  )
    return "Occupied";
  if (live.some((assignment) => String(assignment.starts_on) > today))
    return "Reserved";
  if (history.length > 0) return "Available";
  return publishedOccupancyStatus(space.status);
}

/** An empty denominator is unavailable, rather than a measured zero percent. */
export function occupiedSpaceShare(occupied: number, classified: number) {
  return classified > 0 ? (occupied / classified) * 100 : null;
}

/**
 * Recorded room areas have no verified rentable-area measurement basis.
 * Keep their totals useful, but withhold a portfolio share whenever a current,
 * non-common space has unknown status or missing area. Excluding those spaces
 * would otherwise produce a deceptively precise percentage for a subset.
 */
export function recordedAreaMetrics(
  spaces: readonly AreaSpace[],
): RecordedAreaMetrics {
  const result: RecordedAreaMetrics = {
    occupiedSf: 0,
    availableSf: 0,
    reservedSf: 0,
    classifiedSf: 0,
    knownAreaSpaces: 0,
    missingAreaSpaces: 0,
    unknownStatusSpaces: 0,
    occupiedShare: null,
  };
  for (const space of spaces) {
    if (space.status === "Common") continue;
    if (!["Occupied", "Available", "Reserved"].includes(space.status)) {
      result.unknownStatusSpaces++;
      continue;
    }
    if (
      space.area_sf === null ||
      !Number.isFinite(space.area_sf) ||
      space.area_sf <= 0
    ) {
      result.missingAreaSpaces++;
      continue;
    }
    result.knownAreaSpaces++;
    if (space.status === "Occupied") result.occupiedSf += space.area_sf;
    else if (space.status === "Available") result.availableSf += space.area_sf;
    else result.reservedSf += space.area_sf;
  }
  result.classifiedSf =
    result.occupiedSf + result.availableSf + result.reservedSf;
  if (result.missingAreaSpaces === 0 && result.unknownStatusSpaces === 0)
    result.occupiedShare = occupiedSpaceShare(
      result.occupiedSf,
      result.classifiedSf,
    );
  return result;
}

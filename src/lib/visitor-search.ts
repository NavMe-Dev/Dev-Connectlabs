import { publishedOccupancyStatus } from "./occupancy";
import { AMENITIES_FILTER, discoveryCategory } from "./space-discovery";
import type { Row } from "./types";

export const visitorSpaceTypes = [
  "all",
  "labs",
  "equipment",
  "offices",
  "shared",
  "amenities",
] as const;

export const visitorSearchStatuses = [
  "all",
  "Available",
  "Occupied",
  "Reserved",
] as const;

export type VisitorSpaceType = (typeof visitorSpaceTypes)[number] | "support";
export type VisitorSearchStatus =
  (typeof visitorSearchStatuses)[number] | "Common" | "Unknown";
export type VisitorSearchSelection = {
  type: VisitorSpaceType;
  status: VisitorSearchStatus;
  types?: readonly VisitorSpaceType[];
  statuses?: readonly VisitorSearchStatus[];
};

export const allVisitorSpaces: VisitorSearchSelection = {
  type: "all",
  status: "all",
};

export function selectedVisitorTypes(selection: VisitorSearchSelection) {
  return selection.types ?? (selection.type === "all" ? [] : [selection.type]);
}

export function selectedVisitorStatuses(selection: VisitorSearchSelection) {
  return (
    selection.statuses ?? (selection.status === "all" ? [] : [selection.status])
  );
}

export function withVisitorTypes(
  selection: VisitorSearchSelection,
  types: readonly VisitorSpaceType[],
): VisitorSearchSelection {
  return {
    ...selection,
    type: types[0] ?? "all",
    types: types.length > 1 ? [...types] : undefined,
  };
}

export function withVisitorStatuses(
  selection: VisitorSearchSelection,
  statuses: readonly VisitorSearchStatus[],
): VisitorSearchSelection {
  return {
    ...selection,
    status: statuses[0] ?? "all",
    statuses: statuses.length > 1 ? [...statuses] : undefined,
  };
}

const visitorTypeByCategory = new Map<string, VisitorSpaceType>([
  ["Lab", "labs"],
  ["Equipment", "equipment"],
  ["Equipment rooms", "equipment"],
  ["Office", "offices"],
  ["Shared Work Space", "shared"],
  [AMENITIES_FILTER, "amenities"],
]);

function visitorSpaceType(space: Row) {
  if (discoveryCategory(space) === "Support / Circulation")
    return /^(?:private\s+)?office$/i.test(String(space.type || ""))
      ? "offices"
      : "support";
  return visitorTypeByCategory.get(discoveryCategory(space));
}

export function distinctVisitorSpaces(spaces: Row[]) {
  return [...new Map(spaces.map((space) => [space.id, space])).values()];
}

export function filterVisitorSpaces(
  spaces: Row[],
  selection: VisitorSearchSelection,
) {
  const types = selectedVisitorTypes(selection);
  const statuses = selectedVisitorStatuses(selection);
  return spaces.filter((space) => {
    const type = visitorSpaceType(space);
    return (
      (!types.length || (type !== undefined && types.includes(type))) &&
      ((types.length === 1 && types[0] === "amenities") ||
        !statuses.length ||
        statuses.includes(publishedOccupancyStatus(space.published_status)))
    );
  });
}

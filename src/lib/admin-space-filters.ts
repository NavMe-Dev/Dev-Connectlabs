import type { Data } from "./data";
import { occupancyStatusLabel } from "./occupancy";
import { ALL_CATEGORIES, spaceCategoryOptions } from "./space-categories";
import { AMENITIES_FILTER, discoveryCategory } from "./space-discovery";
import type { Row } from "./types";

export const adminSpaceStatusOptions = [
  "All",
  "Available",
  "Occupied",
  "Reserved",
  "Common",
] as const;

const categoryLabels = new Map<string, string>([
  [ALL_CATEGORIES, "All spaces"],
  ["Lab", "Labs"],
  ["Equipment", "Equipment spaces"],
  ["Office", "Offices"],
  ["Shared Work Space", "Shared spaces"],
  [AMENITIES_FILTER, "Amenities"],
]);

export function adminSpaceCategory(space: Row) {
  const category = discoveryCategory(space);
  if (category === "Equipment rooms") return "Equipment";
  if (category === "Support / Circulation") return "Support / circulation";
  return category;
}

export function adminSpaceCategoryOptions(
  spaces: Row[],
  data: Data,
  buildingId: string | undefined,
) {
  const configuredCategories = data.space_categories
    .filter((option) => option.building_id === buildingId)
    .map((option) => String(option.name || ""));
  return [
    ...new Set([
      ...categoryLabels.keys(),
      ...spaceCategoryOptions(
        spaces,
        configuredCategories,
        data._master_data_ready,
      ).map((name) => adminSpaceCategory({ id: "", category: name })),
    ]),
  ];
}

export function adminSpaceCategoryLabel(value: string) {
  return categoryLabels.get(value) || value;
}

export function adminSpaceStatusLabel(value: string) {
  return value === "All" ? "All statuses" : occupancyStatusLabel(value);
}

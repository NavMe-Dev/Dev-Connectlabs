import {
  spaceCategory,
  filterDiscoverableSpaces,
  ALL_CATEGORIES,
} from "./space-categories";
import type { Row } from "./types";
export const AMENITIES_FILTER = "__amenities__";
export const DISCOVERY_CATEGORIES = [
  "Lab",
  "Equipment",
  "Office",
  AMENITIES_FILTER,
  "Shared Work Space",
] as const;
export function discoveryCategoryLabel(category: string) {
  if (/^support\s*\/\s*circulation$/i.test(category)) return "Circulation";
  return category === AMENITIES_FILTER
    ? "Amenities"
    : category === ALL_CATEGORIES
      ? "All"
      : {
          Lab: "Labs",
          Office: "Offices",
          "Shared Work Space": "Shared Spaces",
        }[category] || category;
}
export function discoveryCategory(space: Row) {
  const category = spaceCategory(space) || "";
  if (/^(common|amenities)$/i.test(category)) return AMENITIES_FILTER;
  if (/^support\s*\/\s*circulation$/i.test(category))
    return "Support / Circulation";
  if (/^shared work\s?space$/i.test(category)) return "Shared Work Space";
  return category;
}
export function isAmenity(space: Row) {
  return discoveryCategory(space) === AMENITIES_FILTER;
}
export function discoveryCategories(_spaces: Row[]) {
  return [...DISCOVERY_CATEGORIES];
}
export function filterSpaceDiscovery(
  spaces: Row[],
  options: Parameters<typeof filterDiscoverableSpaces>[1],
) {
  return filterDiscoverableSpaces(
    spaces.filter(
      (space) =>
        options.category === ALL_CATEGORIES ||
        discoveryCategory(space) === options.category,
    ),
    { ...options, category: ALL_CATEGORIES },
  );
}

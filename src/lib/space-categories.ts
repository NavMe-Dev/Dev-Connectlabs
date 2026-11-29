import type { Row } from "./types";
import { t } from "../i18n";

export const SPACE_CATEGORIES = [
  "Lab",
  "Office",
  "Common",
  "Support / circulation",
] as const;
// Exact Category → Space Type values supplied from Pearl L7, All Spaces.
export const SPACE_TYPES_BY_CATEGORY: Readonly<
  Record<string, readonly string[]>
> = {
  Lab: [
    "Core Lab",
    "Small Lab",
    "Medium Lab",
    "Flex Lab",
    "Shared Support Lab",
    "Large Lab",
    "Glass Wash / AutoClave",
    "Equipment",
  ],
  Office: ["Office"],
  Common: ["Lobby / Management", "Conference", "Cafe", "Wellness", "Phone"],
  "Support / circulation": [
    "Women",
    "Men",
    "AV / IT",
    "Electrical",
    "Elevator Lobby",
    "Corridor",
    "Mail",
    "Gas",
    "Shared Work Space",
    "Copy",
    "IT",
    "Collaboration",
    "Closet",
    "Office",
  ],
};

export function spaceTypesForCategory(category: string): readonly string[] {
  return Object.hasOwn(SPACE_TYPES_BY_CATEGORY, category)
    ? SPACE_TYPES_BY_CATEGORY[category]
    : [];
}

export type SpaceCategory = string;
export type SpaceCategoryFilter = "All Categories" | SpaceCategory;
export const ALL_CATEGORIES: SpaceCategoryFilter = "All Categories";

export function requireSpaceCategory(value: unknown): SpaceCategory {
  const category = typeof value === "string" ? value.trim() : "";
  if (!category || category === ALL_CATEGORIES || category.length > 80)
    throw new Error("Choose a Category for this space.");
  return category;
}

export function spaceCategoryOptions(
  spaces: Row[],
  configuredCategories: string[] = [],
  managed = false,
) {
  return [
    ...new Set([
      ...(managed ? [] : SPACE_CATEGORIES),
      ...configuredCategories.filter(Boolean),
      ...spaces
        .map(spaceCategory)
        .filter((category): category is string => !!category),
    ]),
  ];
}

export function spaceCategoryCounts(
  spaces: Row[],
  configuredCategories: string[] = [],
  managed = false,
) {
  const categories = spaceCategoryOptions(
    spaces,
    configuredCategories,
    managed,
  );
  const counts = Object.fromEntries(
    categories.map((category) => [category, 0]),
  ) as Record<SpaceCategory, number>;
  for (const space of spaces) {
    const category = spaceCategory(space);
    if (category) counts[category]++;
  }
  return counts;
}

export function searchMatchesText(text: string, query: string) {
  const searchable = text.toLocaleLowerCase();
  const compactSearchable = searchable.replace(/[\p{P}\p{Z}\s_]+/gu, "");
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return terms.every((term) => {
    const compactTerm = term.replace(/[\p{P}\p{Z}\s_]+/gu, "");
    return (
      searchable.includes(term) ||
      (!!compactTerm && compactSearchable.includes(compactTerm))
    );
  });
}

// Reviewed Pearl L7 inventory, `All Spaces` sheet. Key by Room ID so Category
// never has to be guessed from a room name or the separate Space Type column.
export const PEARL_L7_CATEGORY_BY_ROOM_ID: Readonly<
  Record<string, SpaceCategory>
> = {
  "L-1": "Lab",
  "L-2": "Lab",
  "L-3": "Lab",
  "L-4": "Lab",
  "L-5": "Lab",
  "L-6": "Lab",
  "L-7": "Lab",
  "L-8": "Lab",
  "L-9": "Lab",
  "L-10": "Lab",
  "L-11": "Lab",
  "L-12": "Lab",
  "L-13": "Lab",
  "L-14": "Lab",
  "L-15": "Lab",
  "L-16": "Lab",
  "L-17": "Lab",
  "L-18": "Lab",
  "L-19": "Lab",
  "L-20": "Lab",
  "L-21": "Lab",
  "L-22": "Lab",
  "L-23": "Lab",
  "L-24": "Lab",
  "L-26": "Lab",
  "L-27": "Lab",
  "L-28": "Lab",
  "L-29": "Lab",
  "L-30": "Lab",
  "L-33": "Lab",
  "L-35": "Lab",
  "L-36": "Lab",
  "O-1": "Office",
  "O-2": "Office",
  "O-3": "Office",
  "O-4": "Office",
  "O-5": "Office",
  "O-6": "Office",
  "O-7": "Office",
  "O-8": "Office",
  "O-9": "Office",
  "O-10": "Office",
  "O-11": "Office",
  "O-12": "Office",
  "C-1": "Common",
  "C-2": "Common",
  "C-3": "Common",
  "C-4": "Common",
  "C-5": "Common",
  "C-6": "Common",
  "C-7": "Common",
  R701: "Support / circulation",
  R702: "Support / circulation",
  R703: "Support / circulation",
  R704: "Support / circulation",
  R705EL: "Support / circulation",
  R705C: "Support / circulation",
  R713: "Support / circulation",
  R715: "Support / circulation",
  R717: "Support / circulation",
  R718: "Support / circulation",
  R719: "Support / circulation",
  R720: "Support / circulation",
  R721: "Support / circulation",
  R722: "Support / circulation",
  R727: "Support / circulation",
  R730: "Support / circulation",
  R731: "Support / circulation",
  R732: "Support / circulation",
  R734: "Support / circulation",
  R735: "Support / circulation",
  R736: "Support / circulation",
  R737: "Support / circulation",
  R738: "Support / circulation",
};

export function spaceCategory(space: Row): SpaceCategory | undefined {
  const stored = String(space.category || "").trim();
  const roomId = String(space.office_number || "")
    .trim()
    .toUpperCase();
  return stored || PEARL_L7_CATEGORY_BY_ROOM_ID[roomId];
}

function normalizedRoomCode(value: string) {
  return value.toLocaleLowerCase().replace(/[\p{P}\p{Z}\s_]+/gu, "");
}

function exactRoomCodeQuery(spaces: Row[], query: string) {
  if (!/^[\p{L}]+[\s\p{Pd}_]*\d+[\p{L}]*$/u.test(query.trim()))
    return undefined;
  const code = normalizedRoomCode(query.trim());
  const match = code.match(/^([\p{L}]+)\d+[\p{L}]*$/u);
  if (!match) return undefined;
  // Recognize saved room families, including reviewed rooms missing from the
  // current results. Other identifiers such as CO2 remain searchable equipment.
  const roomNumbers = [
    ...Object.keys(PEARL_L7_CATEGORY_BY_ROOM_ID),
    ...spaces.map((space) => String(space.office_number || "")),
  ];
  return roomNumbers.some(
    (number) =>
      normalizedRoomCode(number).match(/^([\p{L}]+)\d/u)?.[1] === match[1],
  )
    ? code
    : undefined;
}

export function amenitySearchAliases(space: Row) {
  const category = spaceCategory(space) || "";
  const facilityName = /^(common|amenities|support\s*\/\s*circulation)$/i.test(
    category,
  )
    ? String(space.name || "")
    : "";
  // Only approved facility names/types supply aliases. A tenant description,
  // equipment name, or a lab called "Cafe research" must not invent a facility.
  const identity = `${space.type || ""} ${facilityName}`;
  const aliases: string[] = [];
  if (/(?:^|[^\p{L}])(?:caf[eé]s?|cafeterias?)(?=$|[^\p{L}])/iu.test(identity))
    aliases.push("kitchen kitchens coffee cafe café cafeteria");
  if (
    /(?:^|[^\p{L}])(?:men|women|mens|womens|wc|restrooms?|bathrooms?|toilets?)(?=$|[^\p{L}])/iu.test(
      identity,
    )
  )
    aliases.push("restroom restrooms bathroom bathrooms toilet toilets");
  if (/(?:^|[^\p{L}])(?:conferences?|meetings?)(?=$|[^\p{L}])/iu.test(identity))
    aliases.push("meeting meetings conference conferences");
  return aliases.join(" ");
}

export function filterDiscoverableSpaces(
  spaces: Row[],
  options: {
    query: string;
    category: SpaceCategoryFilter;
    status: string;
    getStatus: (space: Row) => string;
    getCompany?: (space: Row) => string;
    getEquipment?: (space: Row) => string;
  },
) {
  const roomCode = exactRoomCodeQuery(spaces, options.query);
  return spaces.filter((space) => {
    const searchable =
      `${space.office_number || ""} ${space.name || ""} ${space.description || ""} ${t(String(space.name || ""))} ${t(String(space.description || ""))} ${space.type || ""} ${t(String(space.type || ""))} ${spaceCategory(space) || ""} ${t(spaceCategory(space) || "")} ${options.getCompany?.(space) || ""} ${options.getEquipment?.(space) || ""} ${amenitySearchAliases(space)}`.toLocaleLowerCase();
    return (
      (options.category === ALL_CATEGORIES ||
        spaceCategory(space) === options.category) &&
      (options.status === "All" ||
        options.getStatus(space) === options.status) &&
      (roomCode
        ? normalizedRoomCode(String(space.office_number || "")) === roomCode
        : searchMatchesText(searchable, options.query))
    );
  });
}

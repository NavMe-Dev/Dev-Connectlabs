import type { ExperienceData } from "./experience";
import type { Row } from "./types";
import { amenitySearchAliases } from "./space-categories";

export type PublicSearchResult = {
  id: string;
  kind: "space" | "equipment";
  item: Row;
  label: string;
  context: string;
};
const text = (value: unknown): string =>
  Array.isArray(value)
    ? value.map(text).join(" ")
    : typeof value === "string" || typeof value === "number"
      ? String(value)
      : "";
const normalize = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Searches only the public snapshot and explicitly approved equipment fields. */
export function searchPublicCatalog(
  data: ExperienceData,
  query: string,
  nativeEquipment: Row[] = [],
  translate: (value: string) => string = (value) => value,
): PublicSearchResult[] {
  const words = normalize(query.slice(0, 300)).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const compactQuery = normalize(query).replace(/\s/g, "");
  const exactRoomQuery =
    /^[a-z]+\d+$/i.test(compactQuery) &&
    data.spaces.some(
      (space) =>
        normalize(text(space.office_number)).replace(/\s/g, "") ===
        compactQuery,
    );
  const entries: (PublicSearchResult & { score: number })[] = [];
  const equipment = [
    ...new Map(
      [
        ...data.equipment.filter(
          (item) =>
            item.review_status === "Approved" &&
            item.public_published === true &&
            item.visible !== false,
        ),
        ...nativeEquipment.filter(
          (item) =>
            item.review_status === "Approved" &&
            item.public_published === true &&
            item.visible !== false,
        ),
      ].map((item) => [item.id, item]),
    ).values(),
  ];
  for (const [kind, items] of [
    ["space", data.spaces],
    ["equipment", equipment],
  ] as const) {
    for (const item of items) {
      const space =
        kind === "space"
          ? item
          : data.spaces.find((space) => space.id === item.space_id);
      if (
        exactRoomQuery &&
        normalize(text(space?.office_number || item.room_number)).replace(
          /\s/g,
          "",
        ) !== compactQuery
      )
        continue;
      const building = data.buildings.find(
        (building) => building.id === item.building_id,
      );
      const floor = data.floors.find(
        (floor) => floor.id === (item.floor_id || space?.floor_id),
      );
      if (
        !building ||
        !floor ||
        building.public_published === false ||
        floor.public_published === false ||
        item.public_published === false
      )
        continue;
      const label = text(
        kind === "space" ? item.office_number || item.name : item.name,
      );
      const context = [
        building.name,
        floor.name,
        kind === "equipment" ? space?.office_number : "",
      ]
        .map(text)
        .filter(Boolean)
        .join(" · ");
      const fields = [
        label,
        item.name,
        item.description,
        item.category,
        item.type,
        item.amenities,
        item.published_company,
        item.published_status,
        item.keywords,
        item.manufacturer,
        item.equipment_model,
        item.model,
        item.room_number,
        context,
        kind === "space" ? amenitySearchAliases(item) : "",
      ];
      const haystack = normalize(
        fields
          .map((value) => `${text(value)} ${translate(text(value))}`)
          .join(" "),
      );
      const compact = haystack.replace(/\s/g, "");
      if (
        !words.every(
          (word) => haystack.includes(word) || compact.includes(word),
        )
      )
        continue;
      const normalizedLabel = normalize(label),
        needle = words.join(" ");
      const score =
        normalizedLabel === needle ||
        normalizedLabel.replace(/\s/g, "") === needle.replace(/\s/g, "")
          ? 0
          : normalizedLabel.startsWith(needle)
            ? 1
            : 2;
      entries.push({
        id: `${kind}:${item.id}`,
        kind,
        item,
        label,
        context,
        score,
      });
    }
  }
  return entries
    .sort(
      (a, b) =>
        a.score - b.score ||
        a.label.localeCompare(b.label, undefined, { numeric: true }),
    )
    .map(({ score: _score, ...result }) => result);
}

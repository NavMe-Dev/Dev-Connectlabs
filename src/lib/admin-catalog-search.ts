import { spaceCompany, spaceStatus, type Data } from "./data";
import { amenitySearchAliases } from "./space-categories";
import type { Row } from "./types";

export type AdminSearchResult = {
  id: string;
  kind: "space" | "equipment";
  item: Row;
  label: string;
  context: string;
  /** Empty when this record has no associated scan in the loaded workspace. */
  scanId: string;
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

function associatedScan(data: Data, item: Row, space: Row | undefined) {
  const buildingId = item.building_id || space?.building_id;
  const floorId = item.floor_id || space?.floor_id;
  const scans = data.scans.filter(
    (scan) =>
      scan.building_id === buildingId &&
      (!item.model_id || item.model_id === scan.model_id) &&
      (!floorId ||
        data.scan_floors.some(
          (link) => link.scan_id === scan.id && link.floor_id === floorId,
        )),
  );
  if (item.scan_id)
    return scans.find((scan) => scan.id === item.scan_id)?.id || "";
  const viewpoint = data.room_viewpoints.find(
    (point) =>
      point.space_id === space?.id &&
      scans.some((scan) => scan.id === point.scan_id),
  );
  return viewpoint?.scan_id || scans[0]?.id || "";
}

/** Searches only the authenticated records already supplied by the workspace. */
export function searchAdminCatalog(
  data: Data,
  query: string,
  translate: (value: string) => string = (value) => value,
): AdminSearchResult[] {
  const needle = normalize(query.slice(0, 300));
  const words = needle.split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const compactQuery = needle.replace(/\s/g, "");
  const spaces = data.spaces.filter((space) => !space.archived_at);
  const exactRoomQuery =
    /^[a-z]+\d+$/i.test(compactQuery) &&
    spaces.some(
      (space) =>
        normalize(text(space.office_number)).replace(/\s/g, "") ===
        compactQuery,
    );
  const entries: (AdminSearchResult & { score: number })[] = [];
  for (const [kind, items] of [
    ["space", spaces],
    ["equipment", data.equipment.filter((item) => !item.archived_at)],
  ] as const) {
    for (const item of items) {
      const space =
        kind === "space"
          ? item
          : spaces.find((candidate) => candidate.id === item.space_id);
      // Equipment associated with an archived or unloaded room is not a
      // navigable active-space search result.
      if (kind === "equipment" && item.space_id && !space) continue;
      const buildingId = item.building_id || space?.building_id;
      const floorId = item.floor_id || space?.floor_id;
      const building = data.buildings.find((row) => row.id === buildingId);
      const floor = data.floors.find(
        (row) => row.id === floorId && row.building_id === buildingId,
      );
      if (!building || (floorId && !floor)) continue;
      if (
        space &&
        (space.building_id !== buildingId ||
          (item.floor_id && space.floor_id && item.floor_id !== space.floor_id))
      )
        continue;
      if (
        exactRoomQuery &&
        normalize(text(space?.office_number || item.room_number)).replace(
          /\s/g,
          "",
        ) !== compactQuery
      )
        continue;
      const company = space ? spaceCompany(data, space) : undefined;
      const status = space ? spaceStatus(data, space) : "";
      const label = text(
        kind === "space"
          ? item.office_number || item.name
          : item.name || item.description,
      );
      const context = [
        building.name,
        floor?.name,
        kind === "equipment" ? space?.office_number || item.room_number : "",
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
        item.keywords,
        item.manufacturer,
        item.equipment_model,
        item.model,
        item.room_number,
        space?.office_number,
        company?.name,
        company?.description,
        space?.inventory_member_label,
        status,
        context,
        kind === "space" ? amenitySearchAliases(item) : "",
      ];
      const haystack = normalize(
        fields
          .map((value) => `${text(value)} ${translate(text(value))}`)
          .join(" "),
      );
      const compact = haystack.replace(/\s/g, "");
      const tokens = new Set(haystack.split(/\s+/));
      if (
        !words.every((word) =>
          /^\d+$/.test(word)
            ? tokens.has(word)
            : haystack.includes(word) || compact.includes(word),
        )
      )
        continue;
      const normalizedLabel = normalize(label);
      entries.push({
        id: `${kind}:${item.id}`,
        kind,
        item,
        label,
        context,
        scanId: associatedScan(data, item, space),
        score:
          normalizedLabel === needle ||
          normalizedLabel.replace(/\s/g, "") === compactQuery
            ? 0
            : normalizedLabel.startsWith(needle)
              ? 1
              : 2,
      });
    }
  }
  return entries
    .sort(
      (a, b) =>
        a.score - b.score ||
        Number(a.kind === "equipment") - Number(b.kind === "equipment") ||
        a.label.localeCompare(b.label, undefined, { numeric: true }),
    )
    .map(({ score: _score, ...result }) => result);
}

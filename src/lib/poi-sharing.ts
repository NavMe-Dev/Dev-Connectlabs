import type { ExperienceData } from "./experience";
import type { Row } from "./types";
import { equipmentViewpoint } from "./equipment-viewpoint";
import { roomViewpoint } from "./room-navigation";

export type PoiKind = "space" | "equipment";
export type SharedPoi = {
  kind: PoiKind;
  id: string;
  label: string;
  buildingId: string;
  floorId: string;
  scanId?: string;
  space?: Row;
  equipment?: Row;
  viewpoint?: Row;
  polygon?: Row;
  navigation: "viewpoint" | "equipment" | "floorplan" | "card";
};
export type SharedPoiResolution = { requested: boolean; poi?: SharedPoi };

// IDs are opaque record keys. Membership in the anonymous dataset, rather
// than a name, coordinate or external Matterport tag, authorizes resolution.
const validId = (value: string) =>
  /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(value);
const present = (row: Row) => !row.archived_at && row.visible !== false;
const publishedEquipment = (row: Row) =>
  present(row) &&
  row.review_status === "Approved" &&
  row.public_published === true;
const roomNumber = (row: Row) => String(row.office_number || "").trim();
const equipmentSlug = (row: Row) =>
  String(row.name || "")
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, "-")
    .replace(/^-|-$/g, "");

function polygonFor(data: ExperienceData, space: Row, scan?: Row) {
  if (!scan) return;
  const plans = new Set(
    data.blueprints
      .filter(
        (plan) =>
          plan.scan_id === scan.id &&
          (!plan.building_id || plan.building_id === space.building_id),
      )
      .map((plan) => plan.id),
  );
  return data.polygons.find(
    (polygon) =>
      polygon.space_id === space.id &&
      plans.has(String(polygon.blueprint_id)) &&
      polygon.approved !== false &&
      Array.isArray(polygon.points) &&
      polygon.points.length >= 3 &&
      polygon.points.every(
        (point) =>
          Array.isArray(point) &&
          point.length === 2 &&
          point.every(
            (coordinate) =>
              typeof coordinate === "number" && Number.isFinite(coordinate),
          ),
      ),
  );
}

function scansFor(data: ExperienceData, buildingId: string, floorId: string) {
  return data.scans.filter(
    (scan) =>
      present(scan) &&
      scan.building_id === buildingId &&
      !!scan.model_id &&
      data.scan_floors.some(
        (link) => link.scan_id === scan.id && link.floor_id === floorId,
      ),
  );
}

function publishedFloor(
  data: ExperienceData,
  buildingId: unknown,
  floorId: unknown,
) {
  return (
    typeof buildingId === "string" &&
    typeof floorId === "string" &&
    data.buildings.some(
      (building) => building.id === buildingId && present(building),
    ) &&
    data.floors.some(
      (floor) =>
        floor.id === floorId &&
        floor.building_id === buildingId &&
        present(floor),
    )
  );
}

function resolveSpace(data: ExperienceData, space: Row): SharedPoi | undefined {
  if (
    !present(space) ||
    !publishedFloor(data, space.building_id, space.floor_id)
  )
    return;
  const buildingId = String(space.building_id),
    floorId = String(space.floor_id);
  const scans = scansFor(data, buildingId, floorId);
  const scan =
    scans.find((candidate) => roomViewpoint(data, candidate, space.id)) ||
    scans.find((candidate) => polygonFor(data, space, candidate)) ||
    scans[0];
  const viewpoint = scan ? roomViewpoint(data, scan, space.id) : undefined;
  const polygon = polygonFor(data, space, scan);
  return {
    kind: "space",
    id: space.id,
    label: String(space.office_number || space.name || "Space"),
    buildingId,
    floorId,
    scanId: scan?.id,
    space,
    viewpoint,
    polygon,
    navigation: viewpoint ? "viewpoint" : polygon ? "floorplan" : "card",
  };
}

function resolveEquipment(
  data: ExperienceData,
  equipment: Row,
): SharedPoi | undefined {
  if (!publishedEquipment(equipment)) return;
  const space = equipment.space_id
    ? data.spaces.find(
        (candidate) =>
          candidate.id === equipment.space_id && present(candidate),
      )
    : undefined;
  // A room association may never be replaced by a similar name, another floor,
  // or the native model's unrelated room identifiers.
  if (
    equipment.space_id &&
    (!space ||
      space.building_id !== equipment.building_id ||
      (equipment.floor_id && equipment.floor_id !== space.floor_id))
  )
    return;
  const buildingId = equipment.building_id;
  const floorId = equipment.floor_id || space?.floor_id;
  if (!publishedFloor(data, buildingId, floorId)) return;
  const scans = scansFor(data, String(buildingId), String(floorId));
  const scan = equipment.scan_id
    ? scans.find((candidate) => candidate.id === equipment.scan_id)
    : scans[0];
  if (equipment.scan_id && !scan) return;
  if (equipment.model_id && (!scan || equipment.model_id !== scan.model_id))
    return;
  const tag = String(equipment.matterport_tag_id || "").trim();
  const positioned = [
    equipment.position_x,
    equipment.position_y,
    equipment.position_z,
  ].every(
    (coordinate) =>
      typeof coordinate === "number" && Number.isFinite(coordinate),
  );
  const navigable =
    !!scan &&
    equipment.scan_id === scan.id &&
    equipment.model_id === scan.model_id &&
    ((/^[a-zA-Z0-9_-]{1,128}$/.test(tag) && positioned) ||
      !!equipmentViewpoint(equipment));
  const viewpoint =
    space && scan ? roomViewpoint(data, scan, space.id) : undefined;
  const polygon = space ? polygonFor(data, space, scan) : undefined;
  return {
    kind: "equipment",
    id: equipment.id,
    label: String(equipment.name || equipment.description || "Equipment"),
    buildingId: String(buildingId),
    floorId: String(floorId),
    scanId: scan?.id,
    space,
    equipment,
    viewpoint,
    polygon,
    navigation: navigable ? "equipment" : polygon ? "floorplan" : "card",
  };
}

/** Resolve only records already present in the current anonymous publication. */
export function resolveSharedPoi(
  data: ExperienceData,
  search: string,
  preview = false,
): SharedPoiResolution {
  const query = new URLSearchParams(search);
  if (preview || query.getAll("preview").includes("1"))
    return { requested: false };
  const categories = query.getAll("category"),
    pois = query.getAll("poi"),
    rooms = query.getAll("room");
  const selectorCount = categories.length + pois.length + rooms.length;
  if (!selectorCount) return { requested: false };
  if (selectorCount !== 1) return { requested: true };
  const value = categories[0] ?? pois[0] ?? rooms[0];
  if (rooms.length || (categories.length && !value.includes(":"))) {
    const room = value.trim().toLocaleLowerCase();
    if (!room || room.length > 128) return { requested: true };
    const matches = data.spaces.filter(
      (space) =>
        present(space) && roomNumber(space).toLocaleLowerCase() === room,
    );
    return {
      requested: true,
      poi:
        matches.length === 1
          ? resolveSpace(data, matches[0])
          : matches.length === 0 && categories.length
            ? resolveEquipmentSlug(data, value.trim().toLowerCase())
            : undefined,
    };
  }
  const match = /^(space|equipment):([^:]+)$/.exec(value);
  if (!match || !validId(match[2])) return { requested: true };
  const [kind, id] = [match[1], match[2]];
  const rows = (kind === "space" ? data.spaces : data.equipment).filter(
    (row) => row.id === id,
  );
  if (rows.length !== 1) return { requested: true };
  return {
    requested: true,
    poi:
      kind === "space"
        ? resolveSpace(data, rows[0])
        : resolveEquipment(data, rows[0]),
  };
}

function resolveEquipmentSlug(data: ExperienceData, slug: string) {
  const matches = data.equipment.filter(
    (row) => publishedEquipment(row) && equipmentSlug(row) === slug,
  );
  return matches.length === 1 ? resolveEquipment(data, matches[0]) : undefined;
}

/** Rename a sole legacy selector without changing its target or preview state. */
export function canonicalPoiSearch(search: string) {
  const query = new URLSearchParams(search);
  if (query.getAll("preview").includes("1") || query.has("category"))
    return search;
  const pois = query.getAll("poi"),
    rooms = query.getAll("room");
  if (pois.length + rooms.length !== 1) return search;
  const value = pois[0] ?? rooms[0];
  query.delete("poi");
  query.delete("room");
  query.set("category", value);
  return `?${query.toString()}`;
}

/** Build a portal link without carrying an admin preview, filters or secrets. */
export function poiShareUrl(
  origin: string,
  kind: PoiKind,
  id: string,
  publishedSpaces?: readonly Row[],
  equipment?: readonly Row[],
) {
  if (!validId(id) || (kind !== "space" && kind !== "equipment"))
    throw new Error("Invalid POI share target.");
  const base = new URL(origin);
  if (
    base.protocol !== "https:" &&
    !(
      base.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)
    )
  ) {
    throw new Error("Use a secure ConnectLabs origin.");
  }
  const url = new URL("/experience", base.origin);
  const space =
    kind === "space"
      ? publishedSpaces?.find((row) => row.id === id && present(row))
      : undefined;
  const item =
    kind === "equipment"
      ? equipment?.find((row) => row.id === id && publishedEquipment(row))
      : undefined;
  const label = space ? roomNumber(space) : item ? equipmentSlug(item) : "";
  // Use the same complete public room-number namespace as link resolution.
  // Ambiguous or reserved labels keep their stable ID rather than guessing.
  const matchingRooms = publishedSpaces?.filter(
    (row) =>
      present(row) &&
      roomNumber(row).toLocaleLowerCase() === label.toLocaleLowerCase(),
  ).length;
  const readable =
    label &&
    label.length <= 128 &&
    !label.includes(":") &&
    (kind === "space"
      ? matchingRooms === 1
      : matchingRooms === 0 &&
        equipment?.filter(
          (row) => publishedEquipment(row) && equipmentSlug(row) === label,
        ).length === 1);
  url.searchParams.set("category", readable ? label : `${kind}:${id}`);
  return url.href;
}

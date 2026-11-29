import type { Data } from "./data";
import { hasEquipmentPosition } from "./equipment";
import { equipmentViewpoint } from "./equipment-viewpoint";
import { roomViewpoint } from "./room-navigation";
import { isAmenity } from "./space-discovery";
import type { Row } from "./types";

export type GuidedTourKind = "amenities" | "equipment";
export type GuidedTourStop = {
  id: string;
  kind: GuidedTourKind;
  row: Row;
  items?: Row[];
  room?: Row;
};

export function guidedStopLabel(stop: GuidedTourStop) {
  return stop.kind === "equipment" && stop.room && (stop.items?.length || 0) > 1
    ? [stop.room.office_number, stop.room.name]
        .filter(
          (value, index, values) => value && values.indexOf(value) === index,
        )
        .join(" · ")
    : String(stop.row.name || stop.row.office_number || "Equipment");
}

export function equipmentChapters(stops: GuidedTourStop[], data: Data) {
  const chapters = new Map<string, GuidedTourStop>();
  for (const stop of stops) {
    const room = data.spaces.find(
      (room) =>
        room.id === stop.row.space_id && room.floor_id === stop.row.floor_id,
    );
    // Never infer room membership from proximity. Unassigned assets retain
    // their own stop until an owner supplies a real association.
    const key = room ? `${stop.row.floor_id}:${room.id}` : stop.id;
    const chapter = chapters.get(key);
    if (chapter) chapter.items!.push(stop.row);
    else chapters.set(key, { ...stop, room, items: [stop.row] });
  }
  return [...chapters.values()].map((stop) =>
    stop.items!.length > 1
      ? { ...stop, id: `equipment-room:${stop.row.floor_id}:${stop.room!.id}` }
      : stop,
  );
}

export function guidedStopRevision(
  data: Data,
  scan: Row,
  stop: GuidedTourStop,
) {
  return [
    stop.id,
    stop.room && roomViewpoint(data, scan, stop.room.id),
    ...(stop.items || [stop.row]).map((row) => [
      row.id,
      row.matterport_tag_id,
      row.position_x,
      row.position_y,
      row.position_z,
      row.viewpoint_sweep_id,
      row.viewpoint_model_id,
      row.viewpoint_rotation_x,
      row.viewpoint_rotation_y,
    ]),
  ];
}

const compare = (left: unknown, right: unknown) =>
  String(left || "").localeCompare(String(right || ""), "en", {
    numeric: true,
    sensitivity: "base",
  });

export function guidedTourConfigColumn(kind: GuidedTourKind) {
  return kind === "amenities"
    ? "guided_amenity_space_ids"
    : "guided_equipment_ids";
}

export function guidedTourItemIds(
  scan: Row,
  kind: GuidedTourKind,
): string[] | null {
  const value = scan[guidedTourConfigColumn(kind)];
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === "string")
    : null;
}

function tourScope(data: Data, scan: Row, publishedSource: boolean) {
  // Public projections omit some flags. Explicit revocations still apply.
  const published = (row: Row) =>
    row.public_published === true ||
    (publishedSource && row.public_published === undefined);
  const building = data.buildings.find((row) => row.id === scan.building_id);
  const savedScan =
    scan.id &&
    scan.model_id &&
    data.scans.find(
      (row) =>
        row.id === scan.id &&
        row.building_id === scan.building_id &&
        row.model_id === scan.model_id,
    );
  if (!building || !savedScan) return undefined;

  const linkedFloors = data.floors.filter(
    (floor) =>
      floor.building_id === building.id &&
      data.scan_floors.some(
        (link) =>
          link.scan_id === scan.id &&
          link.floor_id === floor.id &&
          (!link.building_id || link.building_id === building.id),
      ),
  );
  const floorIds = new Set(linkedFloors.map((floor) => floor.id));
  const floors = new Set(
    linkedFloors.filter(published).map((floor) => floor.id),
  );
  const rooms = data.spaces.filter(
    (room) =>
      !!room.id &&
      room.building_id === building.id &&
      typeof room.floor_id === "string" &&
      floorIds.has(room.floor_id) &&
      !room.archived_at,
  );
  return { savedScan, building, published, floors, rooms };
}

type AmenityCandidate = {
  room: Row;
  readiness: "ready" | "unpublished" | "missing-viewpoint";
};

function amenityCandidates(
  data: Data,
  scan: Row,
  {
    building,
    published,
    floors,
    rooms,
  }: NonNullable<ReturnType<typeof tourScope>>,
): AmenityCandidate[] {
  const amenityIds = new Set<string>();
  return rooms
    .filter(isAmenity)
    .sort(
      (left, right) =>
        compare(
          left.office_number || left.name || left.id,
          right.office_number || right.name || right.id,
        ) || compare(left.id, right.id),
    )
    .filter((room) => {
      if (amenityIds.has(room.id)) return false;
      amenityIds.add(room.id);
      return true;
    })
    .map((room) => ({
      room,
      readiness:
        !published(building) ||
        !published(room) ||
        !floors.has(room.floor_id ?? "")
          ? "unpublished"
          : roomViewpoint(data, scan, room.id)?.sweep_id?.toString().trim()
            ? "ready"
            : "missing-viewpoint",
    }));
}

export function guidedAmenityCandidates(
  data: Data,
  scan: Row,
  publishedSource = false,
): AmenityCandidate[] {
  const scope = tourScope(data, scan, publishedSource);
  return scope ? amenityCandidates(data, scan, scope) : [];
}

function equipmentCandidates(
  data: Data,
  scan: Row,
  {
    building,
    floors,
    published,
    rooms,
  }: NonNullable<ReturnType<typeof tourScope>>,
) {
  const eligibleRooms = rooms.filter(
    (room) => floors.has(room.floor_id ?? "") && published(room),
  );
  const equipmentIds = new Set<string>();
  const nativeTagIds = new Set<string>();
  return data.equipment
    .filter((item) => {
      const tagId =
        typeof item.matterport_tag_id === "string"
          ? item.matterport_tag_id.trim()
          : "";
      return (
        !!item.id &&
        item.building_id === building.id &&
        item.scan_id === scan.id &&
        item.model_id === scan.model_id &&
        typeof item.floor_id === "string" &&
        floors.has(item.floor_id) &&
        item.review_status === "Approved" &&
        item.public_published === true &&
        item.visible !== false &&
        !!tagId &&
        ((hasEquipmentPosition(item) && !tagId.startsWith("connectlabs:")) ||
          !!equipmentViewpoint(item) ||
          (!!item.space_id && !!roomViewpoint(data, scan, item.space_id))) &&
        (!item.space_id ||
          eligibleRooms.some(
            (room) =>
              room.id === item.space_id && room.floor_id === item.floor_id,
          ))
      );
    })
    .sort(
      (left, right) =>
        compare(left.name || left.id, right.name || right.id) ||
        compare(left.id, right.id),
    )
    .filter((item) => {
      const tagId = String(item.matterport_tag_id).trim();
      if (equipmentIds.has(item.id) || nativeTagIds.has(tagId)) return false;
      equipmentIds.add(item.id);
      nativeTagIds.add(tagId);
      return true;
    });
}

export function guidedEquipmentCandidates(
  data: Data,
  scan: Row,
  publishedSource = false,
): Row[] {
  const scope = tourScope(data, scan, publishedSource);
  return scope && scope.published(scope.building)
    ? equipmentCandidates(data, scan, scope)
    : [];
}

function orderedStops(
  rows: Row[],
  scan: Row,
  kind: GuidedTourKind,
): GuidedTourStop[] {
  const available = new Map(rows.map((row) => [row.id, row]));
  const ids = guidedTourItemIds(scan, kind) ?? available.keys();
  const prefix = kind === "amenities" ? "amenity" : "equipment";
  const stops: GuidedTourStop[] = [];
  for (const id of new Set(ids)) {
    const row = available.get(id);
    if (row) stops.push({ id: `${prefix}:${id}`, kind, row });
  }
  return stops;
}

export function guidedTourStops(
  data: Data,
  scan: Row,
  publishedSource: boolean,
): Record<GuidedTourKind, GuidedTourStop[]> {
  const scope = tourScope(data, scan, publishedSource);
  if (!scope || !scope.published(scope.building))
    return { amenities: [], equipment: [] };

  const amenities = amenityCandidates(data, scan, scope)
    .filter(({ readiness }) => readiness === "ready")
    .map(({ room }) => room);
  return {
    amenities: orderedStops(amenities, scope.savedScan, "amenities"),
    equipment: equipmentChapters(
      orderedStops(
        equipmentCandidates(data, scan, scope),
        scope.savedScan,
        "equipment",
      ),
      data,
    ).sort((left, right) =>
      guidedTourItemIds(scope.savedScan, "equipment") === null
        ? compare(
            left.room?.office_number || left.row.name,
            right.room?.office_number || right.row.name,
          )
        : 0,
    ),
  };
}

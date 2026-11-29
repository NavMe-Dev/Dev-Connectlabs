import source from "./pearl-l7.json";
import { client } from "./client";
import type { Row } from "./types";
import { resolveOccupancy, type OccupancyStatus } from "./occupancy";
import type { Data } from "./data";
export type Point = [number, number];
export type PlanRoom = {
  key: string;
  room_number: string;
  room_type: string;
  area_sf: number | null;
  label: number[];
  points: Point[];
  rentable: boolean;
  review_note: string;
};
export const pearlPlan = { ...source, rooms: source.rooms as PlanRoom[] };

export type BlueprintRoomCoverage = {
  status: OccupancyStatus;
  registered: Row[];
  mapped: Row[];
  unmapped: Row[];
};

export function blueprintRoomCoverage(
  data: Data,
  spaces: Row[],
  polygons: Row[],
  status: OccupancyStatus,
): BlueprintRoomCoverage {
  const registered = spaces.filter(
    (space) =>
      resolveOccupancy(space, data.occupancies, data.companies).status ===
      status,
  );
  const mappedIds = new Set(
    polygons
      .filter((polygon) => {
        const space = spaces.find(
          (candidate) => candidate.id === polygon.space_id,
        );
        const sourceRoom = pearlPlan.rooms.find(
          (room) => room.key === polygon.source_room_key,
        );
        return (
          polygon.approved === true &&
          polygon.rentable === true &&
          Array.isArray(polygon.points) &&
          polygon.points.length >= 3 &&
          !!space &&
          !!sourceRoom &&
          String(polygon.room_number).trim().toLowerCase() ===
            String(space.office_number).trim().toLowerCase() &&
          sourceRoom.room_number.toLowerCase() ===
            String(space.office_number).trim().toLowerCase()
        );
      })
      .map((polygon) => String(polygon.space_id)),
  );
  const mapped = registered.filter((space) => mappedIds.has(space.id));
  return {
    status,
    registered,
    mapped,
    unmapped: registered.filter((space) => !mappedIds.has(space.id)),
  };
}
export function polygonError(points: Point[]) {
  if (points.length < 3 || points.length > 256)
    return "Draw at least three vertices (maximum 256).";
  if (
    points.some(
      (p) =>
        p.length !== 2 ||
        p.some((v) => !Number.isFinite(v)) ||
        p[0] < 0 ||
        p[0] > source.width ||
        p[1] < 0 ||
        p[1] > source.height,
    )
  )
    return "Keep every vertex within the source page.";
  const cross = (a: Point, b: Point, c: Point) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const on = (a: Point, b: Point, p: Point) =>
    cross(a, b, p) === 0 &&
    p[0] >= Math.min(a[0], b[0]) &&
    p[0] <= Math.max(a[0], b[0]) &&
    p[1] >= Math.min(a[1], b[1]) &&
    p[1] <= Math.max(a[1], b[1]);
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1)
      return "Remove duplicate or coincident vertices.";
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      const c = points[j],
        d = points[(j + 1) % points.length];
      if (
        (cross(a, b, c) * cross(a, b, d) < 0 &&
          cross(c, d, a) * cross(c, d, b) < 0) ||
        on(a, b, c) ||
        on(a, b, d) ||
        on(c, d, a) ||
        on(c, d, b)
      )
        return "The polygon crosses or touches itself.";
    }
  }
  const area =
    Math.abs(
      points.reduce((s, p, i) => {
        const q = points[(i + 1) % points.length];
        return s + p[0] * q[1] - q[0] * p[1];
      }, 0),
    ) / 2;
  return area < 25 ? "The polygon has no usable room area." : "";
}
export async function loadBlueprint(scanId: string) {
  const { data, error } = await client()
    .from("spatial_blueprints")
    .select("*")
    .eq("scan_id", scanId)
    .eq("source_key", "pearl-l7")
    .maybeSingle();
  if (error) throw error;
  if (!data) return { blueprint: null as Row | null, polygons: [] as Row[] };
  const result = await client()
    .from("spatial_room_polygons")
    .select("*")
    .eq("blueprint_id", data.id);
  if (result.error) throw result.error;
  return { blueprint: data as Row, polygons: result.data as Row[] };
}
export async function ensureBlueprint(scan: Row) {
  const existing = await loadBlueprint(scan.id);
  if (existing.blueprint) return existing.blueprint;
  const { data, error } = await client()
    .from("spatial_blueprints")
    .upsert(
      {
        building_id: scan.building_id,
        scan_id: scan.id,
        source_key: "pearl-l7",
        asset_path: source.asset,
        source_sha256: source.sha256,
        width: source.width,
        height: source.height,
      },
      { onConflict: "scan_id,source_key", ignoreDuplicates: true },
    )
    .select()
    .maybeSingle();
  if (error) throw error;
  if (data) return data as Row;
  const again = await loadBlueprint(scan.id);
  if (!again.blueprint) throw new Error("Blueprint could not be saved. Retry.");
  return again.blueprint;
}
export async function savePolygon(
  scan: Row,
  room: PlanRoom,
  points: Point[],
  spaceId: string,
  rentable: boolean,
  approved: boolean,
  existing?: Row,
) {
  const error = polygonError(points);
  if (error) throw new Error(error);
  const bp = await ensureBlueprint(scan);
  const values = {
    building_id: scan.building_id,
    blueprint_id: bp.id,
    source_room_key: room.key,
    room_number: room.room_number,
    room_type: room.room_type,
    area_sf: room.area_sf,
    points,
    space_id: spaceId || null,
    rentable,
    approved,
    revision: existing ? Number(existing.revision) + 1 : 1,
  };
  const query = existing
    ? client()
        .from("spatial_room_polygons")
        .update(values)
        .eq("id", existing.id)
        .eq("revision", existing.revision)
    : client().from("spatial_room_polygons").insert(values);
  const result = await query.select().single();
  if (result.error) throw result.error;
  return result.data as Row;
}

import { client } from "./client";
import type { Data } from "./data";
import { resolveOccupancy } from "./occupancy";
import type { Row } from "./types";

export type SpaceLifecycleAction = "archive" | "restore" | "delete";

export function spaceLifecycleSummary(data: Data, space: Row) {
  const history = data.occupancies.filter(
    (assignment) => assignment.space_id === space.id,
  );
  const companyNames = [
    ...new Set(
      history
        .map(
          (assignment) =>
            data.companies.find(
              (company) => company.id === assignment.company_id,
            )?.name,
        )
        .filter((name): name is string => !!name),
    ),
  ];
  const resolved = resolveOccupancy(space, data.occupancies, data.companies);
  return {
    status: resolved.status,
    currentCompany: resolved.company?.name || "",
    companyNames,
    historyCount: history.length,
    hasHistory: history.length > 0,
    hasMarker: data.markers.some((marker) => marker.space_id === space.id),
    hasViewpoint: data.room_viewpoints.some(
      (viewpoint) => viewpoint.space_id === space.id,
    ),
  };
}

export async function manageSpace(
  spaceId: string,
  action: SpaceLifecycleAction,
) {
  const { data, error } = await client().rpc("spatial_manage_space", {
    target_space_id: spaceId,
    requested_action: action,
  });
  if (error) throw error;
  return data as {
    action: "archived" | "restored" | "deleted";
    space_id: string;
    markers_removed?: number;
    polygons_unlinked?: number;
    viewpoints_removed?: number;
  };
}

export async function inspectSpaceLinks(spaceId: string) {
  const [occupancies, markers, polygons, viewpoints] = await Promise.all([
    client()
      .from("spatial_occupancies")
      .select("id,company_id")
      .eq("space_id", spaceId),
    client().from("spatial_markers").select("id").eq("space_id", spaceId),
    client().from("spatial_room_polygons").select("id").eq("space_id", spaceId),
    client()
      .from("spatial_room_viewpoints")
      .select("id")
      .eq("space_id", spaceId),
  ]);
  const failed = [occupancies, markers, polygons, viewpoints].find(
    (result) => result.error,
  );
  if (failed?.error) throw failed.error;
  const occupancyRows = occupancies.data || [];
  return {
    historyCount: occupancyRows.length,
    companyIds: [
      ...new Set(occupancyRows.map((entry) => String(entry.company_id))),
    ],
    hasMarker: !!markers.data?.length,
    hasPolygon: !!polygons.data?.length,
    hasViewpoint: !!viewpoints.data?.length,
  };
}

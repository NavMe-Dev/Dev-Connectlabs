import { client } from "./client";

export type ClientEnquiryCounts = {
  total: number;
  new: number;
  contacted: number;
  closed: number;
};

export type ClientAnalyticsBuilding = {
  id: string;
  name: string;
  floors: number;
  scans: number;
  spaces: number;
  occupied: number;
  available: number;
  reserved: number;
  common: number;
  unknown: number;
  equipment: number;
  desks: number;
  enquiries: ClientEnquiryCounts;
};

export type ClientAnalyticsSnapshot = {
  generated_at: string;
  modules: { equipment: boolean; desks: boolean; enquiries: boolean };
  buildings: ClientAnalyticsBuilding[];
};

function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw new Error(
      "Analytics could not be verified. Please refresh to retry.",
    );
  return value;
}

// Read only the explicit aggregate projection. This page never loads the
// workspace's raw rooms, company/contact details, assignments or enquiries.
export async function loadClientAnalytics(): Promise<ClientAnalyticsSnapshot> {
  const { data, error } = await client().rpc(
    "spatial_client_analytics",
    {},
    { get: true },
  );
  if (error) throw error;
  if (
    !data ||
    typeof data.generated_at !== "string" ||
    Number.isNaN(Date.parse(data.generated_at)) ||
    !Array.isArray(data.buildings) ||
    !data.modules ||
    typeof data.modules.equipment !== "boolean" ||
    typeof data.modules.desks !== "boolean" ||
    typeof data.modules.enquiries !== "boolean"
  )
    throw new Error(
      "Analytics could not be verified. Please refresh to retry.",
    );
  return {
    generated_at: data.generated_at,
    modules: {
      equipment: data.modules.equipment,
      desks: data.modules.desks,
      enquiries: data.modules.enquiries,
    },
    buildings: data.buildings.map((building: ClientAnalyticsBuilding) => {
      if (
        !building ||
        typeof building.id !== "string" ||
        typeof building.name !== "string" ||
        !building.enquiries
      )
        throw new Error(
          "Analytics could not be verified. Please refresh to retry.",
        );
      return {
        id: building.id,
        name: building.name,
        floors: count(building.floors),
        scans: count(building.scans),
        spaces: count(building.spaces),
        occupied: count(building.occupied),
        available: count(building.available),
        reserved: count(building.reserved),
        common: count(building.common),
        unknown: count(building.unknown),
        equipment: count(building.equipment),
        desks: count(building.desks),
        enquiries: {
          total: count(building.enquiries.total),
          new: count(building.enquiries.new),
          contacted: count(building.enquiries.contacted),
          closed: count(building.enquiries.closed),
        },
      };
    }),
  };
}

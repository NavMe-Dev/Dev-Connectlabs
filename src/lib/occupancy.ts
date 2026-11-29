import type { Row } from "./types";

// Dated stays use [start, end), in UTC, matching the hosted database date policy.
export const BUSINESS_TIMEZONE = "UTC";
export const businessDate = (now = new Date()) =>
  now.toISOString().slice(0, 10);
export const occupancyColors = {
  Occupied: "#C4B5D4",
  Available: "#B8C9B1",
  Reserved: "#E8D59E",
  Common: "#ADC7D5",
} as const;
export const publishedOccupancyColors = {
  ...occupancyColors,
  Unknown: "#64748B",
} as const;
export function publishedOccupancyStatus(
  value: unknown,
): keyof typeof publishedOccupancyColors {
  return value === "Occupied" ||
    value === "Available" ||
    value === "Reserved" ||
    value === "Common"
    ? value
    : "Unknown";
}
export type OccupancyStatus = keyof typeof occupancyColors;
export function normalizeOccupancyStatus(value: unknown): OccupancyStatus {
  return value === "Occupied" ||
    value === "Available" ||
    value === "Reserved" ||
    value === "Common"
    ? value
    : "Reserved";
}
export function occupancyStatusLabel(status: string) {
  const normalized = normalizeOccupancyStatus(status);
  return normalized === "Common" ? "Amenities" : normalized;
}
export function sdkColor(status: keyof typeof publishedOccupancyColors) {
  const hex = publishedOccupancyColors[status];
  return {
    r: parseInt(hex.slice(1, 3), 16) / 255,
    g: parseInt(hex.slice(3, 5), 16) / 255,
    b: parseInt(hex.slice(5, 7), 16) / 255,
  };
}
export function resolveOccupancy(
  room: Row,
  assignments: Row[],
  companies: Row[] = [],
  today = businessDate(),
) {
  const publicStatus = room.published_status;
  if ("published_status" in room) {
    const status = normalizeOccupancyStatus(publicStatus);
    return {
      status,
      label: String(room.published_company || publicStatus || ""),
      color: occupancyColors[status],
      active: undefined,
      reservation: undefined,
      assignment: undefined,
      company: undefined,
    };
  }
  const history = assignments.filter((a) => a.space_id === room.id);
  const live = history.filter((a) => !a.ended_at);
  const active = live.find(
    (a) =>
      String(a.starts_on) <= today && (!a.ends_on || String(a.ends_on) > today),
  );
  const reservation = live
    .filter((a) => String(a.starts_on) > today)
    .sort((a, b) => String(a.starts_on).localeCompare(String(b.starts_on)))[0];
  // A stale stored Occupied/Reserved flag cannot outlive its dated assignment.
  // Preserve confirmed legacy states only when no assignment has ever existed.
  const status: OccupancyStatus =
    room.occupancy_source === "inventory" || room.status === "Common"
      ? normalizeOccupancyStatus(room.status)
      : active
        ? "Occupied"
        : reservation
          ? "Reserved"
          : history.length
            ? "Available"
            : room.status === "Available"
              ? "Available"
              : !history.length && room.status === "Occupied"
                ? "Occupied"
                : !history.length && room.status === "Reserved"
                  ? "Reserved"
                  : "Reserved";
  const assignment = active || reservation;
  const company = companies.find((c) => c.id === assignment?.company_id);
  const label = occupancyText(status, company?.name, !!assignment);
  return {
    status,
    label,
    color: occupancyColors[status],
    active,
    reservation,
    assignment,
    company,
  };
}
export function draftAssignmentStatus(
  starts: string,
  ends: string,
  today = businessDate(),
): OccupancyStatus {
  return resolveOccupancy(
    { id: "draft" },
    [
      {
        id: "assignment",
        space_id: "draft",
        starts_on: starts,
        ends_on: ends || null,
      },
    ],
    [],
    today,
  ).status;
}
export function occupancyText(
  status: string,
  companyName?: string,
  hasAssignment = false,
) {
  if (companyName) return companyName;
  if (status === "Common") return "Shared facility";
  if (hasAssignment) return "Assigned company record unavailable";
  if (status === "Occupied") return "Occupied — company not recorded";
  if (status === "Available") return "Vacant · No company assigned";
  if (status === "Reserved") return "Reserved — company not recorded.";
  return "Reserved — company not recorded.";
}

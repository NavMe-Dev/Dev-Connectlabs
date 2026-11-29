import type { Row } from "./types";

export function sharedDeskStatus(desk: Row) {
  return desk.availability_verified === true &&
    (desk.status === "Available" ||
      desk.status === "Occupied" ||
      desk.status === "Reserved")
    ? desk.status
    : "Unconfirmed";
}

export function sharedDeskCounts(desks: Row[]) {
  const counts = {
    total: desks.length,
    Available: 0,
    Occupied: 0,
    Reserved: 0,
    Unconfirmed: 0,
  };
  for (const desk of desks) {
    counts[sharedDeskStatus(desk)]++;
  }
  return counts;
}

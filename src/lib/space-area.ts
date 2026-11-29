import i18n, { t } from "../i18n";
import { pearlPlan } from "./blueprint";
import type { Row } from "./types";

const SQUARE_FEET_PER_SQUARE_METRE = 10.7639104167;
const inventoryAreaByRoom = new Map(
  pearlPlan.rooms.map((room) => [
    room.room_number.trim().toLowerCase(),
    room.area_sf,
  ]),
);

function positiveNumber(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** Saved admin values take precedence; reviewed inventory fills missing sizes. */
export function spaceAreaSquareFeet(space: Row) {
  if (
    space.workbook_area ||
    (space.workbook_metadata as Record<string, unknown> | undefined)
      ?.source_file
  )
    return positiveNumber(space.area_sf);
  const explicitSquareFeet = positiveNumber(space.area_sf);
  if (explicitSquareFeet !== null) return explicitSquareFeet;
  const squareMetres = positiveNumber(space.area);
  if (squareMetres !== null)
    return Math.round(squareMetres * SQUARE_FEET_PER_SQUARE_METRE);
  const roomNumber = String(space.office_number || space.name || "")
    .trim()
    .toLowerCase();
  return positiveNumber(inventoryAreaByRoom.get(roomNumber));
}

export function spaceAreaLabel(space: Row) {
  const squareFeet = spaceAreaSquareFeet(space);
  return squareFeet === null
    ? t("Size not available")
    : t("{{value0}} sq ft", {
        value0: squareFeet.toLocaleString(i18n.language),
      });
}

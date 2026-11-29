import type { Row } from "./types";

export function floorDisplayName(floor?: Partial<Row> | null) {
  const storedName = String(floor?.name || "").trim();
  const isConnectLabsFloor =
    Number(floor?.floor_number) === 7 || /^level\s*0?7$/i.test(storedName);

  return isConnectLabsFloor ? "ConnectLabs" : storedName || "Floor";
}

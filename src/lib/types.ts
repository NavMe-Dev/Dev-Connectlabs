export const WORKSPACE_ROLE = "Superadmin" as const;
export type Entity =
  | "buildings"
  | "floors"
  | "scans"
  | "spaces"
  | "companies"
  | "equipment"
  | "markers"
  | "occupancies"
  | "space_categories"
  | "space_types";
export type Row = {
  id: string;
  name?: string;
  building_id?: string;
  floor_id?: string;
  scan_id?: string;
  space_id?: string;
  company_id?: string;
  owner_id?: string;
  model_id?: string;
  original_url?: string;
  status?: string;
  type?: string;
  category?: string | null;
  description?: string;
  created_at?: string;
  updated_at?: string;
  [key: string]: unknown;
};
export const spaceTypes = [
  "Private office",
  "Shared office",
  "Dedicated desk",
  "Hot desk zone",
  "Meeting room",
  "Conference room",
  "Coworking area",
  "Other",
];
export const statuses = ["Available", "Occupied", "Reserved", "Common"];

import { readFileSync } from "node:fs";
import postgres from "postgres";

const env = Object.fromEntries(readFileSync(new URL("../.env.migration.local", import.meta.url), "utf8")
  .split(/\r?\n/).filter((line) => line && !line.startsWith("#"))
  .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, "")]));
if (!new URL(env.PROD_DB_URL).username.includes("mrlljcfrybwwhdcbouqr"))
  throw new Error("PROD project reference mismatch");
const tables = [
  "spatial_buildings", "spatial_building_experiences", "spatial_floors", "spatial_scans",
  "spatial_scan_floors", "spatial_spaces", "spatial_blueprints", "spatial_room_polygons",
  "spatial_room_viewpoints", "spatial_markers", "spatial_equipment", "spatial_companies",
  "spatial_occupancies", "spatial_space_categories", "spatial_space_types", "spatial_amenities",
  "spatial_desks", "guided_tours", "guided_tour_versions", "guided_tour_stops",
  "guided_tour_translations", "guided_tour_viewpoints", "guided_tour_actions",
  "guided_tour_camera_cues", "guided_tour_media", "guided_tour_pois",
];
const sql = postgres(env.PROD_DB_URL, { ssl: "require", max: 1 });
try {
  const summary = [];
  for (const table of tables) {
    const rows = await sql`select * from public.${sql(table)}`;
    const encoded = JSON.stringify(rows);
    summary.push({ table, rows: rows.length, email_matches: (encoded.match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g) || []).length,
      prod_ref_matches: encoded.split("mrlljcfrybwwhdcbouqr").length-1,
      tours_bucket_matches: (encoded.match(/"(?:storage_bucket|published_storage_bucket)":"tours"/g) || []).length,
      bytes: Buffer.byteLength(encoded) });
  }
  console.log(JSON.stringify(summary));
} catch (error) { console.log(JSON.stringify({ error_code:error.code||error.name })); }
finally { await sql.end(); }

import { readFileSync } from "node:fs";
import postgres from "postgres";

const file = readFileSync(new URL("../.env.migration.local", import.meta.url), "utf8");
const config = Object.fromEntries(
  file.split(/\r?\n/).filter((line) => line && !line.startsWith("#")).map((line) => {
    const i = line.indexOf("=");
    if (i < 1) throw new Error("Invalid migration environment line");
    return [line.slice(0, i), line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "")];
  }),
);

for (const [label, key, ref] of [
  ["PROD", "PROD_DB_URL", "mrlljcfrybwwhdcbouqr"],
  ["DEV", "DEV_DB_URL", "ussfjlncodrbnwcwjrnc"],
]) {
  const value = config[key];
  const parsed = value && new URL(value);
  if (!parsed || !parsed.username.includes(ref))
    throw new Error(`${label} connection project reference mismatch`);
  const sql = postgres(value, { ssl: "require", connect_timeout: 8, max: 1 });
  try {
    const [identity] = await sql`select current_database() as database, current_user as role, pg_database_size(current_database()) as database_bytes`;
    const tables = await sql`
      select n.nspname as schema, c.relname as table_name, c.reltuples::bigint as estimated_rows,
             pg_total_relation_size(c.oid) as total_bytes
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r','p') and n.nspname in ('public','spatial_private')
      order by n.nspname, c.relname`;
    console.log(JSON.stringify({ project: label, connected: true, identity, table_count: tables.length, tables }));
  } catch (error) {
    console.log(JSON.stringify({ project: label, connected: false, error_code: error.code || error.name }));
  } finally {
    await sql.end();
  }
}

import { readFileSync } from "node:fs";
import postgres from "postgres";

const env = Object.fromEntries(readFileSync(new URL("../.env.migration.local", import.meta.url), "utf8")
  .split(/\r?\n/).filter((line) => line && !line.startsWith("#"))
  .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, "")]));
if (!new URL(env.DEV_DB_URL).username.includes("ussfjlncodrbnwcwjrnc"))
  throw new Error("DEV project reference mismatch");
const sql = postgres(env.DEV_DB_URL, { ssl: "require", connect_timeout: 8, max: 1 });
try {
  const extensions = await sql`select extname from pg_extension order by extname`;
  const migrations = await sql`select to_regclass('supabase_migrations.schema_migrations') as relation`;
  const buckets = await sql`select id from storage.buckets order by id`;
  const tables = await sql`select n.nspname as schema, c.relname as name from pg_class c
    join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p')
    and n.nspname in ('public','spatial_private') order by 1,2`;
  const [version] = await sql`select current_setting('server_version') as version`;
  console.log(JSON.stringify({ project: "ussfjlncodrbnwcwjrnc", version: version.version,
    extensions: extensions.map(x=>x.extname), migration_relation: migrations[0].relation,
    buckets: buckets.map(x=>x.id), application_tables: tables }));
} catch (error) {
  console.log(JSON.stringify({ project: "ussfjlncodrbnwcwjrnc", error_code: error.code || error.name }));
} finally { await sql.end(); }

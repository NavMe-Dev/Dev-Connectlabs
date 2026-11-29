import { readFileSync } from "node:fs";
import postgres from "postgres";

const env = Object.fromEntries(readFileSync(new URL("../.env.migration.local", import.meta.url), "utf8")
  .split(/\r?\n/).filter((line) => line && !line.startsWith("#"))
  .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, "")]));
if (!new URL(env.PROD_DB_URL).username.includes("mrlljcfrybwwhdcbouqr"))
  throw new Error("Source project reference mismatch");
const sql = postgres(env.PROD_DB_URL, { ssl: "require", connect_timeout: 8, max: 1 });
try {
  const tables = await sql`select n.nspname as schema, c.relname as name from pg_class c
    join pg_namespace n on n.oid=c.relnamespace where c.relkind in ('r','p')
    and n.nspname in ('public','spatial_private') order by 1,2`;
  const counts = [];
  for (const table of tables) {
    const [row] = await sql.unsafe(`select count(*)::bigint as n from "${table.schema}"."${table.name}"`);
    counts.push({ table: `${table.schema}.${table.name}`, rows: row.n });
  }
  const [size] = await sql`select pg_database_size(current_database()) as bytes`;
  const buckets = await sql`select b.id, b.public, count(o.id)::bigint as objects,
    coalesce(sum(nullif(o.metadata->>'size','')::bigint),0)::bigint as metadata_bytes
    from storage.buckets b left join storage.objects o on o.bucket_id=b.id
    group by b.id,b.public order by b.id`;
  const [objects] = await sql`select
    (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','spatial_private')) as functions,
    (select count(*) from pg_policies where schemaname in ('public','storage')) as policies,
    (select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','spatial_private','storage','auth')) as custom_triggers`;
  const extensions = await sql`select extname from pg_extension order by extname`;
  let migrations;
  try { const [m] = await sql`select count(*)::bigint as n from supabase_migrations.schema_migrations`; migrations=m.n; }
  catch { migrations="unavailable"; }
  console.log(JSON.stringify({ source:"mrlljcfrybwwhdcbouqr", database_bytes:size.bytes, counts, buckets, objects, extensions:extensions.map(x=>x.extname), migrations }));
} catch (error) {
  console.log(JSON.stringify({ source:"mrlljcfrybwwhdcbouqr", error_code:error.code||error.name }));
} finally { await sql.end(); }

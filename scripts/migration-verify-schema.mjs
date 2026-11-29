import { readFileSync } from "node:fs";
import postgres from "postgres";

const env = Object.fromEntries(readFileSync(new URL("../.env.migration.local", import.meta.url), "utf8")
  .split(/\r?\n/).filter((line) => line && !line.startsWith("#"))
  .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, "")]));
async function inspect(label, key, ref) {
  const url = new URL(env[key]);
  if (!url.username.includes(ref)) throw new Error(`${label} target mismatch`);
  const sql = postgres(env[key], { ssl: "require", connect_timeout: 8, max: 1 });
  try {
    const tables = await sql`select n.nspname||'.'||c.relname as name, c.relrowsecurity as rls
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where c.relkind in ('r','p') and n.nspname in ('public','spatial_private') order by 1`;
    const policies = await sql`select schemaname||'.'||tablename||'.'||policyname as name
      from pg_policies where schemaname in ('public','storage') order by 1`;
    const [m] = await sql`select count(*)::int as n from supabase_migrations.schema_migrations`;
    const [db] = await sql`select pg_database_size(current_database()) as bytes`;
    const buckets = await sql`select id from storage.buckets order by id`;
    const [counts] = await sql`select
      (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','spatial_private')) as functions,
      (select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname in ('public','spatial_private','storage','auth')) as custom_triggers`;
    return { label, tables, policies:policies.map(x=>x.name), migration_count:m.n,
      database_bytes:db.bytes, buckets:buckets.map(x=>x.id), counts };
  } finally { await sql.end(); }
}
const prod = await inspect("PROD","PROD_DB_URL","mrlljcfrybwwhdcbouqr");
const dev = await inspect("DEV","DEV_DB_URL","ussfjlncodrbnwcwjrnc");
const names = (x) => new Set(x.map(y => typeof y === "string" ? y : y.name));
const difference = (a,b) => [...names(a)].filter(x=>!names(b).has(x));
console.log(JSON.stringify({
  prod: { ...prod, tables: prod.tables.length, policies:prod.policies.length },
  dev: { ...dev, tables: dev.tables.length, policies:dev.policies.length },
  tables_missing_in_dev:difference(prod.tables,dev.tables),
  tables_extra_in_dev:difference(dev.tables,prod.tables),
  rls_mismatches:prod.tables.filter(t=>dev.tables.some(d=>d.name===t.name&&d.rls!==t.rls)).map(t=>t.name),
  policies_missing_in_dev:difference(prod.policies,dev.policies),
  policies_extra_in_dev:difference(dev.policies,prod.policies),
}));

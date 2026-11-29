import { readFileSync } from "node:fs";
import postgres from "postgres";

const env = Object.fromEntries(readFileSync(new URL("../.env.migration.local", import.meta.url), "utf8")
  .split(/\r?\n/).filter((line) => line && !line.startsWith("#"))
  .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, "")]));
for (const [key, ref] of [["PROD_DB_URL","mrlljcfrybwwhdcbouqr"],["DEV_DB_URL","ussfjlncodrbnwcwjrnc"]])
  if (!new URL(env[key]).username.includes(ref)) throw new Error(`${key} project reference mismatch`);
const apply = process.argv.includes("--apply");
const tables = [
  "spatial_buildings", "spatial_building_experiences", "spatial_floors", "spatial_scans",
  "spatial_scan_floors", "spatial_spaces", "spatial_blueprints", "spatial_room_polygons",
  "spatial_room_viewpoints", "spatial_markers", "spatial_equipment", "spatial_companies",
  "spatial_occupancies", "spatial_space_categories", "spatial_space_types", "spatial_amenities",
  "spatial_desks", "guided_tours", "guided_tour_versions", "guided_tour_stops",
  "guided_tour_translations", "guided_tour_viewpoints", "guided_tour_actions",
  "guided_tour_camera_cues", "guided_tour_media", "guided_tour_pois",
];
const userColumns = new Set(["owner_id","created_by","updated_by","approved_by","reviewed_by","archived_by"]);
const source = postgres(env.PROD_DB_URL, { ssl:"require", connect_timeout:8, max:1 });
const target = postgres(env.DEV_DB_URL, { ssl:"require", connect_timeout:8, max:1 });
const quote = (x) => `"${x.replaceAll('"','""')}"`;
try {
  const devUsers = await target`select id from auth.users order by created_at`;
  if (devUsers.length !== 1) throw new Error("Expected exactly one DEV-only Auth user");
  const devUser = devUsers[0].id;
  const oldUsers = (await source`select id from auth.users`).map(x=>x.id);
  const companies = await source`select id,name,contact_name,contact_email,contact_phone from public.spatial_companies order by id`;
  const aliases = new Map(companies.map((x,i)=>[x.id,`DEV Company ${String(i+1).padStart(2,'0')}`]));
  const companyNames = companies.map(x=>x.name).filter(x=>x && x.length>3).sort((a,b)=>b.length-a.length);
  const contactValues = companies.flatMap(x=>[x.contact_name,x.contact_email,x.contact_phone]).filter(x=>x && x.length>3);
  const replaceCompanyNames = (value) => {
    if (typeof value === "string") {
      for (const name of companyNames) value=value.replaceAll(name,"DEV Company");
      return value;
    }
    if (Array.isArray(value)) return value.map(replaceCompanyNames);
    if (value && typeof value === "object" && !(value instanceof Date))
      return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,replaceCompanyNames(v)]));
    return value;
  };
  const data = new Map();
  let bytes = 0;
  for (const table of tables) {
    const rows = await source`select * from public.${source(table)}`;
    const sanitized = rows.map(original => {
      const row = { ...original };
      for (const key of userColumns) if (row[key]) row[key]=devUser;
      if (table === "spatial_companies") {
        const alias=aliases.get(row.id);
        Object.assign(row,{name:alias,public_display_name:alias,contact_name:"DEV Contact",
          contact_email:`dev-company-${alias.slice(-2)}@example.invalid`,contact_phone:"",
          description:"",public_description:false,website:null,logo:null,public_logo_url:null,
          branding_source:null,public_branding:false});
      }
      if (table === "spatial_spaces") {
        row.inventory_member_label=null;
        row.workbook_metadata={};
        for (const key of Object.keys(row)) if (typeof row[key]==="string" || (row[key] && typeof row[key]==="object" && !(row[key] instanceof Date)))
          row[key]=replaceCompanyNames(row[key]);
      }
      if (table === "spatial_desks") { row.member_label=null;row.source_metadata={}; }
      if (table === "spatial_occupancies") row.private_notes="";
      if (table === "spatial_equipment") { row.private_notes="";row.source_metadata={}; }
      if (table === "spatial_building_experiences") row.google_maps_enabled=false;
      return row;
    });
    const encoded=JSON.stringify(sanitized);
    for (const value of [...oldUsers,...contactValues])
      if (value && encoded.includes(value)) throw new Error(`Unsanitized source identifier or contact value in ${table}`);
    if (encoded.includes("mrlljcfrybwwhdcbouqr")) throw new Error(`PROD URL found in ${table}`);
    if (/"(?:storage_bucket|published_storage_bucket)":"tours"/.test(encoded))
      throw new Error(`Excluded tours bucket referenced in ${table}`);
    const realEmails=(encoded.match(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g)||[])
      .filter(x=>!x.endsWith("@example.invalid"));
    if (realEmails.length) throw new Error(`Email address remains in ${table}`);
    data.set(table,sanitized);
    bytes+=Buffer.byteLength(encoded);
    console.log(JSON.stringify({table,rows:sanitized.length}));
  }
  console.log(JSON.stringify({mode:apply?"apply":"preview",table_count:tables.length,total_rows:[...data.values()].reduce((n,x)=>n+x.length,0),sanitized_json_bytes:bytes}));
  if (!apply) process.exitCode=0;
  else {
    const current = await target`select n.nspname,c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where c.relkind in ('r','p') and n.nspname='public' and c.relname = any(${tables})`;
    if (current.length !== tables.length) throw new Error("DEV table inventory mismatch");
    for (const table of tables) {
      const [row]=await target.unsafe(`select count(*)::int as n from public.${quote(table)}`);
      if (row.n) throw new Error(`DEV table ${table} is not empty`);
    }
    await target.begin(async tx => {
      await tx`set local session_replication_role=replica`;
      for (const table of tables) {
        const rows=data.get(table);
        if (!rows.length) continue;
        const keys=Object.keys(rows[0]);
        let batch=[],batchBytes=0;
        const flush=async()=>{
          if(!batch.length)return;
          const values=[];
          const tuples=batch.map(row=>`(${keys.map((key)=>{
            const v=row[key];
            values.push(v);
            return `$${values.length}`;
          }).join(',')})`);
          await tx.unsafe(`insert into public.${quote(table)} (${keys.map(quote).join(',')}) values ${tuples.join(',')}`,values);
          batch=[];batchBytes=0;
        };
        for(const row of rows){
          const rowBytes=Buffer.byteLength(JSON.stringify(row));
          if(batch.length && (batch.length>=30 || batchBytes+rowBytes>600000))await flush();
          batch.push(row);batchBytes+=rowBytes;
        }
        await flush();
        console.log(`inserted ${table}: ${rows.length}`);
      }
      const constraints=await tx`
        select child.relname as child_table, parent_ns.nspname as parent_schema,parent.relname as parent_table,
          array_agg(child_att.attname order by keys.ord) as child_columns,
          array_agg(parent_att.attname order by keys.ord) as parent_columns
        from pg_constraint con
        join pg_class child on child.oid=con.conrelid
        join pg_namespace child_ns on child_ns.oid=child.relnamespace
        join pg_class parent on parent.oid=con.confrelid
        join pg_namespace parent_ns on parent_ns.oid=parent.relnamespace
        join lateral unnest(con.conkey,con.confkey) with ordinality as keys(child_num,parent_num,ord) on true
        join pg_attribute child_att on child_att.attrelid=child.oid and child_att.attnum=keys.child_num
        join pg_attribute parent_att on parent_att.attrelid=parent.oid and parent_att.attnum=keys.parent_num
        where con.contype='f' and child_ns.nspname='public'
        group by con.oid,child.relname,parent_ns.nspname,parent.relname`;
      for(const fk of constraints){
        const join=fk.child_columns.map((c,i)=>`c.${quote(c)}=p.${quote(fk.parent_columns[i])}`).join(' and ');
        const present=fk.child_columns.map(c=>`c.${quote(c)} is not null`).join(' and ');
        const [row]=await tx.unsafe(`select count(*)::int as n from public.${quote(fk.child_table)} c left join ${quote(fk.parent_schema)}.${quote(fk.parent_table)} p on ${join} where ${present} and p.${quote(fk.parent_columns[0])} is null`);
        if(row.n)throw new Error(`Foreign key orphan in ${fk.child_table}: ${row.n}`);
      }
      console.log(`foreign_keys_checked ${constraints.length}`);
    });
    console.log("sanitized_import_committed");
  }
} catch(error) {
  console.log(JSON.stringify({status:"failed",error_code:error.code||error.name,message:error.message?.replace(/postgresql:\/\/\S+/g,"[REDACTED]")}));
  process.exitCode=1;
} finally { await Promise.all([source.end(),target.end()]); }

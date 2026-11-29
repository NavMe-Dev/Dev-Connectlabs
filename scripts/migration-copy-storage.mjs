import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";

function envFile(path) {
  return Object.fromEntries(readFileSync(new URL(path, import.meta.url), "utf8")
    .split(/\r?\n/).filter(line=>line && !line.startsWith("#"))
    .map(line=>[line.slice(0,line.indexOf("=")),line.slice(line.indexOf("=")+1).trim().replace(/^['"]|['"]$/g,"")]));
}
const db=envFile("../.env.migration.local");
const secrets=envFile("../.env.migration.storage.local");
if (!new URL(db.PROD_DB_URL).username.includes("mrlljcfrybwwhdcbouqr") ||
    !new URL(db.DEV_DB_URL).username.includes("ussfjlncodrbnwcwjrnc"))
  throw new Error("Database project reference mismatch");
if (!secrets.PROD_SUPABASE_SECRET_KEY || !secrets.DEV_SUPABASE_SECRET_KEY)
  throw new Error("Set both Storage secret keys in .env.migration.storage.local");
const apply=process.argv.includes("--apply");
const old=postgres(db.PROD_DB_URL,{ssl:"require",max:1});
const next=postgres(db.DEV_DB_URL,{ssl:"require",max:1});
const prod=createClient("https://mrlljcfrybwwhdcbouqr.supabase.co",secrets.PROD_SUPABASE_SECRET_KEY,{auth:{persistSession:false}});
const dev=createClient("https://ussfjlncodrbnwcwjrnc.supabase.co",secrets.DEV_SUPABASE_SECRET_KEY,{auth:{persistSession:false}});
try {
  const source=await old`select bucket_id,name,metadata from storage.objects
    where bucket_id in ('guided-tour-audio','guided-tour-drafts','guided-tour-published','spatial-images','spatial-models')
    order by bucket_id,name`;
  const existing=await next`select bucket_id,name from storage.objects`;
  if(existing.length)throw new Error("DEV Storage is not empty; refusing to overwrite files");
  const sourceUsers=(await old`select id from auth.users`).map(x=>x.id);
  for(const object of source){
    if (sourceUsers.some(id=>object.name.includes(id)) || /[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/.test(object.name))
      throw new Error("A Storage path contains a source user identifier or email");
  }
  const summary=Object.values(Object.groupBy(source,x=>x.bucket_id)).map(group=>({
    bucket:group[0].bucket_id,files:group.length,
    metadata_bytes:group.reduce((n,x)=>n+Number(x.metadata?.size||0),0),
  }));
  console.log(JSON.stringify({mode:apply?"apply":"preview",summary,tours_excluded:true}));
  if(apply){
    for(const group of Object.values(Object.groupBy(source,x=>x.bucket_id))){
      const bucket=group[0].bucket_id;
      for(const object of group){
        const {data,error}=await prod.storage.from(bucket).download(object.name);
        if(error || !data)throw new Error(`Download failed in ${bucket}: ${error?.statusCode||error?.name||"unknown"}`);
        const bytes=Buffer.from(await data.arrayBuffer());
        const expected=Number(object.metadata?.size||0);
        if(expected && bytes.length!==expected)throw new Error(`Downloaded size mismatch in ${bucket}`);
        const uploaded=await dev.storage.from(bucket).upload(object.name,bytes,{
          contentType:object.metadata?.mimetype||"application/octet-stream",upsert:false,
        });
        if(uploaded.error)throw new Error(`Upload failed in ${bucket}: ${uploaded.error.statusCode||uploaded.error.name||"unknown"}`);
      }
      console.log(JSON.stringify({bucket,copied:group.length}));
    }
    const copied=await next`select bucket_id,count(*)::int as files,
      coalesce(sum(nullif(metadata->>'size','')::bigint),0)::bigint as bytes
      from storage.objects group by bucket_id order by bucket_id`;
    console.log(JSON.stringify({verified:copied}));
  }
} catch(error) {
  console.log(JSON.stringify({status:"failed",code:error.code||error.name,message:error.message?.replace(/postgresql:\/\/\S+/g,"[REDACTED]")}));
  process.exitCode=1;
} finally { await Promise.all([old.end(),next.end()]); }

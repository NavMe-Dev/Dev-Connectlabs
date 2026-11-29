import { readFileSync, writeFileSync } from "node:fs";
const inv = JSON.parse(
  readFileSync("data/pearl-workbook-inventory.json", "utf8"),
);
const brands = JSON.parse(
  readFileSync("data/pearl-company-branding.json", "utf8"),
);
const q = (v) =>
  v == null ? "null" : "'" + String(v).replaceAll("'", "''") + "'";
const json = (v) => q(JSON.stringify(v)) + "::jsonb";
const sql = `-- Generated workbook import; explicit owner-requested reconciliation, no history deletion.
begin;
set local lock_timeout='5s';
create temporary table workbook_import(data jsonb,brands jsonb) on commit drop;
insert into workbook_import values(${json(inv)},${json(brands)});
do $$
declare bid uuid;fid uuid;sid uuid;entry jsonb;br jsonb;sp uuid;cid uuid;eid uuid;display text;norm text;raw text;rowcount integer;company_name text;
begin
 select count(distinct building_id) into rowcount from public.spatial_scans where model_id='dAEG5d4UhFo';
 if rowcount<>1 then raise exception 'Expected one reviewed workbook building'; end if;
 select building_id,id into bid,sid from public.spatial_scans where model_id='dAEG5d4UhFo' limit 1;
 select id into strict fid from public.spatial_floors where building_id=bid and floor_number=7;
 if exists(select 1 from public.spatial_spaces where building_id=bid group by upper(btrim(office_number)) having count(*)>1) then raise exception 'Duplicate space identifiers require review'; end if;
 if exists(select 1 from public.spatial_spaces s,workbook_import w,jsonb_array_elements(w.data->'spaces') e where s.building_id=bid and upper(btrim(s.office_number))=upper(e->>'number') and s.archived_at is not null) then raise exception 'Archived workbook identity requires review'; end if;
 for br in select value from workbook_import,jsonb_array_elements(brands) loop
  display=br->>'display_name';norm=regexp_replace(lower(display),'[^a-z0-9]','','g');
  select id into cid from public.spatial_companies where building_id=bid and (regexp_replace(lower(name),'[^a-z0-9]','','g')=norm or regexp_replace(lower(name),'[^a-z0-9]','','g')=regexp_replace(lower(br->>'workbook_name'),'[^a-z0-9]','','g')) order by created_at limit 1;
  if cid is null then insert into public.spatial_companies(building_id,name,public_display_name,public_published) values(bid,display,display,true) returning id into cid; end if;
  update public.spatial_companies set public_display_name=display,public_published=true,website=coalesce(br->>'website',website),public_logo_url=coalesce(br->>'public_logo_url',public_logo_url),public_branding=(br->>'public_logo_url' is not null),branding_source=br->>'source' where id=cid;
 end loop;
 for entry in select value from workbook_import,jsonb_array_elements(data->'spaces') loop
  select id into sp from public.spatial_space_categories where building_id=bid and lower(name)=lower(entry->>'category');
  if sp is null then insert into public.spatial_space_categories(building_id,name) values(bid,entry->>'category') returning id into sp;
  else update public.spatial_space_categories set name=entry->>'category',is_active=true where id=sp; end if;
  insert into public.spatial_space_types(building_id,category_id,name) values(bid,sp,entry->>'type') on conflict do nothing;
  raw=nullif(entry->>'member','');cid=null;
  select value into br from workbook_import,jsonb_array_elements(brands) b(value) where value->>'workbook_name'=raw;
  if br is not null then select id into cid from public.spatial_companies where building_id=bid and public_display_name=br->>'display_name' and archived_at is null order by created_at limit 1; end if;
  select id into sp from public.spatial_spaces where building_id=bid and upper(btrim(office_number))=upper(entry->>'number');
  if sp is null then
   insert into public.spatial_spaces(building_id,floor_id,name,office_number,type,status,category) values(bid,fid,entry->>'number',entry->>'number',entry->>'type',entry->>'status',entry->>'category') returning id into sp;
  end if;
  update public.spatial_spaces set name=case when office_number in ('R701','R702') then entry->>'type' else name end,category=entry->>'category',type=entry->>'type',status=entry->>'status',occupancy_source='inventory',floor_id=coalesce(floor_id,fid),
   area_sf=(entry->>'area_sf')::numeric,area=coalesce((entry->>'area_sf')::numeric/10.7639104167,0),
   workbook_metadata=entry||jsonb_build_object('source_file',(select data->'report'->>'source_file' from workbook_import),'sha256',(select data->'report'->>'sha256' from workbook_import)),
   inventory_member_label=raw,inventory_company_id=cid,public_published=true,public_occupancy=true,public_company=(raw is not null or entry->>'category'='Shared Work Space') where id=sp;
 end loop;
 update public.spatial_spaces s set public_published=false where building_id=bid and (floor_id=fid or floor_id is null) and not exists(select 1 from workbook_import w,jsonb_array_elements(w.data->'spaces') e where upper(e->>'number')=upper(btrim(s.office_number)));
 for entry in select value from workbook_import,jsonb_array_elements(data->'desks') loop
  select id into sp from public.spatial_spaces where building_id=bid and office_number=entry->>'space';
  cid=null;raw=entry->>'member';select value into br from workbook_import,jsonb_array_elements(brands) b(value) where value->>'workbook_name'=raw;
  if br is not null then select id into cid from public.spatial_companies where building_id=bid and public_display_name=br->>'display_name' and archived_at is null order by created_at limit 1;end if;
  insert into public.spatial_desks(building_id,space_id,desk_number,company_id,member_label,status,availability_verified,public_published,source_metadata)
  values(bid,sp,(entry->>'number')::int,cid,raw,entry->>'status',(entry->>'availability_verified')::boolean,true,entry)
  on conflict(space_id,desk_number) do update set company_id=excluded.company_id,member_label=excluded.member_label,status=excluded.status,availability_verified=excluded.availability_verified,public_published=true,source_metadata=excluded.source_metadata;
 end loop;
 for entry in select value from workbook_import,jsonb_array_elements(data->'equipment') loop
  select id into sp from public.spatial_spaces where building_id=bid and office_number=entry->>'space';
  select id into eid from public.spatial_equipment where building_id=bid and space_id=sp and lower(btrim(name))=lower(btrim(entry->>'name')) order by created_at limit 1;
  if eid is null then
   insert into public.spatial_equipment(building_id,floor_id,scan_id,model_id,space_id,matterport_tag_id,name) values(bid,fid,sid,'dAEG5d4UhFo',sp,'connectlabs:workbook:'||md5(entry->>'space'||':'||(entry->>'name')),entry->>'name') returning id into eid;
  end if;
  update public.spatial_equipment set manufacturer=entry->>'manufacturer',equipment_model=entry->>'model',inventory_key=entry->>'space'||':'||(entry->>'name'),keywords=array[entry->>'manufacturer',entry->>'model'],review_status='Approved',public_published=true,visible=true,source_metadata=source_metadata||jsonb_build_object('workbook',entry) where id=eid;
 end loop;
 update public.spatial_equipment e set public_published=false where e.building_id=bid and not exists(select 1 from workbook_import w,jsonb_array_elements(w.data->'equipment') x where x->>'name'=e.name and exists(select 1 from public.spatial_spaces s where s.id=e.space_id and s.office_number=x->>'space'));
 update public.spatial_room_polygons p set space_id=s.id,revision=p.revision+1 from public.spatial_spaces s where p.building_id=bid and p.approved and p.space_id is null and s.building_id=bid and s.public_published and lower(btrim(p.room_number))=lower(btrim(s.office_number));
end $$;
commit;
`;
writeFileSync("scripts/reconcile-pearl-workbook.sql", sql);

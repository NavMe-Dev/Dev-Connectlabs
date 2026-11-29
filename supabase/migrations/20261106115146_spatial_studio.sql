-- Spatial Studio only; no unrelated application tables are altered.
begin;
create schema if not exists spatial_private;
revoke all on schema spatial_private from public;
grant usage on schema spatial_private to authenticated;
create extension if not exists btree_gist with schema extensions;
create table public.spatial_profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 name text not null default '', created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.spatial_buildings (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id),
 name text not null check(length(trim(name)) between 1 and 160), description text not null default '',
 address text not null default '', city text not null default '', state text not null default '', country text not null default '', postal_code text not null default '',
 total_floors integer not null default 0 check(total_floors >= 0), image text,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.spatial_building_members (
 id uuid primary key default gen_random_uuid(), building_id uuid not null references public.spatial_buildings on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade, role text not null check(role in ('Owner','Manager','Viewer')),
 unique(building_id,user_id), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
-- Narrow internal lookup avoids recursive member policies. Fixed search_path, no dynamic SQL,
-- derives identity only from auth.uid(), and is executable only by authenticated callers.
create function spatial_private.can_access(bid uuid, write_access boolean default false, owner_only boolean default false)
returns boolean language sql stable security definer set search_path = '' as $$
 select auth.uid() is not null and exists (
 select 1 from public.spatial_buildings b where b.id=bid and
 (b.owner_id=auth.uid() or (not owner_only and exists (
 select 1 from public.spatial_building_members m where m.building_id=b.id and m.user_id=auth.uid()
 and (not write_access or m.role in ('Owner','Manager'))))))
$$;
revoke all on function spatial_private.can_access(uuid,boolean,boolean) from public;
grant execute on function spatial_private.can_access(uuid,boolean,boolean) to authenticated;
create table public.spatial_floors (
 id uuid primary key default gen_random_uuid(), building_id uuid not null references public.spatial_buildings on delete cascade,
 name text not null check(length(trim(name)) between 1 and 160), floor_number integer not null,
 display_order integer not null default 0, description text not null default '', image text,
 status text not null default 'Available' check(status in ('Available','Maintenance','Inactive')),
 unique(id,building_id), unique(building_id,floor_number),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.spatial_scans (
 id uuid primary key default gen_random_uuid(), building_id uuid not null references public.spatial_buildings on delete cascade,
 name text not null check(length(trim(name)) between 1 and 160), model_id text not null check(model_id ~ '^[A-Za-z0-9]{11}$'),
 original_url text not null check(original_url ~ '^https://(my.matterport.com|my.matterportvr.cn)/show/?\?'), description text not null default '',
 unique(id,building_id), unique(building_id,model_id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.spatial_scan_floors (
 id uuid primary key default gen_random_uuid(), building_id uuid not null references public.spatial_buildings on delete cascade,
 scan_id uuid not null, floor_id uuid not null,
 foreign key(scan_id,building_id) references public.spatial_scans(id,building_id) on delete cascade,
 foreign key(floor_id,building_id) references public.spatial_floors(id,building_id) on delete cascade,
 unique(scan_id,floor_id), unique(scan_id,floor_id,building_id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.spatial_spaces (
 id uuid primary key default gen_random_uuid(), building_id uuid not null references public.spatial_buildings on delete cascade,
 floor_id uuid not null, name text not null check(length(trim(name)) between 1 and 160), office_number text not null default '',
 type text not null check(type in ('Private office','Shared office','Dedicated desk','Hot desk zone','Meeting room','Conference room','Coworking area','Other')),
 status text not null default 'Available' check(status in ('Available','Occupied','Reserved','Maintenance','Inactive')),
 area numeric not null default 0 check(area>=0), capacity integer not null default 1 check(capacity>=0),
 description text not null default '', amenities text[] not null default '{}', photos text[] not null default '{}',
 monthly_rent numeric check(monthly_rent>=0),
 foreign key(floor_id,building_id) references public.spatial_floors(id,building_id) on delete cascade,
 unique(id,building_id), unique(id,floor_id,building_id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.spatial_markers (
 id uuid primary key default gen_random_uuid(), building_id uuid not null references public.spatial_buildings on delete cascade,
 scan_id uuid not null, space_id uuid not null, floor_id uuid not null, title text not null check(length(trim(title))>0),
 type text not null default 'Office' check(type in ('Office','Coworking')), visible boolean not null default true,
 position_x double precision not null, position_y double precision not null, position_z double precision not null,
 check(abs(position_x)<1000000 and abs(position_y)<1000000 and abs(position_z)<1000000),
 foreign key(scan_id,floor_id,building_id) references public.spatial_scan_floors(scan_id,floor_id,building_id) on delete cascade,
 foreign key(space_id,floor_id,building_id) references public.spatial_spaces(id,floor_id,building_id) on delete cascade,
 unique(scan_id,space_id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.spatial_companies (
 id uuid primary key default gen_random_uuid(), building_id uuid not null references public.spatial_buildings on delete cascade,
 name text not null check(length(trim(name)) between 1 and 160), description text not null default '',
 contact_name text not null default '', contact_email text not null default '', contact_phone text not null default '', logo text,
 status text not null default 'Active' check(status in ('Active','Inactive')), unique(id,building_id),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.spatial_occupancies (
 id uuid primary key default gen_random_uuid(), building_id uuid not null references public.spatial_buildings on delete cascade,
 space_id uuid not null, company_id uuid not null, starts_on date not null, ends_on date,
 check(ends_on is null or ends_on>starts_on),
 foreign key(space_id,building_id) references public.spatial_spaces(id,building_id) on delete cascade,
 foreign key(company_id,building_id) references public.spatial_companies(id,building_id) on delete cascade,
 exclude using gist(space_id with =, daterange(starts_on,ends_on,'[)') with &&),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create function spatial_private.updated_at() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at=now(); return new; end $$;
alter table public.spatial_profiles enable row level security;
grant select,insert,update,delete on public.spatial_profiles to authenticated;
create trigger set_updated_at before update on public.spatial_profiles for each row execute function spatial_private.updated_at();
create policy profiles_select on public.spatial_profiles for select to authenticated using (id=(select auth.uid()));
create policy profiles_insert on public.spatial_profiles for insert to authenticated with check (id=(select auth.uid()));
create policy profiles_update on public.spatial_profiles for update to authenticated using (id=(select auth.uid())) with check (id=(select auth.uid()));
create policy profiles_delete on public.spatial_profiles for delete to authenticated using (id=(select auth.uid()));
alter table public.spatial_buildings enable row level security;
grant select,insert,update,delete on public.spatial_buildings to authenticated;
create trigger set_updated_at before update on public.spatial_buildings for each row execute function spatial_private.updated_at();
create policy buildings_select on public.spatial_buildings for select to authenticated using (spatial_private.can_access(id));
create policy buildings_insert on public.spatial_buildings for insert to authenticated with check (owner_id=(select auth.uid()));
create policy buildings_update on public.spatial_buildings for update to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
create policy buildings_delete on public.spatial_buildings for delete to authenticated using (owner_id=(select auth.uid()));
alter table public.spatial_building_members enable row level security;
grant select,insert,update,delete on public.spatial_building_members to authenticated;
create trigger set_updated_at before update on public.spatial_building_members for each row execute function spatial_private.updated_at();
create policy building_members_select on public.spatial_building_members for select to authenticated using (spatial_private.can_access(building_id));
create policy building_members_insert on public.spatial_building_members for insert to authenticated with check (spatial_private.can_access(building_id,true,true));
create policy building_members_update on public.spatial_building_members for update to authenticated using (spatial_private.can_access(building_id,true,true)) with check (spatial_private.can_access(building_id,true,true));
create policy building_members_delete on public.spatial_building_members for delete to authenticated using (spatial_private.can_access(building_id,true,true));
create index on public.spatial_building_members(building_id);
alter table public.spatial_floors enable row level security;
grant select,insert,update,delete on public.spatial_floors to authenticated;
create trigger set_updated_at before update on public.spatial_floors for each row execute function spatial_private.updated_at();
create policy floors_select on public.spatial_floors for select to authenticated using (spatial_private.can_access(building_id));
create policy floors_insert on public.spatial_floors for insert to authenticated with check (spatial_private.can_access(building_id,true));
create policy floors_update on public.spatial_floors for update to authenticated using (spatial_private.can_access(building_id,true)) with check (spatial_private.can_access(building_id,true));
create policy floors_delete on public.spatial_floors for delete to authenticated using (spatial_private.can_access(building_id,true));
create index on public.spatial_floors(building_id);
alter table public.spatial_scans enable row level security;
grant select,insert,update,delete on public.spatial_scans to authenticated;
create trigger set_updated_at before update on public.spatial_scans for each row execute function spatial_private.updated_at();
create policy scans_select on public.spatial_scans for select to authenticated using (spatial_private.can_access(building_id));
create policy scans_insert on public.spatial_scans for insert to authenticated with check (spatial_private.can_access(building_id,true));
create policy scans_update on public.spatial_scans for update to authenticated using (spatial_private.can_access(building_id,true)) with check (spatial_private.can_access(building_id,true));
create policy scans_delete on public.spatial_scans for delete to authenticated using (spatial_private.can_access(building_id,true));
create index on public.spatial_scans(building_id);
alter table public.spatial_scan_floors enable row level security;
grant select,insert,update,delete on public.spatial_scan_floors to authenticated;
create trigger set_updated_at before update on public.spatial_scan_floors for each row execute function spatial_private.updated_at();
create policy scan_floors_select on public.spatial_scan_floors for select to authenticated using (spatial_private.can_access(building_id));
create policy scan_floors_insert on public.spatial_scan_floors for insert to authenticated with check (spatial_private.can_access(building_id,true));
create policy scan_floors_update on public.spatial_scan_floors for update to authenticated using (spatial_private.can_access(building_id,true)) with check (spatial_private.can_access(building_id,true));
create policy scan_floors_delete on public.spatial_scan_floors for delete to authenticated using (spatial_private.can_access(building_id,true));
create index on public.spatial_scan_floors(building_id);
alter table public.spatial_spaces enable row level security;
grant select,insert,update,delete on public.spatial_spaces to authenticated;
create trigger set_updated_at before update on public.spatial_spaces for each row execute function spatial_private.updated_at();
create policy spaces_select on public.spatial_spaces for select to authenticated using (spatial_private.can_access(building_id));
create policy spaces_insert on public.spatial_spaces for insert to authenticated with check (spatial_private.can_access(building_id,true));
create policy spaces_update on public.spatial_spaces for update to authenticated using (spatial_private.can_access(building_id,true)) with check (spatial_private.can_access(building_id,true));
create policy spaces_delete on public.spatial_spaces for delete to authenticated using (spatial_private.can_access(building_id,true));
create index on public.spatial_spaces(building_id);
alter table public.spatial_markers enable row level security;
grant select,insert,update,delete on public.spatial_markers to authenticated;
create trigger set_updated_at before update on public.spatial_markers for each row execute function spatial_private.updated_at();
create policy markers_select on public.spatial_markers for select to authenticated using (spatial_private.can_access(building_id));
create policy markers_insert on public.spatial_markers for insert to authenticated with check (spatial_private.can_access(building_id,true));
create policy markers_update on public.spatial_markers for update to authenticated using (spatial_private.can_access(building_id,true)) with check (spatial_private.can_access(building_id,true));
create policy markers_delete on public.spatial_markers for delete to authenticated using (spatial_private.can_access(building_id,true));
create index on public.spatial_markers(building_id);
alter table public.spatial_companies enable row level security;
grant select,insert,update,delete on public.spatial_companies to authenticated;
create trigger set_updated_at before update on public.spatial_companies for each row execute function spatial_private.updated_at();
create policy companies_select on public.spatial_companies for select to authenticated using (spatial_private.can_access(building_id));
create policy companies_insert on public.spatial_companies for insert to authenticated with check (spatial_private.can_access(building_id,true));
create policy companies_update on public.spatial_companies for update to authenticated using (spatial_private.can_access(building_id,true)) with check (spatial_private.can_access(building_id,true));
create policy companies_delete on public.spatial_companies for delete to authenticated using (spatial_private.can_access(building_id,true));
create index on public.spatial_companies(building_id);
alter table public.spatial_occupancies enable row level security;
grant select,insert,update,delete on public.spatial_occupancies to authenticated;
create trigger set_updated_at before update on public.spatial_occupancies for each row execute function spatial_private.updated_at();
create policy occupancies_select on public.spatial_occupancies for select to authenticated using (spatial_private.can_access(building_id));
create policy occupancies_insert on public.spatial_occupancies for insert to authenticated with check (spatial_private.can_access(building_id,true));
create policy occupancies_update on public.spatial_occupancies for update to authenticated using (spatial_private.can_access(building_id,true)) with check (spatial_private.can_access(building_id,true));
create policy occupancies_delete on public.spatial_occupancies for delete to authenticated using (spatial_private.can_access(building_id,true));
create index on public.spatial_occupancies(building_id);

create index on public.spatial_buildings(owner_id);
create index on public.spatial_building_members(user_id);
create index on public.spatial_spaces(floor_id);
create index on public.spatial_markers(scan_id);
create index on public.spatial_occupancies(company_id);
-- Invoker RPC: parent and all associations succeed or roll back together under RLS.
create function public.spatial_save_scan(scan_id uuid, bid uuid, scan_name text, model text, url text, notes text, floor_ids uuid[])
returns uuid language plpgsql security invoker set search_path='' as $$
declare sid uuid;
begin
 if not spatial_private.can_access(bid,true) then raise exception 'Access denied'; end if;
 if scan_id is null then
 insert into public.spatial_scans(building_id,name,model_id,original_url,description) values(bid,scan_name,model,url,notes) returning id into sid;
 else
 update public.spatial_scans set name=scan_name,description=notes,model_id=model,original_url=url where id=scan_id and building_id=bid returning id into sid;
 if sid is null then raise exception 'Scan unavailable'; end if;
 end if;
 delete from public.spatial_scan_floors sf where sf.scan_id=sid and not(sf.floor_id=any(floor_ids));
 insert into public.spatial_scan_floors(building_id,scan_id,floor_id) select bid,sid,f from unnest(floor_ids) f on conflict do nothing;
 return sid;
end $$;
revoke all on function public.spatial_save_scan(uuid,uuid,text,text,text,text,uuid[]) from public;
grant execute on function public.spatial_save_scan(uuid,uuid,text,text,text,text,uuid[]) to authenticated;
-- Private images: object names start with building UUID, all reads require building membership.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('spatial-images','spatial-images',false,5242880,array['image/jpeg','image/png','image/webp']) on conflict(id) do nothing;
create policy spatial_images_select on storage.objects for select to authenticated using (bucket_id='spatial-images' and spatial_private.can_access((storage.foldername(name))[1]::uuid));
create policy spatial_images_insert on storage.objects for insert to authenticated with check (bucket_id='spatial-images' and spatial_private.can_access((storage.foldername(name))[1]::uuid,true));
create policy spatial_images_update on storage.objects for update to authenticated using (bucket_id='spatial-images' and spatial_private.can_access((storage.foldername(name))[1]::uuid,true)) with check (bucket_id='spatial-images' and spatial_private.can_access((storage.foldername(name))[1]::uuid,true));
create policy spatial_images_delete on storage.objects for delete to authenticated using (bucket_id='spatial-images' and spatial_private.can_access((storage.foldername(name))[1]::uuid,true));
commit;

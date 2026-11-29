-- Ask Craig enquiries for ConnectLabs (mrlljcfrybwwhdcbouqr).
-- Approved and applied on 2026-11-11; filename matches hosted migration history.
-- Originally reviewed as pending-migrations/20261111162614_ask_craig_enquiries.sql.
-- No existing application rows, publication settings or Auth configuration change.
begin;

create table public.spatial_enquiries (
 id uuid primary key,
 building_id uuid not null references public.spatial_buildings(id) on delete cascade,
 scan_id uuid references public.spatial_scans(id) on delete set null,
 space_id uuid references public.spatial_spaces(id) on delete set null,
 room_number text,
 model_id text,
 source text not null check (source in ('general','space')),
 first_name text not null check (length(trim(first_name)) between 1 and 100),
 last_name text not null check (length(trim(last_name)) between 1 and 100),
 company text not null check (length(trim(company)) between 1 and 200),
 email text not null check (length(email) between 3 and 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
 phone text not null default '' check (length(phone) <= 40),
 interest text not null check (interest in ('General Information','Leasing Information','Taking a Tour','Media Inquiry')),
 referral text not null check (referral in ('Broker','Event','Internet Search','Social Media','Word of Mouth','Other')),
 message text not null check (length(trim(message)) between 1 and 5000),
 -- The verified reference has no consent/marketing field. Never invent consent.
 consent jsonb check (consent is null),
 status text not null default 'new' check (status in ('new','contacted','closed')),
 request_hash text not null check (request_hash ~ '^[0-9a-f]{64}$'),
 submitted_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
comment on table public.spatial_enquiries is
 'Private Ask Craig contact submissions. Public submission is available only through the validated Edge Function; no email delivery or marketing subscription is implied.';
create index spatial_enquiries_building_submitted on public.spatial_enquiries(building_id, submitted_at desc, id desc);
create index spatial_enquiries_space on public.spatial_enquiries(space_id) where space_id is not null;
create index spatial_enquiries_scan on public.spatial_enquiries(scan_id) where scan_id is not null;
create trigger set_updated_at before update on public.spatial_enquiries
 for each row execute function spatial_private.updated_at();

alter table public.spatial_enquiries enable row level security;
revoke all on public.spatial_enquiries from public, anon, authenticated;
grant select (id,building_id,scan_id,space_id,room_number,model_id,source,first_name,last_name,company,email,phone,interest,referral,message,consent,status,submitted_at,updated_at)
 on public.spatial_enquiries to authenticated;
grant update(status) on public.spatial_enquiries to authenticated;
grant all on public.spatial_enquiries to service_role;
create policy enquiries_owner_select on public.spatial_enquiries for select to authenticated
 using (spatial_private.can_access(building_id));
create policy enquiries_owner_status_update on public.spatial_enquiries for update to authenticated
 using (spatial_private.can_access(building_id)) with check (spatial_private.can_access(building_id));

-- Durable throttles cover all Edge isolates. Keys are server-side HMAC digests,
-- never raw IP addresses or email addresses. Expired buckets are pruned on writes.
create table spatial_private.enquiry_limits (
 bucket_key text not null,
 window_start timestamptz not null,
 count integer not null check (count between 1 and 20),
 primary key (bucket_key, window_start)
);
alter table spatial_private.enquiry_limits enable row level security;
revoke all on spatial_private.enquiry_limits from public, anon, authenticated;
grant usage on schema spatial_private to service_role;
grant select,insert,update,delete on spatial_private.enquiry_limits to service_role;

-- Reuse the existing public projection so future publication rules also apply
-- to enquiry context. These grants add only service-side read access.
grant execute on function public.spatial_public_experience(boolean) to service_role;
grant execute on function spatial_private.published_experience(boolean) to service_role;

create function public.spatial_submit_enquiry(
 submission_id uuid, submitted_values jsonb, submitted_context jsonb,
 submission_hash text, network_hash text, sender_hash text
) returns jsonb language plpgsql security invoker set search_path = '' as $enquiry$
declare
 existing_hash text;
 visible jsonb;
 building jsonb;
 scan jsonb;
 room jsonb;
 bid uuid;
 sid uuid;
 rid uuid;
 item text;
 window_started timestamptz := date_trunc('hour', now());
 used integer;
begin
 if submission_id is null or submission_hash is null or submission_hash !~ '^[0-9a-f]{64}$'
  or network_hash is null or network_hash !~ '^[0-9a-f]{64}$'
  or sender_hash is null or sender_hash !~ '^[0-9a-f]{64}$' then
  raise exception using errcode='22023', message='Invalid submission metadata';
 end if;
 if jsonb_typeof(submitted_values) is distinct from 'object'
  or jsonb_typeof(submitted_context) is distinct from 'object' then
  raise exception using errcode='22023', message='Invalid enquiry fields';
 end if;
 foreach item in array array['firstName','lastName','company','email','phone','interest','referral','message'] loop
  if jsonb_typeof(submitted_values->item) is distinct from 'string'
   or (submitted_values->>item) <> trim(submitted_values->>item)
   or (submitted_values->>item) ~ '[\x01-\x08\x0B\x0C\x0E-\x1F\x7F]' then
   raise exception using errcode='22023', message='Invalid enquiry fields';
  end if;
 end loop;
 if (select count(*) from jsonb_object_keys(submitted_values)) <> 8
  or length(submitted_values->>'firstName') not between 1 and 100
  or length(submitted_values->>'lastName') not between 1 and 100
  or length(submitted_values->>'company') not between 1 and 200
  or length(submitted_values->>'email') not between 3 and 254
  or (submitted_values->>'email') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  or length(submitted_values->>'phone') > 40
  or (submitted_values->>'interest') not in ('General Information','Leasing Information','Taking a Tour','Media Inquiry')
  or (submitted_values->>'referral') not in ('Broker','Event','Internet Search','Social Media','Word of Mouth','Other')
  or length(submitted_values->>'message') not between 1 and 5000 then
  raise exception using errcode='22023', message='Invalid enquiry fields';
 end if;
 if submitted_context->>'source' not in ('general','space') or submitted_context->>'source' is null then
  raise exception using errcode='22023', message='Invalid enquiry source';
 end if;
 bid := (submitted_context->>'buildingId')::uuid;
 sid := (submitted_context->>'scanId')::uuid;
 rid := (submitted_context->>'spaceId')::uuid;
 if bid is null or ((submitted_context->>'source' = 'space') <> (rid is not null)) then
  raise exception using errcode='22023', message='Invalid enquiry context';
 end if;

 -- Serialize identical request IDs. Receipt replay precedes publication/rate
 -- checks so a lost response can be retried even after a space is unpublished.
 perform pg_advisory_xact_lock(hashtextextended('enquiry-request:' || submission_id::text, 0));
 select e.request_hash into existing_hash from public.spatial_enquiries e where e.id=submission_id;
 if found then
  if existing_hash <> submission_hash then
   raise exception using errcode='P0001', message='enquiry_conflict';
  end if;
  return jsonb_build_object('enquiryId',submission_id);
 end if;

 visible := public.spatial_public_experience(false);
 select value into building from jsonb_array_elements(visible->'buildings') where value->>'id'=bid::text;
 if building is null then raise exception using errcode='P0001', message='enquiry_context_unavailable'; end if;
 if sid is not null then
  select value into scan from jsonb_array_elements(visible->'scans')
   where value->>'id'=sid::text and value->>'building_id'=bid::text;
  if scan is null then raise exception using errcode='P0001', message='enquiry_context_unavailable'; end if;
 end if;
 if rid is not null then
  select value into room from jsonb_array_elements(visible->'spaces')
   where value->>'id'=rid::text and value->>'building_id'=bid::text;
  if room is null or (sid is not null and not exists(
   select 1 from jsonb_array_elements(visible->'scan_floors') link
   where link->>'scan_id'=sid::text and link->>'floor_id'=room->>'floor_id'
    and link->>'building_id'=bid::text
  )) then raise exception using errcode='P0001', message='enquiry_context_unavailable'; end if;
 end if;

 -- Consistent lock order prevents concurrent requests from bypassing limits.
 perform pg_advisory_xact_lock(hashtextextended('enquiry-network:' || network_hash, 0));
 perform pg_advisory_xact_lock(hashtextextended('enquiry-sender:' || sender_hash, 0));
 delete from spatial_private.enquiry_limits where window_start < now() - interval '2 days';
 select count into used from spatial_private.enquiry_limits
  where bucket_key='network:' || network_hash and window_start=window_started;
 if coalesce(used,0) >= 20 then raise exception using errcode='P0001', message='enquiry_rate_limited'; end if;
 select count into used from spatial_private.enquiry_limits
  where bucket_key='sender:' || sender_hash and window_start=window_started;
 if coalesce(used,0) >= 5 then raise exception using errcode='P0001', message='enquiry_rate_limited'; end if;
 insert into spatial_private.enquiry_limits(bucket_key,window_start,count)
 values ('network:' || network_hash,window_started,1),('sender:' || sender_hash,window_started,1)
 on conflict(bucket_key,window_start) do update set count=enquiry_limits.count+1;

 insert into public.spatial_enquiries(
  id,building_id,scan_id,space_id,room_number,model_id,source,
  first_name,last_name,company,email,phone,interest,referral,message,request_hash
 ) values (
  submission_id,bid,sid,rid,room->>'office_number',scan->>'model_id',submitted_context->>'source',
  submitted_values->>'firstName',submitted_values->>'lastName',submitted_values->>'company',
  submitted_values->>'email',submitted_values->>'phone',submitted_values->>'interest',
  submitted_values->>'referral',submitted_values->>'message',submission_hash
 );
 return jsonb_build_object('enquiryId',submission_id);
end;
$enquiry$;
revoke all on function public.spatial_submit_enquiry(uuid,jsonb,jsonb,text,text,text) from public,anon,authenticated;
grant execute on function public.spatial_submit_enquiry(uuid,jsonb,jsonb,text,text,text) to service_role;
comment on function public.spatial_submit_enquiry(uuid,jsonb,jsonb,text,text,text) is
 'Service-only, transactionally throttled/idempotent Ask Craig submission. Validate browser fields and honeypot in submit-enquiry first. Only currently published context is accepted; retries return only a receipt.';

notify pgrst, 'reload schema';
commit;

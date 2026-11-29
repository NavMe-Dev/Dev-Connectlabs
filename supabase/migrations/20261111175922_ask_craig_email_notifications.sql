-- ConnectLabs project mrlljcfrybwwhdcbouqr. Approved and applied 11 Nov 2026.
-- Filename matches hosted history; reviewed as 20261111173855 in pending-migrations.
-- Additive only: no existing enquiries are changed or backfilled.
begin;

create table public.spatial_enquiry_email_settings (
 building_id uuid primary key references public.spatial_buildings(id) on delete cascade,
 recipient_email text not null default '',
 sender_email text not null default '',
 sender_domain text not null default '',
 notifications_enabled boolean not null default false,
 visitor_confirmation_enabled boolean not null default false,
 provider_domain_id text,
 domain_verified_at timestamptz,
 updated_at timestamptz not null default now(),
 constraint enquiry_recipient_email check (recipient_email = '' or (length(recipient_email)<=254 and recipient_email ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$')),
 constraint enquiry_sender_email check (sender_email = '' or (length(sender_email)<=254 and sender_email ~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$')),
 constraint enquiry_sender_domain check (sender_domain = '' or (length(sender_domain)<=253 and sender_domain ~ '^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$')),
 constraint enquiry_sender_matches_domain check (sender_email='' or sender_domain='' or split_part(lower(sender_email),'@',2)=sender_domain)
);
alter table public.spatial_enquiry_email_settings enable row level security;
revoke all on public.spatial_enquiry_email_settings from public,anon,authenticated;
grant select on public.spatial_enquiry_email_settings to authenticated;
grant insert(building_id,recipient_email,sender_email,sender_domain,notifications_enabled,visitor_confirmation_enabled),
 update(recipient_email,sender_email,sender_domain,notifications_enabled,visitor_confirmation_enabled)
 on public.spatial_enquiry_email_settings to authenticated;
grant all on public.spatial_enquiry_email_settings to service_role;
create policy enquiry_settings_owner_select on public.spatial_enquiry_email_settings for select to authenticated
 using (spatial_private.can_access(building_id));
create policy enquiry_settings_owner_insert on public.spatial_enquiry_email_settings for insert to authenticated
 with check (spatial_private.can_access(building_id));
create policy enquiry_settings_owner_update on public.spatial_enquiry_email_settings for update to authenticated
 using (spatial_private.can_access(building_id)) with check (spatial_private.can_access(building_id));

create function spatial_private.enquiry_settings_changed() returns trigger
 language plpgsql security invoker set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.provider_domain_id := null; new.domain_verified_at := null;
 elsif new.sender_email is distinct from old.sender_email or new.sender_domain is distinct from old.sender_domain then
  new.provider_domain_id := null; new.domain_verified_at := null;
 end if;
 new.updated_at := now();
 return new;
end;
$$;
revoke all on function spatial_private.enquiry_settings_changed() from public,anon,authenticated;
create trigger enquiry_settings_changed before insert or update on public.spatial_enquiry_email_settings
 for each row execute function spatial_private.enquiry_settings_changed();

create table public.spatial_enquiry_emails (
 id uuid primary key default gen_random_uuid(),
 building_id uuid not null references public.spatial_buildings(id) on delete cascade,
 enquiry_id uuid references public.spatial_enquiries(id) on delete cascade,
 kind text not null check (kind in ('notification','confirmation','test')),
 dedupe_key text not null unique,
 recipient_email text,
 status text not null default 'pending' check (status in ('pending','blocked','processing','accepted','delivered','failed','bounced','complained','uncertain')),
 attempt_count integer not null default 0 check (attempt_count between 0 and 5),
 first_attempt_at timestamptz,
 last_attempt_at timestamptz,
 next_attempt_at timestamptz,
 lease_until timestamptz,
 lease_token uuid,
 provider_id text,
 last_error text,
 -- Immutable after the first send attempt. Contains PII, never browser-readable.
 payload jsonb,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(enquiry_id,kind),
 constraint enquiry_email_kind_context check ((kind='test')=(enquiry_id is null))
);
create index spatial_enquiry_emails_building_created on public.spatial_enquiry_emails(building_id,created_at desc);
create index spatial_enquiry_emails_enquiry on public.spatial_enquiry_emails(enquiry_id);
alter table public.spatial_enquiry_emails enable row level security;
revoke all on public.spatial_enquiry_emails from public,anon,authenticated;
grant select(id,building_id,enquiry_id,kind,recipient_email,status,attempt_count,first_attempt_at,last_attempt_at,next_attempt_at,provider_id,last_error,created_at,updated_at)
 on public.spatial_enquiry_emails to authenticated;
grant all on public.spatial_enquiry_emails to service_role;
create policy enquiry_emails_owner_select on public.spatial_enquiry_emails for select to authenticated
 using (spatial_private.can_access(building_id));

-- Queue in the same transaction as the existing validated/idempotent insert.
-- This private trigger requires definer rights for future callers of the insert;
-- it cannot be invoked as a public RPC and performs no network requests.
create function spatial_private.queue_enquiry_emails() returns trigger
 language plpgsql security definer set search_path='' as $$
declare settings public.spatial_enquiry_email_settings;
begin
 select * into settings from public.spatial_enquiry_email_settings where building_id=new.building_id;
 if settings.notifications_enabled then
  insert into public.spatial_enquiry_emails(building_id,enquiry_id,kind,dedupe_key)
  values(new.building_id,new.id,'notification','notification/'||new.id::text);
  if settings.visitor_confirmation_enabled then
   insert into public.spatial_enquiry_emails(building_id,enquiry_id,kind,dedupe_key)
   values(new.building_id,new.id,'confirmation','confirmation/'||new.id::text);
  end if;
 end if;
 return new;
end;
$$;
revoke all on function spatial_private.queue_enquiry_emails() from public,anon,authenticated;
create trigger queue_enquiry_emails after insert on public.spatial_enquiries
 for each row execute function spatial_private.queue_enquiry_emails();

-- Row leases serialize concurrent Edge isolates. Reuse the same provider payload
-- and idempotency key on retries. Never retry beyond Resend's 24-hour key window.
create function public.spatial_claim_enquiry_email(job_id uuid, prepared_payload jsonb)
 returns jsonb language plpgsql security invoker set search_path='' as $$
declare job public.spatial_enquiry_emails;
begin
 select * into job from public.spatial_enquiry_emails where id=job_id for update;
 if not found or job.status not in ('pending','blocked','failed','processing') then return null; end if;
 if job.lease_until > now() or job.next_attempt_at > now() then return null; end if;
 if job.first_attempt_at < now()-interval '23 hours' or job.attempt_count>=5 then
  update public.spatial_enquiry_emails set status='uncertain',last_error='Retry window closed; check Resend before taking any further action.',updated_at=now() where id=job_id;
  return null;
 end if;
 if prepared_payload is null or jsonb_typeof(prepared_payload)<>'object' then
  raise exception using errcode='22023',message='Email payload required';
 end if;
 update public.spatial_enquiry_emails set
  payload=coalesce(payload,prepared_payload),recipient_email=coalesce(payload,prepared_payload)->'to'->>0,
  status='processing',attempt_count=attempt_count+1,
  first_attempt_at=coalesce(first_attempt_at,now()),last_attempt_at=now(),
  lease_until=now()+interval '60 seconds',lease_token=gen_random_uuid(),last_error=null,updated_at=now()
 where id=job_id returning * into job;
 return to_jsonb(job);
end;
$$;
revoke all on function public.spatial_claim_enquiry_email(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.spatial_claim_enquiry_email(uuid,jsonb) to service_role;

create function public.spatial_queue_enquiry_test(bid uuid, request_id uuid)
 returns uuid language plpgsql security invoker set search_path='' as $$
declare job_id uuid;
begin
 if bid is null or request_id is null then raise exception using errcode='22023',message='Test context required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('enquiry-test:'||bid::text,0));
 select id into job_id from public.spatial_enquiry_emails where dedupe_key='test/'||bid::text||'/'||request_id::text;
 if found then return job_id; end if;
 if (select count(*) from public.spatial_enquiry_emails where building_id=bid and kind='test' and created_at>now()-interval '1 hour')>=5 then
  raise exception using errcode='P0001',message='Test email limit reached. Try again in one hour.';
 end if;
 insert into public.spatial_enquiry_emails(building_id,kind,dedupe_key)
 values(bid,'test','test/'||bid::text||'/'||request_id::text) returning id into job_id;
 return job_id;
end;
$$;
revoke all on function public.spatial_queue_enquiry_test(uuid,uuid) from public,anon,authenticated;
grant execute on function public.spatial_queue_enquiry_test(uuid,uuid) to service_role;

comment on table public.spatial_enquiry_email_settings is 'Owner-only Ask Craig email configuration. Resend API keys are Edge Function secrets, never table values. Sender changes invalidate verification.';
comment on table public.spatial_enquiry_emails is 'Owner-readable notification status; service-only outbox writes and immutable payload. Accepted means provider accepted, not inbox delivery. No historical backfill.';
notify pgrst,'reload schema';
commit;

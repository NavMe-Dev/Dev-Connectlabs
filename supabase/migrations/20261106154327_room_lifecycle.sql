-- Room number identifies a room; names are optional. Existing rows are untouched.
begin;
alter table public.spatial_spaces drop constraint spatial_spaces_name_check;
alter table public.spatial_spaces alter column name set default '';
alter table public.spatial_spaces add constraint spatial_spaces_name_check check(length(trim(name))<=160);
-- NOT VALID preserves any legacy numberless rows while enforcing new writes.
alter table public.spatial_spaces add constraint spatial_spaces_room_number_check check(length(trim(office_number)) between 1 and 160) not valid;
alter table public.spatial_occupancies add column ended_at timestamptz;
alter table public.spatial_occupancies drop constraint spatial_occupancies_check;
alter table public.spatial_occupancies add constraint spatial_occupancies_check
 check(ends_on is null or ends_on>starts_on or (ends_on=starts_on and ended_at is not null));
alter table public.spatial_occupancies add constraint spatial_occupancies_end_record_check check(ended_at is null or ends_on is not null);
-- Preserve the dated exclusion constraint. An explicitly ended same-day stay has
-- an empty date range plus ended_at, allowing another occupancy without deletion.
create function public.spatial_end_assignment(assignment_id uuid,end_date date)
returns uuid language plpgsql security invoker set search_path='' as $$
declare entry public.spatial_occupancies%rowtype;
begin
 select * into entry from public.spatial_occupancies o where o.id=assignment_id for update;
 if not found then raise exception 'Assignment unavailable' using errcode='42501'; end if;
 if entry.ended_at is not null then return entry.id; end if;
 if end_date is null or end_date<entry.starts_on or end_date>greatest(entry.starts_on,current_date) then
  raise exception 'Choose an end date between the assignment start and today (or the start date to cancel a future reservation)' using errcode='23514';
 end if;
 update public.spatial_occupancies set ends_on=end_date,ended_at=now() where id=entry.id;
 update public.spatial_spaces set status='Available' where id=entry.space_id and building_id=entry.building_id;
 if not found then raise exception 'Room unavailable' using errcode='42501'; end if;
 return entry.id;
end $$;
revoke all on function public.spatial_end_assignment(uuid,date) from public,anon;
grant execute on function public.spatial_end_assignment(uuid,date) to authenticated;
commit;

-- Number-only rooms are supported by the canonical owner editor. Preserve that
-- behavior for delegated space edits without relaxing company/equipment names.
begin;
set local lock_timeout = '5s';
do $$
declare definition text;
 old_predicate text:='if key=''name'' and trim(value#>>''{}'')='''' then';
begin
 definition:=pg_get_functiondef('spatial_private.save_section_record(text,uuid,uuid,jsonb)'::regprocedure);
 if strpos(definition,old_predicate)=0 then
  raise exception 'Section edit validation differs from the reviewed implementation; review before activation.';
 end if;
 definition:=replace(definition,old_predicate,'if key=''name'' and p_section<>''spaces'' and trim(value#>>''{}'')='''' then');
 execute definition;
end $$;
notify pgrst,'reload schema';
commit;

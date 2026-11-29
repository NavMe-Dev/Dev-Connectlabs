-- Read-only catalog inventory, shared by the local/remote compatibility audit.
select jsonb_build_object(
 'columns',(select jsonb_agg(jsonb_build_object('table',table_name,'column',column_name,'type',data_type,'nullable',is_nullable,'default',column_default) order by table_name,ordinal_position)
  from information_schema.columns where table_schema='public' and table_name like 'spatial_%' and table_name<>'spatial_ref_sys'),
 'constraints',(select jsonb_agg(jsonb_build_object('table',c.relname,'name',k.conname,'definition',pg_get_constraintdef(k.oid),'validated',k.convalidated) order by c.relname,k.conname)
  from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname like 'spatial_%' and c.relname<>'spatial_ref_sys' and k.contype<>'n'),
 'functions',(select jsonb_agg(jsonb_build_object('schema',n.nspname,'name',p.proname,'args',pg_get_function_identity_arguments(p.oid),'result',pg_get_function_result(p.oid),'definer',p.prosecdef,'settings',p.proconfig,'source',p.prosrc) order by n.nspname,p.proname)
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='spatial_private' or (n.nspname='public' and p.proname like 'spatial_%')),
 'policies',(select jsonb_agg(to_jsonb(p) order by schemaname,tablename,policyname) from pg_policies p
  where (schemaname='public' and tablename like 'spatial_%') or (schemaname='storage' and policyname like 'spatial_%'))
) as audit;

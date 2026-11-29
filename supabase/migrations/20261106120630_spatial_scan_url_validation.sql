begin;
alter table public.spatial_scans drop constraint spatial_scans_original_url_check;
alter table public.spatial_scans add constraint spatial_scans_original_url_check check (
 original_url ~ ('^https://(my[.]matterport[.]com|my[.]matterportvr[.]cn)/show/?[?]([^#]*&)?m=' || model_id || '(&[^#]*)?(#.*)?$')
 and regexp_count(original_url,'[?&]m=')=1
);
commit;

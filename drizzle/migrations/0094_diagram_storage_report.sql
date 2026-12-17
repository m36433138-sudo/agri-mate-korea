-- 부품 도면 저장 공간 점검 (관리자 전용): 미리보기(thumbs/)가 빠진 도면과, 어느 도면·휴지통에도 안 쓰이는 파일
create or replace function public.diagram_storage_report()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, storage
as $$
declare
  r jsonb;
begin
  if not public.has_role(auth.uid(), 'admin'::app_role) then
    raise exception '관리자만 볼 수 있어요' using errcode = '42501';
  end if;

  with objs as (
    select o.name, coalesce((o.metadata->>'size')::bigint, 0) as size, o.created_at
    from storage.objects o
    where o.bucket_id = 'diagram-images'
  ),
  used as (
    select d.image_path as p from public.diagrams d
    where d.image_path is not null and d.image_path not like '/%'
    union
    select t.image_path from public.diagram_trash t
    where t.image_path is not null and t.image_path not like '/%'
  ),
  used_names as (
    select p as name from used
    union
    select 'thumbs/' || p from used
  ),
  missing as (
    select d.image_path as p
    from public.diagrams d
    join objs src on src.name = d.image_path
    left join objs th on th.name = 'thumbs/' || d.image_path
    where d.kind <> 'photo' and th.name is null
  ),
  orphans as (
    select o.name, o.size
    from objs o
    left join used_names u on u.name = o.name
    where u.name is null
      and o.created_at < now() - interval '1 day'
  )
  select jsonb_build_object(
    'total_files', (select count(*) from objs),
    'total_bytes', (select coalesce(sum(size), 0) from objs),
    'missing_thumbs', coalesce((select jsonb_agg(p order by p) from missing), '[]'::jsonb),
    'orphans', coalesce((select jsonb_agg(name order by name) from orphans), '[]'::jsonb),
    'orphan_bytes', (select coalesce(sum(size), 0) from orphans)
  ) into r;
  return r;
end
$$;

revoke all on function public.diagram_storage_report() from public, anon;
grant execute on function public.diagram_storage_report() to authenticated;

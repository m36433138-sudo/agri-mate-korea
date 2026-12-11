-- 기계 키 번호: 열쇠·키 봉투에 적힌 번호(예: A5127). 같은 키를 쓰는 기계가 여러 대일 수 있어 유일하지 않다.
alter table public.machines add column if not exists key_number text;

alter table public.machines drop constraint if exists machines_key_number_len;
alter table public.machines
  add constraint machines_key_number_len
  check (key_number is null or char_length(key_number) between 1 and 40);

create index if not exists machines_key_number_idx
  on public.machines (upper(key_number)) where key_number is not null;

-- 기계 검색어에 키 번호도 넣는다
create or replace function public.machines_search_vec_update()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  new.search_vec :=
    to_tsvector('simple',
      coalesce(new.model_name, '') || ' ' ||
      coalesce(new.serial_number, '') || ' ' ||
      coalesce(new.engine_number, '') || ' ' ||
      coalesce(new.key_number, '') || ' ' ||
      coalesce(new.manufacturer, '') || ' ' ||
      coalesce(new.salesperson, '') || ' ' ||
      coalesce(new.notes, '')
    );
  return new;
end;
$function$;

-- 전체 검색: 기계 키 번호로도 찾고, 정확히 같으면 맨 위
create or replace function public.global_search(search_query text, page_offset integer default 0, page_size integer default 20)
 returns table(id text, label text, sub text, category text, link text)
 language sql
 stable
 set search_path to 'public'
as $function$
with q as (
 select public.search_normalize(left(trim(search_query),100)) term
), pattern as (
 select term, '%' || replace(replace(replace(term, E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%' needle from q where term <> ''
), candidates as (
 select m.id::text id, m.model_name label,
 concat_ws(' · ',m.serial_number,c.name,m.manufacturer,case when m.key_number is not null then '키 ' || m.key_number end) sub,
 'machine'::text category, '/machines/' || m.id link,
 case when public.search_normalize(m.model_name)=q.term or public.search_normalize(m.serial_number)=q.term
   or public.search_normalize(coalesce(m.key_number,''))=q.term then 0 else 1 end rank
 from public.machines m left join public.customers c on c.id=m.customer_id cross join pattern q
 where public.search_normalize(m.model_name || ' ' || m.serial_number || ' ' || coalesce(m.manufacturer,'') || ' ' || coalesce(m.engine_number,'') || ' ' || coalesce(m.key_number,'')) like q.needle escape E'\\'
 or public.search_normalize(c.name || ' ' || c.phone) like q.needle escape E'\\'
 union all
 select c.id::text,c.name,concat_ws(' · ',c.phone,c.address),'customer','/customers/' || c.id,
 case when public.search_normalize(c.name)=q.term or public.search_normalize(c.phone)=q.term then 0 else 1 end
 from public.customers c cross join pattern q
 where public.search_normalize(c.name || ' ' || c.phone || ' ' || coalesce(c.address,'')) like q.needle escape E'\\'
 union all
 select r.id::text,r.repair_content,concat_ws(' · ',r.repair_date::text,m.model_name,c.name,r.technician),'repair','/machines/' || r.machine_id,1
 from public.repairs r join public.machines m on m.id=r.machine_id left join public.customers c on c.id=m.customer_id cross join pattern q
 where public.search_normalize(r.repair_content || ' ' || coalesce(r.technician,'') || ' ' || coalesce(r.notes,'')) like q.needle escape E'\\'
 or public.search_normalize(m.model_name || ' ' || m.serial_number || ' ' || coalesce(c.name,'') || ' ' || r.repair_date::text) like q.needle escape E'\\'
 union all
 select i.id::text,i.part_name,concat_ws(' · ',i.part_code,i.branch,i.location_main,i.location_sub),'part','/parts?search=' || i.part_code,
 case when public.search_normalize(i.part_code)=q.term then 0 else 1 end
 from public.inventory i cross join pattern q
 where public.search_normalize(i.part_name || ' ' || i.part_code || ' ' || coalesce(i.alt_part_code,'')) like q.needle escape E'\\'
 union all
 select p.id::text,p.part_name,p.part_number,'part','/parts?search=' || p.part_number,
 case when public.search_normalize(p.part_number)=q.term then 0 else 1 end
 from public.parts p cross join pattern q
 where public.search_normalize(p.part_name || ' ' || p.part_number) like q.needle escape E'\\'
 and not exists (select 1 from public.inventory i where i.part_code=p.part_number)
)
select id,label,sub,category,link from candidates order by rank,category,label,id
limit greatest(1,least(coalesce(page_size,20),50)) offset greatest(0,coalesce(page_offset,0));
$function$;

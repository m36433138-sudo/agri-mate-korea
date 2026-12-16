-- 수리 기표를 둘로 나눈다: 천년경영(accounting_posted 그대로)과 YDS(얀마 전산).
-- 누가 언제 기표했는지 서버가 적는다 (화면이 보낸 이름은 믿지 않는다).

alter table public.repairs
  add column if not exists mj_posted_by text,
  add column if not exists mj_posted_at timestamptz,
  add column if not exists yds_posted boolean not null default false,
  add column if not exists yds_posted_by text,
  add column if not exists yds_posted_at timestamptz;

comment on column public.repairs.accounting_posted is '천년경영 기표 완료';
comment on column public.repairs.mj_posted_by is '천년경영 기표한 사람 (트리거가 적음)';
comment on column public.repairs.mj_posted_at is '천년경영 기표한 때 (트리거가 적음)';
comment on column public.repairs.yds_posted is 'YDS(얀마 전산) 기표 완료';
comment on column public.repairs.yds_posted_by is 'YDS 기표한 사람 (트리거가 적음)';
comment on column public.repairs.yds_posted_at is 'YDS 기표한 때 (트리거가 적음)';

-- 로그인한 사람의 이름: 직원 이름, 없으면 이메일이 아닌 표시 이름
create or replace function public._actor_name(p_uid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select nullif(btrim(e.name), '') from public.employees e where e.user_id = p_uid order by e.created_at limit 1),
    (select nullif(btrim(p.display_name), '') from public.profiles p
      where p.id = p_uid and coalesce(p.display_name, '') not like '%@%')
  )
$$;
revoke all on function public._actor_name(uuid) from public, anon, authenticated;

create or replace function public.repairs_posting_stamp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  _me text;
begin
  -- 휴지통에서 되살릴 때는 지울 때의 값을 그대로 둔다
  if coalesce(current_setting('app.restoring', true), '') = 'on' then
    return new;
  end if;
  _me := case when auth.uid() is null then null else public._actor_name(auth.uid()) end;

  if tg_op = 'INSERT' then
    if coalesce(new.accounting_posted, false) then
      new.mj_posted_at := now(); new.mj_posted_by := _me;
    else
      new.mj_posted_at := null; new.mj_posted_by := null;
    end if;
    if coalesce(new.yds_posted, false) then
      new.yds_posted_at := now(); new.yds_posted_by := _me;
    else
      new.yds_posted_at := null; new.yds_posted_by := null;
    end if;
    return new;
  end if;

  if coalesce(new.accounting_posted, false) is distinct from coalesce(old.accounting_posted, false) then
    if coalesce(new.accounting_posted, false) then
      new.mj_posted_at := now(); new.mj_posted_by := _me;
    else
      new.mj_posted_at := null; new.mj_posted_by := null;
    end if;
  else
    new.mj_posted_at := old.mj_posted_at; new.mj_posted_by := old.mj_posted_by;
  end if;

  if coalesce(new.yds_posted, false) is distinct from coalesce(old.yds_posted, false) then
    if coalesce(new.yds_posted, false) then
      new.yds_posted_at := now(); new.yds_posted_by := _me;
    else
      new.yds_posted_at := null; new.yds_posted_by := null;
    end if;
  else
    new.yds_posted_at := old.yds_posted_at; new.yds_posted_by := old.yds_posted_by;
  end if;
  return new;
end
$$;

drop trigger if exists repairs_posting_stamp on public.repairs;
create trigger repairs_posting_stamp
  before insert or update on public.repairs
  for each row execute function public.repairs_posting_stamp();

-- 이미 천년경영 기표된 수리: 변경 기록에서 기표로 바꾼(또는 기표로 등록한) 마지막 사람과 때를 채운다.
-- 채우는 동안은 트리거를 끈다 (원장 다시 쓰기·마지막 수정자·변경 기록이 바뀌지 않게)
alter table public.repairs disable trigger user;
with ev as (
  select a.row_id, a.at, a.user_id,
         row_number() over (partition by a.row_id order by a.at desc, a.id desc) as rn
  from public.audit_log a
  where a.table_name = 'repairs'
    and a.changed ? 'accounting_posted'
    and (
      (a.action in ('등록', '되살림') and a.changed->>'accounting_posted' = 'true')
      or (a.action = '수정' and jsonb_typeof(a.changed->'accounting_posted') = 'array'
          and a.changed->'accounting_posted'->>1 = 'true')
    )
)
update public.repairs r
set mj_posted_at = ev.at,
    mj_posted_by = case when ev.user_id is null then null else public._actor_name(ev.user_id) end
from ev
where ev.rn = 1
  and ev.row_id = r.id::text
  and r.accounting_posted
  and r.mj_posted_at is null;
alter table public.repairs enable trigger user;

-- 작업현황판 재고 기계 출고 준비: 출고 전 할 일(체크리스트) + 출고 손님.
-- 둘 다 앱 전용 (구글시트 백업에는 안 적고, 시트 가져오기는 시트 칸만 덮어쓴다).

-- 1) 작업 줄에 붙는 출고 전 할 일과 출고 손님
alter table public.operation_rows
  add column if not exists prep_checks jsonb,
  add column if not exists buyer_customer_id uuid;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'operation_rows_prep_checks_array') then
    alter table public.operation_rows add constraint operation_rows_prep_checks_array
      check (prep_checks is null or jsonb_typeof(prep_checks) = 'array');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'operation_rows_buyer_customer_id_fkey') then
    alter table public.operation_rows add constraint operation_rows_buyer_customer_id_fkey
      foreign key (buyer_customer_id) references public.customers(id) on delete set null;
  end if;
end $$;

create index if not exists operation_rows_buyer_customer_id_idx on public.operation_rows (buyer_customer_id) where buyer_customer_id is not null;
comment on column public.operation_rows.prep_checks is '출고 전 할 일 [{k, label, done_at, done_by}] (재고 기계 줄, 앱 전용)';
comment on column public.operation_rows.buyer_customer_id is '출고 손님: 이 재고 기계가 나갈 고객 (앱 전용)';

-- 2) 기본 할 일 목록 (새 기계 / 중고). 직원 누구나 읽고 관리자만 고친다
create table if not exists public.board_prep_templates (
  kind text primary key check (kind in ('new', 'used')),
  items text[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
alter table public.board_prep_templates enable row level security;
drop policy if exists board_prep_templates_read on public.board_prep_templates;
create policy board_prep_templates_read on public.board_prep_templates for select to authenticated
  using (public.is_staff(auth.uid()));
drop policy if exists board_prep_templates_admin on public.board_prep_templates;
create policy board_prep_templates_admin on public.board_prep_templates for all to authenticated
  using (public.has_role(auth.uid(), 'admin'::public.app_role))
  with check (public.has_role(auth.uid(), 'admin'::public.app_role));
grant select, insert, update on public.board_prep_templates to authenticated;

insert into public.board_prep_templates (kind, items) values
  ('new', array['입고 검수 (외관·빠진 부품)', '엔진오일·미션오일·냉각수 확인', '연료 넣기', '배터리 충전', '작업기·옵션 장착', '시운전', '세차', '키·설명서·공구 챙기기']),
  ('used', array['점검·정비', '오일·필터 교환', '배터리 확인', '시운전', '세차', '키·서류 챙기기'])
on conflict (kind) do nothing;

-- 목록 글자 → 할 일 배열 (각 항목에 짧은 키)
create or replace function public._prep_items_of(p_labels text[])
 returns jsonb
 language sql
 volatile
 set search_path to ''
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('k', substr(md5(random()::text || o::text), 1, 8), 'label', l, 'done_at', null, 'done_by', null) order by o), '[]'::jsonb)
    from unnest(p_labels) with ordinality t(l, o)
   where nullif(btrim(l), '') is not null;
$function$;

-- 재고 기계의 기본 목록 (중고기계 → used, 그 밖 → new). 목록이 비어 있으면 null (체크리스트 안 씀)
create or replace function public._prep_template_for(p_machine uuid)
 returns jsonb
 language plpgsql
 volatile
 security definer
 set search_path to ''
as $function$
declare
  _kind text;
  _items text[];
begin
  select case when m.machine_type = '중고기계' then 'used' else 'new' end into _kind from public.machines m where m.id = p_machine;
  if _kind is null then return null; end if;
  select t.items into _items from public.board_prep_templates t where t.kind = _kind;
  if _items is null or cardinality(_items) = 0 then return null; end if;
  return public._prep_items_of(_items);
end
$function$;
revoke all on function public._prep_template_for(uuid) from public, anon, authenticated;
revoke all on function public._prep_items_of(text[]) from public, anon, authenticated;

-- 3) 재고 기계를 이으면 기본 목록을 채우고, 연결이 끊기면(손님 줄로 바꿈·밀린 시트 가져오기) 할 일·출고 손님도 비운다.
--    trg_operation_rows_machine_guard(이름순으로 먼저 돈다)가 machine_id를 지운 뒤에 본다.
create or replace function public.operation_rows_prep_sync()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if tg_op = 'UPDATE' and old.machine_id is not null and new.machine_id is null then
    new.prep_checks := null;
    new.buyer_customer_id := null;
  elsif new.machine_id is not null
        and (tg_op = 'INSERT' or old.machine_id is distinct from new.machine_id) then
    if tg_op = 'UPDATE' and old.machine_id is not null then
      -- 다른 재고 기계로 바꿨으면 그 기계 기준으로 새로 시작
      new.prep_checks := null;
      new.buyer_customer_id := null;
    end if;
    if new.prep_checks is null then
      new.prep_checks := public._prep_template_for(new.machine_id);
    end if;
  end if;
  return new;
end
$function$;

drop trigger if exists trg_operation_rows_prep_sync on public.operation_rows;
create trigger trg_operation_rows_prep_sync
  before insert or update on public.operation_rows
  for each row execute function public.operation_rows_prep_sync();

-- 4) 할 일 하나 체크/해제 (한 줄 UPDATE라 두 사람이 같이 눌러도 서로 안 지운다). 누가 했는지는 서버가 적는다
create or replace function public.set_prep_check(p_row uuid, p_key text, p_done boolean)
 returns jsonb
 language plpgsql
 set search_path to ''
as $function$
declare
  _me text;
  _out jsonb;
begin
  _me := coalesce(nullif(btrim(public.my_employee_name()), ''),
                  (select nullif(btrim(p.display_name), '') from public.profiles p where p.id = auth.uid() and coalesce(p.display_name, '') not like '%@%'),
                  '');
  update public.operation_rows o
     set prep_checks = (
       select coalesce(jsonb_agg(
                case when e->>'k' = p_key then
                       case when p_done and nullif(e->>'done_at', '') is not null then e
                            when p_done then e || jsonb_build_object('done_at', to_jsonb(now()), 'done_by', to_jsonb(_me))
                            else e || jsonb_build_object('done_at', null, 'done_by', null) end
                     else e end order by t.n), '[]'::jsonb)
         from jsonb_array_elements(o.prep_checks) with ordinality t(e, n))
   where o.id = p_row and o.prep_checks is not null
     and exists (select 1 from jsonb_array_elements(o.prep_checks) x where x->>'k' = p_key)
  returning o.prep_checks into _out;
  if _out is null then raise exception '그 할 일을 찾지 못했어요. 새로고침해 주세요'; end if;
  return _out;
end
$function$;
revoke all on function public.set_prep_check(uuid, text, boolean) from public, anon;
grant execute on function public.set_prep_check(uuid, text, boolean) to authenticated;

-- 5) 할 일 목록 고치기 (추가·빼기·이름·순서). 키가 같은 항목은 한 사람·시각을 그대로 둔다. 빈 목록 = 체크리스트 안 씀
create or replace function public.save_prep_items(p_row uuid, p_items jsonb)
 returns jsonb
 language plpgsql
 set search_path to ''
as $function$
declare
  _out jsonb;
  _n int;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception '할 일 목록이 이상해요'; end if;
  select count(*) into _n from jsonb_array_elements(p_items);
  if _n > 30 then raise exception '할 일은 30개까지 적을 수 있어요'; end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
              where char_length(btrim(coalesce(e->>'label', ''))) not between 1 and 60) then
    raise exception '할 일 이름은 1~60자로 적어 주세요';
  end if;
  update public.operation_rows o
     set prep_checks = (
       select coalesce(jsonb_agg(
                case when old_e is not null then old_e || jsonb_build_object('label', btrim(e->>'label'))
                     else jsonb_build_object('k', substr(md5(random()::text || t.n::text), 1, 8), 'label', btrim(e->>'label'),
                                             'done_at', null, 'done_by', null) end
                order by t.n), '[]'::jsonb)
         from jsonb_array_elements(p_items) with ordinality t(e, n)
         left join lateral (
           select x as old_e from jsonb_array_elements(coalesce(o.prep_checks, '[]'::jsonb)) x
            where nullif(e->>'k', '') is not null and x->>'k' = e->>'k' limit 1
         ) prev on true)
   where o.id = p_row
  returning o.prep_checks into _out;
  if _out is null then raise exception '작업을 찾지 못했어요'; end if;
  return _out;
end
$function$;
revoke all on function public.save_prep_items(uuid, jsonb) from public, anon;
grant execute on function public.save_prep_items(uuid, jsonb) to authenticated;

-- 6) 지운 작업 되살리기: 할 일·출고 손님도 같이 (그 고객이 아직 있을 때만)
create or replace function public.restore_operation_row(p_log_id bigint, p_row_index integer)
 returns public.operation_rows
 language plpgsql
 set search_path to ''
as $function$
DECLARE
  _a public.audit_log;
  _x public.operation_rows;
  _born public.audit_log;
  _r public.operation_rows;
  _machine uuid;
  _ins uuid;
  _buyer uuid;
BEGIN
  SELECT * INTO _a FROM public.audit_log WHERE id = p_log_id AND table_name = 'operation_rows' AND action = '삭제';
  IF NOT FOUND THEN RAISE EXCEPTION '지운 기록을 찾지 못했어요'; END IF;
  IF EXISTS (SELECT 1 FROM public.operation_rows WHERE id::text = _a.row_id) THEN
    RAISE EXCEPTION '이미 되살린 작업이에요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.audit_log o WHERE o.table_name = 'onsite_visits' AND o.action = '등록' AND o.at = _a.at
               AND o.user_id IS NOT DISTINCT FROM _a.user_id) THEN
    RAISE EXCEPTION '방문수리로 옮긴 작업이에요. 방문수리 화면에서 찾아 주세요';
  END IF;
  IF p_row_index IS NULL THEN RAISE EXCEPTION '행 번호가 없어요'; END IF;

  _x := jsonb_populate_record(NULL::public.operation_rows, _a.changed);
  IF _x.id IS NULL OR _x.branch IS NULL THEN RAISE EXCEPTION '지운 기록에 작업 내용이 없어요'; END IF;
  SELECT * INTO _born FROM public.audit_log
   WHERE table_name = 'operation_rows' AND row_id = _a.row_id AND action = '등록' ORDER BY at LIMIT 1;
  SELECT m.id INTO _machine FROM public.machines m WHERE m.id = _x.machine_id;
  SELECT i.id INTO _ins FROM public.insurance_repairs i
   WHERE i.id = _x.insurance_repair_id
     AND NOT EXISTS (SELECT 1 FROM public.operation_rows o WHERE o.insurance_repair_id = i.id);
  SELECT c.id INTO _buyer FROM public.customers c WHERE c.id = _x.buyer_customer_id;

  INSERT INTO public.operation_rows (id, branch, row_index, source_tab, status_label, customer_name, machine, model, phone, address,
                                     location, technician, requirements, serial_number, entry_date, repair_start_date, repair_done_date,
                                     dispatch_date, contacted, contact_note, is_completed, notes, writer, priority, created_at, created_by,
                                     machine_id, insurance_work, general_work, insurance_repair_id, prep_checks, buyer_customer_id)
  VALUES (_x.id, _x.branch, p_row_index, 'active', _x.status_label, _x.customer_name, _x.machine, _x.model, _x.phone, _x.address,
          _x.location, _x.technician, _x.requirements, _x.serial_number, _x.entry_date, _x.repair_start_date, _x.repair_done_date,
          _x.dispatch_date, _x.contacted, _x.contact_note, coalesce(_x.is_completed, false), _x.notes, _x.writer,
          coalesce(_x.priority, '보통'), coalesce(_born.at, now()), coalesce(_x.created_by, _born.user_id),
          _machine, coalesce(_x.insurance_work, false), coalesce(_x.general_work, true), _ins,
          CASE WHEN _machine IS NOT NULL THEN _x.prep_checks END, CASE WHEN _machine IS NOT NULL THEN _buyer END)
  RETURNING * INTO _r;

  IF _x.row_index IS NOT NULL AND _x.row_index IS DISTINCT FROM p_row_index
     AND NOT EXISTS (SELECT 1 FROM public.operation_rows o WHERE o.branch = _x.branch AND o.source_tab = 'active'
                       AND o.row_index = _x.row_index) THEN
    UPDATE public.repair_notes SET row_index = p_row_index WHERE branch = _x.branch AND row_index = _x.row_index;
    UPDATE public.operation_repair_drafts SET row_index = p_row_index
     WHERE branch = _x.branch AND row_index = _x.row_index
       AND NOT EXISTS (SELECT 1 FROM public.operation_repair_drafts d WHERE d.branch = _x.branch AND d.row_index = p_row_index);
    UPDATE public.sheet_assignments SET row_index = p_row_index
     WHERE branch = _x.branch AND row_index = _x.row_index
       AND NOT EXISTS (SELECT 1 FROM public.sheet_assignments s WHERE s.branch = _x.branch AND s.row_index = p_row_index);
  END IF;
  RETURN _r;
END
$function$;
REVOKE ALL ON FUNCTION public.restore_operation_row(bigint, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_operation_row(bigint, integer) TO authenticated;

-- 7) 지금 현황판에 있는 재고 기계 줄에도 기본 목록을 채운다
update public.operation_rows o
   set prep_checks = public._prep_template_for(o.machine_id)
 where o.machine_id is not null and o.prep_checks is null and not o.is_completed;

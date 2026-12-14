-- 작업현황판 ↔ 보험수리
-- 한 작업(현황판 한 줄)에 보험수리와 일반 수리(손님 청구)가 같이 있을 수 있다 (예: 예취부는 보험, 궤도는 일반).
--  · insurance_work / general_work : 이 작업에 들어 있는 수리 (둘 중 하나는 켜져 있다)
--  · insurance_repair_id           : 이어 둔 보험수리 건 (한 건은 한 작업에만)
-- 수리내역(임시 수리)의 부품은 보험/일반으로 나눠, 일반만 수리이력(청구)으로 넘어가고 보험 부품은 보험 견적에 넣는다.
-- 모두 앱 전용 칸이라 구글시트 백업·가져오기는 건드리지 않는다.

alter table public.operation_rows
  add column if not exists insurance_work boolean not null default false,
  add column if not exists general_work boolean not null default true,
  add column if not exists insurance_repair_id uuid references public.insurance_repairs(id) on delete set null;

create unique index if not exists operation_rows_insurance_repair_uidx
  on public.operation_rows (insurance_repair_id) where insurance_repair_id is not null;

-- 칸 값 맞추기: 보험수리를 끄면 연결도 끊고, 연결하면 보험수리를 켠다. 둘 다 꺼지면 일반 수리로 둔다.
-- 시트 가져오기로 같은 칸에 다른 손님 작업이 들어오면(이름이 달라짐) 보험수리 연결을 끊는다.
create or replace function public.operation_rows_insurance_guard()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
declare
  _old_core text;
  _new_core text;
begin
  if tg_op = 'UPDATE' then
    if old.insurance_work and not new.insurance_work then
      new.insurance_repair_id := null;
    end if;
    if new.insurance_repair_id is not null
       and new.insurance_repair_id is not distinct from old.insurance_repair_id then
      _old_core := lower(regexp_replace(regexp_replace(coalesce(old.customer_name, ''), '\([^)]*\)|\[[^\]]*\]', '', 'g'), '[[:space:],.·]', '', 'g'));
      _new_core := lower(regexp_replace(regexp_replace(coalesce(new.customer_name, ''), '\([^)]*\)|\[[^\]]*\]', '', 'g'), '[[:space:],.·]', '', 'g'));
      if _old_core is distinct from _new_core then
        new.insurance_repair_id := null;
      end if;
    end if;
  end if;
  if new.insurance_repair_id is not null then
    new.insurance_work := true;
  end if;
  if not new.insurance_work then
    new.general_work := true;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_operation_rows_insurance_guard on public.operation_rows;
create trigger trg_operation_rows_insurance_guard
  before insert or update on public.operation_rows
  for each row execute function public.operation_rows_insurance_guard();

alter table public.operation_rows drop constraint if exists operation_rows_work_kind_chk;
alter table public.operation_rows add constraint operation_rows_work_kind_chk check (insurance_work or general_work);
alter table public.operation_rows drop constraint if exists operation_rows_insurance_link_chk;
alter table public.operation_rows add constraint operation_rows_insurance_link_chk check (insurance_repair_id is null or insurance_work);

-- 수리내역 부품: 보험 부품인지, 보험 견적에 넣었는지
alter table public.operation_repair_draft_parts
  add column if not exists for_insurance boolean not null default false,
  add column if not exists sent_insurance_repair_id uuid references public.insurance_repairs(id) on delete set null,
  add column if not exists sent_to_insurance_at timestamptz;

-- 수리내역의 보험 부품을 보험수리 견적에 넣는다 (한 번만).
-- 들어간 수량만 넣고(안 씀은 건너뜀), 같은 부품번호가 견적에 이미 있으면 수량을 늘리지 않는다 (도면으로 이미 넣은 것과 겹치지 않게).
-- p_prices: {부품줄 id: 단가} — 수리내역에 단가가 0인 부품을 화면에서 찾아 온 값으로 넣을 때.
create or replace function public.add_board_parts_to_insurance(p_insurance_repair_id uuid, p_part_ids uuid[], p_prices jsonb default '{}'::jsonb)
 returns jsonb
 language plpgsql
 security invoker
 set search_path to ''
as $function$
declare
  _p record;
  _sort integer;
  _code text;
  _qty integer;
  _price numeric;
  _added integer := 0;
  _already integer := 0;
  _unused integer := 0;
begin
  if p_insurance_repair_id is null then raise exception '보험수리 건이 없어요'; end if;
  perform 1 from public.insurance_repairs where id = p_insurance_repair_id for update;
  if not found then raise exception '보험수리 건을 찾지 못했어요. 지워졌는지 확인해 주세요'; end if;
  select coalesce(max(sort_order), -1) into _sort from public.insurance_estimate_items where insurance_repair_id = p_insurance_repair_id;

  for _p in
    select * from public.operation_repair_draft_parts
     where id = any(coalesce(p_part_ids, '{}'::uuid[])) and for_insurance and sent_insurance_repair_id is null
     order by created_at, id
     for update
  loop
    _qty := case when _p.used_qty is null then coalesce(_p.quantity, 0) else least(coalesce(_p.quantity, 0), greatest(_p.used_qty, 0)) end;
    if _qty <= 0 then
      _unused := _unused + 1;
      continue;
    end if;
    _code := nullif(upper(btrim(coalesce(_p.part_code, ''))), '');
    if _code is not null and exists (
      select 1 from public.insurance_estimate_items i
       where i.insurance_repair_id = p_insurance_repair_id and i.item_type = '부품'
         and upper(btrim(coalesce(i.part_code, ''))) = _code
    ) then
      _already := _already + 1;
    else
      _price := coalesce(nullif(p_prices ->> _p.id::text, '')::numeric, nullif(_p.unit_price, 0), 0);
      _sort := _sort + 1;
      insert into public.insurance_estimate_items (insurance_repair_id, item_type, part_code, part_name, quantity, unit_price, sort_order)
      values (p_insurance_repair_id, '부품', _code, coalesce(_p.part_name, ''), _qty, round(_price)::integer, _sort);
      _added := _added + 1;
    end if;
    update public.operation_repair_draft_parts
       set sent_insurance_repair_id = p_insurance_repair_id, sent_to_insurance_at = now()
     where id = _p.id;
  end loop;

  if _added > 0 then
    update public.insurance_repairs r
       set estimate_amount = (select coalesce(sum(round(i.quantity * i.unit_price)), 0)::integer
                                from public.insurance_estimate_items i where i.insurance_repair_id = r.id)
     where r.id = p_insurance_repair_id;
  end if;
  return jsonb_build_object('added', _added, 'already', _already, 'unused', _unused);
end;
$function$;

revoke all on function public.add_board_parts_to_insurance(uuid, uuid[], jsonb) from public, anon;
grant execute on function public.add_board_parts_to_insurance(uuid, uuid[], jsonb) to authenticated;

-- 지운 작업 되살리기: 보험/일반 구분과 보험수리 연결도 되살린다 (그 보험수리가 남아 있고 다른 작업과 안 이어졌을 때만)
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

  INSERT INTO public.operation_rows (id, branch, row_index, source_tab, status_label, customer_name, machine, model, phone, address,
                                     location, technician, requirements, serial_number, entry_date, repair_start_date, repair_done_date,
                                     dispatch_date, contacted, contact_note, is_completed, notes, writer, priority, created_at, created_by,
                                     machine_id, insurance_work, general_work, insurance_repair_id)
  VALUES (_x.id, _x.branch, p_row_index, 'active', _x.status_label, _x.customer_name, _x.machine, _x.model, _x.phone, _x.address,
          _x.location, _x.technician, _x.requirements, _x.serial_number, _x.entry_date, _x.repair_start_date, _x.repair_done_date,
          _x.dispatch_date, _x.contacted, _x.contact_note, coalesce(_x.is_completed, false), _x.notes, _x.writer,
          coalesce(_x.priority, '보통'), coalesce(_born.at, now()), coalesce(_x.created_by, _born.user_id),
          _machine, coalesce(_x.insurance_work, false), coalesce(_x.general_work, true), _ins)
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

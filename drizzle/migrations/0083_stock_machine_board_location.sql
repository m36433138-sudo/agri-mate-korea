-- 재고 기계 보관 위치 + 작업현황판에 재고(중고) 기계 잇기

-- 1) 재고 기계가 지금 어디 있는지 (장흥 얀마·강진 축사·강진 얀마 등). 재고중일 때만 뜻이 있다.
alter table public.machines add column if not exists storage_location text;

alter table public.machines drop constraint if exists machines_storage_location_len;
alter table public.machines
  add constraint machines_storage_location_len
  check (storage_location is null or char_length(storage_location) between 1 and 40);

create index if not exists machines_storage_location_idx
  on public.machines (storage_location) where storage_location is not null;

-- 팔리거나 재고에서 빠지면 보관 위치는 지운다 (다시 재고가 되면 새로 적는다)
create or replace function public.machines_storage_location_clear()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if new.status is distinct from '재고중' then
    new.storage_location := null;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_machines_storage_location_clear on public.machines;
create trigger trg_machines_storage_location_clear
  before insert or update of status, storage_location on public.machines
  for each row execute function public.machines_storage_location_clear();

-- 기계를 옮긴 사람(기사 포함 직원 누구나)이 바로 적을 수 있게: 보관 위치만 바꾸는 함수 (재고중 기계만)
create or replace function public.set_machine_storage_location(p_machine_id uuid, p_location text)
 returns text
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  _loc text := nullif(btrim(regexp_replace(coalesce(p_location, ''), '\s+', ' ', 'g')), '');
  _status text;
begin
  if not public.is_staff(auth.uid()) then
    raise exception '직원만 보관 위치를 바꿀 수 있어요';
  end if;
  if _loc is not null and char_length(_loc) > 40 then
    raise exception '보관 위치는 40자까지 적을 수 있어요';
  end if;
  select m.status into _status from public.machines m where m.id = p_machine_id for update;
  if not found then
    raise exception '기계를 찾지 못했어요';
  end if;
  if _status is distinct from '재고중' then
    raise exception '재고중인 기계만 보관 위치를 적어요';
  end if;
  update public.machines set storage_location = _loc where id = p_machine_id;
  return _loc;
end;
$function$;

revoke all on function public.set_machine_storage_location(uuid, text) from public, anon;
grant execute on function public.set_machine_storage_location(uuid, text) to authenticated;

-- 2) 작업현황판 행이 어느 기계인지 (앱 전용 — 시트에는 안 간다). 재고 기계를 고치는 작업이면 손님 없이 이 기계로 수리이력을 올린다.
alter table public.operation_rows
  add column if not exists machine_id uuid references public.machines(id) on delete set null;

create index if not exists operation_rows_machine_id_idx
  on public.operation_rows (machine_id) where machine_id is not null;

-- 시트 가져오기가 그 줄에 다른 손님을 올리면(줄이 밀린 경우) 기계 연결은 끊는다.
-- 앱에서 기계를 바꾸며 저장하면 machine_id도 같이 바뀌므로 그대로 둔다.
create or replace function public.operation_rows_machine_guard()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if new.machine_id is not null
     and new.machine_id is not distinct from old.machine_id
     and coalesce(new.customer_name, '') is distinct from coalesce(old.customer_name, '') then
    new.machine_id := null;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_operation_rows_machine_guard on public.operation_rows;
create trigger trg_operation_rows_machine_guard
  before update on public.operation_rows
  for each row execute function public.operation_rows_machine_guard();

-- 3) 지운 작업 되살리기: 기계 연결도 같이 (그 기계가 아직 있을 때만)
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

  INSERT INTO public.operation_rows (id, branch, row_index, source_tab, status_label, customer_name, machine, model, phone, address,
                                     location, technician, requirements, serial_number, entry_date, repair_start_date, repair_done_date,
                                     dispatch_date, contacted, contact_note, is_completed, notes, writer, priority, created_at, created_by,
                                     machine_id)
  VALUES (_x.id, _x.branch, p_row_index, 'active', _x.status_label, _x.customer_name, _x.machine, _x.model, _x.phone, _x.address,
          _x.location, _x.technician, _x.requirements, _x.serial_number, _x.entry_date, _x.repair_start_date, _x.repair_done_date,
          _x.dispatch_date, _x.contacted, _x.contact_note, coalesce(_x.is_completed, false), _x.notes, _x.writer,
          coalesce(_x.priority, '보통'), coalesce(_born.at, now()), coalesce(_x.created_by, _born.user_id),
          _machine)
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

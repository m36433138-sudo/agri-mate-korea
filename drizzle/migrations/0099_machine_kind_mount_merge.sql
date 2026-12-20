-- 1단계: 본기계/작업기 구분 · 달린 기계 · 기계 합치기 · 작업기 묶음 판매
--
-- 1) machines.kind: 본기계(트랙터·콤바인·이앙기·관리기 …) / 작업기(로더·로타리·써레·살포기 …).
--    처음 값은 분류(classification)로 정하고, 분류가 바뀌면 같이 바뀐다(직원이 따로 고친 값은 유지).
-- 2) machines.mounted_on: 이 작업기가 달린 본기계. 주인이 같은 기계에만 달 수 있다
--    (재고는 재고 기계에, 손님 것은 그 손님 기계에). 주인이 바뀌면 저절로 떨어진다.
-- 3) mount_machine / unmount_machine: 작업기 달기·떼기 (기계 등록·수정 권한).
-- 4) merge_machines_preview / merge_machines: 같은 기계가 두 번 등록된 것 합치기 (관리자).
-- 5) sell_machine: 달린 재고 작업기를 같이 팔기(작업기마다 판매가) 또는 떼고 팔기.
--    cancel_machine_sale: 같이 판 작업기도 같이 반납(기본) 또는 손님이 가짐.
--    set_machine_sale_date: 같이 판 작업기 판매일도 같이 옮김.
-- 6) 이앙기 작업기(약제살포기·묘매트살포기·측조시비기) 중 달 이앙기가 하나로 정해지는 것은 연결.

-- ── 1) 구분 ──
CREATE OR REPLACE FUNCTION public.machine_kind_for(p_class text, p_model text DEFAULT NULL)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN coalesce(p_model, '') ~ '굴삭기' THEN '본기계'
    WHEN btrim(coalesce(p_class, '')) IN ('기타', '약제살포기', '묘매트살포기', '측조시비기', 'BALER') THEN '작업기'
    ELSE '본기계'
  END
$$;
GRANT EXECUTE ON FUNCTION public.machine_kind_for(text, text) TO authenticated;

ALTER TABLE public.machines ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE public.machines ADD COLUMN IF NOT EXISTS mounted_on uuid REFERENCES public.machines(id) ON DELETE SET NULL;
COMMENT ON COLUMN public.machines.kind IS '본기계 / 작업기 (분류로 처음 정하고 직원이 고칠 수 있음)';
COMMENT ON COLUMN public.machines.mounted_on IS '이 작업기가 달린 본기계 (주인이 같을 때만)';

-- 기존 2,800여 대는 변경 기록·수정자 없이 채운다
ALTER TABLE public.machines DISABLE TRIGGER trg_audit;
ALTER TABLE public.machines DISABLE TRIGGER trg_set_last_modifier;
ALTER TABLE public.machines DISABLE TRIGGER trg_machines_search_vec;
UPDATE public.machines SET kind = public.machine_kind_for(classification, model_name) WHERE kind IS NULL;
ALTER TABLE public.machines ENABLE TRIGGER trg_audit;
ALTER TABLE public.machines ENABLE TRIGGER trg_set_last_modifier;
ALTER TABLE public.machines ENABLE TRIGGER trg_machines_search_vec;

ALTER TABLE public.machines ALTER COLUMN kind SET NOT NULL;
ALTER TABLE public.machines DROP CONSTRAINT IF EXISTS machines_kind_check;
ALTER TABLE public.machines ADD CONSTRAINT machines_kind_check CHECK (kind IN ('본기계', '작업기'));
ALTER TABLE public.machines DROP CONSTRAINT IF EXISTS machines_mounted_on_self;
ALTER TABLE public.machines ADD CONSTRAINT machines_mounted_on_self CHECK (mounted_on IS NULL OR mounted_on <> id);
CREATE INDEX IF NOT EXISTS machines_mounted_on_idx ON public.machines (mounted_on) WHERE mounted_on IS NOT NULL;
CREATE INDEX IF NOT EXISTS machines_kind_idx ON public.machines (kind);

-- 구분 채우기 + 달기 검사 (바꾼 달기가 틀리면 막고, 다른 칸을 고쳐 안 맞게 되면 저절로 뗀다)
CREATE OR REPLACE FUNCTION public.machines_kind_mount()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _h record; _changed boolean; _lenient boolean;
BEGIN
  IF NEW.kind IS NULL
     OR (TG_OP = 'UPDATE' AND NEW.classification IS DISTINCT FROM OLD.classification AND NEW.kind IS NOT DISTINCT FROM OLD.kind) THEN
    NEW.kind := public.machine_kind_for(NEW.classification, NEW.model_name);
  END IF;
  IF NEW.mounted_on IS NULL THEN RETURN NEW; END IF;
  _changed := TG_OP = 'INSERT' OR NEW.mounted_on IS DISTINCT FROM OLD.mounted_on;
  _lenient := NOT _changed OR coalesce(current_setting('app.restoring', true), '') = 'on';
  IF NEW.mounted_on = NEW.id THEN
    IF _lenient THEN NEW.mounted_on := NULL; RETURN NEW; END IF;
    RAISE EXCEPTION '기계를 자기 자신에 달 수는 없어요';
  END IF;
  SELECT id, kind, customer_id, status, model_name INTO _h FROM public.machines WHERE id = NEW.mounted_on;
  IF NOT FOUND THEN
    IF _lenient THEN NEW.mounted_on := NULL; RETURN NEW; END IF;
    RAISE EXCEPTION '달 기계를 찾지 못했어요';
  END IF;
  IF NEW.kind <> '작업기' OR _h.kind <> '본기계'
     OR NEW.customer_id IS DISTINCT FROM _h.customer_id
     OR (NEW.customer_id IS NULL AND NEW.status IS DISTINCT FROM _h.status) THEN
    IF _lenient THEN NEW.mounted_on := NULL; RETURN NEW; END IF;
    IF NEW.kind <> '작업기' THEN RAISE EXCEPTION '작업기만 다른 기계에 달 수 있어요 (이 기계는 본기계예요)'; END IF;
    IF _h.kind <> '본기계' THEN RAISE EXCEPTION '%은(는) 작업기라 다른 작업기를 달 수 없어요', _h.model_name; END IF;
    RAISE EXCEPTION '주인이 같은 기계에만 달 수 있어요 (재고는 재고 기계에, 손님 것은 그 손님 기계에)';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_machines_kind_mount ON public.machines;
CREATE TRIGGER trg_machines_kind_mount BEFORE INSERT OR UPDATE ON public.machines
  FOR EACH ROW EXECUTE FUNCTION public.machines_kind_mount();

-- 본기계의 주인·상태·구분이 바뀌면 주인이 달라진 작업기는 떨어진다
CREATE OR REPLACE FUNCTION public.machines_units_follow()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.kind IS DISTINCT FROM OLD.kind OR NEW.customer_id IS DISTINCT FROM OLD.customer_id OR NEW.status IS DISTINCT FROM OLD.status THEN
    UPDATE public.machines u SET mounted_on = NULL
     WHERE u.mounted_on = NEW.id
       AND (NEW.kind <> '본기계' OR u.customer_id IS DISTINCT FROM NEW.customer_id
            OR (u.customer_id IS NULL AND u.status IS DISTINCT FROM NEW.status));
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_machines_units_follow ON public.machines;
CREATE TRIGGER trg_machines_units_follow AFTER UPDATE OF kind, customer_id, status ON public.machines
  FOR EACH ROW EXECUTE FUNCTION public.machines_units_follow();

-- ── 3) 달기·떼기 ──
CREATE OR REPLACE FUNCTION public.mount_machine(p_host uuid, p_unit uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _u public.machines; _h public.machines;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '작업기를 달 권한이 없어요 (기계 등록·수정 권한 필요)'; END IF;
  SELECT * INTO _u FROM public.machines WHERE id = p_unit FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '작업기를 찾지 못했어요'; END IF;
  SELECT * INTO _h FROM public.machines WHERE id = p_host FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '달 기계를 찾지 못했어요'; END IF;
  IF _u.mounted_on IS NOT DISTINCT FROM p_host THEN RETURN jsonb_build_object('unit', p_unit, 'host', p_host, 'changed', false); END IF;
  UPDATE public.machines SET mounted_on = p_host WHERE id = p_unit;
  RETURN jsonb_build_object('unit', p_unit, 'host', p_host, 'previous', _u.mounted_on, 'changed', true);
END $$;
REVOKE ALL ON FUNCTION public.mount_machine(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mount_machine(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.unmount_machine(p_unit uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _u public.machines;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '작업기를 뗄 권한이 없어요 (기계 등록·수정 권한 필요)'; END IF;
  SELECT * INTO _u FROM public.machines WHERE id = p_unit FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '작업기를 찾지 못했어요'; END IF;
  IF _u.mounted_on IS NULL THEN RETURN jsonb_build_object('unit', p_unit, 'changed', false); END IF;
  UPDATE public.machines SET mounted_on = NULL WHERE id = p_unit;
  RETURN jsonb_build_object('unit', p_unit, 'previous', _u.mounted_on, 'changed', true);
END $$;
REVOKE ALL ON FUNCTION public.unmount_machine(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unmount_machine(uuid) TO authenticated;

-- ── 4) 기계 합치기 ──
CREATE TABLE IF NOT EXISTS public.machine_merge_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  src_id uuid NOT NULL,
  dst_id uuid NOT NULL,
  src_row jsonb NOT NULL,
  dst_before jsonb NOT NULL,
  moved jsonb NOT NULL DEFAULT '{}'::jsonb,
  dropped jsonb NOT NULL DEFAULT '{}'::jsonb,
  merged_by uuid DEFAULT auth.uid(),
  merged_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.machine_merge_log ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS machine_merge_log_admin_read ON public.machine_merge_log;
CREATE POLICY machine_merge_log_admin_read ON public.machine_merge_log FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));
REVOKE INSERT, UPDATE, DELETE ON public.machine_merge_log FROM authenticated, anon;
CREATE INDEX IF NOT EXISTS machine_merge_log_dst_idx ON public.machine_merge_log (dst_id);
CREATE INDEX IF NOT EXISTS machine_merge_log_src_idx ON public.machine_merge_log (src_id);

-- 매물은 기계를 옮길 수 없게 막혀 있다: 합치기 안에서만 옮긴다
CREATE OR REPLACE FUNCTION public.used_listings_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := coalesce(auth.uid(), NEW.updated_by);
  IF TG_OP = 'UPDATE' THEN
    IF coalesce(current_setting('app.listing_move', true), '') <> 'on' THEN NEW.machine_id := OLD.machine_id; END IF;
    NEW.public_id := OLD.public_id;
    NEW.created_at := OLD.created_at;
  END IF;
  IF NEW.status IN ('listed', 'reserved') AND NEW.listed_at IS NULL THEN NEW.listed_at := now(); END IF;
  IF NEW.status = 'sold' THEN NEW.sold_at := coalesce(NEW.sold_at, now());
  ELSE NEW.sold_at := NULL; END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public._machine_brief(m public.machines)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', m.id, 'model_name', m.model_name, 'serial_number', m.serial_number, 'status', m.status, 'machine_type', m.machine_type,
    'kind', m.kind, 'classification', m.classification, 'manufacturer', m.manufacturer, 'customer_id', m.customer_id,
    'customer_name', (SELECT c.name FROM public.customers c WHERE c.id = m.customer_id),
    'entry_date', m.entry_date, 'sale_date', m.sale_date, 'sale_price', m.sale_price, 'key_number', m.key_number,
    'created_at', m.created_at)
$$;
REVOKE ALL ON FUNCTION public._machine_brief(public.machines) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._machine_merge_blocks(s public.machines, d public.machines)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _b text[] := '{}';
BEGIN
  IF s.id = d.id THEN _b := _b || '같은 기계끼리는 합칠 수 없어요'::text; END IF;
  IF s.customer_id IS NOT NULL AND d.customer_id IS NOT NULL AND s.customer_id <> d.customer_id THEN
    _b := _b || '주인이 다른 기계예요. 같은 기계가 맞으면 한쪽 주인을 먼저 고쳐 주세요'::text;
  END IF;
  RETURN _b;
END $$;
REVOKE ALL ON FUNCTION public._machine_merge_blocks(public.machines, public.machines) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.merge_machines_preview(p_src uuid, p_dst uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _s public.machines; _d public.machines; _w text[] := '{}';
  _sreal boolean; _dreal boolean;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION '기계 합치기는 관리자만 할 수 있어요';
  END IF;
  SELECT * INTO _s FROM public.machines WHERE id = p_src;
  SELECT * INTO _d FROM public.machines WHERE id = p_dst;
  IF _s.id IS NULL OR _d.id IS NULL THEN RAISE EXCEPTION '기계를 찾지 못했어요'; END IF;
  _sreal := _s.serial_number NOT LIKE '미확인-%';
  _dreal := _d.serial_number NOT LIKE '미확인-%';
  IF _sreal AND _dreal AND upper(regexp_replace(_s.serial_number, '[\s-]', '', 'g')) <> upper(regexp_replace(_d.serial_number, '[\s-]', '', 'g')) THEN
    _w := _w || ('제조번호가 서로 달라요. 남기는 기계 번호(' || _d.serial_number || ')를 쓰고 없어지는 번호는 메모에 남겨요')::text;
  END IF;
  IF NOT _dreal AND _sreal THEN _w := _w || ('남기는 기계 제조번호가 미확인이라 ' || _s.serial_number || '로 바꿔요')::text; END IF;
  IF _s.status IS DISTINCT FROM _d.status THEN
    _w := _w || ('상태가 달라요 (없어지는 쪽 ' || coalesce(_s.status, '-') || ', 남기는 쪽 ' || coalesce(_d.status, '-') || '). 남기는 쪽 상태로 둬요')::text;
  END IF;
  IF _s.customer_id IS NOT NULL AND _d.customer_id IS NULL AND _d.status IS DISTINCT FROM '판매완료' THEN
    _w := _w || '없어지는 쪽에만 주인이 있어요. 남기는 쪽이 재고라 주인은 옮기지 않아요 (반대로 남기려면 바꾸기)'::text;
  END IF;
  IF _s.kind IS DISTINCT FROM _d.kind THEN _w := _w || ('구분이 달라요. 남기는 쪽 구분(' || _d.kind || ')으로 둬요')::text; END IF;
  IF EXISTS (SELECT 1 FROM public.machine_50h_services WHERE machine_id = p_src) AND EXISTS (SELECT 1 FROM public.machine_50h_services WHERE machine_id = p_dst) THEN
    _w := _w || '50시간 A/S 기록이 양쪽에 있어요. 한 건만 남겨요 (끝난 기록 먼저)'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM public.used_listings WHERE machine_id = p_src) AND EXISTS (SELECT 1 FROM public.used_listings WHERE machine_id = p_dst) THEN
    _w := _w || '중고 매물이 양쪽에 있어요. 남기는 쪽 매물에 빈 칸만 채워요'::text;
  END IF;
  RETURN jsonb_build_object(
    'src', public._machine_brief(_s), 'dst', public._machine_brief(_d),
    'blocks', to_jsonb(public._machine_merge_blocks(_s, _d)), 'warnings', to_jsonb(_w),
    'counts', jsonb_build_object(
      'repairs', (SELECT count(*) FROM public.repairs WHERE machine_id = p_src),
      'repair_logs', (SELECT count(*) FROM public.repair_logs WHERE machine_id = p_src),
      'repair_history', (SELECT count(*) FROM public.repair_history WHERE machine_id = p_src),
      'error_codes', (SELECT count(*) FROM public.repair_error_codes WHERE machine_id = p_src),
      'insurance_repairs', (SELECT count(*) FROM public.insurance_repairs WHERE machine_id = p_src),
      'quotes', (SELECT count(*) FROM public.quotes WHERE machine_id = p_src),
      'documents', (SELECT count(*) FROM public.documents WHERE machine_id = p_src),
      'photos', (SELECT count(*) FROM public.machine_photos WHERE machine_id = p_src),
      'attachments', (SELECT count(*) FROM public.machine_attachments WHERE machine_id = p_src),
      'units', (SELECT count(*) FROM public.machines WHERE mounted_on = p_src),
      'sales_history', (SELECT count(*) FROM public.machine_sales_history WHERE machine_id = p_src OR related_machine_id = p_src),
      'operation_rows', (SELECT count(*) FROM public.operation_rows WHERE machine_id = p_src),
      'part_orders', (SELECT count(*) FROM public.part_orders WHERE machine_id = p_src),
      'purchase_items', (SELECT count(*) FROM public.purchase_items WHERE machine_id = p_src),
      'first_service', (SELECT count(*) FROM public.machine_50h_services WHERE machine_id = p_src),
      'used_listing', (SELECT count(*) FROM public.used_listings WHERE machine_id = p_src),
      'cost_sheets', (SELECT count(*) FROM public.machine_sale_costs WHERE machine_id = p_src),
      'chat_rooms', (SELECT count(*) FROM public.chat_rooms WHERE related_machine_id = p_src),
      'tasks', (SELECT count(*) FROM public.tasks WHERE related_machine_id = p_src)));
END $$;
REVOKE ALL ON FUNCTION public.merge_machines_preview(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_machines_preview(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.merge_machines(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _sid uuid := nullif(p->>'src_id', '')::uuid;
  _did uuid := nullif(p->>'dst_id', '')::uuid;
  _s public.machines; _d public.machines; _d2 public.machines;
  _blocks text[]; _moved jsonb := '{}'::jsonb; _dropped jsonb := '{}'::jsonb; _n int;
  _r record; _sl public.used_listings; _dl public.used_listings; _sc public.machine_sale_costs; _dc public.machine_sale_costs;
  _sf public.machine_50h_services; _df public.machine_50h_services;
  _units uuid[]; _sreal boolean; _dreal boolean; _note text; _log uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION '기계 합치기는 관리자만 할 수 있어요';
  END IF;
  IF _sid IS NULL OR _did IS NULL THEN RAISE EXCEPTION '합칠 두 기계를 골라 주세요'; END IF;
  -- 두 줄을 같은 순서로 잠근다
  PERFORM 1 FROM public.machines WHERE id IN (_sid, _did) ORDER BY id FOR UPDATE;
  SELECT * INTO _s FROM public.machines WHERE id = _sid;
  SELECT * INTO _d FROM public.machines WHERE id = _did;
  IF _s.id IS NULL OR _d.id IS NULL THEN RAISE EXCEPTION '기계를 찾지 못했어요'; END IF;
  _blocks := public._machine_merge_blocks(_s, _d);
  IF cardinality(_blocks) > 0 THEN RAISE EXCEPTION '%', _blocks[1]; END IF;
  PERFORM set_config('app.trash_skip', 'on', true);

  -- 그대로 옮기면 되는 것들
  UPDATE public.chat_rooms SET related_machine_id = _did WHERE related_machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('chat_rooms', _n);
  UPDATE public.documents SET machine_id = _did WHERE machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('documents', _n);
  UPDATE public.insurance_repairs SET machine_id = _did WHERE machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('insurance_repairs', _n);
  UPDATE public.machine_attachments SET machine_id = _did WHERE machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('attachments', _n);
  UPDATE public.part_orders SET machine_id = _did WHERE machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('part_orders', _n);
  UPDATE public.purchase_items SET machine_id = _did WHERE machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('purchase_items', _n);
  UPDATE public.quotes SET machine_id = _did WHERE machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('quotes', _n);
  UPDATE public.repair_error_codes SET machine_id = _did WHERE machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('error_codes', _n);
  UPDATE public.repair_history SET machine_id = _did WHERE machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('repair_history', _n);
  UPDATE public.repair_logs SET machine_id = _did WHERE machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('repair_logs', _n);
  UPDATE public.tasks SET related_machine_id = _did WHERE related_machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('tasks', _n);
  UPDATE public.machine_sales_history SET machine_id = _did WHERE machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('sales_history', _n);
  UPDATE public.machine_sales_history SET related_machine_id = _did WHERE related_machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('sales_related', _n);

  -- 수리: 기계를 바꾸면 재고 수리 표시를 다시 계산하므로, 원래 표시로 되돌린다 (청구가 바뀌지 않게)
  _n := 0;
  FOR _r IN SELECT id, stock_repair FROM public.repairs WHERE machine_id = _sid FOR UPDATE LOOP
    UPDATE public.repairs SET machine_id = _did WHERE id = _r.id;
    UPDATE public.repairs SET stock_repair = _r.stock_repair WHERE id = _r.id AND stock_repair IS DISTINCT FROM _r.stock_repair;
    _n := _n + 1;
  END LOOP;
  _moved := _moved || jsonb_build_object('repairs', _n);

  -- 작업현황판: 기계를 바꾸면 출고 준비·출고 손님이 지워지므로 되살린다
  _n := 0;
  FOR _r IN SELECT id, prep_checks, buyer_customer_id FROM public.operation_rows WHERE machine_id = _sid FOR UPDATE LOOP
    UPDATE public.operation_rows SET machine_id = _did WHERE id = _r.id;
    UPDATE public.operation_rows SET prep_checks = _r.prep_checks, buyer_customer_id = _r.buyer_customer_id WHERE id = _r.id;
    _n := _n + 1;
  END LOOP;
  _moved := _moved || jsonb_build_object('operation_rows', _n);

  -- 사진: 같은 파일이 양쪽에 있으면 남기는 쪽 사진을 쓴다
  FOR _r IN SELECT s.id sid, d.id did FROM public.machine_photos s
              JOIN public.machine_photos d ON d.machine_id = _did AND d.bucket = s.bucket AND d.file_path = s.file_path
             WHERE s.machine_id = _sid LOOP
    UPDATE public.used_listings SET photo_ids = array_replace(photo_ids, _r.sid, _r.did) WHERE _r.sid = ANY (photo_ids);
    DELETE FROM public.machine_photos WHERE id = _r.sid;
  END LOOP;
  UPDATE public.machine_photos SET machine_id = _did WHERE machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('photos', _n);

  -- 50시간 A/S: 한 대에 한 건. 끝난 기록을 남긴다
  SELECT * INTO _sf FROM public.machine_50h_services WHERE machine_id = _sid;
  IF _sf.id IS NOT NULL THEN
    SELECT * INTO _df FROM public.machine_50h_services WHERE machine_id = _did;
    IF _df.id IS NULL THEN
      UPDATE public.machine_50h_services SET machine_id = _did WHERE id = _sf.id;
      _moved := _moved || jsonb_build_object('first_service', 1);
    ELSIF _df.done_on IS NULL AND _sf.done_on IS NOT NULL THEN
      _dropped := _dropped || jsonb_build_object('first_service', to_jsonb(_df));
      DELETE FROM public.machine_50h_services WHERE id = _df.id;
      UPDATE public.machine_50h_services SET machine_id = _did WHERE id = _sf.id;
      _moved := _moved || jsonb_build_object('first_service', 1);
    ELSE
      _dropped := _dropped || jsonb_build_object('first_service', to_jsonb(_sf));
      DELETE FROM public.machine_50h_services WHERE id = _sf.id;
    END IF;
  END IF;

  -- 중고 매물: 한 대에 하나. 남기는 쪽에 있으면 빈 칸만 채운다
  SELECT * INTO _sl FROM public.used_listings WHERE machine_id = _sid;
  IF _sl.id IS NOT NULL THEN
    SELECT * INTO _dl FROM public.used_listings WHERE machine_id = _did;
    IF _dl.id IS NULL THEN
      PERFORM set_config('app.listing_move', 'on', true);
      UPDATE public.used_listings SET machine_id = _did WHERE id = _sl.id;
      PERFORM set_config('app.listing_move', 'off', true);
      IF NOT (_d.machine_type = '중고기계' AND _d.status = '재고중') THEN
        IF _d.status IS DISTINCT FROM '재고중' THEN
          UPDATE public.used_listings SET status = 'sold', publish_market = false WHERE id = _sl.id AND status <> 'sold';
        ELSE
          UPDATE public.used_listings SET status = 'hidden', publish_market = false WHERE id = _sl.id AND status <> 'hidden';
        END IF;
      END IF;
      _moved := _moved || jsonb_build_object('used_listing', 1);
    ELSE
      UPDATE public.used_listings d SET
        title = coalesce(nullif(d.title, ''), _sl.title),
        asking_price = coalesce(d.asking_price, _sl.asking_price),
        min_price = coalesce(d.min_price, _sl.min_price),
        model_year = coalesce(d.model_year, _sl.model_year),
        hours = coalesce(d.hours, _sl.hours),
        horsepower = coalesce(d.horsepower, _sl.horsepower),
        rows_count = coalesce(d.rows_count, _sl.rows_count),
        grade = coalesce(nullif(d.grade, ''), _sl.grade),
        tire_condition = coalesce(nullif(d.tire_condition, ''), _sl.tire_condition),
        region = coalesce(nullif(d.region, ''), _sl.region),
        description = coalesce(nullif(d.description, ''), _sl.description),
        highlights = CASE WHEN cardinality(d.highlights) = 0 THEN _sl.highlights ELSE d.highlights END,
        photo_ids = CASE WHEN cardinality(d.photo_ids) = 0 THEN _sl.photo_ids ELSE d.photo_ids END,
        seller_name = coalesce(nullif(d.seller_name, ''), _sl.seller_name),
        seller_phone = coalesce(nullif(d.seller_phone, ''), _sl.seller_phone),
        memo = concat_ws(' / ', nullif(d.memo, ''), CASE WHEN nullif(_sl.memo, '') IS DISTINCT FROM nullif(d.memo, '') THEN nullif(_sl.memo, '') END),
        prev_owner_customer_id = coalesce(d.prev_owner_customer_id, _sl.prev_owner_customer_id),
        prev_owner_name = coalesce(nullif(d.prev_owner_name, ''), _sl.prev_owner_name),
        prev_owner_phone = coalesce(nullif(d.prev_owner_phone, ''), _sl.prev_owner_phone)
       WHERE d.id = _dl.id;
      _dropped := _dropped || jsonb_build_object('used_listing', to_jsonb(_sl));
      DELETE FROM public.used_listings WHERE id = _sl.id;
    END IF;
  END IF;

  -- 재고 원가표(판매 전): 한 대에 하나. 양쪽에 있으면 빈 금액만 채운다
  SELECT * INTO _sc FROM public.machine_sale_costs WHERE machine_id = _sid AND history_id IS NULL;
  IF _sc.id IS NOT NULL THEN
    SELECT * INTO _dc FROM public.machine_sale_costs WHERE machine_id = _did AND history_id IS NULL;
    IF _dc.id IS NULL THEN
      UPDATE public.machine_sale_costs SET machine_id = _did WHERE id = _sc.id;
    ELSE
      UPDATE public.machine_sale_costs SET
        purchase_cost = coalesce(nullif(purchase_cost, 0), _sc.purchase_cost),
        parts_cost = CASE WHEN parts_cost = 0 THEN _sc.parts_cost ELSE parts_cost END,
        labor_cost = CASE WHEN labor_cost = 0 THEN _sc.labor_cost ELSE labor_cost END,
        transport_cost = CASE WHEN transport_cost = 0 THEN _sc.transport_cost ELSE transport_cost END,
        other_cost = CASE WHEN other_cost = 0 THEN _sc.other_cost ELSE other_cost END,
        memo = concat_ws(' / ', nullif(memo, ''), CASE WHEN nullif(_sc.memo, '') IS DISTINCT FROM nullif(memo, '') THEN nullif(_sc.memo, '') END),
        updated_at = now(), updated_by = auth.uid()
       WHERE id = _dc.id;
      _dropped := _dropped || jsonb_build_object('cost_sheet', to_jsonb(_sc));
      DELETE FROM public.machine_sale_costs WHERE id = _sc.id;
    END IF;
  END IF;
  UPDATE public.machine_sale_costs SET machine_id = _did WHERE machine_id = _sid; GET DIAGNOSTICS _n = ROW_COUNT; _moved := _moved || jsonb_build_object('cost_sheets', _n);

  -- 없어지는 기계에 달린 작업기는 잠시 떼었다가 남기는 기계에 다시 단다 (주인이 맞을 때)
  SELECT array_agg(id) INTO _units FROM public.machines WHERE mounted_on = _sid;
  UPDATE public.machines SET mounted_on = NULL WHERE mounted_on = _sid;

  _sreal := _s.serial_number NOT LIKE '미확인-%';
  _dreal := _d.serial_number NOT LIKE '미확인-%';
  _note := CASE
    WHEN _sreal AND _dreal AND upper(regexp_replace(_s.serial_number, '[\s-]', '', 'g')) <> upper(regexp_replace(_d.serial_number, '[\s-]', '', 'g'))
      THEN '합친 기계 제조번호 ' || _s.serial_number
  END;

  DELETE FROM public.machines WHERE id = _sid;

  UPDATE public.machines SET
    serial_number = CASE WHEN NOT _dreal AND _sreal THEN _s.serial_number ELSE serial_number END,
    engine_number = coalesce(nullif(engine_number, ''), _s.engine_number),
    manufacturer = coalesce(nullif(manufacturer, ''), _s.manufacturer),
    classification = coalesce(nullif(classification, ''), _s.classification),
    salesperson = coalesce(nullif(salesperson, ''), _s.salesperson),
    ecu_mapped = coalesce(ecu_mapped, _s.ecu_mapped),
    ecu_hp = coalesce(ecu_hp, _s.ecu_hp),
    catalog_id = coalesce(catalog_id, _s.catalog_id),
    key_number = coalesce(nullif(key_number, ''), _s.key_number),
    storage_location = CASE WHEN status = '재고중' THEN coalesce(storage_location, _s.storage_location) ELSE storage_location END,
    purchase_price = coalesce(purchase_price, _s.purchase_price),
    customer_id = CASE WHEN customer_id IS NULL AND status = '판매완료' THEN _s.customer_id ELSE customer_id END,
    sale_price = CASE WHEN status = '판매완료' THEN coalesce(sale_price, _s.sale_price) ELSE sale_price END,
    sale_date = CASE WHEN status = '판매완료' THEN coalesce(sale_date, _s.sale_date) ELSE sale_date END,
    mounted_on = coalesce(mounted_on, _s.mounted_on),
    notes = nullif(concat_ws(' / ', nullif(notes, ''),
                   CASE WHEN nullif(btrim(_s.notes), '') IS DISTINCT FROM nullif(btrim(notes), '') THEN nullif(btrim(_s.notes), '') END,
                   _note), '')
   WHERE id = _did;
  SELECT * INTO _d2 FROM public.machines WHERE id = _did;

  UPDATE public.machines u SET mounted_on = _did
   WHERE u.id = ANY (coalesce(_units, '{}'::uuid[])) AND u.kind = '작업기' AND _d2.kind = '본기계'
     AND u.customer_id IS NOT DISTINCT FROM _d2.customer_id AND (u.customer_id IS NOT NULL OR u.status IS NOT DISTINCT FROM _d2.status);
  GET DIAGNOSTICS _n = ROW_COUNT;
  _moved := _moved || jsonb_build_object('units', _n, 'units_dropped', coalesce(cardinality(_units), 0) - _n);

  INSERT INTO public.machine_merge_log (src_id, dst_id, src_row, dst_before, moved, dropped, merged_by_name)
  VALUES (_sid, _did, to_jsonb(_s) - 'search_vec', to_jsonb(_d) - 'search_vec', _moved, _dropped, public._actor_name(auth.uid()))
  RETURNING id INTO _log;
  PERFORM set_config('app.trash_skip', 'off', true);
  RETURN jsonb_build_object('dst_id', _did, 'log_id', _log, 'moved', _moved, 'dropped', _dropped);
END $$;
REVOKE ALL ON FUNCTION public.merge_machines(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_machines(jsonb) TO authenticated;

-- ── 5) 판매 처리: 달린 재고 작업기를 같이 팔기 ──
CREATE OR REPLACE FUNCTION public.sell_machine(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _mid uuid := nullif(p->>'machine_id', '')::uuid;
  _m public.machines;
  _link_only boolean := coalesce((p->>'link_only')::boolean, false);
  _b jsonb := coalesce(p->'buyer', '{}'::jsonb);
  _bmode text := coalesce(nullif(_b->>'mode', ''), 'existing');
  _buyer uuid;
  _bname text; _bphone text;
  _label text;
  _price bigint := nullif(p->>'sale_price', '')::numeric::bigint;
  _date date := coalesce(nullif(p->>'sale_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _notes text := nullif(btrim(p->>'notes'), '');
  _po jsonb := p->'prev_owner';
  _poid uuid; _poname text; _pophone text;
  _t jsonb := p->'trade_in';
  _tmode text; _tid uuid; _tm public.machines; _tprice bigint; _tserial text; _tmaker text; _tmodel text;
  _tprev jsonb;
  _c jsonb := CASE WHEN jsonb_typeof(p->'costs') = 'object' THEN p->'costs' END;
  _pc bigint; _hid uuid;
  _units jsonb := CASE WHEN jsonb_typeof(p->'attachments') = 'array' THEN p->'attachments' END;
  _u record; _ua jsonb; _uid uuid; _uprice bigint; _uhid uuid; _sell uuid[] := '{}'; _sold jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '판매 처리 권한이 없어요 (기계 등록·수정 권한 필요)'; END IF;
  SELECT * INTO _m FROM public.machines WHERE id = _mid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '기계를 찾지 못했어요'; END IF;
  IF _m.status IS DISTINCT FROM '재고중' THEN RAISE EXCEPTION '재고인 기계만 판매할 수 있어요 (지금: %)', coalesce(_m.status, '-'); END IF;
  IF NOT _link_only AND (_price IS NULL OR _price < 0) THEN RAISE EXCEPTION '판매가를 넣어 주세요'; END IF;
  IF _link_only THEN _c := NULL; _units := NULL; END IF;
  IF _c IS NOT NULL THEN
    _pc := nullif(_c->>'purchase_cost', '')::numeric::bigint;
    IF _pc < 0 OR coalesce(nullif(_c->>'parts_cost', '')::numeric, 0) < 0 OR coalesce(nullif(_c->>'labor_cost', '')::numeric, 0) < 0
       OR coalesce(nullif(_c->>'transport_cost', '')::numeric, 0) < 0 OR coalesce(nullif(_c->>'other_cost', '')::numeric, 0) < 0 THEN
      RAISE EXCEPTION '손익 금액은 0원 이상으로 넣어 주세요';
    END IF;
  END IF;

  IF _bmode = 'existing' THEN
    _buyer := nullif(_b->>'customer_id', '')::uuid;
    SELECT name, phone INTO _bname, _bphone FROM public.customers WHERE id = _buyer;
    IF _bname IS NULL THEN RAISE EXCEPTION '고객을 골라 주세요'; END IF;
  ELSIF _bmode = 'new' THEN
    _bname := nullif(btrim(_b->>'name'), '');
    IF _bname IS NULL THEN RAISE EXCEPTION '새 고객 이름을 적어 주세요'; END IF;
    _bphone := coalesce(btrim(_b->>'phone'), '');
    INSERT INTO public.customers (name, phone, address) VALUES (_bname, _bphone, nullif(btrim(_b->>'address'), ''))
    RETURNING id INTO _buyer;
  ELSIF _bmode = 'unknown' THEN
    IF _link_only THEN RAISE EXCEPTION '고객 연결은 고객을 골라야 해요'; END IF;
    _label := coalesce(nullif(btrim(_b->>'name'), ''), '이름 모름');
  ELSE
    RAISE EXCEPTION '구매자 종류가 잘못됐어요';
  END IF;

  -- 달린 재고 작업기: 같이 팔지(작업기마다 판매가) 떼어 둘지. 예전 화면(목록 없음)은 떼어 둔다.
  IF _units IS NOT NULL THEN
    FOR _u IN SELECT id, model_name FROM public.machines WHERE mounted_on = _mid AND status = '재고중' ORDER BY created_at FOR UPDATE LOOP
      SELECT x INTO _ua FROM jsonb_array_elements(_units) x WHERE x->>'machine_id' = _u.id::text LIMIT 1;
      IF _ua IS NULL THEN RAISE EXCEPTION '달린 작업기 %을(를) 같이 팔지 떼어 둘지 골라 주세요', _u.model_name; END IF;
      IF coalesce(nullif(_ua->>'action', ''), 'sell') = 'sell' THEN
        _uprice := coalesce(nullif(_ua->>'price', '')::numeric::bigint, 0);
        IF _uprice < 0 THEN RAISE EXCEPTION '작업기 % 판매가가 잘못됐어요', _u.model_name; END IF;
        _sell := _sell || _u.id;
      ELSIF _ua->>'action' <> 'detach' THEN
        RAISE EXCEPTION '작업기 처리 방법이 잘못됐어요';
      END IF;
    END LOOP;
    UPDATE public.machines SET mounted_on = NULL WHERE id = ANY (_sell);
  END IF;

  IF _po IS NOT NULL AND jsonb_typeof(_po) = 'object' AND EXISTS (SELECT 1 FROM public.used_listings WHERE machine_id = _mid) THEN
    _poname := nullif(btrim(_po->>'name'), '');
    _pophone := nullif(btrim(_po->>'phone'), '');
    SELECT prev_owner_customer_id INTO _poid FROM public.used_listings WHERE machine_id = _mid;
    IF _poid IS NULL AND coalesce((_po->>'register')::boolean, false) AND _poname IS NOT NULL THEN
      INSERT INTO public.customers (name, phone) VALUES (_poname, coalesce(_pophone, '')) RETURNING id INTO _poid;
    END IF;
    UPDATE public.used_listings
       SET prev_owner_name = _poname, prev_owner_phone = _pophone, prev_owner_customer_id = _poid,
           fuel_card_status = CASE WHEN _po->>'fuel_card_status' IN ('pending', 'done', 'na') THEN _po->>'fuel_card_status' ELSE fuel_card_status END
     WHERE machine_id = _mid;
  END IF;

  UPDATE public.machines
     SET status = '판매완료', customer_id = _buyer,
         sale_price = CASE WHEN _link_only THEN NULL ELSE _price END,
         sale_date = CASE WHEN _link_only THEN NULL ELSE _date END,
         purchase_price = CASE WHEN _pc IS NOT NULL THEN _pc::integer ELSE purchase_price END,
         notes = CASE WHEN _label IS NOT NULL THEN concat_ws(' / ', nullif(_m.notes, ''), '구매자: ' || _label) ELSE _m.notes END
   WHERE id = _mid;
  INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes)
  VALUES (_mid, CASE WHEN _link_only THEN 'customer_link' ELSE 'sale' END, _date, _m.customer_id, _buyer,
          CASE WHEN _link_only THEN NULL ELSE _price END,
          nullif(concat_ws(' / ', _notes, CASE WHEN _label IS NOT NULL THEN '구매자: ' || _label END), ''))
  RETURNING id INTO _hid;

  -- 팔기 전에 모아 둔 재고 원가는 이 판매의 손익이 된다
  IF NOT _link_only THEN
    UPDATE public.machine_sale_costs SET history_id = _hid, updated_at = now() WHERE machine_id = _mid AND history_id IS NULL;
  END IF;
  IF _c IS NOT NULL THEN
    INSERT INTO public.machine_sale_costs AS sc (history_id, machine_id, purchase_cost, parts_cost, labor_cost, transport_cost, other_cost, memo, updated_by)
    VALUES (_hid, _mid, _pc,
            coalesce(nullif(_c->>'parts_cost', '')::numeric::bigint, 0), coalesce(nullif(_c->>'labor_cost', '')::numeric::bigint, 0),
            coalesce(nullif(_c->>'transport_cost', '')::numeric::bigint, 0),
            coalesce(nullif(_c->>'other_cost', '')::numeric::bigint, 0), nullif(btrim(coalesce(_c->>'memo', '')), ''), auth.uid())
    ON CONFLICT (history_id) DO UPDATE
      SET purchase_cost = EXCLUDED.purchase_cost, parts_cost = EXCLUDED.parts_cost, labor_cost = EXCLUDED.labor_cost,
          transport_cost = EXCLUDED.transport_cost, other_cost = EXCLUDED.other_cost, memo = EXCLUDED.memo, updated_by = auth.uid(), updated_at = now();
  END IF;

  -- 같이 파는 작업기: 작업기마다 판매 기록(판매가 0원이면 원장 줄 없이 본기계 값에 포함), 다시 본기계에 단다
  FOREACH _uid IN ARRAY _sell LOOP
    SELECT x INTO _ua FROM jsonb_array_elements(_units) x WHERE x->>'machine_id' = _uid::text LIMIT 1;
    _uprice := coalesce(nullif(_ua->>'price', '')::numeric::bigint, 0);
    UPDATE public.machines
       SET status = '판매완료', customer_id = _buyer, sale_price = _uprice, sale_date = _date, mounted_on = _mid,
           notes = CASE WHEN _label IS NOT NULL THEN concat_ws(' / ', nullif(notes, ''), '구매자: ' || _label) ELSE notes END
     WHERE id = _uid;
    INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, related_machine_id)
    VALUES (_uid, 'sale', _date, NULL, _buyer, _uprice, '같이 판매 (' || coalesce(_m.model_name, '') || ')', _mid)
    RETURNING id INTO _uhid;
    UPDATE public.machine_sale_costs SET history_id = _uhid, updated_at = now() WHERE machine_id = _uid AND history_id IS NULL;
    _sold := _sold || jsonb_build_object('machine_id', _uid, 'price', _uprice, 'sale_history_id', _uhid);
  END LOOP;

  IF NOT _link_only AND _t IS NOT NULL AND jsonb_typeof(_t) = 'object' THEN
    _tmode := coalesce(nullif(_t->>'mode', ''), 'new');
    _tprice := nullif(_t->>'price', '')::numeric::bigint;
    IF _tprice IS NULL OR _tprice < 0 THEN RAISE EXCEPTION '보상 중고 매입가(보상가)를 넣어 주세요'; END IF;
    IF _tmode = 'existing' THEN
      SELECT * INTO _tm FROM public.machines WHERE id = nullif(_t->>'machine_id', '')::uuid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '보상으로 받을 기계를 찾지 못했어요'; END IF;
      IF _buyer IS NULL OR _tm.customer_id IS DISTINCT FROM _buyer THEN RAISE EXCEPTION '구매자의 기계만 보상으로 받을 수 있어요'; END IF;
      IF _tm.id = _mid OR _tm.id = ANY (_sell) THEN RAISE EXCEPTION '파는 기계를 보상으로 받을 수는 없어요'; END IF;
      _tprev := jsonb_build_object(
        'machine_type', _tm.machine_type, 'status', _tm.status, 'customer_id', _tm.customer_id,
        'sale_price', _tm.sale_price, 'sale_date', _tm.sale_date, 'entry_date', _tm.entry_date, 'purchase_price', _tm.purchase_price,
        'listing', (SELECT jsonb_build_object('status', l.status, 'publish_market', l.publish_market, 'listed_at', l.listed_at, 'sold_at', l.sold_at,
                      'prev_owner_customer_id', l.prev_owner_customer_id, 'prev_owner_name', l.prev_owner_name, 'prev_owner_phone', l.prev_owner_phone,
                      'fuel_card_status', l.fuel_card_status)
                    FROM public.used_listings l WHERE l.machine_id = _tm.id));
      UPDATE public.machines
         SET status = '재고중', machine_type = '중고기계', customer_id = NULL, sale_price = NULL, sale_date = NULL,
             entry_date = _date, purchase_price = _tprice
       WHERE id = _tm.id;
      _tid := _tm.id;
    ELSE
      _tmodel := upper(nullif(btrim(_t->>'model_name'), ''));
      IF _tmodel IS NULL THEN RAISE EXCEPTION '보상 중고 모델명을 적어 주세요'; END IF;
      _tmaker := coalesce(nullif(btrim(_t->>'manufacturer'), ''), '얀마');
      _tserial := nullif(btrim(_t->>'serial_number'), '');
      IF _tserial IS NULL THEN
        IF _tmaker ~* '^(얀마|yanmar)$' THEN RAISE EXCEPTION '얀마 기계는 보상 중고도 제조번호를 적어 주세요'; END IF;
        _tserial := '미확인-' || substr(md5(gen_random_uuid()::text), 1, 8);
      END IF;
      BEGIN
        INSERT INTO public.machines (model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price, notes)
        VALUES (_tmodel, _tserial, _tmaker, coalesce(nullif(_t->>'classification', ''), '농업용트랙터'), '중고기계', '재고중', _date, _tprice,
                concat_ws(' / ', nullif(btrim(_t->>'notes'), ''), '보상 중고 (' || coalesce(_m.model_name, '') || ' 판매)'))
        RETURNING id INTO _tid;
      EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION '제조번호 %인 기계가 이미 있어요. 손님 기계로 등록돼 있으면 「구매자 기계에서 고르기」로 골라 주세요', _tserial;
      END;
      _tprev := jsonb_build_object('created', true);
      UPDATE public.used_listings
         SET prev_owner_customer_id = _buyer,
             prev_owner_name = coalesce(_bname, _label),
             prev_owner_phone = nullif(_bphone, ''),
             fuel_card_status = 'pending'
       WHERE machine_id = _tid;
    END IF;
    INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, related_machine_id, prev_state)
    VALUES (_tid, 'trade_in', _date, _buyer, NULL, _tprice, '보상 중고 (' || coalesce(_m.model_name, '') || ' 판매)', _mid, _tprev);
  END IF;

  RETURN jsonb_build_object('buyer_customer_id', _buyer, 'prev_owner_customer_id', _poid, 'trade_in_machine_id', _tid,
                            'sale_history_id', _hid, 'attachments', _sold);
END $function$;
REVOKE ALL ON FUNCTION public.sell_machine(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sell_machine(jsonb) TO authenticated;

-- ── 판매 취소: 같이 판 작업기도 같이 반납(기본) 또는 손님이 가짐 ──
CREATE OR REPLACE FUNCTION public.cancel_machine_sale(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _mid uuid := nullif(p->>'machine_id', '')::uuid;
  _m public.machines;
  _date date := coalesce(nullif(p->>'return_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _refund bigint := nullif(p->>'refund_amount', '')::numeric::bigint;
  _deduct bigint := coalesce(nullif(p->>'deduction', '')::numeric::bigint, 0);
  _reason text := nullif(btrim(p->>'reason'), '');
  _fuel_moved boolean := coalesce((p->>'fuel_moved')::boolean, true);
  _sale_date date;
  _l public.used_listings;
  _h record;
  _act text;
  _tm public.machines;
  _ps jsonb;
  _back uuid[] := '{}';
  _kept uuid[] := '{}';
  _tnotes text := '';
  _hs_at timestamptz;
  _ul public.used_listings;
  _ubk uuid[] := '{}';
  _ukp uuid[] := '{}';
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::public.app_role)
          OR (public.has_role(auth.uid(), 'employee'::public.app_role) AND public.has_permission(auth.uid(), 'edit_machines'))) THEN
    RAISE EXCEPTION '판매 취소 권한이 없어요 (기계 수정 권한 필요)';
  END IF;
  SELECT * INTO _m FROM public.machines WHERE id = _mid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '기계를 찾지 못했어요'; END IF;
  IF _m.status IS DISTINCT FROM '판매완료' THEN RAISE EXCEPTION '판매완료인 기계만 판매 취소할 수 있어요 (지금: %)', coalesce(_m.status, '-'); END IF;
  IF _m.machine_type = '타사기계' THEN RAISE EXCEPTION '타사기계는 판 기계가 아니라서 판매 취소가 없어요'; END IF;
  IF _reason IS NULL THEN RAISE EXCEPTION '반납 사유를 적어 주세요'; END IF;
  IF _refund IS NULL OR _refund < 0 THEN RAISE EXCEPTION '환불액을 넣어 주세요 (안 돌려주면 0)'; END IF;
  IF _deduct < 0 THEN RAISE EXCEPTION '공제액이 잘못됐어요'; END IF;
  _sale_date := coalesce(_m.sale_date,
    (SELECT max(event_date) FROM public.machine_sales_history WHERE machine_id = _mid AND event_type = 'sale'));
  IF _sale_date IS NOT NULL AND _date < _sale_date THEN RAISE EXCEPTION '반납일이 판매일(%)보다 빨라요', _sale_date; END IF;
  SELECT created_at INTO _hs_at FROM public.machine_sales_history WHERE machine_id = _mid AND event_type = 'sale' ORDER BY created_at DESC LIMIT 1;

  -- 매물의 전 주인·면세유는 원래대로 되돌린다 (트리거가 반납한 손님을 전 주인으로 바꾸기 때문)
  SELECT * INTO _l FROM public.used_listings WHERE machine_id = _mid;

  UPDATE public.machines SET status = '재고중', customer_id = NULL, sale_price = NULL, sale_date = NULL WHERE id = _mid;

  IF _l.id IS NOT NULL THEN
    UPDATE public.used_listings
       SET status = 'preparing', publish_market = false, listed_at = NULL, sold_at = NULL,
           prev_owner_customer_id = _l.prev_owner_customer_id, prev_owner_name = _l.prev_owner_name, prev_owner_phone = _l.prev_owner_phone,
           fuel_card_status = CASE WHEN _fuel_moved THEN 'pending' ELSE _l.fuel_card_status END
     WHERE machine_id = _mid;
  ELSIF _m.machine_type = '중고기계' THEN
    -- 매물 없이 팔렸던 중고(예전 기록)는 트리거가 새로 만든 매물에서 전 주인을 비운다
    UPDATE public.used_listings
       SET prev_owner_customer_id = NULL, prev_owner_name = NULL, prev_owner_phone = NULL,
           fuel_card_status = CASE WHEN _fuel_moved THEN 'pending' ELSE 'na' END
     WHERE machine_id = _mid;
  END IF;

  -- 그 판매 때 같이 판 작업기: 같이 반납(기본)이면 재고로 돌리고 다시 달기, 손님이 가지면 그대로(저절로 떨어짐)
  IF _hs_at IS NOT NULL THEN
    FOR _h IN
      SELECT h.machine_id, m.model_name
        FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id
       WHERE h.event_type = 'sale' AND h.related_machine_id = _mid AND h.machine_id <> _mid AND h.created_at >= _hs_at
         AND m.status = '판매완료' AND m.customer_id IS NOT DISTINCT FROM _m.customer_id
         AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history r WHERE r.machine_id = h.machine_id AND r.event_type = 'return' AND r.created_at > h.created_at)
       ORDER BY h.created_at
    LOOP
      _act := NULL;
      SELECT x->>'action' INTO _act FROM jsonb_array_elements(coalesce(p->'attachments', '[]'::jsonb)) x WHERE x->>'machine_id' = _h.machine_id::text LIMIT 1;
      _act := coalesce(nullif(_act, ''), 'back');
      IF _act = 'keep' THEN
        _ukp := _ukp || _h.machine_id;
        _tnotes := concat_ws(' / ', nullif(_tnotes, ''), '작업기 ' || _h.model_name || '은(는) 손님이 가짐');
        CONTINUE;
      END IF;
      IF _act <> 'back' THEN RAISE EXCEPTION '작업기 처리 방법이 잘못됐어요'; END IF;
      SELECT * INTO _ul FROM public.used_listings WHERE machine_id = _h.machine_id;
      UPDATE public.machines SET status = '재고중', customer_id = NULL, sale_price = NULL, sale_date = NULL, mounted_on = _mid WHERE id = _h.machine_id;
      IF _ul.id IS NOT NULL THEN
        UPDATE public.used_listings
           SET status = 'preparing', publish_market = false, listed_at = NULL, sold_at = NULL,
               prev_owner_customer_id = _ul.prev_owner_customer_id, prev_owner_name = _ul.prev_owner_name, prev_owner_phone = _ul.prev_owner_phone,
               fuel_card_status = _ul.fuel_card_status
         WHERE machine_id = _h.machine_id;
      END IF;
      INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, related_machine_id)
      VALUES (_h.machine_id, 'return', _date, _m.customer_id, NULL, 0, '같이 반납 (' || coalesce(_m.model_name, '') || ')', _mid);
      _ubk := _ubk || _h.machine_id;
      _tnotes := concat_ws(' / ', nullif(_tnotes, ''), '작업기 ' || _h.model_name || ' 같이 반납');
    END LOOP;
  END IF;

  -- 그 판매 때 받은 보상 중고
  FOR _h IN
    SELECT h.id, h.machine_id, h.prev_state, m.model_name, m.status
      FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id
     WHERE h.event_type = 'trade_in' AND h.related_machine_id = _mid AND (_sale_date IS NULL OR h.event_date >= _sale_date)
       AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history b WHERE b.event_type = 'trade_in_back' AND b.related_machine_id = _mid AND b.machine_id = h.machine_id AND b.created_at > h.created_at)
     ORDER BY h.created_at
  LOOP
    SELECT x->>'action' INTO _act FROM jsonb_array_elements(coalesce(p->'trade_ins', '[]'::jsonb)) x WHERE x->>'machine_id' = _h.machine_id::text;
    IF _act IS NULL THEN RAISE EXCEPTION '보상 중고 %을(를) 돌려줄지 우리가 가질지 골라 주세요', _h.model_name; END IF;
    IF _act = 'keep' THEN
      _kept := _kept || _h.machine_id;
      _tnotes := concat_ws(' / ', nullif(_tnotes, ''), '보상 중고 ' || _h.model_name || '은(는) 우리가 가짐');
      CONTINUE;
    END IF;
    IF _act <> 'back' THEN RAISE EXCEPTION '보상 중고 처리 방법이 잘못됐어요'; END IF;
    SELECT * INTO _tm FROM public.machines WHERE id = _h.machine_id FOR UPDATE;
    IF _tm.status IS DISTINCT FROM '재고중' THEN
      RAISE EXCEPTION '보상 중고 %은(는) 이미 재고가 아니라(지금: %) 돌려줄 수 없어요. 「우리가 가짐」으로 골라 주세요', _tm.model_name, coalesce(_tm.status, '-');
    END IF;
    _ps := coalesce(_h.prev_state, '{}'::jsonb);
    IF coalesce((_ps->>'created')::boolean, false) OR NOT (_ps ? 'status') THEN
      -- 판매 때 새로 넣은 손님 기계: 손님 기계(타사기계)로 돌려준다
      UPDATE public.machines
         SET status = '판매완료', machine_type = '타사기계', customer_id = _m.customer_id, sale_price = NULL, sale_date = NULL, purchase_price = NULL,
             notes = concat_ws(' / ', nullif(_tm.notes, ''), '보상 중고였다가 판매 취소로 돌려줌')
       WHERE id = _tm.id;
      DELETE FROM public.used_listings WHERE machine_id = _tm.id;
    ELSE
      -- 원래 손님 기계: 받기 전 상태로
      UPDATE public.machines
         SET machine_type = _ps->>'machine_type', status = _ps->>'status', customer_id = nullif(_ps->>'customer_id', '')::uuid,
             sale_price = nullif(_ps->>'sale_price', '')::numeric, sale_date = nullif(_ps->>'sale_date', '')::date,
             entry_date = coalesce(nullif(_ps->>'entry_date', '')::date, _tm.entry_date), purchase_price = nullif(_ps->>'purchase_price', '')::numeric
       WHERE id = _tm.id;
      IF jsonb_typeof(_ps->'listing') = 'object' THEN
        UPDATE public.used_listings
           SET status = _ps->'listing'->>'status', publish_market = coalesce((_ps->'listing'->>'publish_market')::boolean, false),
               listed_at = nullif(_ps->'listing'->>'listed_at', '')::timestamptz, sold_at = nullif(_ps->'listing'->>'sold_at', '')::timestamptz,
               prev_owner_customer_id = nullif(_ps->'listing'->>'prev_owner_customer_id', '')::uuid,
               prev_owner_name = _ps->'listing'->>'prev_owner_name', prev_owner_phone = _ps->'listing'->>'prev_owner_phone',
               fuel_card_status = coalesce(_ps->'listing'->>'fuel_card_status', 'pending')
         WHERE machine_id = _tm.id;
      ELSE
        DELETE FROM public.used_listings WHERE machine_id = _tm.id;
      END IF;
    END IF;
    INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, related_machine_id)
    VALUES (_tm.id, 'trade_in_back', _date, NULL, _m.customer_id, NULL, '판매 취소로 손님에게 돌려줌 (' || coalesce(_m.model_name, '') || ' 반납)', _mid);
    _back := _back || _tm.id;
    _tnotes := concat_ws(' / ', nullif(_tnotes, ''), '보상 중고 ' || _tm.model_name || ' 돌려줌');
  END LOOP;

  INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, deduction, notes)
  VALUES (_mid, 'return', _date, _m.customer_id, NULL, _refund, nullif(_deduct, 0),
          concat_ws(' / ', _reason, CASE WHEN _deduct > 0 THEN '공제 ' || to_char(_deduct, 'FM999,999,999,990') || '원' END, nullif(_tnotes, '')));

  RETURN jsonb_build_object('machine_id', _mid, 'trade_ins_back', to_jsonb(_back), 'trade_ins_kept', to_jsonb(_kept),
                            'attachments_back', to_jsonb(_ubk), 'attachments_kept', to_jsonb(_ukp));
END $$;
REVOKE ALL ON FUNCTION public.cancel_machine_sale(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_machine_sale(jsonb) TO authenticated;

-- ── 판매일 고치기: 같이 판 작업기 판매일도 같이 ──
CREATE OR REPLACE FUNCTION public.set_machine_sale_date(p_history uuid, p_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _h public.machine_sales_history;
  _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
  _trade uuid[];
  _units uuid[];
BEGIN
  IF NOT (public.can_manage_used() OR public._can_manage_receivables()) THEN
    RAISE EXCEPTION '판매일을 고칠 권한이 없어요 (기계 등록·수정 또는 미수금 관리 권한 필요)';
  END IF;
  SELECT * INTO _h FROM public.machine_sales_history WHERE id = p_history FOR UPDATE;
  IF NOT FOUND OR _h.event_type IS DISTINCT FROM 'sale' THEN RAISE EXCEPTION '판매 기록을 찾지 못했어요'; END IF;
  IF p_date IS NULL OR p_date > _today THEN RAISE EXCEPTION '판매일을 확인해 주세요 (오늘 뒤 날짜는 안 돼요)'; END IF;
  IF coalesce((SELECT r.event_type FROM public.machine_sales_history r
                WHERE r.machine_id = _h.machine_id AND r.created_at > _h.created_at AND r.event_type IN ('sale', 'return', 'trade_in')
                ORDER BY r.created_at LIMIT 1), '') = 'return' THEN
    RAISE EXCEPTION '판매 취소(반납)된 판매는 날짜를 바꿀 수 없어요';
  END IF;
  IF _h.event_date = p_date THEN RETURN jsonb_build_object('changed', false); END IF;

  UPDATE public.machine_sales_history SET event_date = p_date WHERE id = p_history;
  WITH t AS (
    UPDATE public.machine_sales_history SET event_date = p_date
     WHERE event_type = 'trade_in' AND related_machine_id = _h.machine_id AND machine_id <> _h.machine_id
       AND event_date = _h.event_date AND from_customer_id IS NOT DISTINCT FROM _h.to_customer_id
    RETURNING machine_id)
  SELECT array_agg(machine_id) INTO _trade FROM t;
  WITH u AS (
    UPDATE public.machine_sales_history SET event_date = p_date
     WHERE event_type = 'sale' AND related_machine_id = _h.machine_id AND machine_id <> _h.machine_id
       AND event_date = _h.event_date AND to_customer_id IS NOT DISTINCT FROM _h.to_customer_id AND created_at >= _h.created_at
    RETURNING machine_id)
  SELECT array_agg(machine_id) INTO _units FROM u;
  UPDATE public.machines SET entry_date = p_date WHERE id = ANY (coalesce(_trade, '{}'::uuid[])) AND entry_date = _h.event_date;
  UPDATE public.machines SET sale_date = p_date
   WHERE (id = _h.machine_id OR id = ANY (coalesce(_units, '{}'::uuid[]))) AND status = '판매완료' AND sale_date = _h.event_date;
  UPDATE public.used_listings SET sold_at = (p_date + time '12:00') AT TIME ZONE 'Asia/Seoul'
   WHERE (machine_id = _h.machine_id OR machine_id = ANY (coalesce(_units, '{}'::uuid[])))
     AND status = 'sold' AND (sold_at AT TIME ZONE 'Asia/Seoul')::date = _h.event_date;
  RETURN jsonb_build_object('changed', true, 'from', _h.event_date, 'to', p_date,
                            'trade_ins', cardinality(coalesce(_trade, '{}'::uuid[])),
                            'attachments', cardinality(coalesce(_units, '{}'::uuid[])),
                            'before_switch', p_date < public.ledger_switch_date());
END $function$;

-- ── 6) 이앙기 작업기 연결: 같은 손님의 이앙기 중 하나로 정해질 때만 ──
WITH units AS (
  SELECT u.id, u.customer_id, u.status, u.serial_number,
         (regexp_match(upper(replace(u.model_name, ' ', '')), '^(?:PS|TS)([4-9])D'))[1] AS r1,
         (regexp_match(upper(replace(u.model_name, ' ', '')), '^T?FT0?([4-9])(?![0-9])'))[1] AS r2
    FROM public.machines u
   WHERE u.kind = '작업기' AND u.mounted_on IS NULL AND u.customer_id IS NOT NULL
     AND u.classification IN ('약제살포기', '묘매트살포기', '측조시비기')
), hosts AS (
  SELECT h.id, h.customer_id, h.status, h.serial_number,
         (regexp_match(upper(replace(h.model_name, ' ', '')), '^YR0?([4-9])(?![0-9])'))[1] AS rows
    FROM public.machines h
   WHERE h.kind = '본기계' AND h.classification = '이앙기' AND h.customer_id IS NOT NULL
), pairs AS (
  SELECT u.id unit_id, h.id host_id,
         CASE
           WHEN EXISTS (SELECT 1 FROM public.machine_attachments a WHERE a.machine_id = h.id
                         AND upper(btrim(a.serial_number)) = upper(btrim(u.serial_number)) AND u.serial_number NOT LIKE '미확인-%') THEN 3
           WHEN coalesce(u.r1, u.r2) IS NOT NULL AND h.rows IS NOT NULL AND coalesce(u.r1, u.r2) = h.rows THEN 2
           WHEN coalesce(u.r1, u.r2) IS NULL OR h.rows IS NULL THEN 1
           ELSE 0
         END AS score
    FROM units u JOIN hosts h ON h.customer_id = u.customer_id AND h.status = u.status
), best AS (
  SELECT unit_id, max(score) AS top FROM pairs WHERE score > 0 GROUP BY unit_id
), pick AS (
  SELECT p.unit_id, min(p.host_id::text)::uuid AS host_id
    FROM pairs p JOIN best b ON b.unit_id = p.unit_id AND p.score = b.top
   GROUP BY p.unit_id
  HAVING count(*) = 1
)
UPDATE public.machines m SET mounted_on = pick.host_id FROM pick WHERE m.id = pick.unit_id;

-- 0156 한 번에 저장: 여러 표에 나눠 저장하던 화면을 한 거래로 묶고, 같은 저장을 두 번 눌러도 한 번만 들어가게 한다.
--  · 저장 열쇠 save_keys: 화면이 저장 창을 열 때 만든 열쇠. 같은 열쇠로 다시 오면 전에 저장한 결과를 그대로 돌려준다.
--  · save_repair: 수리 + 부품(재고·수불부·원장) + 에러코드 + 받은 돈 + 작업현황판·방문수리 연결. 등록과 수정 모두.
--  · 그 밖: 재고 조정, 영수증 지출 + 매입, 부품 판매, 견적서, 조달 주문, 빼놓은 부품, 입금 약속 미루기, 수리 템플릿, 중고 입고, 50시간 출장, 역할 바꾸기.
-- 모두 SECURITY INVOKER 라 권한(RLS)·재고·원장·월마감 규칙은 전과 같은 것이 그대로 돈다. 기존 표와 함수는 바꾸지 않으므로 옛 화면도 그대로 저장된다.

CREATE TABLE IF NOT EXISTS public.save_keys (
  key uuid PRIMARY KEY,
  kind text NOT NULL CHECK (length(kind) <= 40),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  hash text NOT NULL,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.save_keys IS '저장 열쇠: 같은 저장이 두 번 와도 한 번만 들어가게. 30일이 지나면 그 사람이 다음에 저장할 때 지운다';
CREATE INDEX IF NOT EXISTS save_keys_user_idx ON public.save_keys (user_id, created_at);
ALTER TABLE public.save_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.save_keys FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.save_keys TO authenticated;
GRANT UPDATE (result) ON public.save_keys TO authenticated;
GRANT ALL ON public.save_keys TO service_role;
DROP POLICY IF EXISTS save_keys_own_read ON public.save_keys;
CREATE POLICY save_keys_own_read ON public.save_keys FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS save_keys_own_add ON public.save_keys;
CREATE POLICY save_keys_own_add ON public.save_keys FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.is_staff(auth.uid()));
DROP POLICY IF EXISTS save_keys_own_done ON public.save_keys;
CREATE POLICY save_keys_own_done ON public.save_keys FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS save_keys_own_old ON public.save_keys;
CREATE POLICY save_keys_own_old ON public.save_keys FOR DELETE TO authenticated USING (user_id = auth.uid() AND created_at < now() - interval '30 days');

-- 열쇠 맡기: 처음 온 저장이면 NULL, 이미 끝난 같은 저장이면 그때 결과(+ replayed). 두 번 연달아 와도 뒤엣것은 앞엣것이 끝나기를 기다린다.
CREATE OR REPLACE FUNCTION public._save_claim(p jsonb, p_kind text) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE
  _key uuid := nullif(p->>'client_key', '')::uuid;
  _hash text := md5((p - 'client_key')::text);
  _old record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION '로그인이 필요해요'; END IF;
  IF _key IS NULL THEN RETURN NULL; END IF;
  DELETE FROM public.save_keys WHERE user_id = auth.uid() AND created_at < now() - interval '30 days';
  INSERT INTO public.save_keys (key, kind, hash) VALUES (_key, p_kind, _hash) ON CONFLICT (key) DO NOTHING;
  IF FOUND THEN RETURN NULL; END IF;
  SELECT k.kind, k.hash, k.result INTO _old FROM public.save_keys k WHERE k.key = _key;
  IF FOUND AND _old.kind = p_kind AND _old.hash = _hash AND _old.result IS NOT NULL THEN
    RETURN _old.result || '{"replayed": true}'::jsonb;
  END IF;
  RAISE EXCEPTION '조금 전에 누른 저장이 이미 들어갔어요. 창을 닫고 목록에서 확인한 뒤, 고칠 게 있으면 거기서 고쳐 주세요.' USING HINT = 'save_already';
END $$;
CREATE OR REPLACE FUNCTION public._save_done(p jsonb, p_result jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF nullif(p->>'client_key', '') IS NOT NULL THEN
    UPDATE public.save_keys SET result = p_result WHERE key = (p->>'client_key')::uuid;
  END IF;
  RETURN p_result;
END $$;

-- 부품번호 → parts 번호. 없으면 만든다. 번호가 없으면 이름으로 찾고, 그래도 없으면 MANUAL-… 번호를 붙인다(전과 같다).
CREATE OR REPLACE FUNCTION public._part_id_for(p_number text, p_name text, p_unit text) RETURNS uuid
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE _id uuid; _no text := nullif(p_number, '');
BEGIN
  IF _no IS NOT NULL THEN SELECT id INTO _id FROM public.parts WHERE part_number = _no;
  ELSE SELECT id INTO _id FROM public.parts WHERE part_name = p_name LIMIT 1; END IF;
  IF _id IS NOT NULL THEN RETURN _id; END IF;
  _no := coalesce(_no, 'MANUAL-' || (extract(epoch FROM clock_timestamp()) * 1000)::bigint || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
  INSERT INTO public.parts (part_number, part_name, unit) VALUES (_no, p_name, coalesce(nullif(p_unit, ''), '개')) ON CONFLICT (part_number) DO NOTHING RETURNING id INTO _id;
  IF _id IS NULL THEN SELECT id INTO _id FROM public.parts WHERE part_number = _no; END IF;
  RETURN _id;
END $$;

-- 수리 저장 (등록: id 없음, 수정: id 있음).
-- p = { client_key, id, repair {바꿀 칸만}, parts [{part_id, number, name, unit, quantity, unit_price, branch}] (수정에서 없으면 부품은 그대로),
--       imported, codes [..], draft_id, visit_id, visit_customer_id, paid }
-- 어느 하나라도 거절되면 아무것도 남지 않는다. 에러코드 기록만은 실패해도 수리를 저장하고 까닭(code_error)을 돌려준다(전과 같다).
CREATE OR REPLACE FUNCTION public.save_repair(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE
  _r jsonb := coalesce(p->'repair', '{}'::jsonb);
  _id uuid := nullif(p->>'id', '')::uuid;
  _edit boolean := nullif(p->>'id', '') IS NOT NULL;
  _imported boolean := coalesce((p->>'imported')::boolean, false);
  _draft uuid := nullif(p->>'draft_id', '')::uuid;
  _visit uuid := nullif(p->>'visit_id', '')::uuid;
  _paid bigint := coalesce(nullif(p->>'paid', '')::numeric, 0)::bigint;
  _done jsonb; _row public.repairs; _d record; _v record; _e jsonb; _rows jsonb := '[]'::jsonb;
  _pid uuid; _date date; _posted int; _code_error text; _linked boolean; _neg jsonb := '[]'::jsonb; _miss jsonb := '[]'::jsonb;
BEGIN
  _done := public._save_claim(p, 'repair');
  IF _done IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.repairs WHERE id = (_done->>'id')::uuid) THEN
      RAISE EXCEPTION '조금 전에 저장한 수리를 그 뒤에 지웠어요. 창을 닫고 새로 열어 적어 주세요.' USING HINT = 'save_gone';
    END IF;
    RETURN _done;
  END IF;

  -- 작업현황판 임시 수리를 이미 올렸으면 또 올리지 않는다 (같은 작업 두 번 청구 막기)
  IF _draft IS NOT NULL THEN
    SELECT repair_id, is_finalized INTO _d FROM public.operation_repair_drafts WHERE id = _draft FOR UPDATE;
    IF FOUND THEN
      SELECT repair_date INTO _date FROM public.repairs WHERE id = _d.repair_id;
      IF FOUND THEN RAISE EXCEPTION '이 작업은 이미 % 수리이력으로 올렸어요. 같은 수리를 두 번 올리지 않게 막았어요. 고칠 게 있으면 수리이력에서 그 수리를 고쳐 주세요.', _date; END IF;
      IF _d.is_finalized THEN RAISE EXCEPTION '이미 수리이력으로 올린 작업이에요. 같은 수리를 두 번 올리지 않게 막았어요. 고칠 게 있으면 수리이력에서 고쳐 주세요.'; END IF;
    END IF;
  END IF;

  IF _edit THEN
    SELECT * INTO _row FROM public.repairs WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '수리 이력을 찾지 못했어요. 그 사이 지워졌거나 고칠 권한이 없어요.'; END IF;
    _row := jsonb_populate_record(_row, _r);
    -- 청구 고객 칸은 보냈을 때만 적는다 (적기만 해도 기계 주인과 견주는 규칙이 돌기 때문)
    IF _r ? 'bill_customer_id' THEN
      UPDATE public.repairs SET repair_date = _row.repair_date, repair_content = _row.repair_content, technician = _row.technician, labor_cost = _row.labor_cost,
        total_cost = _row.total_cost, is_free_service = _row.is_free_service, free_reason = _row.free_reason, waived_amount = _row.waived_amount,
        notes = _row.notes, operating_hours = _row.operating_hours, accounting_posted = _row.accounting_posted, yds_posted = _row.yds_posted,
        stock_repair = _row.stock_repair, bill_customer_id = _row.bill_customer_id WHERE id = _id;
    ELSE
      UPDATE public.repairs SET repair_date = _row.repair_date, repair_content = _row.repair_content, technician = _row.technician, labor_cost = _row.labor_cost,
        total_cost = _row.total_cost, is_free_service = _row.is_free_service, free_reason = _row.free_reason, waived_amount = _row.waived_amount,
        notes = _row.notes, operating_hours = _row.operating_hours, accounting_posted = _row.accounting_posted, yds_posted = _row.yds_posted,
        stock_repair = _row.stock_repair WHERE id = _id;
    END IF;
    IF NOT FOUND THEN RAISE EXCEPTION '이 수리를 고칠 권한이 없어요'; END IF;
  ELSE
    INSERT INTO public.repairs (machine_id, repair_date, repair_content, technician, labor_cost, total_cost, is_free_service, free_reason, waived_amount,
                                notes, operating_hours, accounting_posted, yds_posted, bill_customer_id)
    VALUES ((_r->>'machine_id')::uuid, (_r->>'repair_date')::date, _r->>'repair_content', _r->>'technician', coalesce((_r->>'labor_cost')::integer, 0),
            coalesce((_r->>'total_cost')::integer, 0), coalesce((_r->>'is_free_service')::boolean, false), _r->>'free_reason', coalesce((_r->>'waived_amount')::bigint, 0),
            _r->>'notes', (_r->>'operating_hours')::integer, coalesce((_r->>'accounting_posted')::boolean, false), coalesce((_r->>'yds_posted')::boolean, false),
            (_r->>'bill_customer_id')::uuid)
    RETURNING id INTO _id;
  END IF;

  IF _draft IS NOT NULL THEN
    UPDATE public.operation_repair_drafts SET repair_id = _id, is_finalized = true, updated_at = now() WHERE id = _draft;
  END IF;

  IF jsonb_typeof(p->'codes') = 'array' AND jsonb_array_length(p->'codes') > 0 THEN
    BEGIN
      INSERT INTO public.repair_error_codes (repair_id, error_code, symptom, action_taken, parts_used, technician, is_resolved, resolved_at, notes, photo_paths)
      SELECT _id, c.e->>'error_code', c.e->>'symptom', c.e->>'action_taken', c.e->>'parts_used', c.e->>'technician',
             coalesce((c.e->>'is_resolved')::boolean, false), (c.e->>'resolved_at')::date, NULL, '{}'
        FROM jsonb_array_elements(p->'codes') WITH ORDINALITY AS c(e, o) ORDER BY c.o;
    EXCEPTION WHEN OTHERS THEN _code_error := SQLERRM;
    END;
  END IF;

  IF jsonb_typeof(p->'parts') = 'array' THEN
    FOR _e IN SELECT x.e FROM jsonb_array_elements(p->'parts') WITH ORDINALITY AS x(e, o) ORDER BY x.o LOOP
      _pid := coalesce(nullif(_e->>'part_id', '')::uuid, public._part_id_for(_e->>'number', _e->>'name', _e->>'unit'));
      _rows := _rows || jsonb_build_array(_e || jsonb_build_object('pid', _pid));
    END LOOP;
    IF _edit THEN DELETE FROM public.repair_parts WHERE repair_id = _id; END IF;
    -- 줄을 한 번에 넣어야 재고 기록과 원장 줄이 전과 같은 순서로 생긴다
    INSERT INTO public.repair_parts (repair_id, part_id, quantity, unit_price, branch, notes, is_imported)
    SELECT _id, (x.e->>'pid')::uuid, (x.e->>'quantity')::numeric, coalesce((x.e->>'unit_price')::numeric, 0), coalesce(nullif(x.e->>'branch', ''), '장흥'), NULL, _imported
      FROM jsonb_array_elements(_rows) WITH ORDINALITY AS x(e, o) ORDER BY x.o;
    IF NOT _imported THEN
      WITH w AS (SELECT x.e->>'number' AS code, coalesce(nullif(x.e->>'branch', ''), '장흥') AS br, min(x.o) AS o
                   FROM jsonb_array_elements(_rows) WITH ORDINALITY AS x(e, o) WHERE nullif(x.e->>'number', '') IS NOT NULL GROUP BY 1, 2)
      SELECT coalesce(jsonb_agg(jsonb_build_object('branch', i.branch, 'part_code', i.part_code, 'part_name', i.part_name, 'quantity', i.quantity) ORDER BY w.o)
                        FILTER (WHERE i.quantity < 0), '[]'::jsonb),
             coalesce(jsonb_agg(jsonb_build_object('branch', w.br, 'part_code', w.code) ORDER BY w.o) FILTER (WHERE i.id IS NULL), '[]'::jsonb)
        INTO _neg, _miss FROM w LEFT JOIN public.inventory i ON i.part_code = w.code AND i.branch = w.br;
    END IF;
  END IF;

  -- 거래 원장 줄은 위에서 수리·부품을 넣는 순간 DB가 적었다. 그 자리에서 받은 돈만 입금으로 남긴다.
  SELECT count(*) INTO _posted FROM public.ledger_entries WHERE origin_type = 'repair' AND origin_id = _id;
  IF _paid > 0 AND _posted > 0 THEN
    BEGIN
      PERFORM public.record_sale_payment(jsonb_build_object('origin_type', 'repair', 'origin_id', _id, 'amount', _paid));
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION '받은 돈을 적지 못해서 수리도 저장하지 않았어요: %', SQLERRM;
    END;
  END IF;

  IF _visit IS NOT NULL THEN
    SELECT repair_id, customer_id INTO _v FROM public.onsite_visits WHERE id = _visit;
    IF NOT FOUND THEN _linked := false;
    ELSIF EXISTS (SELECT 1 FROM public.repairs WHERE id = _v.repair_id) THEN
      RAISE EXCEPTION '이 방문은 이미 다른 수리 이력과 이어져 있어요. 같은 수리를 두 번 올리지 않게 막았어요. 고칠 게 있으면 수리이력에서 고쳐 주세요.';
    ELSE
      UPDATE public.onsite_visits SET repair_id = _id, no_repair_reason = NULL,
        customer_id = coalesce(_v.customer_id, (SELECT m.customer_id FROM public.repairs r JOIN public.machines m ON m.id = r.machine_id WHERE r.id = _id),
                               (SELECT c.id FROM public.customers c WHERE c.id = nullif(p->>'visit_customer_id', '')::uuid))
       WHERE id = _visit AND repair_id IS NULL;
      _linked := FOUND;
    END IF;
  END IF;

  RETURN public._save_done(p, jsonb_build_object('id', _id, 'posted', _posted > 0, 'negatives', _neg, 'missing', _miss, 'code_error', _code_error, 'visit_linked', _linked));
END $$;

-- 부품 판매: create_part_sale(그대로) + 저장 열쇠 + 그 지점 재고에 없는 번호
CREATE OR REPLACE FUNCTION public.save_part_sale(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE _done jsonb := public._save_claim(p, 'part_sale'); _id uuid; _miss jsonb;
BEGIN
  IF _done IS NOT NULL THEN RETURN _done; END IF;
  _id := public.create_part_sale(p->'sale', p->'items');
  SELECT coalesce(jsonb_agg(jsonb_build_object('branch', i.branch, 'part_code', i.part_code)), '[]'::jsonb) INTO _miss
    FROM public.part_sale_items i WHERE i.sale_id = _id
     AND NOT EXISTS (SELECT 1 FROM public.inventory v WHERE v.branch = i.branch AND v.part_code = i.part_code);
  RETURN public._save_done(p, jsonb_build_object('id', _id, 'missing', _miss));
END $$;

-- 재고 조정: 수량과 이력을 같이. p = { client_key, branch, reason, id + seen + quantity (하나) | rows [..] (엑셀) }
CREATE OR REPLACE FUNCTION public.adjust_stock(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE
  _done jsonb := public._save_claim(p, 'stock'); _branch text := p->>'branch'; _reason text := nullif(p->>'reason', '');
  _i record; _q int; _dup text; _prev jsonb; _n int;
BEGIN
  IF _done IS NOT NULL THEN RETURN _done; END IF;
  IF nullif(p->>'id', '') IS NOT NULL THEN
    _q := (p->>'quantity')::int;
    SELECT id, branch, part_code, part_name, coalesce(quantity, 0) AS quantity INTO _i FROM public.inventory WHERE id = (p->>'id')::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '재고에서 이 부품을 찾지 못했어요'; END IF;
    IF _i.quantity <> (p->>'seen')::int THEN
      RAISE EXCEPTION '그 사이 재고가 %개에서 %개로 바뀌었어요. 창을 닫고 지금 수량을 확인한 뒤 다시 조정해 주세요.', p->>'seen', _i.quantity USING HINT = 'stock_changed';
    END IF;
    UPDATE public.inventory SET quantity = _q WHERE id = _i.id;
    INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason)
    VALUES (_i.branch, _i.part_code, _i.part_name, _i.quantity, _q, _q - _i.quantity, _reason);
    RETURN public._save_done(p, jsonb_build_object('count', 1));
  END IF;
  IF _branch IS NULL OR _branch NOT IN ('장흥', '강진') THEN RAISE EXCEPTION '지점을 골라 주세요'; END IF;
  IF jsonb_typeof(p->'rows') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'rows') = 0 THEN RAISE EXCEPTION '조정할 부품이 없어요'; END IF;
  SELECT string_agg(code, ', ') INTO _dup FROM (SELECT e->>'part_code' AS code FROM jsonb_array_elements(p->'rows') e GROUP BY 1 HAVING count(*) > 1 ORDER BY 1 LIMIT 5) d;
  IF _dup IS NOT NULL THEN RAISE EXCEPTION '파일에 같은 부품번호가 두 번 있어요: %. 한 줄로 합친 뒤 다시 올려 주세요.', _dup; END IF;
  PERFORM 1 FROM public.inventory i WHERE i.branch = _branch AND i.part_code IN (SELECT e->>'part_code' FROM jsonb_array_elements(p->'rows') e) ORDER BY i.id FOR UPDATE;
  SELECT coalesce(jsonb_object_agg(i.part_code, coalesce(i.quantity, 0)), '{}'::jsonb) INTO _prev FROM public.inventory i
   WHERE i.branch = _branch AND i.part_code IN (SELECT e->>'part_code' FROM jsonb_array_elements(p->'rows') e);
  INSERT INTO public.inventory (branch, part_code, part_name, quantity, location_main, location_sub, purchase_price, sales_price)
  SELECT _branch, x.e->>'part_code', x.e->>'part_name', (x.e->>'quantity')::int, x.e->>'location_main', x.e->>'location_sub', (x.e->>'purchase_price')::int, (x.e->>'sales_price')::int
    FROM jsonb_array_elements(p->'rows') WITH ORDINALITY AS x(e, o) ORDER BY x.o
  ON CONFLICT (branch, part_code) DO UPDATE SET part_name = excluded.part_name, quantity = excluded.quantity, location_main = excluded.location_main,
    location_sub = excluded.location_sub, purchase_price = excluded.purchase_price, sales_price = excluded.sales_price;
  GET DIAGNOSTICS _n = ROW_COUNT;
  INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason)
  SELECT _branch, y.code, y.name, y.was, y.q, y.q - y.was, coalesce(_reason, '엑셀 일괄조정')
    FROM (SELECT x.e->>'part_code' AS code, x.e->>'part_name' AS name, (x.e->>'quantity')::int AS q, coalesce((_prev->>(x.e->>'part_code'))::int, 0) AS was, x.o
            FROM jsonb_array_elements(p->'rows') WITH ORDINALITY AS x(e, o)) y WHERE y.q <> y.was ORDER BY y.o;
  RETURN public._save_done(p, jsonb_build_object('count', _n));
END $$;

-- 영수증 지출: 지출 줄과 매입 전표(부품 입고 대기·미지급)를 같이. purchase 가 없으면 지출만.
CREATE OR REPLACE FUNCTION public.save_receipt_expenses(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE _done jsonb := public._save_claim(p, 'receipt'); _n int; _pur uuid;
BEGIN
  IF _done IS NOT NULL THEN RETURN _done; END IF;
  IF jsonb_typeof(p->'rows') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'rows') = 0 THEN RAISE EXCEPTION '저장할 지출이 없어요'; END IF;
  IF jsonb_typeof(p->'purchase') = 'object' AND NOT public.can_manage_purchases() THEN
    RAISE EXCEPTION '매입을 등록할 권한이 없어서 저장하지 않았어요. 「부품 입고 대기로 보내기」 체크를 끄면 지출만 저장돼요.' USING HINT = 'no_purchase';
  END IF;
  INSERT INTO public.expenses (expense_date, vendor, business_number, payment_method, category, description, quantity, unit_price, amount, vat, source,
                               receipt_path, receipt_group, proof_type, guests, card_id, used_by)
  SELECT (x.e->>'expense_date')::date, x.e->>'vendor', x.e->>'business_number', x.e->>'payment_method', x.e->>'category', x.e->>'description',
         (x.e->>'quantity')::numeric, (x.e->>'unit_price')::numeric, (x.e->>'amount')::numeric, (x.e->>'vat')::numeric, coalesce(x.e->>'source', 'manual'),
         x.e->>'receipt_path', (x.e->>'receipt_group')::uuid, x.e->>'proof_type', x.e->>'guests', (x.e->>'card_id')::uuid, x.e->>'used_by'
    FROM jsonb_array_elements(p->'rows') WITH ORDINALITY AS x(e, o) ORDER BY x.o;
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF jsonb_typeof(p->'purchase') = 'object' THEN _pur := public.create_purchase(p->'purchase'); END IF;
  RETURN public._save_done(p, jsonb_build_object('count', _n, 'purchase_id', _pur));
END $$;

-- 기계 견적서: 머리와 제품 줄을 같이. 만든 사람(created_by)은 처음 저장할 때만 적힌다.
CREATE OR REPLACE FUNCTION public.save_machine_quote(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE _done jsonb := public._save_claim(p, 'quote'); _q jsonb := p->'quote'; _id uuid := nullif(p->>'id', '')::uuid; _r public.quotes;
BEGIN
  IF _done IS NOT NULL THEN RETURN _done; END IF;
  IF jsonb_typeof(p->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'items') = 0 THEN RAISE EXCEPTION '제품을 최소 1개 이상 추가하세요'; END IF;
  _r := jsonb_populate_record(NULL::public.quotes, _q);
  IF _id IS NULL THEN
    INSERT INTO public.quotes (quote_number, quote_date, company_id, customer_id, customer_name, customer_phone, customer_address, customer_ssn,
                               trade_in_amount, memo, signature_data, assignee, subtotal, discount_total, total_amount, created_by)
    VALUES (_r.quote_number, _r.quote_date, _r.company_id, _r.customer_id, _r.customer_name, _r.customer_phone, _r.customer_address, NULL,
            _r.trade_in_amount, _r.memo, _r.signature_data, _r.assignee, _r.subtotal, _r.discount_total, _r.total_amount, auth.uid())
    RETURNING id INTO _id;
  ELSE
    UPDATE public.quotes SET quote_number = _r.quote_number, quote_date = _r.quote_date, company_id = _r.company_id, customer_id = _r.customer_id,
      customer_name = _r.customer_name, customer_phone = _r.customer_phone, customer_address = _r.customer_address, customer_ssn = NULL,
      trade_in_amount = _r.trade_in_amount, memo = _r.memo, signature_data = _r.signature_data, assignee = _r.assignee,
      subtotal = _r.subtotal, discount_total = _r.discount_total, total_amount = _r.total_amount
     WHERE id = _id AND quote_type = 'machine';
    IF NOT FOUND THEN RAISE EXCEPTION '견적서를 찾지 못했거나 고칠 권한이 없어요'; END IF;
    DELETE FROM public.quote_items WHERE quote_id = _id;
  END IF;
  INSERT INTO public.quote_items (quote_id, product_id, product_name, spec, quantity, unit_price, discount_rate, line_total, sort_order)
  SELECT _id, nullif(x.e->>'product_id', '')::uuid, x.e->>'product_name', x.e->>'spec', (x.e->>'quantity')::numeric, (x.e->>'unit_price')::numeric,
         (x.e->>'discount_rate')::numeric, (x.e->>'line_total')::numeric, (x.o - 1)::int
    FROM jsonb_array_elements(p->'items') WITH ORDINALITY AS x(e, o) ORDER BY x.o;
  RETURN public._save_done(p, jsonb_build_object('id', _id));
END $$;

-- 조달 주문: 주문과 부품 줄을 같이
CREATE OR REPLACE FUNCTION public.save_part_order(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE _done jsonb := public._save_claim(p, 'part_order'); _id uuid := nullif(p->>'id', '')::uuid; _r public.part_orders;
BEGIN
  IF _done IS NOT NULL THEN RETURN _done; END IF;
  IF jsonb_typeof(p->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'items') = 0 THEN RAISE EXCEPTION '부품을 1개 이상 추가하세요'; END IF;
  _r := jsonb_populate_record(NULL::public.part_orders, p->'order');
  IF _id IS NULL THEN
    INSERT INTO public.part_orders (customer_id, customer_name, customer_phone, branch, order_date, requester, status, notes)
    VALUES (_r.customer_id, _r.customer_name, _r.customer_phone, _r.branch, _r.order_date, _r.requester, _r.status, _r.notes) RETURNING id INTO _id;
  ELSE
    UPDATE public.part_orders SET customer_id = _r.customer_id, customer_name = _r.customer_name, customer_phone = _r.customer_phone, branch = _r.branch,
      order_date = _r.order_date, requester = _r.requester, status = _r.status, notes = _r.notes WHERE id = _id;
    IF NOT FOUND THEN RAISE EXCEPTION '주문을 찾지 못했어요. 그 사이 지워졌을 수 있어요.'; END IF;
    DELETE FROM public.part_order_items WHERE order_id = _id;
  END IF;
  INSERT INTO public.part_order_items (order_id, part_code, part_name, quantity, unit_price, notes)
  SELECT _id, x.e->>'part_code', x.e->>'part_name', (x.e->>'quantity')::int, (x.e->>'unit_price')::int, x.e->>'notes'
    FROM jsonb_array_elements(p->'items') WITH ORDINALITY AS x(e, o) ORDER BY x.o;
  RETURN public._save_done(p, jsonb_build_object('id', _id));
END $$;

-- 빼놓은 부품: 머리와 부품 줄을 같이
CREATE OR REPLACE FUNCTION public.save_part_hold(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE _done jsonb := public._save_claim(p, 'part_hold'); _id uuid;
BEGIN
  IF _done IS NOT NULL THEN RETURN _done; END IF;
  IF jsonb_typeof(p->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'items') = 0 THEN RAISE EXCEPTION '빼놓은 부품을 하나 이상 담아 주세요'; END IF;
  INSERT INTO public.part_holds (branch, purpose, customer_id, customer_name, assignee, spot, photo_paths)
  VALUES (p->>'branch', coalesce(p->>'purpose', ''), nullif(p->>'customer_id', '')::uuid, p->>'customer_name', p->>'assignee', p->>'spot',
          coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(p->'photo_paths', '[]'::jsonb))), '{}')) RETURNING id INTO _id;
  INSERT INTO public.part_hold_items (hold_id, part_code, part_name, quantity)
  SELECT _id, x.e->>'part_code', coalesce(x.e->>'part_name', ''), (x.e->>'quantity')::int FROM jsonb_array_elements(p->'items') WITH ORDINALITY AS x(e, o) ORDER BY x.o;
  RETURN public._save_done(p, jsonb_build_object('id', _id));
END $$;

-- 입금 약속 미루기: 옛 약속을 「미룸」으로 바꾸고 남은 돈의 새 약속을 같이
CREATE OR REPLACE FUNCTION public.move_promise(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE _done jsonb := public._save_claim(p, 'promise'); _old record; _id uuid;
BEGIN
  IF _done IS NOT NULL THEN RETURN _done; END IF;
  SELECT customer_id, promised_on, note, status INTO _old FROM public.receivable_promises WHERE id = (p->>'id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '약속을 찾지 못했어요'; END IF;
  IF _old.status <> 'open' THEN RAISE EXCEPTION '이미 미뤘거나 취소한 약속이에요. 목록을 새로 열어 확인해 주세요.'; END IF;
  UPDATE public.receivable_promises SET status = 'moved' WHERE id = (p->>'id')::uuid;
  INSERT INTO public.receivable_promises (customer_id, promised_on, amount, note)
  VALUES (_old.customer_id, (p->>'to')::date, (p->>'amount')::bigint, concat_ws(' · ', nullif(_old.note, ''), to_char(_old.promised_on, 'MM-DD') || '에서 미룸')) RETURNING id INTO _id;
  RETURN public._save_done(p, jsonb_build_object('id', _id));
END $$;

-- 수리 템플릿: 이름과 부품 줄을 같이
CREATE OR REPLACE FUNCTION public.save_repair_template(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE _done jsonb := public._save_claim(p, 'template'); _id uuid := nullif(p->>'id', '')::uuid; _r public.repair_templates;
BEGIN
  IF _done IS NOT NULL THEN RETURN _done; END IF;
  _r := jsonb_populate_record(NULL::public.repair_templates, p->'template');
  IF _id IS NULL THEN
    INSERT INTO public.repair_templates (template_name, description, machine_types, models, category)
    VALUES (_r.template_name, _r.description, coalesce(_r.machine_types, '{}'), coalesce(_r.models, '{}'), _r.category) RETURNING id INTO _id;
  ELSE
    UPDATE public.repair_templates SET template_name = _r.template_name, description = _r.description, machine_types = coalesce(_r.machine_types, '{}'),
      models = coalesce(_r.models, '{}'), category = _r.category, updated_at = now() WHERE id = _id;
    IF NOT FOUND THEN RAISE EXCEPTION '템플릿을 찾지 못했어요. 그 사이 지워졌을 수 있어요.'; END IF;
    DELETE FROM public.repair_template_items WHERE template_id = _id;
  END IF;
  INSERT INTO public.repair_template_items (template_id, part_id, quantity, notes)
  SELECT _id, (x.e->>'part_id')::uuid, (x.e->>'quantity')::numeric, x.e->>'notes'
    FROM jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) WITH ORDINALITY AS x(e, o) ORDER BY x.o;
  RETURN public._save_done(p, jsonb_build_object('id', _id));
END $$;

-- 중고 입고: 기계(매물은 트리거가 만든다)와 전 주인을 같이
CREATE OR REPLACE FUNCTION public.add_used_machine(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE _done jsonb := public._save_claim(p, 'used_machine'); _m jsonb := p->'machine'; _id uuid; _who text := nullif(btrim(p->>'prev_owner_name'), ''); _tel text := nullif(btrim(p->>'prev_owner_phone'), '');
BEGIN
  IF _done IS NOT NULL THEN RETURN _done; END IF;
  INSERT INTO public.machines (model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price, notes, storage_location)
  VALUES (_m->>'model_name', _m->>'serial_number', _m->>'manufacturer', _m->>'classification', '중고기계', '재고중', (_m->>'entry_date')::date,
          (_m->>'purchase_price')::int, _m->>'notes', _m->>'storage_location') RETURNING id INTO _id;
  IF _who IS NOT NULL OR _tel IS NOT NULL THEN
    UPDATE public.used_listings SET prev_owner_name = _who, prev_owner_phone = _tel WHERE machine_id = _id;
    IF NOT FOUND THEN RAISE EXCEPTION '전 주인을 적지 못해서 저장하지 않았어요. 중고 매물을 고칠 권한이 있는지 확인해 주세요.'; END IF;
  END IF;
  RETURN public._save_done(p, jsonb_build_object('id', _id));
END $$;

-- 50시간 A/S 출장 잡기: 방문 건과 50시간 기록을 같이. 이미 잡힌 방문이 있으면 또 잡지 않는다.
CREATE OR REPLACE FUNCTION public.book_first_service(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE _done jsonb := public._save_claim(p, 'first_service'); _mid uuid := (p->>'machine_id')::uuid; _v public.onsite_visits;
BEGIN
  IF _done IS NOT NULL THEN RETURN _done; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('first_service|' || _mid::text));
  IF EXISTS (SELECT 1 FROM public.machine_50h_services s JOIN public.onsite_visits o ON o.id = s.onsite_visit_id WHERE s.machine_id = _mid AND o.status <> '완료') THEN
    RAISE EXCEPTION '이 기계는 이미 방문수리에 잡혀 있어요. 방문수리 화면에서 확인해 주세요.' USING HINT = 'already_booked';
  END IF;
  _v := jsonb_populate_record(NULL::public.onsite_visits, p->'visit');
  INSERT INTO public.onsite_visits (status, category, branch, priority, requested, customer_name, phone, address, customer_id, detail, machine, model, technician,
                                    scheduled_on, completed_on, created_by, updated_by)
  VALUES (coalesce(_v.status, '대기'), _v.category, _v.branch, _v.priority, _v.requested, _v.customer_name, _v.phone, _v.address, _v.customer_id, _v.detail, _v.machine,
          _v.model, _v.technician, _v.scheduled_on, _v.completed_on, auth.uid(), auth.uid()) RETURNING * INTO _v;
  INSERT INTO public.machine_50h_services (machine_id, onsite_visit_id) VALUES (_mid, _v.id) ON CONFLICT (machine_id) DO UPDATE SET onsite_visit_id = excluded.onsite_visit_id;
  RETURN public._save_done(p, jsonb_build_object('visit', to_jsonb(_v)));
END $$;

-- 계정 역할 바꾸기: 옛 역할을 지우고 새 역할과 권한 줄(모두 꺼짐)을 같이. 관리자만(RLS).
CREATE OR REPLACE FUNCTION public.set_user_role(p_user uuid, p_role text, p_permissions text[] DEFAULT '{}') RETURNS void
LANGUAGE plpgsql SET search_path TO '' AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '관리자만 역할을 바꿀 수 있어요'; END IF;
  IF p_user = auth.uid() AND p_role <> 'admin' THEN RAISE EXCEPTION '내 관리자 역할은 스스로 내릴 수 없어요. 다른 관리자에게 부탁해 주세요.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = p_user AND role = p_role::public.app_role)
     OR (SELECT count(*) FROM public.user_roles WHERE user_id = p_user) <> 1 THEN
    DELETE FROM public.user_roles WHERE user_id = p_user AND role <> p_role::public.app_role;
    INSERT INTO public.user_roles (user_id, role) VALUES (p_user, p_role::public.app_role) ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  IF p_role = 'employee' AND NOT EXISTS (SELECT 1 FROM public.employee_permissions WHERE employee_id = p_user) THEN
    INSERT INTO public.employee_permissions (employee_id, permission_key, is_allowed) SELECT p_user, k, false FROM unnest(p_permissions) k;
  END IF;
END $$;

REVOKE ALL ON FUNCTION public._save_claim(jsonb, text), public._save_done(jsonb, jsonb), public._part_id_for(text, text, text), public.save_repair(jsonb), public.save_part_sale(jsonb),
  public.adjust_stock(jsonb), public.save_receipt_expenses(jsonb), public.save_machine_quote(jsonb), public.save_part_order(jsonb), public.save_part_hold(jsonb), public.move_promise(jsonb),
  public.save_repair_template(jsonb), public.add_used_machine(jsonb), public.book_first_service(jsonb), public.set_user_role(uuid, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._save_claim(jsonb, text), public._save_done(jsonb, jsonb), public._part_id_for(text, text, text), public.save_repair(jsonb), public.save_part_sale(jsonb),
  public.adjust_stock(jsonb), public.save_receipt_expenses(jsonb), public.save_machine_quote(jsonb), public.save_part_order(jsonb), public.save_part_hold(jsonb), public.move_promise(jsonb),
  public.save_repair_template(jsonb), public.add_used_machine(jsonb), public.book_first_service(jsonb), public.set_user_role(uuid, text, text[]) TO authenticated, service_role;

-- 고객 가족·관계 + 미수 「함께/따로」 + 고객 합치기 보완.
--  · customer_relations: 두 고객 사이 관계(아들–아버지 등). 직원 읽기, 고객 수정 권한(또는 관리자) 쓰기, 변경 기록.
--  · customers.bill_to: 「미수 함께」— 이 고객의 CSGM 거래(수리·부품 판매·기계 판매·거래 입력·직접 입력 미수)를
--    가족 대표 장부에 적는다. 줄은 대표 고객 앞으로 적히고 ledger_entries.for_customer_id에 원래 고객이 남는다(이름표).
--    천년경영에서 넘어온 이월·입금은 각자 장부 그대로(천년경영 거래처 계정과 맞춰 보기 위해).
--    바꾸기는 set_customer_bill_to로만(미수금 관리 권한): 이미 적힌 그 고객 몫 CSGM 줄과 그 거래에서 받은 돈을 새 장부로 옮긴다.
--  · merge_customers: 관계·미수 함께·이름표·빼놓은 부품·즐겨찾기·중고 전 주인도 옮기고, 합친 뒤 장부를 다시 계산한다.

-- 0) 권한 도우미: 고객 수정 (관리자 또는 직원 + edit_customers)
CREATE OR REPLACE FUNCTION public._can_edit_customers()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role)
    OR (public.has_role(auth.uid(), 'employee'::public.app_role) AND public.has_permission(auth.uid(), 'edit_customers')))
$$;
REVOKE ALL ON FUNCTION public._can_edit_customers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._can_edit_customers() TO authenticated;

-- 1) 가족·관계 ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.customer_relations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_a uuid NOT NULL,
  customer_b uuid NOT NULL,
  -- A는 B의 ___ / B는 A의 ___ (예: 아들 / 아버지)
  a_role text NOT NULL DEFAULT '가족',
  b_role text NOT NULL DEFAULT '가족',
  note text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT customer_relations_customer_a_fkey FOREIGN KEY (customer_a) REFERENCES public.customers(id) ON DELETE CASCADE,
  CONSTRAINT customer_relations_customer_b_fkey FOREIGN KEY (customer_b) REFERENCES public.customers(id) ON DELETE CASCADE,
  CONSTRAINT customer_relations_not_self CHECK (customer_a <> customer_b),
  CONSTRAINT customer_relations_roles CHECK (char_length(btrim(a_role)) BETWEEN 1 AND 20 AND char_length(btrim(b_role)) BETWEEN 1 AND 20),
  CONSTRAINT customer_relations_note CHECK (note IS NULL OR char_length(note) <= 200)
);
CREATE UNIQUE INDEX IF NOT EXISTS customer_relations_pair ON public.customer_relations (least(customer_a, customer_b), greatest(customer_a, customer_b));
CREATE INDEX IF NOT EXISTS customer_relations_a ON public.customer_relations (customer_a);
CREATE INDEX IF NOT EXISTS customer_relations_b ON public.customer_relations (customer_b);

ALTER TABLE public.customer_relations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_relations FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_relations TO authenticated;
GRANT ALL ON public.customer_relations TO service_role;
DROP POLICY IF EXISTS "Staff read customer relations" ON public.customer_relations;
CREATE POLICY "Staff read customer relations" ON public.customer_relations FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Customer editors add relations" ON public.customer_relations;
CREATE POLICY "Customer editors add relations" ON public.customer_relations FOR INSERT TO authenticated
  WITH CHECK ((SELECT public._can_edit_customers()));
DROP POLICY IF EXISTS "Customer editors change relations" ON public.customer_relations;
CREATE POLICY "Customer editors change relations" ON public.customer_relations FOR UPDATE TO authenticated
  USING ((SELECT public._can_edit_customers())) WITH CHECK ((SELECT public._can_edit_customers()));
DROP POLICY IF EXISTS "Customer editors remove relations" ON public.customer_relations;
CREATE POLICY "Customer editors remove relations" ON public.customer_relations FOR DELETE TO authenticated
  USING ((SELECT public._can_edit_customers()));

DROP TRIGGER IF EXISTS set_customer_relations_updated_at ON public.customer_relations;
CREATE TRIGGER set_customer_relations_updated_at BEFORE UPDATE ON public.customer_relations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_audit ON public.customer_relations;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.customer_relations FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 관계 변경 기록은 고객 변경 기록처럼 직원이 본다
DROP POLICY IF EXISTS "Admin or shared-table staff read audit" ON public.audit_log;
CREATE POLICY "Admin or shared-table staff read audit" ON public.audit_log FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
         OR ((SELECT public.is_staff((SELECT auth.uid())))
             AND table_name = ANY (ARRAY['customers', 'machines', 'repairs', 'inventory', 'onsite_visits', 'operation_rows', 'part_receipts', 'vendors', 'customer_relations'])));

-- 2) 미수 함께 (대표 장부) ───────────────────────────────────
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS bill_to uuid;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customers_bill_to_fkey') THEN
    ALTER TABLE public.customers ADD CONSTRAINT customers_bill_to_fkey FOREIGN KEY (bill_to) REFERENCES public.customers(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customers_bill_to_not_self') THEN
    ALTER TABLE public.customers ADD CONSTRAINT customers_bill_to_not_self CHECK (bill_to IS NULL OR bill_to <> id);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS customers_bill_to_idx ON public.customers (bill_to) WHERE bill_to IS NOT NULL;

-- 원장 줄이 대표 장부에 적혔을 때 원래 고객 (이름표). 외래키는 일부러 두지 않는다(customers 끼워 읽기가 모호해지지 않게).
ALTER TABLE public.ledger_entries ADD COLUMN IF NOT EXISTS for_customer_id uuid;
CREATE INDEX IF NOT EXISTS ledger_entries_for_customer_idx ON public.ledger_entries (for_customer_id) WHERE for_customer_id IS NOT NULL;

-- bill_to는 set_customer_bill_to / merge_customers로만 바꾼다 (줄 옮기기가 같이 돼야 장부가 맞는다).
-- 대표는 한 단계만: 대표 장부 고객은 다른 사람 앞으로 묶이지 않는다.
CREATE OR REPLACE FUNCTION public.customers_bill_to_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF NEW.bill_to IS NOT DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.bill_to END) THEN RETURN NEW; END IF;
  IF coalesce(current_setting('app.bill_to_change', true), '') <> 'on' THEN
    RAISE EXCEPTION '미수 함께·따로는 고객 상세 「가족·관계」에서 바꿔 주세요';
  END IF;
  IF NEW.bill_to IS NOT NULL THEN
    IF NEW.bill_to = NEW.id THEN RAISE EXCEPTION '자기 자신 앞으로는 묶을 수 없어요'; END IF;
    IF EXISTS (SELECT 1 FROM public.customers c WHERE c.id = NEW.bill_to AND c.bill_to IS NOT NULL) THEN
      RAISE EXCEPTION '고른 분도 다른 분 장부에 함께 적혀요. 그 가족의 대표 장부를 골라 주세요';
    END IF;
    IF EXISTS (SELECT 1 FROM public.customers c WHERE c.bill_to = NEW.id AND c.id <> NEW.id) THEN
      RAISE EXCEPTION '이 고객 장부에 함께 적는 가족이 있어서 다른 장부로 묶을 수 없어요';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_customers_bill_to_guard ON public.customers;
CREATE TRIGGER trg_customers_bill_to_guard BEFORE INSERT OR UPDATE OF bill_to ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.customers_bill_to_guard();

-- 가족 거래가 적히는 대표 고객은 지울 수 없다 (먼저 따로로 바꾸거나 합치기로)
CREATE OR REPLACE FUNCTION public.customers_delete_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.customers c WHERE c.bill_to = OLD.id) THEN
    RAISE EXCEPTION '이 고객 장부에 함께 적는 가족이 있어요. 가족·관계에서 먼저 미수를 따로로 바꿔 주세요';
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS trg_customers_delete_guard ON public.customers;
CREATE TRIGGER trg_customers_delete_guard BEFORE DELETE ON public.customers FOR EACH ROW EXECUTE FUNCTION public.customers_delete_guard();
REVOKE ALL ON FUNCTION public.customers_bill_to_guard(), public.customers_delete_guard() FROM PUBLIC, anon, authenticated;

-- 이 고객의 거래가 적히는 장부 (함께면 대표, 아니면 자기)
CREATE OR REPLACE FUNCTION public._bill_customer(p_customer uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT coalesce((SELECT c.bill_to FROM public.customers c WHERE c.id = p_customer), p_customer)
$$;
REVOKE ALL ON FUNCTION public._bill_customer(uuid) FROM PUBLIC, anon, authenticated;

-- 3) 장부에 적기: 거래 줄은 대표 장부로(이름표), 입금 줄은 돈이 들어간 장부 그대로 ─────────
CREATE OR REPLACE FUNCTION public._ledger_line(p_customer uuid, p_origin text, p_origin_id uuid, p_n integer, p_date date, p_kind text, p_code text, p_name text, p_spec text, p_qty numeric, p_unit_price bigint, p_total bigint, p_paid bigint, p_discount bigint, p_free boolean)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  INSERT INTO public.ledger_entries (customer_id, for_customer_id, source, source_key, book, entry_date, kind, item_code, item_name, spec, quantity, unit_price,
                                     supply_amount, vat_amount, total_amount, paid_amount, discount_amount, is_free, staff, recorded_at, origin_type, origin_id)
  SELECT b.bill, CASE WHEN b.bill <> p_customer THEN p_customer END, 'app', p_origin || ':' || p_origin_id || ':' || p_n, 'app', p_date, p_kind,
         nullif(btrim(coalesce(p_code, '')), ''),
         left(coalesce(nullif(btrim(coalesce(p_name, '')), ''), '-'), 300), nullif(btrim(coalesce(p_spec, '')), ''), p_qty, coalesce(p_unit_price, 0),
         round(coalesce(p_total, 0) / 1.1), coalesce(p_total, 0) - round(coalesce(p_total, 0) / 1.1), coalesce(p_total, 0),
         coalesce(p_paid, 0), coalesce(p_discount, 0), coalesce(p_free, false), public.my_employee_name(), now(), p_origin, p_origin_id
    FROM (SELECT CASE WHEN p_origin = 'payment' THEN p_customer ELSE public._bill_customer(p_customer) END AS bill) b
$function$;

-- 고객 계정(미수) 다시 계산: 함께 묶인 고객이면 대표 장부도 같이
CREATE OR REPLACE FUNCTION public._refresh_customer_account(p_customer uuid, p_force boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _s date := public.ledger_switch_date();
  _carry bigint; _charges bigint; _pre bigint; _paid bigint; _last date; _id uuid; _amt bigint; _b uuid;
BEGIN
  IF p_customer IS NULL THEN RETURN NULL; END IF;
  SELECT c.bill_to INTO _b FROM public.customers c WHERE c.id = p_customer;
  IF _b IS NOT NULL AND _b <> p_customer THEN PERFORM public._refresh_customer_account(_b); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('customer-account:' || p_customer));
  SELECT coalesce(sum(balance), 0) INTO _carry FROM public.mj_balances_before(_s, p_customer);
  SELECT coalesce(sum(CASE WHEN kind = 'sale' THEN total_amount ELSE 0 END - discount_amount - paid_amount), 0) INTO _charges
    FROM public.ledger_entries
   WHERE customer_id = p_customer AND book = 'app' AND entry_date >= _s AND origin_type IS DISTINCT FROM 'payment';
  SELECT id INTO _id FROM public.finance_records WHERE customer_id = p_customer AND source_type = 'ledger';
  IF _id IS NULL THEN
    IF NOT p_force AND _carry = 0 AND _charges = 0 THEN RETURN NULL; END IF;
    INSERT INTO public.finance_records (record_type, source_type, customer_id, amount, paid_amount, is_paid, mj_balance, notes)
    VALUES ('receivable', 'ledger', p_customer, 0, 0, true, _carry, '거래 원장 잔액')
    ON CONFLICT (customer_id) WHERE source_type = 'ledger' DO NOTHING;
    SELECT id INTO _id FROM public.finance_records WHERE customer_id = p_customer AND source_type = 'ledger';
  END IF;
  SELECT coalesce(sum(amount) FILTER (WHERE paid_date < _s), 0), coalesce(sum(amount), 0), max(paid_date)
    INTO _pre, _paid, _last FROM public.finance_payments WHERE finance_id = _id;
  _amt := _carry + _charges + _pre;
  UPDATE public.finance_records
     SET amount = _amt, mj_balance = _carry, paid_amount = _paid, paid_date = _last, is_paid = _amt - _paid <= 0, merged_into = NULL
   WHERE id = _id
     AND (amount, mj_balance, paid_amount, paid_date, is_paid, merged_into) IS DISTINCT FROM (_amt, _carry, _paid, _last, _amt - _paid <= 0, NULL::uuid);
  RETURN _id;
END $function$;

-- 수리: 한 번 적힌 수리는 그 고객 몫을 지킨다(이름표 기준). 장부는 그때그때의 함께/따로를 따른다.
CREATE OR REPLACE FUNCTION public.ledger_post_repair(p_id uuid, p_follow boolean DEFAULT false, p_refresh boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _s date := public.ledger_switch_date();
  _r record; _found boolean; _cust uuid; _old uuid[]; _oldfor uuid[]; _n int := 0; _billed bigint := 0; _amt bigint; _free boolean; _p record; _total bigint; _c uuid;
BEGIN
  SELECT array_agg(DISTINCT customer_id), array_agg(DISTINCT coalesce(for_customer_id, customer_id)) INTO _old, _oldfor
    FROM public.ledger_entries WHERE origin_type = 'repair' AND origin_id = p_id;
  DELETE FROM public.ledger_entries WHERE origin_type = 'repair' AND origin_id = p_id;
  SELECT r.id, r.repair_date, r.repair_content, r.labor_cost, r.total_cost, r.is_free_service, r.free_reason, r.waived_amount,
         m.customer_id AS m_customer, m.model_name AS m_model
    INTO _r FROM public.repairs r LEFT JOIN public.machines m ON m.id = r.machine_id WHERE r.id = p_id;
  _found := FOUND;
  IF _found AND _r.repair_date >= _s THEN
    _cust := CASE WHEN p_follow OR _oldfor IS NULL THEN _r.m_customer ELSE _oldfor[1] END;
    IF _cust IS NOT NULL THEN
      _free := coalesce(_r.is_free_service, false);
      FOR _p IN SELECT rp.quantity, rp.unit_price, pa.part_number, pa.part_name
                  FROM public.repair_parts rp LEFT JOIN public.parts pa ON pa.id = rp.part_id
                 WHERE rp.repair_id = p_id ORDER BY rp.updated_at, rp.id LOOP
        _n := _n + 1;
        _amt := round(coalesce(_p.quantity, 0) * coalesce(_p.unit_price, 0));
        PERFORM public._ledger_line(_cust, 'repair', p_id, _n, _r.repair_date, 'sale', _p.part_number,
          coalesce(nullif(_p.part_name, ''), _p.part_number, '부품'), NULL, _p.quantity, round(coalesce(_p.unit_price, 0))::bigint,
          CASE WHEN _free THEN 0 ELSE _amt END, 0, 0, _free OR _amt = 0);
        _billed := _billed + CASE WHEN _free THEN 0 ELSE _amt END;
      END LOOP;
      IF coalesce(_r.labor_cost, 0) > 0 THEN
        _n := _n + 1;
        PERFORM public._ledger_line(_cust, 'repair', p_id, _n, _r.repair_date, 'sale', NULL,
          left('공임 · ' || concat_ws(' ', nullif(_r.m_model, ''), nullif(_r.repair_content, '')), 80), NULL, 1, _r.labor_cost::bigint,
          CASE WHEN _free THEN 0 ELSE _r.labor_cost END, 0, 0, _free);
        _billed := _billed + CASE WHEN _free THEN 0 ELSE _r.labor_cost END;
      END IF;
      _total := CASE WHEN _free THEN 0 ELSE coalesce(_r.total_cost, 0) END;
      IF NOT _free AND _total <> _billed THEN
        _n := _n + 1;
        PERFORM public._ledger_line(_cust, 'repair', p_id, _n, _r.repair_date, 'sale', NULL, '수리비 조정', NULL, NULL, 0, _total - _billed, 0, 0, false);
      END IF;
      IF _n = 0 THEN
        _n := _n + 1;
        PERFORM public._ledger_line(_cust, 'repair', p_id, _n, _r.repair_date, 'memo', NULL, left('수리 · ' || coalesce(_r.repair_content, ''), 200),
          NULL, NULL, 0, 0, 0, 0, _free);
      END IF;
      IF _free THEN
        _n := _n + 1;
        PERFORM public._ledger_line(_cust, 'repair', p_id, _n, _r.repair_date, 'memo', NULL,
          left('무상(서비스)' || coalesce(' ' || to_char(nullif(_r.waived_amount, 0), 'FM999,999,999,990') || '원', '')
               || coalesce(' · ' || nullif(_r.free_reason, ''), ''), 200), NULL, NULL, 0, 0, 0, 0, true);
      END IF;
    END IF;
  END IF;
  IF p_refresh THEN
    FOREACH _c IN ARRAY coalesce(_old, '{}'::uuid[]) || CASE WHEN _cust IS NULL THEN '{}'::uuid[] ELSE ARRAY[_cust] END LOOP
      PERFORM public._refresh_customer_account(_c);
    END LOOP;
  END IF;
END $function$;

-- 손으로 넣은 미수(직접 입력): 함께면 대표 장부로
CREATE OR REPLACE FUNCTION public.finance_records_into_account_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _acc uuid; _d date := (NEW.created_at AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF NEW.record_type <> 'receivable' OR NEW.source_type = 'ledger' OR NEW.customer_id IS NULL OR NEW.merged_into IS NOT NULL THEN RETURN NULL; END IF;
  IF NEW.source_id IS NULL AND _d >= public.ledger_switch_date() AND coalesce(NEW.amount, 0) <> 0 THEN
    PERFORM public._ledger_line(NEW.customer_id, 'manual', NEW.id, 1, _d, 'sale', NULL, coalesce(nullif(btrim(NEW.notes), ''), '직접 입력 미수'),
      NULL, NULL, 0, NEW.amount, 0, 0, false);
  END IF;
  _acc := public._refresh_customer_account(public._bill_customer(NEW.customer_id), true);
  UPDATE public.finance_records SET merged_into = _acc, is_paid = true WHERE id = NEW.id;
  RETURN NULL;
END $function$;

-- 거래 입력(전표): 함께면 대표 장부에 이름표를 달아 적고, 그 자리에서 받은 돈도 대표 장부로
CREATE OR REPLACE FUNCTION public.post_ledger_slip(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _slip uuid := gen_random_uuid();
  _cust uuid := nullif(p->>'customer_id', '')::uuid;
  _date date := coalesce(nullif(p->>'entry_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _paid bigint := greatest(0, coalesce(nullif(p->>'paid', '')::bigint, 0));
  _refund bigint := greatest(0, coalesce(nullif(p->>'refund', '')::bigint, 0));
  _method text := nullif(btrim(coalesce(p->>'method', '')), '');
  _branch text := nullif(btrim(coalesce(p->>'branch', '')), '');
  _s date := public.ledger_switch_date();
  _total bigint := 0; _n int := 0; _l jsonb; _amt bigint; _qty numeric; _price bigint; _code text; _new int; _pname text; _acc uuid; _who text := public.my_employee_name();
  _bill uuid; _for uuid;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 거래를 넣을 수 있어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE id = _cust) THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF;
  IF _date < _s THEN RAISE EXCEPTION '장부 전환일(%) 전 거래는 천년경영 기간이라 넣을 수 없어요', _s; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION '품목을 한 줄 이상 적어 주세요'; END IF;
  _bill := public._bill_customer(_cust);
  _for := nullif(_cust, _bill);
  FOR _l IN SELECT * FROM jsonb_array_elements(p->'lines') LOOP
    IF btrim(coalesce(_l->>'name', '')) = '' THEN RAISE EXCEPTION '품목 이름을 적어 주세요'; END IF;
    -- 빼기 줄(반납·반품·에누리)은 수량이 음수
    _qty := coalesce(nullif(_l->>'qty', '')::numeric, 0);
    _price := coalesce(nullif(_l->>'unit_price', '')::bigint, -1);
    IF _qty = 0 OR _price < 0 THEN RAISE EXCEPTION '수량·단가를 확인해 주세요'; END IF;
    _amt := round(_qty * _price);
    _code := nullif(btrim(coalesce(_l->>'part_code', '')), '');
    _n := _n + 1;
    _total := _total + _amt;
    INSERT INTO public.ledger_entries (customer_id, for_customer_id, source, source_key, book, entry_date, kind, item_code, item_name, spec, quantity, unit_price,
                                       supply_amount, vat_amount, total_amount, paid_amount, discount_amount, is_free, staff, recorded_at, imported_by,
                                       origin_type, origin_id, stock_branch)
    VALUES (_bill, _for, 'app', 'app:' || _slip || ':' || _n, 'app', _date, 'sale', _code, left(btrim(_l->>'name'), 300), nullif(btrim(coalesce(_l->>'spec', '')), ''),
            _qty, _price, round(_amt / 1.1), _amt - round(_amt / 1.1), _amt, 0, 0, _amt = 0, _who, now(), auth.uid(),
            'slip', _slip, CASE WHEN _code IS NOT NULL THEN _branch END);
    IF _code IS NOT NULL AND _branch IS NOT NULL THEN
      IF _qty <> trunc(_qty) THEN RAISE EXCEPTION '부품 수량은 정수로 적어 주세요 (%)', _code; END IF;
      -- 파는 줄은 재고에서 빼고, 빼기 줄(반품)은 재고로 되돌린다
      UPDATE public.inventory SET quantity = coalesce(quantity, 0) - _qty::int WHERE part_code = _code AND branch = _branch
      RETURNING quantity, part_name INTO _new, _pname;
      IF FOUND THEN
        INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason, adjusted_by)
        VALUES (_branch, _code, coalesce(_pname, btrim(_l->>'name')), _new + _qty::int, _new, -_qty::int,
                CASE WHEN _qty < 0 THEN '거래 입력 반품' ELSE '거래 입력' END, _who);
      END IF;
    END IF;
  END LOOP;
  IF btrim(coalesce(p->>'memo', '')) <> '' THEN
    INSERT INTO public.ledger_entries (customer_id, for_customer_id, source, source_key, book, entry_date, kind, item_name, staff, recorded_at, imported_by, origin_type, origin_id)
    VALUES (_bill, _for, 'app', 'app:' || _slip || ':memo', 'app', _date, 'memo', left(btrim(p->>'memo'), 300), _who, now(), auth.uid(), 'slip', _slip);
  END IF;
  IF _paid > 0 AND _refund > 0 THEN RAISE EXCEPTION '받은 돈과 돌려준 돈을 한 전표에 같이 넣을 수 없어요'; END IF;
  IF _paid > greatest(_total, 0) THEN RAISE EXCEPTION '받은 돈이 합계(%원)보다 많아요', greatest(_total, 0); END IF;
  IF _refund > greatest(-_total, 0) THEN RAISE EXCEPTION '돌려준 돈이 뺀 금액(%원)보다 많아요', greatest(-_total, 0); END IF;
  -- 빼기 거래에서 그 자리에서 돌려준 돈 = 손님에게 나간 돈이라 잔액에 다시 더한다 (기계 반납의 「환불 지급」과 같다)
  IF _refund > 0 THEN
    INSERT INTO public.ledger_entries (customer_id, for_customer_id, source, source_key, book, entry_date, kind, item_name, quantity, unit_price,
                                       supply_amount, vat_amount, total_amount, paid_amount, discount_amount, is_free, staff, recorded_at, imported_by,
                                       origin_type, origin_id)
    VALUES (_bill, _for, 'app', 'app:' || _slip || ':refund', 'app', _date, 'sale', '환불 지급' || coalesce('(' || _method || ')', ''), NULL, 0,
            round(_refund / 1.1), _refund - round(_refund / 1.1), _refund, 0, 0, false, _who, now(), auth.uid(), 'slip', _slip);
  END IF;
  _acc := public._refresh_customer_account(_bill, true);
  IF _paid > 0 THEN
    INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, origin_type, origin_id)
    VALUES (_acc, _paid, _date, _method, '거래 때 받은 돈', auth.uid(), 'slip', _slip);
  END IF;
  RETURN _slip;
END $function$;

-- 입금전표: 함께 묶인 고객이면 자기 장부(천년경영 이월 등)를 먼저 채우고, 남으면 대표 장부로 (「○○ 님이 냄」)
CREATE OR REPLACE FUNCTION public.record_customer_payment(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _cust uuid := (p->>'customer_id')::uuid;
  _amt bigint := greatest(0, coalesce(nullif(p->>'amount', '')::bigint, 0));
  _disc bigint := greatest(0, coalesce(nullif(p->>'discount', '')::bigint, 0));
  _date date := coalesce(nullif(p->>'paid_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _batch uuid := gen_random_uuid();
  _note text := nullif(left(btrim(coalesce(p->>'note', '')), 200), '');
  _bank text := nullif(left(btrim(coalesce(p->>'bank_account', '')), 100), '');
  _s date := public.ledger_switch_date();
  _bill uuid; _who text;
  _open bigint; _left bigint; _pass int; _r record; _take bigint; _done jsonb := '[]'::jsonb;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 입금을 처리할 수 있어요'; END IF;
  IF _amt + _disc <= 0 THEN RAISE EXCEPTION '입금액이나 할인금액을 적어 주세요'; END IF;
  IF _date < _s THEN RAISE EXCEPTION '장부 전환일(%) 전 입금은 천년경영 기록을 따라요. 날짜를 확인해 주세요', _s; END IF;
  _bill := public._bill_customer(_cust);
  SELECT name INTO _who FROM public.customers WHERE id = _cust;
  PERFORM public._refresh_customer_account(_cust, true);
  SELECT coalesce(sum(amount - paid_amount), 0) INTO _open FROM public.finance_records
   WHERE customer_id IN (_cust, _bill) AND record_type = 'receivable' AND NOT is_paid AND merged_into IS NULL AND amount > paid_amount;
  IF _open = 0 THEN RAISE EXCEPTION '이 고객은 받을 미수금이 없어요'; END IF;
  IF _amt + _disc > _open THEN RAISE EXCEPTION '입금+할인(%원)이 남은 미수금(%원)보다 많아요', _amt + _disc, _open; END IF;
  FOR _pass IN 1..2 LOOP
    _left := CASE _pass WHEN 1 THEN _amt ELSE _disc END;
    CONTINUE WHEN _left <= 0;
    FOR _r IN
      SELECT id, customer_id, amount - paid_amount AS owe FROM public.finance_records
       WHERE customer_id IN (_cust, _bill) AND record_type = 'receivable' AND NOT is_paid AND merged_into IS NULL AND amount > paid_amount
       ORDER BY (customer_id <> _cust), CASE source_type WHEN 'ledger' THEN 0 ELSE 1 END, created_at
       FOR UPDATE
    LOOP
      EXIT WHEN _left <= 0;
      SELECT amount - paid_amount INTO _take FROM public.finance_records WHERE id = _r.id;
      _take := least(_left, _take);
      CONTINUE WHEN _take <= 0;
      INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, is_discount, bank_account, batch_id)
      VALUES (_r.id, _take, _date, CASE _pass WHEN 1 THEN nullif(p->>'method', '') ELSE '할인' END,
              CASE WHEN _r.customer_id <> _cust THEN left(concat_ws(' · ', coalesce(_who, '가족') || ' 님이 냄', _note), 200) ELSE _note END,
              auth.uid(), _pass = 2, CASE _pass WHEN 1 THEN _bank END, _batch);
      _done := _done || jsonb_build_object('finance_id', _r.id, 'amount', _take, 'discount', _pass = 2);
      _left := _left - _take;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('batch_id', _batch, 'allocations', _done, 'remaining', _open - _amt - _disc);
END $function$;

-- 입금 줄 이름표: 가족 거래(수리·판매·거래 입력·기계)에 딸려 그 자리에서 받은 돈이면 그 거래 주인 이름을 붙인다.
-- 돈은 들어간 장부 그대로 두고, 거래 줄의 원래 고객(for_customer_id, 없으면 customer_id)을 본다.
-- 함께/따로를 바꿀 때 돈이 먼저 옮겨지고 줄이 나중에 옮겨져도 원래 고객은 같아서 이름표가 맞게 붙는다.
CREATE OR REPLACE FUNCTION public.ledger_post_payment(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date := public.ledger_switch_date(); _p record; _for uuid;
BEGIN
  DELETE FROM public.ledger_entries WHERE origin_type = 'payment' AND origin_id = p_id;
  SELECT fp.id, fp.amount, fp.paid_date, fp.method, fp.notes, fp.is_discount, fp.bank_account,
         fp.origin_type AS pay_origin, fp.origin_id AS pay_origin_id, f.customer_id, f.record_type
    INTO _p FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id WHERE fp.id = p_id;
  IF NOT FOUND OR _p.customer_id IS NULL OR _p.record_type <> 'receivable' OR _p.paid_date < _s OR coalesce(_p.amount, 0) = 0 THEN RETURN; END IF;
  PERFORM public._ledger_line(_p.customer_id, 'payment', p_id, 1, _p.paid_date, CASE WHEN _p.is_discount THEN 'discount' ELSE 'payment' END, NULL,
    CASE WHEN _p.is_discount THEN '할인'
         ELSE '입금' || coalesce('(' || nullif(_p.method, '') || ')', '') || coalesce(' ' || nullif(_p.bank_account, ''), '') END
      || coalesce(' · ' || nullif(nullif(_p.notes, ''), '거래 때 받은 돈'), ''),
    NULL, NULL, 0, 0, CASE WHEN _p.is_discount THEN 0 ELSE _p.amount END, CASE WHEN _p.is_discount THEN _p.amount ELSE 0 END, false);
  IF _p.pay_origin IS NOT NULL AND _p.pay_origin_id IS NOT NULL THEN
    SELECT coalesce(e.for_customer_id, e.customer_id) INTO _for FROM public.ledger_entries e
     WHERE e.book = 'app' AND e.origin_type = _p.pay_origin AND e.origin_id = _p.pay_origin_id
     ORDER BY e.source_key LIMIT 1;
    IF _for IS NOT NULL AND _for <> _p.customer_id THEN
      UPDATE public.ledger_entries SET for_customer_id = _for WHERE origin_type = 'payment' AND origin_id = p_id;
    END IF;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.ledger_post_payment(uuid) FROM PUBLIC, anon, authenticated;

-- 이미 적힌 입금 줄에도 이름표 (줄은 다시 쓰지 않고 이름표만)
UPDATE public.ledger_entries pe SET for_customer_id = o.orig
  FROM public.finance_payments fp
  JOIN LATERAL (SELECT coalesce(e.for_customer_id, e.customer_id) AS orig FROM public.ledger_entries e
                 WHERE e.book = 'app' AND e.origin_type = fp.origin_type AND e.origin_id = fp.origin_id
                 ORDER BY e.source_key LIMIT 1) o ON true
 WHERE pe.book = 'app' AND pe.origin_type = 'payment' AND pe.origin_id = fp.id
   AND fp.origin_type IS NOT NULL AND fp.origin_id IS NOT NULL
   AND o.orig IS NOT NULL AND o.orig <> pe.customer_id AND pe.for_customer_id IS DISTINCT FROM o.orig;

-- 4) 함께/따로 바꾸기 ─────────────────────────────────────────
-- 이 고객 몫 CSGM 줄(입금 줄 제외)을 지금 장부(함께면 대표, 아니면 자기)로 옮기고, 그 거래에서 받은 돈도 따라 옮긴다.
CREATE OR REPLACE FUNCTION public._customer_rebill(p_customer uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  _to uuid := public._bill_customer(p_customer);
  _acc uuid; _olds uuid[]; _lines int := 0; _amt bigint := 0; _pays int := 0; _c uuid;
BEGIN
  IF p_customer IS NULL THEN RETURN NULL; END IF;
  SELECT array_agg(DISTINCT customer_id), count(*), coalesce(sum(CASE WHEN kind = 'sale' THEN total_amount ELSE 0 END - discount_amount - paid_amount), 0)
    INTO _olds, _lines, _amt
    FROM public.ledger_entries
   WHERE book = 'app' AND origin_type IS DISTINCT FROM 'payment' AND coalesce(for_customer_id, customer_id) = p_customer AND customer_id <> _to;
  IF _olds IS NULL THEN RETURN jsonb_build_object('customer', p_customer, 'to', _to, 'lines', 0, 'amount', 0, 'payments', 0); END IF;
  _acc := public._refresh_customer_account(_to, true);
  -- 그 거래에서 그 자리에서 받은 돈(수리·판매·거래 입력 때 받은 돈)은 거래를 따라간다
  UPDATE public.finance_payments fp SET finance_id = _acc
    FROM (SELECT DISTINCT origin_type, origin_id FROM public.ledger_entries
           WHERE book = 'app' AND origin_type IS DISTINCT FROM 'payment' AND origin_id IS NOT NULL
             AND coalesce(for_customer_id, customer_id) = p_customer AND customer_id <> _to) o
   WHERE fp.origin_type = o.origin_type AND fp.origin_id = o.origin_id AND fp.finance_id IS DISTINCT FROM _acc;
  GET DIAGNOSTICS _pays = ROW_COUNT;
  -- 손으로 넣은 미수(직접 입력)에 앞으로 들어올 돈도 새 장부로
  UPDATE public.finance_records f SET merged_into = _acc
   WHERE f.customer_id = p_customer AND f.source_type IS DISTINCT FROM 'ledger' AND f.merged_into IS NOT NULL AND f.merged_into <> _acc
     AND EXISTS (SELECT 1 FROM public.ledger_entries l WHERE l.origin_type = 'manual' AND l.origin_id = f.id);
  UPDATE public.ledger_entries SET customer_id = _to, for_customer_id = CASE WHEN _to <> p_customer THEN p_customer END
   WHERE book = 'app' AND origin_type IS DISTINCT FROM 'payment' AND coalesce(for_customer_id, customer_id) = p_customer AND customer_id <> _to;
  FOREACH _c IN ARRAY _olds LOOP PERFORM public._refresh_customer_account(_c); END LOOP;
  PERFORM public._refresh_customer_account(_to);
  PERFORM public._refresh_customer_account(p_customer);
  RETURN jsonb_build_object('customer', p_customer, 'to', _to, 'lines', _lines, 'amount', _amt, 'payments', _pays);
END $$;
REVOKE ALL ON FUNCTION public._customer_rebill(uuid) FROM PUBLIC, anon, authenticated;

-- 미수 함께(p_bill_to = 대표로 삼을 분) / 따로(NULL).
-- 고른 분이 다른 분 장부에 함께 적히면 그 대표 장부로 묶는다. 고른 분이 이 고객 장부에 함께 적히던 분이면 대표를 서로 바꾼다.
-- 이 고객 장부에 함께 적던 다른 가족도 새 대표 장부로 옮긴다(대표는 한 사람).
CREATE OR REPLACE FUNCTION public.set_customer_bill_to(p_customer uuid, p_bill_to uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  _cur uuid; _tb uuid; _head uuid; _swap boolean := false; _members uuid[]; _m uuid; _res jsonb; _more jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public._can_manage_receivables() THEN
    RAISE EXCEPTION '미수금 관리 권한이 있어야 미수 함께·따로를 바꿀 수 있어요';
  END IF;
  SELECT bill_to INTO _cur FROM public.customers WHERE id = p_customer FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF;
  IF p_bill_to IS NOT NULL THEN
    IF p_bill_to = p_customer THEN RAISE EXCEPTION '자기 자신 앞으로는 묶을 수 없어요'; END IF;
    SELECT bill_to INTO _tb FROM public.customers WHERE id = p_bill_to FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '고른 고객을 찾지 못했어요'; END IF;
    IF _tb = p_customer THEN _swap := true; _head := p_bill_to; ELSE _head := coalesce(_tb, p_bill_to); END IF;
  END IF;
  IF _head IS NOT DISTINCT FROM _cur THEN
    RETURN jsonb_build_object('changed', false, 'bill_to', _head);
  END IF;
  PERFORM set_config('app.bill_to_change', 'on', true);
  IF _head IS NOT NULL THEN
    SELECT array_agg(id) INTO _members FROM public.customers WHERE bill_to = p_customer AND id <> _head;
    IF _swap THEN UPDATE public.customers SET bill_to = NULL WHERE id = _head; END IF;
    UPDATE public.customers SET bill_to = _head WHERE bill_to = p_customer;
  END IF;
  UPDATE public.customers SET bill_to = _head WHERE id = p_customer;
  PERFORM set_config('app.bill_to_change', '', true);
  IF _swap THEN _more := _more || jsonb_build_array(public._customer_rebill(_head)); END IF;
  _res := public._customer_rebill(p_customer);
  FOREACH _m IN ARRAY coalesce(_members, '{}'::uuid[]) LOOP _more := _more || jsonb_build_array(public._customer_rebill(_m)); END LOOP;
  RETURN jsonb_build_object('changed', true, 'bill_to', _head, 'moved', _res, 'others', _more);
END $$;
REVOKE ALL ON FUNCTION public.set_customer_bill_to(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_customer_bill_to(uuid, uuid) TO authenticated;

-- 5) 관계 저장·끊기 (이름 정리·미수 함께/따로를 한 번에) ───────────────
-- p: { a, b, a_role, b_role, note, a_name(선택: A 이름 바꾸기), billing: null(그대로) | 'separate' | 'a_to_b' | 'b_to_a' }
CREATE OR REPLACE FUNCTION public.save_customer_relation(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  _a uuid := nullif(p->>'a', '')::uuid;
  _b uuid := nullif(p->>'b', '')::uuid;
  _ar text := coalesce(nullif(btrim(coalesce(p->>'a_role', '')), ''), '가족');
  _br text := coalesce(nullif(btrim(coalesce(p->>'b_role', '')), ''), '가족');
  _note text := nullif(left(btrim(coalesce(p->>'note', '')), 200), '');
  _name text := nullif(left(btrim(coalesce(p->>'a_name', '')), 100), '');
  _billing text := nullif(p->>'billing', '');
  _id uuid; _res jsonb; _ab uuid; _bb uuid;
BEGIN
  IF NOT public._can_edit_customers() THEN RAISE EXCEPTION '고객 수정 권한이 있어야 가족을 연결할 수 있어요'; END IF;
  IF _a IS NULL OR _b IS NULL OR _a = _b THEN RAISE EXCEPTION '연결할 두 고객을 골라 주세요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE id = _a) OR NOT EXISTS (SELECT 1 FROM public.customers WHERE id = _b) THEN
    RAISE EXCEPTION '고객을 찾지 못했어요';
  END IF;
  SELECT id INTO _id FROM public.customer_relations
   WHERE least(customer_a, customer_b) = least(_a, _b) AND greatest(customer_a, customer_b) = greatest(_a, _b) FOR UPDATE;
  IF _id IS NULL THEN
    INSERT INTO public.customer_relations (customer_a, customer_b, a_role, b_role, note, created_by)
    VALUES (_a, _b, left(_ar, 20), left(_br, 20), _note, auth.uid()) RETURNING id INTO _id;
  ELSE
    UPDATE public.customer_relations SET customer_a = _a, customer_b = _b, a_role = left(_ar, 20), b_role = left(_br, 20), note = _note
     WHERE id = _id AND (customer_a, customer_b, a_role, b_role, note) IS DISTINCT FROM (_a, _b, left(_ar, 20), left(_br, 20), _note);
  END IF;
  IF _name IS NOT NULL THEN
    UPDATE public.customers SET name = _name WHERE id = _a AND name IS DISTINCT FROM _name;
  END IF;
  IF _billing = 'a_to_b' THEN
    _res := public.set_customer_bill_to(_a, _b);
  ELSIF _billing = 'b_to_a' THEN
    _res := public.set_customer_bill_to(_b, _a);
  ELSIF _billing = 'separate' THEN
    SELECT bill_to INTO _ab FROM public.customers WHERE id = _a;
    SELECT bill_to INTO _bb FROM public.customers WHERE id = _b;
    IF coalesce(_ab, _a) = coalesce(_bb, _b) THEN
      _res := public.set_customer_bill_to(CASE WHEN _ab IS NOT NULL THEN _a ELSE _b END, NULL);
    END IF;
  ELSIF _billing IS NOT NULL THEN
    RAISE EXCEPTION '미수 함께·따로 값을 확인해 주세요';
  END IF;
  RETURN jsonb_build_object('id', _id, 'billing', _res);
END $$;
REVOKE ALL ON FUNCTION public.save_customer_relation(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_customer_relation(jsonb) TO authenticated;

-- 관계 끊기: p_separate면 둘이 서로 함께 묶인 미수도 따로로
CREATE OR REPLACE FUNCTION public.delete_customer_relation(p_id uuid, p_separate boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE _r record; _ab uuid; _bb uuid; _res jsonb;
BEGIN
  IF NOT public._can_edit_customers() THEN RAISE EXCEPTION '고객 수정 권한이 있어야 연결을 끊을 수 있어요'; END IF;
  SELECT * INTO _r FROM public.customer_relations WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 끊긴 연결이에요'; END IF;
  IF p_separate THEN
    SELECT bill_to INTO _ab FROM public.customers WHERE id = _r.customer_a;
    SELECT bill_to INTO _bb FROM public.customers WHERE id = _r.customer_b;
    IF _ab = _r.customer_b THEN _res := public.set_customer_bill_to(_r.customer_a, NULL);
    ELSIF _bb = _r.customer_a THEN _res := public.set_customer_bill_to(_r.customer_b, NULL); END IF;
  END IF;
  DELETE FROM public.customer_relations WHERE id = p_id;
  RETURN jsonb_build_object('billing', _res);
END $$;
REVOKE ALL ON FUNCTION public.delete_customer_relation(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_customer_relation(uuid, boolean) TO authenticated;

-- 6) 읽기: 고객 한 명의 가족·관계와 장부 (보는 사람 권한대로 — RLS)
CREATE OR REPLACE FUNCTION public.customer_family(p_customer uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $$
  WITH me AS (SELECT c.id, c.bill_to FROM public.customers c WHERE c.id = p_customer),
  rel AS (
    SELECT r.id, r.note, r.created_at,
           CASE WHEN r.customer_a = p_customer THEN r.customer_b ELSE r.customer_a END AS other_id,
           CASE WHEN r.customer_a = p_customer THEN r.a_role ELSE r.b_role END AS my_role,
           CASE WHEN r.customer_a = p_customer THEN r.b_role ELSE r.a_role END AS other_role
      FROM public.customer_relations r WHERE r.customer_a = p_customer OR r.customer_b = p_customer
  ),
  head AS (SELECT c.id, c.name, c.phone FROM public.customers c JOIN me ON c.id = me.bill_to),
  members AS (SELECT c.id, c.name, c.phone FROM public.customers c WHERE c.bill_to = p_customer),
  people AS (SELECT other_id AS id FROM rel UNION SELECT id FROM head UNION SELECT id FROM members UNION SELECT p_customer),
  acc AS (SELECT f.customer_id, (f.amount - f.paid_amount)::bigint AS outstanding
            FROM public.finance_records f JOIN people pp ON pp.id = f.customer_id WHERE f.source_type = 'ledger')
  SELECT jsonb_build_object(
    'bill_to', (SELECT bill_to FROM me),
    'head', (SELECT jsonb_build_object('id', h.id, 'name', h.name, 'phone', h.phone) FROM head h),
    'members', coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'phone', m.phone) ORDER BY m.name) FROM members m), '[]'::jsonb),
    'relations', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'other_id', r.other_id, 'other_name', c.name, 'other_phone', c.phone,
                                                               'other_bill_to', c.bill_to, 'my_role', r.my_role, 'other_role', r.other_role, 'note', r.note)
                                            ORDER BY r.created_at)
                             FROM rel r JOIN public.customers c ON c.id = r.other_id), '[]'::jsonb),
    'outstanding', coalesce((SELECT jsonb_object_agg(a.customer_id, a.outstanding) FROM acc a), '{}'::jsonb)
  )
$$;
REVOKE ALL ON FUNCTION public.customer_family(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_family(uuid) TO authenticated;

-- 합치기 전에 두 고객에게 무엇이 있는지 (보는 사람 권한대로)
CREATE OR REPLACE FUNCTION public.customer_merge_preview(p_ids uuid[])
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO ''
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'phone', c.phone, 'phone2', c.phone2, 'address', c.address, 'created_at', c.created_at,
    'has_account', c.user_id IS NOT NULL, 'bill_to', c.bill_to,
    'machines', (SELECT count(*) FROM public.machines m WHERE m.customer_id = c.id),
    'repairs', (SELECT count(*) FROM public.repairs r JOIN public.machines m ON m.id = r.machine_id WHERE m.customer_id = c.id),
    'part_sales', (SELECT count(*) FROM public.part_sales s WHERE s.customer_id = c.id),
    'ledger_mj', (SELECT count(*) FROM public.ledger_entries l WHERE l.customer_id = c.id AND l.book <> 'app'),
    'ledger_app', (SELECT count(*) FROM public.ledger_entries l WHERE l.customer_id = c.id AND l.book = 'app'),
    'codes', (SELECT string_agg(k.book || ':' || k.code, ', ' ORDER BY k.book, k.code) FROM public.customer_legacy_codes k WHERE k.customer_id = c.id),
    'outstanding', (SELECT (f.amount - f.paid_amount)::bigint FROM public.finance_records f WHERE f.customer_id = c.id AND f.source_type = 'ledger'),
    'onsite', (SELECT count(*) FROM public.onsite_visits o WHERE o.customer_id = c.id),
    'quotes', (SELECT count(*) FROM public.quotes q WHERE q.customer_id = c.id),
    'members', (SELECT count(*) FROM public.customers x WHERE x.bill_to = c.id),
    'relations', (SELECT count(*) FROM public.customer_relations r WHERE r.customer_a = c.id OR r.customer_b = c.id)
  ) ORDER BY array_position(p_ids, c.id)), '[]'::jsonb)
  FROM public.customers c WHERE c.id = ANY (p_ids)
$$;
REVOKE ALL ON FUNCTION public.customer_merge_preview(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_merge_preview(uuid[]) TO authenticated;

-- 7) 고객 합치기 보완 ─────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.merge_customers(p_src uuid, p_dst uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  src customers%ROWTYPE; dst customers%ROWTYPE;
  moved jsonb := '{}'::jsonb; n int;
  r record;
  src_l uuid; dst_l uuid;
  _final uuid; _m uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION '관리자만 고객을 합칠 수 있어요'; END IF;
  IF p_src = p_dst THEN RAISE EXCEPTION '같은 고객이에요'; END IF;
  SELECT * INTO src FROM customers WHERE id = p_src FOR UPDATE;
  SELECT * INTO dst FROM customers WHERE id = p_dst FOR UPDATE;
  IF src.id IS NULL OR dst.id IS NULL THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF;
  IF src.user_id IS NOT NULL AND dst.user_id IS NOT NULL THEN RAISE EXCEPTION '두 고객 모두 앱 계정이 연결돼 있어요'; END IF;

  -- 미수 함께: 둘이 서로 묶였으면 풀린다. 합친 사람은 dst 설정, 없으면 src 설정(둘 다 함께 적는 가족이 없을 때)을 따른다.
  _final := CASE WHEN dst.bill_to = p_src THEN NULL
                 WHEN dst.bill_to IS NOT NULL THEN dst.bill_to
                 WHEN src.bill_to IS NOT NULL AND src.bill_to <> p_dst
                      AND NOT EXISTS (SELECT 1 FROM customers x WHERE x.bill_to IN (p_src, p_dst) AND x.id NOT IN (p_src, p_dst)) THEN src.bill_to
                 ELSE NULL END;
  PERFORM set_config('app.bill_to_change', 'on', true);
  UPDATE customers SET bill_to = NULL WHERE id IN (p_src, p_dst) AND bill_to IS NOT NULL;
  UPDATE customers SET bill_to = coalesce(_final, p_dst) WHERE bill_to = p_src;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n > 0 THEN moved := moved || jsonb_build_object('customers.bill_to', n); END IF;
  PERFORM set_config('app.bill_to_change', '', true);

  SELECT id INTO src_l FROM finance_records WHERE customer_id = p_src AND source_type = 'ledger';
  SELECT id INTO dst_l FROM finance_records WHERE customer_id = p_dst AND source_type = 'ledger';
  IF src_l IS NOT NULL AND dst_l IS NOT NULL THEN
    UPDATE finance_payments SET finance_id = dst_l WHERE finance_id = src_l;
    UPDATE finance_records SET merged_into = dst_l WHERE merged_into = src_l;
    UPDATE finance_records d SET assignee = coalesce(d.assignee, s.assignee), due_date = coalesce(d.due_date, s.due_date)
      FROM finance_records s WHERE d.id = dst_l AND s.id = src_l;
    DELETE FROM finance_records WHERE id = src_l;
    moved := moved || jsonb_build_object('finance_records.ledger_merged', 1);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customer_private WHERE customer_id = p_dst) THEN
    UPDATE customer_private SET customer_id = p_dst WHERE customer_id = p_src;
  END IF;

  -- 가족·관계: 둘 사이 관계는 지우고, 같은 사람과 겹치는 관계는 dst 것을 남긴다
  IF to_regclass('public.customer_relations') IS NOT NULL THEN
    DELETE FROM customer_relations WHERE (customer_a = p_src AND customer_b = p_dst) OR (customer_a = p_dst AND customer_b = p_src);
    DELETE FROM customer_relations x
     WHERE (x.customer_a = p_src OR x.customer_b = p_src)
       AND EXISTS (SELECT 1 FROM customer_relations d
                    WHERE (d.customer_a = p_dst OR d.customer_b = p_dst)
                      AND (CASE WHEN d.customer_a = p_dst THEN d.customer_b ELSE d.customer_a END)
                        = (CASE WHEN x.customer_a = p_src THEN x.customer_b ELSE x.customer_a END));
    UPDATE customer_relations SET customer_a = p_dst WHERE customer_a = p_src;
    UPDATE customer_relations SET customer_b = p_dst WHERE customer_b = p_src;
  END IF;
  -- 즐겨찾기: 같은 직원이 둘 다 찍었으면 dst 것만
  IF to_regclass('public.customer_favorites') IS NOT NULL THEN
    DELETE FROM customer_favorites f WHERE f.customer_id = p_src
       AND EXISTS (SELECT 1 FROM customer_favorites d WHERE d.user_id = f.user_id AND d.customer_id = p_dst);
    UPDATE customer_favorites SET customer_id = p_dst WHERE customer_id = p_src;
  END IF;
  UPDATE ledger_entries SET for_customer_id = p_dst WHERE for_customer_id = p_src;

  FOR r IN SELECT * FROM (VALUES
    ('bank_deposits','customer_id'),('blade_sharpenings','customer_id'),('chat_rooms','related_customer_id'),('customer_drive_links','customer_id'),
    ('customer_legacy_codes','customer_id'),('documents','customer_id'),('finance_records','customer_id'),('insurance_repairs','customer_id'),
    ('ledger_entries','customer_id'),('machine_sales_history','from_customer_id'),('machine_sales_history','to_customer_id'),('machines','customer_id'),
    ('onsite_visits','customer_id'),('part_orders','customer_id'),('part_sales','customer_id'),('quotes','customer_id'),('repair_history','customer_id'),
    ('repair_logs','customer_id'),('tasks','related_customer_id'),('receivable_promises','customer_id'),('part_holds','customer_id'),
    ('used_listings','prev_owner_customer_id')) AS t(tbl, col)
  LOOP
    IF to_regclass('public.' || r.tbl) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('UPDATE public.%I SET %I = $1 WHERE %I = $2', r.tbl, r.col, r.col) USING p_dst, p_src;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN moved := moved || jsonb_build_object(r.tbl || '.' || r.col, n); END IF;
  END LOOP;
  -- 같은 사람이 됐으니 자기 앞 이름표는 지운다
  UPDATE ledger_entries SET for_customer_id = NULL WHERE for_customer_id = customer_id;

  IF src.user_id IS NOT NULL THEN UPDATE customers SET user_id = NULL WHERE id = p_src; END IF;
  UPDATE customers SET
    phone = CASE WHEN coalesce(nullif(phone, ''), '') = '' THEN src.phone ELSE phone END,
    address = coalesce(nullif(address, ''), src.address),
    zip_code = coalesce(nullif(zip_code, ''), src.zip_code),
    address_detail = coalesce(nullif(address_detail, ''), src.address_detail),
    phone2 = coalesce(nullif(phone2, ''), src.phone2),
    email = coalesce(nullif(email, ''), src.email),
    business_number = coalesce(nullif(business_number, ''), src.business_number),
    notes = CASE WHEN src.notes IS NULL OR src.notes = '' THEN notes ELSE concat_ws(E'\n', nullif(notes, ''), src.notes) END,
    user_id = coalesce(user_id, src.user_id)
  WHERE id = p_dst;
  INSERT INTO customer_merge_log (src_id, dst_id, src_row, moved, reason, merged_by)
    VALUES (p_src, p_dst, to_jsonb(src), moved, p_reason, auth.uid());
  DELETE FROM customers WHERE id = p_src;

  -- 합친 사람의 미수 함께 설정을 되살리고, 줄을 맞는 장부로 옮기고, 장부를 다시 계산한다
  IF _final IS NOT NULL THEN
    PERFORM set_config('app.bill_to_change', 'on', true);
    UPDATE customers SET bill_to = _final WHERE id = p_dst;
    PERFORM set_config('app.bill_to_change', '', true);
  END IF;
  PERFORM public._customer_rebill(p_dst);
  FOR _m IN SELECT id FROM customers WHERE bill_to = p_dst LOOP PERFORM public._customer_rebill(_m); END LOOP;
  PERFORM public._refresh_customer_account(p_dst);
  RETURN moved;
END $function$;

-- 합치기 화면: 남길 고객(dst)에 src를 합치고, 이름·대표 연락처를 고른 대로. 다른 번호는 두 번째 연락처로 남긴다.
-- p: { src, dst, name, phone, reason }
CREATE OR REPLACE FUNCTION public.merge_customers_named(p jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  _src uuid := nullif(p->>'src', '')::uuid;
  _dst uuid := nullif(p->>'dst', '')::uuid;
  _name text := nullif(left(btrim(coalesce(p->>'name', '')), 100), '');
  _phone text := nullif(btrim(coalesce(p->>'phone', '')), '');
  _reason text := nullif(left(btrim(coalesce(p->>'reason', '')), 300), '');
  _sp text; _sp2 text; _dp text; _dp2 text; _primary text; _second text; _moved jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION '관리자만 고객을 합칠 수 있어요'; END IF;
  IF _src IS NULL OR _dst IS NULL THEN RAISE EXCEPTION '합칠 두 고객을 골라 주세요'; END IF;
  SELECT phone, phone2 INTO _sp, _sp2 FROM public.customers WHERE id = _src;
  SELECT phone, phone2 INTO _dp, _dp2 FROM public.customers WHERE id = _dst;
  _moved := public.merge_customers(_src, _dst, _reason);
  _primary := coalesce(_phone, nullif(btrim(coalesce(_dp, '')), ''), nullif(btrim(coalesce(_sp, '')), ''), '');
  -- 두 번째 연락처: 남길 고객의 두 번째 번호 → 다른 대표 번호 → 합쳐지는 고객의 두 번째 번호 (대표 번호와 같은 번호는 건너뛴다)
  SELECT x INTO _second FROM unnest(ARRAY[_dp2, _dp, _sp, _sp2]) WITH ORDINALITY AS t(x, o)
   WHERE nullif(btrim(coalesce(x, '')), '') IS NOT NULL
     AND regexp_replace(x, '\D', '', 'g') <> regexp_replace(_primary, '\D', '', 'g')
   ORDER BY o LIMIT 1;
  UPDATE public.customers SET name = coalesce(_name, name), phone = _primary, phone2 = _second WHERE id = _dst;
  RETURN _moved;
END $$;
REVOKE ALL ON FUNCTION public.merge_customers_named(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_customers_named(jsonb) TO authenticated;

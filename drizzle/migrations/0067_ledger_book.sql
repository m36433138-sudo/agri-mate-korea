-- 거래 원장 = 장부.
-- 전환일(기본 2026-12-01) 전날까지는 천년경영(신천년) 잔액이 고객마다 이월이고,
-- 전환일부터는 CSGM에서 생기는 돈 일(수리, 부품 판매, 기계 판매·보상 중고·반납, 거래 입력, 입금·할인)이
-- 저장되는 순간 DB가 원장(ledger_entries 장부 'app')에 적는다. 어느 화면에서 넣든 빠지지 않게 트리거가 적는다.
-- 미수금 = 원장 잔액 = 고객마다 계정 한 건(finance_records source_type 'ledger'):
--   금액 = 이월 + 전환일 뒤 매출 쪽 줄(매출·판매 때 할인·보상 대물) + 이 계정에 전환일 전 날짜로 들어간 입금(이월에 이미 들어 있어 상쇄)
--   받은 돈 = 이 계정 입금 전부 → 남은 돈 = 이월 + 전환일 뒤 매출 − 전환일 뒤 입금.
-- 수리·부품·원장 입력·직접 입력 미수금을 따로 만들던 것은 이 계정 하나로 합친다.

-- 1) 전환일
CREATE TABLE IF NOT EXISTS public.ledger_settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  switch_date date NOT NULL DEFAULT DATE '2026-12-01',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
-- 처음 켠 때 (그 전 기록만 한 번 옮기는 데 쓴다)
ALTER TABLE public.ledger_settings ADD COLUMN IF NOT EXISTS activated_at timestamptz NOT NULL DEFAULT now();
INSERT INTO public.ledger_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.ledger_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ledger_settings FROM anon, authenticated;
GRANT SELECT ON public.ledger_settings TO authenticated;
GRANT ALL ON public.ledger_settings TO service_role;
DROP POLICY IF EXISTS "Staff read ledger settings" ON public.ledger_settings;
CREATE POLICY "Staff read ledger settings" ON public.ledger_settings FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));

CREATE OR REPLACE FUNCTION public.ledger_switch_date()
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce((SELECT switch_date FROM public.ledger_settings WHERE id = 1), DATE '2026-12-01')
$$;
REVOKE ALL ON FUNCTION public.ledger_switch_date() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ledger_switch_date() TO authenticated;

-- 2) 원장 줄·입금이 어느 거래에서 왔는지
ALTER TABLE public.ledger_entries
  ADD COLUMN IF NOT EXISTS origin_type text,
  ADD COLUMN IF NOT EXISTS origin_id uuid,
  ADD COLUMN IF NOT EXISTS stock_branch text;
CREATE INDEX IF NOT EXISTS ledger_entries_origin_idx ON public.ledger_entries (origin_type, origin_id) WHERE origin_type IS NOT NULL;
CREATE INDEX IF NOT EXISTS ledger_entries_book_date_idx ON public.ledger_entries (book, entry_date);
ALTER TABLE public.finance_payments
  ADD COLUMN IF NOT EXISTS origin_type text,
  ADD COLUMN IF NOT EXISTS origin_id uuid;
CREATE INDEX IF NOT EXISTS finance_payments_origin_idx ON public.finance_payments (origin_type, origin_id) WHERE origin_type IS NOT NULL;

-- 3) 천년경영(신천년) 잔액: 계정마다 그 날짜 전 마지막 전기이월 + 그 뒤 거래 (mj_receivables와 같은 규칙, 날짜만 자름)
CREATE OR REPLACE FUNCTION public.mj_balances_before(p_date date, p_customer uuid DEFAULT NULL)
RETURNS TABLE(customer_id uuid, balance bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH e AS (
    SELECT l.customer_id, l.legacy_customer_code AS code, l.entry_date, l.kind, l.total_amount, l.paid_amount, l.discount_amount, l.created_at
      FROM public.ledger_entries l
     WHERE l.book = 'new' AND l.entry_date < p_date AND (p_customer IS NULL OR l.customer_id = p_customer)
  ), lc AS (
    SELECT DISTINCT ON (customer_id, code) customer_id, code, entry_date AS lcd, total_amount AS lct
      FROM e WHERE kind = 'carry' ORDER BY customer_id, code, entry_date DESC, created_at DESC
  ), agg AS (
    SELECT e.customer_id, e.code,
      sum(CASE WHEN e.kind = 'carry' THEN 0
               WHEN lc.lcd IS NULL OR e.entry_date >= lc.lcd
                 THEN (CASE WHEN e.kind = 'sale' THEN coalesce(e.total_amount, 0) ELSE 0 END) - coalesce(e.paid_amount, 0) - coalesce(e.discount_amount, 0)
               ELSE 0 END) AS d,
      max(coalesce(lc.lct, 0)) AS carry
    FROM e LEFT JOIN lc ON lc.customer_id = e.customer_id AND lc.code IS NOT DISTINCT FROM e.code
    GROUP BY e.customer_id, e.code
  )
  SELECT customer_id, sum(carry + d)::bigint FROM agg GROUP BY customer_id
$$;
REVOKE ALL ON FUNCTION public.mj_balances_before(date, uuid) FROM PUBLIC, anon, authenticated;

-- 4) 원장 한 줄 (장부 app)
CREATE OR REPLACE FUNCTION public._ledger_line(p_customer uuid, p_origin text, p_origin_id uuid, p_n int, p_date date, p_kind text,
  p_code text, p_name text, p_spec text, p_qty numeric, p_unit_price bigint, p_total bigint, p_paid bigint, p_discount bigint, p_free boolean)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.ledger_entries (customer_id, source, source_key, book, entry_date, kind, item_code, item_name, spec, quantity, unit_price,
                                     supply_amount, vat_amount, total_amount, paid_amount, discount_amount, is_free, staff, recorded_at, origin_type, origin_id)
  VALUES (p_customer, 'app', p_origin || ':' || p_origin_id || ':' || p_n, 'app', p_date, p_kind, nullif(btrim(coalesce(p_code, '')), ''),
          left(coalesce(nullif(btrim(coalesce(p_name, '')), ''), '-'), 300), nullif(btrim(coalesce(p_spec, '')), ''), p_qty, coalesce(p_unit_price, 0),
          round(coalesce(p_total, 0) / 1.1), coalesce(p_total, 0) - round(coalesce(p_total, 0) / 1.1), coalesce(p_total, 0),
          coalesce(p_paid, 0), coalesce(p_discount, 0), coalesce(p_free, false), public.my_employee_name(), now(), p_origin, p_origin_id)
$$;
REVOKE ALL ON FUNCTION public._ledger_line(uuid, text, uuid, int, date, text, text, text, text, numeric, bigint, bigint, bigint, bigint, boolean) FROM PUBLIC, anon, authenticated;

-- 5) 고객 계정 맞추기 (손님마다 잠가서 동시에 저장해도 숫자가 안 꼬이게)
CREATE OR REPLACE FUNCTION public._refresh_customer_account(p_customer uuid, p_force boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _s date := public.ledger_switch_date();
  _carry bigint; _charges bigint; _pre bigint; _paid bigint; _last date; _id uuid; _amt bigint;
BEGIN
  IF p_customer IS NULL THEN RETURN NULL; END IF;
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
END $$;
REVOKE ALL ON FUNCTION public._refresh_customer_account(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- 모든 고객 계정을 한 번에 (천년경영 원장을 새로 가져온 뒤·전환일을 바꾼 뒤)
CREATE OR REPLACE FUNCTION public._refresh_all_customer_accounts()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date := public.ledger_switch_date(); _created int; _updated int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('refresh_all_customer_accounts'));
  WITH carry AS (SELECT customer_id, balance FROM public.mj_balances_before(_s)),
       ch AS (SELECT customer_id, sum(CASE WHEN kind = 'sale' THEN total_amount ELSE 0 END - discount_amount - paid_amount)::bigint AS charges
                FROM public.ledger_entries WHERE book = 'app' AND entry_date >= _s AND origin_type IS DISTINCT FROM 'payment' GROUP BY customer_id),
       need AS (SELECT coalesce(c.customer_id, h.customer_id) AS customer_id FROM carry c FULL JOIN ch h ON h.customer_id = c.customer_id
                 WHERE coalesce(c.balance, 0) <> 0 OR coalesce(h.charges, 0) <> 0)
  INSERT INTO public.finance_records (record_type, source_type, customer_id, amount, paid_amount, is_paid, notes)
  SELECT 'receivable', 'ledger', n.customer_id, 0, 0, true, '거래 원장 잔액' FROM need n
   WHERE NOT EXISTS (SELECT 1 FROM public.finance_records f WHERE f.customer_id = n.customer_id AND f.source_type = 'ledger')
  ON CONFLICT (customer_id) WHERE source_type = 'ledger' DO NOTHING;
  GET DIAGNOSTICS _created = ROW_COUNT;

  WITH carry AS (SELECT customer_id, balance FROM public.mj_balances_before(_s)),
       ch AS (SELECT customer_id, sum(CASE WHEN kind = 'sale' THEN total_amount ELSE 0 END - discount_amount - paid_amount)::bigint AS charges
                FROM public.ledger_entries WHERE book = 'app' AND entry_date >= _s AND origin_type IS DISTINCT FROM 'payment' GROUP BY customer_id),
       pay AS (SELECT finance_id, coalesce(sum(amount) FILTER (WHERE paid_date < _s), 0) AS pre, sum(amount) AS paid, max(paid_date) AS last
                 FROM public.finance_payments GROUP BY finance_id),
       calc AS (SELECT f.id, coalesce(c.balance, 0) AS carry, coalesce(c.balance, 0) + coalesce(h.charges, 0) + coalesce(p.pre, 0) AS amt,
                       coalesce(p.paid, 0) AS paid, p.last
                  FROM public.finance_records f
                  LEFT JOIN carry c ON c.customer_id = f.customer_id
                  LEFT JOIN ch h ON h.customer_id = f.customer_id
                  LEFT JOIN pay p ON p.finance_id = f.id
                 WHERE f.source_type = 'ledger')
  UPDATE public.finance_records f
     SET amount = calc.amt, mj_balance = calc.carry, paid_amount = calc.paid, paid_date = calc.last,
         is_paid = calc.amt - calc.paid <= 0, merged_into = NULL
    FROM calc
   WHERE f.id = calc.id
     AND (f.amount, f.mj_balance, f.paid_amount, f.paid_date, f.is_paid, f.merged_into)
         IS DISTINCT FROM (calc.amt, calc.carry, calc.paid, calc.last, calc.amt - calc.paid <= 0, NULL::uuid);
  GET DIAGNOSTICS _updated = ROW_COUNT;
  RETURN jsonb_build_object('switch_date', _s, 'created', _created, 'updated', _updated,
    'customers', (SELECT count(*) FROM public.finance_records WHERE source_type = 'ledger' AND amount - paid_amount > 0),
    'outstanding', (SELECT coalesce(sum(amount - paid_amount), 0) FROM public.finance_records WHERE source_type = 'ledger' AND amount - paid_amount > 0));
END $$;
REVOKE ALL ON FUNCTION public._refresh_all_customer_accounts() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.refresh_all_customer_accounts()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 맞출 수 있어요'; END IF;
  RETURN public._refresh_all_customer_accounts();
END $$;
REVOKE ALL ON FUNCTION public.refresh_all_customer_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_all_customer_accounts() TO authenticated;

-- 6) 수리 → 원장 (부품 줄 + 공임 + 총액이 다르면 조정 줄, 무상은 0원 줄과 사유)
CREATE OR REPLACE FUNCTION public.ledger_post_repair(p_id uuid, p_follow boolean DEFAULT false, p_refresh boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _s date := public.ledger_switch_date();
  _r record; _found boolean; _cust uuid; _old uuid[]; _n int := 0; _billed bigint := 0; _amt bigint; _free boolean; _p record; _total bigint; _c uuid;
BEGIN
  SELECT array_agg(DISTINCT customer_id) INTO _old FROM public.ledger_entries WHERE origin_type = 'repair' AND origin_id = p_id;
  DELETE FROM public.ledger_entries WHERE origin_type = 'repair' AND origin_id = p_id;
  SELECT r.id, r.repair_date, r.repair_content, r.labor_cost, r.total_cost, r.is_free_service, r.free_reason, r.waived_amount,
         m.customer_id AS m_customer, m.model_name AS m_model
    INTO _r FROM public.repairs r LEFT JOIN public.machines m ON m.id = r.machine_id WHERE r.id = p_id;
  _found := FOUND;
  IF _found AND _r.repair_date >= _s THEN
    -- 한 번 올린 수리는 그때 손님에게 남긴다 (나중에 기계 주인이 바뀌어도). 기계를 바꿔 고치면 새 주인에게.
    _cust := CASE WHEN p_follow OR _old IS NULL THEN _r.m_customer ELSE _old[1] END;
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
END $$;
REVOKE ALL ON FUNCTION public.ledger_post_repair(uuid, boolean, boolean) FROM PUBLIC, anon, authenticated;

-- 7) 부품 판매 → 원장 (고객이 있는 판매만. 판매 때 할인은 할인 줄)
CREATE OR REPLACE FUNCTION public.ledger_post_part_sale(p_id uuid, p_refresh boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _s date := public.ledger_switch_date();
  _sale public.part_sales; _old uuid[]; _n int := 0; _i record; _c uuid; _cust uuid;
BEGIN
  SELECT array_agg(DISTINCT customer_id) INTO _old FROM public.ledger_entries WHERE origin_type = 'part_sale' AND origin_id = p_id;
  DELETE FROM public.ledger_entries WHERE origin_type = 'part_sale' AND origin_id = p_id;
  SELECT * INTO _sale FROM public.part_sales WHERE id = p_id;
  IF FOUND AND _sale.customer_id IS NOT NULL AND _sale.sale_date >= _s THEN
    _cust := _sale.customer_id;
    FOR _i IN SELECT part_code, part_name, quantity, unit_price FROM public.part_sale_items WHERE sale_id = p_id ORDER BY created_at, id LOOP
      _n := _n + 1;
      PERFORM public._ledger_line(_cust, 'part_sale', p_id, _n, _sale.sale_date, 'sale', _i.part_code, coalesce(nullif(_i.part_name, ''), _i.part_code),
        NULL, _i.quantity, _i.unit_price, _i.quantity * _i.unit_price, 0, 0, _i.unit_price = 0);
    END LOOP;
    IF coalesce(_sale.discount, 0) > 0 THEN
      _n := _n + 1;
      PERFORM public._ledger_line(_cust, 'part_sale', p_id, _n, _sale.sale_date, 'discount', NULL, '할인 (부품 판매)', NULL, NULL, 0, 0, 0, _sale.discount, false);
    END IF;
  END IF;
  IF p_refresh THEN
    FOREACH _c IN ARRAY coalesce(_old, '{}'::uuid[]) || CASE WHEN _cust IS NULL THEN '{}'::uuid[] ELSE ARRAY[_cust] END LOOP
      PERFORM public._refresh_customer_account(_c);
    END LOOP;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.ledger_post_part_sale(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- 8) 기계 판매·보상 중고·반납 → 원장
--    판매 = 판매가, 판매에 딸린 보상 중고 = 대물 입금, 보상 중고 돌려줌 = 그 대물 되돌림,
--    반납 = 매출 취소(−판매가) + 공제(사용료·수리비) + 환불 지급. 같은 기계·손님·날·값으로 두 번 적힌 판매는 한 번만.
CREATE OR REPLACE FUNCTION public.ledger_post_history(p_id uuid, p_refresh boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _s date := public.ledger_switch_date();
  _h record; _old uuid[]; _cust uuid; _label text; _sale bigint; _t bigint; _c uuid; _serial text;
BEGIN
  SELECT array_agg(DISTINCT customer_id) INTO _old FROM public.ledger_entries WHERE origin_type = 'machine' AND origin_id = p_id;
  DELETE FROM public.ledger_entries WHERE origin_type = 'machine' AND origin_id = p_id;
  SELECT h.id, h.machine_id, h.event_type, h.event_date, h.from_customer_id, h.to_customer_id, h.price, h.deduction, h.related_machine_id, h.created_at, h.notes,
         m.model_name, m.manufacturer, m.serial_number
    INTO _h FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id WHERE h.id = p_id;
  IF FOUND AND _h.event_date >= _s THEN
    _label := concat_ws(' ', nullif(_h.manufacturer, ''), _h.model_name);
    _serial := CASE WHEN _h.serial_number LIKE '미확인-%' THEN NULL ELSE _h.serial_number END;
    IF _h.event_type = 'sale' AND _h.to_customer_id IS NOT NULL AND coalesce(_h.price, 0) <> 0
       AND NOT EXISTS (
         SELECT 1 FROM public.machine_sales_history d
          WHERE d.machine_id = _h.machine_id AND d.event_type = 'sale' AND d.id <> _h.id AND d.to_customer_id = _h.to_customer_id
            AND d.event_date = _h.event_date AND d.price = _h.price AND d.created_at < _h.created_at
            AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history x
                             WHERE x.machine_id = _h.machine_id AND x.event_type = 'return' AND x.created_at > d.created_at AND x.created_at < _h.created_at)) THEN
      _cust := _h.to_customer_id;
      PERFORM public._ledger_line(_cust, 'machine', p_id, 1, _h.event_date, 'sale', NULL, '기계 판매 · ' || _label, _serial, 1, _h.price, _h.price, 0, 0, false);
    ELSIF _h.event_type = 'trade_in' AND _h.related_machine_id IS NOT NULL AND _h.from_customer_id IS NOT NULL AND coalesce(_h.price, 0) > 0 THEN
      _cust := _h.from_customer_id;
      -- 예전 「중고 인수」를 판매한 기계에 잘못 눌러 적은 보상 중고는 메모에 실제 받은 기계가 있다
      PERFORM public._ledger_line(_cust, 'machine', p_id, 1, _h.event_date, 'payment', NULL,
        '보상 중고 (대물) · ' || CASE WHEN _h.machine_id = _h.related_machine_id THEN coalesce(nullif(btrim(_h.notes), ''), _label) ELSE _label END,
        CASE WHEN _h.machine_id = _h.related_machine_id THEN NULL ELSE _serial END, NULL, 0, 0, _h.price, 0, false);
    ELSIF _h.event_type = 'trade_in_back' AND _h.to_customer_id IS NOT NULL THEN
      SELECT t.price INTO _t FROM public.machine_sales_history t
       WHERE t.machine_id = _h.machine_id AND t.event_type = 'trade_in' AND t.related_machine_id IS NOT DISTINCT FROM _h.related_machine_id AND t.created_at < _h.created_at
       ORDER BY t.created_at DESC LIMIT 1;
      IF coalesce(_t, 0) > 0 THEN
        _cust := _h.to_customer_id;
        PERFORM public._ledger_line(_cust, 'machine', p_id, 1, _h.event_date, 'sale', NULL, '보상 중고 돌려줌 · ' || _label, _serial, NULL, 0, _t, 0, 0, false);
      END IF;
    ELSIF _h.event_type = 'return' AND _h.from_customer_id IS NOT NULL THEN
      _cust := _h.from_customer_id;
      SELECT s.price INTO _sale FROM public.machine_sales_history s
       WHERE s.machine_id = _h.machine_id AND s.event_type = 'sale' AND s.to_customer_id = _h.from_customer_id AND s.created_at < _h.created_at
       ORDER BY s.created_at DESC LIMIT 1;
      IF coalesce(_sale, 0) <> 0 THEN
        PERFORM public._ledger_line(_cust, 'machine', p_id, 1, _h.event_date, 'sale', NULL, '매출 취소(반납) · ' || _label, _serial, -1, _sale, -_sale, 0, 0, false);
      END IF;
      IF coalesce(_h.deduction, 0) > 0 THEN
        PERFORM public._ledger_line(_cust, 'machine', p_id, 2, _h.event_date, 'sale', NULL, '반납 공제 (사용료·수리비)', NULL, NULL, 0, _h.deduction, 0, 0, false);
      END IF;
      IF coalesce(_h.price, 0) > 0 THEN
        PERFORM public._ledger_line(_cust, 'machine', p_id, 3, _h.event_date, 'sale', NULL, '환불 지급 (반납)', NULL, NULL, 0, _h.price, 0, 0, false);
      END IF;
    END IF;
  END IF;
  IF p_refresh THEN
    FOREACH _c IN ARRAY coalesce(_old, '{}'::uuid[]) || CASE WHEN _cust IS NULL THEN '{}'::uuid[] ELSE ARRAY[_cust] END LOOP
      PERFORM public._refresh_customer_account(_c);
    END LOOP;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.ledger_post_history(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- 9) 입금·할인 → 원장 (전환일부터, 고객이 있는 미수금에 들어온 것)
CREATE OR REPLACE FUNCTION public.ledger_post_payment(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date := public.ledger_switch_date(); _p record;
BEGIN
  DELETE FROM public.ledger_entries WHERE origin_type = 'payment' AND origin_id = p_id;
  SELECT fp.id, fp.amount, fp.paid_date, fp.method, fp.notes, fp.is_discount, fp.bank_account, f.customer_id, f.record_type
    INTO _p FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id WHERE fp.id = p_id;
  IF NOT FOUND OR _p.customer_id IS NULL OR _p.record_type <> 'receivable' OR _p.paid_date < _s OR coalesce(_p.amount, 0) = 0 THEN RETURN; END IF;
  PERFORM public._ledger_line(_p.customer_id, 'payment', p_id, 1, _p.paid_date, CASE WHEN _p.is_discount THEN 'discount' ELSE 'payment' END, NULL,
    CASE WHEN _p.is_discount THEN '할인'
         ELSE '입금' || coalesce('(' || nullif(_p.method, '') || ')', '') || coalesce(' ' || nullif(_p.bank_account, ''), '') END
      || coalesce(' · ' || nullif(nullif(_p.notes, ''), '거래 때 받은 돈'), ''),
    NULL, NULL, 0, 0, CASE WHEN _p.is_discount THEN 0 ELSE _p.amount END, CASE WHEN _p.is_discount THEN _p.amount ELSE 0 END, false);
END $$;
REVOKE ALL ON FUNCTION public.ledger_post_payment(uuid) FROM PUBLIC, anon, authenticated;

-- 10) 다시 만들기 (전환일을 바꾸거나 처음 켤 때)
CREATE OR REPLACE FUNCTION public._ledger_rebuild()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date := public.ledger_switch_date(); _id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ledger_rebuild'));
  DELETE FROM public.ledger_entries WHERE book = 'app' AND origin_type IN ('repair', 'part_sale', 'machine', 'payment');
  FOR _id IN SELECT id FROM public.repairs WHERE repair_date >= _s LOOP PERFORM public.ledger_post_repair(_id, true, false); END LOOP;
  FOR _id IN SELECT id FROM public.part_sales WHERE sale_date >= _s LOOP PERFORM public.ledger_post_part_sale(_id, false); END LOOP;
  FOR _id IN SELECT id FROM public.machine_sales_history WHERE event_date >= _s ORDER BY created_at LOOP PERFORM public.ledger_post_history(_id, false); END LOOP;
  FOR _id IN SELECT id FROM public.finance_payments WHERE paid_date >= _s LOOP PERFORM public.ledger_post_payment(_id); END LOOP;
  RETURN public._refresh_all_customer_accounts();
END $$;
REVOKE ALL ON FUNCTION public._ledger_rebuild() FROM PUBLIC, anon, authenticated;

-- 전환일 바꾸기 (관리자). 천년경영을 언제까지 정본으로 볼지 정한다
CREATE OR REPLACE FUNCTION public.set_ledger_switch_date(p_date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '관리자만 장부 전환일을 바꿀 수 있어요'; END IF;
  IF p_date IS NULL THEN RAISE EXCEPTION '날짜를 골라 주세요'; END IF;
  UPDATE public.ledger_settings SET switch_date = p_date, updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN public._ledger_rebuild();
END $$;
REVOKE ALL ON FUNCTION public.set_ledger_switch_date(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_ledger_switch_date(date) TO authenticated;

-- 11) 트리거: 어디서 저장하든 원장이 따라간다
CREATE OR REPLACE FUNCTION public.repairs_ledger_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- 수리를 지우면 그때 받은 돈 기록도 같이 지운다 (같이 들어온 기록)
    DELETE FROM public.finance_payments WHERE origin_type = 'repair' AND origin_id = OLD.id;
    PERFORM public.ledger_post_repair(OLD.id, false);
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM public.ledger_post_repair(NEW.id, true);
  ELSE
    PERFORM public.ledger_post_repair(NEW.id, NEW.machine_id IS DISTINCT FROM OLD.machine_id);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_repairs_ledger ON public.repairs;

CREATE OR REPLACE FUNCTION public.repair_parts_ledger_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.ledger_post_repair(OLD.repair_id, false);
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM public.ledger_post_repair(NEW.repair_id, false);
  ELSE
    PERFORM public.ledger_post_repair(NEW.repair_id, false);
    IF NEW.repair_id IS DISTINCT FROM OLD.repair_id THEN PERFORM public.ledger_post_repair(OLD.repair_id, false); END IF;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_repair_parts_ledger ON public.repair_parts;

CREATE OR REPLACE FUNCTION public.part_sales_ledger_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.finance_payments WHERE origin_type = 'part_sale' AND origin_id = OLD.id;
    PERFORM public.ledger_post_part_sale(OLD.id);
  ELSE
    PERFORM public.ledger_post_part_sale(NEW.id);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_part_sales_ledger ON public.part_sales;

CREATE OR REPLACE FUNCTION public.part_sale_items_ledger_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN PERFORM public.ledger_post_part_sale(OLD.sale_id);
  ELSE
    PERFORM public.ledger_post_part_sale(NEW.sale_id);
    IF TG_OP = 'UPDATE' AND NEW.sale_id IS DISTINCT FROM OLD.sale_id THEN PERFORM public.ledger_post_part_sale(OLD.sale_id); END IF;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_part_sale_items_ledger ON public.part_sale_items;

CREATE OR REPLACE FUNCTION public.machine_history_ledger_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.ledger_post_history(CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_machine_history_ledger ON public.machine_sales_history;

-- 입금: 합쳐진 옛 미수금으로 들어오면 고객 계정으로 돌리고, 전환일 전 날짜는 받지 않는다
CREATE OR REPLACE FUNCTION public.finance_payments_before_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _to uuid; _src text;
BEGIN
  SELECT merged_into INTO _to FROM public.finance_records WHERE id = NEW.finance_id;
  IF _to IS NOT NULL THEN NEW.finance_id := _to; END IF;
  SELECT source_type INTO _src FROM public.finance_records WHERE id = NEW.finance_id;
  IF _src = 'ledger' AND auth.uid() IS NOT NULL AND NEW.paid_date < public.ledger_switch_date() THEN
    RAISE EXCEPTION '장부 전환일(%) 전 입금은 천년경영 기록을 따라요. 날짜를 확인해 주세요', public.ledger_switch_date();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_finance_payments_before ON public.finance_payments;

CREATE OR REPLACE FUNCTION public.finance_payments_after_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _fid uuid; _f record;
BEGIN
  PERFORM public.ledger_post_payment(CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END);
  FOR _fid IN SELECT DISTINCT x FROM unnest(ARRAY[CASE WHEN TG_OP <> 'INSERT' THEN OLD.finance_id END,
                                               CASE WHEN TG_OP <> 'DELETE' THEN NEW.finance_id END]) AS x WHERE x IS NOT NULL LOOP
    SELECT id, source_type, customer_id, merged_into INTO _f FROM public.finance_records WHERE id = _fid;
    CONTINUE WHEN NOT FOUND;
    IF _f.source_type = 'ledger' AND _f.customer_id IS NOT NULL THEN
      PERFORM public._refresh_customer_account(_f.customer_id, true);
    ELSIF _f.merged_into IS NULL THEN
      UPDATE public.finance_records r SET paid_amount = s.paid, is_paid = r.amount - s.paid <= 0, paid_date = s.last
        FROM (SELECT coalesce(sum(amount), 0) AS paid, max(paid_date) AS last FROM public.finance_payments WHERE finance_id = _fid) s
       WHERE r.id = _fid AND (r.paid_amount, r.paid_date) IS DISTINCT FROM (s.paid, s.last);
    END IF;
  END LOOP;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_finance_payments_after ON public.finance_payments;

-- 새로 만든 따로 미수금(예전 화면·직접 등록)은 고객 계정으로 합친다. 다른 거래와 이어지지 않은 직접 등록은 원장에 「직접 입력」 줄로.
CREATE OR REPLACE FUNCTION public.finance_records_into_account_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _acc uuid; _d date := (NEW.created_at AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF NEW.record_type <> 'receivable' OR NEW.source_type = 'ledger' OR NEW.customer_id IS NULL OR NEW.merged_into IS NOT NULL THEN RETURN NULL; END IF;
  IF NEW.source_id IS NULL AND _d >= public.ledger_switch_date() AND coalesce(NEW.amount, 0) <> 0 THEN
    PERFORM public._ledger_line(NEW.customer_id, 'manual', NEW.id, 1, _d, 'sale', NULL, coalesce(nullif(btrim(NEW.notes), ''), '직접 입력 미수'),
      NULL, NULL, 0, NEW.amount, 0, 0, false);
  END IF;
  _acc := public._refresh_customer_account(NEW.customer_id, true);
  UPDATE public.finance_records SET merged_into = _acc, is_paid = true WHERE id = NEW.id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_finance_records_into_account ON public.finance_records;

-- 12) 거래 입력: 품목 줄(부품번호가 있으면 창고 재고에서 뺀다) + 그 자리에서 받은 돈은 고객 계정 입금
CREATE OR REPLACE FUNCTION public.post_ledger_slip(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _slip uuid := gen_random_uuid();
  _cust uuid := nullif(p->>'customer_id', '')::uuid;
  _date date := coalesce(nullif(p->>'entry_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _paid bigint := greatest(0, coalesce(nullif(p->>'paid', '')::bigint, 0));
  _branch text := nullif(btrim(coalesce(p->>'branch', '')), '');
  _s date := public.ledger_switch_date();
  _total bigint := 0; _n int := 0; _l jsonb; _amt bigint; _qty numeric; _price bigint; _code text; _new int; _pname text; _acc uuid; _who text := public.my_employee_name();
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 거래를 넣을 수 있어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE id = _cust) THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF;
  IF _date < _s THEN RAISE EXCEPTION '장부 전환일(%) 전 거래는 천년경영 기간이라 넣을 수 없어요', _s; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION '품목을 한 줄 이상 적어 주세요'; END IF;
  FOR _l IN SELECT * FROM jsonb_array_elements(p->'lines') LOOP
    IF btrim(coalesce(_l->>'name', '')) = '' THEN RAISE EXCEPTION '품목 이름을 적어 주세요'; END IF;
    _qty := coalesce(nullif(_l->>'qty', '')::numeric, 0);
    _price := coalesce(nullif(_l->>'unit_price', '')::bigint, -1);
    IF _qty <= 0 OR _price < 0 THEN RAISE EXCEPTION '수량·단가를 확인해 주세요'; END IF;
    _amt := round(_qty * _price);
    _code := nullif(btrim(coalesce(_l->>'part_code', '')), '');
    _n := _n + 1;
    _total := _total + _amt;
    INSERT INTO public.ledger_entries (customer_id, source, source_key, book, entry_date, kind, item_code, item_name, spec, quantity, unit_price,
                                       supply_amount, vat_amount, total_amount, paid_amount, discount_amount, is_free, staff, recorded_at, imported_by,
                                       origin_type, origin_id, stock_branch)
    VALUES (_cust, 'app', 'app:' || _slip || ':' || _n, 'app', _date, 'sale', _code, left(btrim(_l->>'name'), 300), nullif(btrim(coalesce(_l->>'spec', '')), ''),
            _qty, _price, round(_amt / 1.1), _amt - round(_amt / 1.1), _amt, 0, 0, _amt = 0, _who, now(), auth.uid(),
            'slip', _slip, CASE WHEN _code IS NOT NULL THEN _branch END);
    IF _code IS NOT NULL AND _branch IS NOT NULL THEN
      IF _qty <> trunc(_qty) THEN RAISE EXCEPTION '부품 수량은 정수로 적어 주세요 (%)', _code; END IF;
      UPDATE public.inventory SET quantity = coalesce(quantity, 0) - _qty::int WHERE part_code = _code AND branch = _branch
      RETURNING quantity, part_name INTO _new, _pname;
      IF FOUND THEN
        INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason, adjusted_by)
        VALUES (_branch, _code, coalesce(_pname, btrim(_l->>'name')), _new + _qty::int, _new, -_qty::int, '거래 입력', _who);
      END IF;
    END IF;
  END LOOP;
  IF btrim(coalesce(p->>'memo', '')) <> '' THEN
    INSERT INTO public.ledger_entries (customer_id, source, source_key, book, entry_date, kind, item_name, staff, recorded_at, imported_by, origin_type, origin_id)
    VALUES (_cust, 'app', 'app:' || _slip || ':memo', 'app', _date, 'memo', left(btrim(p->>'memo'), 300), _who, now(), auth.uid(), 'slip', _slip);
  END IF;
  IF _paid > _total THEN RAISE EXCEPTION '받은 돈이 합계(%원)보다 많아요', _total; END IF;
  _acc := public._refresh_customer_account(_cust, true);
  IF _paid > 0 THEN
    INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, origin_type, origin_id)
    VALUES (_acc, _paid, _date, nullif(p->>'method', ''), '거래 때 받은 돈', auth.uid(), 'slip', _slip);
  END IF;
  RETURN _slip;
END $$;
REVOKE ALL ON FUNCTION public.post_ledger_slip(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_ledger_slip(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_ledger_slip(p_slip uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _cust uuid; _l record; _new int; _pname text; _who text := public.my_employee_name();
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 지울 수 있어요'; END IF;
  SELECT customer_id INTO _cust FROM public.ledger_entries WHERE book = 'app' AND source_key LIKE 'app:' || p_slip || ':%' LIMIT 1;
  IF _cust IS NULL THEN RAISE EXCEPTION '이미 지워진 거래예요'; END IF;
  -- 거래 입력으로 뺀 재고는 다시 넣는다
  FOR _l IN SELECT item_code, item_name, quantity, stock_branch FROM public.ledger_entries
             WHERE book = 'app' AND source_key LIKE 'app:' || p_slip || ':%' AND stock_branch IS NOT NULL AND item_code IS NOT NULL LOOP
    UPDATE public.inventory SET quantity = coalesce(quantity, 0) + _l.quantity::int WHERE part_code = _l.item_code AND branch = _l.stock_branch
    RETURNING quantity, part_name INTO _new, _pname;
    IF FOUND THEN
      INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason, adjusted_by)
      VALUES (_l.stock_branch, _l.item_code, coalesce(_pname, _l.item_name), _new - _l.quantity::int, _new, _l.quantity::int, '거래 입력 취소', _who);
    END IF;
  END LOOP;
  DELETE FROM public.finance_payments WHERE origin_type = 'slip' AND origin_id = p_slip;
  DELETE FROM public.ledger_entries WHERE book = 'app' AND source_key LIKE 'app:' || p_slip || ':%';
  PERFORM public._refresh_customer_account(_cust);
END $$;
REVOKE ALL ON FUNCTION public.delete_ledger_slip(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_ledger_slip(uuid) TO authenticated;

-- 13) 수리·부품 판매 때 받은 돈 → 고객 계정 입금 (그 거래가 원장에 올라가 있을 때만)
CREATE OR REPLACE FUNCTION public.record_sale_payment(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _type text := p->>'origin_type';
  _oid uuid := nullif(p->>'origin_id', '')::uuid;
  _amt bigint := coalesce(nullif(p->>'amount', '')::bigint, 0);
  _cust uuid; _date date; _total bigint; _done bigint; _acc uuid; _id uuid;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION '직원만 할 수 있어요'; END IF;
  IF _type NOT IN ('repair', 'part_sale') OR _oid IS NULL THEN RAISE EXCEPTION '어느 거래의 돈인지 몰라요'; END IF;
  IF _amt <= 0 THEN RETURN NULL; END IF;
  SELECT min(customer_id::text)::uuid, min(entry_date),
         coalesce(sum(CASE WHEN kind = 'sale' THEN total_amount ELSE 0 END - discount_amount), 0)
    INTO _cust, _date, _total FROM public.ledger_entries WHERE origin_type = _type AND origin_id = _oid;
  -- 전환일 전 거래나 고객 없는 거래는 원장에 없으니 입금도 적지 않는다
  IF _cust IS NULL THEN RETURN NULL; END IF;
  SELECT coalesce(sum(amount), 0) INTO _done FROM public.finance_payments WHERE origin_type = _type AND origin_id = _oid;
  IF _done + _amt > _total THEN RAISE EXCEPTION '받은 돈(%원)이 거래 금액(%원)보다 많아요', _done + _amt, _total; END IF;
  _acc := public._refresh_customer_account(_cust, true);
  INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, origin_type, origin_id)
  VALUES (_acc, _amt, coalesce(nullif(p->>'paid_date', '')::date, _date), nullif(p->>'method', ''),
          coalesce(nullif(btrim(coalesce(p->>'note', '')), ''), CASE _type WHEN 'repair' THEN '수리 때 받은 돈' ELSE '판매 때 받은 돈' END), auth.uid(), _type, _oid)
  RETURNING id INTO _id;
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public.record_sale_payment(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_sale_payment(jsonb) TO authenticated;

-- 14) 부품 판매: 따로 미수금을 만들지 않는다 (원장 줄은 트리거, 받은 돈은 고객 계정 입금)
CREATE OR REPLACE FUNCTION public.create_part_sale(_sale jsonb, _items jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  _id uuid;
  _branch text := COALESCE(NULLIF(_sale->>'branch',''), '장흥');
  _date date := COALESCE(NULLIF(_sale->>'sale_date','')::date, CURRENT_DATE);
  _customer uuid := NULLIF(_sale->>'customer_id','')::uuid;
  _mode text := COALESCE(NULLIF(_sale->>'payment_mode',''), 'paid');
  _discount bigint := GREATEST(0, COALESCE(NULLIF(_sale->>'discount','')::bigint, 0));
  _subtotal bigint;
  _total bigint;
  _paid bigint;
BEGIN
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION '판매할 부품을 한 개 이상 넣어주세요';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_items) i
             WHERE COALESCE(NULLIF(trim(i->>'part_code'),''), '') = ''
                OR COALESCE((i->>'quantity')::int, 0) <= 0
                OR COALESCE((i->>'unit_price')::bigint, -1) < 0) THEN
    RAISE EXCEPTION '부품번호·수량·단가를 확인해주세요';
  END IF;

  SELECT COALESCE(sum((i->>'quantity')::bigint * (i->>'unit_price')::bigint), 0)
    INTO _subtotal FROM jsonb_array_elements(_items) i;
  IF _discount > _subtotal THEN RAISE EXCEPTION '할인이 합계보다 클 수 없어요'; END IF;
  _total := _subtotal - _discount;

  IF _mode NOT IN ('paid','unpaid','partial') THEN RAISE EXCEPTION '결제 방식이 올바르지 않아요'; END IF;
  IF _mode IN ('unpaid','partial') AND _customer IS NULL THEN
    RAISE EXCEPTION '외상·일부 입금은 등록된 고객을 골라야 해요';
  END IF;
  _paid := CASE _mode WHEN 'paid' THEN _total WHEN 'unpaid' THEN 0
           ELSE GREATEST(0, COALESCE(NULLIF(_sale->>'paid_amount','')::bigint, 0)) END;
  IF _mode = 'partial' AND (_paid <= 0 OR _paid >= _total) THEN
    RAISE EXCEPTION '일부 입금액은 0원보다 크고 합계보다 작아야 해요';
  END IF;

  INSERT INTO public.part_sales (sale_date, branch, customer_id, buyer_name, buyer_phone, subtotal, discount,
                                 total_amount, payment_mode, paid_amount, payment_method, notes, created_by)
  VALUES (_date, _branch, _customer, NULLIF(trim(_sale->>'buyer_name'),''), NULLIF(trim(_sale->>'buyer_phone'),''),
          _subtotal, _discount, _total, _mode, _paid, NULLIF(_sale->>'payment_method',''), NULLIF(_sale->>'notes',''), auth.uid())
  RETURNING id INTO _id;

  INSERT INTO public.part_sale_items (sale_id, branch, part_code, part_name, quantity, unit_price)
  SELECT _id, _branch, trim(i->>'part_code'), COALESCE(i->>'part_name',''), (i->>'quantity')::int, (i->>'unit_price')::bigint
    FROM jsonb_array_elements(_items) i;

  -- 고객이 있으면 원장에 이미 올라갔다 (트리거). 그 자리에서 받은 돈은 고객 계정 입금으로
  IF _customer IS NOT NULL AND _paid > 0 THEN
    PERFORM public.record_sale_payment(jsonb_build_object('origin_type', 'part_sale', 'origin_id', _id, 'amount', _paid,
      'paid_date', _date, 'method', NULLIF(_sale->>'payment_method','')));
  END IF;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.delete_part_sale(_sale_id uuid)
RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  -- 예전 방식으로 만들어진 부품 판매 미수금도 지운다 (새 판매는 받은 돈 기록을 트리거가 같이 지운다)
  DELETE FROM public.finance_payments WHERE finance_id IN
    (SELECT id FROM public.finance_records WHERE source_type = 'parts' AND source_id = _sale_id AND merged_into IS NULL);
  DELETE FROM public.finance_records WHERE source_type = 'parts' AND source_id = _sale_id AND merged_into IS NULL;
  DELETE FROM public.part_sales WHERE id = _sale_id;
  IF NOT FOUND THEN RAISE EXCEPTION '판매 기록을 찾을 수 없거나 삭제 권한이 없어요'; END IF;
END $$;

-- 15) 입금 처리: 손님 계정 하나에 넣는다 (받은 돈 합계·완납은 트리거가 맞춘다)
CREATE OR REPLACE FUNCTION public.record_customer_payment(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _cust uuid := (p->>'customer_id')::uuid;
  _amt bigint := greatest(0, coalesce(nullif(p->>'amount', '')::bigint, 0));
  _disc bigint := greatest(0, coalesce(nullif(p->>'discount', '')::bigint, 0));
  _date date := coalesce(nullif(p->>'paid_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _batch uuid := gen_random_uuid();
  _note text := nullif(left(btrim(coalesce(p->>'note', '')), 200), '');
  _bank text := nullif(left(btrim(coalesce(p->>'bank_account', '')), 100), '');
  _s date := public.ledger_switch_date();
  _open bigint; _left bigint; _pass int; _r record; _take bigint; _done jsonb := '[]'::jsonb;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 입금을 처리할 수 있어요'; END IF;
  IF _amt + _disc <= 0 THEN RAISE EXCEPTION '입금액이나 할인금액을 적어 주세요'; END IF;
  IF _date < _s THEN RAISE EXCEPTION '장부 전환일(%) 전 입금은 천년경영 기록을 따라요. 날짜를 확인해 주세요', _s; END IF;
  PERFORM public._refresh_customer_account(_cust, true);

  SELECT coalesce(sum(amount - paid_amount), 0) INTO _open FROM public.finance_records
   WHERE customer_id = _cust AND record_type = 'receivable' AND NOT is_paid AND merged_into IS NULL AND amount > paid_amount;
  IF _open = 0 THEN RAISE EXCEPTION '이 고객은 받을 미수금이 없어요'; END IF;
  IF _amt + _disc > _open THEN RAISE EXCEPTION '입금+할인(%원)이 남은 미수금(%원)보다 많아요', _amt + _disc, _open; END IF;

  FOR _pass IN 1..2 LOOP
    _left := CASE _pass WHEN 1 THEN _amt ELSE _disc END;
    CONTINUE WHEN _left <= 0;
    FOR _r IN
      SELECT id, amount - paid_amount AS owe FROM public.finance_records
       WHERE customer_id = _cust AND record_type = 'receivable' AND NOT is_paid AND merged_into IS NULL AND amount > paid_amount
       ORDER BY CASE source_type WHEN 'ledger' THEN 0 ELSE 1 END, created_at
       FOR UPDATE
    LOOP
      EXIT WHEN _left <= 0;
      SELECT amount - paid_amount INTO _take FROM public.finance_records WHERE id = _r.id;
      _take := least(_left, _take);
      CONTINUE WHEN _take <= 0;
      INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, is_discount, bank_account, batch_id)
      VALUES (_r.id, _take, _date, CASE _pass WHEN 1 THEN nullif(p->>'method', '') ELSE '할인' END, _note, auth.uid(),
              _pass = 2, CASE _pass WHEN 1 THEN _bank END, _batch);
      _done := _done || jsonb_build_object('finance_id', _r.id, 'amount', _take, 'discount', _pass = 2);
      _left := _left - _take;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('batch_id', _batch, 'allocations', _done, 'remaining', _open - _amt - _disc);
END $$;
REVOKE ALL ON FUNCTION public.record_customer_payment(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_customer_payment(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_customer_payment(p_payment uuid)
RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE _batch uuid; _ids uuid[];
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 지울 수 있어요'; END IF;
  SELECT batch_id INTO _batch FROM public.finance_payments WHERE id = p_payment;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지워진 입금이에요'; END IF;
  SELECT array_agg(id) INTO _ids FROM public.finance_payments WHERE id = p_payment OR (_batch IS NOT NULL AND batch_id = _batch);
  IF EXISTS (SELECT 1 FROM public.bank_deposits d, unnest(_ids) i WHERE d.allocations @> jsonb_build_array(jsonb_build_object('payment_id', i))) THEN
    RAISE EXCEPTION '입금 문자에서 온 입금이에요. 미수금 관리 → 입금 확인에서 되돌려 주세요';
  END IF;
  -- 받은 돈 합계·완납·원장 줄은 트리거가 다시 맞춘다
  DELETE FROM public.finance_payments WHERE id = ANY (_ids);
END $$;

-- 입금 문자 승인·되돌리기: 받은 돈 합계는 트리거가 맞춘다
CREATE OR REPLACE FUNCTION public.approve_bank_deposit(_deposit_id uuid, _allocations jsonb)
RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  _dep public.bank_deposits; _a jsonb; _fid uuid; _amt bigint; _rec public.finance_records; _sum bigint := 0; _pid uuid;
  _done jsonb := '[]'::jsonb; _customer uuid; _paid_date date;
BEGIN
  SELECT * INTO _dep FROM public.bank_deposits WHERE id = _deposit_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '입금 기록을 찾을 수 없어요'; END IF;
  IF _dep.status <> 'pending' THEN RAISE EXCEPTION '이미 처리된 입금이에요'; END IF;
  IF jsonb_typeof(_allocations) <> 'array' OR jsonb_array_length(_allocations) = 0 THEN
    RAISE EXCEPTION '연결할 미수금을 골라주세요';
  END IF;
  _paid_date := (_dep.deposited_at AT TIME ZONE 'Asia/Seoul')::date;
  IF _paid_date < public.ledger_switch_date() THEN
    RAISE EXCEPTION '장부 전환일(%) 전 입금은 천년경영 기록을 따라요. 이 문자는 「무시」로 정리해 주세요', public.ledger_switch_date();
  END IF;

  FOR _a IN SELECT * FROM jsonb_array_elements(_allocations) LOOP
    _fid := (_a->>'finance_id')::uuid;
    _amt := (_a->>'amount')::bigint;
    IF _amt IS NULL OR _amt <= 0 THEN RAISE EXCEPTION '나눠 넣을 금액을 확인해주세요'; END IF;
    SELECT * INTO _rec FROM public.finance_records WHERE id = _fid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '미수금을 찾을 수 없어요'; END IF;
    IF _rec.is_paid OR _amt > (_rec.amount - _rec.paid_amount) THEN
      RAISE EXCEPTION '미수금 잔액보다 많이 넣을 수 없어요 (잔액 %원)', (_rec.amount - _rec.paid_amount);
    END IF;
    _sum := _sum + _amt;
    _customer := COALESCE(_customer, _rec.customer_id);
    INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by)
    VALUES (_fid, _amt, _paid_date, '계좌이체',
            left('입금 문자 매칭 · ' || _dep.bank || ' · 입금자 ' || COALESCE(_dep.depositor_name, '-'), 200), auth.uid())
    RETURNING id INTO _pid;
    _done := _done || jsonb_build_object('finance_id', _fid, 'amount', _amt, 'payment_id', _pid);
  END LOOP;

  IF _sum > _dep.amount THEN RAISE EXCEPTION '입금액보다 많이 나눠 넣을 수 없어요'; END IF;
  UPDATE public.bank_deposits
     SET status = 'approved', customer_id = _customer, allocations = _done,
         unallocated_amount = _dep.amount - _sum, decided_by = auth.uid(), decided_at = now()
   WHERE id = _deposit_id;
END $$;

CREATE OR REPLACE FUNCTION public.revert_bank_deposit(_deposit_id uuid)
RETURNS void LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE _dep public.bank_deposits; _a jsonb;
BEGIN
  SELECT * INTO _dep FROM public.bank_deposits WHERE id = _deposit_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '입금 기록을 찾을 수 없어요'; END IF;
  IF _dep.status = 'approved' THEN
    FOR _a IN SELECT * FROM jsonb_array_elements(_dep.allocations) LOOP
      DELETE FROM public.finance_payments WHERE id = (_a->>'payment_id')::uuid;
    END LOOP;
  END IF;
  UPDATE public.bank_deposits
     SET status = 'pending', customer_id = NULL, allocations = '[]'::jsonb, unallocated_amount = 0, decided_by = NULL, decided_at = NULL
   WHERE id = _deposit_id;
END $$;

-- 예전 「천년경영 미수와 맞추기」: 이제는 전환일 기준으로 저절로 맞는다 (예전 화면이 불러도 안전하게 새로 맞추기만)
CREATE OR REPLACE FUNCTION public.sync_mj_receivables(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 맞출 수 있어요'; END IF;
  RETURN public._refresh_all_customer_accounts();
END $$;

-- 16) 지금 있는 기록을 새 방식으로 옮긴다
--  a) 거래 입력으로 넣은 줄에 출처
UPDATE public.ledger_entries
   SET origin_type = 'slip', origin_id = split_part(source_key, ':', 2)::uuid
 WHERE book = 'app' AND origin_type IS NULL AND source_key ~ '^app:[0-9a-f-]{36}:';
--  b) 전환일 뒤, 판매와 같은 날 같은 손님에게 받은 보상 중고(예전 「중고 인수」로 적은 것)는 그 판매의 대물로 잇는다 (켜기 전 기록만)
UPDATE public.machine_sales_history t
   SET related_machine_id = (SELECT s.machine_id FROM public.machine_sales_history s
                              WHERE s.event_type = 'sale' AND s.to_customer_id = t.from_customer_id AND s.event_date = t.event_date
                              ORDER BY s.created_at LIMIT 1)
 WHERE t.event_type = 'trade_in' AND t.related_machine_id IS NULL AND t.from_customer_id IS NOT NULL
   AND t.event_date >= public.ledger_switch_date()
   AND t.created_at < (SELECT activated_at FROM public.ledger_settings WHERE id = 1)
   AND EXISTS (SELECT 1 FROM public.machine_sales_history s WHERE s.event_type = 'sale' AND s.to_customer_id = t.from_customer_id AND s.event_date = t.event_date);
--  c) 따로 미수금 → 고객 계정으로 합친다 (입금은 계정으로 옮긴다). 옮기기 전 자리는 mj_scratch에 남겨 되돌릴 수 있게
CREATE SCHEMA IF NOT EXISTS mj_scratch;
CREATE TABLE IF NOT EXISTS mj_scratch.ledger67_moves (payment_id uuid, from_finance_id uuid, to_finance_id uuid, moved_at timestamptz NOT NULL DEFAULT now());
DO $$
DECLARE _r record; _acc uuid; _d date; _s date := public.ledger_switch_date();
BEGIN
  FOR _r IN SELECT * FROM public.finance_records
             WHERE record_type = 'receivable' AND source_type <> 'ledger' AND customer_id IS NOT NULL AND merged_into IS NULL
             ORDER BY created_at LOOP
    _acc := public._refresh_customer_account(_r.customer_id, true);
    _d := (_r.created_at AT TIME ZONE 'Asia/Seoul')::date;
    -- 다른 거래와 이어지지 않은 직접 등록(전환일 뒤)만 원장 줄로. 같은 손님·같은 금액으로 수리·부품 미수금이 이미 있으면 겹친 등록으로 본다
    IF _r.source_id IS NULL AND _d >= _s AND coalesce(_r.amount, 0) <> 0
       AND NOT EXISTS (SELECT 1 FROM public.finance_records o
                        WHERE o.customer_id = _r.customer_id AND o.id <> _r.id AND o.source_id IS NOT NULL AND o.amount = _r.amount
                          AND abs(((o.created_at AT TIME ZONE 'Asia/Seoul')::date) - _d) <= 3) THEN
      PERFORM public._ledger_line(_r.customer_id, 'manual', _r.id, 1, _d, 'sale', NULL, coalesce(nullif(btrim(_r.notes), ''), '직접 입력 미수'),
        NULL, NULL, 0, _r.amount, 0, 0, false);
    END IF;
    INSERT INTO mj_scratch.ledger67_moves (payment_id, from_finance_id, to_finance_id) SELECT id, finance_id, _acc FROM public.finance_payments WHERE finance_id = _r.id;
    UPDATE public.finance_payments SET finance_id = _acc WHERE finance_id = _r.id;
    UPDATE public.finance_records
       SET merged_into = _acc, is_paid = true,
           notes = left(concat_ws(' · ', nullif(notes, ''), '거래 원장 잔액으로 합침'), 500)
     WHERE id = _r.id;
  END LOOP;
END $$;
--  c2) 전환일 뒤 수리·부품 판매·기계 판매가 있는 손님은 계정을 먼저 만든다
SELECT count(public._refresh_customer_account(x.customer_id, true)) FROM (
  SELECT m.customer_id FROM public.repairs r JOIN public.machines m ON m.id = r.machine_id
   WHERE r.repair_date >= public.ledger_switch_date() AND m.customer_id IS NOT NULL
  UNION SELECT customer_id FROM public.part_sales WHERE sale_date >= public.ledger_switch_date() AND customer_id IS NOT NULL
  UNION SELECT to_customer_id FROM public.machine_sales_history WHERE event_date >= public.ledger_switch_date() AND to_customer_id IS NOT NULL
  UNION SELECT from_customer_id FROM public.machine_sales_history WHERE event_date >= public.ledger_switch_date() AND from_customer_id IS NOT NULL) x;
--  d) 전환일 뒤 수리·부품 판매 가운데 「다 받음」으로 저장한 것(예전에는 미수금도 입금 기록도 안 남겼다)은 그때 받은 돈을 입금으로 남긴다.
--     미수금을 만든 수리·판매는 그 미수금 입금이 이미 계정으로 옮겨졌으니 더 만들지 않는다 (켜기 전 기록만)
INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, origin_type, origin_id)
SELECT acc.id, r.total_cost, r.repair_date, NULL, '수리 때 받은 돈', 'repair', r.id
  FROM public.repairs r
  JOIN public.machines m ON m.id = r.machine_id
  JOIN public.finance_records acc ON acc.customer_id = m.customer_id AND acc.source_type = 'ledger'
 WHERE r.repair_date >= public.ledger_switch_date() AND NOT coalesce(r.is_free_service, false) AND coalesce(r.total_cost, 0) > 0
   AND r.created_at < (SELECT activated_at FROM public.ledger_settings WHERE id = 1)
   AND NOT EXISTS (SELECT 1 FROM public.finance_records f WHERE f.source_type = 'repair' AND f.source_id = r.id)
   AND NOT EXISTS (SELECT 1 FROM public.finance_payments fp WHERE fp.origin_type = 'repair' AND fp.origin_id = r.id);
INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, origin_type, origin_id)
SELECT acc.id, s.paid_amount, s.sale_date, s.payment_method, '판매 때 받은 돈', 'part_sale', s.id
  FROM public.part_sales s
  JOIN public.finance_records acc ON acc.customer_id = s.customer_id AND acc.source_type = 'ledger'
 WHERE s.sale_date >= public.ledger_switch_date() AND s.customer_id IS NOT NULL AND s.paid_amount > 0
   AND s.created_at < (SELECT activated_at FROM public.ledger_settings WHERE id = 1)
   AND NOT EXISTS (SELECT 1 FROM public.finance_records f WHERE f.source_type = 'parts' AND f.source_id = s.id)
   AND NOT EXISTS (SELECT 1 FROM public.finance_payments fp WHERE fp.origin_type = 'part_sale' AND fp.origin_id = s.id);
--  e) 원장 줄을 만들고 모든 계정을 맞춘다
SELECT public._ledger_rebuild();

-- 17) 트리거 켜기 (옮긴 뒤에 켜서 옮기는 동안 두 번 적지 않게)
CREATE TRIGGER trg_repairs_ledger AFTER INSERT OR UPDATE OR DELETE ON public.repairs FOR EACH ROW EXECUTE FUNCTION public.repairs_ledger_trg();
CREATE TRIGGER trg_repair_parts_ledger AFTER INSERT OR UPDATE OR DELETE ON public.repair_parts FOR EACH ROW EXECUTE FUNCTION public.repair_parts_ledger_trg();
CREATE TRIGGER trg_part_sales_ledger AFTER INSERT OR UPDATE OR DELETE ON public.part_sales FOR EACH ROW EXECUTE FUNCTION public.part_sales_ledger_trg();
CREATE TRIGGER trg_part_sale_items_ledger AFTER INSERT OR UPDATE OR DELETE ON public.part_sale_items FOR EACH ROW EXECUTE FUNCTION public.part_sale_items_ledger_trg();
CREATE TRIGGER trg_machine_history_ledger AFTER INSERT OR UPDATE OR DELETE ON public.machine_sales_history FOR EACH ROW EXECUTE FUNCTION public.machine_history_ledger_trg();
CREATE TRIGGER trg_finance_payments_before BEFORE INSERT ON public.finance_payments FOR EACH ROW EXECUTE FUNCTION public.finance_payments_before_trg();
CREATE TRIGGER trg_finance_payments_after AFTER INSERT OR UPDATE OR DELETE ON public.finance_payments FOR EACH ROW EXECUTE FUNCTION public.finance_payments_after_trg();
CREATE TRIGGER trg_finance_records_into_account AFTER INSERT ON public.finance_records FOR EACH ROW EXECUTE FUNCTION public.finance_records_into_account_trg();
REVOKE ALL ON FUNCTION public.repairs_ledger_trg(), public.repair_parts_ledger_trg(), public.part_sales_ledger_trg(), public.part_sale_items_ledger_trg(),
  public.machine_history_ledger_trg(), public.finance_payments_before_trg(), public.finance_payments_after_trg(), public.finance_records_into_account_trg()
  FROM PUBLIC, anon, authenticated;

-- 0145: 장부 숫자 바로잡기
--  1) 현장 손님 계정·구매자 모르는 판매·나중에 고객 잇기
--  2) 보험수리 → 거래 원장 (청구·입금)
--  3) 보상 중고 돌려줌·환불 방법·입고 대기·반품 부가세·단가 기준·마감 잠금·재고 수리 부품
-- 이미 있는 자료는 하나도 바꾸지 않는다 (지난 줄을 다시 올리거나 채우는 SQL은 보고서에 따로 있다).
-- 화면보다 먼저 넣는다: 새 화면이 새 함수를 부른다. 예전 화면은 이 SQL 뒤에도 그대로 돈다.

-- ───────────────────────── 1. 현장 손님 계정 ─────────────────────────
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS account_kind text;
ALTER TABLE public.customers ADD COLUMN IF NOT EXISTS account_branch text;
ALTER TABLE public.customers DROP CONSTRAINT IF EXISTS customers_account_kind_chk;
ALTER TABLE public.customers ADD CONSTRAINT customers_account_kind_chk
  CHECK (account_kind IS NULL OR (account_kind = 'walkin' AND account_branch IN ('장흥', '강진')));
CREATE UNIQUE INDEX IF NOT EXISTS customers_walkin_uq ON public.customers (account_branch) WHERE account_kind = 'walkin';
COMMENT ON COLUMN public.customers.account_kind IS 'walkin = 고객 없는 판매를 적는 지점별 현장 손님 계정 (앱이 만들고 화면에는 안 보인다)';

-- 고객 목록·검색·고르기 창 어디에도 안 보이게: 읽기부터 막는다 (원장 함수는 SECURITY DEFINER 라 그대로 쓴다)
DROP POLICY IF EXISTS "Walk-in accounts stay hidden" ON public.customers;
CREATE POLICY "Walk-in accounts stay hidden" ON public.customers AS RESTRICTIVE FOR ALL TO authenticated
  USING (account_kind IS DISTINCT FROM 'walkin') WITH CHECK (account_kind IS DISTINCT FROM 'walkin');

CREATE OR REPLACE FUNCTION public._walkin_customer(p_branch text)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  _b text := CASE WHEN p_branch IN ('장흥', '강진') THEN p_branch ELSE '장흥' END;
  _prev text := coalesce(current_setting('app.system_account', true), '');
  _id uuid;
BEGIN
  SELECT id INTO _id FROM public.customers WHERE account_kind = 'walkin' AND account_branch = _b;
  IF _id IS NOT NULL THEN RETURN _id; END IF;
  PERFORM set_config('app.system_account', 'on', true);
  INSERT INTO public.customers (name, phone, account_kind, account_branch) VALUES ('현장 손님 (' || _b || ')', '', 'walkin', _b)
  ON CONFLICT DO NOTHING;
  PERFORM set_config('app.system_account', _prev, true);
  SELECT id INTO _id FROM public.customers WHERE account_kind = 'walkin' AND account_branch = _b;
  RETURN _id;
END $function$;
REVOKE ALL ON FUNCTION public._walkin_customer(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._is_walkin(p_customer uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$ SELECT EXISTS (SELECT 1 FROM public.customers WHERE id = p_customer AND account_kind = 'walkin') $function$;
REVOKE ALL ON FUNCTION public._is_walkin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._is_walkin(uuid) TO authenticated, service_role;

-- 현장 손님 계정은 이름 바꾸기·지우기·미수 함께·합치기가 안 된다
CREATE OR REPLACE FUNCTION public.customers_walkin_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF coalesce(current_setting('app.system_account', true), '') = 'on' THEN RETURN coalesce(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.account_kind = 'walkin' THEN RAISE EXCEPTION '현장 손님 계정은 지우거나 합칠 수 없어요'; END IF;
    RETURN OLD;
  END IF;
  IF NEW.account_kind IS DISTINCT FROM (CASE WHEN TG_OP = 'UPDATE' THEN OLD.account_kind END) THEN
    RAISE EXCEPTION '현장 손님 계정은 앱이 만들어요';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.account_kind = 'walkin'
     AND (NEW.name, NEW.account_branch, NEW.bill_to, NEW.user_id) IS DISTINCT FROM (OLD.name, OLD.account_branch, OLD.bill_to, OLD.user_id) THEN
    RAISE EXCEPTION '현장 손님 계정은 바꿀 수 없어요';
  END IF;
  IF NEW.bill_to IS NOT NULL AND public._is_walkin(NEW.bill_to) THEN RAISE EXCEPTION '현장 손님과는 미수를 함께 할 수 없어요'; END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.customers_walkin_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS aa_customers_walkin_guard ON public.customers;
CREATE TRIGGER aa_customers_walkin_guard BEFORE INSERT OR UPDATE OR DELETE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.customers_walkin_guard();

CREATE OR REPLACE FUNCTION public._merge_customers_core(p_src uuid, p_dst uuid, p_reason text DEFAULT NULL::text)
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
  IF src.account_kind IS NOT NULL OR dst.account_kind IS NOT NULL THEN RAISE EXCEPTION '현장 손님 계정은 합칠 수 없어요'; END IF;
  IF src.user_id IS NOT NULL AND dst.user_id IS NOT NULL THEN RAISE EXCEPTION '두 고객 모두 앱 계정이 연결돼 있어요'; END IF;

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
    ('used_listings','prev_owner_customer_id'),('repairs','bill_customer_id'),
    ('insurance_companies','ledger_customer_id'),('insurance_repairs','billed_insurer'),('insurance_repairs','billed_customer')) AS t(tbl, col)
  LOOP
    IF to_regclass('public.' || r.tbl) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('UPDATE public.%I SET %I = $1 WHERE %I = $2', r.tbl, r.col, r.col) USING p_dst, p_src;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN moved := moved || jsonb_build_object(r.tbl || '.' || r.col, n); END IF;
  END LOOP;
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
CREATE OR REPLACE FUNCTION public._ledger_move(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _from uuid := nullif(p->>'from_customer', '')::uuid;
  _to uuid := nullif(p->>'to_customer', '')::uuid;
  _tag boolean := coalesce((p->>'keep_tag')::boolean, true);
  _state text := coalesce(nullif(p->>'mj_state', ''), 'auto');
  _note text := nullif(left(btrim(coalesce(p->>'note', '')), 200), '');
  _s date := public.ledger_switch_date();
  _move uuid := gen_random_uuid();
  _keys text[]; _name text; _head text; _code text; _n int; _r record; _pay record; _prev uuid; _carry jsonb := '[]'::jsonb;
  _fb bigint; _tb bigint; _mt jsonb := '[]'::jsonb;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 거래를 옮길 수 있어요'; END IF;
  IF _from IS NULL OR _to IS NULL THEN RAISE EXCEPTION '옮길 고객을 골라 주세요'; END IF;
  IF _from = _to THEN RAISE EXCEPTION '지금 고객과 같은 고객이에요. 다른 고객을 골라 주세요'; END IF;
  IF _state NOT IN ('auto', 'done', 'not_done') THEN RAISE EXCEPTION '다시 골라 주세요'; END IF;
  IF public._is_walkin(_from) OR public._is_walkin(_to) THEN RAISE EXCEPTION '현장 손님 판매는 그 판매 화면의 「구매자 고객 연결」로 옮겨 주세요'; END IF;
  SELECT c.name, h.name INTO _name, _head FROM public.customers c LEFT JOIN public.customers h ON h.id = c.bill_to WHERE c.id = _to;
  IF NOT FOUND THEN RAISE EXCEPTION '옮길 고객을 찾지 못했어요'; END IF;
  IF _head IS NOT NULL THEN RAISE EXCEPTION '% 님 거래는 「미수 함께」로 % 님 장부에 적어요. % 님을 골라 주세요', _name, _head, _head; END IF;
  IF jsonb_typeof(p->'keys') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '옮길 거래를 골라 주세요'; END IF;
  SELECT array_agg(DISTINCT x) INTO _keys FROM jsonb_array_elements_text(p->'keys') AS x;
  IF coalesce(cardinality(_keys), 0) = 0 THEN RAISE EXCEPTION '옮길 거래를 골라 주세요'; END IF;
  IF cardinality(_keys) > 1000 THEN RAISE EXCEPTION '한 번에 1,000줄까지 옮길 수 있어요'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
  PERFORM 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) FOR UPDATE;
  SELECT count(*) INTO _n FROM public.ledger_entries WHERE source_key = ANY (_keys) AND customer_id = _from;
  IF _n <> cardinality(_keys) THEN RAISE EXCEPTION '그사이 거래가 바뀌었어요. 화면을 새로 고친 뒤 다시 골라 주세요'; END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) AND book NOT IN ('new', 'app')) THEN
    RAISE EXCEPTION '구천년(2025-10-31까지) 기록은 참고용이라 옮기지 않아요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) AND kind = 'carry') THEN
    RAISE EXCEPTION '전기이월 줄은 옮길 수 없어요. 그 안에 든 거래를 골라 주세요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) AND book = 'new' AND entry_date >= _s) THEN
    RAISE EXCEPTION '장부 전환일(%) 뒤 천년경영 줄은 비교용이라 옮기지 않아요', _s;
  END IF;

  PERFORM public._refresh_customer_account(_from);
  PERFORM public._refresh_customer_account(_to);
  _fb := public._ledger_balance(_from);
  _tb := public._ledger_balance(_to);

  INSERT INTO public.ledger_moves (id, from_customer, to_customer, keep_tag, note, moved_by, moved_by_name)
  VALUES (_move, _from, _to, _tag, _note, auth.uid(), public._actor_name(auth.uid()));

  -- 1) 천년경영 줄: 받는 고객의 천년경영 계정(코드)으로. 계정이 없으면 원래 코드로 둔다
  SELECT l.code INTO _code FROM public.customer_legacy_codes l
   WHERE l.book = 'new' AND l.customer_id = _to
   ORDER BY (SELECT max(e.entry_date) FROM public.ledger_entries e WHERE e.book = 'new' AND e.customer_id = _to AND e.legacy_customer_code = l.code) DESC NULLS LAST, l.code
   LIMIT 1;
  INSERT INTO public.ledger_move_lines (move_id, kind, source_key, entry_date, label, amount, prev_customer_id, prev_ref, prev_code, new_code)
  SELECT _move, 'mj', e.source_key, e.entry_date, left(e.item_name, 80), public._ledger_delta(e.kind, e.total_amount, e.paid_amount, e.discount_amount),
         e.customer_id, e.for_customer_id, e.legacy_customer_code, coalesce(_code, e.legacy_customer_code)
    FROM public.ledger_entries e WHERE e.source_key = ANY (_keys) AND e.book = 'new';
  UPDATE public.ledger_entries e
     SET customer_id = _to, legacy_customer_code = coalesce(_code, e.legacy_customer_code),
         for_customer_id = CASE WHEN _tag THEN nullif(coalesce(e.for_customer_id, _from), _to) END
   WHERE e.source_key = ANY (_keys) AND e.book = 'new';
  FOR _r IN SELECT DISTINCT prev_code AS code FROM public.ledger_move_lines WHERE move_id = _move AND kind = 'mj' LOOP
    _carry := _carry || public._ledger_carry_fix(_move, _from, _r.code, -1, _state);
  END LOOP;
  FOR _r IN SELECT DISTINCT new_code AS code FROM public.ledger_move_lines WHERE move_id = _move AND kind = 'mj' LOOP
    _carry := _carry || public._ledger_carry_fix(_move, _to, _r.code, 1, _state);
  END LOOP;

  -- 2) CSGM 거래: 원장 줄이 아니라 그 거래의 고객을 바꾼다 (원장은 저장 순간 따라온다)
  FOR _r IN
    SELECT e.origin_type, e.origin_id, min(e.entry_date) AS d, min(e.item_name) AS label,
           sum(public._ledger_delta(e.kind, e.total_amount, e.paid_amount, e.discount_amount)) AS amt
      FROM public.ledger_entries e
     WHERE e.book = 'app' AND e.customer_id = _from AND e.origin_type NOT IN ('payment', 'machine')
       AND (e.origin_type, e.origin_id) IN (SELECT k.origin_type, k.origin_id FROM public.ledger_entries k WHERE k.source_key = ANY (_keys) AND k.book = 'app')
     GROUP BY e.origin_type, e.origin_id
  LOOP
    IF _r.origin_type = 'repair' THEN
      SELECT bill_customer_id INTO _prev FROM public.repairs WHERE id = _r.origin_id FOR UPDATE;
    ELSIF _r.origin_type = 'part_sale' THEN
      SELECT customer_id INTO _prev FROM public.part_sales WHERE id = _r.origin_id FOR UPDATE;
    ELSIF _r.origin_type = 'slip' THEN
      SELECT for_customer_id INTO _prev FROM public.ledger_entries WHERE origin_type = 'slip' AND origin_id = _r.origin_id AND customer_id = _from ORDER BY source_key LIMIT 1;
    ELSIF _r.origin_type = 'manual' THEN
      SELECT customer_id INTO _prev FROM public.finance_records WHERE id = _r.origin_id FOR UPDATE;
    ELSE
      RAISE EXCEPTION '이 거래는 여기서 옮길 수 없어요';
    END IF;
    INSERT INTO public.ledger_move_lines (move_id, kind, origin_id, entry_date, label, amount, prev_customer_id, prev_ref)
    VALUES (_move, _r.origin_type, _r.origin_id, _r.d, left(_r.label, 80), _r.amt, _from, _prev);
    IF _r.origin_type = 'repair' THEN
      UPDATE public.repairs SET bill_customer_id = _to WHERE id = _r.origin_id;
      IF NOT EXISTS (SELECT 1 FROM public.ledger_entries WHERE origin_type = 'repair' AND origin_id = _r.origin_id AND customer_id = _to) THEN
        PERFORM public.ledger_post_repair(_r.origin_id, true); -- 받는 고객이 지금 기계 주인이면 청구 고객 칸은 비고 기계 주인을 따라간다
      END IF;
    ELSIF _r.origin_type = 'part_sale' THEN
      UPDATE public.part_sales SET customer_id = _to WHERE id = _r.origin_id;
    ELSIF _r.origin_type = 'slip' THEN
      UPDATE public.ledger_entries SET customer_id = _to, for_customer_id = NULL WHERE origin_type = 'slip' AND origin_id = _r.origin_id AND customer_id = _from;
    ELSE
      UPDATE public.finance_records SET customer_id = _to WHERE id = _r.origin_id;
    END IF;
    -- 그 거래 때 받은 돈도 같이
    FOR _pay IN SELECT fp.id FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id
                 WHERE fp.origin_type = _r.origin_type AND fp.origin_id = _r.origin_id AND f.customer_id = _from LOOP
      PERFORM public._ledger_move_payment(_move, _pay.id, _from, _to);
    END LOOP;
  END LOOP;

  -- 3) 기계 판매: 판매 기록의 고객과 기계 주인을 함께 바꾼다 (반납·보상 중고도 같이)
  _mt := public._machine_trades_move(_move, (SELECT array_agg(DISTINCT origin_id) FROM public.ledger_entries WHERE source_key = ANY (_keys) AND origin_type = 'machine'), _from, _to);

  -- 4) 입금·할인 (같은 입금전표는 함께)
  FOR _r IN SELECT DISTINCT fp.id, fp.batch_id, fp.origin_type, fp.origin_id
              FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id
             WHERE f.customer_id = _from
               AND (fp.id::text IN (SELECT split_part(k, ':', 2) FROM unnest(_keys) AS k WHERE k LIKE 'payment:%')
                 OR fp.batch_id IN (SELECT b.batch_id FROM public.finance_payments b
                                     WHERE b.batch_id IS NOT NULL AND b.id::text IN (SELECT split_part(k, ':', 2) FROM unnest(_keys) AS k WHERE k LIKE 'payment:%')))
  LOOP
    IF _r.origin_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ledger_move_lines l WHERE l.move_id = _move AND l.origin_id = _r.origin_id) THEN
      RAISE EXCEPTION '거래할 때 받은 돈은 그 거래와 같이 옮겨 주세요. 그 거래 줄도 골라 주세요';
    END IF;
    PERFORM public._ledger_move_payment(_move, _r.id, _from, _to);
  END LOOP;

  PERFORM public._refresh_customer_account(_from);
  PERFORM public._refresh_customer_account(_to);
  UPDATE public.ledger_moves m
     SET amount = s.amt, line_count = s.n, first_date = s.d0, last_date = s.d1
    FROM (SELECT coalesce(sum(amount), 0) AS amt, count(*) AS n, min(entry_date) AS d0, max(entry_date) AS d1
            FROM public.ledger_move_lines WHERE move_id = _move AND kind NOT IN ('carry', 'machine_owner')) s
   WHERE m.id = _move;
  RETURN (SELECT jsonb_build_object('move_id', _move, 'amount', m.amount, 'line_count', m.line_count,
            'from', jsonb_build_object('before', _fb, 'after', public._ledger_balance(_from)),
            'to', jsonb_build_object('before', _tb, 'after', public._ledger_balance(_to)),
            'together', _mt, 'carry', _carry, 'ask', EXISTS (SELECT 1 FROM jsonb_array_elements(_carry) c WHERE c->>'how' = 'ask'))
            FROM public.ledger_moves m WHERE m.id = _move);
END $function$;

-- 부품 판매: 고객이 없으면 walkin 표시가 있는 것만 현장 손님 계정에 올린다 (예전 판매는 저절로 올리지 않는다)
ALTER TABLE public.part_sales ADD COLUMN IF NOT EXISTS walkin boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.part_sales.walkin IS '고객 없는 판매를 지점 현장 손님 계정에 적었는지';

CREATE OR REPLACE FUNCTION public.part_sales_walkin_norm()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NEW.customer_id IS NULL THEN RETURN NEW; END IF;
  -- 옮긴 것을 되돌리면 현장 손님 계정 번호가 온다: 고객 칸은 비우고 표시만 남긴다
  IF public._is_walkin(NEW.customer_id) THEN NEW.customer_id := NULL; NEW.walkin := true;
  ELSE NEW.walkin := false; END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.part_sales_walkin_norm() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS aa_part_sales_walkin_norm ON public.part_sales;
CREATE TRIGGER aa_part_sales_walkin_norm BEFORE INSERT OR UPDATE ON public.part_sales
  FOR EACH ROW EXECUTE FUNCTION public.part_sales_walkin_norm();

CREATE OR REPLACE FUNCTION public.ledger_post_part_sale(p_id uuid, p_refresh boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _s date := public.ledger_switch_date();
  _sale public.part_sales; _old uuid[]; _n int := 0; _i record; _c uuid; _cust uuid;
BEGIN
  SELECT array_agg(DISTINCT customer_id) INTO _old FROM public.ledger_entries WHERE origin_type = 'part_sale' AND origin_id = p_id;
  DELETE FROM public.ledger_entries WHERE origin_type = 'part_sale' AND origin_id = p_id;
  SELECT * INTO _sale FROM public.part_sales WHERE id = p_id;
  IF FOUND AND (_sale.customer_id IS NOT NULL OR _sale.walkin) AND _sale.sale_date >= _s THEN
    _cust := coalesce(_sale.customer_id, public._walkin_customer(_sale.branch));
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
END $function$;
CREATE OR REPLACE FUNCTION public.create_part_sale(_sale jsonb, _items jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
  -- 고객 없는 판매도 장부에 남게 그 지점 「현장 손님」 계정에 적는다 (돈은 그 자리에서 다 받은 것만 된다)
  _walkin boolean := _customer IS NULL AND _date >= public.ledger_switch_date();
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
                                 total_amount, payment_mode, paid_amount, payment_method, notes, created_by, walkin)
  VALUES (_date, _branch, _customer, NULLIF(trim(_sale->>'buyer_name'),''), NULLIF(trim(_sale->>'buyer_phone'),''),
          _subtotal, _discount, _total, _mode, _paid, NULLIF(_sale->>'payment_method',''), NULLIF(_sale->>'notes',''), auth.uid(), _walkin)
  RETURNING id INTO _id;
  INSERT INTO public.part_sale_items (sale_id, branch, part_code, part_name, quantity, unit_price)
  SELECT _id, _branch, trim(i->>'part_code'), COALESCE(i->>'part_name',''), (i->>'quantity')::int, (i->>'unit_price')::bigint
    FROM jsonb_array_elements(_items) i;
  IF (_customer IS NOT NULL OR _walkin) AND _paid > 0 THEN
    PERFORM public.record_sale_payment(jsonb_build_object('origin_type', 'part_sale', 'origin_id', _id, 'amount', _paid,
      'paid_date', _date, 'method', NULLIF(_sale->>'payment_method','')));
  END IF;
  RETURN _id;
END $function$;

-- 기계 판매: 구매자를 모르는 판매도 현장 손님 계정에. 그 자리에서 받은 돈은 같은 거래의 입금 줄로 같이 적는다
ALTER TABLE public.machine_sales_history ADD COLUMN IF NOT EXISTS walkin_branch text;
ALTER TABLE public.machine_sales_history ADD COLUMN IF NOT EXISTS onspot_paid bigint;
ALTER TABLE public.machine_sales_history ADD COLUMN IF NOT EXISTS onspot_method text;
ALTER TABLE public.machine_sales_history ADD COLUMN IF NOT EXISTS refund_method text;
ALTER TABLE public.machine_sales_history DROP CONSTRAINT IF EXISTS machine_sales_history_walkin_chk;
ALTER TABLE public.machine_sales_history ADD CONSTRAINT machine_sales_history_walkin_chk
  CHECK ((walkin_branch IS NULL OR walkin_branch IN ('장흥', '강진')) AND (onspot_paid IS NULL OR onspot_paid >= 0));
COMMENT ON COLUMN public.machine_sales_history.walkin_branch IS '구매자를 모르는 판매를 적은 현장 손님 계정의 지점. 비어 있으면 거래 원장에 안 올라간다';
COMMENT ON COLUMN public.machine_sales_history.onspot_paid IS '그 자리에서 다 받은 돈 (판매가 + 같이 판 작업기 − 보상가)';
COMMENT ON COLUMN public.machine_sales_history.refund_method IS '반납 때 환불을 준 방법 (현금·계좌이체·카드 취소)';

CREATE OR REPLACE FUNCTION public.ledger_post_history(p_id uuid, p_refresh boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _s date := public.ledger_switch_date();
  _h record; _old uuid[]; _cust uuid; _label text; _sale bigint; _t bigint; _c uuid; _serial text; _d date;
  _fr uuid; _to uuid;
BEGIN
  SELECT array_agg(DISTINCT customer_id) INTO _old FROM public.ledger_entries WHERE origin_type = 'machine' AND origin_id = p_id;
  DELETE FROM public.ledger_entries WHERE origin_type = 'machine' AND origin_id = p_id;
  SELECT h.id, h.machine_id, h.event_type, h.event_date, h.from_customer_id, h.to_customer_id, h.price, h.deduction, h.related_machine_id, h.sale_history_id, h.created_at, h.notes,
         h.walkin_branch, h.onspot_paid, h.onspot_method, h.refund_method,
         m.model_name, m.manufacturer, m.serial_number
    INTO _h FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id WHERE h.id = p_id;
  -- 먼저 받아 둔 중고를 나중 판매에 이었으면 대물은 판매한 날 빠진다 (받은 날이 장부 전환일 전이어도)
  _d := greatest(_h.event_date, CASE WHEN _h.event_type = 'trade_in' THEN (SELECT s.event_date FROM public.machine_sales_history s WHERE s.id = _h.sale_history_id) END);
  IF _h.id IS NOT NULL AND _d >= _s THEN
    -- 구매자를 모르는 판매는 현장 손님으로 적기로 한 것(walkin_branch)만 그 지점 계정에 올린다
    _fr := _h.from_customer_id; _to := _h.to_customer_id;
    IF _h.walkin_branch IS NOT NULL THEN
      IF _h.event_type IN ('sale', 'trade_in_back') AND _to IS NULL THEN _to := public._walkin_customer(_h.walkin_branch); END IF;
      IF _h.event_type IN ('trade_in', 'return') AND _fr IS NULL THEN _fr := public._walkin_customer(_h.walkin_branch); END IF;
    END IF;
    _label := concat_ws(' ', nullif(_h.manufacturer, ''), _h.model_name);
    _serial := CASE WHEN _h.serial_number LIKE '미확인-%' THEN NULL ELSE _h.serial_number END;
    IF _h.event_type = 'sale' AND _to IS NOT NULL AND (coalesce(_h.price, 0) <> 0 OR coalesce(_h.onspot_paid, 0) > 0)
       AND NOT EXISTS (
         SELECT 1 FROM public.machine_sales_history d
          WHERE d.machine_id = _h.machine_id AND d.event_type = 'sale' AND d.id <> _h.id AND d.to_customer_id = _h.to_customer_id
            AND d.event_date = _h.event_date AND d.price = _h.price AND d.created_at < _h.created_at
            AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history x
                             WHERE x.machine_id = _h.machine_id AND x.event_type = 'return' AND x.created_at > d.created_at AND x.created_at < _h.created_at)) THEN
      _cust := _to;
      IF coalesce(_h.price, 0) <> 0 THEN
        PERFORM public._ledger_line(_cust, 'machine', p_id, 1, _h.event_date, 'sale', NULL, '기계 판매 · ' || _label, _serial, 1, _h.price, _h.price, 0, 0, false);
      END IF;
      IF coalesce(_h.onspot_paid, 0) > 0 THEN
        PERFORM public._ledger_line(_cust, 'machine', p_id, 2, _h.event_date, 'payment', NULL,
          '입금' || coalesce('(' || nullif(_h.onspot_method, '') || ')', '') || ' · 그 자리에서 받은 돈', NULL, NULL, 0, 0, _h.onspot_paid, 0, false);
      END IF;
    ELSIF _h.event_type = 'trade_in' AND _h.related_machine_id IS NOT NULL AND _fr IS NOT NULL AND coalesce(_h.price, 0) > 0 THEN
      _cust := _fr;
      PERFORM public._ledger_line(_cust, 'machine', p_id, 1, _d, 'payment', NULL,
        '보상 중고 (대물) · ' || CASE WHEN _h.machine_id = _h.related_machine_id THEN coalesce(nullif(btrim(_h.notes), ''), _label) ELSE _label END,
        CASE WHEN _h.machine_id = _h.related_machine_id THEN NULL ELSE _serial END, NULL, 0, 0, _h.price, 0, false);
    ELSIF _h.event_type = 'trade_in_back' AND _to IS NOT NULL THEN
      SELECT t.price INTO _t FROM public.machine_sales_history t
       WHERE t.machine_id = _h.machine_id AND t.event_type = 'trade_in' AND t.related_machine_id IS NOT DISTINCT FROM _h.related_machine_id AND t.created_at < _h.created_at
       ORDER BY t.created_at DESC LIMIT 1;
      IF coalesce(_t, 0) > 0 THEN
        _cust := _to;
        -- 대물(받은 것)을 되돌리는 줄이다. 매출로 적으면 반납했는데도 매출·부가세가 남는다
        PERFORM public._ledger_line(_cust, 'machine', p_id, 1, _h.event_date, 'payment', NULL, '보상 중고 돌려줌 (대물) · ' || _label, _serial, NULL, 0, 0, -_t, 0, false);
      END IF;
    ELSIF _h.event_type = 'return' AND _fr IS NOT NULL THEN
      _cust := _fr;
      SELECT s.price INTO _sale FROM public.machine_sales_history s
       WHERE s.machine_id = _h.machine_id AND s.event_type = 'sale' AND s.to_customer_id IS NOT DISTINCT FROM _h.from_customer_id AND s.created_at < _h.created_at
       ORDER BY s.created_at DESC LIMIT 1;
      IF coalesce(_sale, 0) <> 0 THEN
        PERFORM public._ledger_line(_cust, 'machine', p_id, 1, _h.event_date, 'sale', NULL, '매출 취소(반납) · ' || _label, _serial, -1, _sale, -_sale, 0, 0, false);
      END IF;
      IF coalesce(_h.deduction, 0) > 0 THEN
        PERFORM public._ledger_line(_cust, 'machine', p_id, 2, _h.event_date, 'sale', NULL, '반납 공제 (사용료·수리비)', NULL, NULL, 0, _h.deduction, 0, 0, false);
      END IF;
      IF coalesce(_h.price, 0) > 0 THEN
        PERFORM public._ledger_line(_cust, 'machine', p_id, 3, _h.event_date, 'sale', NULL,
          CASE WHEN nullif(_h.refund_method, '') IS NULL THEN '환불 지급 (반납)' ELSE '환불 지급(' || _h.refund_method || ') · 반납' END, NULL, NULL, 0, _h.price, 0, 0, false);
      END IF;
    END IF;
  END IF;
  IF p_refresh THEN
    FOREACH _c IN ARRAY coalesce(_old, '{}'::uuid[]) || CASE WHEN _cust IS NULL THEN '{}'::uuid[] ELSE ARRAY[_cust] END LOOP
      PERFORM public._refresh_customer_account(_c);
    END LOOP;
  END IF;
END $function$;
CREATE OR REPLACE FUNCTION public.machine_history_close_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF public._is_closed_date(NEW.event_date) THEN PERFORM public._close_refuse(NEW.event_date, '기계 판매·인수·반납 기록은'); END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF public._is_closed_date(OLD.event_date) THEN PERFORM public._close_refuse(OLD.event_date, '기계 판매·인수·반납 기록은'); END IF;
    RETURN OLD;
  END IF;
  IF (public._is_closed_date(OLD.event_date) OR public._is_closed_date(NEW.event_date))
     AND ((NEW.event_type, NEW.event_date, NEW.price, NEW.deduction, NEW.walkin_branch, NEW.onspot_paid, NEW.onspot_method, NEW.refund_method)
            IS DISTINCT FROM (OLD.event_type, OLD.event_date, OLD.price, OLD.deduction, OLD.walkin_branch, OLD.onspot_paid, OLD.onspot_method, OLD.refund_method)
          OR (NOT public._close_merging()
              AND (NEW.machine_id, NEW.from_customer_id, NEW.to_customer_id, NEW.related_machine_id)
                  IS DISTINCT FROM (OLD.machine_id, OLD.from_customer_id, OLD.to_customer_id, OLD.related_machine_id))) THEN
    PERFORM public._close_refuse(CASE WHEN public._is_closed_date(OLD.event_date) THEN OLD.event_date ELSE NEW.event_date END,
                                 '기계 판매의 날짜·금액·고객은');
  END IF;
  RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public._machine_trades_move(p_move uuid, p_ids uuid[], p_from uuid, p_to uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _chain uuid[]; _r record; _m record; _amt bigint; _units jsonb; _more jsonb; _w boolean := public._is_walkin(p_from); _own text;
BEGIN
  IF p_ids IS NULL THEN RETURN '[]'::jsonb; END IF;
  _chain := public._machine_trade_chain(p_ids, true);
  SELECT coalesce(jsonb_agg(public._machine_trade_label(h.id) ORDER BY h.created_at), '[]'::jsonb) INTO _more
    FROM public.machine_sales_history h WHERE h.id = ANY (_chain) AND h.id <> ALL (p_ids)
     AND (public._bill_customer(h.from_customer_id) = p_from OR public._bill_customer(h.to_customer_id) = p_from);
  -- 판매가 먼저, 반납이 나중: 반납 줄은 그 고객에게 판 기록을 찾아 매출 취소 금액을 적는다
  FOR _r IN SELECT h.*, CASE WHEN h.event_type IN ('sale', 'trade_in_back', 'customer_link') THEN h.to_customer_id ELSE h.from_customer_id END AS who
              FROM public.machine_sales_history h WHERE h.id = ANY (_chain) ORDER BY h.created_at, (h.event_type <> 'sale'), h.id FOR UPDATE LOOP
    -- 현장 손님 계정에서 옮길 때는 고객 칸이 비어 있는 줄이 그 계정의 줄이다
    CONTINUE WHEN CASE WHEN _w THEN _r.who IS NOT NULL OR _r.event_type = 'customer_link' ELSE _r.who IS NULL OR public._bill_customer(_r.who) <> p_from END;
    _own := NULL;
    IF _w AND _r.event_type = 'trade_in' THEN
      SELECT jsonb_build_object('name', u.prev_owner_name, 'phone', u.prev_owner_phone)::text INTO _own FROM public.used_listings u WHERE u.machine_id = _r.machine_id AND u.prev_owner_customer_id IS NULL;
    END IF;
    SELECT coalesce(sum(public._ledger_delta(kind, total_amount, paid_amount, discount_amount)), 0) INTO _amt
      FROM public.ledger_entries WHERE origin_type = 'machine' AND origin_id = _r.id AND customer_id = p_from;
    INSERT INTO public.ledger_move_lines (move_id, kind, origin_id, entry_date, label, amount, prev_customer_id, prev_ref, prev_code)
    VALUES (p_move, 'machine', _r.id, _r.event_date, public._machine_trade_label(_r.id), _amt, p_from, _r.who, _own);
    UPDATE public.machine_sales_history
       SET from_customer_id = CASE WHEN from_customer_id = _r.who OR (_w AND event_type IN ('trade_in', 'return')) THEN p_to ELSE from_customer_id END,
           to_customer_id = CASE WHEN to_customer_id = _r.who OR (_w AND event_type IN ('sale', 'trade_in_back')) THEN p_to ELSE to_customer_id END
     WHERE id = _r.id;
    IF _r.event_type = 'trade_in' THEN
      UPDATE public.used_listings u SET prev_owner_customer_id = c.id, prev_owner_name = c.name, prev_owner_phone = c.phone
        FROM public.customers c WHERE u.machine_id = _r.machine_id AND (u.prev_owner_customer_id = _r.who OR _own IS NOT NULL) AND c.id = p_to;
    END IF;
  END LOOP;
  _units := public._machine_mounts((SELECT array_agg(machine_id) FROM public.machine_sales_history WHERE id = ANY (_chain)));
  FOR _m IN SELECT m.id, m.customer_id FROM public.machines m
             WHERE m.id IN (SELECT machine_id FROM public.machine_sales_history WHERE id = ANY (_chain)) AND m.status = '판매완료'
               AND CASE WHEN _w THEN m.customer_id IS NULL ELSE m.customer_id IS NOT NULL AND public._bill_customer(m.customer_id) = p_from END
               AND (SELECT l.id FROM public.machine_sales_history l WHERE l.machine_id = m.id ORDER BY l.event_date DESC, l.created_at DESC LIMIT 1) = ANY (_chain)
             FOR UPDATE OF m LOOP
    INSERT INTO public.ledger_move_lines (move_id, kind, origin_id, amount, prev_customer_id, prev_ref) VALUES (p_move, 'machine_owner', _m.id, 0, p_from, _m.customer_id);
    UPDATE public.machines SET customer_id = p_to WHERE id = _m.id;
  END LOOP;
  PERFORM public._machine_remount(_units);
  RETURN _more;
END $function$;

-- 구매자를 모르는 판매 하나(같이 판 작업기·보상 중고까지)를 현장 손님 계정에. 받은 돈 = 판매가 + 작업기 − 보상가
CREATE OR REPLACE FUNCTION public._machine_sale_net(p_sale uuid)
 RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT coalesce(h.price, 0)
       + coalesce((SELECT sum(u.price) FROM public.machine_sales_history u
                    WHERE u.related_machine_id = h.machine_id AND u.machine_id <> h.machine_id AND u.event_type = 'sale' AND u.created_at = h.created_at), 0)
       - coalesce((SELECT sum(t.price) FROM public.machine_sales_history t
                    WHERE t.event_type = 'trade_in' AND t.related_machine_id = h.machine_id AND t.from_customer_id IS NOT DISTINCT FROM h.to_customer_id
                      AND CASE WHEN t.sale_history_id IS NOT NULL THEN t.sale_history_id = h.id ELSE t.created_at = h.created_at END), 0)
    FROM public.machine_sales_history h WHERE h.id = p_sale
$function$;
REVOKE ALL ON FUNCTION public._machine_sale_net(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._machine_sale_walkin(p_sale uuid, p_branch text, p_method text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE _h public.machine_sales_history; _net bigint;
BEGIN
  SELECT * INTO _h FROM public.machine_sales_history WHERE id = p_sale FOR UPDATE;
  IF NOT FOUND OR _h.event_type <> 'sale' THEN RAISE EXCEPTION '판매 기록을 찾지 못했어요'; END IF;
  IF _h.to_customer_id IS NOT NULL THEN RAISE EXCEPTION '구매자가 이미 있는 판매예요'; END IF;
  IF p_branch IS NOT NULL AND p_branch NOT IN ('장흥', '강진') THEN RAISE EXCEPTION '지점을 골라 주세요'; END IF;
  _net := public._machine_sale_net(p_sale);
  IF p_branch IS NOT NULL AND _net < 0 THEN RAISE EXCEPTION '보상가가 판매가보다 커서 돌려줄 돈이 생겨요. 구매자를 고객으로 등록하고 팔아 주세요'; END IF;
  UPDATE public.machine_sales_history SET walkin_branch = p_branch,
         onspot_paid = CASE WHEN p_branch IS NOT NULL THEN _net END, onspot_method = CASE WHEN p_branch IS NOT NULL THEN nullif(btrim(coalesce(p_method, '')), '') END
   WHERE id = p_sale;
  UPDATE public.machine_sales_history r SET walkin_branch = p_branch
   WHERE r.related_machine_id = _h.machine_id AND r.machine_id <> _h.machine_id
     AND ((r.event_type = 'sale' AND r.created_at = _h.created_at AND r.to_customer_id IS NULL)
       OR (r.event_type = 'trade_in' AND r.from_customer_id IS NULL AND CASE WHEN r.sale_history_id IS NOT NULL THEN r.sale_history_id = _h.id ELSE r.created_at = _h.created_at END));
END $function$;
REVOKE ALL ON FUNCTION public._machine_sale_walkin(uuid, text, text) FROM PUBLIC, anon, authenticated;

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
  _w jsonb := CASE WHEN jsonb_typeof(p->'walkin') = 'object' THEN p->'walkin' END;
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
    IF _tmode = 'taken' THEN
      -- 먼저 받아 둔 중고(중고 인수·중고 입고): 새로 들이지 않고 이 판매에 잇기만 한다
      IF _buyer IS NULL THEN RAISE EXCEPTION '받아 둔 중고를 이으려면 구매자를 고객으로 골라 주세요'; END IF;
      _tid := public._trade_in_link(nullif(_t->>'trade_in_id', '')::uuid, nullif(_t->>'machine_id', '')::uuid, _hid, _tprice);
    ELSIF _tmode = 'existing' THEN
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
    IF _tmode <> 'taken' THEN
      INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, related_machine_id, prev_state)
      VALUES (_tid, 'trade_in', _date, _buyer, NULL, _tprice, '보상 중고 (' || coalesce(_m.model_name, '') || ' 판매)', _mid, _tprev);
    END IF;
  END IF;

  -- 구매자를 모르는 판매: 화면이 받은 돈을 확인해 보냈으면 그 지점 현장 손님 계정에 적는다 (예전 화면은 안 보내니 전처럼 장부 밖)
  IF _w IS NOT NULL AND _bmode = 'unknown' AND _date >= public.ledger_switch_date() THEN
    IF nullif(_w->>'branch', '') IS NULL THEN RAISE EXCEPTION '어느 지점에서 팔았는지 골라 주세요'; END IF;
    PERFORM public._machine_sale_walkin(_hid, _w->>'branch', _w->>'method');
  END IF;

  RETURN jsonb_build_object('buyer_customer_id', _buyer, 'prev_owner_customer_id', _poid, 'trade_in_machine_id', _tid,
                            'sale_history_id', _hid, 'attachments', _sold);
END $function$;
CREATE OR REPLACE FUNCTION public.cancel_machine_sale(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  _hs_id uuid; _hs_at timestamptz;
  _ul public.used_listings;
  _ubk uuid[] := '{}';
  _ukp uuid[] := '{}';
  _rmethod text := nullif(btrim(coalesce(p->>'refund_method', '')), '');
  _wb text; _net bigint;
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
  IF _rmethod IS NOT NULL AND _rmethod NOT IN ('현금', '계좌이체', '카드 취소') THEN RAISE EXCEPTION '환불 방법을 다시 골라 주세요'; END IF;
  _sale_date := coalesce(_m.sale_date,
    (SELECT max(event_date) FROM public.machine_sales_history WHERE machine_id = _mid AND event_type = 'sale'));
  IF _sale_date IS NOT NULL AND _date < _sale_date THEN RAISE EXCEPTION '반납일이 판매일(%)보다 빨라요', _sale_date; END IF;
  SELECT id, created_at INTO _hs_id, _hs_at FROM public.machine_sales_history WHERE machine_id = _mid AND event_type = 'sale' ORDER BY created_at DESC LIMIT 1;
  SELECT walkin_branch INTO _wb FROM public.machine_sales_history WHERE id = _hs_id AND to_customer_id IS NULL;

  SELECT * INTO _l FROM public.used_listings WHERE machine_id = _mid;

  UPDATE public.machines SET status = '재고중', customer_id = NULL, sale_price = NULL, sale_date = NULL WHERE id = _mid;

  IF _l.id IS NOT NULL THEN
    UPDATE public.used_listings
       SET status = 'preparing', publish_market = false, listed_at = NULL, sold_at = NULL,
           prev_owner_customer_id = _l.prev_owner_customer_id, prev_owner_name = _l.prev_owner_name, prev_owner_phone = _l.prev_owner_phone,
           fuel_card_status = CASE WHEN _fuel_moved THEN 'pending' ELSE _l.fuel_card_status END
     WHERE machine_id = _mid;
  ELSIF _m.machine_type = '중고기계' THEN
    UPDATE public.used_listings
       SET prev_owner_customer_id = NULL, prev_owner_name = NULL, prev_owner_phone = NULL,
           fuel_card_status = CASE WHEN _fuel_moved THEN 'pending' ELSE 'na' END
     WHERE machine_id = _mid;
  END IF;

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
      INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, related_machine_id, walkin_branch)
      VALUES (_h.machine_id, 'return', _date, _m.customer_id, NULL, 0, '같이 반납 (' || coalesce(_m.model_name, '') || ')', _mid, _wb);
      _ubk := _ubk || _h.machine_id;
      _tnotes := concat_ws(' / ', nullif(_tnotes, ''), '작업기 ' || _h.model_name || ' 같이 반납');
    END LOOP;
  END IF;

  FOR _h IN
    SELECT h.id, h.machine_id, h.prev_state, m.model_name, m.status
      FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id
     WHERE h.event_type = 'trade_in' AND h.related_machine_id = _mid AND CASE WHEN h.sale_history_id IS NOT NULL THEN h.sale_history_id = _hs_id ELSE _sale_date IS NULL OR h.event_date >= _sale_date END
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
      UPDATE public.machines
         SET status = '판매완료', machine_type = '타사기계', customer_id = _m.customer_id, sale_price = NULL, sale_date = NULL, purchase_price = NULL,
             notes = concat_ws(' / ', nullif(_tm.notes, ''), '보상 중고였다가 판매 취소로 돌려줌')
       WHERE id = _tm.id;
      DELETE FROM public.used_listings WHERE machine_id = _tm.id;
    ELSE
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
    INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, related_machine_id, walkin_branch)
    VALUES (_tm.id, 'trade_in_back', _date, NULL, _m.customer_id, NULL, '판매 취소로 손님에게 돌려줌 (' || coalesce(_m.model_name, '') || ' 반납)', _mid, _wb);
    _back := _back || _tm.id;
    _tnotes := concat_ws(' / ', nullif(_tnotes, ''), '보상 중고 ' || _tm.model_name || ' 돌려줌');
  END LOOP;

  -- 현장 손님 계정에는 외상이 없다: 돌려준 돈 + 공제가 받은 돈과 딱 맞아야 0원으로 끝난다
  IF _wb IS NOT NULL THEN
    SELECT coalesce((SELECT h.price FROM public.machine_sales_history h WHERE h.id = _hs_id), 0) - _deduct
         + coalesce((SELECT sum(u.price) FROM public.machine_sales_history u WHERE u.event_type = 'sale' AND u.related_machine_id = _mid AND u.machine_id = ANY (_ubk) AND u.created_at >= _hs_at), 0)
         - coalesce((SELECT sum(t.price) FROM public.machine_sales_history t WHERE t.event_type = 'trade_in' AND t.related_machine_id = _mid AND t.machine_id = ANY (_back) AND t.created_at >= _hs_at), 0) INTO _net;
    IF _net < 0 THEN RAISE EXCEPTION '공제액이 받은 돈보다 커요. 공제액을 줄여 주세요'; END IF;
    IF _refund <> _net THEN RAISE EXCEPTION '구매자를 모르는 판매는 환불액이 %원이어야 장부가 맞아요. 덜 돌려주면 그 차이를 공제액에 적어 주세요', to_char(_net, 'FM999,999,999,990'); END IF;
  END IF;

  INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, walkin_branch, refund_method, price, deduction, notes)
  VALUES (_mid, 'return', _date, _m.customer_id, NULL, _wb, CASE WHEN _refund > 0 THEN _rmethod END, _refund, nullif(_deduct, 0),
          concat_ws(' / ', _reason, CASE WHEN _deduct > 0 THEN '공제 ' || to_char(_deduct, 'FM999,999,999,990') || '원' END, nullif(_tnotes, '')));

  RETURN jsonb_build_object('machine_id', _mid, 'trade_ins_back', to_jsonb(_back), 'trade_ins_kept', to_jsonb(_kept),
                            'attachments_back', to_jsonb(_ubk), 'attachments_kept', to_jsonb(_ukp));
END $function$;

-- 나중에 산 사람을 알게 됐을 때(고객 잇기), 끝내 모를 때(현장 손님으로), 잘못 눌렀을 때(장부에서 빼기)를 한 함수로
--  p: { kind: 'machine' | 'part_sale', id: 판매 기록 id, machine_id?, to: 'customer' | 'walkin' | 'none', customer_id?, branch?, method?, paid?, note?, dry? }
CREATE OR REPLACE FUNCTION public.assign_sale_buyer(p jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  _kind text := p->>'kind'; _to text := coalesce(nullif(p->>'to', ''), 'customer');
  _cust uuid := nullif(p->>'customer_id', '')::uuid; _branch text := nullif(p->>'branch', '');
  _method text := nullif(btrim(coalesce(p->>'method', '')), ''); _paid boolean := (p->>'paid')::boolean;
  _s date := public.ledger_switch_date();
  _h public.machine_sales_history; _m public.machines; _ps public.part_sales; _name text; _hb bigint; _ha bigint; _acct uuid;
  _from uuid; _move uuid; _amt bigint; _res jsonb; _pay record; _date date; _posted boolean;
BEGIN
  IF _kind = 'machine' THEN
    IF NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 등록·수정 권한이 있어야 구매자를 이을 수 있어요'; END IF;
  ELSIF _kind = 'part_sale' THEN
    IF NOT (public._can_manage_receivables() OR public.has_permission(auth.uid(), 'manage_part_sales')) THEN RAISE EXCEPTION '부품 판매 등록 권한이 있어야 구매자를 이을 수 있어요'; END IF;
  ELSE RAISE EXCEPTION '판매 종류가 잘못됐어요'; END IF;
  IF _to NOT IN ('customer', 'walkin', 'none') THEN RAISE EXCEPTION '어디에 적을지 골라 주세요'; END IF;
  IF _to = 'customer' THEN
    SELECT name INTO _name FROM public.customers WHERE id = _cust AND account_kind IS NULL;
    IF _name IS NULL THEN RAISE EXCEPTION '구매자를 고객에서 골라 주세요'; END IF;
    _acct := public._bill_customer(_cust);
  END IF;
  IF _to = 'none' AND NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 장부에서 뺄 수 있어요'; END IF;

  BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
    IF _acct IS NOT NULL THEN PERFORM public._refresh_customer_account(_acct); _hb := public._ledger_balance(_acct); END IF;

    IF _kind = 'machine' THEN
      IF nullif(p->>'id', '') IS NOT NULL THEN
        SELECT * INTO _h FROM public.machine_sales_history WHERE id = (p->>'id')::uuid FOR UPDATE;
      ELSE
        SELECT * INTO _h FROM public.machine_sales_history WHERE machine_id = nullif(p->>'machine_id', '')::uuid AND event_type = 'sale' ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
      END IF;
      IF _h.id IS NULL THEN
        -- 판매 기록이 없는 기계(앱 이전 판매): 예전처럼 기계 주인만 적는다
        IF _to <> 'customer' THEN RAISE EXCEPTION '판매 기록이 없는 기계예요'; END IF;
        SELECT * INTO _m FROM public.machines WHERE id = nullif(p->>'machine_id', '')::uuid FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION '기계를 찾지 못했어요'; END IF;
        IF _m.customer_id IS NOT NULL THEN RAISE EXCEPTION '이미 고객이 이어진 기계예요'; END IF;
        UPDATE public.machines SET customer_id = _cust WHERE id = _m.id;
        INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, to_customer_id, notes)
        VALUES (_m.id, 'customer_link', (now() AT TIME ZONE 'Asia/Seoul')::date, _cust, coalesce(nullif(btrim(coalesce(p->>'note', '')), ''), '구매자를 고객으로 연결'));
        _res := jsonb_build_object('posted', false, 'why', 'no_sale_row');
      ELSE
        IF _h.event_type <> 'sale' THEN RAISE EXCEPTION '판매 기록이 아니에요'; END IF;
        IF _h.to_customer_id IS NOT NULL THEN RAISE EXCEPTION '이미 고객이 이어진 판매예요. 다른 분이면 「다른 고객으로 옮기기」를 눌러 주세요'; END IF;
        IF EXISTS (SELECT 1 FROM public.machine_sales_history r WHERE r.machine_id = _h.machine_id AND r.event_type = 'return' AND r.created_at > _h.created_at
                    AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history s WHERE s.machine_id = _h.machine_id AND s.event_type = 'sale' AND s.created_at > _h.created_at AND s.created_at < r.created_at)) THEN
          RAISE EXCEPTION '이미 반납된 판매예요';
        END IF;
        IF _to = 'walkin' THEN
          IF _h.walkin_branch IS NOT NULL THEN RAISE EXCEPTION '이미 현장 손님 장부에 적혀 있어요'; END IF;
          IF _h.event_date < _s THEN RAISE EXCEPTION '장부 전환일(%) 전 판매는 천년경영 기록이라 여기에 안 적어요', _s; END IF;
          IF _branch IS NULL THEN RAISE EXCEPTION '지점을 골라 주세요'; END IF;
          PERFORM public._machine_sale_walkin(_h.id, _branch, _method);
        ELSIF _to = 'none' THEN
          IF _h.walkin_branch IS NULL THEN RAISE EXCEPTION '장부에 적히지 않은 판매예요'; END IF;
          PERFORM public._machine_sale_walkin(_h.id, NULL, NULL);
        ELSE
          _from := public._walkin_customer(coalesce(_h.walkin_branch, _branch, '장흥'));
          _move := gen_random_uuid();
          IF _h.walkin_branch IS NOT NULL THEN
            IF _paid IS FALSE THEN RAISE EXCEPTION '그 자리에서 다 받은 돈으로 적혀 있어요. 외상이었으면 먼저 「장부에서 빼기」를 한 뒤 다시 이어 주세요'; END IF;
          ELSE
            UPDATE public.machine_sales_history SET onspot_paid = CASE WHEN _paid THEN greatest(0, public._machine_sale_net(_h.id)) END, onspot_method = CASE WHEN _paid THEN _method END
             WHERE id = _h.id AND (_paid OR onspot_paid IS NOT NULL);
          END IF;
          INSERT INTO public.ledger_moves (id, from_customer, to_customer, keep_tag, note, moved_by, moved_by_name)
          VALUES (_move, _from, _cust, false, coalesce(nullif(left(btrim(coalesce(p->>'note', '')), 200), ''), '구매자를 고객으로 이음'), auth.uid(), public._actor_name(auth.uid()));
          PERFORM public._machine_trades_move(_move, ARRAY[_h.id], _from, _cust);
          PERFORM public._refresh_customer_account(_from);
          UPDATE public.ledger_moves m SET amount = s.amt, line_count = s.n, first_date = s.d0, last_date = s.d1
            FROM (SELECT coalesce(sum(amount), 0) AS amt, count(*) AS n, min(entry_date) AS d0, max(entry_date) AS d1
                    FROM public.ledger_move_lines WHERE move_id = _move AND kind = 'machine') s WHERE m.id = _move;
        END IF;
        SELECT coalesce(sum(public._ledger_delta(kind, total_amount, paid_amount, discount_amount)), 0), count(*) > 0 INTO _amt, _posted
          FROM public.ledger_entries WHERE origin_type = 'machine' AND origin_id = _h.id;
        _res := jsonb_build_object('move_id', _move, 'posted', _posted, 'why', CASE WHEN NOT _posted AND _h.event_date < _s THEN 'before_switch' END, 'amount', _h.price, 'left', _amt);
      END IF;
    ELSE
      SELECT * INTO _ps FROM public.part_sales WHERE id = nullif(p->>'id', '')::uuid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '부품 판매를 찾지 못했어요'; END IF;
      IF _ps.customer_id IS NOT NULL THEN RAISE EXCEPTION '이미 고객이 이어진 판매예요. 다른 분이면 거래 원장에서 옮겨 주세요'; END IF;
      IF _to = 'walkin' THEN
        IF _ps.walkin THEN RAISE EXCEPTION '이미 현장 손님 장부에 적혀 있어요'; END IF;
        IF _ps.sale_date < _s THEN RAISE EXCEPTION '장부 전환일(%) 전 판매는 천년경영 기록이라 여기에 안 적어요', _s; END IF;
        UPDATE public.part_sales SET walkin = true, payment_method = coalesce(payment_method, _method) WHERE id = _ps.id;
        PERFORM public.record_sale_payment(jsonb_build_object('origin_type', 'part_sale', 'origin_id', _ps.id, 'amount', _ps.total_amount,
          'paid_date', _ps.sale_date, 'method', coalesce(_ps.payment_method, _method)));
      ELSIF _to = 'none' THEN
        IF NOT _ps.walkin THEN RAISE EXCEPTION '장부에 적히지 않은 판매예요'; END IF;
        DELETE FROM public.finance_payments WHERE origin_type = 'part_sale' AND origin_id = _ps.id;
        UPDATE public.part_sales SET walkin = false WHERE id = _ps.id;
      ELSIF _ps.walkin THEN
        IF _paid IS FALSE THEN RAISE EXCEPTION '그 자리에서 다 받은 돈으로 적혀 있어요. 외상이었으면 먼저 「장부에서 빼기」를 한 뒤 다시 이어 주세요'; END IF;
        _from := public._walkin_customer(_ps.branch);
        _move := gen_random_uuid();
        SELECT coalesce(sum(public._ledger_delta(kind, total_amount, paid_amount, discount_amount)), 0), min(entry_date) INTO _amt, _date
          FROM public.ledger_entries WHERE origin_type = 'part_sale' AND origin_id = _ps.id;
        INSERT INTO public.ledger_moves (id, from_customer, to_customer, keep_tag, note, moved_by, moved_by_name)
        VALUES (_move, _from, _acct, false, coalesce(nullif(left(btrim(coalesce(p->>'note', '')), 200), ''), '구매자를 고객으로 이음'), auth.uid(), public._actor_name(auth.uid()));
        INSERT INTO public.ledger_move_lines (move_id, kind, origin_id, entry_date, label, amount, prev_customer_id, prev_ref)
        VALUES (_move, 'part_sale', _ps.id, coalesce(_date, _ps.sale_date), '부품 판매', _amt, _from, NULL);
        UPDATE public.part_sales SET customer_id = _cust WHERE id = _ps.id;
        FOR _pay IN SELECT fp.id FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id
                     WHERE fp.origin_type = 'part_sale' AND fp.origin_id = _ps.id AND f.customer_id = _from LOOP
          PERFORM public._ledger_move_payment(_move, _pay.id, _from, _acct);
        END LOOP;
        PERFORM public._refresh_customer_account(_from);
        UPDATE public.ledger_moves m SET amount = s.amt, line_count = s.n, first_date = s.d0, last_date = s.d1
          FROM (SELECT coalesce(sum(amount), 0) AS amt, count(*) AS n, min(entry_date) AS d0, max(entry_date) AS d1
                  FROM public.ledger_move_lines WHERE move_id = _move) s WHERE m.id = _move;
      ELSE
        UPDATE public.part_sales SET customer_id = _cust WHERE id = _ps.id;
        IF _ps.sale_date >= _s AND coalesce(_paid, true) THEN
          PERFORM public.record_sale_payment(jsonb_build_object('origin_type', 'part_sale', 'origin_id', _ps.id, 'amount', _ps.total_amount,
            'paid_date', _ps.sale_date, 'method', coalesce(_ps.payment_method, _method)));
        END IF;
      END IF;
      SELECT count(*) > 0 INTO _posted FROM public.ledger_entries WHERE origin_type = 'part_sale' AND origin_id = _ps.id;
      _res := jsonb_build_object('move_id', _move, 'posted', _posted, 'why', CASE WHEN NOT _posted AND _ps.sale_date < _s THEN 'before_switch' END, 'amount', _ps.total_amount);
    END IF;

    IF _acct IS NOT NULL THEN
      PERFORM public._refresh_customer_account(_acct); _ha := public._ledger_balance(_acct);
      _res := _res || jsonb_build_object('customer', _name, 'before', _hb, 'after', _ha);
    END IF;
    IF coalesce((p->>'dry')::boolean, false) THEN RAISE EXCEPTION 'dry' USING ERRCODE = 'ZZDRY'; END IF;
  EXCEPTION WHEN SQLSTATE 'ZZDRY' THEN
    RETURN (_res - 'move_id') || jsonb_build_object('dry', true);
  END;
  RETURN _res;
END $function$;
REVOKE ALL ON FUNCTION public.assign_sale_buyer(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_sale_buyer(jsonb) TO authenticated, service_role;

-- ───────────────────────── 2. 보험수리 → 거래 원장 ─────────────────────────
ALTER TABLE public.insurance_companies ADD COLUMN IF NOT EXISTS ledger_customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL;
COMMENT ON COLUMN public.insurance_companies.ledger_customer_id IS '이 보험사의 거래 원장 계정 (보험수리를 처음 청구할 때 이어진다)';
ALTER TABLE public.insurance_repairs ADD COLUMN IF NOT EXISTS billed_on date;
-- billed_* 에는 외래키를 두지 않는다: 두 번째 고객 외래키가 생기면 이미 떠 있는 화면의 insurance_repairs → customers(…) 읽기가 모호해져 멈춘다
-- (장부 계정이 있는 고객은 finance_records 때문에 지워지지 않고, 합치기는 _merge_customers_core 가 따라 바꾼다)
ALTER TABLE public.insurance_repairs ADD COLUMN IF NOT EXISTS billed_insurer uuid;
ALTER TABLE public.insurance_repairs ADD COLUMN IF NOT EXISTS billed_insurer_amount bigint;
ALTER TABLE public.insurance_repairs ADD COLUMN IF NOT EXISTS billed_customer uuid;
ALTER TABLE public.insurance_repairs ADD COLUMN IF NOT EXISTS billed_customer_amount bigint;
ALTER TABLE public.insurance_repairs ADD COLUMN IF NOT EXISTS billed_parts jsonb;
ALTER TABLE public.insurance_repairs ADD COLUMN IF NOT EXISTS billed_by_name text;
ALTER TABLE public.insurance_repairs ADD COLUMN IF NOT EXISTS billed_at timestamptz;
ALTER TABLE public.insurance_repairs ADD COLUMN IF NOT EXISTS paid_elsewhere boolean NOT NULL DEFAULT false;
ALTER TABLE public.insurance_repairs ADD COLUMN IF NOT EXISTS no_ledger_reason text;
ALTER TABLE public.insurance_repairs DROP CONSTRAINT IF EXISTS insurance_repairs_billed_chk;
ALTER TABLE public.insurance_repairs ADD CONSTRAINT insurance_repairs_billed_chk
  CHECK (coalesce(billed_insurer_amount, 0) >= 0 AND coalesce(billed_customer_amount, 0) >= 0 AND (no_ledger_reason IS NULL OR billed_on IS NULL));
COMMENT ON COLUMN public.insurance_repairs.billed_on IS '거래 원장에 올린 청구일. 비어 있으면 아직 장부에 없다';
COMMENT ON COLUMN public.insurance_repairs.paid_elsewhere IS '돈은 입금 확인·입금전표로 이미 적었고 이 건은 표시만 「입금완료」로 했는지';
COMMENT ON COLUMN public.insurance_repairs.no_ledger_reason IS '따로 장부에 안 올리는 까닭 (수리 이력·천년경영으로 이미 청구 등)';

CREATE OR REPLACE FUNCTION public._can_manage_insurance()
 RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'manage_insurance'))
$function$;
REVOKE ALL ON FUNCTION public._can_manage_insurance() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._can_manage_insurance() TO authenticated, service_role;

-- 보험사의 거래 원장 계정: 같은 이름 고객이 딱 한 명이면 그 고객(천년경영 때 쓰던 계정), 아니면 새로
CREATE OR REPLACE FUNCTION public._insurer_account(p_company uuid)
 RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE _c public.insurance_companies; _ids uuid[]; _id uuid;
BEGIN
  SELECT * INTO _c FROM public.insurance_companies WHERE id = p_company FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '보험사를 골라 주세요'; END IF;
  IF _c.ledger_customer_id IS NOT NULL THEN RETURN _c.ledger_customer_id; END IF;
  SELECT array_agg(id) INTO _ids FROM public.customers
   WHERE regexp_replace(name, '\s', '', 'g') = regexp_replace(_c.name, '\s', '', 'g') AND account_kind IS NULL AND bill_to IS NULL;
  IF cardinality(_ids) = 1 THEN _id := _ids[1];
  ELSE
    INSERT INTO public.customers (name, phone, address, email, notes)
    VALUES (btrim(_c.name), coalesce(btrim(_c.phone), ''), nullif(btrim(coalesce(_c.address, '')), ''), nullif(btrim(coalesce(_c.email, '')), ''), '보험사 계정 (보험수리 청구로 만들었어요)')
    RETURNING id INTO _id;
  END IF;
  UPDATE public.insurance_companies SET ledger_customer_id = _id WHERE id = _c.id;
  RETURN _id;
END $function$;
REVOKE ALL ON FUNCTION public._insurer_account(uuid) FROM PUBLIC, anon, authenticated;

-- 원장 줄: 1 = 보험사 몫(보험사 계정), 2 = 자기부담금(고객)
CREATE OR REPLACE FUNCTION public.ledger_post_insurance(p_id uuid, p_refresh boolean DEFAULT true)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE _r record; _old uuid[]; _new uuid[]; _c uuid;
BEGIN
  SELECT array_agg(DISTINCT customer_id) INTO _old FROM public.ledger_entries WHERE origin_type = 'insurance' AND origin_id = p_id;
  DELETE FROM public.ledger_entries WHERE origin_type = 'insurance' AND origin_id = p_id;
  SELECT i.billed_on, i.billed_insurer, i.billed_insurer_amount, i.billed_customer, i.billed_customer_amount, i.claim_number, m.model_name, c.name AS customer
    INTO _r FROM public.insurance_repairs i LEFT JOIN public.machines m ON m.id = i.machine_id LEFT JOIN public.customers c ON c.id = coalesce(i.billed_customer, i.customer_id)
   WHERE i.id = p_id;
  IF FOUND AND _r.billed_on IS NOT NULL AND _r.billed_on >= public.ledger_switch_date() THEN
    IF coalesce(_r.billed_insurer_amount, 0) > 0 AND _r.billed_insurer IS NOT NULL THEN
      PERFORM public._ledger_line(_r.billed_insurer, 'insurance', p_id, 1, _r.billed_on, 'sale', NULL,
        '보험수리' || coalesce(' · ' || nullif(_r.model_name, ''), '') || coalesce(' (' || _r.customer || ' 님)', ''),
        CASE WHEN nullif(_r.claim_number, '') IS NOT NULL THEN '접수 ' || _r.claim_number END, 1, _r.billed_insurer_amount, _r.billed_insurer_amount, 0, 0, false);
    END IF;
    IF coalesce(_r.billed_customer_amount, 0) > 0 AND _r.billed_customer IS NOT NULL THEN
      PERFORM public._ledger_line(_r.billed_customer, 'insurance', p_id, 2, _r.billed_on, 'sale', NULL,
        '보험수리 자기부담금' || coalesce(' · ' || nullif(_r.model_name, ''), ''), NULL, 1, _r.billed_customer_amount, _r.billed_customer_amount, 0, 0, false);
    END IF;
  END IF;
  IF p_refresh THEN
    SELECT array_agg(DISTINCT customer_id) INTO _new FROM public.ledger_entries WHERE origin_type = 'insurance' AND origin_id = p_id;
    FOREACH _c IN ARRAY coalesce(_old, '{}'::uuid[]) || coalesce(_new, '{}'::uuid[]) LOOP PERFORM public._refresh_customer_account(_c); END LOOP;
  END IF;
END $function$;
REVOKE ALL ON FUNCTION public.ledger_post_insurance(uuid, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.insurance_ledger_trg()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.billed_on, NEW.billed_insurer, NEW.billed_insurer_amount, NEW.billed_customer, NEW.billed_customer_amount)
       IS NOT DISTINCT FROM (OLD.billed_on, OLD.billed_insurer, OLD.billed_insurer_amount, OLD.billed_customer, OLD.billed_customer_amount) THEN RETURN NULL; END IF;
  IF TG_OP <> 'UPDATE' AND NEW.billed_on IS NULL THEN RETURN NULL; END IF;
  PERFORM public.ledger_post_insurance(NEW.id);
  RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION public.insurance_ledger_trg() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_insurance_ledger ON public.insurance_repairs;
CREATE TRIGGER trg_insurance_ledger AFTER INSERT OR UPDATE ON public.insurance_repairs FOR EACH ROW EXECUTE FUNCTION public.insurance_ledger_trg();

-- 청구한 건은 청구 함수로만 바꾼다. 지우기·앞 단계로 되돌리기는 청구 취소가 먼저
CREATE OR REPLACE FUNCTION public.insurance_billed_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF coalesce(current_setting('app.insurance_bill', true), '') = 'on' OR public._close_merging() THEN RETURN coalesce(NEW, OLD); END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD.billed_on IS NOT NULL THEN RAISE EXCEPTION '거래 원장에 청구를 올린 보험수리예요. 「청구 취소」를 먼저 한 뒤 지워 주세요'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.billed_on IS NOT NULL AND coalesce(current_setting('app.restoring', true), '') <> 'on' THEN RAISE EXCEPTION '청구는 「청구하기」로 올려 주세요'; END IF;
    RETURN NEW;
  END IF;
  IF (NEW.billed_on, NEW.billed_insurer, NEW.billed_insurer_amount, NEW.billed_customer, NEW.billed_customer_amount, NEW.billed_parts, NEW.paid_elsewhere)
       IS DISTINCT FROM (OLD.billed_on, OLD.billed_insurer, OLD.billed_insurer_amount, OLD.billed_customer, OLD.billed_customer_amount, OLD.billed_parts, OLD.paid_elsewhere) THEN
    RAISE EXCEPTION '청구 금액은 「청구 취소」를 한 뒤 다시 청구해 주세요';
  END IF;
  IF OLD.billed_on IS NOT NULL THEN
    IF NEW.status IN ('수리대기', '수리중', '수리완료') THEN RAISE EXCEPTION '거래 원장에 청구를 올린 보험수리예요. 앞 단계로 되돌리려면 「청구 취소」를 먼저 해 주세요'; END IF;
    -- 예전 화면이 옛 값으로 덮어쓰지 않게: 청구한 뒤 금액·날짜는 장부 쪽 값을 지킨다
    NEW.claim_amount := OLD.claim_amount; NEW.deductible := OLD.deductible; NEW.paid_amount := OLD.paid_amount; NEW.claimed_at := OLD.claimed_at;
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.insurance_billed_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_insurance_billed_guard ON public.insurance_repairs;
CREATE TRIGGER zz_insurance_billed_guard BEFORE INSERT OR UPDATE OR DELETE ON public.insurance_repairs FOR EACH ROW EXECUTE FUNCTION public.insurance_billed_guard();

-- 저장 한 번 = 한 거래: 건 정보와 견적 줄이 같이 저장되거나 같이 안 된다. new_id(화면이 만든 번호)로 두 번 눌러도 한 건
CREATE OR REPLACE FUNCTION public.save_insurance_repair(p jsonb)
 RETURNS uuid LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
DECLARE
  _id uuid := nullif(p->>'id', '')::uuid; _new uuid := nullif(p->>'new_id', '')::uuid; _r jsonb := coalesce(p->'row', '{}'::jsonb);
BEGIN
  IF jsonb_typeof(_r) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION '저장할 내용이 없어요'; END IF;
  IF _id IS NULL AND _new IS NOT NULL AND EXISTS (SELECT 1 FROM public.insurance_repairs WHERE id = _new) THEN _id := _new; END IF;
  IF _id IS NULL THEN
    _id := coalesce(_new, gen_random_uuid());
    INSERT INTO public.insurance_repairs (id, customer_id, status) VALUES (_id, nullif(_r->>'customer_id', '')::uuid, coalesce(nullif(_r->>'status', ''), '수리대기'))
    ON CONFLICT (id) DO NOTHING;
  END IF;
  UPDATE public.insurance_repairs SET
    customer_id = CASE WHEN _r ? 'customer_id' THEN nullif(_r->>'customer_id', '')::uuid ELSE customer_id END,
    machine_id = CASE WHEN _r ? 'machine_id' THEN nullif(_r->>'machine_id', '')::uuid ELSE machine_id END,
    insurance_company_id = CASE WHEN _r ? 'insurance_company_id' THEN nullif(_r->>'insurance_company_id', '')::uuid ELSE insurance_company_id END,
    branch = CASE WHEN _r ? 'branch' THEN nullif(_r->>'branch', '') ELSE branch END,
    technician = CASE WHEN _r ? 'technician' THEN nullif(_r->>'technician', '') ELSE technician END,
    status = coalesce(nullif(_r->>'status', ''), status),
    accident_date = CASE WHEN _r ? 'accident_date' THEN nullif(_r->>'accident_date', '')::date ELSE accident_date END,
    claim_number = CASE WHEN _r ? 'claim_number' THEN nullif(_r->>'claim_number', '') ELSE claim_number END,
    description = CASE WHEN _r ? 'description' THEN nullif(_r->>'description', '') ELSE description END,
    notes = CASE WHEN _r ? 'notes' THEN nullif(_r->>'notes', '') ELSE notes END,
    quote_id = CASE WHEN _r ? 'quote_id' THEN nullif(_r->>'quote_id', '')::uuid ELSE quote_id END,
    estimate_amount = CASE WHEN _r ? 'estimate_amount' THEN nullif(_r->>'estimate_amount', '')::numeric::integer ELSE estimate_amount END,
    claim_amount = CASE WHEN _r ? 'claim_amount' THEN nullif(_r->>'claim_amount', '')::numeric::integer ELSE claim_amount END,
    deductible = CASE WHEN _r ? 'deductible' THEN nullif(_r->>'deductible', '')::numeric::integer ELSE deductible END,
    paid_amount = CASE WHEN _r ? 'paid_amount' THEN nullif(_r->>'paid_amount', '')::numeric::integer ELSE paid_amount END,
    repair_started_at = CASE WHEN _r ? 'repair_started_at' THEN nullif(_r->>'repair_started_at', '')::date ELSE repair_started_at END,
    repair_done_at = CASE WHEN _r ? 'repair_done_at' THEN nullif(_r->>'repair_done_at', '')::date ELSE repair_done_at END,
    claimed_at = CASE WHEN _r ? 'claimed_at' THEN nullif(_r->>'claimed_at', '')::date ELSE claimed_at END,
    paid_at = CASE WHEN _r ? 'paid_at' THEN nullif(_r->>'paid_at', '')::date ELSE paid_at END,
    completed_at = CASE WHEN _r ? 'completed_at' THEN nullif(_r->>'completed_at', '')::timestamptz ELSE completed_at END
   WHERE id = _id;
  IF NOT FOUND THEN RAISE EXCEPTION '보험수리 건을 찾지 못했어요. 지워졌는지 확인해 주세요'; END IF;
  IF jsonb_typeof(p->'items') = 'array' THEN PERFORM public.replace_insurance_estimate_items(_id, p->'items'); END IF;
  RETURN _id;
END $function$;
REVOKE ALL ON FUNCTION public.save_insurance_repair(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_insurance_repair(jsonb) TO authenticated, service_role;

-- 보험수리 부품을 지점 재고에서 빼거나(+1) 되돌린다(-1). 재고에 없는 부품번호·모자란 수량이면 전체를 거절한다
CREATE OR REPLACE FUNCTION public._insurance_parts_stock(p_parts jsonb, p_back boolean)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE _p record; _inv public.inventory; _d int;
BEGIN
  FOR _p IN SELECT x->>'branch' AS branch, upper(btrim(x->>'part_code')) AS code, sum((x->>'qty')::int)::int AS qty
              FROM jsonb_array_elements(coalesce(p_parts, '[]'::jsonb)) x GROUP BY 1, 2 ORDER BY 1, 2 LOOP
    IF coalesce(_p.code, '') = '' OR coalesce(_p.qty, 0) <= 0 OR _p.branch NOT IN ('장흥', '강진') THEN RAISE EXCEPTION '뺄 부품의 창고·번호·수량을 확인해 주세요'; END IF;
    SELECT * INTO _inv FROM public.inventory WHERE branch = _p.branch AND upper(part_code) = _p.code FOR UPDATE;
    IF NOT FOUND THEN
      IF p_back THEN CONTINUE; END IF;
      RAISE EXCEPTION '% 창고에 %이(가) 없어요. 그 부품은 재고에서 빼지 않기로 바꿔 주세요', _p.branch, _p.code;
    END IF;
    _d := CASE WHEN p_back THEN _p.qty ELSE -_p.qty END;
    IF NOT p_back AND coalesce(_inv.quantity, 0) < _p.qty THEN RAISE EXCEPTION '% 창고 % 재고가 %개뿐이에요 (빼려는 수량 %개)', _p.branch, _inv.part_code, coalesce(_inv.quantity, 0), _p.qty; END IF;
    UPDATE public.inventory SET quantity = coalesce(quantity, 0) + _d WHERE id = _inv.id;
    INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason)
    VALUES (_inv.branch, _inv.part_code, _inv.part_name, coalesce(_inv.quantity, 0), coalesce(_inv.quantity, 0) + _d, _d, CASE WHEN p_back THEN '보험수리 부품 취소' ELSE '보험수리 부품' END);
  END LOOP;
END $function$;
REVOKE ALL ON FUNCTION public._insurance_parts_stock(jsonb, boolean) FROM PUBLIC, anon, authenticated;

-- 청구: 보험사 몫은 보험사 계정에, 자기부담금은 고객 장부에 한 번만 올린다
--  p: { id, billed_on, insurer_amount, customer_amount, parts?: [{branch, part_code, qty}], no_ledger?: 까닭 }
CREATE OR REPLACE FUNCTION public.bill_insurance_repair(p jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  _r public.insurance_repairs; _s date := public.ledger_switch_date(); _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
  _d date := coalesce(nullif(p->>'billed_on', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _ia bigint := coalesce(nullif(p->>'insurer_amount', '')::numeric::bigint, 0); _ca bigint := coalesce(nullif(p->>'customer_amount', '')::numeric::bigint, 0);
  _skip text := nullif(btrim(coalesce(p->>'no_ledger', '')), ''); _acct uuid;
  _parts jsonb := CASE WHEN jsonb_typeof(p->'parts') = 'array' AND jsonb_array_length(p->'parts') > 0 THEN p->'parts' END;
BEGIN
  IF NOT public._can_manage_insurance() THEN RAISE EXCEPTION '보험수리 등록·수정 권한이 있어야 청구할 수 있어요'; END IF;
  SELECT * INTO _r FROM public.insurance_repairs WHERE id = nullif(p->>'id', '')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '보험수리 건을 찾지 못했어요'; END IF;
  IF _r.billed_on IS NOT NULL THEN RAISE EXCEPTION '이미 청구를 올린 건이에요. 금액이 다르면 「청구 취소」를 한 뒤 다시 청구해 주세요' USING HINT = 'insurance_billed'; END IF;
  PERFORM set_config('app.insurance_bill', 'on', true);
  IF _skip IS NOT NULL THEN
    UPDATE public.insurance_repairs SET no_ledger_reason = left(_skip, 200), claimed_at = coalesce(claimed_at, _d),
           status = CASE WHEN status IN ('수리대기', '수리중', '수리완료') THEN '청구완료' ELSE status END WHERE id = _r.id;
    PERFORM set_config('app.insurance_bill', '', true);
    RETURN jsonb_build_object('id', _r.id, 'posted', false, 'why', 'no_ledger');
  END IF;
  IF _ia < 0 OR _ca < 0 OR _ia + _ca <= 0 THEN RAISE EXCEPTION '청구할 금액을 적어 주세요'; END IF;
  IF _ia > 2000000000 OR _ca > 2000000000 THEN RAISE EXCEPTION '금액을 다시 확인해 주세요'; END IF;
  IF _d < _s THEN RAISE EXCEPTION '장부 전환일(%) 전 청구는 천년경영 기록이라 여기에 안 올려요. 「장부에 따로 안 올려요」를 골라 주세요', _s; END IF;
  IF _d > _today THEN RAISE EXCEPTION '청구일이 오늘보다 뒤예요'; END IF;
  IF public._is_closed_date(_d) THEN PERFORM public._close_refuse(_d, '보험수리 청구는'); END IF;
  IF _ia > 0 THEN
    IF _r.insurance_company_id IS NULL THEN RAISE EXCEPTION '보험사를 먼저 골라 저장해 주세요'; END IF;
    _acct := public._insurer_account(_r.insurance_company_id);
  END IF;
  IF _ca > 0 AND _r.customer_id IS NULL THEN RAISE EXCEPTION '자기부담금을 적으려면 고객을 먼저 골라 저장해 주세요'; END IF;
  IF _parts IS NOT NULL THEN PERFORM public._insurance_parts_stock(_parts, false); END IF;
  UPDATE public.insurance_repairs
     SET billed_on = _d, billed_insurer = _acct, billed_insurer_amount = _ia, billed_customer = CASE WHEN _ca > 0 THEN _r.customer_id END, billed_customer_amount = _ca,
         billed_parts = _parts, billed_at = now(), billed_by_name = public._actor_name(auth.uid()), no_ledger_reason = NULL, paid_elsewhere = false,
         claim_amount = _ia::int, deductible = _ca::int, claimed_at = _d,
         status = CASE WHEN status IN ('수리대기', '수리중', '수리완료') THEN '청구완료' ELSE status END
   WHERE id = _r.id;
  PERFORM set_config('app.insurance_bill', '', true);
  RETURN jsonb_build_object('id', _r.id, 'posted', true, 'insurer_customer_id', _acct, 'insurer_amount', _ia, 'customer_amount', _ca);
END $function$;
REVOKE ALL ON FUNCTION public.bill_insurance_repair(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bill_insurance_repair(jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.unbill_insurance_repair(p_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE _r public.insurance_repairs;
BEGIN
  IF NOT public._can_manage_insurance() THEN RAISE EXCEPTION '보험수리 등록·수정 권한이 있어야 청구를 취소할 수 있어요'; END IF;
  SELECT * INTO _r FROM public.insurance_repairs WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '보험수리 건을 찾지 못했어요'; END IF;
  IF _r.billed_on IS NULL AND _r.no_ledger_reason IS NULL THEN RAISE EXCEPTION '청구한 적이 없는 건이에요'; END IF;
  IF public._is_closed_date(_r.billed_on) THEN PERFORM public._close_refuse(_r.billed_on, '보험수리 청구는'); END IF;
  IF EXISTS (SELECT 1 FROM public.finance_payments WHERE origin_type = 'insurance' AND origin_id = p_id) THEN RAISE EXCEPTION '받은 돈이 적혀 있어요. 받은 돈을 먼저 지운 뒤 청구를 취소해 주세요'; END IF;
  PERFORM set_config('app.insurance_bill', 'on', true);
  IF _r.billed_parts IS NOT NULL THEN PERFORM public._insurance_parts_stock(_r.billed_parts, true); END IF;
  UPDATE public.insurance_repairs
     SET billed_on = NULL, billed_insurer = NULL, billed_insurer_amount = NULL, billed_customer = NULL, billed_customer_amount = NULL, billed_parts = NULL, billed_at = NULL, billed_by_name = NULL,
         no_ledger_reason = NULL, paid_amount = CASE WHEN paid_elsewhere THEN NULL ELSE paid_amount END, paid_at = CASE WHEN paid_elsewhere THEN NULL ELSE paid_at END, paid_elsewhere = false,
         claimed_at = NULL, completed_at = NULL, status = '수리완료'
   WHERE id = p_id;
  PERFORM set_config('app.insurance_bill', '', true);
  RETURN jsonb_build_object('id', p_id, 'parts_back', _r.billed_parts IS NOT NULL);
END $function$;
REVOKE ALL ON FUNCTION public.unbill_insurance_repair(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unbill_insurance_repair(uuid) TO authenticated, service_role;

-- 청구한 건의 남은 돈: 보험사 몫·자기부담금 따로
CREATE OR REPLACE FUNCTION public._insurance_left(p_id uuid)
 RETURNS TABLE(who text, account uuid, billed bigint, received bigint, discounted bigint, remaining bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT CASE e.source_key WHEN 'insurance:' || p_id || ':1' THEN 'insurer' ELSE 'customer' END, e.customer_id, e.total_amount,
         x.paid, x.disc, e.total_amount - x.paid - x.disc
    FROM public.ledger_entries e
    CROSS JOIN LATERAL (SELECT coalesce(sum(fp.amount) FILTER (WHERE NOT coalesce(fp.is_discount, false)), 0)::bigint AS paid,
                               coalesce(sum(fp.amount) FILTER (WHERE coalesce(fp.is_discount, false)), 0)::bigint AS disc
                          FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id
                         WHERE fp.origin_type = 'insurance' AND fp.origin_id = p_id AND f.customer_id = e.customer_id) x
   WHERE e.origin_type = 'insurance' AND e.origin_id = p_id
$function$;
REVOKE ALL ON FUNCTION public._insurance_left(uuid) FROM PUBLIC, anon, authenticated;

-- 청구 창·입금 창이 보는 지금 상태
CREATE OR REPLACE FUNCTION public.insurance_billing_state(p_id uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION '직원만 볼 수 있어요'; END IF;
  RETURN jsonb_build_object(
    'switch_date', public.ledger_switch_date(),
    'shares', coalesce((SELECT jsonb_agg(jsonb_build_object('who', l.who, 'customer_id', l.account, 'name', c.name, 'billed', l.billed, 'received', l.received, 'discounted', l.discounted,
                 'left', l.remaining, 'balance', public._ledger_balance(l.account)) ORDER BY l.who DESC) FROM public._insurance_left(p_id) l LEFT JOIN public.customers c ON c.id = l.account), '[]'::jsonb),
    'payments', coalesce((SELECT jsonb_agg(jsonb_build_object('id', fp.id, 'amount', fp.amount, 'paid_date', fp.paid_date, 'method', fp.method, 'is_discount', coalesce(fp.is_discount, false), 'name', c.name) ORDER BY fp.paid_date, fp.created_at)
                 FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id LEFT JOIN public.customers c ON c.id = f.customer_id
                WHERE fp.origin_type = 'insurance' AND fp.origin_id = p_id), '[]'::jsonb),
    -- 같은 기계로 거래 원장에 이미 올라간 수리: 두 번 청구하지 않게 알려 준다
    'repairs', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'date', r.repair_date, 'content', left(r.repair_content, 60), 'total', r.total_cost) ORDER BY r.repair_date DESC)
                 FROM public.insurance_repairs i JOIN public.repairs r ON r.machine_id = i.machine_id
                WHERE i.id = p_id AND coalesce(r.total_cost, 0) > 0 AND NOT coalesce(r.stock_repair, false)
                  AND r.repair_date >= coalesce(i.accident_date, (i.created_at AT TIME ZONE 'Asia/Seoul')::date - 30)
                  AND EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.origin_type = 'repair' AND e.origin_id = r.id)), '[]'::jsonb));
END $function$;
REVOKE ALL ON FUNCTION public.insurance_billing_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.insurance_billing_state(uuid) TO authenticated, service_role;

-- 보험수리 돈 받음. already = 입금 확인·입금전표로 이미 적은 돈 (장부는 그대로, 이 건만 입금완료)
--  p: { id, who: 'insurer' | 'customer', amount, discount?, method?, bank_account?, paid_date?, expect_left, already? }
CREATE OR REPLACE FUNCTION public.record_insurance_payment(p jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  _r public.insurance_repairs; _who text := coalesce(nullif(p->>'who', ''), 'insurer'); _l record; _acc uuid;
  _amt bigint := coalesce(nullif(p->>'amount', '')::numeric::bigint, 0); _dis bigint := coalesce(nullif(p->>'discount', '')::numeric::bigint, 0);
  _d date := coalesce(nullif(p->>'paid_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _batch uuid := gen_random_uuid(); _note text := CASE WHEN _who = 'insurer' THEN '보험금' ELSE '자기부담금' END;
BEGIN
  IF NOT public._can_manage_insurance() THEN RAISE EXCEPTION '보험수리 등록·수정 권한이 있어야 받은 돈을 적을 수 있어요'; END IF;
  SELECT * INTO _r FROM public.insurance_repairs WHERE id = nullif(p->>'id', '')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '보험수리 건을 찾지 못했어요'; END IF;
  IF _r.billed_on IS NULL THEN RAISE EXCEPTION '청구를 먼저 올려 주세요'; END IF;
  IF p ? 'already' THEN
    IF EXISTS (SELECT 1 FROM public.finance_payments WHERE origin_type = 'insurance' AND origin_id = _r.id) THEN RAISE EXCEPTION '이 건에 받은 돈이 이미 적혀 있어요'; END IF;
    PERFORM set_config('app.insurance_bill', 'on', true);
    IF (p->>'already')::boolean THEN
      UPDATE public.insurance_repairs SET paid_elsewhere = true, paid_amount = (coalesce(billed_insurer_amount, 0) + coalesce(billed_customer_amount, 0))::int, paid_at = _d,
             status = CASE WHEN status = '완료' THEN status ELSE '입금완료' END WHERE id = _r.id;
    ELSE
      UPDATE public.insurance_repairs SET paid_elsewhere = false, paid_amount = NULL, paid_at = NULL, completed_at = NULL, status = '청구완료' WHERE id = _r.id AND paid_elsewhere;
    END IF;
    PERFORM set_config('app.insurance_bill', '', true);
    RETURN jsonb_build_object('id', _r.id);
  END IF;
  IF _r.paid_elsewhere THEN RAISE EXCEPTION '돈은 이미 적었다고 표시한 건이에요. 표시를 먼저 풀어 주세요'; END IF;
  IF _amt < 0 OR _dis < 0 OR _amt + _dis <= 0 THEN RAISE EXCEPTION '받은 금액을 적어 주세요'; END IF;
  SELECT * INTO _l FROM public._insurance_left(_r.id) WHERE who = _who;
  IF NOT FOUND THEN RAISE EXCEPTION '장부에 올린 청구가 없어요'; END IF;
  IF nullif(p->>'expect_left', '') IS NOT NULL AND (p->>'expect_left')::bigint <> _l.remaining THEN
    RAISE EXCEPTION '그사이 받은 돈이 적혔어요. 남은 돈은 %원이에요', to_char(_l.remaining, 'FM999,999,999,990') USING HINT = 'insurance_changed';
  END IF;
  IF _amt + _dis > _l.remaining THEN RAISE EXCEPTION '받은 돈과 깎인 금액이 남은 청구액(%원)보다 많아요', to_char(_l.remaining, 'FM999,999,999,990'); END IF;
  _acc := public._refresh_customer_account(_l.account, true);
  IF _amt > 0 THEN
    INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, bank_account, notes, created_by, batch_id, origin_type, origin_id)
    VALUES (_acc, _amt, _d, nullif(p->>'method', ''), nullif(p->>'bank_account', ''), '보험수리 ' || _note, auth.uid(), _batch, 'insurance', _r.id);
  END IF;
  IF _dis > 0 THEN
    INSERT INTO public.finance_payments (finance_id, amount, paid_date, method, notes, created_by, batch_id, is_discount, origin_type, origin_id)
    VALUES (_acc, _dis, _d, '할인', '보험수리 깎인 금액', auth.uid(), _batch, true, 'insurance', _r.id);
  END IF;
  RETURN jsonb_build_object('id', _r.id, 'left', _l.remaining - _amt - _dis);
END $function$;
REVOKE ALL ON FUNCTION public.record_insurance_payment(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_insurance_payment(jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_insurance_payment(p_payment uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE _p record;
BEGIN
  IF NOT public._can_manage_insurance() THEN RAISE EXCEPTION '보험수리 등록·수정 권한이 있어야 지울 수 있어요'; END IF;
  SELECT id, batch_id, origin_type, origin_id INTO _p FROM public.finance_payments WHERE id = p_payment;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지워진 입금이에요'; END IF;
  IF _p.origin_type IS DISTINCT FROM 'insurance' THEN RAISE EXCEPTION '보험수리에서 적은 입금이 아니에요'; END IF;
  DELETE FROM public.finance_payments WHERE id = p_payment OR (_p.batch_id IS NOT NULL AND batch_id = _p.batch_id AND origin_type = 'insurance' AND origin_id = _p.origin_id);
END $function$;
REVOKE ALL ON FUNCTION public.delete_insurance_payment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_insurance_payment(uuid) TO authenticated, service_role;

-- 받은 돈이 바뀌면 보험수리 건의 입금액·단계도 따라간다 (다 받으면 입금완료, 지우면 청구완료)
CREATE OR REPLACE FUNCTION public.insurance_payment_sync()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE _id uuid := coalesce(NEW.origin_id, OLD.origin_id); _paid bigint; _left bigint; _last date;
BEGIN
  -- 남은 돈은 계정이 아니라 건 전체로 센다: 고객 합치기·미수 함께로 입금이 줄보다 먼저 옮겨져도 단계가 흔들리지 않게
  SELECT coalesce(sum(amount) FILTER (WHERE NOT coalesce(is_discount, false)), 0), max(paid_date), coalesce(sum(amount), 0) INTO _paid, _last, _left
    FROM public.finance_payments WHERE origin_type = 'insurance' AND origin_id = _id;
  SELECT coalesce(i.billed_insurer_amount, 0) + coalesce(i.billed_customer_amount, 0) - _left INTO _left FROM public.insurance_repairs i WHERE i.id = _id;
  PERFORM set_config('app.insurance_bill', 'on', true);
  UPDATE public.insurance_repairs
     SET paid_amount = nullif(_paid, 0)::int, paid_at = CASE WHEN _left <= 0 THEN _last END,
         completed_at = CASE WHEN _left <= 0 THEN completed_at END,
         status = CASE WHEN _left <= 0 THEN CASE WHEN status = '완료' THEN status ELSE '입금완료' END ELSE '청구완료' END
   WHERE id = _id AND billed_on IS NOT NULL;
  PERFORM set_config('app.insurance_bill', '', true);
  RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION public.insurance_payment_sync() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_insurance_payment_sync ON public.finance_payments;
DROP TRIGGER IF EXISTS zz_insurance_payment_sync_del ON public.finance_payments;
CREATE TRIGGER zz_insurance_payment_sync AFTER INSERT OR UPDATE ON public.finance_payments FOR EACH ROW WHEN (NEW.origin_type = 'insurance') EXECUTE FUNCTION public.insurance_payment_sync();
CREATE TRIGGER zz_insurance_payment_sync_del AFTER DELETE ON public.finance_payments FOR EACH ROW WHEN (OLD.origin_type = 'insurance') EXECUTE FUNCTION public.insurance_payment_sync();

CREATE OR REPLACE FUNCTION public.ledger_post_payment(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
     ORDER BY (e.customer_id = _p.customer_id) DESC, e.source_key LIMIT 1;
    -- 보험수리는 보험사와 고객이 따로 낸다: 자기 줄이 없는 계정에 남의 이름표를 붙이지 않는다
    IF _for IS NOT NULL AND _for <> _p.customer_id AND NOT public._is_walkin(_for) THEN
      UPDATE public.ledger_entries SET for_customer_id = _for WHERE origin_type = 'payment' AND origin_id = p_id;
    END IF;
  END IF;
END $function$;
CREATE OR REPLACE FUNCTION public._ledger_rebuild()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _s date := public.ledger_switch_date(); _id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ledger_rebuild'));
  DELETE FROM public.ledger_entries WHERE book = 'app' AND origin_type IN ('repair', 'part_sale', 'machine', 'insurance', 'payment');
  FOR _id IN SELECT id FROM public.repairs WHERE repair_date >= _s LOOP PERFORM public.ledger_post_repair(_id, true, false); END LOOP;
  FOR _id IN SELECT id FROM public.part_sales WHERE sale_date >= _s LOOP PERFORM public.ledger_post_part_sale(_id, false); END LOOP;
  FOR _id IN SELECT h.id FROM public.machine_sales_history h
              WHERE greatest(h.event_date, (SELECT s.event_date FROM public.machine_sales_history s WHERE s.id = h.sale_history_id)) >= _s ORDER BY h.created_at LOOP PERFORM public.ledger_post_history(_id, false); END LOOP;
  FOR _id IN SELECT id FROM public.insurance_repairs WHERE billed_on >= _s LOOP PERFORM public.ledger_post_insurance(_id, false); END LOOP;
  FOR _id IN SELECT id FROM public.finance_payments WHERE paid_date >= _s LOOP PERFORM public.ledger_post_payment(_id); END LOOP;
  RETURN public._refresh_all_customer_accounts();
END $function$;

-- ───────────────────────── 3. 장부 밖에 있는 거래 보기 ─────────────────────────
-- 고객이 없어서·청구를 안 올려서 거래 원장(부가세 집계·세무사 자료)에 없는 거래, 그리고 현장 손님으로 적은 거래
CREATE OR REPLACE FUNCTION public._outside_sales(p_from date, p_to date)
 RETURNS TABLE(kind text, id uuid, sale_date date, branch text, label text, buyer text, amount bigint, state text, why text,
               machine_id uuid, suggest_id uuid, suggest_name text, method text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  WITH r AS (SELECT greatest(coalesce(p_from, public.ledger_switch_date()), public.ledger_switch_date()) AS a, coalesce(p_to, (now() AT TIME ZONE 'Asia/Seoul')::date) AS b)
  SELECT 'part_sale', s.id, s.sale_date, s.branch,
         coalesce((SELECT string_agg(x.n, ', ') FROM (SELECT coalesce(nullif(i.part_name, ''), i.part_code) AS n FROM public.part_sale_items i WHERE i.sale_id = s.id ORDER BY i.created_at, i.id LIMIT 3) x), '부품 판매'),
         s.buyer_name, s.total_amount, CASE WHEN s.walkin THEN 'walkin' ELSE 'outside' END, CASE WHEN s.walkin THEN '현장 손님' ELSE '고객 없음' END,
         NULL::uuid, NULL::uuid, NULL::text, s.payment_method
    FROM public.part_sales s, r WHERE s.customer_id IS NULL AND s.total_amount > 0 AND s.sale_date BETWEEN r.a AND r.b
  UNION ALL
  SELECT 'machine', h.id, h.event_date, h.walkin_branch, concat_ws(' ', nullif(m.manufacturer, ''), m.model_name, CASE WHEN m.serial_number NOT LIKE '미확인-%' THEN m.serial_number END),
         substring(coalesce(h.notes, '') FROM '구매자: ([^/]*)'),
         (coalesce(h.price, 0) + coalesce((SELECT sum(u.price) FROM public.machine_sales_history u WHERE u.related_machine_id = h.machine_id AND u.machine_id <> h.machine_id AND u.event_type = 'sale' AND u.created_at = h.created_at), 0))::bigint,
         CASE WHEN h.walkin_branch IS NULL THEN 'outside' ELSE 'walkin' END, CASE WHEN h.walkin_branch IS NULL THEN '구매자 모름' ELSE '현장 손님' END,
         h.machine_id, c.id, c.name, h.onspot_method
    FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id LEFT JOIN public.customers c ON c.id = m.customer_id AND m.status = '판매완료', r
   WHERE h.event_type = 'sale' AND h.to_customer_id IS NULL AND h.event_date BETWEEN r.a AND r.b AND coalesce(h.price, 0) > 0
     AND NOT (h.related_machine_id IS NOT NULL AND h.related_machine_id <> h.machine_id)
     AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history x WHERE x.machine_id = h.machine_id AND x.event_type = 'return' AND x.created_at > h.created_at
                       AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history s WHERE s.machine_id = h.machine_id AND s.event_type = 'sale' AND s.created_at > h.created_at AND s.created_at < x.created_at))
  UNION ALL
  SELECT 'repair', q.id, q.repair_date, NULL, concat_ws(' · ', nullif(m.model_name, ''), left(q.repair_content, 60)), NULL, round(q.total_cost)::bigint, 'outside', '청구할 고객 없음', q.machine_id, NULL, NULL, NULL
    FROM public.repairs q LEFT JOIN public.machines m ON m.id = q.machine_id, r
   WHERE q.repair_date BETWEEN r.a AND r.b AND NOT coalesce(q.stock_repair, false) AND NOT coalesce(q.is_free_service, false) AND coalesce(q.total_cost, 0) > 0
     AND q.bill_customer_id IS NULL AND m.customer_id IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.origin_type = 'repair' AND e.origin_id = q.id)
  UNION ALL
  SELECT 'insurance', i.id, i.d, i.branch, concat_ws(' · ', nullif(m.model_name, ''), nullif(o.name, ''), i.status), c.name,
         coalesce(nullif(i.claim_amount, 0) + coalesce(i.deductible, 0), nullif(i.paid_amount, 0), i.estimate_amount, 0)::bigint, 'outside', '청구를 장부에 안 올림', i.machine_id, NULL, NULL, NULL
    FROM (SELECT x.*, coalesce(x.claimed_at, x.paid_at, x.repair_done_at, (x.updated_at AT TIME ZONE 'Asia/Seoul')::date) AS d FROM public.insurance_repairs x
           WHERE x.billed_on IS NULL AND x.no_ledger_reason IS NULL AND x.status IN ('청구완료', '입금완료', '완료')) i
    LEFT JOIN public.machines m ON m.id = i.machine_id LEFT JOIN public.customers c ON c.id = i.customer_id LEFT JOIN public.insurance_companies o ON o.id = i.insurance_company_id, r
   WHERE i.d BETWEEN r.a AND r.b
$function$;
REVOKE ALL ON FUNCTION public._outside_sales(date, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.outside_sales(p_from date DEFAULT NULL, p_to date DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF NOT (public._can_view_accounting() OR public._can_manage_receivables()) THEN RAISE EXCEPTION '세무·마감이나 미수금 관리 권한이 있어야 볼 수 있어요'; END IF;
  RETURN jsonb_build_object('switch_date', public.ledger_switch_date(), 'closed_through', (SELECT closed_through FROM public.ledger_settings WHERE ledger_settings.id = 1),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY (x.state <> 'outside'), x.sale_date DESC, x.id) FROM public._outside_sales(p_from, p_to) x), '[]'::jsonb));
END $function$;
REVOKE ALL ON FUNCTION public.outside_sales(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.outside_sales(date, date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.delete_customer_payment(p_payment uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE _batch uuid; _ids uuid[];
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 지울 수 있어요'; END IF;
  SELECT batch_id INTO _batch FROM public.finance_payments WHERE id = p_payment;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지워진 입금이에요'; END IF;
  SELECT array_agg(id) INTO _ids FROM public.finance_payments WHERE id = p_payment OR (_batch IS NOT NULL AND batch_id = _batch);
  IF EXISTS (SELECT 1 FROM public.bank_deposits d, unnest(_ids) i WHERE d.allocations @> jsonb_build_array(jsonb_build_object('payment_id', i))) THEN
    RAISE EXCEPTION '입금 문자에서 온 입금이에요. 미수금 관리 → 입금 확인에서 되돌려 주세요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id WHERE fp.id = ANY (_ids) AND public._is_walkin(f.customer_id)) THEN
    RAISE EXCEPTION '고객 없는 판매에서 그 자리에 받은 돈이에요. 부품 판매에서 그 판매를 취소하거나 「구매자 고객 연결」로 고객을 이어 주세요';
  END IF;
  DELETE FROM public.finance_payments WHERE id = ANY (_ids);
END $function$;
CREATE OR REPLACE FUNCTION public._customer_rebill(p_customer uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  UPDATE public.finance_payments fp SET finance_id = _acc
    FROM (SELECT DISTINCT origin_type, origin_id FROM public.ledger_entries
           WHERE book = 'app' AND origin_type IS DISTINCT FROM 'payment' AND origin_id IS NOT NULL
             AND coalesce(for_customer_id, customer_id) = p_customer AND customer_id <> _to) o
   WHERE fp.origin_type = o.origin_type AND fp.origin_id = o.origin_id AND fp.finance_id IS DISTINCT FROM _acc
     -- 보험수리는 한 건에 보험사·고객 두 계정이 있다: 이 고객 계정에 낸 돈만 따라간다
     AND (o.origin_type <> 'insurance' OR EXISTS (SELECT 1 FROM public.finance_records r WHERE r.id = fp.finance_id AND r.customer_id = ANY (_olds)));
  GET DIAGNOSTICS _pays = ROW_COUNT;
  UPDATE public.finance_records f SET merged_into = _acc
   WHERE f.customer_id = p_customer AND f.source_type IS DISTINCT FROM 'ledger' AND f.merged_into IS NOT NULL AND f.merged_into <> _acc
     AND EXISTS (SELECT 1 FROM public.ledger_entries l WHERE l.origin_type = 'manual' AND l.origin_id = f.id);
  UPDATE public.ledger_entries SET customer_id = _to, for_customer_id = CASE WHEN _to <> p_customer THEN p_customer END
   WHERE book = 'app' AND origin_type IS DISTINCT FROM 'payment' AND coalesce(for_customer_id, customer_id) = p_customer AND customer_id <> _to;
  FOREACH _c IN ARRAY _olds LOOP PERFORM public._refresh_customer_account(_c); END LOOP;
  PERFORM public._refresh_customer_account(_to);
  PERFORM public._refresh_customer_account(p_customer);
  RETURN jsonb_build_object('customer', p_customer, 'to', _to, 'lines', _lines, 'amount', _amt, 'payments', _pays);
END $function$;
CREATE OR REPLACE FUNCTION public.undo_ledger_move(p_move uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _m public.ledger_moves; _l record; _n int; _back int := 0; _skip int := 0; _acc uuid; _all_units jsonb := '[]'::jsonb;
BEGIN
  -- 기계 판매만 옮긴 기록은 기계 등록·수정 권한만 있어도 되돌린다 (기계 화면에서 옮긴 것)
  IF NOT public._can_manage_receivables() AND NOT (public.can_manage_used()
     AND NOT EXISTS (SELECT 1 FROM public.ledger_move_lines WHERE move_id = p_move AND kind NOT IN ('machine', 'machine_owner'))) THEN
    RAISE EXCEPTION '미수금 관리 권한이 있어야 되돌릴 수 있어요';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
  SELECT * INTO _m FROM public.ledger_moves WHERE id = p_move FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '옮긴 기록을 찾지 못했어요'; END IF;
  IF _m.undone_at IS NOT NULL THEN RAISE EXCEPTION '이미 되돌린 기록이에요'; END IF;
  IF _m.from_customer IS NULL OR _m.to_customer IS NULL THEN RAISE EXCEPTION '고객이 지워져서 되돌릴 수 없어요'; END IF;
  -- 같이 고친 전기이월은 차례와 상관없이 그만큼만 되돌리므로 막지 않는다
  IF EXISTS (SELECT 1 FROM public.ledger_move_lines a JOIN public.ledger_move_lines b ON b.move_id <> a.move_id AND b.origin_id = a.origin_id
               JOIN public.ledger_moves m ON m.id = b.move_id AND m.undone_at IS NULL AND m.moved_at > _m.moved_at
              WHERE a.move_id = p_move)
     OR EXISTS (SELECT 1 FROM public.ledger_move_lines a WHERE a.move_id = p_move AND a.kind = 'mj' AND public._ledger_line_touched(a.source_key, _m.moved_at)) THEN
    RAISE EXCEPTION '이 거래를 그 뒤에 또 옮기거나 고쳤어요. 나중에 한 것부터 되돌려 주세요';
  END IF;
  UPDATE public.ledger_moves SET undone_at = clock_timestamp(), undone_by = auth.uid(), undone_by_name = public._actor_name(auth.uid()) WHERE id = p_move;

  FOR _l IN SELECT * FROM public.ledger_move_lines WHERE move_id = p_move ORDER BY id LOOP
    _n := 0;
    IF _l.kind = 'mj' THEN
      UPDATE public.ledger_entries SET customer_id = _m.from_customer, for_customer_id = _l.prev_ref, legacy_customer_code = _l.prev_code
       WHERE source_key = _l.source_key AND customer_id = _m.to_customer;
      GET DIAGNOSTICS _n = ROW_COUNT;
    ELSIF _l.kind = 'carry' THEN
      PERFORM public._ledger_carry_undo(_l.source_key, _m.moved_at, _l.after_amount, _l.amount);
      CONTINUE;
    ELSIF _l.kind = 'payment' THEN
      _acc := public._refresh_customer_account(_m.from_customer, true);
      UPDATE public.finance_payments fp SET finance_id = _acc
        FROM public.finance_records f WHERE fp.id = _l.origin_id AND f.id = fp.finance_id AND f.customer_id = _m.to_customer;
      GET DIAGNOSTICS _n = ROW_COUNT;
    ELSIF _l.kind = 'machine' THEN
      UPDATE public.machine_sales_history
         SET from_customer_id = CASE WHEN from_customer_id = _m.to_customer THEN _l.prev_ref ELSE from_customer_id END,
             to_customer_id = CASE WHEN to_customer_id = _m.to_customer THEN _l.prev_ref ELSE to_customer_id END
       WHERE id = _l.origin_id AND _m.to_customer IN (from_customer_id, to_customer_id);
      GET DIAGNOSTICS _n = ROW_COUNT;
      UPDATE public.used_listings u SET prev_owner_customer_id = c.id, prev_owner_name = c.name, prev_owner_phone = c.phone
        FROM public.machine_sales_history h, public.customers c
       WHERE h.id = _l.origin_id AND h.event_type = 'trade_in' AND u.machine_id = h.machine_id AND u.prev_owner_customer_id = _m.to_customer AND c.id = _l.prev_ref;
      IF _l.prev_ref IS NULL AND _l.prev_code IS NOT NULL THEN
        UPDATE public.used_listings u SET prev_owner_customer_id = NULL, prev_owner_name = _l.prev_code::jsonb->>'name', prev_owner_phone = _l.prev_code::jsonb->>'phone'
          FROM public.machine_sales_history h WHERE h.id = _l.origin_id AND u.machine_id = h.machine_id AND u.prev_owner_customer_id = _m.to_customer;
      END IF;
    ELSIF _l.kind = 'machine_owner' THEN
      _all_units := _all_units || public._machine_mounts(ARRAY[_l.origin_id]);
      UPDATE public.machines SET customer_id = _l.prev_ref WHERE id = _l.origin_id AND customer_id = _m.to_customer;
      CONTINUE;
    ELSIF EXISTS (SELECT 1 FROM public.ledger_entries WHERE origin_type = _l.kind AND origin_id = _l.origin_id AND customer_id = _m.to_customer) THEN
      _n := 1;
      IF _l.kind = 'repair' THEN
        UPDATE public.repairs SET bill_customer_id = _l.prev_ref WHERE id = _l.origin_id;
        IF NOT EXISTS (SELECT 1 FROM public.ledger_entries WHERE origin_type = 'repair' AND origin_id = _l.origin_id AND customer_id = _m.from_customer) THEN
          UPDATE public.repairs SET bill_customer_id = _m.from_customer WHERE id = _l.origin_id;
        END IF;
      ELSIF _l.kind = 'part_sale' THEN
        UPDATE public.part_sales SET customer_id = coalesce(_l.prev_ref, _m.from_customer) WHERE id = _l.origin_id;
      ELSIF _l.kind = 'slip' THEN
        UPDATE public.ledger_entries SET customer_id = _m.from_customer, for_customer_id = _l.prev_ref
         WHERE origin_type = 'slip' AND origin_id = _l.origin_id AND customer_id = _m.to_customer;
      ELSE
        UPDATE public.finance_records SET customer_id = coalesce(_l.prev_ref, _m.from_customer) WHERE id = _l.origin_id;
      END IF;
    END IF;
    IF _n > 0 THEN _back := _back + 1; ELSE _skip := _skip + 1; END IF;
  END LOOP;
  PERFORM public._machine_remount(_all_units);
  PERFORM public._refresh_customer_account(_m.from_customer);
  PERFORM public._refresh_customer_account(_m.to_customer);
  RETURN jsonb_build_object('restored', _back, 'skipped', _skip);
END $function$;

-- ───────────────────────── 4. 숫자 바로잡기 (A-2 ~ A-8) ─────────────────────────
CREATE OR REPLACE FUNCTION public._accounting_close_preview_core(p_through date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _s date; _cur date; _from date;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  SELECT switch_date, closed_through INTO _s, _cur FROM public.ledger_settings WHERE id = 1;
  IF p_through IS NULL OR p_through < _s THEN RAISE EXCEPTION '장부 시작일(%) 뒤 날짜를 골라 주세요', _s; END IF;
  _from := CASE WHEN _cur IS NOT NULL AND _cur >= _s AND _cur < p_through THEN _cur + 1 ELSE _s END;
  IF p_through - _from > 400 THEN RAISE EXCEPTION '한 번에 1년 넘게는 볼 수 없어요'; END IF;
  RETURN jsonb_build_object(
    'switch_date', _s, 'closed_through', _cur, 'from', _from, 'to', p_through,
    'totals', public._close_totals(_from, p_through),
    'checks', jsonb_build_object(
      'deposits_pending', (SELECT count(*) FROM public.bank_deposits
                            WHERE status = 'pending' AND (deposited_at AT TIME ZONE 'Asia/Seoul')::date BETWEEN _from AND p_through),
      'onsite_unrecorded', (SELECT count(*) FROM public.onsite_visits
                             WHERE status = '완료' AND repair_id IS NULL AND no_repair_reason IS NULL
                               AND coalesce(completed_on, scheduled_on, (updated_at AT TIME ZONE 'Asia/Seoul')::date) BETWEEN _from AND p_through),
      'purchases_no_invoice', (SELECT count(*) FROM public.purchases
                                WHERE purchase_date BETWEEN _from AND p_through AND NOT coalesce(tax_invoice, false) AND NOT coalesce(is_return, false)),
      'expenses_no_vat', (SELECT count(*) FROM public.expenses e
                           WHERE e.expense_date BETWEEN _from AND p_through AND coalesce(e.vat, 0) = 0
                             AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group IS NOT NULL AND p.expense_group = e.receipt_group::text)),
      'receipts_waiting', (SELECT count(*) FROM public.part_receipts
                            WHERE status IN ('pending', 'partial') AND coalesce(doc_date, (created_at AT TIME ZONE 'Asia/Seoul')::date) BETWEEN _from AND p_through),
      'outside_ledger', (SELECT count(*) FROM public._outside_sales(_from, p_through) x WHERE x.state = 'outside')
    )
  );
END $function$;
CREATE OR REPLACE FUNCTION public.vat_summary(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _s date := public.ledger_switch_date();
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 1년 넘게는 볼 수 없어요'; END IF;
  RETURN jsonb_build_object(
    'switch_date', _s,
    'sales', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.ym, x.src, x.tax_type) FROM (
        SELECT to_char(l.entry_date, 'YYYY-MM') ym,
               CASE WHEN l.book = 'app' THEN 'app' ELSE 'mj' END src,
               coalesce(l.tax_type, CASE WHEN coalesce(l.vat_amount, 0) <> 0 THEN '과세' ELSE '영세' END) tax_type,
               count(*)::int n, sum(coalesce(l.supply_amount, 0))::bigint supply,
               sum(coalesce(l.vat_amount, 0))::bigint vat, sum(l.total_amount)::bigint total
          FROM public.ledger_entries l
         WHERE l.kind = 'sale' AND coalesce(l.total_amount, 0) <> 0 AND l.entry_date BETWEEN p_from AND p_to
           AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
           AND coalesce(l.item_name, '') NOT LIKE '환불 지급%'
         GROUP BY 1, 2, 3) x), '[]'::jsonb),
    'discounts', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.ym, x.src) FROM (
        SELECT to_char(l.entry_date, 'YYYY-MM') ym, CASE WHEN l.book = 'app' THEN 'app' ELSE 'mj' END src,
               count(*)::int n, sum(coalesce(l.discount_amount, 0))::bigint amount
          FROM public.ledger_entries l
         WHERE l.kind = 'discount' AND coalesce(l.discount_amount, 0) <> 0 AND l.entry_date BETWEEN p_from AND p_to
           AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
         GROUP BY 1, 2) x), '[]'::jsonb),
    'purchases', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.ym, x.invoice, x.is_return, x.deduct) FROM (
        SELECT to_char(p.purchase_date, 'YYYY-MM') ym, coalesce(p.tax_invoice, false) invoice, coalesce(p.is_return, false) is_return,
               -- 세금계산서를 받았거나 카드로 산 것만 공제 (반품은 원래 매입이 공제 대상이었으면 뺀다)
               (coalesce(p.tax_invoice, false) OR p.payment_method = '카드'
                 OR (coalesce(p.is_return, false) AND EXISTS (SELECT 1 FROM public.purchases o WHERE o.id = p.return_of AND (coalesce(o.tax_invoice, false) OR o.payment_method = '카드')))) deduct,
               count(*)::int n,
               sum(coalesce(p.supply_amount, coalesce(p.total_amount, 0) - coalesce(p.vat_amount, 0)))::bigint supply,
               sum(coalesce(p.vat_amount, 0))::bigint vat, sum(coalesce(p.total_amount, 0))::bigint total,
               count(*) FILTER (WHERE p.vat_amount IS NULL)::int n_no_vat
          FROM public.purchases p
         WHERE p.purchase_date BETWEEN p_from AND p_to
         GROUP BY 1, 2, 3, 4) x), '[]'::jsonb),
    'expenses', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.ym) FROM (
        SELECT to_char(e.expense_date, 'YYYY-MM') ym, count(*)::int n,
               sum(coalesce(e.amount, 0))::bigint amount, sum(coalesce(e.vat, 0))::bigint vat,
               count(*) FILTER (WHERE coalesce(e.vat, 0) = 0)::int n_no_vat
          FROM public.expenses e
         WHERE e.expense_date BETWEEN p_from AND p_to
           AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group IS NOT NULL AND p.expense_group = e.receipt_group::text)
         GROUP BY 1) x), '[]'::jsonb),
    'customers', (SELECT jsonb_object_agg(t.tax_type, t.n) FROM (SELECT c.tax_type, count(*)::int n FROM public.customers c WHERE c.account_kind IS NULL GROUP BY 1) t)
  );
END $function$;
CREATE OR REPLACE FUNCTION public.accounting_export(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _s date := public.ledger_switch_date();
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 1년 넘게는 볼 수 없어요'; END IF;
  RETURN jsonb_build_object(
    'switch_date', _s,
    'sales', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.customer, x.origin_id) FROM (
        SELECT l.entry_date d,
               CASE WHEN l.book = 'app' THEN 'app' ELSE 'mj' END src,
               l.origin_type, l.origin_id, l.customer_id,
               coalesce(c.name, '(고객 없음)') customer, c.business_number bizno,
               CASE WHEN l.origin_type = 'machine' THEN 'machine'
                    WHEN coalesce(l.item_name, '') ~ '^(공임|출장)' THEN 'labor'
                    ELSE 'goods' END cls,
               coalesce(l.tax_type, CASE WHEN coalesce(l.vat_amount, 0) <> 0 THEN '과세' ELSE '영세' END) tax_type,
               (coalesce(l.item_name, '') LIKE '환불 지급%') refund,
               CASE WHEN coalesce(l.item_name, '') LIKE '환불 지급%'
                    THEN substring(l.item_name FROM '환불 지급\(([^)]*)\)') END refund_method,
               count(*)::int n,
               sum(coalesce(l.supply_amount, l.total_amount))::bigint supply,
               sum(coalesce(l.vat_amount, 0))::bigint vat,
               sum(l.total_amount)::bigint total,
               left(string_agg(DISTINCT regexp_replace(coalesce(l.item_name, ''), '\s+', ' ', 'g'), ', '), 120) items
          FROM public.ledger_entries l
          LEFT JOIN public.customers c ON c.id = l.customer_id
         WHERE l.kind = 'sale' AND coalesce(l.total_amount, 0) <> 0 AND l.entry_date BETWEEN p_from AND p_to
           AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
         GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, sign(l.total_amount)) x), '[]'::jsonb),
    'receipts', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.customer) FROM (
        SELECT l.entry_date d,
               CASE WHEN l.book = 'app' THEN 'app' ELSE 'mj' END src,
               l.kind, l.origin_type, l.customer_id,
               coalesce(c.name, '(고객 없음)') customer, c.business_number bizno,
               coalesce(fp.method,
                        CASE WHEN l.origin_type = 'machine' AND coalesce(l.item_name, '') NOT LIKE '입금%' THEN '대물'
                             ELSE substring(coalesce(l.item_name, '') FROM '^입금\(([^)]*)\)') END) method,
               fp.bank_account,
               CASE WHEN l.kind = 'discount' THEN coalesce(l.discount_amount, 0) ELSE coalesce(l.paid_amount, 0) END::bigint amount,
               regexp_replace(coalesce(l.item_name, ''), '\s+', ' ', 'g') item
          FROM public.ledger_entries l
          LEFT JOIN public.customers c ON c.id = l.customer_id
          LEFT JOIN public.finance_payments fp ON l.origin_type = 'payment' AND fp.id = l.origin_id
         WHERE l.kind IN ('payment', 'discount') AND l.entry_date BETWEEN p_from AND p_to
           AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
           AND (CASE WHEN l.kind = 'discount' THEN coalesce(l.discount_amount, 0) ELSE coalesce(l.paid_amount, 0) END) <> 0) x), '[]'::jsonb),
    'purchases', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.vendor) FROM (
        SELECT p.id, p.purchase_date d, coalesce(v.name, p.vendor_name, '(거래처 없음)') vendor,
               coalesce(p.business_number, v.business_number) bizno, p.kind,
               coalesce(p.supply_amount, coalesce(p.total_amount, 0) - coalesce(p.vat_amount, 0))::bigint supply,
               coalesce(p.vat_amount, 0)::bigint vat, coalesce(p.total_amount, 0)::bigint total,
               (p.vat_amount IS NULL) no_vat, p.vat_mode,
               p.payment_method method, coalesce(p.tax_invoice, false) tax_invoice, coalesce(p.is_return, false) is_return,
               cc.name card, p.doc_number, p.branch,
               (SELECT left(string_agg(i.name, ', ' ORDER BY i.line_no), 120) FROM public.purchase_items i WHERE i.purchase_id = p.id) items
          FROM public.purchases p
          LEFT JOIN public.vendors v ON v.id = p.vendor_id
          LEFT JOIN public.company_cards cc ON cc.id = p.card_id
         WHERE p.purchase_date BETWEEN p_from AND p_to) x), '[]'::jsonb),
    'vendor_payments', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.vendor) FROM (
        SELECT vp.id, vp.paid_date d, coalesce(v.name, '(거래처 없음)') vendor, v.business_number bizno,
               vp.amount::bigint amount, vp.method, vp.bank_account, vp.notes
          FROM public.vendor_payments vp
          LEFT JOIN public.vendors v ON v.id = vp.vendor_id
         WHERE vp.paid_date BETWEEN p_from AND p_to) x), '[]'::jsonb),
    'expenses', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.vendor) FROM (
        SELECT e.id, e.expense_date d, coalesce(nullif(btrim(e.vendor), ''), '(거래처 없음)') vendor, e.business_number bizno,
               e.category, e.description, round(coalesce(e.amount, 0))::bigint amount, round(coalesce(e.vat, 0))::bigint vat,
               e.payment_method method, cc.name card, e.branch
          FROM public.expenses e
          LEFT JOIN public.company_cards cc ON cc.id = e.card_id
         WHERE e.expense_date BETWEEN p_from AND p_to
           AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group IS NOT NULL AND p.expense_group = e.receipt_group::text)) x), '[]'::jsonb),
    'stock_machines', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.machine_type, x.kind) FROM (
        SELECT m.machine_type, m.kind, count(*)::int n,
               count(*) FILTER (WHERE coalesce(m.purchase_price, 0) > 0)::int priced,
               coalesce(sum(m.purchase_price) FILTER (WHERE coalesce(m.purchase_price, 0) > 0), 0)::bigint amount
          FROM public.machines m
         WHERE m.machine_type NOT IN ('타사기계', '타사구매')
           AND m.entry_date <= p_to
           AND (m.status = '재고중' OR (m.status = '판매완료' AND m.sale_date > p_to))
         GROUP BY 1, 2) x), '[]'::jsonb)
  );
END $function$;
CREATE OR REPLACE FUNCTION public.tax_sales_compare(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _s date := public.ledger_switch_date(); _own text[] := public._tax_own_numbers();
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 1년 넘게는 볼 수 없어요'; END IF;
  RETURN coalesce((
    WITH led AS (
      SELECT l.customer_id cid, coalesce(l.tax_type, CASE WHEN coalesce(l.vat_amount, 0) <> 0 THEN '과세' ELSE '영세' END) tt,
             sum(coalesce(l.supply_amount, l.total_amount))::bigint supply, sum(coalesce(l.vat_amount, 0))::bigint vat, sum(l.total_amount)::bigint total
        FROM public.ledger_entries l
       WHERE l.kind = 'sale' AND coalesce(l.total_amount, 0) <> 0 AND l.entry_date BETWEEN p_from AND p_to
         AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
         AND coalesce(l.item_name, '') NOT LIKE '환불 지급%'
       GROUP BY 1, 2
    ), inv AS (
      SELECT coalesce(c.bill_to, i.customer_id) cid, i.tax_type tt, count(*)::int n,
             sum(i.supply_amount)::bigint supply, sum(i.vat_amount)::bigint vat, sum(i.total_amount)::bigint total
        FROM public.tax_invoices i LEFT JOIN public.customers c ON c.id = i.customer_id
       WHERE i.direction = 'sales' AND i.reconcile_status <> 'ignored' AND i.write_date BETWEEN p_from AND p_to
         AND NOT (i.counterparty_id_type = 'biz_no' AND i.counterparty_biz_no = ANY (_own))
       GROUP BY 1, 2
    ), j AS (
      SELECT coalesce(led.cid, inv.cid) cid, coalesce(led.tt, inv.tt) tt, coalesce(led.supply, 0) l_supply, coalesce(led.vat, 0) l_vat, coalesce(led.total, 0) l_total,
             coalesce(inv.n, 0) i_n, coalesce(inv.supply, 0) i_supply, coalesce(inv.vat, 0) i_vat, coalesce(inv.total, 0) i_total
        FROM led FULL JOIN inv ON led.cid IS NOT DISTINCT FROM inv.cid AND led.tt = inv.tt
    )
    SELECT jsonb_agg(jsonb_build_object('customer_id', j.cid, 'customer', c.name, 'walkin', coalesce(c.account_kind = 'walkin', false), 'biz_no', public._tax_biz_digits(c.business_number), 'address', c.address, 'email', c.email,
             'tax_type', j.tt, 'ledger_supply', j.l_supply, 'ledger_vat', j.l_vat, 'ledger_total', j.l_total,
             'invoice_n', j.i_n, 'invoice_supply', j.i_supply, 'invoice_vat', j.i_vat, 'invoice_total', j.i_total)
             ORDER BY abs(j.l_total - j.i_total) DESC, c.name)
      FROM j LEFT JOIN public.customers c ON c.id = j.cid), '[]'::jsonb);
END $function$;

-- A-5 매입 단가 기준: 공급가 / 포함(부가세 포함) / 비어 있음 = 기준 모름. 앞으로 들어오는 것부터 적는다
ALTER TABLE public.purchase_items ADD COLUMN IF NOT EXISTS price_basis text;
ALTER TABLE public.part_receipt_items ADD COLUMN IF NOT EXISTS price_basis text;
ALTER TABLE public.inventory ADD COLUMN IF NOT EXISTS price_basis text;
ALTER TABLE public.machines ADD COLUMN IF NOT EXISTS price_basis text;
ALTER TABLE public.inventory_moves ADD COLUMN IF NOT EXISTS cost_basis text;
ALTER TABLE public.yanmar_settlement_units ADD COLUMN IF NOT EXISTS prev_basis text;
ALTER TABLE public.yanmar_settlement_units ADD COLUMN IF NOT EXISTS prev_item_basis text;
ALTER TABLE public.purchase_items DROP CONSTRAINT IF EXISTS purchase_items_price_basis_chk;
ALTER TABLE public.purchase_items ADD CONSTRAINT purchase_items_price_basis_chk CHECK (price_basis IN ('공급가', '포함'));
ALTER TABLE public.part_receipt_items DROP CONSTRAINT IF EXISTS part_receipt_items_price_basis_chk;
ALTER TABLE public.part_receipt_items ADD CONSTRAINT part_receipt_items_price_basis_chk CHECK (price_basis IN ('공급가', '포함'));
ALTER TABLE public.inventory DROP CONSTRAINT IF EXISTS inventory_price_basis_chk;
ALTER TABLE public.inventory ADD CONSTRAINT inventory_price_basis_chk CHECK (price_basis IN ('공급가', '포함'));
ALTER TABLE public.machines DROP CONSTRAINT IF EXISTS machines_price_basis_chk;
ALTER TABLE public.machines ADD CONSTRAINT machines_price_basis_chk CHECK (price_basis IN ('공급가', '포함'));
COMMENT ON COLUMN public.inventory.price_basis IS '매입가 기준: 공급가 / 포함(부가세 포함) / 비어 있으면 기준 모름';
COMMENT ON COLUMN public.machines.price_basis IS '매입가 기준: 공급가 / 포함(부가세 포함) / 비어 있으면 기준 모름';

-- 기준을 아는 함수(매입·입고·정산서)만 app.price_basis 를 켠다. 손으로 고친 매입가는 기준 모름으로 돌아간다
CREATE OR REPLACE FUNCTION public.price_basis_stamp()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
DECLARE _g text := nullif(current_setting('app.price_basis', true), '');
BEGIN
  IF coalesce(NEW.purchase_price, 0) = 0 THEN NEW.price_basis := NULL;
  ELSIF _g IS NOT NULL THEN NEW.price_basis := _g;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.purchase_price IS DISTINCT FROM OLD.purchase_price AND NEW.price_basis IS NOT DISTINCT FROM OLD.price_basis THEN NEW.price_basis := NULL; END IF;
  END IF;
  RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public.price_basis_stamp_item()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO ''
AS $function$
DECLARE _g text := nullif(current_setting('app.price_basis', true), '');
BEGIN
  IF coalesce(NEW.unit_price, 0) = 0 THEN NEW.price_basis := NULL;
  ELSIF _g IS NOT NULL THEN NEW.price_basis := _g;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.unit_price IS DISTINCT FROM OLD.unit_price AND NEW.price_basis IS NOT DISTINCT FROM OLD.price_basis THEN NEW.price_basis := NULL; END IF;
  END IF;
  RETURN NEW;
END $function$;
REVOKE ALL ON FUNCTION public.price_basis_stamp(), public.price_basis_stamp_item() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS aa_price_basis ON public.inventory;
CREATE TRIGGER aa_price_basis BEFORE INSERT OR UPDATE ON public.inventory FOR EACH ROW EXECUTE FUNCTION public.price_basis_stamp();
DROP TRIGGER IF EXISTS aa_price_basis ON public.machines;
CREATE TRIGGER aa_price_basis BEFORE INSERT OR UPDATE ON public.machines FOR EACH ROW EXECUTE FUNCTION public.price_basis_stamp();
DROP TRIGGER IF EXISTS aa_price_basis ON public.purchase_items;
CREATE TRIGGER aa_price_basis BEFORE INSERT OR UPDATE ON public.purchase_items FOR EACH ROW EXECUTE FUNCTION public.price_basis_stamp_item();
DROP TRIGGER IF EXISTS aa_price_basis ON public.part_receipt_items;
CREATE TRIGGER aa_price_basis BEFORE INSERT OR UPDATE ON public.part_receipt_items FOR EACH ROW EXECUTE FUNCTION public.price_basis_stamp_item();

CREATE OR REPLACE FUNCTION public.create_purchase(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _kind text := coalesce(nullif(p->>'kind', ''), 'other');
  _source text := coalesce(nullif(p->>'source', ''), 'manual');
  _date date := coalesce(nullif(p->>'purchase_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _vendor_id uuid := nullif(p->>'vendor_id', '')::uuid;
  _vname text := nullif(btrim(p->>'vendor_name'), '');
  _biz text := nullif(btrim(p->>'business_number'), '');
  _bizd text := nullif(regexp_replace(coalesce(p->>'business_number', ''), '\D', '', 'g'), '');
  _pay text := coalesce(nullif(p->>'payment_method', ''), '외상');
  _branch text := nullif(p->>'branch', '');
  _doc text := nullif(btrim(p->>'doc_number'), '');
  _given_group text := nullif(p->>'expense_group', '');
  _group uuid;
  _own_exp boolean;
  _receive boolean := coalesce((p->>'receive')::boolean, true);
  _id uuid;
  _total bigint;
  _sum bigint := 0;
  _parts_total bigint := 0;
  _item jsonb; _ord bigint; _line int := 0;
  _qty numeric; _price bigint; _amount bigint; _ik text; _n int; _i int;
  _serial text; _mid uuid; _receipt uuid; _model text;
  _parts jsonb := '[]'::jsonb;
  _first text; _count int;
  _vat_mode text := nullif(p->>'vat_mode', '');
  _basis text; _vat bigint := coalesce(nullif(p->>'vat_amount', '')::numeric::bigint, 0);
BEGIN
  IF NOT public.can_manage_purchases() THEN RAISE EXCEPTION '매입을 등록할 권한이 없어요'; END IF;
  IF _kind NOT IN ('parts', 'machine', 'attachment', 'other') THEN RAISE EXCEPTION '매입 종류가 잘못됐어요'; END IF;
  IF _source NOT IN ('manual', 'yanmar', 'statement') THEN RAISE EXCEPTION '매입 출처가 잘못됐어요'; END IF;
  IF _pay NOT IN ('외상', '현금', '계좌이체', '카드', '어음', '기타') THEN RAISE EXCEPTION '결제 방법이 잘못됐어요'; END IF;
  IF _vat_mode IS NOT NULL AND _vat_mode NOT IN ('포함', '별도', '면세', '영세') THEN RAISE EXCEPTION '부가세 구분이 잘못됐어요'; END IF;
  IF jsonb_typeof(p->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'items') = 0 THEN RAISE EXCEPTION '품목을 한 줄 이상 넣어 주세요'; END IF;

  IF _vendor_id IS NULL THEN
    IF _source = 'yanmar' THEN SELECT id INTO _vendor_id FROM public.vendors WHERE name ILIKE '%얀마%' ORDER BY created_at LIMIT 1; END IF;
    IF _vendor_id IS NULL AND _bizd IS NOT NULL THEN
      SELECT id INTO _vendor_id FROM public.vendors WHERE regexp_replace(coalesce(business_number, ''), '\D', '', 'g') = _bizd ORDER BY created_at LIMIT 1;
    END IF;
    IF _vendor_id IS NULL AND _vname IS NOT NULL THEN
      SELECT id INTO _vendor_id FROM public.vendors WHERE lower(btrim(name)) = lower(_vname) ORDER BY created_at LIMIT 1;
    END IF;
    IF _vendor_id IS NULL THEN
      IF _vname IS NULL THEN RAISE EXCEPTION '거래처를 골라 주세요'; END IF;
      INSERT INTO public.vendors (name, business_number, notes) VALUES (_vname, _biz, '매입 등록으로 자동 등록') RETURNING id INTO _vendor_id;
    END IF;
  END IF;
  SELECT name, coalesce(_biz, business_number) INTO _vname, _biz FROM public.vendors WHERE id = _vendor_id;
  IF NOT FOUND THEN RAISE EXCEPTION '거래처를 찾지 못했어요'; END IF;

  SELECT coalesce(sum(round(coalesce(nullif(e->>'amount', '')::numeric,
                     coalesce(nullif(e->>'quantity', '')::numeric, 1) * coalesce(nullif(e->>'unit_price', '')::numeric, 0)))), 0)
    INTO _sum FROM jsonb_array_elements(p->'items') e;
  _total := coalesce(nullif(p->>'total_amount', '')::numeric, _sum)::bigint;
  IF _total < 0 THEN RAISE EXCEPTION '금액이 잘못됐어요'; END IF;
  -- 줄 단가의 기준: 화면이 구분을 보냈으면 그대로, 얀마 명세서는 합계와 견줘서 (보통 공급가), 그 밖은 모름
  _basis := CASE WHEN _vat_mode IN ('면세', '영세') THEN '공급가' WHEN _vat_mode IN ('포함', '별도') THEN '포함'
                 WHEN _source = 'yanmar' AND _vat > 0 THEN CASE WHEN abs(_sum - _total) < abs(_sum - (_total - _vat)) THEN '포함' ELSE '공급가' END
                 WHEN _source = 'yanmar' THEN '공급가' END;
  PERFORM set_config('app.price_basis', coalesce(_basis, ''), true);
  _group := coalesce(_given_group::uuid, gen_random_uuid());
  _own_exp := _given_group IS NULL AND coalesce((p->>'make_expenses')::boolean, true);

  INSERT INTO public.purchases (purchase_date, vendor_id, vendor_name, business_number, kind, source, doc_number, branch,
    supply_amount, vat_amount, total_amount, payment_method, card_id, due_date, tax_invoice, statement_balance,
    file_path, photo_paths, expense_group, owns_expenses, memo, vat_mode)
  VALUES (_date, _vendor_id, _vname, _biz, _kind, _source, _doc, _branch,
    nullif(p->>'supply_amount', '')::numeric::bigint, nullif(p->>'vat_amount', '')::numeric::bigint, _total, _pay,
    nullif(p->>'card_id', '')::uuid, CASE WHEN _pay IN ('외상', '어음') THEN nullif(p->>'due_date', '')::date END,
    coalesce((p->>'tax_invoice')::boolean, false), nullif(p->>'statement_balance', '')::numeric::bigint,
    nullif(p->>'file_path', ''), coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(p->'photo_paths', '[]'::jsonb))), '{}'),
    _group::text, _own_exp, nullif(p->>'memo', ''), _vat_mode)
  RETURNING id INTO _id;

  FOR _item, _ord IN SELECT e, o FROM jsonb_array_elements(p->'items') WITH ORDINALITY AS x(e, o) LOOP
    _ik := coalesce(nullif(_item->>'item_kind', ''),
      CASE _kind WHEN 'parts' THEN '부품' WHEN 'machine' THEN '기계' WHEN 'attachment' THEN '작업기' ELSE '기타' END);
    IF _ik NOT IN ('부품', '기계', '작업기', '기타') THEN RAISE EXCEPTION '%번째 줄 종류가 잘못됐어요', _ord; END IF;
    _qty := coalesce(nullif(_item->>'quantity', '')::numeric, 1);
    IF _qty <= 0 THEN RAISE EXCEPTION '%번째 줄 수량이 0이에요', _ord; END IF;
    _price := round(coalesce(nullif(_item->>'unit_price', '')::numeric, 0));
    _amount := round(coalesce(nullif(_item->>'amount', '')::numeric, _qty * _price));

    IF _ik IN ('기계', '작업기') THEN
      _n := _qty::int;
      IF _n <> _qty OR _n > 50 THEN RAISE EXCEPTION '%번째 줄 대수는 1~50 사이 정수로 적어 주세요', _ord; END IF;
      _model := upper(btrim(coalesce(nullif(_item->>'model', ''), _item->>'name', '')));
      IF _model = '' THEN RAISE EXCEPTION '%번째 줄 모델명을 적어 주세요', _ord; END IF;
      FOR _i IN 1.._n LOOP
        _serial := nullif(btrim(coalesce(_item->'serials'->>(_i - 1), '')), '');
        IF _serial IS NULL THEN
          IF _ik = '기계' AND coalesce(_item->>'manufacturer', '') = '얀마' THEN RAISE EXCEPTION '얀마 기계는 제조번호를 적어야 해요 (%)', _model; END IF;
          _serial := '미확인-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
        END IF;
        BEGIN
          INSERT INTO public.machines (model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price, notes, catalog_id)
          VALUES (_model, _serial, nullif(_item->>'manufacturer', ''), coalesce(nullif(_item->>'classification', ''), '기타'),
                  coalesce(nullif(_item->>'machine_type', ''), '새기계'), '재고중', _date, round(_amount::numeric / _n),
                  concat_ws(' · ', '매입 ' || _vname, _doc), nullif(_item->>'catalog_id', '')::uuid)
          RETURNING id INTO _mid;
        EXCEPTION WHEN unique_violation THEN
          RAISE EXCEPTION '제조번호 %는 이미 등록된 기계예요', _serial;
        END;
        _line := _line + 1;
        INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, name, spec, quantity, unit_price, amount, machine_id, catalog_id, expense_category)
        VALUES (_id, _line, _ik, _model, nullif(_item->>'spec', ''), 1, round(_amount::numeric / _n), round(_amount::numeric / _n), _mid,
                nullif(_item->>'catalog_id', '')::uuid, nullif(_item->>'expense_category', ''));
      END LOOP;
    ELSE
      _line := _line + 1;
      INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, part_code, alt_part_code, name, spec, quantity, unit_price, amount, expense_category)
      VALUES (_id, _line, _ik, nullif(upper(btrim(_item->>'part_code')), ''), nullif(btrim(_item->>'alt_part_code'), ''),
              coalesce(btrim(_item->>'name'), ''), nullif(_item->>'spec', ''), _qty, _price, _amount, nullif(_item->>'expense_category', ''));
      IF _ik = '부품' AND _receive THEN
        IF nullif(btrim(_item->>'part_code'), '') IS NULL THEN RAISE EXCEPTION '%번째 부품 줄에 부품번호가 없어요', _ord; END IF;
        IF round(_qty) <> _qty THEN RAISE EXCEPTION '%번째 부품 줄 수량은 정수로 적어 주세요', _ord; END IF;
        _parts := _parts || jsonb_build_array(jsonb_build_object(
          'line_no', _line, 'part_code', upper(btrim(_item->>'part_code')), 'alt_part_code', nullif(btrim(_item->>'alt_part_code'), ''),
          'part_name', coalesce(nullif(btrim(_item->>'name'), ''), upper(btrim(_item->>'part_code'))), 'quantity', _qty::int,
          'unit_price', _price, 'amount', _amount, 'location', nullif(btrim(_item->>'location'), '')));
        _parts_total := _parts_total + _amount;
      END IF;
    END IF;
  END LOOP;

  IF jsonb_array_length(_parts) > 0 THEN
    PERFORM set_config('app.purchase_link', 'on', true);
    BEGIN
      INSERT INTO public.part_receipts (source, vendor_id, vendor_name, business_number, doc_number, doc_date, branch, status,
        supply_amount, vat_amount, total_amount, expense_group, file_path, notes, created_by, statement_balance, payment_status, photo_paths)
      VALUES (CASE WHEN _source = 'yanmar' THEN 'yanmar' ELSE 'general' END, _vendor_id, _vname, _biz, _doc, _date, coalesce(_branch, '장흥'), 'pending',
        CASE WHEN _kind = 'parts' THEN nullif(p->>'supply_amount', '')::numeric::bigint END,
        CASE WHEN _kind = 'parts' THEN nullif(p->>'vat_amount', '')::numeric::bigint END,
        CASE WHEN _kind = 'parts' THEN _total ELSE _parts_total END,
        _group::text, nullif(p->>'file_path', ''), nullif(p->>'memo', ''), auth.uid(), nullif(p->>'statement_balance', '')::numeric::bigint,
        CASE WHEN _pay = '외상' THEN '외상' ELSE '결제완료' END,
        coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(p->'photo_paths', '[]'::jsonb))), '{}'))
      RETURNING id INTO _receipt;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION '이미 올린 명세서예요 (%). 매입 내역이나 부품 입고에서 확인해 주세요', _doc;
    END;
    PERFORM set_config('app.purchase_link', 'off', true);
    INSERT INTO public.part_receipt_items (receipt_id, line_no, part_code, alt_part_code, part_name, quantity, unit_price, amount, location)
    SELECT _receipt, (e->>'line_no')::int, e->>'part_code', e->>'alt_part_code', e->>'part_name', (e->>'quantity')::int,
           (e->>'unit_price')::bigint, (e->>'amount')::bigint, e->>'location'
      FROM jsonb_array_elements(_parts) e;
    UPDATE public.purchases SET part_receipt_id = _receipt WHERE id = _id;
  END IF;

  PERFORM set_config('app.price_basis', '', true);

  IF _own_exp THEN
    SELECT name, count(*) OVER () INTO _first, _count FROM public.purchase_items WHERE purchase_id = _id ORDER BY line_no LIMIT 1;
    INSERT INTO public.expenses (expense_date, vendor, business_number, category, description, amount, vat, payment_method, branch,
      receipt_path, receipt_group, source, card_id, used_by, notes)
    VALUES (_date, _vname, _biz,
      CASE _kind WHEN 'parts' THEN '부품 매입' WHEN 'machine' THEN '기계 매입' WHEN 'attachment' THEN '작업기 매입'
        ELSE coalesce((SELECT expense_category FROM public.purchase_items WHERE purchase_id = _id AND expense_category IS NOT NULL ORDER BY line_no LIMIT 1), '기타') END,
      concat_ws(' ', CASE WHEN _kind = 'parts' THEN _vname || ' 부품 매입' ELSE _first END, _doc,
        CASE WHEN _count > 1 THEN '(' || _count || (CASE WHEN _kind = 'parts' THEN '품목)' ELSE '줄)' END) END),
      _total, nullif(p->>'vat_amount', '')::numeric, _pay, _branch, nullif(p->>'file_path', ''), _group,
      CASE WHEN _source = 'yanmar' THEN 'yanmar' ELSE 'purchase' END, nullif(p->>'card_id', '')::uuid, nullif(p->>'used_by', ''),
      '매입 관리에서 등록');
  END IF;
  RETURN _id;
END $function$;
CREATE OR REPLACE FUNCTION public.create_purchase_return(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _orig public.purchases;
  _orig_id uuid := nullif(p->>'return_of', '')::uuid;
  _date date := coalesce(nullif(p->>'purchase_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _pay text := coalesce(nullif(p->>'payment_method', ''), '외상');
  _kind text; _vendor_id uuid; _vname text; _biz text; _branch text;
  _receipt_status text; _receipt_id uuid; _received numeric;
  _id uuid; _group uuid := gen_random_uuid();
  _item jsonb; _ord bigint; _line int := 0;
  _qty numeric; _price bigint; _amount bigint; _ik text; _code text; _left numeric;
  _inv public.inventory; _m public.machines;
  _total bigint := 0; _by text := public.my_employee_name();
  _first text; _count int;
  _mode text; _basis text; _supply bigint; _vat bigint; _osum bigint; _osup bigint;
BEGIN
  IF NOT public.can_manage_purchases() THEN RAISE EXCEPTION '반품을 등록할 권한이 없어요'; END IF;
  IF _pay NOT IN ('외상', '현금', '계좌이체', '카드', '어음', '기타') THEN RAISE EXCEPTION '정산 방법이 잘못됐어요'; END IF;
  IF jsonb_typeof(p->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'items') = 0 THEN RAISE EXCEPTION '반품할 품목을 골라 주세요'; END IF;

  IF _orig_id IS NOT NULL THEN
    SELECT * INTO _orig FROM public.purchases WHERE id = _orig_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '원래 매입을 찾지 못했어요'; END IF;
    IF _orig.is_return THEN RAISE EXCEPTION '반품을 다시 반품할 수는 없어요'; END IF;
    _kind := _orig.kind; _vendor_id := _orig.vendor_id; _vname := _orig.vendor_name; _biz := _orig.business_number;
    SELECT id, branch, status INTO _receipt_id, _branch, _receipt_status FROM public.part_receipts WHERE id = _orig.part_receipt_id;
    _branch := coalesce(nullif(p->>'branch', ''), _branch, _orig.branch);
  ELSE
    _kind := coalesce(nullif(p->>'kind', ''), 'other');
    _vendor_id := nullif(p->>'vendor_id', '')::uuid;
    SELECT name, business_number INTO _vname, _biz FROM public.vendors WHERE id = _vendor_id;
    IF _vname IS NULL THEN RAISE EXCEPTION '거래처를 골라 주세요'; END IF;
    _branch := nullif(p->>'branch', '');
  END IF;

  SELECT coalesce(sum(round(coalesce(nullif(e->>'amount', '')::numeric,
                     coalesce(nullif(e->>'quantity', '')::numeric, 1) * coalesce(nullif(e->>'unit_price', '')::numeric, 0)))), 0)
    INTO _total FROM jsonb_array_elements(p->'items') e;
  IF _total < 0 THEN RAISE EXCEPTION '반품 금액이 잘못됐어요'; END IF;

  -- 부가세: 원래 매입의 구분을 이어받는다. 얀마 명세서처럼 줄이 공급가인 매입은 부가세를 더해야 원래 매입과 같은 기준이 된다
  _mode := CASE WHEN _orig_id IS NOT NULL THEN _orig.vat_mode ELSE nullif(p->>'vat_mode', '') END;
  IF _mode IS NOT NULL AND _mode NOT IN ('포함', '별도', '면세', '영세') THEN RAISE EXCEPTION '부가세 구분이 잘못됐어요'; END IF;
  IF _orig_id IS NOT NULL THEN
    SELECT coalesce(sum(amount), 0), max(price_basis) INTO _osum, _basis FROM public.purchase_items WHERE purchase_id = _orig_id;
    _osup := coalesce(_orig.supply_amount, _orig.total_amount - coalesce(_orig.vat_amount, 0));
    IF _mode IS NULL AND coalesce(_orig.vat_amount, 0) > 0 AND _osum > 0 AND abs(_osum - _osup) < abs(_osum - _orig.total_amount) THEN _basis := '공급가';
    ELSIF _mode IS NOT NULL THEN _basis := CASE WHEN _mode IN ('면세', '영세') THEN '공급가' ELSE '포함' END; END IF;
  ELSE _basis := CASE WHEN _mode IN ('면세', '영세') THEN '공급가' WHEN _mode IS NOT NULL THEN '포함' END; END IF;
  -- 원래 매입에 부가세가 안 적혀 있으면(모름) 반품도 모름으로 둔다: 반품에서만 부가세를 빼면 순액이 틀어진다
  IF _orig_id IS NOT NULL AND _orig.vat_amount IS NULL AND _mode IS DISTINCT FROM '면세' AND _mode IS DISTINCT FROM '영세' THEN _supply := NULL; _vat := NULL;
  ELSIF _mode IN ('면세', '영세') OR (_mode IS NULL AND _orig_id IS NOT NULL AND _orig.vat_amount = 0) THEN _supply := _total; _vat := 0;
  ELSIF _basis = '공급가' THEN _supply := _total; _vat := round(_total * 0.1); _total := _supply + _vat;
  ELSE _supply := round(_total / 1.1); _vat := _total - _supply; END IF;

  INSERT INTO public.purchases (purchase_date, vendor_id, vendor_name, business_number, kind, source, doc_number, branch,
    supply_amount, vat_amount, vat_mode, total_amount, payment_method, tax_invoice, photo_paths, expense_group, owns_expenses, memo, is_return, return_of)
  VALUES (_date, _vendor_id, _vname, _biz, _kind, 'manual', nullif(btrim(p->>'doc_number'), ''), _branch,
    _supply, _vat, _mode, _total, _pay, coalesce((p->>'tax_invoice')::boolean, false),
    coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(p->'photo_paths', '[]'::jsonb))), '{}'),
    _group::text, true, nullif(p->>'memo', ''), true, _orig_id)
  RETURNING id INTO _id;

  FOR _item, _ord IN SELECT e, o FROM jsonb_array_elements(p->'items') WITH ORDINALITY AS x(e, o) LOOP
    _ik := coalesce(nullif(_item->>'item_kind', ''), '기타');
    _qty := coalesce(nullif(_item->>'quantity', '')::numeric, 1);
    IF _qty <= 0 THEN RAISE EXCEPTION '%번째 줄 수량이 0이에요', _ord; END IF;
    _price := round(coalesce(nullif(_item->>'unit_price', '')::numeric, 0));
    _amount := round(coalesce(nullif(_item->>'amount', '')::numeric, _qty * _price));
    _line := _line + 1;

    IF _ik = '부품' THEN
      _code := upper(btrim(coalesce(_item->>'part_code', '')));
      IF _code = '' THEN RAISE EXCEPTION '%번째 줄 부품번호가 없어요', _ord; END IF;
      IF round(_qty) <> _qty THEN RAISE EXCEPTION '%번째 줄 수량은 정수로 적어 주세요', _ord; END IF;
      IF _orig_id IS NOT NULL THEN
        IF _receipt_status = 'pending' THEN
          RAISE EXCEPTION '아직 입고 전인 부품이에요. 부품 입고에서 「안 들어옴」으로 하거나 매입을 지워 주세요';
        END IF;
        IF _receipt_status = 'cancelled' THEN
          RAISE EXCEPTION '입고를 취소한 매입이라 재고에 들어온 부품이 없어요';
        END IF;
        IF _receipt_id IS NOT NULL THEN
          SELECT coalesce(sum(ri.received_qty), 0) INTO _received
            FROM public.part_receipt_items ri
           WHERE ri.receipt_id = _receipt_id AND ri.status = 'received' AND upper(ri.part_code) = _code;
        ELSE
          SELECT coalesce(sum(i.quantity), 0) INTO _received
            FROM public.purchase_items i WHERE i.purchase_id = _orig_id AND upper(i.part_code) = _code;
        END IF;
        SELECT _received - coalesce(sum(i.quantity), 0) INTO _left
          FROM public.purchase_items i JOIN public.purchases pu ON pu.id = i.purchase_id
         WHERE pu.return_of = _orig_id AND pu.is_return AND upper(i.part_code) = _code;
        IF _qty > _left THEN RAISE EXCEPTION '% 반품은 %개까지 할 수 있어요 (실제로 받은 수량 기준)', _code, greatest(_left, 0); END IF;
      END IF;
      SELECT * INTO _inv FROM public.inventory WHERE branch = coalesce(_branch, '장흥') AND upper(part_code) = _code FOR UPDATE;
      IF NOT FOUND OR coalesce(_inv.quantity, 0) < _qty THEN
        RAISE EXCEPTION '% 창고 % 재고가 %개뿐이에요 (반품 %개)', coalesce(_branch, '장흥'), _code, coalesce(_inv.quantity, 0), _qty;
      END IF;
      UPDATE public.inventory SET quantity = coalesce(quantity, 0) - _qty::int WHERE id = _inv.id;
      INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason, adjusted_by)
      VALUES (_inv.branch, _inv.part_code, _inv.part_name, coalesce(_inv.quantity, 0), coalesce(_inv.quantity, 0) - _qty::int, -_qty::int,
              '매입 반품 → ' || _vname, _by);
      INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, part_code, name, quantity, unit_price, amount)
      VALUES (_id, _line, '부품', _code, coalesce(nullif(btrim(_item->>'name'), ''), _inv.part_name, _code), _qty, _price, _amount);

    ELSIF _ik IN ('기계', '작업기') THEN
      SELECT * INTO _m FROM public.machines WHERE id = nullif(_item->>'machine_id', '')::uuid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '%번째 줄 기계를 찾지 못했어요 (이미 반품했을 수 있어요)', _ord; END IF;
      IF _m.status IS DISTINCT FROM '재고중' THEN RAISE EXCEPTION '% (%)는 재고가 아니라 반품할 수 없어요', _m.model_name, _m.serial_number; END IF;
      INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, name, spec, quantity, unit_price, amount, catalog_id)
      VALUES (_id, _line, _ik, _m.model_name, _m.serial_number, 1, _amount, _amount, _m.catalog_id);
      BEGIN
        DELETE FROM public.machines WHERE id = _m.id;
      EXCEPTION WHEN foreign_key_violation THEN
        RAISE EXCEPTION '% (%)에 수리 등 기록이 있어 반품 처리할 수 없어요', _m.model_name, _m.serial_number;
      END;

    ELSE
      INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, name, quantity, unit_price, amount, expense_category)
      VALUES (_id, _line, '기타', coalesce(nullif(btrim(_item->>'name'), ''), '반품'), _qty, _price, _amount, nullif(_item->>'expense_category', ''));
    END IF;
  END LOOP;

  UPDATE public.purchase_items SET price_basis = _basis WHERE purchase_id = _id AND unit_price <> 0;
  SELECT name, count(*) OVER () INTO _first, _count FROM public.purchase_items WHERE purchase_id = _id ORDER BY line_no LIMIT 1;
  INSERT INTO public.expenses (expense_date, vendor, business_number, category, description, amount, vat, payment_method, branch, receipt_group, source, notes)
  VALUES (_date, _vname, _biz,
    CASE _kind WHEN 'parts' THEN '부품 매입' WHEN 'machine' THEN '기계 매입' WHEN 'attachment' THEN '작업기 매입' ELSE '기타' END,
    concat_ws(' ', '반품', _first, CASE WHEN _count > 1 THEN '외 ' || (_count - 1) END),
    -_total, -_vat, _pay, _branch, _group, 'purchase', '매입 반품 (매입 관리)');
  RETURN _id;
END $function$;
CREATE OR REPLACE FUNCTION public.receive_part_receipt(_receipt_id uuid, _items jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  _r public.part_receipts;
  _it public.part_receipt_items;
  _in jsonb;
  _qty integer;
  _loc text;
  _name text;
  _sales integer;
  _prev integer;
  _new integer;
  _added integer := 0;
  _received integer := 0;
  _missing integer := 0;
  _left integer;
BEGIN
  SELECT * INTO _r FROM public.part_receipts WHERE id = _receipt_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '입고 문서를 찾을 수 없어요'; END IF;
  IF _r.status IN ('done','cancelled') THEN RAISE EXCEPTION '이미 끝난 입고예요'; END IF;
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION '입고할 줄을 한 개 이상 골라주세요';
  END IF;

  FOR _in IN SELECT * FROM jsonb_array_elements(_items) LOOP
    SELECT * INTO _it FROM public.part_receipt_items
     WHERE id = (_in->>'id')::uuid AND receipt_id = _receipt_id FOR UPDATE;
    IF NOT FOUND OR _it.status <> 'pending' THEN CONTINUE; END IF;

    _qty := GREATEST(0, COALESCE((_in->>'received_qty')::int, _it.quantity));
    _loc := NULLIF(trim(COALESCE(_in->>'location', _it.location, '')), '');
    _name := COALESCE(NULLIF(trim(_in->>'part_name'), ''), NULLIF(_it.part_name, ''), _it.part_code);
    _sales := NULLIF(_in->>'sales_price', '')::int;

    IF _qty = 0 THEN
      UPDATE public.part_receipt_items SET status = 'missing', received_qty = 0, received_by = auth.uid(), received_at = now()
       WHERE id = _it.id;
      _missing := _missing + 1;
      CONTINUE;
    END IF;

    PERFORM set_config('app.price_basis', CASE WHEN _it.unit_price > 0 THEN coalesce(_it.price_basis, '') ELSE '' END, true);
    SELECT quantity INTO _prev FROM public.inventory
     WHERE branch = _r.branch AND part_code = _it.part_code FOR UPDATE;

    IF FOUND THEN
      UPDATE public.inventory
         SET quantity = COALESCE(quantity, 0) + _qty,
             location_main = COALESCE(_loc, location_main),
             purchase_price = CASE WHEN _it.unit_price > 0 THEN _it.unit_price::int ELSE purchase_price END,
             part_name = CASE WHEN COALESCE(part_name, '') = '' OR part_name = part_code THEN _name ELSE part_name END
       WHERE branch = _r.branch AND part_code = _it.part_code
       RETURNING quantity INTO _new;
      _prev := COALESCE(_prev, 0);
    ELSE
      INSERT INTO public.inventory (branch, part_code, alt_part_code, part_name, quantity, purchase_price, sales_price, location_main, min_stock)
      VALUES (_r.branch, _it.part_code, _it.alt_part_code, _name, _qty, NULLIF(_it.unit_price, 0)::int, _sales, _loc, 1)
      RETURNING quantity INTO _new;
      _prev := 0;
      _added := _added + 1;
    END IF;

    PERFORM set_config('app.price_basis', '', true);

    INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason)
    VALUES (_r.branch, _it.part_code, _name, _prev, _new, _qty,
            '입고 ' || COALESCE(_r.doc_number, COALESCE(_r.vendor_name, '거래처')) );

    UPDATE public.part_receipt_items
       SET status = 'received', received_qty = _qty, received_location = _loc, part_name = _name,
           received_by = auth.uid(), received_at = now()
     WHERE id = _it.id;
    _received := _received + 1;
  END LOOP;

  SELECT count(*) INTO _left FROM public.part_receipt_items WHERE receipt_id = _receipt_id AND status = 'pending';
  UPDATE public.part_receipts
     SET status = CASE WHEN _left = 0 THEN 'done' ELSE 'partial' END,
         completed_by = CASE WHEN _left = 0 THEN auth.uid() ELSE completed_by END,
         completed_at = CASE WHEN _left = 0 THEN now() ELSE completed_at END
   WHERE id = _receipt_id;

  RETURN jsonb_build_object('received', _received, 'missing', _missing, 'new_parts', _added, 'left', _left);
END;
$function$;
CREATE OR REPLACE FUNCTION public.set_purchase_vat_mode(p_id uuid, p_mode text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _p public.purchases; _old text; _fo numeric; _fn numeric; _it record;
  _eu bigint; _ea bigint; _nu bigint; _na bigint; _parts bigint := 0;
  _base bigint; _supply bigint; _vat bigint; _total bigint;
  _en int; _esum bigint; _e record; _left bigint; _k int := 0; _amt bigint; _exp boolean := false;
BEGIN
  IF NOT public.can_manage_purchases() THEN RAISE EXCEPTION '매입을 고칠 권한이 없어요'; END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('포함', '별도', '면세', '영세') THEN RAISE EXCEPTION '부가세 구분을 골라 주세요'; END IF;
  SELECT * INTO _p FROM public.purchases WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '매입을 찾지 못했어요'; END IF;
  IF _p.is_return THEN RAISE EXCEPTION '반품 전표는 부가세 구분을 바꿀 수 없어요. 원래 매입을 고친 뒤 반품을 다시 해 주세요'; END IF;
  IF EXISTS (SELECT 1 FROM public.purchases r WHERE r.return_of = p_id) THEN
    RAISE EXCEPTION '반품한 적이 있는 매입이라 부가세 구분을 바꿀 수 없어요. 반품을 먼저 지워 주세요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.yanmar_settlement_units u JOIN public.purchase_items i ON i.id = u.purchase_item_id WHERE i.purchase_id = p_id) THEN
    RAISE EXCEPTION '얀마 정산서와 이어진 매입이에요. 정산서에서 고쳐 주세요';
  END IF;
  _old := coalesce(_p.vat_mode, '포함');
  IF _old = p_mode THEN RAISE EXCEPTION '이미 「부가세 %」로 적혀 있어요', p_mode; END IF;
  _fo := CASE WHEN _old = '별도' THEN 1.1 ELSE 1 END;
  _fn := CASE WHEN p_mode = '별도' THEN 1.1 ELSE 1 END;

  PERFORM set_config('app.price_basis', CASE WHEN p_mode IN ('면세', '영세') THEN '공급가' ELSE '포함' END, true);
  FOR _it IN SELECT * FROM public.purchase_items WHERE purchase_id = p_id ORDER BY line_no FOR UPDATE LOOP
    _eu := round(_it.unit_price / _fo);
    _ea := round(_it.amount / _fo);
    _nu := round(_eu * _fn);
    _na := CASE WHEN _fn = 1 THEN _ea ELSE round(_it.quantity * _nu) END;
    UPDATE public.purchase_items SET unit_price = _nu, amount = _na WHERE id = _it.id;
    -- 이 매입으로 들어온 기계: 매입가를 누가 고치지 않았을 때만 따라간다
    IF _it.machine_id IS NOT NULL THEN
      UPDATE public.machines SET purchase_price = _na WHERE id = _it.machine_id AND purchase_price = _it.amount;
    END IF;
    IF _p.part_receipt_id IS NOT NULL AND _it.item_kind = '부품' THEN
      UPDATE public.part_receipt_items SET unit_price = _nu, amount = _na
       WHERE receipt_id = _p.part_receipt_id AND line_no = _it.line_no AND unit_price = _it.unit_price;
      IF FOUND THEN _parts := _parts + _na; END IF;
      -- 이미 입고한 줄: 재고 매입가가 아직 그 단가면 같이 고친다
      UPDATE public.inventory inv SET purchase_price = _nu
        FROM public.part_receipt_items ri JOIN public.part_receipts r ON r.id = ri.receipt_id
       WHERE ri.receipt_id = _p.part_receipt_id AND ri.line_no = _it.line_no AND ri.status = 'received'
         AND inv.branch = r.branch AND inv.part_code = ri.part_code AND inv.purchase_price = _it.unit_price;
    END IF;
  END LOOP;
  PERFORM set_config('app.price_basis', '', true);

  -- 합계는 화면에서 보던 매입 합계에서 다시 계산한다 (별도였으면 공급가액이 적은 금액)
  _base := CASE WHEN _old = '별도' THEN coalesce(_p.supply_amount, round(_p.total_amount / 1.1)) ELSE _p.total_amount END;
  IF p_mode = '별도' THEN _supply := _base; _vat := round(_base * 0.1); _total := _base + _vat;
  ELSIF p_mode = '포함' THEN _total := _base; _supply := round(_base / 1.1); _vat := _total - _supply;
  ELSE _total := _base; _supply := _base; _vat := 0; END IF;

  UPDATE public.purchases SET vat_mode = p_mode, supply_amount = _supply, vat_amount = _vat, total_amount = _total, updated_at = now()
   WHERE id = p_id;

  IF _p.part_receipt_id IS NOT NULL THEN
    UPDATE public.part_receipts SET
        supply_amount = CASE WHEN _p.kind = 'parts' THEN _supply ELSE supply_amount END,
        vat_amount = CASE WHEN _p.kind = 'parts' THEN _vat ELSE vat_amount END,
        total_amount = CASE WHEN _p.kind = 'parts' THEN _total WHEN _parts > 0 THEN _parts ELSE total_amount END
     WHERE id = _p.part_receipt_id;
  END IF;

  -- 지출 관리 줄: 이 매입 금액 그대로 잡힌 영수증일 때만 같이 바꾼다 (여러 줄이면 나눠서)
  IF _p.expense_group IS NOT NULL THEN
    SELECT count(*), coalesce(sum(amount), 0) INTO _en, _esum FROM public.expenses WHERE receipt_group::text = _p.expense_group;
    IF _en > 0 AND _esum = _p.total_amount AND _esum <> 0 THEN
      _left := _total;
      FOR _e IN SELECT id, amount, quantity, unit_price FROM public.expenses WHERE receipt_group::text = _p.expense_group ORDER BY amount, id LOOP
        _k := _k + 1;
        _amt := CASE WHEN _k = _en THEN _left ELSE round(_e.amount * _total::numeric / _esum) END;
        _left := _left - _amt;
        UPDATE public.expenses SET amount = _amt,
            vat = CASE WHEN p_mode IN ('면세', '영세') THEN 0 WHEN _en = 1 THEN _vat ELSE _amt - round(_amt / 1.1) END,
            unit_price = CASE WHEN coalesce(_e.quantity, 0) > 0 AND _e.unit_price IS NOT NULL AND round(_e.quantity * _e.unit_price) = _e.amount
                              THEN round(_amt / _e.quantity) ELSE unit_price END
         WHERE id = _e.id;
      END LOOP;
      _exp := true;
    END IF;
  END IF;

  RETURN jsonb_build_object('mode', p_mode, 'old_mode', _old, 'supply', _supply, 'vat', _vat, 'total', _total, 'old_total', _p.total_amount,
    'expenses', CASE WHEN _exp THEN _en ELSE 0 END);
END $function$;
CREATE OR REPLACE FUNCTION public.transfer_parts(_from text, _to text, _items jsonb, _memo text DEFAULT NULL::text, _by_name text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  _tid uuid;
  _it jsonb;
  _code text;
  _qty int;
  _loc text;
  _src public.inventory%ROWTYPE;
  _dst public.inventory%ROWTYPE;
  _dst_new int;
BEGIN
  IF _from IS NULL OR _to IS NULL OR _from = _to THEN
    RAISE EXCEPTION '보내는 창고와 받는 창고가 달라야 해요';
  END IF;
  IF _items IS NULL OR jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION '옮길 부품이 없어요';
  END IF;
  INSERT INTO public.part_transfers (from_branch, to_branch, memo, moved_by_name)
  VALUES (_from, _to, NULLIF(btrim(_memo), ''), NULLIF(btrim(_by_name), ''))
  RETURNING id INTO _tid;
  FOR _it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    _code := btrim(_it->>'part_code');
    _qty := (_it->>'quantity')::int;
    _loc := NULLIF(btrim(coalesce(_it->>'to_location', '')), '');
    IF _code IS NULL OR _code = '' OR _qty IS NULL OR _qty <= 0 THEN
      RAISE EXCEPTION '부품번호와 수량(1개 이상)을 확인해 주세요';
    END IF;
    SELECT * INTO _src FROM public.inventory WHERE branch = _from AND part_code = _code FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION '% 창고에 % 재고가 없어요', _from, _code;
    END IF;
    IF coalesce(_src.quantity, 0) < _qty THEN
      RAISE EXCEPTION '% 창고 % 재고가 %개뿐이에요 (옮기려는 수량 %개)', _from, _code, coalesce(_src.quantity, 0), _qty;
    END IF;
    UPDATE public.inventory SET quantity = coalesce(quantity, 0) - _qty WHERE id = _src.id;
    SELECT * INTO _dst FROM public.inventory WHERE branch = _to AND part_code = _code FOR UPDATE;
    IF FOUND THEN
      _dst_new := coalesce(_dst.quantity, 0) + _qty;
      UPDATE public.inventory
         SET quantity = _dst_new,
             location_main = CASE WHEN _loc IS NOT NULL THEN _loc ELSE location_main END,
             location_sub = CASE WHEN _loc IS NOT NULL THEN NULL ELSE location_sub END
       WHERE id = _dst.id;
    ELSE
      _dst_new := _qty;
      PERFORM set_config('app.price_basis', coalesce(_src.price_basis, ''), true);
      INSERT INTO public.inventory (branch, part_code, alt_part_code, part_name, part_name_en, quantity, purchase_price, sales_price, location_main, min_stock)
      VALUES (_to, _src.part_code, _src.alt_part_code, _src.part_name, _src.part_name_en, _qty, _src.purchase_price, _src.sales_price, _loc, 1);
      PERFORM set_config('app.price_basis', '', true);
    END IF;
    INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason, adjusted_by)
    VALUES (_from, _code, _src.part_name, coalesce(_src.quantity, 0), coalesce(_src.quantity, 0) - _qty, -_qty, '창고 이동 → ' || _to, _by_name),
           (_to, _code, _src.part_name, _dst_new - _qty, _dst_new, _qty, '창고 이동 ← ' || _from, _by_name);
    INSERT INTO public.part_transfer_items (transfer_id, part_code, part_name, quantity, from_qty_after, to_qty_after, to_location)
    VALUES (_tid, _code, _src.part_name, _qty, coalesce(_src.quantity, 0) - _qty, _dst_new, _loc);
  END LOOP;
  RETURN _tid;
END;
$function$;
CREATE OR REPLACE FUNCTION public.apply_yanmar_settlement_line(p_line uuid, p_machines uuid[], p_overwrite boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  _l record; _m record; _it record; _n int := coalesce(array_length(p_machines, 1), 0);
  _other int; _supply bigint; _total bigint; _priced int := 0; _kept int := 0; _items int := 0;
  _pids uuid[] := '{}'; _pid uuid; _price_set boolean; _item_set boolean; _prev_unit bigint; _prev_amount bigint; _item uuid;
BEGIN
  IF NOT (public._can_view_accounting() AND public.can_manage_purchases()) THEN
    RAISE EXCEPTION '세무·마감과 매입 관리 권한이 모두 있어야 기계를 이을 수 있어요';
  END IF;
  SELECT l.*, s.cash_due_on INTO _l
    FROM public.yanmar_settlement_lines l JOIN public.yanmar_settlements s ON s.id = l.settlement_id
   WHERE l.id = p_line
     FOR UPDATE OF l;  -- 같은 줄을 두 사람이 한꺼번에 이으면 뒤 사람은 여기서 기다렸다가 이은 대수를 다시 센다
  IF NOT FOUND THEN RAISE EXCEPTION '정산서 줄을 찾지 못했어요'; END IF;
  IF _l.kind <> 'machine' OR coalesce(_l.qty, 0) <= 0 THEN RAISE EXCEPTION '대수가 있는 기계 줄만 기계를 이을 수 있어요'; END IF;
  IF _n = 0 THEN RAISE EXCEPTION '이을 기계를 골라 주세요'; END IF;
  IF (SELECT count(DISTINCT x) FROM unnest(p_machines) x) <> _n THEN RAISE EXCEPTION '같은 기계를 두 번 골랐어요'; END IF;
  SELECT count(*) INTO _other FROM public.yanmar_settlement_units WHERE line_id = p_line AND NOT (machine_id = ANY(p_machines));
  IF _other + _n > _l.qty THEN
    RAISE EXCEPTION '정산서는 %대인데 이미 이은 것까지 %대를 골랐어요', _l.qty, _other + _n;
  END IF;
  _supply := round(_l.supply::numeric / _l.qty);
  _total := round(_l.vat_incl::numeric / _l.qty);
  IF _supply <= 0 OR _supply > 2147483647 THEN RAISE EXCEPTION '공급가를 먼저 맞게 적어 주세요'; END IF;

  -- 고칠 수 있는 매입 전표를 먼저, 늘 같은 순서로 잠근다 (전표 → 기계 → 품목)
  PERFORM 1 FROM public.purchases pu
    WHERE pu.id IN (SELECT i.purchase_id FROM public.purchase_items i WHERE i.machine_id = ANY(p_machines))
      AND pu.vendor_name ~* '얀마|yanmar' AND NOT pu.is_return
    ORDER BY pu.id FOR UPDATE;

  FOR _m IN SELECT m.id, m.model_name, m.purchase_price, m.price_basis FROM public.machines m WHERE m.id = ANY(p_machines) ORDER BY m.id FOR UPDATE LOOP
    IF EXISTS (SELECT 1 FROM public.yanmar_settlement_units u WHERE u.machine_id = _m.id AND u.line_id <> p_line) THEN
      RAISE EXCEPTION '% 기계는 다른 정산서 줄에 이미 이어져 있어요. 그쪽 연결을 먼저 풀어 주세요', _m.model_name;
    END IF;
    IF EXISTS (SELECT 1 FROM public.yanmar_settlement_units u WHERE u.machine_id = _m.id) THEN
      CONTINUE;  -- 이 줄에 이미 이은 기계는 그대로
    END IF;
    _price_set := coalesce(_m.purchase_price, 0) <= 1 OR (p_overwrite AND _m.purchase_price IS DISTINCT FROM _supply);
    IF _price_set THEN
      PERFORM set_config('app.price_basis', '공급가', true);
      UPDATE public.machines SET purchase_price = _supply::int WHERE id = _m.id;
      PERFORM set_config('app.price_basis', '', true);
      _priced := _priced + 1;
    ELSE
      _kept := _kept + 1;
    END IF;

    _item := NULL; _item_set := false; _prev_unit := NULL; _prev_amount := NULL;
    SELECT i.id, i.unit_price, i.amount, i.quantity, i.purchase_id, i.price_basis INTO _it
      FROM public.purchase_items i JOIN public.purchases pu ON pu.id = i.purchase_id
     WHERE i.machine_id = _m.id AND i.item_kind IN ('기계', '작업기') AND pu.vendor_name ~* '얀마|yanmar' AND NOT pu.is_return
       AND NOT EXISTS (SELECT 1 FROM public.yanmar_settlement_units u WHERE u.purchase_item_id = i.id)
     ORDER BY pu.purchase_date DESC LIMIT 1;
    IF FOUND THEN
      _item := _it.id;
      IF coalesce(_it.amount, 0) <= 1 OR (p_overwrite AND _it.amount IS DISTINCT FROM round(_total * _it.quantity)) THEN
        _prev_unit := _it.unit_price; _prev_amount := _it.amount; _item_set := true;
        PERFORM set_config('app.price_basis', '포함', true);
        UPDATE public.purchase_items SET unit_price = _total, amount = round(_total * quantity) WHERE id = _it.id;
        PERFORM set_config('app.price_basis', '', true);
        _pids := _pids || _it.purchase_id; _items := _items + 1;
      END IF;
    END IF;

    INSERT INTO public.yanmar_settlement_units (line_id, machine_id, purchase_item_id, unit_supply, unit_total, price_set, prev_price, item_set, prev_item_unit, prev_item_amount, prev_basis, prev_item_basis)
    VALUES (p_line, _m.id, _item, _supply, _total, _price_set, CASE WHEN _price_set THEN _m.purchase_price END, _item_set, _prev_unit, _prev_amount,
            CASE WHEN _price_set THEN _m.price_basis END, CASE WHEN _item_set THEN _it.price_basis END);
  END LOOP;
  IF (SELECT count(*) FROM public.machines WHERE id = ANY(p_machines)) <> _n THEN RAISE EXCEPTION '고른 기계 중 없는 것이 있어요'; END IF;

  FOR _pid IN SELECT DISTINCT x FROM unnest(_pids) x ORDER BY x LOOP
    PERFORM public._yanmar_purchase_retotal(_pid, _l.due_bill_on, _l.cash_due_on);
  END LOOP;
  RETURN jsonb_build_object('machines', _n, 'machines_priced', _priced, 'machines_kept', _kept, 'items', _items,
    'unit_supply', _supply, 'unit_total', _total);
END $function$;
CREATE OR REPLACE FUNCTION public.unlink_yanmar_settlement_unit(p_machine uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _u record; _restored boolean := false; _item_restored boolean := false; _pid uuid;
BEGIN
  IF NOT (public._can_view_accounting() AND public.can_manage_purchases()) THEN
    RAISE EXCEPTION '세무·마감과 매입 관리 권한이 모두 있어야 연결을 풀 수 있어요';
  END IF;
  PERFORM 1 FROM public.purchases pu
    WHERE pu.id IN (SELECT i.purchase_id FROM public.yanmar_settlement_units u JOIN public.purchase_items i ON i.id = u.purchase_item_id WHERE u.machine_id = p_machine)
    ORDER BY pu.id FOR UPDATE;
  DELETE FROM public.yanmar_settlement_units WHERE machine_id = p_machine RETURNING * INTO _u;
  IF NOT FOUND THEN RAISE EXCEPTION '이어 둔 기계가 아니에요'; END IF;
  IF _u.price_set THEN
    PERFORM set_config('app.price_basis', coalesce(_u.prev_basis, ''), true);
    UPDATE public.machines SET purchase_price = _u.prev_price::int WHERE id = p_machine AND purchase_price = _u.unit_supply;
    _restored := FOUND;
    PERFORM set_config('app.price_basis', '', true);
  END IF;
  IF _u.item_set AND _u.purchase_item_id IS NOT NULL THEN
    PERFORM set_config('app.price_basis', coalesce(_u.prev_item_basis, ''), true);
    UPDATE public.purchase_items SET unit_price = coalesce(_u.prev_item_unit, 0), amount = coalesce(_u.prev_item_amount, 0)
     WHERE id = _u.purchase_item_id AND unit_price = _u.unit_total
     RETURNING purchase_id INTO _pid;
    PERFORM set_config('app.price_basis', '', true);
    IF _pid IS NOT NULL THEN
      _item_restored := true;
      PERFORM public._yanmar_purchase_retotal(_pid, NULL, NULL);
    END IF;
  END IF;
  RETURN jsonb_build_object('price_restored', _restored, 'item_restored', _item_restored);
END $function$;
CREATE OR REPLACE FUNCTION public.inventory_moves_log()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _who text;
  _kind text := CASE WHEN current_setting('app.restoring', true) = 'on' THEN '되살림' END;
BEGIN
  _who := CASE WHEN _uid IS NULL THEN NULL ELSE public._actor_name(_uid) END;
  IF TG_OP = 'INSERT' THEN
    IF coalesce(NEW.quantity, 0) <> 0 THEN
      INSERT INTO public.inventory_moves (op, branch, part_code, part_name, qty, qty_after, ref_cost, cost_basis, kind, actor, actor_name)
      VALUES ('insert', NEW.branch, NEW.part_code, NEW.part_name, NEW.quantity, NEW.quantity,
              public._inv_ref_cost(NEW.part_code, NEW.purchase_price), CASE WHEN coalesce(NEW.purchase_price, 0) <> 0 THEN NEW.price_basis ELSE '공급가' END, _kind, _uid, _who);
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF coalesce(OLD.quantity, 0) <> 0 THEN
      INSERT INTO public.inventory_moves (op, branch, part_code, part_name, qty, qty_after, ref_cost, actor, actor_name)
      VALUES ('delete', OLD.branch, OLD.part_code, OLD.part_name, -OLD.quantity, 0,
              public._inv_ref_cost(OLD.part_code, OLD.purchase_price), _uid, _who);
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.branch IS DISTINCT FROM OLD.branch OR NEW.part_code IS DISTINCT FROM OLD.part_code THEN
    -- 지점·부품번호를 바꾼 수정: 옛 칸에서 빼고 새 칸에 넣는다
    IF coalesce(OLD.quantity, 0) <> 0 THEN
      INSERT INTO public.inventory_moves (op, branch, part_code, part_name, qty, qty_after, ref_cost, actor, actor_name)
      VALUES ('rekey', OLD.branch, OLD.part_code, OLD.part_name, -OLD.quantity, 0,
              public._inv_ref_cost(OLD.part_code, OLD.purchase_price), _uid, _who);
    END IF;
    IF coalesce(NEW.quantity, 0) <> 0 THEN
      INSERT INTO public.inventory_moves (op, branch, part_code, part_name, qty, qty_after, ref_cost, actor, actor_name)
      VALUES ('rekey', NEW.branch, NEW.part_code, NEW.part_name, NEW.quantity, NEW.quantity,
              public._inv_ref_cost(NEW.part_code, NEW.purchase_price), _uid, _who);
    END IF;
  ELSIF coalesce(NEW.quantity, 0) <> coalesce(OLD.quantity, 0) THEN
    INSERT INTO public.inventory_moves (op, branch, part_code, part_name, qty, qty_after, ref_cost, cost_basis, kind, actor, actor_name)
    VALUES ('update', NEW.branch, NEW.part_code, NEW.part_name, coalesce(NEW.quantity, 0) - coalesce(OLD.quantity, 0), coalesce(NEW.quantity, 0),
            public._inv_ref_cost(NEW.part_code, NEW.purchase_price), CASE WHEN coalesce(NEW.purchase_price, 0) <> 0 THEN NEW.price_basis ELSE '공급가' END, _kind, _uid, _who);
  END IF;
  RETURN NEW;
END $function$;

-- A-8 재고 기계 수리에 쓴 부품: 매출원가(출고)가 아니라 「기계」 묶음 (그 기계의 원가로 간다)
CREATE OR REPLACE FUNCTION public._inv_kind(p_reason text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT CASE
    WHEN p_reason IS NULL THEN NULL
    WHEN p_reason LIKE '입고%' THEN '입고'
    WHEN p_reason LIKE '매입 반품 취소%' THEN '매입 반품 취소'
    WHEN p_reason LIKE '매입 반품%' THEN '매입 반품'
    WHEN p_reason LIKE '부품 판매 취소%' THEN '판매 취소'
    WHEN p_reason LIKE '부품 판매%' THEN '판매'
    WHEN p_reason LIKE '창고 이동%' THEN '창고 이동'
    WHEN p_reason LIKE '보험수리 부품 취소%' THEN '보험수리 취소'
    WHEN p_reason LIKE '보험수리 부품%' THEN '보험수리'
    WHEN p_reason LIKE '거래 입력 반품%' THEN '거래 입력 반품'
    WHEN p_reason LIKE '거래 입력 취소%' THEN '거래 입력 취소'
    WHEN p_reason LIKE '거래 입력%' THEN '거래 입력'
    ELSE '조정'
  END
$function$;
CREATE OR REPLACE FUNCTION public._inv_group(p_kind text, p_op text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT CASE
    WHEN p_op = 'opening' THEN '기초'
    WHEN p_kind IN ('입고', '매입 반품', '매입 반품 취소') THEN '매입'
    WHEN p_kind IN ('판매', '판매 취소', '수리', '거래 입력', '거래 입력 반품', '거래 입력 취소', '보험수리', '보험수리 취소') THEN '출고'
    WHEN p_kind = '재고 기계 수리' THEN '기계'
    WHEN p_kind = '창고 이동' THEN '이동'
    ELSE '조정'
  END
$function$;
CREATE OR REPLACE FUNCTION public.repair_parts_label_moves()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _old_code text; _new_code text;
  _old_branch text; _new_branch text;
  _rid uuid; _stock boolean;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT p.part_number INTO _old_code FROM public.parts p WHERE p.id = OLD.part_id;
    _old_branch := OLD.branch; _rid := OLD.repair_id;
  END IF;
  IF TG_OP IN ('UPDATE', 'INSERT') THEN
    SELECT p.part_number INTO _new_code FROM public.parts p WHERE p.id = NEW.part_id;
    _new_branch := NEW.branch; _rid := NEW.repair_id;
  END IF;

  IF TG_OP = 'UPDATE' AND _old_code IS NOT DISTINCT FROM _new_code AND _old_branch IS NOT DISTINCT FROM _new_branch
     AND OLD.quantity IS NOT DISTINCT FROM NEW.quantity
     AND coalesce(OLD.is_imported, false) = coalesce(NEW.is_imported, false) THEN
    DELETE FROM public.inventory_moves WHERE id IN (
      SELECT m.id FROM public.inventory_moves m
       WHERE m.tx = txid_current() AND m.kind IS NULL AND m.op = 'update' AND m.adj_id IS NULL
         AND m.part_code = _new_code AND m.branch = _new_branch AND m.qty IN (NEW.quantity, -NEW.quantity)
       ORDER BY m.id DESC LIMIT 2);
    RETURN NEW;
  END IF;

  -- 재고 기계를 고치는 데 쓴 부품은 매출원가가 아니라 그 기계의 원가다 (수리를 지우는 중이면 전에 적은 줄을 보고 안다)
  SELECT r.stock_repair INTO _stock FROM public.repairs r WHERE r.id = _rid;
  IF NOT FOUND THEN _stock := EXISTS (SELECT 1 FROM public.inventory_moves x WHERE x.ref_type = 'repair' AND x.ref_id = _rid AND x.kind = '재고 기계 수리'); END IF;
  UPDATE public.inventory_moves m
     SET kind = CASE WHEN _stock THEN '재고 기계 수리' ELSE '수리' END, reason = CASE WHEN m.qty < 0 THEN '수리 부품' ELSE '수리 부품 되돌림' END,
         ref_type = 'repair', ref_id = _rid
   WHERE m.tx = txid_current() AND m.kind IS NULL AND m.op = 'update' AND m.adj_id IS NULL
     AND ((m.part_code = _old_code AND m.branch = _old_branch) OR (m.part_code = _new_code AND m.branch = _new_branch));
  RETURN coalesce(NEW, OLD);
END $function$;

CREATE OR REPLACE FUNCTION public.repairs_stock_relabel()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  UPDATE public.inventory_moves SET kind = CASE WHEN NEW.stock_repair THEN '재고 기계 수리' ELSE '수리' END
   WHERE ref_type = 'repair' AND ref_id = NEW.id AND kind IN ('수리', '재고 기계 수리');
  RETURN NULL;
END $function$;
REVOKE ALL ON FUNCTION public.repairs_stock_relabel() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_repairs_stock_relabel ON public.repairs;
CREATE TRIGGER zz_repairs_stock_relabel AFTER UPDATE ON public.repairs FOR EACH ROW
  WHEN (NEW.stock_repair IS DISTINCT FROM OLD.stock_repair) EXECUTE FUNCTION public.repairs_stock_relabel();
CREATE INDEX IF NOT EXISTS inventory_moves_ref_idx ON public.inventory_moves (ref_id) WHERE ref_type = 'repair';

DROP FUNCTION IF EXISTS public.inventory_ledger(date, date, text);
CREATE OR REPLACE FUNCTION public.inventory_ledger(p_from date, p_to date, p_branch text DEFAULT NULL::text)
 RETURNS TABLE(branch text, part_code text, part_name text, open_qty integer, open_amt bigint, in_qty integer, in_amt bigint, out_qty integer, out_amt bigint, move_qty integer, move_amt bigint, adj_qty integer, adj_amt bigint, close_qty integer, close_amt bigint, reval_amt bigint, avg_cost numeric, mach_qty integer, mach_amt bigint, basis text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN RAISE EXCEPTION '기간을 다시 골라 주세요'; END IF;
  RETURN QUERY
  WITH v AS (
    SELECT * FROM public._inv_valued_moves(p_to) x WHERE p_branch IS NULL OR x.branch = p_branch
  ), o AS (
    SELECT DISTINCT ON (v.branch, v.part_code) v.branch, v.part_code, v.qty_after AS q, v.avg_after AS a
      FROM v WHERE v.move_date < p_from OR v.op = 'opening'
     ORDER BY v.branch, v.part_code, v.at DESC, v.id DESC
  ), c AS (
    SELECT DISTINCT ON (v.branch, v.part_code) v.branch, v.part_code, v.part_name, v.qty_after AS q, v.avg_after AS a
      FROM v ORDER BY v.branch, v.part_code, v.at DESC, v.id DESC
  ), g AS (
    SELECT v.branch, v.part_code,
           coalesce(sum(v.qty) FILTER (WHERE v.grp = '매입'), 0) AS iq, coalesce(sum(v.amount) FILTER (WHERE v.grp = '매입'), 0) AS ia,
           coalesce(-sum(v.qty) FILTER (WHERE v.grp = '출고'), 0) AS oq, coalesce(-sum(v.amount) FILTER (WHERE v.grp = '출고'), 0) AS oa,
           coalesce(-sum(v.qty) FILTER (WHERE v.grp = '기계'), 0) AS hq, coalesce(-sum(v.amount) FILTER (WHERE v.grp = '기계'), 0) AS ha,
           coalesce(sum(v.qty) FILTER (WHERE v.grp = '이동'), 0) AS mq, coalesce(sum(v.amount) FILTER (WHERE v.grp = '이동'), 0) AS ma,
           coalesce(sum(v.qty) FILTER (WHERE v.grp = '조정'), 0) AS jq, coalesce(sum(v.amount) FILTER (WHERE v.grp = '조정'), 0) AS ja
      FROM v WHERE v.move_date >= p_from AND v.op <> 'opening'
     GROUP BY v.branch, v.part_code
  )
  SELECT c.branch, c.part_code, coalesce(i.part_name::text, c.part_name),
         coalesce(o.q, 0)::integer, round(coalesce(o.q, 0) * coalesce(o.a, 0))::bigint,
         coalesce(g.iq, 0)::integer, coalesce(g.ia, 0)::bigint,
         coalesce(g.oq, 0)::integer, coalesce(g.oa, 0)::bigint,
         coalesce(g.mq, 0)::integer, coalesce(g.ma, 0)::bigint,
         coalesce(g.jq, 0)::integer, coalesce(g.ja, 0)::bigint,
         c.q::integer, round(c.q * coalesce(c.a, 0))::bigint,
         (round(c.q * coalesce(c.a, 0)) - round(coalesce(o.q, 0) * coalesce(o.a, 0))
           - coalesce(g.ia, 0) + coalesce(g.oa, 0) + coalesce(g.ha, 0) - coalesce(g.ma, 0) - coalesce(g.ja, 0))::bigint,
         round(c.a, 2), coalesce(g.hq, 0)::integer, coalesce(g.ha, 0)::bigint,
         CASE WHEN coalesce(i.purchase_price, 0) <> 0 THEN i.price_basis WHEN c.a IS NOT NULL AND i.part_code IS NOT NULL THEN '공급가' END
    FROM c
    LEFT JOIN o ON o.branch = c.branch AND o.part_code = c.part_code
    LEFT JOIN g ON g.branch = c.branch AND g.part_code = c.part_code
    LEFT JOIN public.inventory i ON i.branch = c.branch AND i.part_code = c.part_code
   WHERE coalesce(o.q, 0) <> 0 OR c.q <> 0 OR g.branch IS NOT NULL
   ORDER BY c.part_code, c.branch;
END $function$;
REVOKE ALL ON FUNCTION public.inventory_ledger(date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inventory_ledger(date, date, text) TO authenticated, service_role;

-- A-7 월마감 잠금: 대출 기록, 얀마 정산서, 조기결제 내역
CREATE OR REPLACE FUNCTION public.loan_events_close_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF TG_OP <> 'INSERT' AND public._is_closed_date(OLD.event_date)
     AND (TG_OP = 'DELETE' OR (NEW.loan_id, NEW.kind, NEW.event_date, NEW.amount, NEW.base_rate, NEW.spread, NEW.applied_rate, NEW.new_maturity)
            IS DISTINCT FROM (OLD.loan_id, OLD.kind, OLD.event_date, OLD.amount, OLD.base_rate, OLD.spread, OLD.applied_rate, OLD.new_maturity)) THEN
    PERFORM public._close_refuse(OLD.event_date, '대출 기록은');
  END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.event_date IS DISTINCT FROM OLD.event_date) THEN
    IF public._is_closed_date(NEW.event_date) THEN PERFORM public._close_refuse(NEW.event_date, '대출 기록은'); END IF;
  END IF;
  RETURN coalesce(NEW, OLD);
END $function$;
REVOKE ALL ON FUNCTION public.loan_events_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_loan_events_close_guard ON public.loan_events;
CREATE TRIGGER zz_loan_events_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.loan_events FOR EACH ROW EXECUTE FUNCTION public.loan_events_close_guard();

-- 정산서는 다음 달 10일쯤 온다: 마감할 때 이미 있던 것만 잠그고, 마감한 뒤에 처음 올리는 것은 받는다
CREATE OR REPLACE FUNCTION public._is_closed_sheet(p_month date, p_created timestamptz)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT public._is_closed_date((date_trunc('month', p_month) + interval '1 month - 1 day')::date)
     AND coalesce(p_created, now()) <= coalesce((SELECT closed_at FROM public.ledger_settings WHERE id = 1), now())
$function$;
REVOKE ALL ON FUNCTION public._is_closed_sheet(date, timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.yanmar_sheets_close_guard()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE _month date; _at timestamptz; _same boolean := false; _what text;
BEGIN
  IF TG_TABLE_NAME = 'yanmar_settlements' THEN
    _month := OLD.settle_month; _at := OLD.created_at; _what := '얀마 정산서는';
    IF TG_OP = 'UPDATE' THEN
      _same := (NEW.settle_month, NEW.branch, NEW.carry_over, NEW.bill_cash_fee, NEW.e_bill_issue_on, NEW.cash_due_on, NEW.adjustments)
               IS NOT DISTINCT FROM (OLD.settle_month, OLD.branch, OLD.carry_over, OLD.bill_cash_fee, OLD.e_bill_issue_on, OLD.cash_due_on, OLD.adjustments);
    END IF;
  ELSIF TG_TABLE_NAME = 'yanmar_settlement_lines' THEN
    SELECT s.settle_month, s.created_at INTO _month, _at FROM public.yanmar_settlements s WHERE s.id = CASE WHEN TG_OP = 'INSERT' THEN NEW.settlement_id ELSE OLD.settlement_id END;
    _what := '얀마 정산서는';
    IF TG_OP = 'UPDATE' THEN
      _same := (NEW.settlement_id, NEW.kind, NEW.qty, NEW.unit_price, NEW.supply, NEW.vat_incl, NEW.incentives, NEW.cash_fee, NEW.deduct_bill, NEW.deduct_cash, NEW.due_bill, NEW.due_bill_on, NEW.due_cash)
               IS NOT DISTINCT FROM (OLD.settlement_id, OLD.kind, OLD.qty, OLD.unit_price, OLD.supply, OLD.vat_incl, OLD.incentives, OLD.cash_fee, OLD.deduct_bill, OLD.deduct_cash, OLD.due_bill, OLD.due_bill_on, OLD.due_cash);
    END IF;
  ELSIF TG_TABLE_NAME = 'yanmar_early_statements' THEN
    _month := OLD.statement_month; _at := OLD.created_at; _what := '조기결제 내역은';
    IF TG_OP = 'UPDATE' THEN
      _same := (NEW.branch, NEW.statement_month, NEW.fee_total) IS NOT DISTINCT FROM (OLD.branch, OLD.statement_month, OLD.fee_total);
    END IF;
  ELSE
    SELECT s.statement_month, s.created_at INTO _month, _at FROM public.yanmar_early_statements s WHERE s.id = CASE WHEN TG_OP = 'INSERT' THEN NEW.statement_id ELSE OLD.statement_id END;
    IF _month IS NULL AND TG_OP <> 'INSERT' THEN _month := OLD.paid_on; _at := OLD.created_at; END IF;
    _what := '조기결제 내역은';
    IF TG_OP = 'UPDATE' THEN
      _same := (NEW.bill_id, NEW.statement_id, NEW.method, NEW.paid_on, NEW.amount, NEW.months, NEW.rate, NEW.fee)
               IS NOT DISTINCT FROM (OLD.bill_id, OLD.statement_id, OLD.method, OLD.paid_on, OLD.amount, OLD.months, OLD.rate, OLD.fee);
    END IF;
  END IF;
  IF NOT _same AND _month IS NOT NULL AND public._is_closed_sheet(_month, _at) THEN
    PERFORM public._close_refuse((date_trunc('month', _month) + interval '1 month - 1 day')::date, _what);
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $function$;
REVOKE ALL ON FUNCTION public.yanmar_sheets_close_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zz_yanmar_settlements_close_guard ON public.yanmar_settlements;
CREATE TRIGGER zz_yanmar_settlements_close_guard BEFORE UPDATE OR DELETE ON public.yanmar_settlements FOR EACH ROW EXECUTE FUNCTION public.yanmar_sheets_close_guard();
DROP TRIGGER IF EXISTS zz_yanmar_settlement_lines_close_guard ON public.yanmar_settlement_lines;
CREATE TRIGGER zz_yanmar_settlement_lines_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.yanmar_settlement_lines FOR EACH ROW EXECUTE FUNCTION public.yanmar_sheets_close_guard();
DROP TRIGGER IF EXISTS zz_yanmar_early_statements_close_guard ON public.yanmar_early_statements;
CREATE TRIGGER zz_yanmar_early_statements_close_guard BEFORE UPDATE OR DELETE ON public.yanmar_early_statements FOR EACH ROW EXECUTE FUNCTION public.yanmar_sheets_close_guard();
DROP TRIGGER IF EXISTS zz_yanmar_bill_payments_close_guard ON public.yanmar_bill_payments;
CREATE TRIGGER zz_yanmar_bill_payments_close_guard BEFORE INSERT OR UPDATE OR DELETE ON public.yanmar_bill_payments FOR EACH ROW EXECUTE FUNCTION public.yanmar_sheets_close_guard();

-- ───────────────────────── 수리 거래명세서: 이 수리 값이 얼마나 남았는지 ─────────────────────────
-- 0067 뒤로 수리마다 미수 줄이 따로 없다. 이 수리에 이어진 입금·할인과, 청구한 분(미수 함께면 대표) 계정의 지금 잔액을 같이 돌려준다.
--  state: posted 장부에 있음 · before 전환일 전 · stock 재고 기계 · none 청구할 고객 없음
CREATE OR REPLACE FUNCTION public.repair_settlement(p_repair uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE _r record; _acc uuid; _charged bigint; _paid bigint; _disc bigint;
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION '직원만 볼 수 있어요'; END IF;
  SELECT id, repair_date, coalesce(stock_repair, false) AS stock INTO _r FROM public.repairs WHERE id = p_repair;
  IF NOT FOUND THEN RAISE EXCEPTION '수리를 찾지 못했어요. 지워졌는지 확인해 주세요'; END IF;
  IF _r.stock THEN RETURN jsonb_build_object('state', 'stock'); END IF;
  SELECT (array_agg(customer_id))[1], coalesce(sum(total_amount), 0) INTO _acc, _charged
    FROM public.ledger_entries WHERE book = 'app' AND origin_type = 'repair' AND origin_id = p_repair;
  IF _acc IS NULL THEN RETURN jsonb_build_object('state', CASE WHEN _r.repair_date < public.ledger_switch_date() THEN 'before' ELSE 'none' END); END IF;
  SELECT coalesce(sum(amount) FILTER (WHERE NOT coalesce(is_discount, false)), 0), coalesce(sum(amount) FILTER (WHERE is_discount), 0) INTO _paid, _disc
    FROM public.finance_payments WHERE origin_type = 'repair' AND origin_id = p_repair;
  RETURN jsonb_build_object('state', 'posted', 'charged', _charged, 'paid', _paid, 'discount', _disc, 'owed', public._ledger_balance(_acc));
END $function$;
REVOKE ALL ON FUNCTION public.repair_settlement(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.repair_settlement(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';


-- 0143의 _company_sales 에 보험수리(origin_type 'insurance')의 업무·지점을 더한 것. 나머지는 그대로
CREATE OR REPLACE FUNCTION public._company_sales(p_from date, p_to date)
 RETURNS TABLE(line_id uuid, d date, src text, customer_id uuid, origin text, origin_id uuid, item text, spec text, qty numeric, tax_type text, supply bigint, vat bigint, total bigint, company_id uuid, how text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  WITH s AS (SELECT public.ledger_switch_date() AS d),
  l AS MATERIALIZED (
    SELECT e.* FROM public.ledger_entries e, s
     WHERE e.kind = 'sale' AND coalesce(e.total_amount, 0) <> 0 AND e.entry_date BETWEEN p_from AND p_to
       AND ((e.book = 'new' AND e.entry_date < s.d) OR (e.book = 'app' AND e.entry_date >= s.d))
       AND coalesce(e.item_name, '') NOT LIKE '환불 지급%'),
  -- 거래마다 _company_of 와 같은 답을 한꺼번에 낸다(반년치 수천 건을 하나씩 부르면 느리다). 고칠 때 둘을 같이 고친다: companySplitSql.test.ts 가 비교한다
  t AS MATERIALIZED (SELECT DISTINCT ON (x.origin_type, x.origin_id) x.* FROM (
         SELECT origin_type, origin_id, customer_id, sum(total_amount)::bigint AS total, min(entry_date) AS d,
                bool_or(item_code IS NOT NULL) OR NOT bool_or(item_name ~ '^(공임|출장)') AS parts, min(stock_branch) AS sb
           FROM l WHERE book = 'app' AND origin_id IS NOT NULL AND origin_type <> 'machine' GROUP BY 1, 2, 3) x ORDER BY x.origin_type, x.origin_id, x.total DESC),
  b AS MATERIALIZED (
    SELECT t.*, pk.company_id AS pick_c, CASE WHEN pk.company_id IS NULL THEN public._company_of_sale_invoice(t.customer_id, t.total, t.d) END AS inv_c,
           CASE t.origin_type WHEN 'repair' THEN '수리' WHEN 'part_sale' THEN '부품 판매' WHEN 'insurance' THEN '보험수리' WHEN 'slip' THEN CASE WHEN t.parts THEN '부품 판매' ELSE '수리' END END AS scope,
           CASE t.origin_type WHEN 'repair' THEN coalesce(rb.branch, public._staff_branch(r.technician)) WHEN 'part_sale' THEN ps.branch WHEN 'insurance' THEN ir.branch WHEN 'slip' THEN t.sb END AS branch,
           coalesce(r.repair_date, ps.sale_date, t.d) AS on_date
      FROM t LEFT JOIN public.company_picks pk ON pk.origin = t.origin_type AND pk.ref_id = t.origin_id
      LEFT JOIN public.repairs r ON t.origin_type = 'repair' AND r.id = t.origin_id LEFT JOIN public.part_sales ps ON t.origin_type = 'part_sale' AND ps.id = t.origin_id LEFT JOIN public.insurance_repairs ir ON t.origin_type = 'insurance' AND ir.id = t.origin_id
      LEFT JOIN LATERAL (SELECT rp.branch FROM public.repair_parts rp WHERE t.origin_type = 'repair' AND rp.repair_id = t.origin_id GROUP BY rp.branch ORDER BY count(*) DESC, rp.branch LIMIT 1) rb ON true),
  ru AS MATERIALIZED (SELECT x.scope, x.branch, x.on_date, public._company_rule(x.scope, x.branch, x.on_date) AS c FROM (SELECT DISTINCT scope, branch, on_date FROM b WHERE scope IS NOT NULL AND pick_c IS NULL AND inv_c IS NULL) x),
  o AS MATERIALIZED (
    SELECT b.origin_type, b.origin_id, coalesce(b.pick_c, b.inv_c, ru.c) AS company_id, CASE WHEN b.pick_c IS NOT NULL THEN '직접' WHEN b.inv_c IS NOT NULL THEN '계산서' WHEN ru.c IS NOT NULL THEN '규칙' ELSE '확인 필요' END AS how
      FROM b LEFT JOIN ru ON b.pick_c IS NULL AND b.inv_c IS NULL AND ru.scope = b.scope AND ru.branch IS NOT DISTINCT FROM b.branch AND ru.on_date = b.on_date
    UNION ALL
    SELECT x.origin_type, x.origin_id, c.company_id, c.how FROM (SELECT DISTINCT origin_type, origin_id FROM l WHERE book = 'app' AND origin_type = 'machine' AND origin_id IS NOT NULL) x, LATERAL public._company_of('machine', x.origin_id) c),
  m AS MATERIALIZED (SELECT x.customer_id, x.entry_date, public._company_rule(CASE WHEN x.labor THEN '수리' ELSE '부품 판매' END, cu.branch, x.entry_date) AS rule_c,
                            public._company_of_sale_invoice(x.customer_id, x.total, x.entry_date) AS inv_c
          FROM (SELECT customer_id, entry_date, bool_or(item_name ~ '^(공임|출장)') AS labor, sum(total_amount)::bigint AS total FROM l WHERE book = 'new' GROUP BY 1, 2) x
          LEFT JOIN public.customers cu ON cu.id = x.customer_id)
  SELECT l.id, l.entry_date, CASE WHEN l.book = 'app' THEN 'app' ELSE 'mj' END, l.customer_id, l.origin_type, l.origin_id, l.item_name, l.spec, l.quantity,
         coalesce(l.tax_type, CASE WHEN coalesce(l.vat_amount, 0) <> 0 THEN '과세' ELSE '영세' END), coalesce(l.supply_amount, 0), coalesce(l.vat_amount, 0), l.total_amount,
         CASE WHEN l.book = 'app' THEN o.company_id ELSE coalesce(m.inv_c, m.rule_c) END,
         CASE WHEN l.book = 'app' THEN coalesce(o.how, '확인 필요') WHEN m.inv_c IS NOT NULL THEN '계산서' WHEN m.rule_c IS NOT NULL THEN '규칙' ELSE '확인 필요' END
    FROM l LEFT JOIN o ON l.book = 'app' AND o.origin_type = l.origin_type AND o.origin_id = l.origin_id
           LEFT JOIN m ON l.book = 'new' AND m.customer_id = l.customer_id AND m.entry_date = l.entry_date
$function$;

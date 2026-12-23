-- 거래 원장: 잘못 올린 거래를 다른 고객 장부로 옮기기 + 되돌리기, 장부 전환일 바꾸기 미리보기
-- 천년경영 줄(전환일 전)은 원장 줄을, CSGM 줄은 그 거래(수리·부품 판매·거래 입력·직접 입력·입금)를 옮긴다.
-- 옮긴 기록은 남아서 되돌릴 수 있고, 천년경영 원장을 다시 가져와도 옮긴 상태가 이어진다.

CREATE TABLE IF NOT EXISTS public.ledger_moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_customer uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  to_customer uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  keep_tag boolean NOT NULL DEFAULT true,
  amount bigint NOT NULL DEFAULT 0,
  line_count int NOT NULL DEFAULT 0,
  first_date date,
  last_date date,
  note text CHECK (note IS NULL OR char_length(note) <= 200),
  moved_by uuid,
  moved_by_name text,
  moved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  undone_by uuid,
  undone_by_name text,
  undone_at timestamptz
);
CREATE INDEX IF NOT EXISTS ledger_moves_from_idx ON public.ledger_moves (from_customer);
CREATE INDEX IF NOT EXISTS ledger_moves_to_idx ON public.ledger_moves (to_customer);

CREATE TABLE IF NOT EXISTS public.ledger_move_lines (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  move_id uuid NOT NULL REFERENCES public.ledger_moves(id) ON DELETE CASCADE,
  -- mj = 천년경영 줄, carry = 같이 고친 전기이월, 나머지 = CSGM 거래 (origin_id)
  kind text NOT NULL CHECK (kind IN ('mj', 'carry', 'repair', 'part_sale', 'slip', 'manual', 'payment')),
  source_key text,
  origin_id uuid,
  entry_date date,
  label text,
  amount bigint NOT NULL DEFAULT 0,
  -- 옮기기 전 값
  prev_customer_id uuid,
  prev_ref uuid,
  prev_code text,
  new_code text,
  before_amount bigint,
  after_amount bigint
);
CREATE INDEX IF NOT EXISTS ledger_move_lines_move_idx ON public.ledger_move_lines (move_id);
CREATE INDEX IF NOT EXISTS ledger_move_lines_key_idx ON public.ledger_move_lines (source_key) WHERE source_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS ledger_move_lines_origin_idx ON public.ledger_move_lines (origin_id) WHERE origin_id IS NOT NULL;

ALTER TABLE public.ledger_moves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_move_lines ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "staff read ledger moves" ON public.ledger_moves;
CREATE POLICY "staff read ledger moves" ON public.ledger_moves FOR SELECT TO authenticated USING ((SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "staff read ledger move lines" ON public.ledger_move_lines;
CREATE POLICY "staff read ledger move lines" ON public.ledger_move_lines FOR SELECT TO authenticated USING ((SELECT public.is_staff((SELECT auth.uid()))));
REVOKE ALL ON public.ledger_moves, public.ledger_move_lines FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ledger_moves, public.ledger_move_lines TO authenticated;
GRANT ALL ON public.ledger_moves, public.ledger_move_lines TO service_role;

/* ── 도우미 ─────────────────────────────────────────── */

CREATE OR REPLACE FUNCTION public._ledger_delta(p_kind text, p_total bigint, p_paid bigint, p_discount bigint)
RETURNS bigint LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE WHEN p_kind = 'sale' THEN coalesce(p_total, 0) ELSE 0 END - coalesce(p_paid, 0) - coalesce(p_discount, 0)
$$;

/** 고객 거래 원장 잔액 */
CREATE OR REPLACE FUNCTION public._ledger_balance(p_customer uuid)
RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT coalesce((SELECT f.amount - f.paid_amount FROM public.finance_records f WHERE f.customer_id = p_customer AND f.source_type = 'ledger'), 0)
$$;

/**
 * 옮긴 줄 뒤에 오는 전기이월(천년경영 파일 첫머리 잔액)을 맞춘다. p_sign: 보낸 쪽 -1, 받은 쪽 +1.
 * 이월은 앞 잔액 + 그 사이 거래와 같아야 하므로
 *  - 옮긴 뒤 계산과 같으면 천년경영에서도 이미 옮긴 것 → 그대로 (잔액이 안 바뀐다)
 *  - 옮기기 전 계산과 같으면 아직 안 옮긴 것 → 옮긴 금액만큼 이월을 고친다
 *  - 둘 다 아니면 사람에게 묻는다 (p_state done = 이미 옮겼다, not_done = 아직이다)
 */
CREATE OR REPLACE FUNCTION public._ledger_carry_fix(p_move uuid, p_customer uuid, p_code text, p_sign int, p_state text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _min date; _pd date; _pt bigint := 0; _pending bigint := 0;
  _c record; _run bigint; _moved bigint; _cum bigint; _gap bigint; _after bigint; _how text; _out jsonb := '[]'::jsonb;
BEGIN
  SELECT min(entry_date) INTO _min FROM public.ledger_move_lines
   WHERE move_id = p_move AND kind = 'mj' AND (CASE WHEN p_sign < 0 THEN prev_code ELSE new_code END) IS NOT DISTINCT FROM p_code;
  IF _min IS NULL THEN RETURN _out; END IF;
  SELECT entry_date, total_amount INTO _pd, _pt FROM public.ledger_entries
   WHERE book = 'new' AND customer_id = p_customer AND legacy_customer_code IS NOT DISTINCT FROM p_code AND kind = 'carry' AND entry_date <= _min
   ORDER BY entry_date DESC, created_at DESC LIMIT 1;
  FOR _c IN
    SELECT DISTINCT ON (entry_date) source_key, entry_date, total_amount FROM public.ledger_entries
     WHERE book = 'new' AND customer_id = p_customer AND legacy_customer_code IS NOT DISTINCT FROM p_code AND kind = 'carry' AND entry_date > _min
     ORDER BY entry_date, created_at DESC
  LOOP
    SELECT coalesce(sum(public._ledger_delta(kind, total_amount, paid_amount, discount_amount)), 0) INTO _run FROM public.ledger_entries
     WHERE book = 'new' AND customer_id = p_customer AND legacy_customer_code IS NOT DISTINCT FROM p_code AND kind <> 'carry'
       AND entry_date < _c.entry_date AND (_pd IS NULL OR entry_date >= _pd);
    SELECT coalesce(sum(amount), 0) INTO _moved FROM public.ledger_move_lines
     WHERE move_id = p_move AND kind = 'mj' AND (CASE WHEN p_sign < 0 THEN prev_code ELSE new_code END) IS NOT DISTINCT FROM p_code
       AND entry_date < _c.entry_date AND (_pd IS NULL OR entry_date >= _pd);
    _cum := _pending + p_sign * _moved;
    _gap := _c.total_amount - (coalesce(_pt, 0) + _run);
    _after := _c.total_amount;
    IF _cum <> 0 THEN
      _how := CASE WHEN _gap = 0 THEN 'already'
                   WHEN _gap = -_cum THEN 'adjusted'
                   WHEN p_state = 'not_done' THEN 'adjusted'
                   WHEN p_state = 'done' THEN 'already'
                   ELSE 'ask' END;
      IF _how = 'adjusted' THEN
        _after := _c.total_amount + _cum;
        INSERT INTO public.ledger_move_lines (move_id, kind, source_key, entry_date, label, amount, prev_customer_id, prev_code, new_code, before_amount, after_amount)
        VALUES (p_move, 'carry', _c.source_key, _c.entry_date, '전기이월', _cum, p_customer, p_code, p_code, _c.total_amount, _after);
        UPDATE public.ledger_entries SET total_amount = _after WHERE source_key = _c.source_key;
      END IF;
      _out := _out || jsonb_build_object('side', CASE WHEN p_sign < 0 THEN 'from' ELSE 'to' END, 'date', _c.entry_date,
                                         'before', _c.total_amount, 'after', _after, 'how', _how);
    END IF;
    _pending := _after - _c.total_amount;
    _pd := _c.entry_date;
    _pt := _after;
  END LOOP;
  RETURN _out;
END $$;

/** 입금 한 건을 다른 고객 계정으로 (입금 문자에서 승인한 것은 거절) */
CREATE OR REPLACE FUNCTION public._ledger_move_payment(p_move uuid, p_payment uuid, p_from uuid, p_to uuid)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _p record; _acc uuid;
BEGIN
  SELECT id, amount, paid_date, method, is_discount INTO _p FROM public.finance_payments WHERE id = p_payment FOR UPDATE;
  IF NOT FOUND THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_move_lines WHERE move_id = p_move AND kind = 'payment' AND origin_id = p_payment) THEN RETURN 0; END IF;
  IF EXISTS (SELECT 1 FROM public.bank_deposits d WHERE d.allocations @> jsonb_build_array(jsonb_build_object('payment_id', p_payment))) THEN
    RAISE EXCEPTION '입금 문자에서 승인한 입금이에요. 미수금 관리 → 입금 확인 「처리됨」에서 되돌린 뒤 맞는 고객으로 다시 승인해 주세요';
  END IF;
  INSERT INTO public.ledger_move_lines (move_id, kind, origin_id, entry_date, label, amount, prev_customer_id)
  VALUES (p_move, 'payment', p_payment, _p.paid_date, CASE WHEN _p.is_discount THEN '할인' ELSE '입금' || coalesce('(' || nullif(_p.method, '') || ')', '') END, -_p.amount, p_from);
  _acc := public._refresh_customer_account(p_to, true);
  UPDATE public.finance_payments SET finance_id = _acc WHERE id = p_payment;
  RETURN -_p.amount;
END $$;

/* ── 옮기기 ─────────────────────────────────────────── */

CREATE OR REPLACE FUNCTION public._ledger_move(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _from uuid := nullif(p->>'from_customer', '')::uuid;
  _to uuid := nullif(p->>'to_customer', '')::uuid;
  _tag boolean := coalesce((p->>'keep_tag')::boolean, true);
  _state text := coalesce(nullif(p->>'mj_state', ''), 'auto');
  _note text := nullif(left(btrim(coalesce(p->>'note', '')), 200), '');
  _s date := public.ledger_switch_date();
  _move uuid := gen_random_uuid();
  _keys text[]; _name text; _head text; _code text; _n int; _r record; _pay record; _prev uuid; _carry jsonb := '[]'::jsonb;
  _fb bigint; _tb bigint;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 거래를 옮길 수 있어요'; END IF;
  IF _from IS NULL OR _to IS NULL THEN RAISE EXCEPTION '옮길 고객을 골라 주세요'; END IF;
  IF _from = _to THEN RAISE EXCEPTION '지금 고객과 같은 고객이에요. 다른 고객을 골라 주세요'; END IF;
  IF _state NOT IN ('auto', 'done', 'not_done') THEN RAISE EXCEPTION '다시 골라 주세요'; END IF;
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
  IF EXISTS (SELECT 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) AND origin_type = 'machine') THEN
    RAISE EXCEPTION '기계 판매는 그 기계 화면에서 고쳐 주세요 (판매 취소 뒤 맞는 고객에게 다시 판매 처리)';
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
     WHERE e.book = 'app' AND e.customer_id = _from AND e.origin_type <> 'payment'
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

  -- 3) 입금·할인 (같은 입금전표는 함께)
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
            FROM public.ledger_move_lines WHERE move_id = _move AND kind <> 'carry') s
   WHERE m.id = _move;
  RETURN (SELECT jsonb_build_object('move_id', _move, 'amount', m.amount, 'line_count', m.line_count,
            'from', jsonb_build_object('before', _fb, 'after', public._ledger_balance(_from)),
            'to', jsonb_build_object('before', _tb, 'after', public._ledger_balance(_to)),
            'carry', _carry, 'ask', EXISTS (SELECT 1 FROM jsonb_array_elements(_carry) c WHERE c->>'how' = 'ask'))
            FROM public.ledger_moves m WHERE m.id = _move);
END $$;

/** p: from_customer, to_customer, keys[원장 줄 source_key], keep_tag, note, mj_state(auto|done|not_done), dry(미리보기) */
CREATE OR REPLACE FUNCTION public.move_ledger_lines(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _res jsonb; _dry boolean := coalesce((p->>'dry')::boolean, false);
BEGIN
  BEGIN
    _res := public._ledger_move(p);
    IF _dry THEN RAISE EXCEPTION 'dry' USING ERRCODE = 'ZZDRY'; END IF;
  EXCEPTION WHEN SQLSTATE 'ZZDRY' THEN
    RETURN (_res - 'move_id') || jsonb_build_object('dry', true); -- 옮긴 것은 모두 되돌아갔고 계산 결과만 남는다
  END;
  IF (_res->>'ask')::boolean THEN
    RAISE EXCEPTION '천년경영에서도 이 거래를 이미 옮겼는지 골라 주세요' USING HINT = 'ledger_move_ask';
  END IF;
  RETURN _res;
END $$;

/* ── 되돌리기 ─────────────────────────────────────────── */

CREATE OR REPLACE FUNCTION public.undo_ledger_move(p_move uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _m public.ledger_moves; _l record; _n int; _back int := 0; _skip int := 0; _acc uuid;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 되돌릴 수 있어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
  SELECT * INTO _m FROM public.ledger_moves WHERE id = p_move FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '옮긴 기록을 찾지 못했어요'; END IF;
  IF _m.undone_at IS NOT NULL THEN RAISE EXCEPTION '이미 되돌린 기록이에요'; END IF;
  IF _m.from_customer IS NULL OR _m.to_customer IS NULL THEN RAISE EXCEPTION '고객이 지워져서 되돌릴 수 없어요'; END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_move_lines a JOIN public.ledger_move_lines b ON b.move_id <> a.move_id AND (b.source_key = a.source_key OR b.origin_id = a.origin_id)
               JOIN public.ledger_moves m ON m.id = b.move_id AND m.undone_at IS NULL AND m.moved_at > _m.moved_at
              WHERE a.move_id = p_move) THEN
    RAISE EXCEPTION '이 거래를 그 뒤에 또 옮겼어요. 나중에 옮긴 기록부터 되돌려 주세요';
  END IF;
  UPDATE public.ledger_moves SET undone_at = clock_timestamp(), undone_by = auth.uid(), undone_by_name = public._actor_name(auth.uid()) WHERE id = p_move;

  FOR _l IN SELECT * FROM public.ledger_move_lines WHERE move_id = p_move ORDER BY id LOOP
    _n := 0;
    IF _l.kind = 'mj' THEN
      UPDATE public.ledger_entries SET customer_id = _m.from_customer, for_customer_id = _l.prev_ref, legacy_customer_code = _l.prev_code
       WHERE source_key = _l.source_key AND customer_id = _m.to_customer;
      GET DIAGNOSTICS _n = ROW_COUNT;
    ELSIF _l.kind = 'carry' THEN
      UPDATE public.ledger_entries SET total_amount = _l.before_amount
       WHERE source_key = _l.source_key AND total_amount = _l.after_amount;
      CONTINUE;
    ELSIF _l.kind = 'payment' THEN
      _acc := public._refresh_customer_account(_m.from_customer, true);
      UPDATE public.finance_payments fp SET finance_id = _acc
        FROM public.finance_records f WHERE fp.id = _l.origin_id AND f.id = fp.finance_id AND f.customer_id = _m.to_customer;
      GET DIAGNOSTICS _n = ROW_COUNT;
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
  PERFORM public._refresh_customer_account(_m.from_customer);
  PERFORM public._refresh_customer_account(_m.to_customer);
  RETURN jsonb_build_object('restored', _back, 'skipped', _skip);
END $$;

/* ── 다시 가져오기·고객 합치기 뒤에도 이어지게 ─────────────── */

CREATE OR REPLACE FUNCTION public.ledger_entries_moves_reapply()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _l record;
BEGIN
  FOR _l IN SELECT l.kind, l.prev_customer_id, l.prev_code, l.new_code, l.before_amount, l.after_amount, m.from_customer, m.to_customer, m.keep_tag
              FROM public.ledger_move_lines l JOIN public.ledger_moves m ON m.id = l.move_id
             WHERE l.source_key = NEW.source_key AND m.undone_at IS NULL AND m.from_customer IS NOT NULL AND m.to_customer IS NOT NULL
             ORDER BY m.moved_at, l.id LOOP
    IF _l.kind = 'carry' THEN
      -- 천년경영에서도 고쳤으면 이월이 이미 달라져 있으니 그대로 둔다
      IF NEW.customer_id = _l.prev_customer_id AND NEW.total_amount = _l.before_amount THEN NEW.total_amount := _l.after_amount; END IF;
    ELSIF NEW.customer_id = _l.from_customer THEN
      NEW.customer_id := _l.to_customer;
      NEW.legacy_customer_code := coalesce(_l.new_code, NEW.legacy_customer_code);
      NEW.for_customer_id := CASE WHEN _l.keep_tag THEN nullif(coalesce(NEW.for_customer_id, _l.from_customer), _l.to_customer) END;
    ELSIF NEW.customer_id = _l.to_customer AND _l.keep_tag AND NEW.for_customer_id IS NULL THEN
      NEW.for_customer_id := nullif(_l.from_customer, _l.to_customer);
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS aa_ledger_entries_moves ON public.ledger_entries;
CREATE TRIGGER aa_ledger_entries_moves BEFORE INSERT ON public.ledger_entries
  FOR EACH ROW WHEN (NEW.book = 'new') EXECUTE FUNCTION public.ledger_entries_moves_reapply();

CREATE OR REPLACE FUNCTION public.ledger_moves_follow_merge()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  UPDATE public.ledger_moves SET from_customer = NEW.dst_id WHERE from_customer = NEW.src_id;
  UPDATE public.ledger_moves SET to_customer = NEW.dst_id WHERE to_customer = NEW.src_id;
  UPDATE public.ledger_move_lines SET prev_customer_id = NEW.dst_id WHERE prev_customer_id = NEW.src_id;
  UPDATE public.ledger_move_lines SET prev_ref = NEW.dst_id WHERE prev_ref = NEW.src_id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_ledger_moves_follow_merge ON public.customer_merge_log;
CREATE TRIGGER trg_ledger_moves_follow_merge AFTER INSERT ON public.customer_merge_log
  FOR EACH ROW EXECUTE FUNCTION public.ledger_moves_follow_merge();

/* ── 장부 전환일 바꾸기 미리보기 (아무것도 안 바꾼다) ─────────── */

CREATE OR REPLACE FUNCTION public.ledger_switch_preview(p_date date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _s date := public.ledger_switch_date(); _last date; _out jsonb;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 볼 수 있어요'; END IF;
  SELECT max(entry_date) INTO _last FROM public.ledger_entries WHERE book = 'new';
  _out := jsonb_build_object('switch_date', _s, 'date', p_date, 'mj_last', _last,
    'mj_lines', (SELECT count(*) FROM public.ledger_entries WHERE book = 'new' AND kind <> 'carry' AND entry_date >= _s AND entry_date < p_date),
    'deposits', (SELECT count(*) FROM public.bank_deposits WHERE status = 'pending' AND (deposited_at AT TIME ZONE 'Asia/Seoul')::date < p_date));
  -- 전환일을 앞으로 당기는 경우: 그사이 CSGM 거래는 아직 원장에 없어서 미리 셀 수 없다
  IF p_date IS NULL OR p_date < _s THEN RETURN _out; END IF;
  RETURN _out || (
    WITH now_bal AS (
      SELECT customer_id, (amount - paid_amount)::bigint AS bal FROM public.finance_records WHERE source_type = 'ledger' AND customer_id IS NOT NULL
    ), parts AS (
      SELECT customer_id, balance AS v FROM public.mj_balances_before(p_date)
      UNION ALL
      SELECT customer_id, public._ledger_delta(kind, total_amount, paid_amount, discount_amount) FROM public.ledger_entries
       WHERE book = 'app' AND entry_date >= p_date AND origin_type IS DISTINCT FROM 'payment'
      UNION ALL
      SELECT f.customer_id, -fp.amount FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id
       WHERE f.source_type = 'ledger' AND fp.paid_date >= p_date
    ), aft AS (
      SELECT customer_id, sum(v)::bigint AS bal FROM parts WHERE customer_id IS NOT NULL GROUP BY customer_id
    ), diff AS (
      SELECT c.id, c.name, coalesce(n.bal, 0) AS now, coalesce(a.bal, 0) AS after
        FROM public.customers c LEFT JOIN now_bal n ON n.customer_id = c.id LEFT JOIN aft a ON a.customer_id = c.id
       WHERE coalesce(n.bal, 0) <> coalesce(a.bal, 0)
    ), mj AS (
      SELECT customer_id, entry_date, CASE WHEN kind = 'sale' THEN 'sale' ELSE 'pay' END AS k,
             CASE WHEN kind = 'sale' THEN total_amount ELSE paid_amount + discount_amount END AS amt
        FROM public.ledger_entries WHERE book = 'new' AND kind IN ('sale', 'payment', 'discount') AND entry_date >= _s - 7 AND entry_date < p_date + 7
    ), mj_all AS (
      SELECT customer_id, entry_date, k, amt FROM mj UNION ALL
      SELECT customer_id, entry_date, k, sum(amt) FROM mj GROUP BY customer_id, entry_date, k
    ), app AS (
      SELECT customer_id, entry_date, origin_type, CASE WHEN origin_type = 'payment' THEN 'pay' ELSE 'sale' END AS k,
             CASE WHEN origin_type = 'payment' THEN customer_id::text || entry_date::text ELSE origin_id::text END AS g,
             CASE WHEN origin_type = 'payment' THEN paid_amount + discount_amount ELSE public._ledger_delta(kind, total_amount, paid_amount, discount_amount) END AS amt, item_name
        FROM public.ledger_entries WHERE book = 'app' AND kind <> 'memo' AND entry_date >= _s AND entry_date < p_date
    ), app_o AS (
      SELECT customer_id, min(entry_date) AS d, origin_type, k, g, sum(amt)::bigint AS amt, min(item_name) AS label, count(*) AS n
        FROM app GROUP BY customer_id, origin_type, k, g
    ), app_day AS (
      SELECT customer_id, d, k, sum(amt)::bigint AS amt FROM app_o GROUP BY customer_id, d, k
    ), dropped AS (
      SELECT o.customer_id, c.name, o.d, o.origin_type, o.amt, o.label, o.n FROM app_o o JOIN public.customers c ON c.id = o.customer_id
       WHERE o.amt <> 0
         AND NOT EXISTS (SELECT 1 FROM mj_all m WHERE m.customer_id = o.customer_id AND m.k = o.k AND m.amt = o.amt AND abs(m.entry_date - o.d) <= 7)
         AND NOT EXISTS (SELECT 1 FROM app_day a JOIN mj_all m ON m.customer_id = a.customer_id AND m.k = a.k AND m.amt = a.amt AND abs(m.entry_date - a.d) <= 7
                          WHERE a.customer_id = o.customer_id AND a.d = o.d AND a.k = o.k)
    )
    SELECT jsonb_build_object(
      'now', (SELECT jsonb_build_object('customers', count(*), 'outstanding', coalesce(sum(bal), 0)) FROM now_bal WHERE bal > 0),
      'after', (SELECT jsonb_build_object('customers', count(*), 'outstanding', coalesce(sum(bal), 0)) FROM aft WHERE bal > 0),
      'change_count', (SELECT count(*) FROM diff),
      'changes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'now', now, 'after', after) ORDER BY abs(after - now) DESC), '[]'::jsonb)
                    FROM (SELECT * FROM diff ORDER BY abs(after - now) DESC LIMIT 300) z),
      'dropped', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', customer_id, 'name', name, 'date', d, 'type', origin_type, 'amount', amt, 'label', label, 'lines', n)
                                            ORDER BY abs(amt) DESC), '[]'::jsonb)
                    FROM (SELECT * FROM dropped ORDER BY abs(amt) DESC LIMIT 300) z)));
END $$;

REVOKE ALL ON FUNCTION public._ledger_delta(text, bigint, bigint, bigint), public._ledger_balance(uuid), public._ledger_carry_fix(uuid, uuid, text, int, text),
  public._ledger_move_payment(uuid, uuid, uuid, uuid), public._ledger_move(jsonb), public.move_ledger_lines(jsonb), public.undo_ledger_move(uuid),
  public.ledger_entries_moves_reapply(), public.ledger_moves_follow_merge(), public.ledger_switch_preview(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.move_ledger_lines(jsonb), public.undo_ledger_move(uuid), public.ledger_switch_preview(date) TO authenticated;

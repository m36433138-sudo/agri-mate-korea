-- 거래 원장: 줄마다 고치기 + 천년경영에서 온 줄도 지우기
-- 장부 전환일을 천년경영 마지막 날 다음으로 옮기면 원장에 보이는 줄이 모두 천년경영 줄이라, 그 줄을 고치거나 지울 길이 없었다.
--  · 천년경영 줄은 그 줄을 고치고(지우고) 그 뒤 전기이월을 옮기기(0125)와 같은 규칙으로 맞춘다. 고친 기록이 남아 되돌릴 수 있고,
--    천년경영 원장을 다시 가져와도 고친 상태가 이어진다 (천년경영에서도 고쳤으면 천년경영 것을 따른다).
--  · CSGM 거래는 줄이 아니라 그 거래(거래 입력·입금·직접 입력·부품 판매·기계 판매)를 고친다. 수리는 수리 이력 화면에서 고친다.

ALTER TABLE public.ledger_deletes ADD COLUMN IF NOT EXISTS action text NOT NULL DEFAULT 'delete';
ALTER TABLE public.ledger_deletes DROP CONSTRAINT IF EXISTS ledger_deletes_action_check;
ALTER TABLE public.ledger_deletes ADD CONSTRAINT ledger_deletes_action_check CHECK (action IN ('delete', 'edit'));
GRANT SELECT (action) ON public.ledger_deletes TO authenticated;

/** 고치거나 지운 천년경영 줄. ledger_deletes 한 건에 여러 줄 */
CREATE TABLE IF NOT EXISTS public.ledger_line_fixes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fix_id uuid NOT NULL REFERENCES public.ledger_deletes(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('delete', 'edit', 'carry')),
  source_key text NOT NULL,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  code text,
  -- 그 날짜에 잔액이 바뀐 만큼: 원래 날짜에서 빼고(amount), 고친 줄이면 새 날짜에 더한다(new_amount). 이월은 고친 만큼
  entry_date date,
  amount bigint NOT NULL DEFAULT 0,
  new_date date,
  new_amount bigint,
  -- 지운 줄은 통째로, 고친 줄은 고친 칸들
  before jsonb,
  after jsonb,
  before_amount bigint,
  after_amount bigint
);
CREATE INDEX IF NOT EXISTS ledger_line_fixes_fix_idx ON public.ledger_line_fixes (fix_id);
CREATE INDEX IF NOT EXISTS ledger_line_fixes_key_idx ON public.ledger_line_fixes (source_key);
ALTER TABLE public.ledger_line_fixes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ledger_line_fixes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.ledger_line_fixes TO service_role;

/* ── 도우미 ─────────────────────────────────────────── */

/** 천년경영 줄의 내용 (고객·번호 말고). 다시 가져온 줄이 고치기 전 그대로인지 볼 때 쓴다 */
CREATE OR REPLACE FUNCTION public._ledger_line_content(p jsonb)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT jsonb_build_object('entry_date', p->'entry_date', 'item_name', p->'item_name', 'spec', p->'spec', 'quantity', p->'quantity', 'unit_price', p->'unit_price',
                            'total_amount', p->'total_amount', 'paid_amount', p->'paid_amount', 'discount_amount', p->'discount_amount')
$$;

/** 그 줄을 p_after 뒤에 또 옮기거나 고치거나 지웠는지 (되돌리지 않은 것만) */
CREATE OR REPLACE FUNCTION public._ledger_line_touched(p_key text, p_after timestamptz)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.ledger_move_lines l JOIN public.ledger_moves m ON m.id = l.move_id
                  WHERE l.source_key = p_key AND l.kind = 'mj' AND m.undone_at IS NULL AND m.moved_at > p_after)
      OR EXISTS (SELECT 1 FROM public.ledger_line_fixes f JOIN public.ledger_deletes d ON d.id = f.fix_id
                  WHERE f.source_key = p_key AND f.kind <> 'carry' AND d.undone_at IS NULL AND d.deleted_at > p_after)
$$;

/**
 * 옮기거나 고치거나 지운 줄 뒤에 오는 전기이월(천년경영 파일 첫머리 잔액)을 맞춘다. p_changes: [{d 날짜, a 그날 잔액이 바뀐 만큼}]
 * 이월은 앞 잔액 + 그 사이 거래와 같아야 하므로
 *  - 바꾼 뒤 계산과 같으면 천년경영에서도 이미 바꾼 것 → 그대로 (잔액이 안 바뀐다)
 *  - 바꾸기 전 계산과 같으면 아직인 것 → 바꾼 금액만큼 이월을 고친다
 *  - 둘 다 아니면 사람에게 묻는다 (p_state done = 이미 바꿨다, not_done = 아직이다)
 */
CREATE OR REPLACE FUNCTION public._ledger_carry_adjust(p_customer uuid, p_code text, p_changes jsonb, p_state text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _min date; _pd date; _pt bigint := 0; _pending bigint := 0;
  _c record; _run bigint; _cum bigint; _gap bigint; _after bigint; _how text; _out jsonb := '[]'::jsonb;
BEGIN
  SELECT min((x->>'d')::date) INTO _min FROM jsonb_array_elements(p_changes) x WHERE (x->>'a')::bigint <> 0;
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
    SELECT _pending + coalesce(sum((x->>'a')::bigint), 0) INTO _cum FROM jsonb_array_elements(p_changes) x
     WHERE (x->>'d')::date < _c.entry_date AND (_pd IS NULL OR (x->>'d')::date >= _pd);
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
        UPDATE public.ledger_entries SET total_amount = _after WHERE source_key = _c.source_key;
      END IF;
      _out := _out || jsonb_build_object('key', _c.source_key, 'code', p_code, 'date', _c.entry_date, 'amount', _cum, 'before', _c.total_amount, 'after', _after, 'how', _how);
    END IF;
    _pending := _after - _c.total_amount;
    _pd := _c.entry_date;
    _pt := _after;
  END LOOP;
  RETURN _out;
END $$;

/** 옮기기에서 쓰는 이월 맞추기 (0125): 보낸 쪽 -1, 받은 쪽 +1 */
CREATE OR REPLACE FUNCTION public._ledger_carry_fix(p_move uuid, p_customer uuid, p_code text, p_sign int, p_state text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _ch jsonb; _c jsonb; _out jsonb := '[]'::jsonb;
BEGIN
  SELECT jsonb_agg(jsonb_build_object('d', entry_date, 'a', p_sign * amount)) INTO _ch FROM public.ledger_move_lines
   WHERE move_id = p_move AND kind = 'mj' AND (CASE WHEN p_sign < 0 THEN prev_code ELSE new_code END) IS NOT DISTINCT FROM p_code;
  IF _ch IS NULL THEN RETURN _out; END IF;
  FOR _c IN SELECT x FROM jsonb_array_elements(public._ledger_carry_adjust(p_customer, p_code, _ch, p_state)) x LOOP
    IF _c->>'how' = 'adjusted' THEN
      INSERT INTO public.ledger_move_lines (move_id, kind, source_key, entry_date, label, amount, prev_customer_id, prev_code, new_code, before_amount, after_amount)
      VALUES (p_move, 'carry', _c->>'key', (_c->>'date')::date, '전기이월', (_c->>'amount')::bigint, p_customer, p_code, p_code, (_c->>'before')::bigint, (_c->>'after')::bigint);
    END IF;
    _out := _out || jsonb_build_object('side', CASE WHEN p_sign < 0 THEN 'from' ELSE 'to' END, 'date', _c->'date', 'before', _c->'before', 'after', _c->'after', 'how', _c->'how');
  END LOOP;
  RETURN _out;
END $$;

/** 고치기·지우기 때 같이 고친 이월을 기록으로 남긴다 */
CREATE OR REPLACE FUNCTION public._ledger_carry_log(p_fix uuid, p_customer uuid, p_carry jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  INSERT INTO public.ledger_line_fixes (fix_id, kind, source_key, customer_id, code, entry_date, amount, before_amount, after_amount)
  SELECT p_fix, 'carry', c->>'key', p_customer, c->>'code', (c->>'date')::date, (c->>'amount')::bigint, (c->>'before')::bigint, (c->>'after')::bigint
    FROM jsonb_array_elements(p_carry) c WHERE c->>'how' = 'adjusted'
$$;

/**
 * 같이 고친 전기이월을 그만큼만 되돌린다. 같은 이월을 여러 번 고쳤어도 차례와 상관없이 되돌릴 수 있게, 나중 기록의 앞뒤 금액도 함께 옮긴다.
 * 천년경영에서 새 이월을 다시 가져왔으면(마지막으로 고친 값과 다르면) 그대로 둔다.
 */
CREATE OR REPLACE FUNCTION public._ledger_carry_undo(p_key text, p_at timestamptz, p_after bigint, p_amount bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _end bigint;
BEGIN
  SELECT z.after_amount INTO _end FROM (
    SELECT m.moved_at AS at, l.id, l.after_amount FROM public.ledger_move_lines l JOIN public.ledger_moves m ON m.id = l.move_id
     WHERE l.source_key = p_key AND l.kind = 'carry' AND m.undone_at IS NULL AND m.moved_at > p_at
    UNION ALL
    SELECT d.deleted_at, f.id, f.after_amount FROM public.ledger_line_fixes f JOIN public.ledger_deletes d ON d.id = f.fix_id
     WHERE f.source_key = p_key AND f.kind = 'carry' AND d.undone_at IS NULL AND d.deleted_at > p_at) z
   ORDER BY z.at DESC, z.id DESC LIMIT 1;
  UPDATE public.ledger_entries SET total_amount = total_amount - p_amount WHERE source_key = p_key AND kind = 'carry' AND total_amount = coalesce(_end, p_after);
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.ledger_move_lines l SET before_amount = l.before_amount - p_amount, after_amount = l.after_amount - p_amount
    FROM public.ledger_moves m WHERE m.id = l.move_id AND l.source_key = p_key AND l.kind = 'carry' AND m.undone_at IS NULL AND m.moved_at > p_at;
  UPDATE public.ledger_line_fixes f SET before_amount = f.before_amount - p_amount, after_amount = f.after_amount - p_amount
    FROM public.ledger_deletes d WHERE d.id = f.fix_id AND f.source_key = p_key AND f.kind = 'carry' AND d.undone_at IS NULL AND d.deleted_at > p_at;
  RETURN true;
END $$;


/* ── 지우기: 천년경영 줄도 (0126에서 바뀐 곳만) ───────────────── */

CREATE OR REPLACE FUNCTION public._ledger_delete(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _cust uuid := nullif(p->>'customer_id', '')::uuid;
  _note text := nullif(left(btrim(coalesce(p->>'note', '')), 200), '');
  _uid uuid := auth.uid();
  _id uuid := gen_random_uuid();
  _keys text[]; _n int; _r record; _before bigint; _sel uuid[]; _hids uuid[]; _pays uuid[]; _items jsonb; _together jsonb;
  _data jsonb := '{}'::jsonb; _slips jsonb := '[]'::jsonb; _mach jsonb; _mj jsonb; _carry jsonb := '[]'::jsonb; _s date := public.ledger_switch_date();
  _state text := coalesce(nullif(p->>'mj_state', ''), 'auto'); _skip text := coalesce(current_setting('app.trash_skip', true), '');
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 거래를 지울 수 있어요'; END IF;
  IF jsonb_typeof(p->'keys') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '지울 거래를 골라 주세요'; END IF;
  IF _state NOT IN ('auto', 'done', 'not_done') THEN RAISE EXCEPTION '다시 골라 주세요'; END IF;
  SELECT array_agg(DISTINCT x) INTO _keys FROM jsonb_array_elements_text(p->'keys') AS x;
  IF _cust IS NULL OR coalesce(cardinality(_keys), 0) = 0 THEN RAISE EXCEPTION '지울 거래를 골라 주세요'; END IF;
  IF cardinality(_keys) > 300 THEN RAISE EXCEPTION '한 번에 300줄까지 지울 수 있어요'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
  PERFORM 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) FOR UPDATE;
  SELECT count(*) INTO _n FROM public.ledger_entries WHERE source_key = ANY (_keys) AND customer_id = _cust;
  IF _n <> cardinality(_keys) THEN RAISE EXCEPTION '그사이 거래가 바뀌었어요. 화면을 새로 고친 뒤 다시 골라 주세요'; END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) AND book NOT IN ('new', 'app')) THEN
    RAISE EXCEPTION '구천년(2025-10-31까지) 기록은 참고용이라 지우지 않아요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) AND book = 'new' AND kind = 'carry') THEN
    RAISE EXCEPTION '전기이월 줄은 지울 수 없어요. 잔액이 다르면 「정정」으로 맞는 잔액을 적어 주세요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) AND book = 'new' AND entry_date >= _s) THEN
    RAISE EXCEPTION '장부 전환일(%) 뒤 천년경영 줄은 비교용이라 지우지 않아요', _s;
  END IF;

  -- 같이 지워지는 것까지: 기계 판매에 딸린 기록, 그 거래 때 받은 돈, 같은 입금전표
  SELECT array_agg(DISTINCT origin_id) INTO _sel FROM public.ledger_entries WHERE source_key = ANY (_keys) AND origin_type = 'machine';
  IF _sel IS NOT NULL THEN _hids := public._machine_trade_chain(_sel, false); END IF;
  SELECT array_agg(DISTINCT fp.id) INTO _pays FROM public.finance_payments fp
   WHERE EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.source_key = ANY (_keys) AND (
           (e.origin_type = 'payment' AND e.origin_id = fp.id)
        OR (e.origin_type = 'payment' AND fp.batch_id = (SELECT b.batch_id FROM public.finance_payments b WHERE b.id = e.origin_id))
        OR (e.origin_type IN ('repair', 'part_sale', 'slip') AND fp.origin_type = e.origin_type AND fp.origin_id = e.origin_id)));

  IF _hids IS NOT NULL AND NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 판매를 지우려면 기계 등록·수정 권한도 있어야 해요'; END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) AND origin_type = 'repair')
     AND NOT (public.has_role(_uid, 'admin'::public.app_role) OR public.has_permission(_uid, 'manage_repairs')) THEN
    RAISE EXCEPTION '수리를 지우려면 수리 관리 권한도 있어야 해요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) AND origin_type = 'part_sale')
     AND NOT (public.has_role(_uid, 'admin'::public.app_role) OR public.has_permission(_uid, 'manage_part_sales')) THEN
    RAISE EXCEPTION '부품 판매를 지우려면 부품 판매 관리 권한도 있어야 해요';
  END IF;

  PERFORM public._refresh_customer_account(_cust);
  _before := public._ledger_balance(_cust);
  WITH o AS (
    SELECT e.origin_type AS t, e.origin_id AS oid, min(e.entry_date) AS d, (array_agg(e.item_name ORDER BY (e.kind <> 'sale'), e.source_key))[1] AS label,
           sum(public._ledger_delta(e.kind, e.total_amount, e.paid_amount, e.discount_amount))::bigint AS amt,
           bool_or(e.source_key = ANY (_keys)) AS picked
      FROM public.ledger_entries e
     WHERE e.book = 'app' AND ((e.origin_type = 'machine' AND e.origin_id = ANY (_hids)) OR (e.origin_type = 'payment' AND e.origin_id = ANY (_pays))
        OR (e.origin_type, e.origin_id) IN (SELECT k.origin_type, k.origin_id FROM public.ledger_entries k WHERE k.source_key = ANY (_keys)))
     GROUP BY e.origin_type, e.origin_id
  ), all_o AS (
    SELECT * FROM o
    UNION ALL -- 원장에는 줄이 없는 판매 이력 (중고 인수, 값 없는 작업기, 두 번 저장된 판매)
    SELECT 'machine', h.id, h.event_date, public._machine_trade_label(h.id), 0::bigint, false FROM public.machine_sales_history h
     WHERE h.id = ANY (_hids) AND h.id NOT IN (SELECT oid FROM o WHERE t = 'machine')
    UNION ALL -- 천년경영 줄은 한 줄씩
    SELECT 'mj', NULL::uuid, e.entry_date, e.item_name, public._ledger_delta(e.kind, e.total_amount, e.paid_amount, e.discount_amount), true
      FROM public.ledger_entries e WHERE e.source_key = ANY (_keys) AND e.book = 'new'
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('type', t, 'origin_id', oid, 'date', d, 'label', left(label, 80), 'amount', amt) ORDER BY d, label), '[]'::jsonb),
         coalesce(jsonb_agg(jsonb_build_object('label', left(label, 80), 'amount', amt) ORDER BY d, label) FILTER (WHERE NOT picked), '[]'::jsonb)
    INTO _items, _together FROM all_o;

  -- 천년경영 줄: 줄을 지우고 그 뒤 이월을 맞춘다. 통째로 남겨 두어 되살리고, 다시 가져와도 지운 상태가 이어진다
  SELECT jsonb_agg(jsonb_build_object('code', e.legacy_customer_code, 'd', e.entry_date, 'row', to_jsonb(e),
                                      'a', -public._ledger_delta(e.kind, e.total_amount, e.paid_amount, e.discount_amount)))
    INTO _mj FROM public.ledger_entries e WHERE e.source_key = ANY (_keys) AND e.book = 'new';
  IF _mj IS NOT NULL THEN
    DELETE FROM public.ledger_entries WHERE source_key = ANY (_keys) AND book = 'new';
    FOR _r IN SELECT x->>'code' AS code, jsonb_agg(x) AS ch FROM jsonb_array_elements(_mj) x GROUP BY 1 LOOP
      _carry := _carry || public._ledger_carry_adjust(_cust, _r.code, _r.ch, _state);
    END LOOP;
  END IF;

  IF _hids IS NOT NULL THEN
    _mach := public._machine_trades_delete(_hids);
    _data := _data || jsonb_build_object('machine', _mach - 'effects');
  END IF;
  FOR _r IN SELECT DISTINCT origin_type AS t, origin_id AS oid FROM public.ledger_entries WHERE source_key = ANY (_keys) AND origin_type NOT IN ('machine', 'payment') LOOP
    IF _r.t = 'repair' THEN
      DELETE FROM public.repairs WHERE id = _r.oid;
    ELSIF _r.t = 'part_sale' THEN
      DELETE FROM public.part_sales WHERE id = _r.oid;
    ELSIF _r.t = 'manual' THEN
      PERFORM public.delete_manual_receivable(_r.oid);
    ELSIF _r.t = 'slip' THEN
      -- 거래 입력은 휴지통에 안 들어가서 여기에 통째로 남긴다
      _slips := _slips || jsonb_build_object('id', _r.oid,
        'lines', (SELECT jsonb_agg(to_jsonb(e) ORDER BY e.source_key) FROM public.ledger_entries e WHERE e.origin_type = 'slip' AND e.origin_id = _r.oid),
        'payments', (SELECT coalesce(jsonb_agg(to_jsonb(fp)), '[]'::jsonb) FROM public.finance_payments fp WHERE fp.origin_type = 'slip' AND fp.origin_id = _r.oid));
      PERFORM set_config('app.trash_skip', 'on', true);
      PERFORM public.delete_ledger_slip(_r.oid);
      PERFORM set_config('app.trash_skip', _skip, true);
    ELSE
      RAISE EXCEPTION '이 거래는 여기서 지울 수 없어요';
    END IF;
  END LOOP;
  FOR _r IN SELECT x AS oid FROM unnest(coalesce(_pays, '{}'::uuid[])) x LOOP
    IF EXISTS (SELECT 1 FROM public.finance_payments WHERE id = _r.oid) THEN PERFORM public.delete_customer_payment(_r.oid); END IF;
  END LOOP;
  IF jsonb_array_length(_slips) > 0 THEN _data := _data || jsonb_build_object('slips', _slips); END IF;

  PERFORM public._refresh_customer_account(_cust);
  INSERT INTO public.ledger_deletes (id, customer_id, amount, line_count, first_date, last_date, items, note, data, tx, deleted_by, deleted_by_name)
  SELECT _id, _cust, coalesce(sum((i->>'amount')::bigint), 0), count(*), min((i->>'date')::date), max((i->>'date')::date), _items, _note, _data,
         CASE WHEN EXISTS (SELECT 1 FROM public.deleted_rows WHERE tx = txid_current()) THEN txid_current() END, _uid, public._actor_name(_uid)
    FROM jsonb_array_elements(_items) i;
  INSERT INTO public.ledger_line_fixes (fix_id, kind, source_key, customer_id, code, entry_date, amount, before)
  SELECT _id, 'delete', x->'row'->>'source_key', _cust, x->>'code', (x->>'d')::date, (x->>'a')::bigint, x->'row' FROM jsonb_array_elements(_mj) x;
  PERFORM public._ledger_carry_log(_id, _cust, _carry);
  RETURN jsonb_build_object('delete_id', _id, 'line_count', jsonb_array_length(_items), 'before', _before, 'after', public._ledger_balance(_cust),
                            'together', _together, 'machines', coalesce(_mach->'effects', '[]'::jsonb),
                            'carry', _carry, 'ask', EXISTS (SELECT 1 FROM jsonb_array_elements(_carry) c WHERE c->>'how' = 'ask'));
END $$;

/** p: customer_id, keys[원장 줄 source_key], mj_state(auto·done·not_done), note, dry(미리보기) */
CREATE OR REPLACE FUNCTION public.delete_ledger_lines(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _res jsonb;
BEGIN
  BEGIN
    _res := public._ledger_delete(p);
    IF coalesce((p->>'dry')::boolean, false) THEN RAISE EXCEPTION 'dry' USING ERRCODE = 'ZZDRY'; END IF;
  EXCEPTION WHEN SQLSTATE 'ZZDRY' THEN
    RETURN (_res - 'delete_id') || jsonb_build_object('dry', true);
  END;
  IF (_res->>'ask')::boolean THEN
    RAISE EXCEPTION '천년경영에서도 이 거래를 이미 지웠는지 골라 주세요' USING HINT = 'ledger_move_ask';
  END IF;
  RETURN _res;
END $$;

/* ── 고치기 ─────────────────────────────────────────── */

/** 원장 줄 하나를 고치기 창에 보여 줄 모양으로 */
CREATE OR REPLACE FUNCTION public._ledger_line_snap(e public.ledger_entries)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT jsonb_build_object('type', CASE WHEN e.book = 'app' THEN e.origin_type ELSE 'mj' END, 'kind', e.kind, 'date', e.entry_date, 'name', e.item_name, 'spec', e.spec,
    'quantity', e.quantity, 'unit_price', e.unit_price, 'total', CASE WHEN e.kind = 'sale' THEN e.total_amount ELSE 0 END, 'paid', e.paid_amount, 'discount', e.discount_amount)
$$;

/** CSGM 거래 줄의 지금 값 (되돌릴 때 그사이 또 바뀌었는지도 이것으로 본다) */
CREATE OR REPLACE FUNCTION public._ledger_app_snap(p_key text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _e public.ledger_entries; _s jsonb;
BEGIN
  SELECT * INTO _e FROM public.ledger_entries WHERE source_key = p_key AND book = 'app';
  IF NOT FOUND THEN RETURN NULL; END IF;
  _s := public._ledger_line_snap(_e);
  IF _e.origin_type = 'payment' THEN
    SELECT _s || jsonb_build_object('method', fp.method, 'note', fp.notes, 'bank_account', fp.bank_account) INTO _s FROM public.finance_payments fp WHERE fp.id = _e.origin_id;
  ELSIF _e.origin_type = 'part_sale' AND _e.kind = 'sale' THEN
    -- 원장 줄 번호는 품목 차례다 (ledger_post_part_sale)
    SELECT _s || jsonb_build_object('item_id', i.id) INTO _s
      FROM (SELECT id, row_number() OVER (ORDER BY created_at, id) AS n FROM public.part_sale_items WHERE sale_id = _e.origin_id) i
     WHERE i.n = split_part(p_key, ':', 3)::int;
  END IF;
  RETURN _s;
END $$;

/** CSGM 거래 한 줄을 p_new 값으로. 원장 줄이 아니라 그 거래를 고치고, 재고·계정은 거래를 따라간다 */
CREATE OR REPLACE FUNCTION public._ledger_app_set(p_key text, p_old jsonb, p_new jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _e public.ledger_entries; _s date := public.ledger_switch_date(); _d date := (p_new->>'date')::date; _uid uuid := auth.uid();
  _qty numeric := nullif(p_new->>'quantity', '')::numeric; _price bigint := coalesce(nullif(p_new->>'unit_price', '')::bigint, 0); _total bigint := coalesce(nullif(p_new->>'total', '')::bigint, 0);
  _moved boolean := (p_new->>'date') IS DISTINCT FROM (p_old->>'date');
  _p record; _i public.part_sale_items; _h public.machine_sales_history; _amt bigint; _open bigint; _sub bigint; _disc bigint; _new int; _pname text;
  _who text := public.my_employee_name(); _skip text := coalesce(current_setting('app.trash_skip', true), '');
BEGIN
  SELECT * INTO _e FROM public.ledger_entries WHERE source_key = p_key AND book = 'app' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '그사이 거래가 바뀌었어요. 화면을 새로 고친 뒤 다시 해 주세요'; END IF;
  IF _d < _s THEN RAISE EXCEPTION '장부 전환일(%) 전 날짜로는 바꿀 수 없어요. 그 전은 천년경영 기록이에요', _s; END IF;

  IF _e.origin_type = 'slip' THEN
    IF _e.kind = 'sale' AND (p_new->'quantity') IS DISTINCT FROM (p_old->'quantity') AND _e.item_code IS NOT NULL AND _e.stock_branch IS NOT NULL THEN
      IF _qty <> trunc(_qty) THEN RAISE EXCEPTION '부품 수량은 정수로 적어 주세요 (%)', _e.item_code; END IF;
      UPDATE public.inventory SET quantity = coalesce(quantity, 0) - (_qty - coalesce(_e.quantity, 0))::int WHERE part_code = _e.item_code AND branch = _e.stock_branch
      RETURNING quantity, part_name INTO _new, _pname;
      IF FOUND THEN
        INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason, adjusted_by)
        VALUES (_e.stock_branch, _e.item_code, coalesce(_pname, _e.item_name), _new + (_qty - coalesce(_e.quantity, 0))::int, _new, -(_qty - coalesce(_e.quantity, 0))::int, '거래 입력 고침', _who);
      END IF;
    END IF;
    UPDATE public.ledger_entries
       SET item_name = p_new->>'name', spec = p_new->>'spec', quantity = _qty, unit_price = _price,
           total_amount = CASE WHEN kind = 'sale' THEN _total ELSE total_amount END, is_free = CASE WHEN kind = 'sale' THEN _total = 0 ELSE is_free END
     WHERE source_key = p_key;
    IF _moved THEN -- 날짜는 전표째, 그때 받은 돈도 같이
      UPDATE public.ledger_entries SET entry_date = _d WHERE origin_type = 'slip' AND origin_id = _e.origin_id;
      UPDATE public.finance_payments SET paid_date = _d WHERE origin_type = 'slip' AND origin_id = _e.origin_id AND paid_date = _e.entry_date;
    END IF;

  ELSIF _e.origin_type = 'payment' THEN
    SELECT fp.id, fp.amount, fp.batch_id, fp.is_discount, f.amount - f.paid_amount AS open INTO _p
      FROM public.finance_payments fp JOIN public.finance_records f ON f.id = fp.finance_id WHERE fp.id = _e.origin_id FOR UPDATE OF fp;
    IF NOT FOUND THEN RAISE EXCEPTION '이미 지워진 입금이에요'; END IF;
    IF EXISTS (SELECT 1 FROM public.bank_deposits d WHERE d.allocations @> jsonb_build_array(jsonb_build_object('payment_id', _p.id))) THEN
      RAISE EXCEPTION '입금 문자에서 승인한 입금이에요. 미수금 관리 → 입금 확인 「처리됨」에서 되돌린 뒤 다시 승인해 주세요';
    END IF;
    _amt := (CASE WHEN _p.is_discount THEN p_new->>'discount' ELSE p_new->>'paid' END)::bigint;
    IF coalesce(_amt, 0) <= 0 THEN RAISE EXCEPTION '0원으로는 고칠 수 없어요. 없던 입금이면 「지우기」를 눌러 주세요'; END IF;
    IF _amt - _p.amount > greatest(_p.open, 0) THEN RAISE EXCEPTION '입금(%원)이 받을 돈(%원)보다 많아요', _amt, greatest(_p.open, 0) + _p.amount; END IF;
    UPDATE public.finance_payments SET amount = _amt, paid_date = _d, method = CASE WHEN is_discount THEN method ELSE nullif(p_new->>'method', '') END,
           bank_account = nullif(p_new->>'bank_account', ''), notes = nullif(p_new->>'note', '') WHERE id = _p.id;
    IF _moved AND _p.batch_id IS NOT NULL THEN UPDATE public.finance_payments SET paid_date = _d WHERE batch_id = _p.batch_id AND id <> _p.id; END IF;

  ELSIF _e.origin_type = 'manual' THEN
    IF _total <= 0 THEN RAISE EXCEPTION '0원으로는 고칠 수 없어요. 없던 거래면 「지우기」를 눌러 주세요'; END IF;
    UPDATE public.ledger_entries SET entry_date = _d, item_name = p_new->>'name' WHERE source_key = p_key;
    UPDATE public.finance_records SET notes = p_new->>'name' WHERE id = _e.origin_id AND notes IS DISTINCT FROM p_new->>'name';
    UPDATE public.finance_records SET amount = _total WHERE id = _e.origin_id AND amount IS DISTINCT FROM _total; -- 원장 줄은 트리거가 다시 적는다

  ELSIF _e.origin_type = 'part_sale' THEN
    IF NOT (public.has_role(_uid, 'admin'::public.app_role) OR public.has_permission(_uid, 'manage_part_sales')) THEN RAISE EXCEPTION '부품 판매를 고치려면 부품 판매 관리 권한도 있어야 해요'; END IF;
    PERFORM 1 FROM public.part_sales WHERE id = _e.origin_id FOR UPDATE;
    IF _e.kind = 'sale' AND (p_new->'quantity', p_new->'unit_price') IS DISTINCT FROM (p_old->'quantity', p_old->'unit_price') THEN
      IF _qty IS NULL OR _qty <= 0 OR _qty <> trunc(_qty) OR _price < 0 THEN RAISE EXCEPTION '수량(1 이상 정수)과 단가를 확인해 주세요'; END IF;
      SELECT * INTO _i FROM public.part_sale_items WHERE id = (p_old->>'item_id')::uuid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '그사이 거래가 바뀌었어요. 화면을 새로 고친 뒤 다시 해 주세요'; END IF;
      IF _i.quantity = _qty THEN
        UPDATE public.part_sale_items SET unit_price = _price WHERE id = _i.id;
      ELSE -- 재고는 품목을 넣고 뺄 때 움직인다: 같은 번호·차례로 뺐다가 다시 넣는다
        PERFORM set_config('app.trash_skip', 'on', true);
        DELETE FROM public.part_sale_items WHERE id = _i.id;
        PERFORM set_config('app.trash_skip', _skip, true);
        _i.quantity := _qty::int; _i.unit_price := _price;
        INSERT INTO public.part_sale_items SELECT (_i).*;
      END IF;
    END IF;
    _disc := CASE WHEN _e.kind = 'discount' THEN greatest(0, (p_new->>'discount')::bigint) END;
    SELECT coalesce(sum(quantity::bigint * unit_price), 0) INTO _sub FROM public.part_sale_items WHERE sale_id = _e.origin_id;
    IF coalesce(_disc, (SELECT discount FROM public.part_sales WHERE id = _e.origin_id), 0) > _sub THEN RAISE EXCEPTION '할인이 합계(%원)보다 클 수 없어요', _sub; END IF;
    UPDATE public.part_sales s
       SET sale_date = _d, subtotal = _sub, discount = coalesce(_disc, s.discount), total_amount = _sub - coalesce(_disc, s.discount, 0),
           payment_mode = CASE WHEN coalesce(s.paid_amount, 0) >= _sub - coalesce(_disc, s.discount, 0) THEN 'paid' WHEN coalesce(s.paid_amount, 0) > 0 THEN 'partial' ELSE 'unpaid' END
     WHERE s.id = _e.origin_id;
    IF _moved THEN UPDATE public.finance_payments SET paid_date = _d WHERE origin_type = 'part_sale' AND origin_id = _e.origin_id AND paid_date = _e.entry_date; END IF;

  ELSIF _e.origin_type = 'machine' THEN
    IF NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 판매를 고치려면 기계 등록·수정 권한도 있어야 해요'; END IF;
    SELECT * INTO _h FROM public.machine_sales_history WHERE id = _e.origin_id FOR UPDATE;
    IF NOT FOUND OR _h.event_type <> 'sale' THEN RAISE EXCEPTION '보상 중고·반납 줄은 여기서 고칠 수 없어요. 그 기계 화면에서 고쳐 주세요'; END IF;
    IF _total <= 0 THEN RAISE EXCEPTION '판매가를 적어 주세요. 없던 판매면 「지우기」를 눌러 주세요'; END IF;
    IF coalesce((SELECT r.event_type FROM public.machine_sales_history r WHERE r.machine_id = _h.machine_id AND r.created_at > _h.created_at AND r.event_type IN ('sale', 'return', 'trade_in')
                  ORDER BY r.created_at LIMIT 1), '') = 'return' THEN
      RAISE EXCEPTION '판매 취소(반납)된 판매는 고칠 수 없어요';
    END IF;
    IF _moved THEN
      IF _h.related_machine_id IS NOT NULL THEN RAISE EXCEPTION '같이 판 작업기예요. 날짜는 본기계 판매 줄에서 바꿔 주세요'; END IF;
      PERFORM public.set_machine_sale_date(_h.id, _d);
    END IF;
    IF _total IS DISTINCT FROM _h.price THEN
      UPDATE public.machine_sales_history SET price = _total WHERE id = _h.id;
      UPDATE public.machines SET sale_price = _total WHERE id = _h.machine_id AND status = '판매완료' AND customer_id IS NOT DISTINCT FROM _h.to_customer_id AND sale_price IS NOT DISTINCT FROM _h.price;
    END IF;

  ELSIF _e.origin_type = 'repair' THEN
    RAISE EXCEPTION '수리는 수리 이력에서 고쳐 주세요. 고치면 원장도 바로 바뀌어요';
  ELSE
    RAISE EXCEPTION '이 거래는 여기서 고칠 수 없어요';
  END IF;
END $$;

/** p: customer_id, key(원장 줄 source_key), set{date, name, spec, quantity, unit_price, total, paid, discount, method, note} 가운데 바꿀 것만, mj_state, note */
CREATE OR REPLACE FUNCTION public._ledger_edit(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _cust uuid := nullif(p->>'customer_id', '')::uuid;
  _key text := p->>'key';
  _set jsonb := coalesce(p->'set', '{}'::jsonb);
  _state text := coalesce(nullif(p->>'mj_state', ''), 'auto');
  _note text := nullif(left(btrim(coalesce(p->>'note', '')), 200), '');
  _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
  _s date := public.ledger_switch_date();
  _id uuid := gen_random_uuid();
  _e public.ledger_entries; _n public.ledger_entries; _date date; _name text; _old jsonb; _new jsonb; _before bigint; _d0 bigint; _d1 bigint; _first date;
  _data jsonb := '{}'::jsonb; _carry jsonb := '[]'::jsonb; _delta bigint; _qp boolean := _set ? 'quantity' OR _set ? 'unit_price';
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 거래를 고칠 수 있어요'; END IF;
  IF _state NOT IN ('auto', 'done', 'not_done') THEN RAISE EXCEPTION '다시 골라 주세요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
  SELECT * INTO _e FROM public.ledger_entries WHERE source_key = _key AND customer_id = _cust FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '그사이 거래가 바뀌었어요. 화면을 새로 고친 뒤 다시 해 주세요'; END IF;
  IF _e.book NOT IN ('new', 'app') THEN RAISE EXCEPTION '구천년(2025-10-31까지) 기록은 참고용이라 고치지 않아요'; END IF;
  IF _e.kind = 'carry' THEN RAISE EXCEPTION '전기이월 줄은 고칠 수 없어요. 잔액이 다르면 「정정」으로 맞는 잔액을 적어 주세요'; END IF;
  _date := coalesce(nullif(_set->>'date', '')::date, _e.entry_date);
  _name := CASE WHEN _set ? 'name' THEN left(btrim(coalesce(_set->>'name', '')), 300) ELSE _e.item_name END;
  IF _date <> _e.entry_date AND _date > _today THEN RAISE EXCEPTION '날짜를 확인해 주세요 (오늘 뒤 날짜는 안 돼요)'; END IF;
  IF _name = '' THEN RAISE EXCEPTION '품목 이름을 적어 주세요'; END IF;
  PERFORM public._refresh_customer_account(_cust);
  _before := public._ledger_balance(_cust);

  _n := _e;
  _n.entry_date := _date;
  _n.item_name := _name;
  IF _e.kind = 'sale' THEN
    IF _set ? 'spec' THEN _n.spec := nullif(btrim(coalesce(_set->>'spec', '')), ''); END IF;
    IF _set ? 'quantity' THEN _n.quantity := nullif(_set->>'quantity', '')::numeric; END IF;
    IF _set ? 'unit_price' THEN _n.unit_price := coalesce(nullif(_set->>'unit_price', '')::bigint, 0); END IF;
    IF _qp AND _n.quantity = 0 THEN RAISE EXCEPTION '수량을 확인해 주세요. 없던 거래면 「지우기」를 눌러 주세요'; END IF;
    _n.total_amount := CASE WHEN nullif(_set->>'total', '') IS NOT NULL THEN (_set->>'total')::bigint
                            WHEN _qp THEN round(coalesce(_n.quantity, 1) * _n.unit_price) ELSE _e.total_amount END;
  ELSIF _e.kind IN ('payment', 'discount') THEN
    _n.paid_amount := coalesce(nullif(_set->>'paid', '')::bigint, _e.paid_amount);
    _n.discount_amount := coalesce(nullif(_set->>'discount', '')::bigint, _e.discount_amount);
    IF _n.paid_amount < 0 OR _n.discount_amount < 0 THEN RAISE EXCEPTION '금액을 확인해 주세요'; END IF;
    IF _n.paid_amount + _n.discount_amount = 0 AND _e.paid_amount + _e.discount_amount <> 0 THEN RAISE EXCEPTION '0원으로는 고칠 수 없어요. 없던 입금이면 「지우기」를 눌러 주세요'; END IF;
  END IF;
  _old := public._ledger_line_snap(_e);

  IF _e.book = 'new' THEN
    IF _e.entry_date >= _s THEN RAISE EXCEPTION '장부 전환일(%) 뒤 천년경영 줄은 비교용이라 고치지 않아요', _s; END IF;
    IF _date >= _s THEN RAISE EXCEPTION '장부 전환일(%)부터는 천년경영 줄로 둘 수 없어요. 지운 뒤 「거래 입력」으로 넣어 주세요', _s; END IF;
    SELECT min(entry_date) INTO _first FROM public.ledger_entries WHERE book = 'new' AND customer_id = _cust AND legacy_customer_code IS NOT DISTINCT FROM _e.legacy_customer_code AND kind = 'carry';
    IF _date <> _e.entry_date AND _date < _first THEN RAISE EXCEPTION '이 장부는 %부터예요. 그 뒤 날짜로 적어 주세요', _first; END IF;
    IF _n.total_amount IS DISTINCT FROM _e.total_amount THEN
      -- 부가세는 그 줄이 적힌 방식대로 (영세율 줄은 공급가 = 합계)
      _n.supply_amount := CASE WHEN CASE WHEN _e.total_amount <> 0 THEN _e.vat_amount = 0 ELSE coalesce((SELECT c.tax_type FROM public.customers c WHERE c.id = _cust), '과세') <> '과세' END
                               THEN _n.total_amount ELSE round(_n.total_amount / 1.1) END;
      _n.vat_amount := _n.total_amount - _n.supply_amount;
      _n.is_free := _n.total_amount = 0 AND _n.item_code IS NOT NULL;
    END IF;
    _new := public._ledger_line_snap(_n);
    IF _new = _old THEN RAISE EXCEPTION '바뀐 것이 없어요'; END IF;
    UPDATE public.ledger_entries
       SET entry_date = _n.entry_date, item_name = _n.item_name, spec = _n.spec, quantity = _n.quantity, unit_price = _n.unit_price, supply_amount = _n.supply_amount,
           vat_amount = _n.vat_amount, total_amount = _n.total_amount, paid_amount = _n.paid_amount, discount_amount = _n.discount_amount, is_free = _n.is_free
     WHERE id = _e.id;
    _d0 := public._ledger_delta(_e.kind, _e.total_amount, _e.paid_amount, _e.discount_amount);
    _d1 := public._ledger_delta(_n.kind, _n.total_amount, _n.paid_amount, _n.discount_amount);
    IF _d0 <> _d1 OR _n.entry_date <> _e.entry_date THEN
      _carry := public._ledger_carry_adjust(_cust, _e.legacy_customer_code,
        CASE WHEN _n.entry_date = _e.entry_date THEN jsonb_build_array(jsonb_build_object('d', _e.entry_date, 'a', _d1 - _d0))
             ELSE jsonb_build_array(jsonb_build_object('d', _e.entry_date, 'a', -_d0), jsonb_build_object('d', _n.entry_date, 'a', _d1)) END, _state);
    END IF;
  ELSE
    _old := public._ledger_app_snap(_key);
    _new := _old || jsonb_build_object('date', _n.entry_date, 'name', _n.item_name, 'spec', _n.spec, 'quantity', _n.quantity, 'unit_price', _n.unit_price,
                                       'total', CASE WHEN _n.kind = 'sale' THEN _n.total_amount ELSE 0 END, 'paid', _n.paid_amount, 'discount', _n.discount_amount);
    IF _e.origin_type = 'payment' THEN
      _new := _new || jsonb_strip_nulls(jsonb_build_object('name', _old->'name'))
        || CASE WHEN _set ? 'method' THEN jsonb_build_object('method', nullif(btrim(_set->>'method'), '')) ELSE '{}'::jsonb END
        || CASE WHEN _set ? 'pay_note' THEN jsonb_build_object('note', nullif(left(btrim(_set->>'pay_note'), 200), '')) ELSE '{}'::jsonb END;
    END IF;
    IF _new = _old THEN RAISE EXCEPTION '바뀐 것이 없어요'; END IF;
    PERFORM public._ledger_app_set(_key, _old, _new);
    _new := public._ledger_app_snap(_key);
    IF _new = _old THEN RAISE EXCEPTION '바뀐 것이 없어요'; END IF;
    _data := jsonb_build_object('edit', jsonb_build_object('key', _key, 'before', _old, 'after', _new));
  END IF;

  PERFORM public._refresh_customer_account(_cust);
  _delta := ((_new->>'total')::bigint - (_new->>'paid')::bigint - (_new->>'discount')::bigint) - ((_old->>'total')::bigint - (_old->>'paid')::bigint - (_old->>'discount')::bigint);
  INSERT INTO public.ledger_deletes (id, action, customer_id, amount, line_count, first_date, last_date, items, note, data, deleted_by, deleted_by_name)
  VALUES (_id, 'edit', _cust, _delta, 1, least(_e.entry_date, _date), greatest(_e.entry_date, _date),
          jsonb_build_array(jsonb_build_object('type', _old->>'type', 'origin_id', _e.origin_id, 'key', _key, 'date', _e.entry_date, 'label', left(_new->>'name', 80), 'amount', _delta, 'before', _old, 'after', _new)),
          _note, _data, auth.uid(), public._actor_name(auth.uid()));
  IF _e.book = 'new' THEN
    INSERT INTO public.ledger_line_fixes (fix_id, kind, source_key, customer_id, code, entry_date, amount, new_date, new_amount, before, after)
    SELECT _id, 'edit', _key, _cust, _e.legacy_customer_code, _e.entry_date, -_d0, _n.entry_date, _d1,
           public._ledger_line_content(b) || jsonb_build_object('supply_amount', b->'supply_amount', 'vat_amount', b->'vat_amount', 'is_free', b->'is_free'),
           public._ledger_line_content(a) || jsonb_build_object('supply_amount', a->'supply_amount', 'vat_amount', a->'vat_amount', 'is_free', a->'is_free')
      FROM (SELECT to_jsonb(_e) AS b, to_jsonb(_n) AS a) z;
    PERFORM public._ledger_carry_log(_id, _cust, _carry);
  END IF;
  RETURN jsonb_build_object('edit_id', _id, 'before', _before, 'after', public._ledger_balance(_cust), 'amount', _delta, 'old', _old, 'new', _new,
                            'carry', _carry, 'ask', EXISTS (SELECT 1 FROM jsonb_array_elements(_carry) c WHERE c->>'how' = 'ask'));
END $$;

/** 원장 한 줄 고치기. dry면 어떻게 되는지만 계산한다 */
CREATE OR REPLACE FUNCTION public.edit_ledger_line(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _res jsonb;
BEGIN
  BEGIN
    _res := public._ledger_edit(p);
    IF coalesce((p->>'dry')::boolean, false) THEN RAISE EXCEPTION 'dry' USING ERRCODE = 'ZZDRY'; END IF;
  EXCEPTION WHEN SQLSTATE 'ZZDRY' THEN
    RETURN (_res - 'edit_id') || jsonb_build_object('dry', true);
  END;
  IF (_res->>'ask')::boolean THEN
    RAISE EXCEPTION '천년경영에서도 이 거래를 이미 고쳤는지 골라 주세요' USING HINT = 'ledger_move_ask';
  END IF;
  RETURN _res;
END $$;


/* ── 되살리기·되돌리기 (0127에서 바뀐 곳만) ─────────────────── */

CREATE OR REPLACE FUNCTION public.undo_ledger_delete(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _d public.ledger_deletes; _s jsonb; _l public.ledger_entries; _new int; _pname text; _c uuid; _who text := public.my_employee_name();
  _f record; _fix boolean; _skipped int := 0; _n int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
  SELECT * INTO _d FROM public.ledger_deletes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '지운 기록을 찾지 못했어요'; END IF;
  _fix := EXISTS (SELECT 1 FROM public.ledger_line_fixes WHERE fix_id = p_id);
  -- 기계 판매만 지운 기록은 기계 등록·수정 권한만 있어도 되살린다 (기계 화면에서 지운 것)
  IF NOT public._can_manage_receivables() AND NOT (public.can_manage_used() AND _d.tx IS NULL AND _d.data ? 'machine' AND NOT _d.data ? 'slips' AND NOT _fix) THEN
    RAISE EXCEPTION '미수금 관리 권한이 있어야 되살릴 수 있어요';
  END IF;
  IF _d.undone_at IS NOT NULL THEN RAISE EXCEPTION '이미 되살린 기록이에요'; END IF;
  -- 이름 모름 손님 판매는 처음부터 고객이 비어 있다
  IF _d.customer_id IS NULL AND (_d.tx IS NOT NULL OR _fix OR _d.data ? 'edit' OR _d.data ? 'slips' OR EXISTS (
       SELECT 1 FROM jsonb_array_elements(coalesce(_d.data->'machine'->'history', '[]'::jsonb)) h, LATERAL (VALUES (h->>'from_customer_id'), (h->>'to_customer_id')) v(c)
        WHERE v.c IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.customers WHERE id = v.c::uuid))) THEN
    RAISE EXCEPTION '고객이 지워져서 되살릴 수 없어요';
  END IF;
  IF _d.data ? 'machine' AND NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 판매를 되살리려면 기계 등록·수정 권한도 있어야 해요'; END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_line_fixes a WHERE a.fix_id = p_id AND a.kind <> 'carry' AND public._ledger_line_touched(a.source_key, _d.deleted_at)) THEN
    RAISE EXCEPTION '이 거래를 그 뒤에 또 고치거나 옮겼어요. 나중에 한 것부터 되돌려 주세요';
  END IF;
  -- 먼저 되돌린 것으로 적어야 줄을 다시 넣을 때 지운 기록이 또 걸리지 않는다
  UPDATE public.ledger_deletes SET undone_at = clock_timestamp(), undone_by = auth.uid(), undone_by_name = public._actor_name(auth.uid()) WHERE id = p_id;

  IF _d.data ? 'edit' THEN
    IF public._ledger_app_snap(_d.data->'edit'->>'key') IS DISTINCT FROM _d.data->'edit'->'after' THEN
      RAISE EXCEPTION '고친 뒤에 이 거래가 또 바뀌어서 되돌릴 수 없어요. 원장에서 다시 고쳐 주세요';
    END IF;
    PERFORM public._ledger_app_set(_d.data->'edit'->>'key', _d.data->'edit'->'after', _d.data->'edit'->'before');
  END IF;
  FOR _f IN SELECT * FROM public.ledger_line_fixes WHERE fix_id = p_id ORDER BY id LOOP
    IF _f.kind = 'carry' THEN
      PERFORM public._ledger_carry_undo(_f.source_key, _d.deleted_at, _f.after_amount, _f.amount);
      CONTINUE;
    ELSIF _f.kind = 'delete' THEN
      INSERT INTO public.ledger_entries SELECT (jsonb_populate_record(NULL::public.ledger_entries, _f.before)).* ON CONFLICT (source_key) DO NOTHING;
    ELSE
      UPDATE public.ledger_entries e
         SET entry_date = b.entry_date, item_name = b.item_name, spec = b.spec, quantity = b.quantity, unit_price = b.unit_price, supply_amount = b.supply_amount,
             vat_amount = b.vat_amount, total_amount = b.total_amount, paid_amount = b.paid_amount, discount_amount = b.discount_amount, is_free = b.is_free
        FROM jsonb_populate_record(NULL::public.ledger_entries, _f.before) b
       WHERE e.source_key = _f.source_key AND public._ledger_line_content(to_jsonb(e)) = public._ledger_line_content(_f.after);
    END IF;
    GET DIAGNOSTICS _n = ROW_COUNT;
    IF _n = 0 THEN _skipped := _skipped + 1; END IF; -- 천년경영에서 다시 가져온 새 내용이 있으면 그대로 둔다
  END LOOP;
  PERFORM set_config('app.restoring', 'on', true);

  IF _d.data ? 'machine' THEN PERFORM public._machine_trades_restore(_d.data->'machine'); END IF;

  FOR _s IN SELECT x FROM jsonb_array_elements(coalesce(_d.data->'slips', '[]'::jsonb)) x LOOP
    FOR _l IN SELECT e.* FROM jsonb_array_elements(_s->'lines') j, LATERAL jsonb_populate_record(NULL::public.ledger_entries, j) e LOOP
      INSERT INTO public.ledger_entries SELECT (_l).*;
      _c := _l.customer_id;
      IF _l.item_code IS NOT NULL AND _l.stock_branch IS NOT NULL THEN
        UPDATE public.inventory SET quantity = coalesce(quantity, 0) - _l.quantity::int WHERE part_code = _l.item_code AND branch = _l.stock_branch
        RETURNING quantity, part_name INTO _new, _pname;
        IF FOUND THEN
          INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason, adjusted_by)
          VALUES (_l.stock_branch, _l.item_code, coalesce(_pname, _l.item_name), _new + _l.quantity::int, _new, -_l.quantity::int,
                  CASE WHEN _l.quantity < 0 THEN '거래 입력 반품' ELSE '거래 입력' END, _who);
        END IF;
      END IF;
    END LOOP;
    PERFORM public._refresh_customer_account(_c, true);
    INSERT INTO public.finance_payments
    SELECT (jsonb_populate_record(NULL::public.finance_payments, j)).* FROM jsonb_array_elements(_s->'payments') j;
    PERFORM public._refresh_customer_account(_c);
  END LOOP;

  IF _d.tx IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.deleted_rows WHERE tx = _d.tx) THEN RAISE EXCEPTION '지운 지 오래돼서(180일) 되살릴 수 없어요'; END IF;
    -- 휴지통에서 먼저 되살렸으면 그대로 둔다
    IF EXISTS (SELECT 1 FROM public.deleted_rows WHERE tx = _d.tx AND restored_at IS NULL) THEN PERFORM public.restore_deleted(_d.tx); END IF;
  END IF;
  IF _d.customer_id IS NOT NULL THEN PERFORM public._refresh_customer_account(_d.customer_id); END IF;
  RETURN jsonb_build_object('restored', _d.line_count - _skipped, 'skipped', _skipped, 'after', public._ledger_balance(_d.customer_id));
END $$;

CREATE OR REPLACE FUNCTION public.undo_ledger_move(p_move uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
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
END $$;

CREATE OR REPLACE FUNCTION public.ledger_moves_follow_merge()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  UPDATE public.ledger_moves SET from_customer = NEW.dst_id WHERE from_customer = NEW.src_id;
  UPDATE public.ledger_moves SET to_customer = NEW.dst_id WHERE to_customer = NEW.src_id;
  UPDATE public.ledger_move_lines SET prev_customer_id = NEW.dst_id WHERE prev_customer_id = NEW.src_id;
  UPDATE public.ledger_move_lines SET prev_ref = NEW.dst_id WHERE prev_ref = NEW.src_id;
  UPDATE public.ledger_deletes SET customer_id = NEW.dst_id WHERE customer_id = NEW.src_id;
  UPDATE public.ledger_deletes SET data = replace(data::text, NEW.src_id::text, NEW.dst_id::text)::jsonb
   WHERE undone_at IS NULL AND strpos(data::text, NEW.src_id::text) > 0;
  UPDATE public.ledger_line_fixes SET customer_id = NEW.dst_id WHERE customer_id = NEW.src_id;
  UPDATE public.ledger_line_fixes SET before = replace(before::text, NEW.src_id::text, NEW.dst_id::text)::jsonb WHERE strpos(before::text, NEW.src_id::text) > 0;
  RETURN NULL;
END $$;

/* ── 다시 가져와도 이어지게 ─────────────────────────────── */

/** 다시 가져온 천년경영 줄에 옮기기·고치기·지우기를 했던 차례대로 다시 입힌다. 천년경영에서도 고쳐서 내용이 달라졌으면 천년경영 것을 따른다 */
CREATE OR REPLACE FUNCTION public.ledger_entries_moves_reapply()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _l record;
BEGIN
  FOR _l IN
    SELECT m.moved_at AS at, l.id, l.kind, l.prev_customer_id AS cust, l.new_code, l.before_amount, l.after_amount, m.from_customer, m.to_customer, m.keep_tag, NULL::jsonb AS before, NULL::jsonb AS after
      FROM public.ledger_move_lines l JOIN public.ledger_moves m ON m.id = l.move_id
     WHERE l.source_key = NEW.source_key AND m.undone_at IS NULL AND m.from_customer IS NOT NULL AND m.to_customer IS NOT NULL
    UNION ALL
    SELECT d.deleted_at, f.id, f.kind, f.customer_id, NULL, f.before_amount, f.after_amount, NULL, NULL, NULL, f.before, f.after
      FROM public.ledger_line_fixes f JOIN public.ledger_deletes d ON d.id = f.fix_id
     WHERE f.source_key = NEW.source_key AND d.undone_at IS NULL
     ORDER BY at, id
  LOOP
    IF _l.kind = 'carry' THEN
      -- 천년경영에서도 고쳤으면 이월이 이미 달라져 있으니 그대로 둔다
      IF NEW.customer_id = _l.cust AND NEW.total_amount = _l.before_amount THEN NEW.total_amount := _l.after_amount; END IF;
    ELSIF _l.kind = 'delete' THEN
      IF public._ledger_line_content(to_jsonb(NEW)) = public._ledger_line_content(_l.before) THEN RETURN NULL; END IF;
    ELSIF _l.kind = 'edit' THEN
      IF public._ledger_line_content(to_jsonb(NEW)) = public._ledger_line_content(_l.before) THEN NEW := jsonb_populate_record(NEW, _l.after); END IF;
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

/** 되돌리지 않은 옮기기·고치기·지우기가 천년경영 계정의 잔액을 언제 얼마나 바꿨는지 */
CREATE OR REPLACE FUNCTION public._ledger_line_changes()
RETURNS TABLE(src text, ref uuid, at timestamptz, customer_id uuid, code text, d date, a bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT 'move', m.id, m.moved_at, m.from_customer, l.prev_code, l.entry_date, -l.amount FROM public.ledger_move_lines l JOIN public.ledger_moves m ON m.id = l.move_id WHERE l.kind = 'mj' AND m.undone_at IS NULL
  UNION ALL
  SELECT 'move', m.id, m.moved_at, m.to_customer, l.new_code, l.entry_date, l.amount FROM public.ledger_move_lines l JOIN public.ledger_moves m ON m.id = l.move_id WHERE l.kind = 'mj' AND m.undone_at IS NULL
  UNION ALL
  SELECT 'fix', d.id, d.deleted_at, f.customer_id, f.code, f.entry_date, f.amount FROM public.ledger_line_fixes f JOIN public.ledger_deletes d ON d.id = f.fix_id WHERE f.kind <> 'carry' AND d.undone_at IS NULL
  UNION ALL
  SELECT 'fix', d.id, d.deleted_at, f.customer_id, f.code, f.new_date, f.new_amount FROM public.ledger_line_fixes f JOIN public.ledger_deletes d ON d.id = f.fix_id WHERE f.kind = 'edit' AND d.undone_at IS NULL
$$;

/** 어떤 전기이월을 고친 기록들 (되돌리지 않은 것) */
CREATE OR REPLACE FUNCTION public._ledger_carry_rows(p_key text)
RETURNS TABLE(src text, ref uuid, at timestamptz, a bigint) LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT 'move', m.id, m.moved_at, l.amount FROM public.ledger_move_lines l JOIN public.ledger_moves m ON m.id = l.move_id WHERE l.source_key = p_key AND l.kind = 'carry' AND m.undone_at IS NULL
  UNION ALL
  SELECT 'fix', d.id, d.deleted_at, f.amount FROM public.ledger_line_fixes f JOIN public.ledger_deletes d ON d.id = f.fix_id WHERE f.source_key = p_key AND f.kind = 'carry' AND d.undone_at IS NULL
$$;

/**
 * 고친 뒤에 새 기간을 가져오면 그 파일 첫머리의 전기이월은 천년경영 금액이라, 천년경영에서 아직 안 고쳤으면 고치기 전 잔액이 되살아난다.
 * 이월이 「앞 잔액 + 그 사이 거래」에서 정확히 고친 만큼만 어긋날 때 그만큼 맞추고 기록한다 (다른 까닭으로 어긋난 이월은 건드리지 않는다).
 */
CREATE OR REPLACE FUNCTION public._ledger_carry_follow()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _a record; _c record; _h record; _pk text; _pd date; _pt bigint; _run bigint; _cum bigint; _v bigint; _n int := 0;
BEGIN
  FOR _a IN SELECT DISTINCT x.customer_id, x.code FROM public._ledger_line_changes() x WHERE x.customer_id IS NOT NULL LOOP
    _pk := NULL;
    FOR _c IN SELECT DISTINCT ON (e.entry_date) e.source_key, e.entry_date, e.total_amount FROM public.ledger_entries e
               WHERE e.book = 'new' AND e.customer_id = _a.customer_id AND e.legacy_customer_code IS NOT DISTINCT FROM _a.code AND e.kind = 'carry'
               ORDER BY e.entry_date, e.created_at DESC LOOP
      _v := _c.total_amount;
      IF _pk IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public._ledger_carry_rows(_c.source_key)) THEN
        SELECT coalesce(sum(public._ledger_delta(kind, total_amount, paid_amount, discount_amount)), 0) INTO _run FROM public.ledger_entries
         WHERE book = 'new' AND customer_id = _a.customer_id AND legacy_customer_code IS NOT DISTINCT FROM _a.code AND kind <> 'carry' AND entry_date >= _pd AND entry_date < _c.entry_date;
        SELECT coalesce(sum(z.a), 0) INTO _cum FROM (
          SELECT x.a FROM public._ledger_line_changes() x WHERE x.customer_id = _a.customer_id AND x.code IS NOT DISTINCT FROM _a.code AND x.d >= _pd AND x.d < _c.entry_date
          UNION ALL SELECT r.a FROM public._ledger_carry_rows(_pk) r) z;
        IF _cum <> 0 AND _c.total_amount - (_pt + _run) = -_cum THEN
          FOR _h IN SELECT z.src, z.ref, z.at, sum(z.a)::bigint AS a FROM (
                      SELECT x.src, x.ref, x.at, x.a FROM public._ledger_line_changes() x WHERE x.customer_id = _a.customer_id AND x.code IS NOT DISTINCT FROM _a.code AND x.d >= _pd AND x.d < _c.entry_date
                      UNION ALL SELECT r.src, r.ref, r.at, r.a FROM public._ledger_carry_rows(_pk) r) z
                     GROUP BY z.src, z.ref, z.at HAVING sum(z.a) <> 0 ORDER BY z.at LOOP
            IF _h.src = 'move' THEN
              INSERT INTO public.ledger_move_lines (move_id, kind, source_key, entry_date, label, amount, prev_customer_id, prev_code, new_code, before_amount, after_amount)
              VALUES (_h.ref, 'carry', _c.source_key, _c.entry_date, '전기이월', _h.a, _a.customer_id, _a.code, _a.code, _v, _v + _h.a);
            ELSE
              INSERT INTO public.ledger_line_fixes (fix_id, kind, source_key, customer_id, code, entry_date, amount, before_amount, after_amount)
              VALUES (_h.ref, 'carry', _c.source_key, _a.customer_id, _a.code, _c.entry_date, _h.a, _v, _v + _h.a);
            END IF;
            _v := _v + _h.a;
          END LOOP;
          UPDATE public.ledger_entries SET total_amount = _v WHERE source_key = _c.source_key;
          _n := _n + 1;
        END IF;
      END IF;
      _pk := _c.source_key; _pd := _c.entry_date; _pt := _v;
    END LOOP;
  END LOOP;
  RETURN _n;
END $$;

/** 천년경영 원장을 가져온 뒤: 고친 것에 맞춰 새 이월을 맞추고(위) 고객 잔액을 다시 계산한다 */
CREATE OR REPLACE FUNCTION public.refresh_all_customer_accounts()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _n int;
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 맞출 수 있어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
  _n := public._ledger_carry_follow();
  RETURN public._refresh_all_customer_accounts() || jsonb_build_object('carry_followed', _n);
END $$;

/** 가져오기 전에 그 기간의 예전 줄을 비운다. 다른 기간에서 이 기간으로 날짜를 고쳐 온 줄은 새 파일에 없으니 남긴다 */
CREATE OR REPLACE FUNCTION public.clear_ledger_period(p_book text, p_from date, p_to date, p_codes text[])
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _n int;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '관리자만 천년경영 원장을 가져올 수 있어요'; END IF;
  IF p_book NOT IN ('new', 'old-jh', 'old-gj') OR p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN RAISE EXCEPTION '장부와 기간을 확인해 주세요'; END IF;
  DELETE FROM public.ledger_entries e
   WHERE e.book = p_book AND e.entry_date BETWEEN p_from AND p_to AND e.legacy_customer_code = ANY (p_codes)
     AND NOT EXISTS (SELECT 1 FROM (SELECT f.entry_date FROM public.ledger_line_fixes f JOIN public.ledger_deletes d ON d.id = f.fix_id
                                     WHERE f.source_key = e.source_key AND f.kind = 'edit' AND d.undone_at IS NULL ORDER BY d.deleted_at, f.id LIMIT 1) o
                      WHERE o.entry_date NOT BETWEEN p_from AND p_to);
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;

REVOKE ALL ON FUNCTION public._ledger_line_content(jsonb), public._ledger_line_touched(text, timestamptz), public._ledger_carry_adjust(uuid, text, jsonb, text),
  public._ledger_carry_fix(uuid, uuid, text, int, text), public._ledger_carry_log(uuid, uuid, jsonb), public._ledger_carry_undo(text, timestamptz, bigint, bigint),
  public._ledger_line_snap(public.ledger_entries), public._ledger_app_snap(text), public._ledger_app_set(text, jsonb, jsonb), public._ledger_edit(jsonb), public._ledger_delete(jsonb),
  public._ledger_line_changes(), public._ledger_carry_rows(text), public._ledger_carry_follow(), public.ledger_entries_moves_reapply(), public.ledger_moves_follow_merge(),
  public.edit_ledger_line(jsonb), public.delete_ledger_lines(jsonb), public.undo_ledger_delete(uuid), public.undo_ledger_move(uuid),
  public.refresh_all_customer_accounts(), public.clear_ledger_period(text, date, date, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.edit_ledger_line(jsonb), public.delete_ledger_lines(jsonb), public.undo_ledger_delete(uuid), public.undo_ledger_move(uuid),
  public.refresh_all_customer_accounts(), public.clear_ledger_period(text, date, date, text[]) TO authenticated;

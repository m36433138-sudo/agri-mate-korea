-- 기계 화면의 판매 이력에서도 잘못 넣은 기록 지우기 · 다른 손님으로 옮기기
-- 장부 전환일을 뒤로 옮기면(「천년경영에 맞추기」) 그 전 기계 판매는 거래 원장에 줄이 없어서 원장에서는 고칠 수 없다.
-- 원장 줄이 아니라 판매 이력 한 줄을 골라 0126과 같은 방식으로 지우거나 옮긴다.

-- 지운 기록을 기계 화면에서도 찾게: 그 기록이 있던 기계들
ALTER TABLE public.ledger_deletes ADD COLUMN IF NOT EXISTS machine_ids uuid[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS ledger_deletes_machines_idx ON public.ledger_deletes USING gin (machine_ids);
GRANT SELECT (machine_ids) ON public.ledger_deletes TO authenticated;
CREATE OR REPLACE FUNCTION public.ledger_deletes_machines()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  NEW.machine_ids := coalesce((SELECT array_agg(DISTINCT (h->>'machine_id')::uuid) FROM jsonb_array_elements(coalesce(NEW.data->'machine'->'history', '[]'::jsonb)) h), '{}');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_ledger_deletes_machines ON public.ledger_deletes;
CREATE TRIGGER trg_ledger_deletes_machines BEFORE INSERT ON public.ledger_deletes FOR EACH ROW EXECUTE FUNCTION public.ledger_deletes_machines();

/** 판매 이력 한 줄 지우기. p: history_id, note, dry. 돌려주는 모양은 delete_ledger_lines와 같다 (고객을 모르면 before·after는 null) */
CREATE OR REPLACE FUNCTION public.delete_machine_trade(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _h public.machine_sales_history; _cust uuid; _ids uuid[]; _items jsonb; _together jsonb; _mach jsonb; _before bigint; _id uuid := gen_random_uuid(); _res jsonb;
  _note text := nullif(left(btrim(coalesce(p->>'note', '')), 200), '');
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 등록·수정 권한이 있어야 판매 기록을 지울 수 있어요'; END IF;
  BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
    SELECT * INTO _h FROM public.machine_sales_history WHERE id = nullif(p->>'history_id', '')::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '그 판매 기록을 찾지 못했어요. 이미 지워졌을 수 있어요'; END IF;
    IF _h.event_type NOT IN ('sale', 'return', 'trade_in', 'trade_in_back') THEN RAISE EXCEPTION '이 기록은 지울 수 없어요'; END IF;
    _cust := public._bill_customer(CASE WHEN _h.event_type IN ('sale', 'trade_in_back') THEN _h.to_customer_id ELSE _h.from_customer_id END);
    IF _cust IS NOT NULL THEN
      PERFORM public._refresh_customer_account(_cust);
      _before := public._ledger_balance(_cust);
    END IF;
    _ids := public._machine_trade_chain(ARRAY[_h.id], false);
    WITH t AS (
      SELECT h.id, h.event_date AS d, public._machine_trade_label(h.id) AS label, h.created_at,
             (SELECT coalesce(sum(public._ledger_delta(e.kind, e.total_amount, e.paid_amount, e.discount_amount)), 0)::bigint
                FROM public.ledger_entries e WHERE e.origin_type = 'machine' AND e.origin_id = h.id AND e.book = 'app') AS amt
        FROM public.machine_sales_history h WHERE h.id = ANY (_ids)
    )
    SELECT jsonb_agg(jsonb_build_object('type', 'machine', 'origin_id', id, 'date', d, 'label', label, 'amount', amt) ORDER BY created_at, label),
           coalesce(jsonb_agg(jsonb_build_object('label', label, 'amount', amt) ORDER BY created_at, label) FILTER (WHERE id <> _h.id), '[]'::jsonb)
      INTO _items, _together FROM t;
    _mach := public._machine_trades_delete(_ids);
    IF _cust IS NOT NULL THEN PERFORM public._refresh_customer_account(_cust); END IF;
    INSERT INTO public.ledger_deletes (id, customer_id, amount, line_count, first_date, last_date, items, note, data, deleted_by, deleted_by_name)
    SELECT _id, _cust, coalesce(sum((i->>'amount')::bigint), 0), count(*), min((i->>'date')::date), max((i->>'date')::date), _items, _note,
           jsonb_build_object('machine', _mach - 'effects'), auth.uid(), public._actor_name(auth.uid())
      FROM jsonb_array_elements(_items) i;
    _res := jsonb_build_object('delete_id', _id, 'line_count', jsonb_array_length(_items), 'before', _before,
                               'after', CASE WHEN _cust IS NOT NULL THEN public._ledger_balance(_cust) END, 'together', _together, 'machines', _mach->'effects');
    IF coalesce((p->>'dry')::boolean, false) THEN RAISE EXCEPTION 'dry' USING ERRCODE = 'ZZDRY'; END IF;
  EXCEPTION WHEN SQLSTATE 'ZZDRY' THEN
    RETURN (_res - 'delete_id') || jsonb_build_object('dry', true);
  END;
  RETURN _res;
END $$;

/** 판매 이력 한 줄(딸린 기록까지)을 다른 손님 것으로. p: history_id, to_customer, note, dry. 돌려주는 모양은 move_ledger_lines와 같다 */
CREATE OR REPLACE FUNCTION public.move_machine_trade(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _h public.machine_sales_history; _who uuid; _from uuid; _to uuid := nullif(p->>'to_customer', '')::uuid; _name text; _head text; _move uuid := gen_random_uuid();
  _fb bigint; _tb bigint; _mt jsonb; _res jsonb;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 등록·수정 권한이 있어야 판매 기록을 옮길 수 있어요'; END IF;
  BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
    SELECT * INTO _h FROM public.machine_sales_history WHERE id = nullif(p->>'history_id', '')::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '그 판매 기록을 찾지 못했어요. 이미 지워졌을 수 있어요'; END IF;
    IF _h.event_type NOT IN ('sale', 'return', 'trade_in', 'trade_in_back') THEN RAISE EXCEPTION '이 기록은 옮길 수 없어요'; END IF;
    _who := CASE WHEN _h.event_type IN ('sale', 'trade_in_back') THEN _h.to_customer_id ELSE _h.from_customer_id END;
    IF _who IS NULL THEN RAISE EXCEPTION '구매자를 모르는 판매예요. 기계 화면의 「구매자 고객 연결」로 이어 주세요'; END IF;
    _from := public._bill_customer(_who);
    SELECT c.name, h.name INTO _name, _head FROM public.customers c LEFT JOIN public.customers h ON h.id = c.bill_to WHERE c.id = _to;
    IF NOT FOUND THEN RAISE EXCEPTION '받을 손님을 골라 주세요'; END IF;
    IF _to IN (_who, _from) THEN RAISE EXCEPTION '지금 손님과 같은 손님이에요. 다른 손님을 골라 주세요'; END IF;
    IF _head IS NOT NULL THEN RAISE EXCEPTION '% 님 거래는 「미수 함께」로 % 님 장부에 적어요. % 님을 골라 주세요', _name, _head, _head; END IF;
    PERFORM public._refresh_customer_account(_from);
    PERFORM public._refresh_customer_account(_to);
    _fb := public._ledger_balance(_from);
    _tb := public._ledger_balance(_to);
    INSERT INTO public.ledger_moves (id, from_customer, to_customer, keep_tag, note, moved_by, moved_by_name)
    VALUES (_move, _from, _to, false, nullif(left(btrim(coalesce(p->>'note', '')), 200), ''), auth.uid(), public._actor_name(auth.uid()));
    _mt := public._machine_trades_move(_move, ARRAY[_h.id], _from, _to);
    PERFORM public._refresh_customer_account(_from);
    PERFORM public._refresh_customer_account(_to);
    UPDATE public.ledger_moves m SET amount = s.amt, line_count = s.n, first_date = s.d0, last_date = s.d1
      FROM (SELECT coalesce(sum(amount), 0) AS amt, count(*) AS n, min(entry_date) AS d0, max(entry_date) AS d1
              FROM public.ledger_move_lines WHERE move_id = _move AND kind = 'machine') s WHERE m.id = _move;
    SELECT jsonb_build_object('move_id', _move, 'amount', m.amount, 'line_count', m.line_count, 'from', jsonb_build_object('before', _fb, 'after', public._ledger_balance(_from)),
             'to', jsonb_build_object('before', _tb, 'after', public._ledger_balance(_to)), 'together', _mt, 'carry', '[]'::jsonb, 'ask', false)
      INTO _res FROM public.ledger_moves m WHERE m.id = _move;
    IF coalesce((p->>'dry')::boolean, false) THEN RAISE EXCEPTION 'dry' USING ERRCODE = 'ZZDRY'; END IF;
  EXCEPTION WHEN SQLSTATE 'ZZDRY' THEN
    RETURN (_res - 'move_id') || jsonb_build_object('dry', true);
  END;
  RETURN _res;
END $$;

/* ── 되살리기·되돌리기: 기계 화면에서 한 것은 기계 권한만으로 (나머지는 0126과 같다) ── */

CREATE OR REPLACE FUNCTION public.undo_ledger_delete(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _d public.ledger_deletes; _s jsonb; _l public.ledger_entries; _new int; _pname text; _c uuid; _who text := public.my_employee_name();
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
  SELECT * INTO _d FROM public.ledger_deletes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '지운 기록을 찾지 못했어요'; END IF;
  -- 기계 판매만 지운 기록은 기계 등록·수정 권한만 있어도 되살린다 (기계 화면에서 지운 것)
  IF NOT public._can_manage_receivables() AND NOT (public.can_manage_used() AND _d.tx IS NULL AND _d.data ? 'machine' AND NOT _d.data ? 'slips') THEN
    RAISE EXCEPTION '미수금 관리 권한이 있어야 되살릴 수 있어요';
  END IF;
  IF _d.undone_at IS NOT NULL THEN RAISE EXCEPTION '이미 되살린 기록이에요'; END IF;
  -- 이름 모름 손님 판매는 처음부터 고객이 비어 있다
  IF _d.customer_id IS NULL AND (_d.tx IS NOT NULL OR _d.data ? 'slips' OR EXISTS (
       SELECT 1 FROM jsonb_array_elements(coalesce(_d.data->'machine'->'history', '[]'::jsonb)) h, LATERAL (VALUES (h->>'from_customer_id'), (h->>'to_customer_id')) v(c)
        WHERE v.c IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.customers WHERE id = v.c::uuid))) THEN
    RAISE EXCEPTION '고객이 지워져서 되살릴 수 없어요';
  END IF;
  IF _d.data ? 'machine' AND NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 판매를 되살리려면 기계 등록·수정 권한도 있어야 해요'; END IF;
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
  UPDATE public.ledger_deletes SET undone_at = clock_timestamp(), undone_by = auth.uid(), undone_by_name = public._actor_name(auth.uid()) WHERE id = p_id;
  RETURN jsonb_build_object('restored', _d.line_count, 'after', public._ledger_balance(_d.customer_id));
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

REVOKE ALL ON FUNCTION public.ledger_deletes_machines(), public.delete_machine_trade(jsonb), public.move_machine_trade(jsonb),
  public.undo_ledger_delete(uuid), public.undo_ledger_move(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_machine_trade(jsonb), public.move_machine_trade(jsonb), public.undo_ledger_delete(uuid), public.undo_ledger_move(uuid) TO authenticated;

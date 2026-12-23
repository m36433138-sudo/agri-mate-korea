-- 거래 원장: 기계 판매도 다른 고객 장부로 옮기기 + 잘못 넣은 거래 지우기(되살리기)
-- 지우기는 원장 줄이 아니라 그 거래(기계 판매·반납·보상 중고, 수리, 부품 판매, 거래 입력, 입금, 직접 입력)를 지운다.
-- 기계 판매를 지우면 그 판매를 처음부터 안 한 것처럼 기계·매물·원가도 판매 전으로 돌아간다.

CREATE TABLE IF NOT EXISTS public.ledger_deletes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  amount bigint NOT NULL DEFAULT 0,
  line_count int NOT NULL DEFAULT 0,
  first_date date,
  last_date date,
  -- 지운 거래 목록 [{type, origin_id, date, label, amount}]
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  note text CHECK (note IS NULL OR char_length(note) <= 200),
  -- 되살릴 때 쓰는 원래 값 (매입가·원가가 들어 있어 화면에는 안 보낸다)
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- 수리·부품 판매·입금·직접 입력은 휴지통(deleted_rows)에 같은 번호로 들어 있다
  tx bigint,
  deleted_by uuid,
  deleted_by_name text,
  deleted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  undone_by uuid,
  undone_by_name text,
  undone_at timestamptz
);
CREATE INDEX IF NOT EXISTS ledger_deletes_customer_idx ON public.ledger_deletes (customer_id);
ALTER TABLE public.ledger_deletes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "staff read ledger deletes" ON public.ledger_deletes;
CREATE POLICY "staff read ledger deletes" ON public.ledger_deletes FOR SELECT TO authenticated USING ((SELECT public.is_staff((SELECT auth.uid()))));
REVOKE ALL ON public.ledger_deletes FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, customer_id, amount, line_count, first_date, last_date, items, note, deleted_by, deleted_by_name, deleted_at, undone_by, undone_by_name, undone_at)
  ON public.ledger_deletes TO authenticated;
GRANT ALL ON public.ledger_deletes TO service_role;

ALTER TABLE public.ledger_move_lines DROP CONSTRAINT IF EXISTS ledger_move_lines_kind_check;
ALTER TABLE public.ledger_move_lines ADD CONSTRAINT ledger_move_lines_kind_check
  CHECK (kind IN ('mj', 'carry', 'repair', 'part_sale', 'slip', 'manual', 'payment', 'machine', 'machine_owner'));

/* ── 기계 판매 한 건에 딸린 기록 ─────────────────────────── */

/**
 * 고른 판매 이력에 딸린 기록까지 모은다.
 *  - 한 번에 저장된 줄: 같이 판 작업기, 보상 중고, 반납 때 같이 적힌 작업기 반납·보상 중고 돌려줌
 *  - 그 판매를 취소한 반납, 같은 날 그 기계에 잘못 누른 「중고 인수」, 같은 값으로 두 번 저장된 판매
 * p_up: 반납·보상 중고를 골랐을 때 원래 판매까지 거슬러 올라간다 (옮길 때는 한 덩어리로 움직여야 한다)
 */
CREATE OR REPLACE FUNCTION public._machine_trade_chain(p_ids uuid[], p_up boolean)
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _ids uuid[] := p_ids; _add uuid[];
BEGIN
  LOOP
    SELECT array_agg(DISTINCT r.id) INTO _add
      FROM public.machine_sales_history h JOIN public.machine_sales_history r ON r.id <> h.id
     WHERE h.id = ANY (_ids) AND r.id <> ALL (_ids) AND (
       (h.event_type IN ('sale', 'return') AND r.related_machine_id = h.machine_id AND r.machine_id <> h.machine_id AND r.created_at = h.created_at)
       -- 0067 때 판매에 이어 붙인 예전 보상 중고 (따로 저장돼서 시각이 다르다)
       OR (h.event_type = 'sale' AND r.event_type = 'trade_in' AND r.related_machine_id = h.machine_id
           AND r.from_customer_id IS NOT DISTINCT FROM h.to_customer_id AND r.event_date = h.event_date
           AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history s WHERE s.machine_id = h.machine_id AND s.event_type = 'sale' AND s.created_at = r.created_at))
       OR (h.event_type = 'sale' AND r.machine_id = h.machine_id AND r.created_at > h.created_at AND r.from_customer_id IS NOT DISTINCT FROM h.to_customer_id
           AND (r.event_type = 'return' OR (r.event_type = 'trade_in' AND r.related_machine_id IS NULL AND r.event_date = h.event_date))
           AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history s WHERE s.machine_id = h.machine_id AND s.event_type = 'sale'
                              AND s.created_at > h.created_at AND s.created_at < r.created_at))
       OR (h.event_type = 'sale' AND r.event_type = 'sale' AND r.machine_id = h.machine_id AND r.created_at > h.created_at
           AND r.to_customer_id = h.to_customer_id AND r.event_date = h.event_date AND r.price = h.price
           AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history x WHERE x.machine_id = h.machine_id AND x.event_type = 'return'
                              AND x.created_at > h.created_at AND x.created_at < r.created_at))
       OR (h.event_type = 'trade_in' AND r.event_type = 'trade_in_back' AND r.machine_id = h.machine_id AND r.related_machine_id = h.related_machine_id
           AND r.created_at > h.created_at)
       OR (p_up AND h.related_machine_id IS NOT NULL AND r.machine_id = h.related_machine_id AND r.event_type IN ('sale', 'return') AND r.created_at = h.created_at)
       OR (p_up AND h.event_type = 'trade_in' AND r.event_type = 'sale' AND r.machine_id = h.related_machine_id
           AND r.to_customer_id IS NOT DISTINCT FROM h.from_customer_id AND r.event_date = h.event_date)
       OR (p_up AND h.event_type = 'trade_in_back' AND r.event_type = 'trade_in' AND r.machine_id = h.machine_id AND r.related_machine_id = h.related_machine_id
           AND r.created_at < h.created_at)
       OR (p_up AND h.event_type = 'return' AND r.event_type = 'sale' AND r.machine_id = h.machine_id AND r.created_at < h.created_at
           AND r.to_customer_id IS NOT DISTINCT FROM h.from_customer_id
           AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history s WHERE s.machine_id = h.machine_id AND s.event_type = 'sale'
                              AND s.created_at > r.created_at AND s.created_at < h.created_at)));
    EXIT WHEN _add IS NULL;
    _ids := _ids || _add;
  END LOOP;
  RETURN _ids;
END $$;

CREATE OR REPLACE FUNCTION public._machine_trade_label(p_id uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT left(CASE h.event_type WHEN 'sale' THEN '기계 판매' WHEN 'return' THEN '판매 취소(반납)' WHEN 'trade_in_back' THEN '보상 중고 돌려줌'
                   WHEN 'trade_in' THEN CASE WHEN h.related_machine_id IS NULL THEN '중고 인수' ELSE '보상 중고' END ELSE '고객 연결' END
              || ' · ' || coalesce(m.model_name, '기계') || CASE WHEN coalesce(h.price, 0) > 0 THEN ' ' || to_char(h.price, 'FM999,999,999,990') || '원' ELSE '' END, 80)
    FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id WHERE h.id = p_id
$$;

/** 달린 작업기 기억해 두기 → 본기계와 작업기를 모두 바꾼 뒤 다시 달기 (주인이 달라지는 순간 트리거가 떼어 놓는다) */
CREATE OR REPLACE FUNCTION public._machine_mounts(p_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('unit', id, 'host', mounted_on)), '[]'::jsonb) FROM public.machines
   WHERE mounted_on IS NOT NULL AND (id = ANY (p_ids) OR mounted_on = ANY (p_ids))
$$;
CREATE OR REPLACE FUNCTION public._machine_remount(p jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $$
  UPDATE public.machines u SET mounted_on = h.id
    FROM jsonb_array_elements(p) x, public.machines h
   WHERE u.id = (x->>'unit')::uuid AND h.id = (x->>'host')::uuid AND u.mounted_on IS NULL
     AND u.kind = '작업기' AND h.kind = '본기계' AND u.customer_id IS NOT DISTINCT FROM h.customer_id
     AND (u.customer_id IS NOT NULL OR u.status IS NOT DISTINCT FROM h.status)
$$;

/** 기계 판매 한 덩어리를 받는 고객 것으로: 판매 이력의 고객, 지금 그 고객 기계면 기계 주인도. 고른 것 말고 같이 옮긴 것의 이름을 돌려준다 */
CREATE OR REPLACE FUNCTION public._machine_trades_move(p_move uuid, p_ids uuid[], p_from uuid, p_to uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _chain uuid[]; _r record; _m record; _amt bigint; _units jsonb; _more jsonb;
BEGIN
  IF p_ids IS NULL THEN RETURN '[]'::jsonb; END IF;
  _chain := public._machine_trade_chain(p_ids, true);
  SELECT coalesce(jsonb_agg(public._machine_trade_label(h.id) ORDER BY h.created_at), '[]'::jsonb) INTO _more
    FROM public.machine_sales_history h WHERE h.id = ANY (_chain) AND h.id <> ALL (p_ids)
     AND (public._bill_customer(h.from_customer_id) = p_from OR public._bill_customer(h.to_customer_id) = p_from);
  -- 판매가 먼저, 반납이 나중: 반납 줄은 그 고객에게 판 기록을 찾아 매출 취소 금액을 적는다
  FOR _r IN SELECT h.*, CASE WHEN h.event_type IN ('sale', 'trade_in_back', 'customer_link') THEN h.to_customer_id ELSE h.from_customer_id END AS who
              FROM public.machine_sales_history h WHERE h.id = ANY (_chain) ORDER BY h.created_at, (h.event_type <> 'sale'), h.id FOR UPDATE LOOP
    CONTINUE WHEN _r.who IS NULL OR public._bill_customer(_r.who) <> p_from;
    SELECT coalesce(sum(public._ledger_delta(kind, total_amount, paid_amount, discount_amount)), 0) INTO _amt
      FROM public.ledger_entries WHERE origin_type = 'machine' AND origin_id = _r.id AND customer_id = p_from;
    INSERT INTO public.ledger_move_lines (move_id, kind, origin_id, entry_date, label, amount, prev_customer_id, prev_ref)
    VALUES (p_move, 'machine', _r.id, _r.event_date, public._machine_trade_label(_r.id), _amt, p_from, _r.who);
    UPDATE public.machine_sales_history
       SET from_customer_id = CASE WHEN from_customer_id = _r.who THEN p_to ELSE from_customer_id END,
           to_customer_id = CASE WHEN to_customer_id = _r.who THEN p_to ELSE to_customer_id END
     WHERE id = _r.id;
    IF _r.event_type = 'trade_in' THEN
      UPDATE public.used_listings u SET prev_owner_customer_id = c.id, prev_owner_name = c.name, prev_owner_phone = c.phone
        FROM public.customers c WHERE u.machine_id = _r.machine_id AND u.prev_owner_customer_id = _r.who AND c.id = p_to;
    END IF;
  END LOOP;
  _units := public._machine_mounts((SELECT array_agg(machine_id) FROM public.machine_sales_history WHERE id = ANY (_chain)));
  FOR _m IN SELECT m.id, m.customer_id FROM public.machines m
             WHERE m.id IN (SELECT machine_id FROM public.machine_sales_history WHERE id = ANY (_chain)) AND m.status = '판매완료'
               AND m.customer_id IS NOT NULL AND public._bill_customer(m.customer_id) = p_from
               AND (SELECT l.id FROM public.machine_sales_history l WHERE l.machine_id = m.id ORDER BY l.event_date DESC, l.created_at DESC LIMIT 1) = ANY (_chain)
             FOR UPDATE OF m LOOP
    INSERT INTO public.ledger_move_lines (move_id, kind, origin_id, amount, prev_customer_id, prev_ref) VALUES (p_move, 'machine_owner', _m.id, 0, p_from, _m.customer_id);
    UPDATE public.machines SET customer_id = p_to WHERE id = _m.id;
  END LOOP;
  PERFORM public._machine_remount(_units);
  RETURN _more;
END $$;

/* ── 기계 판매·반납 기록 지우기 ─────────────────────────── */

/**
 * 고른 판매 이력(딸린 것 포함)을 지우고 기계를 그 전 모습으로 돌린다.
 *  - 판매를 지우면 재고로, 반납만 지우면 다시 판 상태로, 보상 중고를 지우면 받기 전 상태로
 *  - 그 뒤에 다른 기록이 있거나 기계 정보를 따로 고쳤으면 기계는 지금 그대로 둔다
 * 돌려주는 값은 되살리기에 쓴다 (판매 이력·기계·매물·원가의 원래 값과 지운 뒤 값).
 */
CREATE OR REPLACE FUNCTION public._machine_trades_delete(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _mids uuid[]; _all uuid[]; _out jsonb; _units jsonb; _effects jsonb := '[]'::jsonb;
  _m public.machines; _l public.machine_sales_history; _e public.machine_sales_history; _t public.machine_sales_history; _s public.machine_sales_history;
  _ul public.used_listings; _ps jsonb; _act text; _same boolean; _skip text := coalesce(current_setting('app.trash_skip', true), '');
BEGIN
  SELECT array_agg(DISTINCT machine_id) INTO _mids FROM public.machine_sales_history WHERE id = ANY (p_ids);
  SELECT array_agg(id) INTO _all FROM public.machines WHERE id = ANY (_mids) OR mounted_on = ANY (_mids);
  PERFORM 1 FROM public.machines WHERE id = ANY (_all) ORDER BY id FOR UPDATE;
  _units := public._machine_mounts(_mids);
  _out := jsonb_build_object(
    'history', (SELECT jsonb_agg(to_jsonb(h) ORDER BY h.created_at, (h.event_type <> 'sale')) FROM public.machine_sales_history h WHERE h.id = ANY (p_ids)),
    'machines', (SELECT jsonb_agg(to_jsonb(m)) FROM public.machines m WHERE m.id = ANY (_all)),
    'listings', (SELECT coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) FROM public.used_listings l WHERE l.machine_id = ANY (_mids)),
    'costs', (SELECT coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb) FROM public.machine_sale_costs c WHERE c.machine_id = ANY (_mids)),
    'mounts', _units);
  PERFORM set_config('app.trash_skip', 'on', true);

  FOR _m IN SELECT * FROM public.machines WHERE id = ANY (_mids) ORDER BY (kind = '작업기'), id LOOP
    _act := 'kept';
    SELECT * INTO _ul FROM public.used_listings WHERE machine_id = _m.id;
    SELECT * INTO _l FROM public.machine_sales_history WHERE machine_id = _m.id ORDER BY event_date DESC, created_at DESC LIMIT 1;
    _same := _l.id = ANY (p_ids) AND CASE WHEN _l.event_type IN ('sale', 'trade_in_back', 'customer_link')
                                          THEN _m.status = '판매완료' AND _m.customer_id IS NOT DISTINCT FROM _l.to_customer_id
                                          ELSE _m.status = '재고중' END;
    IF _same THEN
      -- 끝에서부터 이어지는 지울 기록 가운데 가장 앞: 그 기록이 있기 전 모습으로 돌아간다
      SELECT h.* INTO _e FROM public.machine_sales_history h
       WHERE h.machine_id = _m.id AND h.id = ANY (p_ids)
         AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history k WHERE k.machine_id = _m.id AND k.id <> ALL (p_ids)
                            AND (k.event_date, k.created_at) > (h.event_date, h.created_at))
       ORDER BY h.event_date, h.created_at LIMIT 1;
      IF _e.event_type = 'sale' AND _m.status = '판매완료' THEN
        UPDATE public.machines SET status = '재고중', customer_id = NULL, sale_price = NULL, sale_date = NULL WHERE id = _m.id;
        -- 매물은 판매 준비로 돌아가고, 전 주인은 팔기 전 그대로
        UPDATE public.used_listings SET prev_owner_customer_id = _ul.prev_owner_customer_id, prev_owner_name = _ul.prev_owner_name,
               prev_owner_phone = _ul.prev_owner_phone, fuel_card_status = _ul.fuel_card_status WHERE id = _ul.id;
        _act := 'stock';
      ELSIF _e.event_type = 'return' THEN
        SELECT * INTO _s FROM public.machine_sales_history
         WHERE machine_id = _m.id AND event_type = 'sale' AND to_customer_id IS NOT DISTINCT FROM _e.from_customer_id AND created_at < _e.created_at
         ORDER BY created_at DESC LIMIT 1;
        IF NOT FOUND THEN RAISE EXCEPTION '%을(를) 판 기록이 없어서 반납만 지울 수 없어요. 기계 화면에서 다시 판매 처리해 주세요', _m.model_name; END IF;
        UPDATE public.machines SET status = '판매완료', customer_id = _e.from_customer_id, sale_price = _s.price, sale_date = _s.event_date WHERE id = _m.id;
        UPDATE public.machine_sale_costs SET history_id = _s.id, updated_at = now()
         WHERE machine_id = _m.id AND history_id IS NULL AND NOT EXISTS (SELECT 1 FROM public.machine_sale_costs WHERE history_id = _s.id);
        _act := 'sold';
      ELSIF _e.event_type = 'trade_in' AND _l.event_type = 'trade_in' AND _e.related_machine_id IS DISTINCT FROM _m.id THEN
        _ps := coalesce(_e.prev_state, '{}'::jsonb);
        IF NOT (_ps ? 'status') THEN
          -- 판매 처리에서 새로 만든 보상 중고: 우리 재고가 아니라 손님 기계(타사기계)로 남긴다
          UPDATE public.machines SET status = '판매완료', machine_type = '타사기계', customer_id = _e.from_customer_id, sale_price = NULL, sale_date = NULL, purchase_price = NULL,
                 notes = concat_ws(' / ', nullif(notes, ''), '보상 중고로 잘못 올려 지움') WHERE id = _m.id;
        ELSE
          UPDATE public.machines
             SET machine_type = _ps->>'machine_type', status = _ps->>'status', customer_id = nullif(_ps->>'customer_id', '')::uuid,
                 sale_price = nullif(_ps->>'sale_price', '')::numeric, sale_date = nullif(_ps->>'sale_date', '')::date,
                 entry_date = coalesce(nullif(_ps->>'entry_date', '')::date, entry_date), purchase_price = nullif(_ps->>'purchase_price', '')::numeric
           WHERE id = _m.id;
        END IF;
        IF jsonb_typeof(_ps->'listing') = 'object' THEN
          UPDATE public.used_listings
             SET status = _ps->'listing'->>'status', publish_market = coalesce((_ps->'listing'->>'publish_market')::boolean, false),
                 listed_at = nullif(_ps->'listing'->>'listed_at', '')::timestamptz, sold_at = nullif(_ps->'listing'->>'sold_at', '')::timestamptz,
                 prev_owner_customer_id = nullif(_ps->'listing'->>'prev_owner_customer_id', '')::uuid,
                 prev_owner_name = _ps->'listing'->>'prev_owner_name', prev_owner_phone = _ps->'listing'->>'prev_owner_phone',
                 fuel_card_status = coalesce(_ps->'listing'->>'fuel_card_status', 'pending')
           WHERE machine_id = _m.id;
        ELSE
          DELETE FROM public.used_listings WHERE machine_id = _m.id;
        END IF;
        _act := 'back';
      ELSIF _e.event_type = 'trade_in_back' THEN
        SELECT * INTO _t FROM public.machine_sales_history
         WHERE machine_id = _m.id AND event_type = 'trade_in' AND related_machine_id IS NOT DISTINCT FROM _e.related_machine_id AND created_at < _e.created_at
         ORDER BY created_at DESC LIMIT 1;
        IF FOUND THEN
          UPDATE public.machines SET status = '재고중', machine_type = '중고기계', customer_id = NULL, sale_price = NULL, sale_date = NULL,
                 entry_date = _t.event_date, purchase_price = _t.price WHERE id = _m.id;
          _act := 'stock';
        END IF;
      END IF;
    END IF;
    IF _act = 'kept' THEN
      SELECT * INTO _t FROM public.machine_sales_history WHERE machine_id = _m.id AND id = ANY (p_ids) ORDER BY event_date DESC, created_at DESC LIMIT 1;
      IF _t.event_type = 'trade_in' AND _t.related_machine_id IS NOT NULL AND _t.related_machine_id <> _m.id THEN
        RAISE EXCEPTION '보상으로 받은 %은(는) 그 뒤에 팔거나 고쳐서 같이 지울 수 없어요. 그 기계의 판매부터 지우거나, 기계 화면에서 「판매 취소(반납)」를 써 주세요', _m.model_name;
      END IF;
    END IF;
    -- 같은 날 잘못 누른 「중고 인수」가 바꿔 둔 입고일·매입가·구분을 되돌린다 (그 뒤에 고친 칸은 그대로)
    FOR _t IN SELECT * FROM public.machine_sales_history WHERE machine_id = _m.id AND id = ANY (p_ids) AND event_type = 'trade_in'
                 AND related_machine_id IS NULL AND prev_state ? 'status' ORDER BY created_at DESC LOOP
      UPDATE public.machines
         SET entry_date = CASE WHEN entry_date = _t.event_date THEN coalesce(nullif(_t.prev_state->>'entry_date', '')::date, entry_date) ELSE entry_date END,
             purchase_price = CASE WHEN _t.price IS NOT NULL AND purchase_price = _t.price THEN nullif(_t.prev_state->>'purchase_price', '')::numeric ELSE purchase_price END,
             machine_type = CASE WHEN machine_type = '중고기계' THEN coalesce(_t.prev_state->>'machine_type', machine_type) ELSE machine_type END
       WHERE id = _m.id AND status = '재고중';
      DELETE FROM public.used_listings u USING public.machines m
       WHERE u.machine_id = _m.id AND m.id = _m.id AND m.machine_type <> '중고기계' AND u.created_at >= _t.created_at;
    END LOOP;
    -- 지우는 판매의 원가는 버리지 않고 재고 원가로 돌려 둔다
    IF NOT EXISTS (SELECT 1 FROM public.machine_sale_costs WHERE machine_id = _m.id AND history_id IS NULL)
       AND EXISTS (SELECT 1 FROM public.machines WHERE id = _m.id AND status = '재고중') THEN
      UPDATE public.machine_sale_costs SET history_id = NULL, updated_at = now()
       WHERE id = (SELECT c.id FROM public.machine_sale_costs c JOIN public.machine_sales_history h ON h.id = c.history_id
                    WHERE h.machine_id = _m.id AND h.id = ANY (p_ids) ORDER BY h.created_at DESC LIMIT 1);
    END IF;
    _effects := _effects || (SELECT jsonb_build_object('machine_id', m.id, 'model', m.model_name, 'serial', m.serial_number, 'status', m.status, 'act', _act)
                               FROM public.machines m WHERE m.id = _m.id);
  END LOOP;
  PERFORM public._machine_remount(_units);

  DELETE FROM public.machine_sales_history WHERE id = ANY (p_ids);
  PERFORM set_config('app.trash_skip', _skip, true);
  RETURN _out || jsonb_build_object('effects', _effects,
    'machines_after', (SELECT jsonb_agg(to_jsonb(m)) FROM public.machines m WHERE m.id = ANY (_all)),
    'listings_after', (SELECT coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) FROM public.used_listings l WHERE l.machine_id = ANY (_mids)));
END $$;

/** _machine_trades_delete가 남긴 값으로 되살린다. 그사이 그 기계를 다시 팔거나 고쳤으면 거절 */
CREATE OR REPLACE FUNCTION public._machine_trades_restore(p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _r record; _b public.machines; _a public.machines; _c public.machines; _changed uuid[] := '{}'; _row jsonb;
BEGIN
  FOR _r IN SELECT b AS before, (SELECT x FROM jsonb_array_elements(p->'machines_after') x WHERE x->>'id' = b->>'id') AS after
              FROM jsonb_array_elements(p->'machines') b LOOP
    _b := jsonb_populate_record(NULL::public.machines, _r.before);
    _a := jsonb_populate_record(NULL::public.machines, _r.after);
    CONTINUE WHEN (_b.status, _b.customer_id, _b.sale_price, _b.sale_date, _b.machine_type, _b.entry_date, _b.purchase_price, _b.notes)
                  IS NOT DISTINCT FROM (_a.status, _a.customer_id, _a.sale_price, _a.sale_date, _a.machine_type, _a.entry_date, _a.purchase_price, _a.notes);
    SELECT * INTO _c FROM public.machines WHERE id = _b.id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '% 기계가 지워져서 되살릴 수 없어요', _b.model_name; END IF;
    IF (_c.status, _c.customer_id, _c.sale_price, _c.sale_date) IS DISTINCT FROM (_a.status, _a.customer_id, _a.sale_price, _a.sale_date) THEN
      RAISE EXCEPTION '지운 뒤에 % 기계를 다시 팔거나 고쳐서 되살릴 수 없어요', _b.model_name;
    END IF;
    UPDATE public.machines
       SET status = _b.status, customer_id = _b.customer_id, sale_price = _b.sale_price, sale_date = _b.sale_date,
           machine_type = CASE WHEN _b.machine_type IS DISTINCT FROM _a.machine_type THEN _b.machine_type ELSE machine_type END,
           entry_date = CASE WHEN _b.entry_date IS DISTINCT FROM _a.entry_date THEN _b.entry_date ELSE entry_date END,
           purchase_price = CASE WHEN _b.purchase_price IS DISTINCT FROM _a.purchase_price THEN _b.purchase_price ELSE purchase_price END,
           notes = CASE WHEN _b.notes IS DISTINCT FROM _a.notes THEN _b.notes ELSE notes END,
           storage_location = coalesce(storage_location, _b.storage_location)
     WHERE id = _b.id;
    _changed := _changed || _b.id;
  END LOOP;
  PERFORM public._machine_remount(p->'mounts');
  -- 매물: 기계가 바뀐 것만 원래대로
  DELETE FROM public.used_listings u WHERE u.machine_id = ANY (_changed)
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p->'listings') l WHERE l->>'id' = u.id::text);
  FOR _row IN SELECT l FROM jsonb_array_elements(p->'listings') l WHERE (l->>'machine_id')::uuid = ANY (_changed) LOOP
    UPDATE public.used_listings u
       SET status = b.status, publish_market = b.publish_market, listed_at = b.listed_at, sold_at = b.sold_at, fuel_card_status = b.fuel_card_status,
           prev_owner_customer_id = b.prev_owner_customer_id, prev_owner_name = b.prev_owner_name, prev_owner_phone = b.prev_owner_phone
      FROM jsonb_populate_record(NULL::public.used_listings, _row) b WHERE u.id = b.id;
    IF NOT FOUND THEN INSERT INTO public.used_listings SELECT * FROM jsonb_populate_record(NULL::public.used_listings, _row); END IF;
  END LOOP;
  INSERT INTO public.machine_sales_history
  SELECT (jsonb_populate_record(NULL::public.machine_sales_history, h)).* FROM jsonb_array_elements(p->'history') WITH ORDINALITY AS x(h, n) ORDER BY n;
  -- 원가: 판매에 붙어 있던 것부터 제자리로. 그사이 고친 금액은 그대로 둔다
  FOR _row IN SELECT c FROM jsonb_array_elements(p->'costs') c ORDER BY (c->>'history_id' IS NULL) LOOP
    UPDATE public.machine_sale_costs SET history_id = nullif(_row->>'history_id', '')::uuid
     WHERE id = (_row->>'id')::uuid AND history_id IS DISTINCT FROM nullif(_row->>'history_id', '')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.machine_sale_costs WHERE id = (_row->>'id')::uuid) THEN
      INSERT INTO public.machine_sale_costs SELECT * FROM jsonb_populate_record(NULL::public.machine_sale_costs, _row) ON CONFLICT DO NOTHING;
    END IF;
  END LOOP;
END $$;

/* ── 옮기기: 기계 판매도 (0125에서 바뀐 곳만) ───────────────── */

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
  _fb bigint; _tb bigint; _mt jsonb := '[]'::jsonb;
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
END $$;

CREATE OR REPLACE FUNCTION public.undo_ledger_move(p_move uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _m public.ledger_moves; _l record; _n int; _back int := 0; _skip int := 0; _acc uuid; _all_units jsonb := '[]'::jsonb;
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
  RETURN NULL;
END $$;

/* ── 휴지통에서 직접 입력 미수를 되살리면 원장 줄도 다시 적는다 ── */
-- 0071과 같고, 되살리는 중(app.restoring)에는 이미 합쳐진(merged_into) 직접 입력 행도 줄을 적는다. 예전에는 미수만 돌아오고 원장 줄이 빠졌다.
CREATE OR REPLACE FUNCTION public.finance_records_into_account_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _acc uuid; _d date := (NEW.created_at AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF NEW.record_type <> 'receivable' OR NEW.source_type = 'ledger' OR NEW.customer_id IS NULL
     OR (NEW.merged_into IS NOT NULL AND NOT (coalesce(current_setting('app.restoring', true), '') = 'on' AND NEW.source_type = 'manual')) THEN RETURN NULL; END IF;
  IF NEW.source_id IS NULL AND _d >= public.ledger_switch_date() AND coalesce(NEW.amount, 0) <> 0 THEN
    PERFORM public._ledger_line(NEW.customer_id, 'manual', NEW.id, 1, _d, 'sale', NULL, coalesce(nullif(btrim(NEW.notes), ''), '직접 입력 미수'),
      NULL, NULL, 0, NEW.amount, 0, 0, false);
  END IF;
  _acc := public._refresh_customer_account(public._bill_customer(NEW.customer_id), true);
  UPDATE public.finance_records SET merged_into = _acc, is_paid = true WHERE id = NEW.id;
  RETURN NULL;
END $$;

/* ── 지우기 ─────────────────────────────────────────── */

CREATE OR REPLACE FUNCTION public._ledger_delete(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _cust uuid := nullif(p->>'customer_id', '')::uuid;
  _note text := nullif(left(btrim(coalesce(p->>'note', '')), 200), '');
  _uid uuid := auth.uid();
  _id uuid := gen_random_uuid();
  _keys text[]; _n int; _r record; _before bigint; _sel uuid[]; _hids uuid[]; _pays uuid[]; _items jsonb; _together jsonb;
  _data jsonb := '{}'::jsonb; _slips jsonb := '[]'::jsonb; _mach jsonb; _skip text := coalesce(current_setting('app.trash_skip', true), '');
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 거래를 지울 수 있어요'; END IF;
  IF jsonb_typeof(p->'keys') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '지울 거래를 골라 주세요'; END IF;
  SELECT array_agg(DISTINCT x) INTO _keys FROM jsonb_array_elements_text(p->'keys') AS x;
  IF _cust IS NULL OR coalesce(cardinality(_keys), 0) = 0 THEN RAISE EXCEPTION '지울 거래를 골라 주세요'; END IF;
  IF cardinality(_keys) > 300 THEN RAISE EXCEPTION '한 번에 300줄까지 지울 수 있어요'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
  PERFORM 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) FOR UPDATE;
  SELECT count(*) INTO _n FROM public.ledger_entries WHERE source_key = ANY (_keys) AND customer_id = _cust;
  IF _n <> cardinality(_keys) THEN RAISE EXCEPTION '그사이 거래가 바뀌었어요. 화면을 새로 고친 뒤 다시 골라 주세요'; END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_entries WHERE source_key = ANY (_keys) AND book <> 'app') THEN
    RAISE EXCEPTION '천년경영에서 온 줄은 여기서 지울 수 없어요. 「잘못된 거래 빼기」로 빼 주세요';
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
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('type', t, 'origin_id', oid, 'date', d, 'label', left(label, 80), 'amount', amt) ORDER BY d, label), '[]'::jsonb),
         coalesce(jsonb_agg(jsonb_build_object('label', left(label, 80), 'amount', amt) ORDER BY d, label) FILTER (WHERE NOT picked), '[]'::jsonb)
    INTO _items, _together FROM all_o;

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
  RETURN jsonb_build_object('delete_id', _id, 'line_count', jsonb_array_length(_items), 'before', _before, 'after', public._ledger_balance(_cust),
                            'together', _together, 'machines', coalesce(_mach->'effects', '[]'::jsonb));
END $$;

/** p: customer_id, keys[원장 줄 source_key], note, dry(미리보기) */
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
  RETURN _res;
END $$;

CREATE OR REPLACE FUNCTION public.undo_ledger_delete(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _d public.ledger_deletes; _s jsonb; _l public.ledger_entries; _new int; _pname text; _c uuid; _who text := public.my_employee_name();
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금 관리 권한이 있어야 되살릴 수 있어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
  SELECT * INTO _d FROM public.ledger_deletes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '지운 기록을 찾지 못했어요'; END IF;
  IF _d.undone_at IS NOT NULL THEN RAISE EXCEPTION '이미 되살린 기록이에요'; END IF;
  IF _d.customer_id IS NULL THEN RAISE EXCEPTION '고객이 지워져서 되살릴 수 없어요'; END IF;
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
  PERFORM public._refresh_customer_account(_d.customer_id);
  UPDATE public.ledger_deletes SET undone_at = clock_timestamp(), undone_by = auth.uid(), undone_by_name = public._actor_name(auth.uid()) WHERE id = p_id;
  RETURN jsonb_build_object('restored', _d.line_count, 'after', public._ledger_balance(_d.customer_id));
END $$;

REVOKE ALL ON FUNCTION public._machine_trade_chain(uuid[], boolean), public._machine_trade_label(uuid), public._machine_mounts(uuid[]), public._machine_remount(jsonb),
  public._machine_trades_move(uuid, uuid[], uuid, uuid), public._machine_trades_delete(uuid[]), public._machine_trades_restore(jsonb),
  public._ledger_move(jsonb), public._ledger_delete(jsonb), public.ledger_moves_follow_merge(),
  public.undo_ledger_move(uuid), public.delete_ledger_lines(jsonb), public.undo_ledger_delete(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.undo_ledger_move(uuid), public.delete_ledger_lines(jsonb), public.undo_ledger_delete(uuid) TO authenticated;

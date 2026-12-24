-- 중고 인수와 새 기계 판매를 순서에 상관없이 잇기
-- 지금까지 보상 중고는 판매 처리 창에서 같이 넣을 때만 판매에 이어졌다. 중고를 먼저 받아 두고(중고 인수·중고 입고) 새 기계를 나중에 팔면
-- 그 중고는 이미 우리 재고라 고를 수 없었다. 이제 ① 판매할 때 이미 받아 둔 중고를 고르고 ② 중고를 받을 때 이미 판 기계에 잇고 ③ 저장된 뒤에도 잇고 뗄 수 있다.

/** 따로 저장한 중고 인수를 나중에 판매에 이었을 때 그 판매 이력(id). 판매와 같이 저장된 보상 중고는 비어 있다 */
ALTER TABLE public.machine_sales_history ADD COLUMN IF NOT EXISTS sale_history_id uuid;
CREATE INDEX IF NOT EXISTS machine_sales_history_sale_link_idx ON public.machine_sales_history (sale_history_id) WHERE sale_history_id IS NOT NULL;

-- 1) 거래 원장: 이어 둔 중고의 대물 날짜
CREATE OR REPLACE FUNCTION public.ledger_post_history(p_id uuid, p_refresh boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _s date := public.ledger_switch_date();
  _h record; _old uuid[]; _cust uuid; _label text; _sale bigint; _t bigint; _c uuid; _serial text; _d date;
BEGIN
  SELECT array_agg(DISTINCT customer_id) INTO _old FROM public.ledger_entries WHERE origin_type = 'machine' AND origin_id = p_id;
  DELETE FROM public.ledger_entries WHERE origin_type = 'machine' AND origin_id = p_id;
  SELECT h.id, h.machine_id, h.event_type, h.event_date, h.from_customer_id, h.to_customer_id, h.price, h.deduction, h.related_machine_id, h.sale_history_id, h.created_at, h.notes,
         m.model_name, m.manufacturer, m.serial_number
    INTO _h FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id WHERE h.id = p_id;
  -- 먼저 받아 둔 중고를 나중 판매에 이었으면 대물은 판매한 날 빠진다 (받은 날이 장부 전환일 전이어도)
  _d := greatest(_h.event_date, CASE WHEN _h.event_type = 'trade_in' THEN (SELECT s.event_date FROM public.machine_sales_history s WHERE s.id = _h.sale_history_id) END);
  IF FOUND AND _d >= _s THEN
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
      PERFORM public._ledger_line(_cust, 'machine', p_id, 1, _d, 'payment', NULL,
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

CREATE OR REPLACE FUNCTION public._ledger_rebuild()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date := public.ledger_switch_date(); _id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ledger_rebuild'));
  DELETE FROM public.ledger_entries WHERE book = 'app' AND origin_type IN ('repair', 'part_sale', 'machine', 'payment');
  FOR _id IN SELECT id FROM public.repairs WHERE repair_date >= _s LOOP PERFORM public.ledger_post_repair(_id, true, false); END LOOP;
  FOR _id IN SELECT id FROM public.part_sales WHERE sale_date >= _s LOOP PERFORM public.ledger_post_part_sale(_id, false); END LOOP;
  FOR _id IN SELECT h.id FROM public.machine_sales_history h
              WHERE greatest(h.event_date, (SELECT s.event_date FROM public.machine_sales_history s WHERE s.id = h.sale_history_id)) >= _s ORDER BY h.created_at LOOP PERFORM public.ledger_post_history(_id, false); END LOOP;
  FOR _id IN SELECT id FROM public.finance_payments WHERE paid_date >= _s LOOP PERFORM public.ledger_post_payment(_id); END LOOP;
  RETURN public._refresh_all_customer_accounts();
END $$;

-- 2) 이어 둔 판매가 지워지면 중고는 재고에 그대로 두고 잇기만 푼다. 판매를 되살리면 다시 잇고, 판매일을 고치면 대물 날짜도 따라간다
CREATE OR REPLACE FUNCTION public.machine_sale_links_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _id uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.machine_sales_history
       SET related_machine_id = NULL, sale_history_id = NULL, prev_state = coalesce(prev_state, '{}'::jsonb) || jsonb_build_object('unlinked_sale', OLD.id)
     WHERE sale_history_id = OLD.id;
  ELSIF TG_OP = 'INSERT' THEN
    UPDATE public.machine_sales_history
       SET related_machine_id = NEW.machine_id, sale_history_id = NEW.id, prev_state = prev_state - 'unlinked_sale'
     WHERE event_type = 'trade_in' AND related_machine_id IS NULL AND prev_state->>'unlinked_sale' = NEW.id::text;
  ELSIF NEW.event_date IS DISTINCT FROM OLD.event_date THEN
    FOR _id IN SELECT id FROM public.machine_sales_history WHERE sale_history_id = NEW.id LOOP PERFORM public.ledger_post_history(_id); END LOOP;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_machine_sale_links_del ON public.machine_sales_history;
CREATE TRIGGER trg_machine_sale_links_del AFTER DELETE ON public.machine_sales_history
  FOR EACH ROW WHEN (OLD.event_type = 'sale') EXECUTE FUNCTION public.machine_sale_links_trg();
DROP TRIGGER IF EXISTS trg_machine_sale_links ON public.machine_sales_history;
CREATE TRIGGER trg_machine_sale_links AFTER INSERT OR UPDATE ON public.machine_sales_history
  FOR EACH ROW WHEN (NEW.event_type = 'sale') EXECUTE FUNCTION public.machine_sale_links_trg();

-- 3) 딸린 거래 묶음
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
       OR (h.event_type = 'sale' AND r.event_type = 'trade_in' AND r.sale_history_id IS NULL AND r.related_machine_id = h.machine_id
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
       -- 나중에 이은 보상 중고: 다른 손님으로 옮길 때만 판매와 같이 간다 (판매를 지울 때는 잇기만 풀린다)
       OR (p_up AND h.event_type = 'sale' AND r.event_type = 'trade_in' AND r.sale_history_id = h.id)
       OR (p_up AND h.event_type = 'trade_in' AND r.event_type = 'sale' AND r.id = h.sale_history_id)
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
  -- 나중에 이은 보상 중고는 재고에 그대로 두고 잇기만 풀린다 (machine_sale_links_trg)
  _effects := _effects || coalesce((SELECT jsonb_agg(jsonb_build_object('machine_id', m.id, 'model', m.model_name, 'serial', m.serial_number, 'status', m.status, 'act', 'unlink'))
                                      FROM public.machine_sales_history t JOIN public.machines m ON m.id = t.machine_id
                                     WHERE t.sale_history_id = ANY (p_ids) AND t.id <> ALL (p_ids)), '[]'::jsonb);

  DELETE FROM public.machine_sales_history WHERE id = ANY (p_ids);
  PERFORM set_config('app.trash_skip', _skip, true);
  RETURN _out || jsonb_build_object('effects', _effects,
    'machines_after', (SELECT jsonb_agg(to_jsonb(m)) FROM public.machines m WHERE m.id = ANY (_all)),
    'listings_after', (SELECT coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) FROM public.used_listings l WHERE l.machine_id = ANY (_mids)));
END $$;

-- 4) 이을 수 있는 것 찾기: 그 손님에게 판 기계 · 그 손님에게서 받아 둔 중고 (최근 2년)
CREATE OR REPLACE FUNCTION public.trade_link_options(p_customer uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _from date := (now() AT TIME ZONE 'Asia/Seoul')::date - 730;
  _c public.customers; _phones text[];
BEGIN
  IF p_customer IS NULL OR NOT public.can_manage_used() THEN RETURN jsonb_build_object('sales', '[]'::jsonb, 'trade_ins', '[]'::jsonb); END IF;
  SELECT * INTO _c FROM public.customers WHERE id = p_customer;
  _phones := ARRAY[regexp_replace(coalesce(_c.phone, ''), '\D', '', 'g'), regexp_replace(coalesce(_c.phone2, ''), '\D', '', 'g')];
  RETURN jsonb_build_object(
    'sales', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.date DESC, x.model) FROM (
      SELECT s.id AS sale_id, s.machine_id, m.model_name AS model, m.serial_number AS serial, m.machine_type AS type, s.event_date AS date, s.price::bigint AS price,
             (SELECT coalesce(jsonb_agg(jsonb_build_object('trade_in_id', t.id, 'model', tm.model_name, 'price', t.price) ORDER BY t.created_at), '[]'::jsonb)
                FROM public.machine_sales_history t JOIN public.machines tm ON tm.id = t.machine_id
               WHERE t.event_type = 'trade_in' AND t.related_machine_id = s.machine_id AND t.machine_id <> s.machine_id AND t.from_customer_id = p_customer
                 AND (t.sale_history_id = s.id OR (t.sale_history_id IS NULL AND t.event_date >= s.event_date))) AS trade_ins
        FROM public.machine_sales_history s JOIN public.machines m ON m.id = s.machine_id
       WHERE s.event_type = 'sale' AND s.to_customer_id = p_customer AND s.related_machine_id IS NULL AND s.event_date >= _from
         AND coalesce((SELECT r.event_type FROM public.machine_sales_history r WHERE r.machine_id = s.machine_id AND r.created_at > s.created_at ORDER BY r.created_at LIMIT 1), '') <> 'return'
      UNION ALL
      -- 판매 기록 없이 판매일만 있는 기계 (앱 이전 판매): 이을 때 판매 기록을 만든다
      SELECT NULL, m.id, m.model_name, m.serial_number, m.machine_type, m.sale_date, m.sale_price::bigint, '[]'::jsonb
        FROM public.machines m
       WHERE m.customer_id = p_customer AND m.status = '판매완료' AND coalesce(m.machine_type, '') NOT IN ('타사기계', '타사구매') AND m.mounted_on IS NULL
         AND m.sale_date >= _from AND m.sale_date < public.ledger_switch_date()
         AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history h WHERE h.machine_id = m.id AND h.event_type = 'sale')
    ) x), '[]'::jsonb),
    'trade_ins', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.date DESC, x.model) FROM (
      SELECT t.id AS trade_in_id, t.machine_id, m.model_name AS model, m.serial_number AS serial, m.status, t.event_date AS date, t.price::bigint AS price
        FROM public.machine_sales_history t JOIN public.machines m ON m.id = t.machine_id
       WHERE t.event_type = 'trade_in' AND t.from_customer_id = p_customer AND t.related_machine_id IS NULL AND t.event_date >= _from
      UNION ALL
      -- 「중고 입고」로 넣은 재고: 전 주인이 이 손님
      SELECT NULL, m.id, m.model_name, m.serial_number, m.status, coalesce(m.entry_date, (l.created_at AT TIME ZONE 'Asia/Seoul')::date), m.purchase_price::bigint
        FROM public.used_listings l JOIN public.machines m ON m.id = l.machine_id
       WHERE m.status = '재고중' AND m.machine_type = '중고기계'
         AND (l.prev_owner_customer_id = p_customer
              OR (l.prev_owner_customer_id IS NULL AND replace(l.prev_owner_name, ' ', '') = replace(_c.name, ' ', '') AND btrim(l.prev_owner_name) <> ''
                  AND (coalesce(regexp_replace(l.prev_owner_phone, '\D', '', 'g'), '') = '' OR regexp_replace(l.prev_owner_phone, '\D', '', 'g') = ANY (_phones))))
         AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history h WHERE h.machine_id = m.id AND h.event_type = 'trade_in')
    ) x), '[]'::jsonb));
END $$;

/** 판매 기록이 없는 예전 판매(판매일만 있는 기계)에 판매 기록을 만든다. 장부 전환일 전이라 원장에는 아무것도 안 생긴다 */
CREATE OR REPLACE FUNCTION public._old_sale_history(p_machine uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _m public.machines; _id uuid;
BEGIN
  SELECT * INTO _m FROM public.machines WHERE id = p_machine FOR UPDATE;
  IF NOT FOUND OR _m.status IS DISTINCT FROM '판매완료' OR _m.customer_id IS NULL OR _m.sale_date IS NULL OR _m.sale_date >= public.ledger_switch_date()
     OR EXISTS (SELECT 1 FROM public.machine_sales_history h WHERE h.machine_id = p_machine AND h.event_type = 'sale') THEN
    RAISE EXCEPTION '이을 판매를 찾지 못했어요. 새로 고침한 뒤 다시 골라 주세요';
  END IF;
  INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, created_at)
  VALUES (_m.id, 'sale', _m.sale_date, NULL, _m.customer_id, _m.sale_price, '앱 이전 판매 (보상 중고 이을 때 기록)', (_m.sale_date + time '12:00') AT TIME ZONE 'Asia/Seoul')
  RETURNING id INTO _id;
  RETURN _id;
END $$;

/** 중고 한 대를 판매 한 건의 보상 중고로 잇는다. p_trade: 중고 인수 이력, 없으면 p_machine(중고 입고로 넣은 재고)의 인수 이력을 만든다. 돌려주는 값은 중고 기계 id */
CREATE OR REPLACE FUNCTION public._trade_in_link(p_trade uuid, p_machine uuid, p_sale uuid, p_price bigint)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _s public.machine_sales_history; _t public.machine_sales_history; _m public.machines; _l public.used_listings; _price bigint; _old bigint;
BEGIN
  SELECT * INTO _s FROM public.machine_sales_history WHERE id = p_sale FOR UPDATE;
  IF NOT FOUND OR _s.event_type <> 'sale' THEN RAISE EXCEPTION '이을 판매를 찾지 못했어요. 새로 고침한 뒤 다시 골라 주세요'; END IF;
  IF _s.to_customer_id IS NULL THEN RAISE EXCEPTION '구매자를 모르는 판매에는 보상 중고를 이을 수 없어요'; END IF;
  IF _s.related_machine_id IS NOT NULL THEN RAISE EXCEPTION '같이 판 작업기예요. 본기계 판매에 이어 주세요'; END IF;
  IF coalesce((SELECT r.event_type FROM public.machine_sales_history r WHERE r.machine_id = _s.machine_id AND r.created_at > _s.created_at ORDER BY r.created_at LIMIT 1), '') = 'return' THEN
    RAISE EXCEPTION '판매 취소(반납)된 판매에는 이을 수 없어요';
  END IF;

  IF p_trade IS NULL THEN
    SELECT * INTO _m FROM public.machines WHERE id = p_machine FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '보상으로 받은 중고를 찾지 못했어요'; END IF;
    IF _m.status IS DISTINCT FROM '재고중' OR _m.machine_type IS DISTINCT FROM '중고기계' THEN RAISE EXCEPTION '%은(는) 재고에 있는 중고가 아니에요', _m.model_name; END IF;
    IF EXISTS (SELECT 1 FROM public.machine_sales_history WHERE machine_id = _m.id AND event_type = 'trade_in') THEN
      RAISE EXCEPTION '%은(는) 중고 인수 기록이 이미 있어요. 새로 고침한 뒤 다시 골라 주세요', _m.model_name;
    END IF;
    SELECT * INTO _l FROM public.used_listings WHERE machine_id = _m.id;
    IF _l.prev_owner_customer_id IS NOT NULL AND _l.prev_owner_customer_id <> _s.to_customer_id THEN RAISE EXCEPTION '%은(는) 다른 손님에게서 받은 중고예요', _m.model_name; END IF;
    UPDATE public.used_listings SET prev_owner_customer_id = _s.to_customer_id WHERE id = _l.id AND prev_owner_customer_id IS NULL;
    INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, prev_state, created_at)
    VALUES (_m.id, 'trade_in', coalesce(_m.entry_date, _s.event_date), _s.to_customer_id, NULL, _m.purchase_price, '중고 입고로 받아 둔 기계', jsonb_build_object('created', true), _m.created_at)
    RETURNING * INTO _t;
  ELSE
    SELECT * INTO _t FROM public.machine_sales_history WHERE id = p_trade FOR UPDATE;
    IF NOT FOUND OR _t.event_type <> 'trade_in' THEN RAISE EXCEPTION '중고 인수 기록을 찾지 못했어요. 새로 고침한 뒤 다시 골라 주세요'; END IF;
    PERFORM 1 FROM public.machines WHERE id = _t.machine_id FOR UPDATE;
  END IF;
  IF _t.machine_id = _s.machine_id OR _t.related_machine_id = _t.machine_id THEN RAISE EXCEPTION '판 기계와 받은 중고가 같은 기계예요'; END IF;
  IF _t.from_customer_id IS NOT NULL AND _t.from_customer_id <> _s.to_customer_id THEN
    RAISE EXCEPTION '손님이 달라요: 중고는 %님에게서 받았고, 판매는 %님이에요. 기계 화면 「소유 · 판매 이력」 ⋯에서 손님부터 맞춰 주세요',
      (SELECT name FROM public.customers WHERE id = _t.from_customer_id), (SELECT name FROM public.customers WHERE id = _s.to_customer_id);
  END IF;
  IF EXISTS (SELECT 1 FROM public.machine_sales_history b WHERE b.event_type = 'trade_in_back' AND b.machine_id = _t.machine_id AND b.created_at > _t.created_at
               AND b.related_machine_id = _t.related_machine_id) THEN RAISE EXCEPTION '손님에게 돌려준 중고예요'; END IF;
  _old := _t.price;
  _price := coalesce(p_price, _old);
  IF _price IS NULL THEN RAISE EXCEPTION '보상가(쳐 준 값)를 적어 주세요. 값을 안 쳐 줬으면 0을 적어요'; END IF;
  IF _price < 0 THEN RAISE EXCEPTION '보상가는 0원 이상으로 적어 주세요'; END IF;

  UPDATE public.machine_sales_history
     SET related_machine_id = _s.machine_id, from_customer_id = _s.to_customer_id, price = _price,
         -- 판매와 같이 저장된 보상 중고는 값만 고친다
         sale_history_id = CASE WHEN _t.related_machine_id = _s.machine_id AND _t.sale_history_id IS NULL THEN NULL ELSE _s.id END,
         prev_state = CASE WHEN prev_state ? 'unlinked_sale' THEN prev_state - 'unlinked_sale' ELSE prev_state END
   WHERE id = _t.id;
  -- 매입가: 인수 때 적은 값 그대로거나 비어 있을 때만 보상가로 맞춘다 (따로 고쳐 둔 매입가는 그대로)
  IF NOT EXISTS (SELECT 1 FROM public.machine_sales_history x WHERE x.machine_id = _t.machine_id AND x.event_type = 'trade_in' AND x.created_at > _t.created_at) THEN
    UPDATE public.machines SET purchase_price = _price
     WHERE id = _t.machine_id AND purchase_price IS DISTINCT FROM _price AND (coalesce(purchase_price, 0) <= 1 OR purchase_price = _old);
    UPDATE public.machine_sale_costs SET purchase_cost = _price, updated_at = now()
     WHERE machine_id = _t.machine_id AND history_id IS NULL AND purchase_cost = _old AND _old > 1 AND purchase_cost IS DISTINCT FROM _price;
  END IF;
  RETURN _t.machine_id;
END $$;

-- 5) 저장된 중고 인수를 판매에 잇기 · 값 고치기 · 떼기
/** p: trade_in_id 또는 machine_id(중고 입고), sale_id 또는 sale_machine_id(앱 이전 판매), price, unlink, dry(미리보기) */
CREATE OR REPLACE FUNCTION public.link_trade_in(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _t public.machine_sales_history; _tid uuid := nullif(p->>'trade_in_id', '')::uuid; _sid uuid := nullif(p->>'sale_id', '')::uuid;
  _cust uuid; _before bigint; _mid uuid; _res jsonb; _unlink boolean := coalesce((p->>'unlink')::boolean, false);
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 등록·수정 권한이 있어야 보상 중고를 이을 수 있어요'; END IF;
  BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('ledger_move'));
    IF _unlink THEN
      SELECT * INTO _t FROM public.machine_sales_history WHERE id = _tid FOR UPDATE;
      IF NOT FOUND OR _t.event_type <> 'trade_in' OR _t.related_machine_id IS NULL THEN RAISE EXCEPTION '판매에 이어 둔 중고가 아니에요. 새로 고침해 주세요'; END IF;
      IF _t.related_machine_id = _t.machine_id THEN RAISE EXCEPTION '이 기록은 여기서 뗄 수 없어요'; END IF;
      IF EXISTS (SELECT 1 FROM public.machine_sales_history b WHERE b.event_type = 'trade_in_back' AND b.machine_id = _t.machine_id AND b.created_at > _t.created_at
                   AND b.related_machine_id = _t.related_machine_id) THEN RAISE EXCEPTION '손님에게 돌려준 중고라 뗄 수 없어요'; END IF;
      _cust := _t.from_customer_id;
    ELSE
      _sid := coalesce(_sid, public._old_sale_history(nullif(p->>'sale_machine_id', '')::uuid));
      SELECT to_customer_id INTO _cust FROM public.machine_sales_history WHERE id = _sid;
    END IF;
    _cust := public._bill_customer(_cust);
    IF _cust IS NOT NULL THEN
      PERFORM public._refresh_customer_account(_cust);
      _before := public._ledger_balance(_cust);
    END IF;
    IF _unlink THEN
      UPDATE public.machine_sales_history
         SET related_machine_id = NULL, sale_history_id = NULL, notes = nullif(regexp_replace(coalesce(notes, ''), '( / )?보상 중고 \([^()]* 판매\)$', ''), '')
       WHERE id = _tid;
      _mid := _t.machine_id;
    ELSE
      _mid := public._trade_in_link(_tid, nullif(p->>'machine_id', '')::uuid, _sid, nullif(p->>'price', '')::numeric::bigint);
      _tid := coalesce(_tid, (SELECT id FROM public.machine_sales_history WHERE machine_id = _mid AND event_type = 'trade_in' ORDER BY created_at DESC LIMIT 1));
    END IF;
    IF _cust IS NOT NULL THEN PERFORM public._refresh_customer_account(_cust); END IF;
    _res := jsonb_build_object('trade_in_id', _tid, 'machine_id', _mid, 'sale_id', _sid, 'before', _before,
      'after', CASE WHEN _cust IS NOT NULL THEN public._ledger_balance(_cust) END,
      'ledger_date', (SELECT max(e.entry_date) FROM public.ledger_entries e WHERE e.book = 'app' AND e.origin_type = 'machine' AND e.origin_id = _tid),
      'switch_date', public.ledger_switch_date());
    IF coalesce((p->>'dry')::boolean, false) THEN RAISE EXCEPTION 'dry' USING ERRCODE = 'ZZDRY'; END IF;
  EXCEPTION WHEN SQLSTATE 'ZZDRY' THEN
    RETURN _res || jsonb_build_object('dry', true);
  END;
  RETURN _res;
END $$;

-- 6) 중고 인수: 이미 판 기계(p.sale_id · p.sale_machine_id)에 바로 잇기
CREATE OR REPLACE FUNCTION public.trade_in_machine(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _m public.machines;
  _date date := coalesce(nullif(p->>'date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _price bigint := nullif(p->>'price', '')::bigint;
  _hid uuid;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '중고 인수 권한이 없어요'; END IF;
  SELECT * INTO _m FROM public.machines WHERE id = (p->>'machine_id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '기계를 찾지 못했어요'; END IF;
  IF _m.status IS DISTINCT FROM '판매완료' THEN RAISE EXCEPTION '판매완료 상태인 기계만 중고로 받을 수 있어요'; END IF;
  IF _price IS NOT NULL AND _price < 0 THEN RAISE EXCEPTION '인수가는 0원 이상으로 적어 주세요'; END IF;

  UPDATE public.machines
     SET status = '재고중', machine_type = '중고기계', customer_id = NULL, sale_price = NULL, sale_date = NULL,
         entry_date = _date, purchase_price = _price
   WHERE id = _m.id;

  INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, prev_state)
  VALUES (_m.id, 'trade_in', _date, _m.customer_id, NULL, _price, nullif(btrim(coalesce(p->>'notes', '')), ''),
          jsonb_build_object('machine_type', _m.machine_type, 'status', _m.status, 'customer_id', _m.customer_id,
            'sale_price', _m.sale_price, 'sale_date', _m.sale_date, 'entry_date', _m.entry_date, 'purchase_price', _m.purchase_price))
  RETURNING id INTO _hid;
  -- 이 중고를 받으면서 판 기계가 있으면 그 판매의 보상 중고로 잇는다
  IF nullif(p->>'sale_id', '') IS NOT NULL OR nullif(p->>'sale_machine_id', '') IS NOT NULL THEN
    PERFORM public._trade_in_link(_hid, NULL, coalesce(nullif(p->>'sale_id', '')::uuid, public._old_sale_history(nullif(p->>'sale_machine_id', '')::uuid)), _price);
  END IF;
  RETURN _hid;
END $$;

-- 7) 판매 처리: 보상 중고를 「이미 받아 둔 중고」에서 (trade_in.mode = 'taken')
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

  RETURN jsonb_build_object('buyer_customer_id', _buyer, 'prev_owner_customer_id', _poid, 'trade_in_machine_id', _tid,
                            'sale_history_id', _hid, 'attachments', _sold);
END $function$;

-- 8) 판매 취소(반납): 나중에 이은 중고도 그 판매의 보상 중고로 물어본다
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
  _hs_id uuid; _hs_at timestamptz;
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
  SELECT id, created_at INTO _hs_id, _hs_at FROM public.machine_sales_history WHERE machine_id = _mid AND event_type = 'sale' ORDER BY created_at DESC LIMIT 1;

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

-- 9) 권한
REVOKE ALL ON FUNCTION public.machine_sale_links_trg(), public._old_sale_history(uuid), public._trade_in_link(uuid, uuid, uuid, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trade_link_options(uuid), public.link_trade_in(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trade_link_options(uuid), public.link_trade_in(jsonb) TO authenticated;

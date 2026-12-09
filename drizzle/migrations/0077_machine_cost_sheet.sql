-- 기계 원가·손익 넓히기
--  1) 재고(우리) 기계에 적은 수리이력 = 판매 전 상품화 수리: 손님 청구(거래 원장) 없이 그 기계 판매 손익의 부품대금·공임으로 들어간다.
--  2) 손익에 운송비 칸.
--  3) 팔기 전 원가 (history_id 없는 machine_sale_costs 줄): 재고일 때 매입가·운송비·기타를 넣어 두면 판매 처리 때 그 판매로 옮겨 간다.
--     판매 취소(반납)되면 다시 재고 원가로 돌아온다.
--  4) 판매 손익 표에 앱 이전(판매 처리 기록 없는) 판매도 넣는다. 그 판매에 손익을 넣으면 그때 판매 기록을 만든다 (장부 전환일 전 판매만).

-- ── 1) 재고 기계 수리 ────────────────────────────────────────────────
ALTER TABLE public.repairs ADD COLUMN IF NOT EXISTS stock_repair boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.repairs.stock_repair IS '재고(우리) 기계 수리: 손님 청구 없이 그 기계 판매 손익의 부품대금·공임으로 들어간다';

-- 재고중인 기계에 적은 수리는 자동으로 재고 수리. 기계를 바꾸면 새 기계 기준으로 다시 정한다. (그 밖에는 화면에서 켜고 끈다)
CREATE OR REPLACE FUNCTION public.repairs_stock_flag()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF EXISTS (SELECT 1 FROM public.machines m WHERE m.id = NEW.machine_id AND m.status = '재고중') THEN
      NEW.stock_repair := true;
    END IF;
  ELSIF NEW.machine_id IS DISTINCT FROM OLD.machine_id THEN
    NEW.stock_repair := EXISTS (SELECT 1 FROM public.machines m WHERE m.id = NEW.machine_id AND m.status = '재고중');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_repairs_stock_flag ON public.repairs;
CREATE TRIGGER trg_repairs_stock_flag BEFORE INSERT OR UPDATE OF machine_id ON public.repairs
  FOR EACH ROW EXECUTE FUNCTION public.repairs_stock_flag();

-- 거래 원장: 재고 수리는 손님에게 올리지 않는다 (켜면 그 수리의 원장 줄이 지워지고, 끄면 기계 주인에게 다시 올라간다)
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
  SELECT r.id, r.repair_date, r.repair_content, r.labor_cost, r.total_cost, r.is_free_service, r.free_reason, r.waived_amount, r.stock_repair,
         m.customer_id AS m_customer, m.model_name AS m_model
    INTO _r FROM public.repairs r LEFT JOIN public.machines m ON m.id = r.machine_id WHERE r.id = p_id;
  _found := FOUND;
  IF _found AND _r.repair_date >= _s AND NOT coalesce(_r.stock_repair, false) THEN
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

-- 지금 재고중인 기계에 이미 적힌 수리는 재고 수리로
UPDATE public.repairs r SET stock_repair = true
  FROM public.machines m
 WHERE m.id = r.machine_id AND m.status = '재고중' AND NOT r.stock_repair;

-- ── 2) 운송비 · 팔기 전 원가 ─────────────────────────────────────────
ALTER TABLE public.machine_sale_costs ADD COLUMN IF NOT EXISTS transport_cost bigint NOT NULL DEFAULT 0 CHECK (transport_cost >= 0);
ALTER TABLE public.machine_sale_costs ALTER COLUMN history_id DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS machine_sale_costs_open_uniq ON public.machine_sale_costs (machine_id) WHERE history_id IS NULL;
COMMENT ON TABLE public.machine_sale_costs IS
  '기계 손익: 판매가 − (매입가 + 부품대금 + 공임 + 운송비 + 기타). history_id 없는 줄 = 아직 안 판 재고의 원가 (판매 처리 때 그 판매로 옮겨 간다). 부품대금·공임은 재고 수리 말고 더 든 돈';
COMMENT ON COLUMN public.machine_sale_costs.parts_cost IS '수리이력에 없는 부품대금 (재고 수리 부품은 따로 더한다)';
COMMENT ON COLUMN public.machine_sale_costs.labor_cost IS '수리이력에 없는 공임 (재고 수리 공임은 따로 더한다)';

-- ── 3) 재고 수리가 어느 판매에 들어가나 ──────────────────────────────
-- 판매 취소(반납)된 판매인가: 그 판매 다음 일(판매·반납·인수)이 반납이면
CREATE OR REPLACE FUNCTION public._sale_cancelled(p_history uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce((SELECT r.event_type FROM public.machine_sales_history h
                     JOIN public.machine_sales_history r ON r.machine_id = h.machine_id
                    WHERE h.id = p_history AND r.created_at > h.created_at AND r.event_type IN ('sale', 'return', 'trade_in')
                    ORDER BY r.created_at LIMIT 1), '') = 'return'
$$;

-- 재고 수리가 들어가는 판매: 수리일과 같거나 뒤인 가장 이른, 취소 안 된 판매 (없으면 NULL = 아직 안 판 재고의 원가)
CREATE OR REPLACE FUNCTION public._stock_repair_sale(p_machine uuid, p_date date)
RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT h.id FROM public.machine_sales_history h
   WHERE h.machine_id = p_machine AND h.event_type = 'sale' AND h.event_date >= p_date AND NOT public._sale_cancelled(h.id)
   ORDER BY h.event_date, h.created_at LIMIT 1
$$;

-- 한 판매(또는 재고 원가 p_sale NULL)에 들어가는 재고 수리 합계. p_until을 주면 판매 기록 없는 앱 이전 판매: 그날까지의 재고 수리.
-- 부품대금 = 수량 × 단가, 공임 = 수리 공임 (무상으로 적었어도 원가로 센다)
CREATE OR REPLACE FUNCTION public._stock_repair_sums(p_machine uuid, p_sale uuid, p_until date DEFAULT NULL)
RETURNS TABLE(n int, parts bigint, labor bigint) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT count(*)::int,
         coalesce(sum(round(coalesce((SELECT sum(rp.quantity * rp.unit_price) FROM public.repair_parts rp WHERE rp.repair_id = r.id), 0))), 0)::bigint,
         coalesce(sum(coalesce(r.labor_cost, 0)), 0)::bigint
    FROM public.repairs r
   WHERE r.machine_id = p_machine AND r.stock_repair
     AND CASE WHEN p_until IS NOT NULL THEN r.repair_date <= p_until
              ELSE public._stock_repair_sale(r.machine_id, r.repair_date) IS NOT DISTINCT FROM p_sale END
$$;
REVOKE ALL ON FUNCTION public._sale_cancelled(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._stock_repair_sale(uuid, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._stock_repair_sums(uuid, uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._sale_cancelled(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public._stock_repair_sale(uuid, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public._stock_repair_sums(uuid, uuid, date) TO authenticated;

-- ── 4) 판매 손익 표: 운송비·재고 수리·앱 이전 판매 ──────────────────
DROP FUNCTION IF EXISTS public.machine_sale_profits(date, date);
CREATE FUNCTION public.machine_sale_profits(p_from date, p_to date)
RETURNS TABLE(history_id uuid, machine_id uuid, sale_date date, sale_price bigint, buyer_id uuid, buyer_name text,
              model_name text, manufacturer text, serial_number text, machine_type text, classification text, entry_date date,
              purchase_cost bigint, purchase_hint bigint, parts_cost bigint, labor_cost bigint, transport_cost bigint, other_cost bigint, memo text,
              has_costs boolean, costs_updated_at timestamptz, repair_parts bigint, repair_labor bigint, repair_count int, source text)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT s.history_id, s.machine_id, s.sale_date, s.sale_price, s.buyer_id, s.buyer_name, s.model_name, s.manufacturer, s.serial_number,
         s.machine_type, s.classification, s.entry_date, s.purchase_cost, s.purchase_hint, s.parts_cost, s.labor_cost, s.transport_cost,
         s.other_cost, s.memo, s.has_costs, s.costs_updated_at, s.repair_parts, s.repair_labor, s.repair_count, s.source
  FROM (
    -- 앱에서 판매 처리한 판매 (취소 안 된 것)
    SELECT h.id AS history_id, h.machine_id, h.event_date AS sale_date, h.price::bigint AS sale_price, h.to_customer_id AS buyer_id,
           coalesce(c.name, nullif(btrim(substring(coalesce(h.notes, '') from '구매자: ([^/]+)')), '')) AS buyer_name,
           m.model_name, m.manufacturer, m.serial_number, m.machine_type, m.classification, m.entry_date,
           sc.purchase_cost,
           coalesce(
             (SELECT t.price FROM public.machine_sales_history t
               WHERE t.machine_id = h.machine_id AND t.event_type = 'trade_in' AND t.created_at < h.created_at AND coalesce(t.price, 0) > 0
               ORDER BY t.created_at DESC LIMIT 1),
             CASE WHEN NOT EXISTS (SELECT 1 FROM public.machine_sales_history x
                                    WHERE x.machine_id = h.machine_id AND x.created_at > h.created_at AND x.event_type IN ('sale', 'trade_in'))
                  THEN nullif(m.purchase_price, 0) END)::bigint AS purchase_hint,
           coalesce(sc.parts_cost, 0) AS parts_cost, coalesce(sc.labor_cost, 0) AS labor_cost, coalesce(sc.transport_cost, 0) AS transport_cost,
           coalesce(sc.other_cost, 0) AS other_cost, sc.memo, sc.id IS NOT NULL AS has_costs, sc.updated_at AS costs_updated_at,
           rs.parts AS repair_parts, rs.labor AS repair_labor, rs.n AS repair_count, 'app'::text AS source, h.created_at AS sort_at
      FROM public.machine_sales_history h
      JOIN public.machines m ON m.id = h.machine_id
      LEFT JOIN public.customers c ON c.id = h.to_customer_id
      LEFT JOIN public.machine_sale_costs sc ON sc.history_id = h.id
      CROSS JOIN LATERAL public._stock_repair_sums(h.machine_id, h.id, NULL) rs
     WHERE h.event_type = 'sale' AND h.event_date BETWEEN p_from AND p_to
       AND coalesce(m.machine_type, '') NOT IN ('타사기계', '타사구매')
       AND NOT public._sale_cancelled(h.id)
    UNION ALL
    -- 앱 이전 판매: 판매 처리 기록 없이 판매일만 있는 기계
    SELECT NULL::uuid, m.id, m.sale_date, m.sale_price::bigint, m.customer_id, c.name,
           m.model_name, m.manufacturer, m.serial_number, m.machine_type, m.classification, m.entry_date,
           NULL::bigint, nullif(m.purchase_price, 0)::bigint, 0::bigint, 0::bigint, 0::bigint, 0::bigint, NULL::text, false, NULL::timestamptz,
           rs.parts, rs.labor, rs.n, 'imported'::text, m.created_at
      FROM public.machines m
      LEFT JOIN public.customers c ON c.id = m.customer_id
      CROSS JOIN LATERAL public._stock_repair_sums(m.id, NULL, m.sale_date) rs
     WHERE m.sale_date BETWEEN p_from AND p_to
       AND coalesce(m.machine_type, '') NOT IN ('타사기계', '타사구매')
       AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history x WHERE x.machine_id = m.id AND x.event_type = 'sale')
  ) s
  ORDER BY s.sale_date DESC, s.sort_at DESC
$$;
REVOKE ALL ON FUNCTION public.machine_sale_profits(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.machine_sale_profits(date, date) TO authenticated;

-- 아직 안 판 재고 (새 기계·중고)의 원가: 매입가(넣은 값, 없으면 기계 매입가) + 재고 수리 + 넣어 둔 운송비·기타, 판매 희망가
CREATE OR REPLACE FUNCTION public.machine_stock_costs()
RETURNS TABLE(machine_id uuid, model_name text, manufacturer text, serial_number text, machine_type text, classification text, entry_date date,
              purchase_cost bigint, purchase_hint bigint, parts_cost bigint, labor_cost bigint, transport_cost bigint, other_cost bigint, memo text,
              has_costs boolean, costs_updated_at timestamptz, repair_parts bigint, repair_labor bigint, repair_count int,
              asking_price bigint, listing_status text)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT m.id, m.model_name, m.manufacturer, m.serial_number, m.machine_type, m.classification, m.entry_date,
         sc.purchase_cost, nullif(m.purchase_price, 0)::bigint,
         coalesce(sc.parts_cost, 0), coalesce(sc.labor_cost, 0), coalesce(sc.transport_cost, 0), coalesce(sc.other_cost, 0), sc.memo,
         sc.id IS NOT NULL, sc.updated_at,
         rs.parts, rs.labor, rs.n,
         nullif(l.asking_price, 0), l.status
    FROM public.machines m
    LEFT JOIN public.machine_sale_costs sc ON sc.machine_id = m.id AND sc.history_id IS NULL
    LEFT JOIN public.used_listings l ON l.machine_id = m.id
    CROSS JOIN LATERAL public._stock_repair_sums(m.id, NULL, NULL) rs
   WHERE m.status = '재고중' AND coalesce(m.machine_type, '') NOT IN ('타사기계', '타사구매')
   ORDER BY m.entry_date NULLS LAST, m.model_name
$$;
REVOKE ALL ON FUNCTION public.machine_stock_costs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.machine_stock_costs() TO authenticated;

-- ── 5) 손익 넣기·고치기: 판매 건 / 재고 원가 / 앱 이전 판매 ─────────
-- p = {history_id} 또는 {machine_id}, purchase_cost, parts_cost, labor_cost, transport_cost, other_cost, memo
CREATE OR REPLACE FUNCTION public.set_machine_sale_costs(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _hid uuid := nullif(p->>'history_id', '')::uuid;
  _mid uuid := nullif(p->>'machine_id', '')::uuid;
  _h public.machine_sales_history;
  _m public.machines;
  _pc bigint := nullif(p->>'purchase_cost', '')::numeric::bigint;
  _parts bigint := coalesce(nullif(p->>'parts_cost', '')::numeric::bigint, 0);
  _labor bigint := coalesce(nullif(p->>'labor_cost', '')::numeric::bigint, 0);
  _transport bigint := coalesce(nullif(p->>'transport_cost', '')::numeric::bigint, 0);
  _other bigint := coalesce(nullif(p->>'other_cost', '')::numeric::bigint, 0);
  _memo text := nullif(btrim(coalesce(p->>'memo', '')), '');
  _id uuid;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '판매 손익은 기계 등록·수정 권한이 있어야 넣을 수 있어요'; END IF;
  IF _pc < 0 OR _parts < 0 OR _labor < 0 OR _transport < 0 OR _other < 0 THEN RAISE EXCEPTION '금액은 0원 이상으로 넣어 주세요'; END IF;

  IF _hid IS NULL THEN
    SELECT * INTO _m FROM public.machines WHERE id = _mid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '기계를 찾지 못했어요'; END IF;
    IF coalesce(_m.machine_type, '') IN ('타사기계', '타사구매') THEN RAISE EXCEPTION '타사 기계는 손익을 넣지 않아요'; END IF;
    IF _m.status = '재고중' THEN
      -- 아직 안 판 재고의 원가
      INSERT INTO public.machine_sale_costs AS c (history_id, machine_id, purchase_cost, parts_cost, labor_cost, transport_cost, other_cost, memo, updated_by)
      VALUES (NULL, _mid, _pc, _parts, _labor, _transport, _other, _memo, auth.uid())
      ON CONFLICT (machine_id) WHERE history_id IS NULL DO UPDATE
        SET purchase_cost = EXCLUDED.purchase_cost, parts_cost = EXCLUDED.parts_cost, labor_cost = EXCLUDED.labor_cost,
            transport_cost = EXCLUDED.transport_cost, other_cost = EXCLUDED.other_cost, memo = EXCLUDED.memo, updated_by = auth.uid(), updated_at = now()
      RETURNING c.id INTO _id;
      IF _pc IS NOT NULL THEN
        UPDATE public.machines SET purchase_price = _pc::integer WHERE id = _mid AND purchase_price IS DISTINCT FROM _pc::integer;
      END IF;
      RETURN _id;
    END IF;
    IF _m.sale_date IS NULL OR EXISTS (SELECT 1 FROM public.machine_sales_history x WHERE x.machine_id = _mid AND x.event_type = 'sale') THEN
      RAISE EXCEPTION '손익을 넣을 판매를 찾지 못했어요';
    END IF;
    -- 앱 이전 판매: 손익을 붙일 판매 기록을 만든다. 장부 전환일 전 판매라 거래 원장에는 아무것도 안 생긴다.
    IF _m.sale_date >= public.ledger_switch_date() THEN
      RAISE EXCEPTION '판매 처리 기록이 없는 판매예요. 기계 상세에서 판매 처리로 다시 넣어 주세요';
    END IF;
    INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, created_at)
    VALUES (_mid, 'sale', _m.sale_date, NULL, _m.customer_id, _m.sale_price, '앱 이전 판매 (손익 넣을 때 기록)',
            (_m.sale_date + time '12:00') AT TIME ZONE 'Asia/Seoul')
    RETURNING id INTO _hid;
  END IF;

  SELECT * INTO _h FROM public.machine_sales_history WHERE id = _hid;
  IF NOT FOUND OR _h.event_type IS DISTINCT FROM 'sale' THEN RAISE EXCEPTION '판매 기록을 찾지 못했어요'; END IF;
  INSERT INTO public.machine_sale_costs AS c (history_id, machine_id, purchase_cost, parts_cost, labor_cost, transport_cost, other_cost, memo, updated_by)
  VALUES (_hid, _h.machine_id, _pc, _parts, _labor, _transport, _other, _memo, auth.uid())
  ON CONFLICT (history_id) DO UPDATE
    SET purchase_cost = EXCLUDED.purchase_cost, parts_cost = EXCLUDED.parts_cost, labor_cost = EXCLUDED.labor_cost,
        transport_cost = EXCLUDED.transport_cost, other_cost = EXCLUDED.other_cost, memo = EXCLUDED.memo, updated_by = auth.uid(), updated_at = now()
  RETURNING c.id INTO _id;
  IF _pc IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.machine_sales_history x
        WHERE x.machine_id = _h.machine_id AND x.created_at > _h.created_at AND x.event_type IN ('sale', 'return', 'trade_in')) THEN
    UPDATE public.machines SET purchase_price = _pc::integer WHERE id = _h.machine_id AND purchase_price IS DISTINCT FROM _pc::integer;
  END IF;
  RETURN _id;
END $$;
REVOKE ALL ON FUNCTION public.set_machine_sale_costs(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_machine_sale_costs(jsonb) TO authenticated;

-- 판매 취소(반납): 취소된 판매의 손익은 다시 재고 원가로 (다음 판매에 들어간다)
CREATE OR REPLACE FUNCTION public.machine_sale_costs_on_return()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _sale uuid;
BEGIN
  SELECT h.id INTO _sale FROM public.machine_sales_history h
   WHERE h.machine_id = NEW.machine_id AND h.event_type = 'sale' AND h.created_at < NEW.created_at
   ORDER BY h.created_at DESC LIMIT 1;
  IF _sale IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.machine_sale_costs WHERE machine_id = NEW.machine_id AND history_id IS NULL) THEN
    UPDATE public.machine_sale_costs SET history_id = NULL, updated_at = now() WHERE history_id = _sale;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_sale_costs_on_return ON public.machine_sales_history;
CREATE TRIGGER trg_sale_costs_on_return AFTER INSERT ON public.machine_sales_history
  FOR EACH ROW WHEN (NEW.event_type = 'return') EXECUTE FUNCTION public.machine_sale_costs_on_return();

-- ── 6) 판매 처리: 모아 둔 재고 원가를 이 판매로 옮기고, 창에서 고친 손익(운송비 포함)으로 덮는다 ──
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
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '판매 처리 권한이 없어요 (기계 등록·수정 권한 필요)'; END IF;
  SELECT * INTO _m FROM public.machines WHERE id = _mid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '기계를 찾지 못했어요'; END IF;
  IF _m.status IS DISTINCT FROM '재고중' THEN RAISE EXCEPTION '재고인 기계만 판매할 수 있어요 (지금: %)', coalesce(_m.status, '-'); END IF;
  IF NOT _link_only AND (_price IS NULL OR _price < 0) THEN RAISE EXCEPTION '판매가를 넣어 주세요'; END IF;
  IF _link_only THEN _c := NULL; END IF;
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

  IF NOT _link_only AND _t IS NOT NULL AND jsonb_typeof(_t) = 'object' THEN
    _tmode := coalesce(nullif(_t->>'mode', ''), 'new');
    _tprice := nullif(_t->>'price', '')::numeric::bigint;
    IF _tprice IS NULL OR _tprice < 0 THEN RAISE EXCEPTION '보상 중고 매입가(보상가)를 넣어 주세요'; END IF;
    IF _tmode = 'existing' THEN
      SELECT * INTO _tm FROM public.machines WHERE id = nullif(_t->>'machine_id', '')::uuid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '보상으로 받을 기계를 찾지 못했어요'; END IF;
      IF _buyer IS NULL OR _tm.customer_id IS DISTINCT FROM _buyer THEN RAISE EXCEPTION '구매자의 기계만 보상으로 받을 수 있어요'; END IF;
      IF _tm.id = _mid THEN RAISE EXCEPTION '파는 기계를 보상으로 받을 수는 없어요'; END IF;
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

  RETURN jsonb_build_object('buyer_customer_id', _buyer, 'prev_owner_customer_id', _poid, 'trade_in_machine_id', _tid, 'sale_history_id', _hid);
END $function$;

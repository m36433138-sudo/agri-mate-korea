-- 수리 청구 고객: 기계는 등록된 고객(예: 개인)에게 그대로 두고, 수리비만 관계 고객(예: 법인) 장부로 보낸다.
-- 비어 있으면 지금처럼 기계 주인에게 청구한다. 기계 주인과 같은 값은 비운다.
ALTER TABLE public.repairs ADD COLUMN IF NOT EXISTS bill_customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS repairs_bill_customer_id_idx ON public.repairs (bill_customer_id) WHERE bill_customer_id IS NOT NULL;
COMMENT ON COLUMN public.repairs.bill_customer_id IS '청구 고객 (비면 기계 주인). 기계는 그대로 두고 수리비만 이 고객 장부에 적는다';

CREATE OR REPLACE FUNCTION public.repairs_bill_customer_norm()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.bill_customer_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.machines m WHERE m.id = NEW.machine_id AND m.customer_id = NEW.bill_customer_id) THEN
    NEW.bill_customer_id := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_repairs_bill_customer_norm ON public.repairs;
CREATE TRIGGER trg_repairs_bill_customer_norm BEFORE INSERT OR UPDATE OF bill_customer_id, machine_id ON public.repairs
  FOR EACH ROW EXECUTE FUNCTION public.repairs_bill_customer_norm();

-- 수리 → 원장: 청구 고객이 있으면 그 고객, 없으면 기계 주인 (한 번 올린 수리는 그때 손님에게 남긴다)
CREATE OR REPLACE FUNCTION public.ledger_post_repair(p_id uuid, p_follow boolean DEFAULT false, p_refresh boolean DEFAULT true)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _s date := public.ledger_switch_date();
  _r record; _found boolean; _cust uuid; _old uuid[]; _oldfor uuid[]; _n int := 0; _billed bigint := 0; _amt bigint; _free boolean; _p record; _total bigint; _c uuid;
BEGIN
  SELECT array_agg(DISTINCT customer_id), array_agg(DISTINCT coalesce(for_customer_id, customer_id)) INTO _old, _oldfor
    FROM public.ledger_entries WHERE origin_type = 'repair' AND origin_id = p_id;
  DELETE FROM public.ledger_entries WHERE origin_type = 'repair' AND origin_id = p_id;
  SELECT r.id, r.repair_date, r.repair_content, r.labor_cost, r.total_cost, r.is_free_service, r.free_reason, r.waived_amount, r.stock_repair,
         r.bill_customer_id, m.customer_id AS m_customer, m.model_name AS m_model
    INTO _r FROM public.repairs r LEFT JOIN public.machines m ON m.id = r.machine_id WHERE r.id = p_id;
  _found := FOUND;
  IF _found AND _r.repair_date >= _s AND NOT coalesce(_r.stock_repair, false) THEN
    _cust := CASE WHEN _r.bill_customer_id IS NOT NULL THEN _r.bill_customer_id
                  WHEN p_follow OR _oldfor IS NULL THEN _r.m_customer
                  ELSE _oldfor[1] END;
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

-- 청구 고객을 바꾸거나 비우면 원장 줄도 따라간다
CREATE OR REPLACE FUNCTION public.repairs_ledger_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.finance_payments WHERE origin_type = 'repair' AND origin_id = OLD.id;
    PERFORM public.ledger_post_repair(OLD.id, false);
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM public.ledger_post_repair(NEW.id, true);
  ELSE
    PERFORM public.ledger_post_repair(NEW.id, NEW.machine_id IS DISTINCT FROM OLD.machine_id
                                            OR NEW.bill_customer_id IS DISTINCT FROM OLD.bill_customer_id);
  END IF;
  RETURN NULL;
END $$;

-- 천년경영 원장 → 수리이력: 법인 장부 수리를 개인 기계에 올릴 때 청구 고객을 같이 적는다
CREATE OR REPLACE FUNCTION public.create_ledger_repair(p jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  v_key text := nullif(btrim(p->>'ledger_key'), '');
  v_id uuid;
  v_part jsonb;
  v_part_id uuid;
  v_code text;
  v_name text;
BEGIN
  IF v_key IS NULL THEN RAISE EXCEPTION '원장 키가 없어요'; END IF;
  IF (p->>'machine_id') IS NULL THEN RAISE EXCEPTION '기계를 골라 주세요'; END IF;
  IF EXISTS (SELECT 1 FROM public.repairs WHERE ledger_key = v_key) THEN RETURN NULL; END IF;

  INSERT INTO public.repairs (machine_id, repair_date, repair_content, technician, labor_cost, total_cost,
                              is_free_service, waived_amount, notes, accounting_posted, ledger_key, bill_customer_id)
  VALUES ((p->>'machine_id')::uuid, (p->>'repair_date')::date, coalesce(nullif(btrim(p->>'repair_content'), ''), '천년경영 원장 매출'),
          nullif(btrim(p->>'technician'), ''), coalesce((p->>'labor_cost')::int, 0),
          CASE WHEN coalesce((p->>'is_free')::boolean, false) THEN 0 ELSE coalesce((p->>'total_cost')::int, 0) END,
          coalesce((p->>'is_free')::boolean, false),
          CASE WHEN coalesce((p->>'is_free')::boolean, false) THEN coalesce((p->>'total_cost')::bigint, 0) ELSE 0 END,
          nullif(btrim(p->>'notes'), ''), true, v_key, nullif(p->>'bill_customer_id', '')::uuid)
  RETURNING id INTO v_id;

  FOR v_part IN SELECT * FROM jsonb_array_elements(coalesce(p->'parts', '[]'::jsonb)) LOOP
    v_name := coalesce(nullif(btrim(v_part->>'name'), ''), '부품');
    v_code := coalesce(nullif(btrim(v_part->>'code'), ''), v_name);
    SELECT id INTO v_part_id FROM public.parts WHERE part_number = v_code LIMIT 1;
    IF v_part_id IS NULL THEN
      INSERT INTO public.parts (part_number, part_name) VALUES (v_code, v_name) RETURNING id INTO v_part_id;
    END IF;
    INSERT INTO public.repair_parts (repair_id, part_id, quantity, unit_price, branch, is_imported, notes)
    VALUES (v_id, v_part_id, greatest(coalesce((v_part->>'quantity')::numeric, 1), 0.01), coalesce((v_part->>'unit_price')::numeric, 0),
            coalesce(nullif(p->>'branch', ''), '장흥'), true, '천년경영 원장');
    v_part_id := NULL;
  END LOOP;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.create_ledger_repair(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_ledger_repair(jsonb) TO authenticated;

-- 고객 합치기: 청구 고객도 옮긴다 (그 수리의 원장 줄은 트리거가 다시 올린다)
CREATE OR REPLACE FUNCTION public.merge_customers(p_src uuid, p_dst uuid, p_reason text DEFAULT NULL::text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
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
    ('used_listings','prev_owner_customer_id'),('repairs','bill_customer_id')) AS t(tbl, col)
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
END $$;

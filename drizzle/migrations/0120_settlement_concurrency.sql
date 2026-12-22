-- 0120 얀마 정산서·어음·세금계산서 연결: 여러 사람이 한꺼번에 고칠 때 어긋나지 않게 (감사 P1 5건)
--  1) 정산서에 원본 파일만 붙일 때 숫자·줄을 다시 저장하지 않는다 (attach_yanmar_settlement_file),
--     정산서를 고칠 때는 열었던 상태(rev)와 다르면 덮어쓰지 않고 알려 준다
--  2) 정산서 한 줄에 기계를 이을 때 그 줄을 잠그고 센다 (대수보다 많이 이어지지 않게) · 이은 뒤 대수를 줄이는 것도 막는다
--  3) 매입 합계를 다시 셀 때 전표를 먼저 잠근다 (동시에 채워도 합계·지출이 품목 합과 맞게)
--  4) 조기결제 내역은 지점마다 한 사람씩 넣고 지운다 (결제 줄이 두 벌 들어가지 않게)
--  5) 세금계산서와 이은 매입·지출은 거래처·사업자번호·지점도 바꾸지 못한다 (먼저 연결을 푼다)
-- 함수 본문은 0113·0114·0115 그대로에 위 내용만 더했다. 데이터는 바꾸지 않는다.

ALTER TABLE public.yanmar_settlements ADD COLUMN IF NOT EXISTS rev integer NOT NULL DEFAULT 1;
COMMENT ON COLUMN public.yanmar_settlements.rev IS '숫자·줄을 고칠 때마다 1씩 오른다. 화면이 연 뒤 다른 사람이 고쳤는지 보는 데 쓴다 (원본 파일 붙이기는 올리지 않는다)';

CREATE OR REPLACE FUNCTION public.save_yanmar_settlement(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _id uuid := nullif(p->>'id', '')::uuid;
  _month date := date_trunc('month', nullif(p->>'settle_month', '')::date)::date;
  _branch text := nullif(p->>'branch', '');
  _l jsonb; _ord bigint; _lid uuid; _keep uuid[] := '{}'; _kind text; _label text;
  _existing uuid; _rev int; _sent int := nullif(p->>'rev', '')::int; _over record;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 정산서를 넣을 수 있어요'; END IF;
  IF _month IS NULL THEN RAISE EXCEPTION '정산 달을 골라 주세요'; END IF;
  IF _branch IS NULL OR _branch NOT IN ('장흥', '강진') THEN RAISE EXCEPTION '지점(장흥·강진)을 골라 주세요'; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION '줄을 한 줄 이상 넣어 주세요'; END IF;
  IF jsonb_array_length(p->'lines') > 200 THEN RAISE EXCEPTION '줄이 너무 많아요'; END IF;
  IF jsonb_typeof(coalesce(p->'adjustments', '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION '공제 항목 형식이 잘못됐어요'; END IF;

  -- 고칠 때: 정산서를 먼저 잠그고, 화면이 열었던 그 상태인지 본다 (그사이 다른 사람이 고쳤으면 덮어쓰지 않는다)
  IF _id IS NOT NULL THEN
    SELECT rev INTO _rev FROM public.yanmar_settlements WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '정산서를 찾지 못했어요 (이미 지웠을 수 있어요)'; END IF;
    IF _sent IS NULL THEN
      RAISE EXCEPTION '화면이 예전 버전이에요. 새로고침한 뒤 다시 고쳐 주세요' USING HINT = 'settlement_changed';
    ELSIF _sent <> _rev THEN
      RAISE EXCEPTION '그사이 다른 사람이 이 정산서를 고쳤어요. 창을 닫고 다시 열어서 고쳐 주세요' USING HINT = 'settlement_changed';
    END IF;
  END IF;

  SELECT id INTO _existing FROM public.yanmar_settlements WHERE settle_month = _month AND branch = _branch;
  IF _existing IS NOT NULL AND _existing IS DISTINCT FROM _id THEN
    RAISE EXCEPTION '% % 정산서가 이미 있어요. 그 정산서를 열어서 고쳐 주세요', to_char(_month, 'YYYY"년" FMMM"월"'), _branch
      USING HINT = 'settlement_exists';
  END IF;

  IF _id IS NULL THEN
    INSERT INTO public.yanmar_settlements (settle_month, branch, carry_over, bill_cash_fee, e_bill_issue_on, cash_due_on, adjustments, file_path, source, note)
    VALUES (_month, _branch, coalesce(nullif(p->>'carry_over', '')::numeric, 0)::bigint, coalesce(nullif(p->>'bill_cash_fee', '')::numeric, 0)::bigint,
            nullif(p->>'e_bill_issue_on', '')::date, nullif(p->>'cash_due_on', '')::date, coalesce(p->'adjustments', '[]'::jsonb),
            nullif(p->>'file_path', ''), CASE WHEN p->>'source' = 'ai' THEN 'ai' ELSE 'manual' END, nullif(btrim(p->>'note'), ''))
    RETURNING id INTO _id;
  ELSE
    UPDATE public.yanmar_settlements SET settle_month = _month, branch = _branch,
      carry_over = coalesce(nullif(p->>'carry_over', '')::numeric, 0)::bigint, bill_cash_fee = coalesce(nullif(p->>'bill_cash_fee', '')::numeric, 0)::bigint,
      e_bill_issue_on = nullif(p->>'e_bill_issue_on', '')::date, cash_due_on = nullif(p->>'cash_due_on', '')::date,
      adjustments = coalesce(p->'adjustments', '[]'::jsonb), file_path = coalesce(file_path, nullif(p->>'file_path', '')),
      note = nullif(btrim(p->>'note'), ''), rev = rev + 1
    WHERE id = _id;
  END IF;

  FOR _l, _ord IN SELECT e, o FROM jsonb_array_elements(p->'lines') WITH ORDINALITY AS x(e, o) LOOP
    _kind := coalesce(nullif(_l->>'kind', ''), 'other');
    _label := left(btrim(coalesce(_l->>'label', '')), 80);
    IF _kind NOT IN ('machine', 'parts', 'repair', 'other') THEN RAISE EXCEPTION '%번째 줄 종류가 잘못됐어요', _ord; END IF;
    IF _label = '' THEN RAISE EXCEPTION '%번째 줄 이름이 비었어요', _ord; END IF;
    _lid := nullif(_l->>'id', '')::uuid;
    IF _lid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.yanmar_settlement_lines WHERE id = _lid AND settlement_id = _id) THEN _lid := NULL; END IF;
    IF _lid IS NULL THEN
      INSERT INTO public.yanmar_settlement_lines (settlement_id, line_no, kind, label) VALUES (_id, _ord, _kind, _label) RETURNING id INTO _lid;
    END IF;
    UPDATE public.yanmar_settlement_lines SET
      line_no = _ord, kind = _kind, label = _label,
      qty = nullif(nullif(_l->>'qty', '')::numeric, 0)::int,
      unit_price = nullif(_l->>'unit_price', '')::numeric::bigint,
      supply = coalesce(nullif(_l->>'supply', '')::numeric, 0)::bigint,
      vat_incl = coalesce(nullif(_l->>'vat_incl', '')::numeric, 0)::bigint,
      incentives = CASE WHEN jsonb_typeof(_l->'incentives') = 'array' THEN _l->'incentives' ELSE '[]'::jsonb END,
      cash_fee = coalesce(nullif(_l->>'cash_fee', '')::numeric, 0)::bigint,
      deduct_bill = coalesce(nullif(_l->>'deduct_bill', '')::numeric, 0)::bigint,
      deduct_cash = coalesce(nullif(_l->>'deduct_cash', '')::numeric, 0)::bigint,
      due_bill = nullif(_l->>'due_bill', '')::numeric::bigint,
      due_bill_on = nullif(_l->>'due_bill_on', '')::date,
      due_cash = nullif(_l->>'due_cash', '')::numeric::bigint,
      extra = CASE WHEN jsonb_typeof(_l->'extra') = 'object' THEN _l->'extra' ELSE '{}'::jsonb END,
      note = left(nullif(btrim(_l->>'note'), ''), 200)
    WHERE id = _lid;
    _keep := _keep || _lid;
  END LOOP;
  DELETE FROM public.yanmar_settlement_lines WHERE settlement_id = _id AND NOT (id = ANY(_keep));

  -- 이미 이어 둔 기계보다 대수를 적게 고치면 한 대 줄에 기계가 여러 대 남는다
  SELECT l.line_no, l.label, l.kind, coalesce(l.qty, 0) AS qty, count(u.id) AS units INTO _over
    FROM public.yanmar_settlement_lines l JOIN public.yanmar_settlement_units u ON u.line_id = l.id
   WHERE l.settlement_id = _id GROUP BY l.id
  HAVING count(u.id) > CASE WHEN l.kind = 'machine' THEN greatest(coalesce(l.qty, 0), 0) ELSE 0 END
   ORDER BY l.line_no LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION '%번째 줄(%)에는 기계 %대를 이미 이어 뒀어요. 기계 연결을 먼저 풀고 종류나 대수를 고쳐 주세요', _over.line_no, _over.label, _over.units;
  END IF;
  RETURN _id;
END $$;

-- 원본 파일만 붙이기: 비어 있을 때만, 다른 칸은 건드리지 않는다
CREATE OR REPLACE FUNCTION public.attach_yanmar_settlement_file(p_id uuid, p_path text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 정산서를 고칠 수 있어요'; END IF;
  IF p_path IS NULL OR p_path !~ '^[0-9]{4}/[0-9a-f-]{36}[.][a-z0-9]{1,8}$' THEN RAISE EXCEPTION '원본 파일 경로가 맞지 않아요'; END IF;
  UPDATE public.yanmar_settlements SET file_path = p_path WHERE id = p_id AND file_path IS NULL;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.yanmar_settlements WHERE id = p_id) THEN
      RAISE EXCEPTION '그사이 다른 사람이 원본을 붙였어요. 화면을 다시 열어 확인해 주세요' USING HINT = 'settlement_changed';
    END IF;
    RAISE EXCEPTION '정산서를 찾지 못했어요 (이미 지웠을 수 있어요)';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.attach_yanmar_settlement_file(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attach_yanmar_settlement_file(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.apply_yanmar_settlement_line(p_line uuid, p_machines uuid[], p_overwrite boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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

  FOR _m IN SELECT m.id, m.model_name, m.purchase_price FROM public.machines m WHERE m.id = ANY(p_machines) ORDER BY m.id FOR UPDATE LOOP
    IF EXISTS (SELECT 1 FROM public.yanmar_settlement_units u WHERE u.machine_id = _m.id AND u.line_id <> p_line) THEN
      RAISE EXCEPTION '% 기계는 다른 정산서 줄에 이미 이어져 있어요. 그쪽 연결을 먼저 풀어 주세요', _m.model_name;
    END IF;
    IF EXISTS (SELECT 1 FROM public.yanmar_settlement_units u WHERE u.machine_id = _m.id) THEN
      CONTINUE;  -- 이 줄에 이미 이은 기계는 그대로
    END IF;
    _price_set := coalesce(_m.purchase_price, 0) <= 1 OR (p_overwrite AND _m.purchase_price IS DISTINCT FROM _supply);
    IF _price_set THEN
      UPDATE public.machines SET purchase_price = _supply::int WHERE id = _m.id;
      _priced := _priced + 1;
    ELSE
      _kept := _kept + 1;
    END IF;

    _item := NULL; _item_set := false; _prev_unit := NULL; _prev_amount := NULL;
    SELECT i.id, i.unit_price, i.amount, i.quantity, i.purchase_id INTO _it
      FROM public.purchase_items i JOIN public.purchases pu ON pu.id = i.purchase_id
     WHERE i.machine_id = _m.id AND i.item_kind IN ('기계', '작업기') AND pu.vendor_name ~* '얀마|yanmar' AND NOT pu.is_return
       AND NOT EXISTS (SELECT 1 FROM public.yanmar_settlement_units u WHERE u.purchase_item_id = i.id)
     ORDER BY pu.purchase_date DESC LIMIT 1;
    IF FOUND THEN
      _item := _it.id;
      IF coalesce(_it.amount, 0) <= 1 OR (p_overwrite AND _it.amount IS DISTINCT FROM round(_total * _it.quantity)) THEN
        _prev_unit := _it.unit_price; _prev_amount := _it.amount; _item_set := true;
        UPDATE public.purchase_items SET unit_price = _total, amount = round(_total * quantity) WHERE id = _it.id;
        _pids := _pids || _it.purchase_id; _items := _items + 1;
      END IF;
    END IF;

    INSERT INTO public.yanmar_settlement_units (line_id, machine_id, purchase_item_id, unit_supply, unit_total, price_set, prev_price, item_set, prev_item_unit, prev_item_amount)
    VALUES (p_line, _m.id, _item, _supply, _total, _price_set, CASE WHEN _price_set THEN _m.purchase_price END, _item_set, _prev_unit, _prev_amount);
  END LOOP;
  IF (SELECT count(*) FROM public.machines WHERE id = ANY(p_machines)) <> _n THEN RAISE EXCEPTION '고른 기계 중 없는 것이 있어요'; END IF;

  FOR _pid IN SELECT DISTINCT x FROM unnest(_pids) x ORDER BY x LOOP
    PERFORM public._yanmar_purchase_retotal(_pid, _l.due_bill_on, _l.cash_due_on);
  END LOOP;
  RETURN jsonb_build_object('machines', _n, 'machines_priced', _priced, 'machines_kept', _kept, 'items', _items,
    'unit_supply', _supply, 'unit_total', _total);
END $$;

CREATE OR REPLACE FUNCTION public._yanmar_purchase_retotal(p_purchase uuid, p_bill_on date, p_cash_on date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t bigint; _p record;
BEGIN
  -- 전표를 먼저 잠근 뒤에 품목을 더한다. 더하고 나서 잠그면 동시에 들어온 다른 줄 금액이 빠진 합계가 적힌다
  PERFORM 1 FROM public.purchases WHERE id = p_purchase FOR UPDATE;
  SELECT coalesce(sum(amount), 0)::bigint INTO _t FROM public.purchase_items WHERE purchase_id = p_purchase;
  UPDATE public.purchases SET total_amount = _t, supply_amount = round(_t / 1.1), vat_amount = _t - round(_t / 1.1),
    due_date = coalesce(due_date, CASE payment_method WHEN '어음' THEN p_bill_on WHEN '외상' THEN p_cash_on END),
    updated_at = now()
   WHERE id = p_purchase RETURNING * INTO _p;
  IF _p.owns_expenses AND _p.expense_group IS NOT NULL
     AND (SELECT count(*) FROM public.expenses WHERE receipt_group::text = _p.expense_group) = 1 THEN
    UPDATE public.expenses SET amount = _p.total_amount, vat = _p.vat_amount WHERE receipt_group::text = _p.expense_group;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.unlink_yanmar_settlement_unit(p_machine uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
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
    UPDATE public.machines SET purchase_price = _u.prev_price::int WHERE id = p_machine AND purchase_price = _u.unit_supply;
    _restored := FOUND;
  END IF;
  IF _u.item_set AND _u.purchase_item_id IS NOT NULL THEN
    UPDATE public.purchase_items SET unit_price = coalesce(_u.prev_item_unit, 0), amount = coalesce(_u.prev_item_amount, 0)
     WHERE id = _u.purchase_item_id AND unit_price = _u.unit_total
     RETURNING purchase_id INTO _pid;
    IF _pid IS NOT NULL THEN
      _item_restored := true;
      PERFORM public._yanmar_purchase_retotal(_pid, NULL, NULL);
    END IF;
  END IF;
  RETURN jsonb_build_object('price_restored', _restored, 'item_restored', _item_restored);
END $$;

CREATE OR REPLACE FUNCTION public._save_yanmar_early_statement(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _branch text := nullif(p->>'branch', '');
  _month date := date_trunc('month', nullif(p->>'statement_month', '')::date)::date;
  _sid uuid; _b jsonb; _pay jsonb; _rev jsonb; _ord bigint; _pord bigint;
  _bid uuid; _cid uuid; _no text; _rno text; _amount bigint; _fee bigint := 0; _seen uuid[] := '{}'; _method text;
BEGIN
  IF _branch IS NULL OR _branch NOT IN ('장흥', '강진') THEN RAISE EXCEPTION '지점(장흥·강진)을 골라 주세요'; END IF;
  IF _month IS NULL THEN RAISE EXCEPTION '몇 월 조기결제 내역인지 골라 주세요'; END IF;
  IF jsonb_typeof(p->'bills') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'bills') = 0 THEN RAISE EXCEPTION '이 지점 어음이 한 장도 없어요'; END IF;
  IF jsonb_array_length(p->'bills') > 200 THEN RAISE EXCEPTION '어음이 너무 많아요'; END IF;

  -- 어음은 지점마다 하나의 장부라, 같은 지점 조기결제·어음 정리는 한 사람씩 차례로 한다
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('yanmar_bills|' || _branch, 0));
  SELECT id INTO _sid FROM public.yanmar_early_statements WHERE branch = _branch AND statement_month = _month FOR UPDATE;
  IF _sid IS NOT NULL THEN
    IF NOT coalesce((p->>'replace')::boolean, false) THEN
      RAISE EXCEPTION '% % 조기결제 내역이 이미 있어요', to_char(_month, 'YYYY"년" FMMM"월"'), _branch USING HINT = 'early_exists';
    END IF;
    DELETE FROM public.yanmar_bill_payments WHERE statement_id = _sid;
    UPDATE public.yanmar_early_statements SET source_file = left(nullif(p->>'source_file', ''), 200), note = left(nullif(btrim(p->>'note'), ''), 500) WHERE id = _sid;
  ELSE
    INSERT INTO public.yanmar_early_statements (branch, statement_month, source_file, note)
    VALUES (_branch, _month, left(nullif(p->>'source_file', ''), 200), left(nullif(btrim(p->>'note'), ''), 500))
    RETURNING id INTO _sid;
  END IF;

  FOR _b, _ord IN SELECT e, o FROM jsonb_array_elements(p->'bills') WITH ORDINALITY AS x(e, o) LOOP
    _amount := coalesce(nullif(_b->>'amount', '')::numeric, 0)::bigint;
    IF _amount <= 0 THEN RAISE EXCEPTION '%번째 어음 금액이 비었어요', _ord; END IF;
    _no := nullif(btrim(_b->>'bill_no'), '');
    _bid := NULL;
    IF _no IS NOT NULL THEN SELECT id INTO _bid FROM public.yanmar_bills WHERE branch = _branch AND bill_no = _no; END IF;
    IF _bid IS NULL THEN
      INSERT INTO public.yanmar_bills (branch, sale_month, items, amount, bill_no, bill_type, nominal_due_on, due_on, early_limit_on, statement_id)
      VALUES (_branch, date_trunc('month', nullif(_b->>'sale_month', '')::date)::date, left(nullif(btrim(_b->>'items'), ''), 200), _amount, _no,
              left(nullif(btrim(_b->>'bill_type'), ''), 20), nullif(_b->>'nominal_due_on', '')::date, nullif(_b->>'due_on', '')::date,
              nullif(_b->>'early_limit_on', '')::date, _sid)
      RETURNING id INTO _bid;
    ELSE
      UPDATE public.yanmar_bills SET
        sale_month = coalesce(date_trunc('month', nullif(_b->>'sale_month', '')::date)::date, sale_month),
        items = coalesce(left(nullif(btrim(_b->>'items'), ''), 200), items), amount = _amount,
        bill_type = coalesce(left(nullif(btrim(_b->>'bill_type'), ''), 20), bill_type),
        nominal_due_on = coalesce(nullif(_b->>'nominal_due_on', '')::date, nominal_due_on),
        due_on = coalesce(nullif(_b->>'due_on', '')::date, due_on),
        early_limit_on = coalesce(nullif(_b->>'early_limit_on', '')::date, early_limit_on)
      WHERE id = _bid;
    END IF;
    _seen := _seen || _bid;

    IF jsonb_typeof(_b->'payments') = 'array' THEN
      FOR _pay, _pord IN SELECT e, o FROM jsonb_array_elements(_b->'payments') WITH ORDINALITY AS y(e, o) LOOP
        _method := coalesce(nullif(_pay->>'method', ''), '기타');
        IF _method NOT IN ('판매금융', '융자금', '현금', '기타') THEN _method := '기타'; END IF;
        IF coalesce(nullif(_pay->>'amount', '')::numeric, 0) <= 0 THEN CONTINUE; END IF;
        INSERT INTO public.yanmar_bill_payments (bill_id, statement_id, line_no, method, paid_on, paid_label, amount, months, rate, fee)
        VALUES (_bid, _sid, _pord, _method, nullif(_pay->>'paid_on', '')::date, left(nullif(btrim(_pay->>'paid_label'), ''), 20),
                (_pay->>'amount')::numeric::bigint, nullif(_pay->>'months', '')::numeric::int, nullif(_pay->>'rate', '')::numeric,
                coalesce(nullif(_pay->>'fee', '')::numeric, 0)::bigint);
        _fee := _fee + coalesce(nullif(_pay->>'fee', '')::numeric, 0)::bigint;
      END LOOP;
    END IF;

    _rev := _b->'revised';
    IF jsonb_typeof(_rev) = 'object' AND coalesce(nullif(_rev->>'amount', '')::numeric, 0) > 0 THEN
      _rno := nullif(btrim(_rev->>'bill_no'), '');
      _cid := NULL;
      IF _rno IS NOT NULL THEN SELECT id INTO _cid FROM public.yanmar_bills WHERE branch = _branch AND bill_no = _rno; END IF;
      IF _cid IS NULL THEN SELECT id INTO _cid FROM public.yanmar_bills WHERE parent_bill_id = _bid AND bill_no IS NOT DISTINCT FROM _rno LIMIT 1; END IF;
      IF _cid IS NULL THEN
        INSERT INTO public.yanmar_bills (branch, sale_month, items, amount, bill_no, bill_type, issued_on, due_on, parent_bill_id, statement_id)
        SELECT _branch, b.sale_month, b.items, (_rev->>'amount')::numeric::bigint, _rno, b.bill_type, nullif(_rev->>'issued_on', '')::date,
               nullif(_rev->>'due_on', '')::date, _bid, _sid
          FROM public.yanmar_bills b WHERE b.id = _bid
        RETURNING id INTO _cid;
      ELSE
        UPDATE public.yanmar_bills SET amount = (_rev->>'amount')::numeric::bigint, parent_bill_id = _bid,
          issued_on = coalesce(nullif(_rev->>'issued_on', '')::date, issued_on), due_on = coalesce(nullif(_rev->>'due_on', '')::date, due_on)
        WHERE id = _cid;
      END IF;
      _seen := _seen || _cid;
    END IF;
  END LOOP;

  -- 다시 올리면서 빠진 어음: 이 내역이 처음 들여온 것 가운데 조기결제 줄이 없고 만기 결제 표시도 없는 것은 지운다
  DELETE FROM public.yanmar_bills b
   WHERE b.statement_id = _sid AND NOT (b.id = ANY(_seen)) AND b.settled_on IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.yanmar_bill_payments x WHERE x.bill_id = b.id);
  UPDATE public.yanmar_early_statements SET fee_total = _fee WHERE id = _sid;
  RETURN _sid;
END $$;

CREATE OR REPLACE FUNCTION public.delete_yanmar_early_statement(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _branch text;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 조기결제 내역을 지울 수 있어요'; END IF;
  SELECT branch INTO _branch FROM public.yanmar_early_statements WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지운 내역이에요'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('yanmar_bills|' || _branch, 0));
  IF NOT EXISTS (SELECT 1 FROM public.yanmar_early_statements WHERE id = p_id) THEN RAISE EXCEPTION '이미 지운 내역이에요'; END IF;
  DELETE FROM public.yanmar_bill_payments WHERE statement_id = p_id;
  DELETE FROM public.yanmar_bills b
   WHERE b.statement_id = p_id AND b.settled_on IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.yanmar_bill_payments x WHERE x.bill_id = b.id);
  DELETE FROM public.yanmar_early_statements WHERE id = p_id;
END $$;

CREATE OR REPLACE FUNCTION public.delete_yanmar_bill(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _branch text;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 어음을 지울 수 있어요'; END IF;
  -- 지우는 사이에 조기결제 줄이 붙으면 그 줄까지 같이 지워지니, 조기결제 내역 넣기와 차례로 한다
  SELECT branch INTO _branch FROM public.yanmar_bills WHERE id = p_id;
  IF FOUND THEN PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('yanmar_bills|' || _branch, 0)); END IF;
  IF EXISTS (SELECT 1 FROM public.yanmar_bill_payments WHERE bill_id = p_id) THEN
    RAISE EXCEPTION '조기결제 내역이 붙은 어음이에요. 그 달 조기결제 내역을 지우면 같이 정리돼요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.yanmar_bills WHERE parent_bill_id = p_id) THEN RAISE EXCEPTION '수정어음이 이어진 어음이에요. 수정어음부터 지워 주세요'; END IF;
  DELETE FROM public.yanmar_bills WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지운 어음이에요'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.tax_linked_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o jsonb := to_jsonb(OLD); n jsonb := to_jsonb(NEW); k text; _changed boolean := false;
  _no text; _nn text; _oname text; _nname text;
BEGIN
  FOREACH k IN ARRAY CASE TG_ARGV[0] WHEN 'purchase' THEN ARRAY['total_amount', 'supply_amount', 'vat_amount', 'is_return', 'purchase_date'] ELSE ARRAY['amount', 'vat', 'expense_date'] END LOOP
    IF (o->k) IS DISTINCT FROM (n->k) THEN _changed := true; END IF;
  END LOOP;
  -- 거래처·지점: 이은 계산서와 다른 거래가 되는 변경만 막는다. 빈칸 채우기, 띄어쓰기·(주) 정리, 같은 사업자번호끼리 업체를 합치는 것은 그대로 둔다
  IF NOT _changed AND ((o->'branch') IS DISTINCT FROM (n->'branch') OR (o->'vendor_id') IS DISTINCT FROM (n->'vendor_id') OR (o->'vendor_name') IS DISTINCT FROM (n->'vendor_name')
      OR (o->'vendor') IS DISTINCT FROM (n->'vendor') OR (o->'business_number') IS DISTINCT FROM (n->'business_number')) THEN
    _no := coalesce(public._tax_biz_digits(o->>'business_number'), (SELECT public._tax_biz_digits(v.business_number) FROM public.vendors v WHERE v.id = (o->>'vendor_id')::uuid));
    _nn := coalesce(public._tax_biz_digits(n->>'business_number'), (SELECT public._tax_biz_digits(v.business_number) FROM public.vendors v WHERE v.id = (n->>'vendor_id')::uuid));
    _oname := public._bank_norm_name(coalesce(o->>'vendor_name', o->>'vendor'));
    _nname := public._bank_norm_name(coalesce(n->>'vendor_name', n->>'vendor'));
    _changed := (nullif(o->>'branch', '') IS NOT NULL AND (o->>'branch') IS DISTINCT FROM (n->>'branch'))
      OR CASE
        WHEN _no IS NOT NULL THEN _nn IS DISTINCT FROM _no
        -- 비어 있던 사업자번호를 채울 때는 이은 계산서의 번호와 같아야 한다
        WHEN _nn IS NOT NULL AND EXISTS (SELECT 1 FROM public.tax_invoice_links l JOIN public.tax_invoices i ON i.id = l.invoice_id
               WHERE l.target_type = TG_ARGV[0] AND l.target_id = OLD.id AND i.counterparty_id_type = 'biz_no') THEN
          EXISTS (SELECT 1 FROM public.tax_invoice_links l JOIN public.tax_invoices i ON i.id = l.invoice_id
             WHERE l.target_type = TG_ARGV[0] AND l.target_id = OLD.id AND i.counterparty_id_type = 'biz_no' AND i.counterparty_biz_no <> _nn)
        ELSE (coalesce(_oname, '') <> '' AND _oname IS DISTINCT FROM _nname)
          -- 업체를 지워서 비는 것(외래키)은 거래처를 바꾼 것이 아니다
          OR ((o->>'vendor_id') IS DISTINCT FROM (n->>'vendor_id') AND EXISTS (SELECT 1 FROM public.vendors v WHERE v.id = (o->>'vendor_id')::uuid))
      END;
  END IF;
  IF NOT _changed AND TG_ARGV[0] = 'purchase' AND (o->>'tax_invoice')::boolean AND NOT coalesce((n->>'tax_invoice')::boolean, false) THEN
    _changed := public._tax_purchase_full(OLD.id, (o->>'total_amount')::bigint, coalesce((o->>'is_return')::boolean, false))
      OR EXISTS (SELECT 1 FROM public.tax_invoice_links WHERE target_type = 'purchase' AND target_id = OLD.id AND flagged_purchase);
  END IF;
  IF _changed AND EXISTS (SELECT 1 FROM public.tax_invoice_links WHERE target_type = TG_ARGV[0] AND target_id = OLD.id) THEN
    RAISE EXCEPTION '세금계산서와 연결된 기록이에요. 세무·마감 → 세금계산서에서 연결을 먼저 풀어 주세요';
  END IF;
  RETURN NEW;
END $$;

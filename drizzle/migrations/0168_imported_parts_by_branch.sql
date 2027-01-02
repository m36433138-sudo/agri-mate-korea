-- 0167 보완: 같은 부품이 지점마다 가져온 것·실제로 나간 것으로 섞인 수리를 고쳐도 지점 재고가 어긋나지 않게 한다.
CREATE OR REPLACE FUNCTION public.save_repair(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO '' AS $$
DECLARE
  _r jsonb := coalesce(p->'repair', '{}'::jsonb);
  _id uuid := nullif(p->>'id', '')::uuid;
  _edit boolean := nullif(p->>'id', '') IS NOT NULL;
  _imported boolean := coalesce((p->>'imported')::boolean, false);
  _draft uuid := nullif(p->>'draft_id', '')::uuid;
  _visit uuid := nullif(p->>'visit_id', '')::uuid;
  _paid bigint := coalesce(nullif(p->>'paid', '')::numeric, 0)::bigint;
  _done jsonb; _row public.repairs; _d record; _v record; _e jsonb; _rows jsonb := '[]'::jsonb;
  _pid uuid; _date date; _posted int; _code_error text; _linked boolean; _neg jsonb := '[]'::jsonb; _miss jsonb := '[]'::jsonb;
  _had jsonb := '{}'::jsonb; _real jsonb := '{}'::jsonb; _more jsonb := '[]'::jsonb; _k text; _q numeric; _take numeric;
BEGIN
  _done := public._save_claim(p, 'repair');
  IF _done IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.repairs WHERE id = (_done->>'id')::uuid) THEN
      RAISE EXCEPTION '조금 전에 저장한 수리를 그 뒤에 지웠어요. 창을 닫고 새로 열어 적어 주세요.' USING HINT = 'save_gone';
    END IF;
    RETURN _done;
  END IF;

  -- 작업현황판 임시 수리를 이미 올렸으면 또 올리지 않는다 (같은 작업 두 번 청구 막기)
  IF _draft IS NOT NULL THEN
    SELECT repair_id, is_finalized INTO _d FROM public.operation_repair_drafts WHERE id = _draft FOR UPDATE;
    IF FOUND THEN
      SELECT repair_date INTO _date FROM public.repairs WHERE id = _d.repair_id;
      IF FOUND THEN RAISE EXCEPTION '이 작업은 이미 % 수리이력으로 올렸어요. 같은 수리를 두 번 올리지 않게 막았어요. 고칠 게 있으면 수리이력에서 그 수리를 고쳐 주세요.', _date; END IF;
      IF _d.is_finalized THEN RAISE EXCEPTION '이미 수리이력으로 올린 작업이에요. 같은 수리를 두 번 올리지 않게 막았어요. 고칠 게 있으면 수리이력에서 고쳐 주세요.'; END IF;
    END IF;
  END IF;

  IF _edit THEN
    SELECT * INTO _row FROM public.repairs WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '수리 이력을 찾지 못했어요. 그 사이 지워졌거나 고칠 권한이 없어요.'; END IF;
    _row := jsonb_populate_record(_row, _r);
    -- 청구 고객 칸은 보냈을 때만 적는다 (적기만 해도 기계 주인과 견주는 규칙이 돌기 때문)
    IF _r ? 'bill_customer_id' THEN
      UPDATE public.repairs SET repair_date = _row.repair_date, repair_content = _row.repair_content, technician = _row.technician, labor_cost = _row.labor_cost,
        total_cost = _row.total_cost, is_free_service = _row.is_free_service, free_reason = _row.free_reason, waived_amount = _row.waived_amount,
        notes = _row.notes, operating_hours = _row.operating_hours, accounting_posted = _row.accounting_posted, yds_posted = _row.yds_posted,
        stock_repair = _row.stock_repair, bill_customer_id = _row.bill_customer_id WHERE id = _id;
    ELSE
      UPDATE public.repairs SET repair_date = _row.repair_date, repair_content = _row.repair_content, technician = _row.technician, labor_cost = _row.labor_cost,
        total_cost = _row.total_cost, is_free_service = _row.is_free_service, free_reason = _row.free_reason, waived_amount = _row.waived_amount,
        notes = _row.notes, operating_hours = _row.operating_hours, accounting_posted = _row.accounting_posted, yds_posted = _row.yds_posted,
        stock_repair = _row.stock_repair WHERE id = _id;
    END IF;
    IF NOT FOUND THEN RAISE EXCEPTION '이 수리를 고칠 권한이 없어요'; END IF;
  ELSE
    INSERT INTO public.repairs (machine_id, repair_date, repair_content, technician, labor_cost, total_cost, is_free_service, free_reason, waived_amount,
                                notes, operating_hours, accounting_posted, yds_posted, bill_customer_id)
    VALUES ((_r->>'machine_id')::uuid, (_r->>'repair_date')::date, _r->>'repair_content', _r->>'technician', coalesce((_r->>'labor_cost')::integer, 0),
            coalesce((_r->>'total_cost')::integer, 0), coalesce((_r->>'is_free_service')::boolean, false), _r->>'free_reason', coalesce((_r->>'waived_amount')::bigint, 0),
            _r->>'notes', (_r->>'operating_hours')::integer, coalesce((_r->>'accounting_posted')::boolean, false), coalesce((_r->>'yds_posted')::boolean, false),
            (_r->>'bill_customer_id')::uuid)
    RETURNING id INTO _id;
  END IF;

  IF _draft IS NOT NULL THEN
    UPDATE public.operation_repair_drafts SET repair_id = _id, is_finalized = true, updated_at = now() WHERE id = _draft;
  END IF;

  IF jsonb_typeof(p->'codes') = 'array' AND jsonb_array_length(p->'codes') > 0 THEN
    BEGIN
      INSERT INTO public.repair_error_codes (repair_id, error_code, symptom, action_taken, parts_used, technician, is_resolved, resolved_at, notes, photo_paths)
      SELECT _id, c.e->>'error_code', c.e->>'symptom', c.e->>'action_taken', c.e->>'parts_used', c.e->>'technician',
             coalesce((c.e->>'is_resolved')::boolean, false), (c.e->>'resolved_at')::date, NULL, '{}'
        FROM jsonb_array_elements(p->'codes') WITH ORDINALITY AS c(e, o) ORDER BY c.o;
    EXCEPTION WHEN OTHERS THEN _code_error := SQLERRM;
    END;
  END IF;

  IF jsonb_typeof(p->'parts') = 'array' THEN
    -- 가져온 수리(is_imported)의 부품은 예전 전산에서 이미 나간 것이다. 고쳐 저장해도 그 수량까지는 그대로 「가져온 것」으로 두고,
    -- 새로 늘린 수량만 재고에서 뺀다. 줄이거나 빼도 재고로 돌아오지 않는다 (우리 재고에서 나간 적이 없다).
    -- 같은 부품이 지점마다 가져온 것과 실제로 나간 것으로 섞여 있을 수 있으므로 지점까지 같은 것을 먼저 맞춘다:
    -- ① 그 지점의 가져온 수량 ② 그 지점에서 실제로 나간 수량 ③ 남은 것은 지점을 바꾼 가져온 것, 그래도 남으면 새로 늘린 것.
    IF _edit AND NOT _imported THEN
      SELECT coalesce(jsonb_object_agg(o.k, o.q) FILTER (WHERE o.imp), '{}'::jsonb), coalesce(jsonb_object_agg(o.k, o.q) FILTER (WHERE NOT o.imp), '{}'::jsonb) INTO _had, _real
        FROM (SELECT part_id::text || '|' || coalesce(branch, '') AS k, coalesce(is_imported, false) AS imp, sum(quantity) AS q FROM public.repair_parts WHERE repair_id = _id GROUP BY 1, 2) o;
    END IF;
    FOR _e IN SELECT x.e || jsonb_build_object('o', x.o) FROM jsonb_array_elements(p->'parts') WITH ORDINALITY AS x(e, o) ORDER BY x.o LOOP
      _pid := coalesce(nullif(_e->>'part_id', '')::uuid, public._part_id_for(_e->>'number', _e->>'name', _e->>'unit'));
      _e := _e || jsonb_build_object('pid', _pid, 'imp', _imported);
      _q := (_e->>'quantity')::numeric; _k := _pid::text || '|' || coalesce(nullif(_e->>'branch', ''), '장흥');
      _take := least(coalesce((_had->>_k)::numeric, 0), _q);
      IF _take > 0 THEN
        _had := jsonb_set(_had, ARRAY[_k], to_jsonb((_had->>_k)::numeric - _take)); _q := _q - _take;
        _rows := _rows || jsonb_build_array(_e || jsonb_build_object('quantity', _take, 'imp', true));
        CONTINUE WHEN _q <= 0;
      END IF;
      _take := least(coalesce((_real->>_k)::numeric, 0), _q);
      IF _take > 0 THEN
        _real := jsonb_set(_real, ARRAY[_k], to_jsonb((_real->>_k)::numeric - _take)); _q := _q - _take;
        _rows := _rows || jsonb_build_array(_e || jsonb_build_object('quantity', _take));
        CONTINUE WHEN _q <= 0;
      END IF;
      _more := _more || jsonb_build_array(_e || jsonb_build_object('quantity', _q));
    END LOOP;
    FOR _e IN SELECT x.e FROM jsonb_array_elements(_more) WITH ORDINALITY AS x(e, o) ORDER BY x.o LOOP
      _q := (_e->>'quantity')::numeric;
      FOR _k IN SELECT h.key FROM jsonb_each_text(_had) h WHERE h.key LIKE (_e->>'pid') || '|%' AND h.value::numeric > 0 ORDER BY 1 LOOP
        EXIT WHEN _q <= 0;
        _take := least((_had->>_k)::numeric, _q);
        _had := jsonb_set(_had, ARRAY[_k], to_jsonb((_had->>_k)::numeric - _take)); _q := _q - _take;
        _rows := _rows || jsonb_build_array(_e || jsonb_build_object('quantity', _take, 'imp', true));
      END LOOP;
      -- 0 이하 수량은 전처럼 표의 규칙이 거절하게 그대로 넘긴다
      IF _q > 0 OR (_e->>'quantity')::numeric <= 0 THEN _rows := _rows || jsonb_build_array(_e || jsonb_build_object('quantity', _q)); END IF;
    END LOOP;
    -- 실제로 나간 한 줄이 쪼개졌으면 도로 합친다 (고치기 전과 줄 수가 같게), 줄 차례는 화면 그대로
    SELECT coalesce(jsonb_agg(z.e ORDER BY z.o, z.imp DESC), '[]'::jsonb) INTO _rows
      FROM (SELECT (x.e->>'o')::int AS o, (x.e->>'imp')::boolean AS imp, (jsonb_agg(x.e))->0 || jsonb_build_object('quantity', sum((x.e->>'quantity')::numeric)) AS e
              FROM jsonb_array_elements(_rows) AS x(e) GROUP BY 1, 2) z;
    IF _edit THEN DELETE FROM public.repair_parts WHERE repair_id = _id; END IF;
    -- 줄을 한 번에 넣어야 재고 기록과 원장 줄이 전과 같은 순서로 생긴다
    INSERT INTO public.repair_parts (repair_id, part_id, quantity, unit_price, branch, notes, is_imported)
    SELECT _id, (x.e->>'pid')::uuid, (x.e->>'quantity')::numeric, coalesce((x.e->>'unit_price')::numeric, 0), coalesce(nullif(x.e->>'branch', ''), '장흥'), NULL, (x.e->>'imp')::boolean
      FROM jsonb_array_elements(_rows) WITH ORDINALITY AS x(e, o) ORDER BY x.o;
    IF NOT _imported THEN
      WITH w AS (SELECT x.e->>'number' AS code, coalesce(nullif(x.e->>'branch', ''), '장흥') AS br, min(x.o) AS o
                   FROM jsonb_array_elements(_rows) WITH ORDINALITY AS x(e, o) WHERE nullif(x.e->>'number', '') IS NOT NULL AND NOT (x.e->>'imp')::boolean GROUP BY 1, 2)
      SELECT coalesce(jsonb_agg(jsonb_build_object('branch', i.branch, 'part_code', i.part_code, 'part_name', i.part_name, 'quantity', i.quantity) ORDER BY w.o)
                        FILTER (WHERE i.quantity < 0), '[]'::jsonb),
             coalesce(jsonb_agg(jsonb_build_object('branch', w.br, 'part_code', w.code) ORDER BY w.o) FILTER (WHERE i.id IS NULL), '[]'::jsonb)
        INTO _neg, _miss FROM w LEFT JOIN public.inventory i ON i.part_code = w.code AND i.branch = w.br;
    END IF;
  END IF;

  -- 거래 원장 줄은 위에서 수리·부품을 넣는 순간 DB가 적었다. 그 자리에서 받은 돈만 입금으로 남긴다.
  SELECT count(*) INTO _posted FROM public.ledger_entries WHERE origin_type = 'repair' AND origin_id = _id;
  IF _paid > 0 AND _posted > 0 THEN
    BEGIN
      PERFORM public.record_sale_payment(jsonb_build_object('origin_type', 'repair', 'origin_id', _id, 'amount', _paid));
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION '받은 돈을 적지 못해서 수리도 저장하지 않았어요: %', SQLERRM;
    END;
  END IF;

  IF _visit IS NOT NULL THEN
    SELECT repair_id, customer_id INTO _v FROM public.onsite_visits WHERE id = _visit;
    IF NOT FOUND THEN _linked := false;
    ELSIF EXISTS (SELECT 1 FROM public.repairs WHERE id = _v.repair_id) THEN
      RAISE EXCEPTION '이 방문은 이미 다른 수리 이력과 이어져 있어요. 같은 수리를 두 번 올리지 않게 막았어요. 고칠 게 있으면 수리이력에서 고쳐 주세요.';
    ELSE
      UPDATE public.onsite_visits SET repair_id = _id, no_repair_reason = NULL,
        customer_id = coalesce(_v.customer_id, (SELECT m.customer_id FROM public.repairs r JOIN public.machines m ON m.id = r.machine_id WHERE r.id = _id),
                               (SELECT c.id FROM public.customers c WHERE c.id = nullif(p->>'visit_customer_id', '')::uuid))
       WHERE id = _visit AND repair_id IS NULL;
      _linked := FOUND;
    END IF;
  END IF;

  RETURN public._save_done(p, jsonb_build_object('id', _id, 'posted', _posted > 0, 'negatives', _neg, 'missing', _miss, 'code_error', _code_error, 'visit_linked', _linked));
END $$;

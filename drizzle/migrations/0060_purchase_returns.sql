-- 매입 반품: 매입 전표에 「반품」 표시. 부품은 재고에서 빼고(재고 조정 기록), 기계·작업기는 재고 기계를 지우고,
-- 미지급에서 빼거나(외상) 돈으로 돌려받는다(현금·계좌이체). 지출 관리에는 마이너스 1줄.

ALTER TABLE public.purchases
  ADD COLUMN IF NOT EXISTS is_return boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS return_of uuid REFERENCES public.purchases(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS purchases_return_of_idx ON public.purchases (return_of) WHERE return_of IS NOT NULL;

CREATE OR REPLACE FUNCTION public.create_purchase_return(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _orig public.purchases;
  _orig_id uuid := nullif(p->>'return_of', '')::uuid;
  _date date := coalesce(nullif(p->>'purchase_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _pay text := coalesce(nullif(p->>'payment_method', ''), '외상');
  _kind text; _vendor_id uuid; _vname text; _biz text; _branch text;
  _receipt_status text;
  _id uuid; _group uuid := gen_random_uuid();
  _item jsonb; _ord bigint; _line int := 0;
  _qty numeric; _price bigint; _amount bigint; _ik text; _code text; _left numeric;
  _inv public.inventory; _m public.machines;
  _total bigint := 0; _by text := public.my_employee_name();
  _first text; _count int;
BEGIN
  IF NOT public.can_manage_purchases() THEN RAISE EXCEPTION '반품을 등록할 권한이 없어요'; END IF;
  IF _pay NOT IN ('외상', '현금', '계좌이체', '카드', '어음', '기타') THEN RAISE EXCEPTION '정산 방법이 잘못됐어요'; END IF;
  IF jsonb_typeof(p->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'items') = 0 THEN RAISE EXCEPTION '반품할 품목을 골라 주세요'; END IF;

  IF _orig_id IS NOT NULL THEN
    SELECT * INTO _orig FROM public.purchases WHERE id = _orig_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '원래 매입을 찾지 못했어요'; END IF;
    IF _orig.is_return THEN RAISE EXCEPTION '반품을 다시 반품할 수는 없어요'; END IF;
    _kind := _orig.kind; _vendor_id := _orig.vendor_id; _vname := _orig.vendor_name; _biz := _orig.business_number;
    SELECT branch, status INTO _branch, _receipt_status FROM public.part_receipts WHERE id = _orig.part_receipt_id;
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

  INSERT INTO public.purchases (purchase_date, vendor_id, vendor_name, business_number, kind, source, doc_number, branch,
    total_amount, payment_method, tax_invoice, photo_paths, expense_group, owns_expenses, memo, is_return, return_of)
  VALUES (_date, _vendor_id, _vname, _biz, _kind, 'manual', nullif(btrim(p->>'doc_number'), ''), _branch,
    _total, _pay, coalesce((p->>'tax_invoice')::boolean, false),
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
        -- 원래 산 수량 − 이미 반품한 수량까지만
        SELECT coalesce(sum(i.quantity) FILTER (WHERE i.purchase_id = _orig_id), 0)
             - coalesce(sum(i.quantity) FILTER (WHERE i.purchase_id <> _orig_id), 0)
          INTO _left
          FROM public.purchase_items i JOIN public.purchases pu ON pu.id = i.purchase_id
         WHERE upper(i.part_code) = _code AND (pu.id = _orig_id OR pu.return_of = _orig_id);
        IF _qty > _left THEN RAISE EXCEPTION '% 반품은 %개까지 할 수 있어요', _code, greatest(_left, 0); END IF;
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

  -- 지출 관리: 마이너스 1줄 (그 달 지출에서 빠진다)
  SELECT name, count(*) OVER () INTO _first, _count FROM public.purchase_items WHERE purchase_id = _id ORDER BY line_no LIMIT 1;
  INSERT INTO public.expenses (expense_date, vendor, business_number, category, description, amount, payment_method, branch, receipt_group, source, notes)
  VALUES (_date, _vname, _biz,
    CASE _kind WHEN 'parts' THEN '부품 매입' WHEN 'machine' THEN '기계 매입' WHEN 'attachment' THEN '작업기 매입' ELSE '기타' END,
    concat_ws(' ', '반품', _first, CASE WHEN _count > 1 THEN '외 ' || (_count - 1) END),
    -_total, _pay, _branch, _group, 'purchase', '매입 반품 (매입 관리)');
  RETURN _id;
END $$;

-- 매입 지우기: 반품은 부품 재고를 다시 넣고 지운다(기계 반품은 되돌리지 못한다). 반품이 붙은 매입은 못 지운다.
CREATE OR REPLACE FUNCTION public.delete_purchase(p_id uuid)
RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _p public.purchases; _it record; _inv public.inventory; _by text := public.my_employee_name();
BEGIN
  IF NOT public.can_manage_purchases() THEN RAISE EXCEPTION '매입을 지울 권한이 없어요'; END IF;
  SELECT * INTO _p FROM public.purchases WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지운 매입이에요'; END IF;

  IF _p.is_return THEN
    IF EXISTS (SELECT 1 FROM public.purchase_items WHERE purchase_id = p_id AND item_kind IN ('기계', '작업기')) THEN
      RAISE EXCEPTION '기계·작업기 반품은 되돌릴 수 없어요. 기계를 다시 매입으로 등록해 주세요';
    END IF;
    FOR _it IN SELECT part_code, name, quantity FROM public.purchase_items WHERE purchase_id = p_id AND item_kind = '부품' LOOP
      SELECT * INTO _inv FROM public.inventory WHERE branch = coalesce(_p.branch, '장흥') AND upper(part_code) = upper(_it.part_code) FOR UPDATE;
      IF FOUND THEN
        UPDATE public.inventory SET quantity = coalesce(quantity, 0) + _it.quantity::int WHERE id = _inv.id;
      ELSE
        INSERT INTO public.inventory (branch, part_code, part_name, quantity, min_stock) VALUES (coalesce(_p.branch, '장흥'), _it.part_code, _it.name, _it.quantity::int, 1)
        RETURNING * INTO _inv;
        _inv.quantity := 0;
      END IF;
      INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason, adjusted_by)
      VALUES (_inv.branch, _inv.part_code, coalesce(_inv.part_name, _it.name), coalesce(_inv.quantity, 0), coalesce(_inv.quantity, 0) + _it.quantity::int, _it.quantity::int,
              '매입 반품 취소 ← ' || _p.vendor_name, _by);
    END LOOP;
  ELSE
    IF EXISTS (SELECT 1 FROM public.purchases WHERE return_of = p_id) THEN
      RAISE EXCEPTION '반품 기록이 붙어 있어 지울 수 없어요. 반품부터 지워 주세요';
    END IF;
    IF _p.part_receipt_id IS NOT NULL AND EXISTS (
         SELECT 1 FROM public.part_receipts r WHERE r.id = _p.part_receipt_id AND r.status IN ('partial', 'done')) THEN
      RAISE EXCEPTION '부품이 이미 입고돼서 지울 수 없어요. 부품 입고에서 먼저 정리해 주세요';
    END IF;
    IF EXISTS (SELECT 1 FROM public.purchase_items i JOIN public.machines m ON m.id = i.machine_id
                WHERE i.purchase_id = p_id AND m.status IS DISTINCT FROM '재고중') THEN
      RAISE EXCEPTION '이 매입으로 들어온 기계 중 이미 판 것이 있어 지울 수 없어요';
    END IF;
    IF _p.part_receipt_id IS NOT NULL THEN DELETE FROM public.part_receipts WHERE id = _p.part_receipt_id; END IF;
    DELETE FROM public.machines m USING public.purchase_items i WHERE i.purchase_id = p_id AND m.id = i.machine_id AND m.status = '재고중';
  END IF;
  IF _p.owns_expenses AND _p.expense_group IS NOT NULL THEN
    DELETE FROM public.expenses WHERE receipt_group::text = _p.expense_group;
  END IF;
  DELETE FROM public.purchases WHERE id = p_id;
  RETURN _p.photo_paths;
END $$;

REVOKE ALL ON FUNCTION public.create_purchase_return(jsonb), public.delete_purchase(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_purchase_return(jsonb), public.delete_purchase(uuid) TO authenticated;

-- 미지급: 외상·어음 매입 − 외상으로 정산한 반품
CREATE OR REPLACE FUNCTION public.vendor_balances()
RETURNS TABLE(vendor_id uuid, purchased bigint, paid bigint, balance bigint, last_purchase date, last_paid date, statement_balance bigint, statement_date date)
LANGUAGE sql STABLE SET search_path TO 'public' AS $function$
  SELECT v.id,
    coalesce(p.amt, 0)::bigint,
    coalesce(pay.amt, 0)::bigint,
    (coalesce(v.opening_balance, 0) + coalesce(p.amt, 0) - coalesce(pay.amt, 0))::bigint,
    p.last_date, pay.last_date, s.statement_balance, s.purchase_date
  FROM public.vendors v
  LEFT JOIN LATERAL (
    SELECT sum(CASE WHEN x.is_return THEN -x.total_amount ELSE x.total_amount END) AS amt,
           max(x.purchase_date) FILTER (WHERE NOT x.is_return) AS last_date
      FROM public.purchases x
     WHERE x.vendor_id = v.id AND x.payment_method IN ('외상', '어음')
       AND (v.opening_date IS NULL OR x.purchase_date > v.opening_date)) p ON true
  LEFT JOIN LATERAL (
    SELECT sum(x.amount) AS amt, max(x.paid_date) AS last_date FROM public.vendor_payments x
     WHERE x.vendor_id = v.id AND (v.opening_date IS NULL OR x.paid_date > v.opening_date)) pay ON true
  LEFT JOIN LATERAL (
    SELECT x.statement_balance, x.purchase_date FROM public.purchases x
     WHERE x.vendor_id = v.id AND x.statement_balance IS NOT NULL ORDER BY x.purchase_date DESC, x.created_at DESC LIMIT 1) s ON true
$function$;

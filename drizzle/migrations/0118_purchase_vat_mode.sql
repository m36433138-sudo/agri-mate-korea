-- 0118 매입 부가세 구분 + 홈택스 매입 계산서 ↔ 업체관리
-- 1) purchases.vat_mode: 단가를 어떻게 적었는지 (포함 / 별도 / 면세 / 영세). 비어 있으면 예전 매입 = 「포함」으로 본다.
--    매입 줄(purchase_items)·입고 대기 줄은 예전처럼 늘 부가세 포함 금액으로 남는다 (별도면 단가 × 1.1).
--    set_purchase_vat_mode 로 저장한 매입의 구분을 고치면 줄·합계·입고 대기·지출·재고 매입가가 같이 바뀐다.
-- 2) create_purchase 가 vat_mode 를 받는다. accounting_export 매입 줄에 vat_mode 를 실어 더존 유형(영세 52)을 가른다.
-- 3) sync_tax_vendors: 홈택스 매입 계산서의 공급자를 업체관리(vendors)에 맞춘다 — 번호 없는 같은 이름 업체엔 번호를 채우고,
--    없으면 새로 등록한다. 그 뒤 번호가 하나뿐인 업체로 매입 계산서의 vendor_id 를 잇는다.
--    업체관리에서 사업자번호를 적거나 고쳐도(vendors_link_tax_invoices) 같은 번호의 매입 계산서가 이어진다.
--    사업자 관리(companies)는 우리 사업장만이다. 상대 업체를 거기에 넣지 않는다.

ALTER TABLE public.purchases ADD COLUMN IF NOT EXISTS vat_mode text;
ALTER TABLE public.purchases DROP CONSTRAINT IF EXISTS purchases_vat_mode_check;
ALTER TABLE public.purchases ADD CONSTRAINT purchases_vat_mode_check CHECK (vat_mode IS NULL OR vat_mode IN ('포함', '별도', '면세', '영세'));

CREATE OR REPLACE FUNCTION public.create_purchase(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _kind text := coalesce(nullif(p->>'kind', ''), 'other');
  _source text := coalesce(nullif(p->>'source', ''), 'manual');
  _date date := coalesce(nullif(p->>'purchase_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _vendor_id uuid := nullif(p->>'vendor_id', '')::uuid;
  _vname text := nullif(btrim(p->>'vendor_name'), '');
  _biz text := nullif(btrim(p->>'business_number'), '');
  _bizd text := nullif(regexp_replace(coalesce(p->>'business_number', ''), '\D', '', 'g'), '');
  _pay text := coalesce(nullif(p->>'payment_method', ''), '외상');
  _branch text := nullif(p->>'branch', '');
  _doc text := nullif(btrim(p->>'doc_number'), '');
  _given_group text := nullif(p->>'expense_group', '');
  _group uuid;
  _own_exp boolean;
  _receive boolean := coalesce((p->>'receive')::boolean, true);
  _id uuid;
  _total bigint;
  _sum bigint := 0;
  _parts_total bigint := 0;
  _item jsonb; _ord bigint; _line int := 0;
  _qty numeric; _price bigint; _amount bigint; _ik text; _n int; _i int;
  _serial text; _mid uuid; _receipt uuid; _model text;
  _parts jsonb := '[]'::jsonb;
  _first text; _count int;
  _vat_mode text := nullif(p->>'vat_mode', '');
BEGIN
  IF NOT public.can_manage_purchases() THEN RAISE EXCEPTION '매입을 등록할 권한이 없어요'; END IF;
  IF _kind NOT IN ('parts', 'machine', 'attachment', 'other') THEN RAISE EXCEPTION '매입 종류가 잘못됐어요'; END IF;
  IF _source NOT IN ('manual', 'yanmar', 'statement') THEN RAISE EXCEPTION '매입 출처가 잘못됐어요'; END IF;
  IF _pay NOT IN ('외상', '현금', '계좌이체', '카드', '어음', '기타') THEN RAISE EXCEPTION '결제 방법이 잘못됐어요'; END IF;
  IF _vat_mode IS NOT NULL AND _vat_mode NOT IN ('포함', '별도', '면세', '영세') THEN RAISE EXCEPTION '부가세 구분이 잘못됐어요'; END IF;
  IF jsonb_typeof(p->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'items') = 0 THEN RAISE EXCEPTION '품목을 한 줄 이상 넣어 주세요'; END IF;

  -- 거래처: 고른 것 → (얀마 명세서면 얀마) → 사업자번호 → 이름, 없으면 새로
  IF _vendor_id IS NULL THEN
    IF _source = 'yanmar' THEN SELECT id INTO _vendor_id FROM public.vendors WHERE name ILIKE '%얀마%' ORDER BY created_at LIMIT 1; END IF;
    IF _vendor_id IS NULL AND _bizd IS NOT NULL THEN
      SELECT id INTO _vendor_id FROM public.vendors WHERE regexp_replace(coalesce(business_number, ''), '\D', '', 'g') = _bizd ORDER BY created_at LIMIT 1;
    END IF;
    IF _vendor_id IS NULL AND _vname IS NOT NULL THEN
      SELECT id INTO _vendor_id FROM public.vendors WHERE lower(btrim(name)) = lower(_vname) ORDER BY created_at LIMIT 1;
    END IF;
    IF _vendor_id IS NULL THEN
      IF _vname IS NULL THEN RAISE EXCEPTION '거래처를 골라 주세요'; END IF;
      INSERT INTO public.vendors (name, business_number, notes) VALUES (_vname, _biz, '매입 등록으로 자동 등록') RETURNING id INTO _vendor_id;
    END IF;
  END IF;
  SELECT name, coalesce(_biz, business_number) INTO _vname, _biz FROM public.vendors WHERE id = _vendor_id;
  IF NOT FOUND THEN RAISE EXCEPTION '거래처를 찾지 못했어요'; END IF;

  SELECT coalesce(sum(round(coalesce(nullif(e->>'amount', '')::numeric,
                     coalesce(nullif(e->>'quantity', '')::numeric, 1) * coalesce(nullif(e->>'unit_price', '')::numeric, 0)))), 0)
    INTO _sum FROM jsonb_array_elements(p->'items') e;
  _total := coalesce(nullif(p->>'total_amount', '')::numeric, _sum)::bigint;
  IF _total < 0 THEN RAISE EXCEPTION '금액이 잘못됐어요'; END IF;
  _group := coalesce(_given_group::uuid, gen_random_uuid());
  _own_exp := _given_group IS NULL AND coalesce((p->>'make_expenses')::boolean, true);

  INSERT INTO public.purchases (purchase_date, vendor_id, vendor_name, business_number, kind, source, doc_number, branch,
    supply_amount, vat_amount, total_amount, payment_method, card_id, due_date, tax_invoice, statement_balance,
    file_path, photo_paths, expense_group, owns_expenses, memo, vat_mode)
  VALUES (_date, _vendor_id, _vname, _biz, _kind, _source, _doc, _branch,
    nullif(p->>'supply_amount', '')::numeric::bigint, nullif(p->>'vat_amount', '')::numeric::bigint, _total, _pay,
    nullif(p->>'card_id', '')::uuid, CASE WHEN _pay IN ('외상', '어음') THEN nullif(p->>'due_date', '')::date END,
    coalesce((p->>'tax_invoice')::boolean, false), nullif(p->>'statement_balance', '')::numeric::bigint,
    nullif(p->>'file_path', ''), coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(p->'photo_paths', '[]'::jsonb))), '{}'),
    _group::text, _own_exp, nullif(p->>'memo', ''), _vat_mode)
  RETURNING id INTO _id;

  FOR _item, _ord IN SELECT e, o FROM jsonb_array_elements(p->'items') WITH ORDINALITY AS x(e, o) LOOP
    _ik := coalesce(nullif(_item->>'item_kind', ''),
      CASE _kind WHEN 'parts' THEN '부품' WHEN 'machine' THEN '기계' WHEN 'attachment' THEN '작업기' ELSE '기타' END);
    IF _ik NOT IN ('부품', '기계', '작업기', '기타') THEN RAISE EXCEPTION '%번째 줄 종류가 잘못됐어요', _ord; END IF;
    _qty := coalesce(nullif(_item->>'quantity', '')::numeric, 1);
    IF _qty <= 0 THEN RAISE EXCEPTION '%번째 줄 수량이 0이에요', _ord; END IF;
    _price := round(coalesce(nullif(_item->>'unit_price', '')::numeric, 0));
    _amount := round(coalesce(nullif(_item->>'amount', '')::numeric, _qty * _price));

    IF _ik IN ('기계', '작업기') THEN
      -- 한 대씩 기계관리에 「재고중」으로 (제조번호가 없으면 미확인-, 얀마 기계는 꼭 적어야 한다)
      _n := _qty::int;
      IF _n <> _qty OR _n > 50 THEN RAISE EXCEPTION '%번째 줄 대수는 1~50 사이 정수로 적어 주세요', _ord; END IF;
      _model := upper(btrim(coalesce(nullif(_item->>'model', ''), _item->>'name', '')));
      IF _model = '' THEN RAISE EXCEPTION '%번째 줄 모델명을 적어 주세요', _ord; END IF;
      FOR _i IN 1.._n LOOP
        _serial := nullif(btrim(coalesce(_item->'serials'->>(_i - 1), '')), '');
        IF _serial IS NULL THEN
          IF _ik = '기계' AND coalesce(_item->>'manufacturer', '') = '얀마' THEN RAISE EXCEPTION '얀마 기계는 제조번호를 적어야 해요 (%)', _model; END IF;
          _serial := '미확인-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8);
        END IF;
        BEGIN
          INSERT INTO public.machines (model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price, notes, catalog_id)
          VALUES (_model, _serial, nullif(_item->>'manufacturer', ''), coalesce(nullif(_item->>'classification', ''), '기타'),
                  coalesce(nullif(_item->>'machine_type', ''), '새기계'), '재고중', _date, round(_amount::numeric / _n),
                  concat_ws(' · ', '매입 ' || _vname, _doc), nullif(_item->>'catalog_id', '')::uuid)
          RETURNING id INTO _mid;
        EXCEPTION WHEN unique_violation THEN
          RAISE EXCEPTION '제조번호 %는 이미 등록된 기계예요', _serial;
        END;
        _line := _line + 1;
        INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, name, spec, quantity, unit_price, amount, machine_id, catalog_id, expense_category)
        VALUES (_id, _line, _ik, _model, nullif(_item->>'spec', ''), 1, round(_amount::numeric / _n), round(_amount::numeric / _n), _mid,
                nullif(_item->>'catalog_id', '')::uuid, nullif(_item->>'expense_category', ''));
      END LOOP;
    ELSE
      _line := _line + 1;
      INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, part_code, alt_part_code, name, spec, quantity, unit_price, amount, expense_category)
      VALUES (_id, _line, _ik, nullif(upper(btrim(_item->>'part_code')), ''), nullif(btrim(_item->>'alt_part_code'), ''),
              coalesce(btrim(_item->>'name'), ''), nullif(_item->>'spec', ''), _qty, _price, _amount, nullif(_item->>'expense_category', ''));
      IF _ik = '부품' AND _receive THEN
        IF nullif(btrim(_item->>'part_code'), '') IS NULL THEN RAISE EXCEPTION '%번째 부품 줄에 부품번호가 없어요', _ord; END IF;
        IF round(_qty) <> _qty THEN RAISE EXCEPTION '%번째 부품 줄 수량은 정수로 적어 주세요', _ord; END IF;
        _parts := _parts || jsonb_build_array(jsonb_build_object(
          'line_no', _line, 'part_code', upper(btrim(_item->>'part_code')), 'alt_part_code', nullif(btrim(_item->>'alt_part_code'), ''),
          'part_name', coalesce(nullif(btrim(_item->>'name'), ''), upper(btrim(_item->>'part_code'))), 'quantity', _qty::int,
          'unit_price', _price, 'amount', _amount, 'location', nullif(btrim(_item->>'location'), '')));
        _parts_total := _parts_total + _amount;
      END IF;
    END IF;
  END LOOP;

  -- 부품은 「입고 대기」로 (재고는 부품창고에서 입고 완료할 때 늘어난다)
  IF jsonb_array_length(_parts) > 0 THEN
    PERFORM set_config('app.purchase_link', 'on', true);
    BEGIN
      INSERT INTO public.part_receipts (source, vendor_id, vendor_name, business_number, doc_number, doc_date, branch, status,
        supply_amount, vat_amount, total_amount, expense_group, file_path, notes, created_by, statement_balance, payment_status, photo_paths)
      VALUES (CASE WHEN _source = 'yanmar' THEN 'yanmar' ELSE 'general' END, _vendor_id, _vname, _biz, _doc, _date, coalesce(_branch, '장흥'), 'pending',
        CASE WHEN _kind = 'parts' THEN nullif(p->>'supply_amount', '')::numeric::bigint END,
        CASE WHEN _kind = 'parts' THEN nullif(p->>'vat_amount', '')::numeric::bigint END,
        CASE WHEN _kind = 'parts' THEN _total ELSE _parts_total END,
        _group::text, nullif(p->>'file_path', ''), nullif(p->>'memo', ''), auth.uid(), nullif(p->>'statement_balance', '')::numeric::bigint,
        CASE WHEN _pay = '외상' THEN '외상' ELSE '결제완료' END,
        coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(p->'photo_paths', '[]'::jsonb))), '{}'))
      RETURNING id INTO _receipt;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION '이미 올린 명세서예요 (%). 매입 내역이나 부품 입고에서 확인해 주세요', _doc;
    END;
    PERFORM set_config('app.purchase_link', 'off', true);
    INSERT INTO public.part_receipt_items (receipt_id, line_no, part_code, alt_part_code, part_name, quantity, unit_price, amount, location)
    SELECT _receipt, (e->>'line_no')::int, e->>'part_code', e->>'alt_part_code', e->>'part_name', (e->>'quantity')::int,
           (e->>'unit_price')::bigint, (e->>'amount')::bigint, e->>'location'
      FROM jsonb_array_elements(_parts) e;
    UPDATE public.purchases SET part_receipt_id = _receipt WHERE id = _id;
  END IF;

  -- 지출 관리에 1줄 (이미 지출로 올린 명세서면 그 줄을 그대로 쓴다)
  IF _own_exp THEN
    SELECT name, count(*) OVER () INTO _first, _count FROM public.purchase_items WHERE purchase_id = _id ORDER BY line_no LIMIT 1;
    INSERT INTO public.expenses (expense_date, vendor, business_number, category, description, amount, vat, payment_method, branch,
      receipt_path, receipt_group, source, card_id, used_by, notes)
    VALUES (_date, _vname, _biz,
      CASE _kind WHEN 'parts' THEN '부품 매입' WHEN 'machine' THEN '기계 매입' WHEN 'attachment' THEN '작업기 매입'
        ELSE coalesce((SELECT expense_category FROM public.purchase_items WHERE purchase_id = _id AND expense_category IS NOT NULL ORDER BY line_no LIMIT 1), '기타') END,
      concat_ws(' ', CASE WHEN _kind = 'parts' THEN _vname || ' 부품 매입' ELSE _first END, _doc,
        CASE WHEN _count > 1 THEN '(' || _count || (CASE WHEN _kind = 'parts' THEN '품목)' ELSE '줄)' END) END),
      _total, nullif(p->>'vat_amount', '')::numeric, _pay, _branch, nullif(p->>'file_path', ''), _group,
      CASE WHEN _source = 'yanmar' THEN 'yanmar' ELSE 'purchase' END, nullif(p->>'card_id', '')::uuid, nullif(p->>'used_by', ''),
      '매입 관리에서 등록');
  END IF;
  RETURN _id;
END $$;
-- 저장한 매입의 부가세 구분 고치기. 적은 단가(별도면 저장 단가 ÷ 1.1)를 그대로 두고 새 구분으로 다시 계산한다
CREATE OR REPLACE FUNCTION public.set_purchase_vat_mode(p_id uuid, p_mode text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _p public.purchases; _old text; _fo numeric; _fn numeric; _it record;
  _eu bigint; _ea bigint; _nu bigint; _na bigint; _parts bigint := 0;
  _base bigint; _supply bigint; _vat bigint; _total bigint;
  _en int; _esum bigint; _e record; _left bigint; _k int := 0; _amt bigint; _exp boolean := false;
BEGIN
  IF NOT public.can_manage_purchases() THEN RAISE EXCEPTION '매입을 고칠 권한이 없어요'; END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('포함', '별도', '면세', '영세') THEN RAISE EXCEPTION '부가세 구분을 골라 주세요'; END IF;
  SELECT * INTO _p FROM public.purchases WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '매입을 찾지 못했어요'; END IF;
  IF _p.is_return THEN RAISE EXCEPTION '반품 전표는 부가세 구분을 바꿀 수 없어요. 원래 매입을 고친 뒤 반품을 다시 해 주세요'; END IF;
  IF EXISTS (SELECT 1 FROM public.purchases r WHERE r.return_of = p_id) THEN
    RAISE EXCEPTION '반품한 적이 있는 매입이라 부가세 구분을 바꿀 수 없어요. 반품을 먼저 지워 주세요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.yanmar_settlement_units u JOIN public.purchase_items i ON i.id = u.purchase_item_id WHERE i.purchase_id = p_id) THEN
    RAISE EXCEPTION '얀마 정산서와 이어진 매입이에요. 정산서에서 고쳐 주세요';
  END IF;
  _old := coalesce(_p.vat_mode, '포함');
  IF _old = p_mode THEN RAISE EXCEPTION '이미 「부가세 %」로 적혀 있어요', p_mode; END IF;
  _fo := CASE WHEN _old = '별도' THEN 1.1 ELSE 1 END;
  _fn := CASE WHEN p_mode = '별도' THEN 1.1 ELSE 1 END;

  FOR _it IN SELECT * FROM public.purchase_items WHERE purchase_id = p_id ORDER BY line_no FOR UPDATE LOOP
    _eu := round(_it.unit_price / _fo);
    _ea := round(_it.amount / _fo);
    _nu := round(_eu * _fn);
    _na := CASE WHEN _fn = 1 THEN _ea ELSE round(_it.quantity * _nu) END;
    UPDATE public.purchase_items SET unit_price = _nu, amount = _na WHERE id = _it.id;
    -- 이 매입으로 들어온 기계: 매입가를 누가 고치지 않았을 때만 따라간다
    IF _it.machine_id IS NOT NULL THEN
      UPDATE public.machines SET purchase_price = _na WHERE id = _it.machine_id AND purchase_price = _it.amount;
    END IF;
    IF _p.part_receipt_id IS NOT NULL AND _it.item_kind = '부품' THEN
      UPDATE public.part_receipt_items SET unit_price = _nu, amount = _na
       WHERE receipt_id = _p.part_receipt_id AND line_no = _it.line_no AND unit_price = _it.unit_price;
      IF FOUND THEN _parts := _parts + _na; END IF;
      -- 이미 입고한 줄: 재고 매입가가 아직 그 단가면 같이 고친다
      UPDATE public.inventory inv SET purchase_price = _nu
        FROM public.part_receipt_items ri JOIN public.part_receipts r ON r.id = ri.receipt_id
       WHERE ri.receipt_id = _p.part_receipt_id AND ri.line_no = _it.line_no AND ri.status = 'received'
         AND inv.branch = r.branch AND inv.part_code = ri.part_code AND inv.purchase_price = _it.unit_price;
    END IF;
  END LOOP;

  -- 합계는 화면에서 보던 매입 합계에서 다시 계산한다 (별도였으면 공급가액이 적은 금액)
  _base := CASE WHEN _old = '별도' THEN coalesce(_p.supply_amount, round(_p.total_amount / 1.1)) ELSE _p.total_amount END;
  IF p_mode = '별도' THEN _supply := _base; _vat := round(_base * 0.1); _total := _base + _vat;
  ELSIF p_mode = '포함' THEN _total := _base; _supply := round(_base / 1.1); _vat := _total - _supply;
  ELSE _total := _base; _supply := _base; _vat := 0; END IF;

  UPDATE public.purchases SET vat_mode = p_mode, supply_amount = _supply, vat_amount = _vat, total_amount = _total, updated_at = now()
   WHERE id = p_id;

  IF _p.part_receipt_id IS NOT NULL THEN
    UPDATE public.part_receipts SET
        supply_amount = CASE WHEN _p.kind = 'parts' THEN _supply ELSE supply_amount END,
        vat_amount = CASE WHEN _p.kind = 'parts' THEN _vat ELSE vat_amount END,
        total_amount = CASE WHEN _p.kind = 'parts' THEN _total WHEN _parts > 0 THEN _parts ELSE total_amount END
     WHERE id = _p.part_receipt_id;
  END IF;

  -- 지출 관리 줄: 이 매입 금액 그대로 잡힌 영수증일 때만 같이 바꾼다 (여러 줄이면 나눠서)
  IF _p.expense_group IS NOT NULL THEN
    SELECT count(*), coalesce(sum(amount), 0) INTO _en, _esum FROM public.expenses WHERE receipt_group::text = _p.expense_group;
    IF _en > 0 AND _esum = _p.total_amount AND _esum <> 0 THEN
      _left := _total;
      FOR _e IN SELECT id, amount, quantity, unit_price FROM public.expenses WHERE receipt_group::text = _p.expense_group ORDER BY amount, id LOOP
        _k := _k + 1;
        _amt := CASE WHEN _k = _en THEN _left ELSE round(_e.amount * _total::numeric / _esum) END;
        _left := _left - _amt;
        UPDATE public.expenses SET amount = _amt,
            vat = CASE WHEN p_mode IN ('면세', '영세') THEN 0 WHEN _en = 1 THEN _vat ELSE _amt - round(_amt / 1.1) END,
            unit_price = CASE WHEN coalesce(_e.quantity, 0) > 0 AND _e.unit_price IS NOT NULL AND round(_e.quantity * _e.unit_price) = _e.amount
                              THEN round(_amt / _e.quantity) ELSE unit_price END
         WHERE id = _e.id;
      END LOOP;
      _exp := true;
    END IF;
  END IF;

  RETURN jsonb_build_object('mode', p_mode, 'old_mode', _old, 'supply', _supply, 'vat', _vat, 'total', _total, 'old_total', _p.total_amount,
    'expenses', CASE WHEN _exp THEN _en ELSE 0 END);
END $$;
REVOKE ALL ON FUNCTION public.set_purchase_vat_mode(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_purchase_vat_mode(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.accounting_export(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date := public.ledger_switch_date();
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 1년 넘게는 볼 수 없어요'; END IF;
  RETURN jsonb_build_object(
    'switch_date', _s,
    'sales', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.customer, x.origin_id) FROM (
        SELECT l.entry_date d,
               CASE WHEN l.book = 'app' THEN 'app' ELSE 'mj' END src,
               l.origin_type, l.origin_id, l.customer_id,
               coalesce(c.name, '(고객 없음)') customer, c.business_number bizno,
               CASE WHEN l.origin_type = 'machine' THEN 'machine'
                    WHEN coalesce(l.item_name, '') ~ '^(공임|출장)' THEN 'labor'
                    ELSE 'goods' END cls,
               coalesce(l.tax_type, CASE WHEN coalesce(l.vat_amount, 0) <> 0 THEN '과세' ELSE '영세' END) tax_type,
               (coalesce(l.item_name, '') LIKE '환불 지급%') refund,
               CASE WHEN coalesce(l.item_name, '') LIKE '환불 지급%'
                    THEN substring(l.item_name FROM '환불 지급\(([^)]*)\)') END refund_method,
               count(*)::int n,
               sum(coalesce(l.supply_amount, l.total_amount))::bigint supply,
               sum(coalesce(l.vat_amount, 0))::bigint vat,
               sum(l.total_amount)::bigint total,
               left(string_agg(DISTINCT regexp_replace(coalesce(l.item_name, ''), '\s+', ' ', 'g'), ', '), 120) items
          FROM public.ledger_entries l
          LEFT JOIN public.customers c ON c.id = l.customer_id
         WHERE l.kind = 'sale' AND coalesce(l.total_amount, 0) <> 0 AND l.entry_date BETWEEN p_from AND p_to
           AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
         GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, sign(l.total_amount)) x), '[]'::jsonb),
    'receipts', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.customer) FROM (
        SELECT l.entry_date d,
               CASE WHEN l.book = 'app' THEN 'app' ELSE 'mj' END src,
               l.kind, l.origin_type, l.customer_id,
               coalesce(c.name, '(고객 없음)') customer, c.business_number bizno,
               coalesce(fp.method,
                        CASE WHEN l.origin_type = 'machine' THEN '대물'
                             ELSE substring(coalesce(l.item_name, '') FROM '^입금\(([^)]*)\)') END) method,
               fp.bank_account,
               CASE WHEN l.kind = 'discount' THEN coalesce(l.discount_amount, 0) ELSE coalesce(l.paid_amount, 0) END::bigint amount,
               regexp_replace(coalesce(l.item_name, ''), '\s+', ' ', 'g') item
          FROM public.ledger_entries l
          LEFT JOIN public.customers c ON c.id = l.customer_id
          LEFT JOIN public.finance_payments fp ON l.origin_type = 'payment' AND fp.id = l.origin_id
         WHERE l.kind IN ('payment', 'discount') AND l.entry_date BETWEEN p_from AND p_to
           AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
           AND (CASE WHEN l.kind = 'discount' THEN coalesce(l.discount_amount, 0) ELSE coalesce(l.paid_amount, 0) END) <> 0) x), '[]'::jsonb),
    'purchases', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.vendor) FROM (
        SELECT p.id, p.purchase_date d, coalesce(v.name, p.vendor_name, '(거래처 없음)') vendor,
               coalesce(p.business_number, v.business_number) bizno, p.kind,
               coalesce(p.supply_amount, coalesce(p.total_amount, 0) - coalesce(p.vat_amount, 0))::bigint supply,
               coalesce(p.vat_amount, 0)::bigint vat, coalesce(p.total_amount, 0)::bigint total,
               (p.vat_amount IS NULL) no_vat, p.vat_mode,
               p.payment_method method, coalesce(p.tax_invoice, false) tax_invoice, coalesce(p.is_return, false) is_return,
               cc.name card, p.doc_number, p.branch,
               (SELECT left(string_agg(i.name, ', ' ORDER BY i.line_no), 120) FROM public.purchase_items i WHERE i.purchase_id = p.id) items
          FROM public.purchases p
          LEFT JOIN public.vendors v ON v.id = p.vendor_id
          LEFT JOIN public.company_cards cc ON cc.id = p.card_id
         WHERE p.purchase_date BETWEEN p_from AND p_to) x), '[]'::jsonb),
    'vendor_payments', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.vendor) FROM (
        SELECT vp.id, vp.paid_date d, coalesce(v.name, '(거래처 없음)') vendor, v.business_number bizno,
               vp.amount::bigint amount, vp.method, vp.bank_account, vp.notes
          FROM public.vendor_payments vp
          LEFT JOIN public.vendors v ON v.id = vp.vendor_id
         WHERE vp.paid_date BETWEEN p_from AND p_to) x), '[]'::jsonb),
    'expenses', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.d, x.vendor) FROM (
        SELECT e.id, e.expense_date d, coalesce(nullif(btrim(e.vendor), ''), '(거래처 없음)') vendor, e.business_number bizno,
               e.category, e.description, round(coalesce(e.amount, 0))::bigint amount, round(coalesce(e.vat, 0))::bigint vat,
               e.payment_method method, cc.name card, e.branch
          FROM public.expenses e
          LEFT JOIN public.company_cards cc ON cc.id = e.card_id
         WHERE e.expense_date BETWEEN p_from AND p_to
           AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group IS NOT NULL AND p.expense_group = e.receipt_group::text)) x), '[]'::jsonb),
    'stock_machines', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.machine_type, x.kind) FROM (
        SELECT m.machine_type, m.kind, count(*)::int n,
               count(*) FILTER (WHERE coalesce(m.purchase_price, 0) > 0)::int priced,
               coalesce(sum(m.purchase_price) FILTER (WHERE coalesce(m.purchase_price, 0) > 0), 0)::bigint amount
          FROM public.machines m
         WHERE m.machine_type NOT IN ('타사기계', '타사구매')
           AND m.entry_date <= p_to
           AND (m.status = '재고중' OR (m.status = '판매완료' AND m.sale_date > p_to))
         GROUP BY 1, 2) x), '[]'::jsonb)
  );
END $$;
REVOKE ALL ON FUNCTION public.accounting_export(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accounting_export(date, date) TO authenticated;

-- ── 홈택스 매입 계산서 ↔ 업체관리 ─────────────────────────────
CREATE OR REPLACE FUNCTION public._vendor_biz_fmt(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN p ~ '^[0-9]{10}$' THEN substr(p, 1, 3) || '-' || substr(p, 4, 2) || '-' || substr(p, 6) END
$$;

-- 번호가 하나뿐인 업체로 매입 계산서를 잇는다 (이미 이어진 것은 그대로)
CREATE OR REPLACE FUNCTION public._link_tax_invoice_vendors(p_no text DEFAULT NULL)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n int;
BEGIN
  WITH u AS (
    SELECT public._tax_biz_digits(business_number) AS no, (array_agg(id))[1] AS id FROM public.vendors
     WHERE public._tax_biz_digits(business_number) IS NOT NULL AND (p_no IS NULL OR public._tax_biz_digits(business_number) = p_no)
     GROUP BY 1 HAVING count(*) = 1)
  UPDATE public.tax_invoices t SET vendor_id = u.id FROM u
   WHERE t.direction = 'purchase' AND t.vendor_id IS NULL AND t.counterparty_id_type = 'biz_no' AND t.counterparty_biz_no = u.no;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public._link_tax_invoice_vendors(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.vendors_link_tax_invoices()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _no text := public._tax_biz_digits(NEW.business_number);
BEGIN
  IF _no IS NOT NULL AND (TG_OP = 'INSERT' OR _no IS DISTINCT FROM public._tax_biz_digits(OLD.business_number)) THEN
    PERFORM public._link_tax_invoice_vendors(_no);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.vendors_link_tax_invoices() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_vendors_link_tax_invoices ON public.vendors;
CREATE TRIGGER trg_vendors_link_tax_invoices AFTER INSERT OR UPDATE OF business_number ON public.vendors
  FOR EACH ROW EXECUTE FUNCTION public.vendors_link_tax_invoices();

-- 올리기 전에 고른 대로 업체관리를 맞춘다: vendor_id 가 있으면 그 업체에 번호를 채우고, 없으면 새 업체로 등록
CREATE OR REPLACE FUNCTION public.sync_tax_vendors(p_rows jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r jsonb; _at int := 0; _no text; _name text; _ceo text; _vid uuid; _v public.vendors; _cur text;
  _filled int := 0; _created int := 0; _skipped int := 0; _before int;
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '세금계산서를 다룰 권한이 없어요'; END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION '맞출 업체가 없어요'; END IF;
  IF jsonb_array_length(p_rows) > 500 THEN RAISE EXCEPTION '한 번에 500곳까지 맞출 수 있어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('sync_tax_vendors'));
  -- 업체에 번호가 생기면 트리거가 바로 잇기 때문에, 이은 건수는 앞뒤로 세어 본다
  SELECT count(*) INTO _before FROM public.tax_invoices WHERE direction = 'purchase' AND vendor_id IS NOT NULL;
  FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    _at := _at + 1;
    _no := public._tax_biz_digits(r->>'biz_no');
    IF _no IS NULL THEN RAISE EXCEPTION '%번째 업체의 사업자번호가 10자리가 아니에요', _at; END IF;
    _name := public._tax_text(r->>'name', 100);
    _ceo := public._tax_text(r->>'ceo', 50);
    -- 우리 사업장(사업자 관리)은 거래처로 만들지 않는다. 이미 있는 번호도 건너뛴다
    IF EXISTS (SELECT 1 FROM public.companies WHERE public._tax_biz_digits(business_number) = _no)
       OR EXISTS (SELECT 1 FROM public.vendors WHERE public._tax_biz_digits(business_number) = _no) THEN _skipped := _skipped + 1; CONTINUE; END IF;
    _vid := nullif(r->>'vendor_id', '')::uuid;
    IF _vid IS NOT NULL THEN
      SELECT * INTO _v FROM public.vendors WHERE id = _vid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '%번째 업체를 업체관리에서 찾지 못했어요', _at; END IF;
      _cur := public._tax_biz_digits(_v.business_number);
      IF _cur IS NOT NULL AND _cur <> _no THEN RAISE EXCEPTION '「%」에는 이미 다른 사업자번호가 적혀 있어요. 업체관리에서 확인해 주세요', _v.name; END IF;
      UPDATE public.vendors SET business_number = public._vendor_biz_fmt(_no), representative = coalesce(nullif(btrim(representative), ''), _ceo)
       WHERE id = _vid;
      _filled := _filled + 1;
    ELSE
      IF _name IS NULL THEN RAISE EXCEPTION '%번째 업체의 상호가 없어요', _at; END IF;
      INSERT INTO public.vendors (name, business_number, representative, notes)
      VALUES (_name, public._vendor_biz_fmt(_no), _ceo, '홈택스 매입 계산서로 등록');
      _created := _created + 1;
    END IF;
  END LOOP;
  PERFORM public._link_tax_invoice_vendors(NULL);
  RETURN jsonb_build_object('filled', _filled, 'created', _created, 'skipped', _skipped,
    'linked', (SELECT count(*) FROM public.tax_invoices WHERE direction = 'purchase' AND vendor_id IS NOT NULL) - _before);
END $$;
REVOKE ALL ON FUNCTION public.sync_tax_vendors(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_tax_vendors(jsonb) TO authenticated;

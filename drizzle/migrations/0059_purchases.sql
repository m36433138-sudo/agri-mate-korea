-- 매입관리: 매입 전표 하나로 부품 입고 대기·기계(작업기) 재고·지출·거래처 미지급을 함께 맞춘다

-- 권한: 매입·미지급 조회 / 매입 등록·출금 처리 (관리자는 항상)
CREATE OR REPLACE FUNCTION public.can_view_purchases()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_permission(auth.uid(), 'view_purchases') OR public.has_permission(auth.uid(), 'manage_purchases'))
$$;
CREATE OR REPLACE FUNCTION public.can_manage_purchases()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'manage_purchases'))
$$;

CREATE TABLE IF NOT EXISTS public.purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_date date NOT NULL,
  vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL,
  vendor_name text NOT NULL,
  business_number text,
  kind text NOT NULL CHECK (kind IN ('parts', 'machine', 'attachment', 'other')),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'yanmar', 'statement', 'legacy')),
  doc_number text,
  branch text CHECK (branch IN ('장흥', '강진')),
  supply_amount bigint,
  vat_amount bigint,
  total_amount bigint NOT NULL CHECK (total_amount >= 0),
  payment_method text NOT NULL DEFAULT '외상' CHECK (payment_method IN ('외상', '현금', '계좌이체', '카드', '어음', '기타')),
  card_id uuid REFERENCES public.company_cards(id) ON DELETE SET NULL,
  due_date date,
  tax_invoice boolean NOT NULL DEFAULT false,
  statement_balance bigint,
  file_path text,
  photo_paths text[] NOT NULL DEFAULT '{}',
  part_receipt_id uuid REFERENCES public.part_receipts(id) ON DELETE SET NULL,
  expense_group text,
  owns_expenses boolean NOT NULL DEFAULT true,
  memo text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS purchases_date_idx ON public.purchases (purchase_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS purchases_vendor_idx ON public.purchases (vendor_id, purchase_date);
CREATE UNIQUE INDEX IF NOT EXISTS purchases_receipt_uniq ON public.purchases (part_receipt_id) WHERE part_receipt_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.purchase_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES public.purchases(id) ON DELETE CASCADE,
  line_no integer NOT NULL DEFAULT 1,
  item_kind text NOT NULL DEFAULT '부품' CHECK (item_kind IN ('부품', '기계', '작업기', '기타')),
  part_code text,
  alt_part_code text,
  name text NOT NULL DEFAULT '',
  spec text,
  quantity numeric NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit_price bigint NOT NULL DEFAULT 0,
  amount bigint NOT NULL DEFAULT 0,
  machine_id uuid REFERENCES public.machines(id) ON DELETE SET NULL,
  catalog_id uuid REFERENCES public.attachment_catalog(id) ON DELETE SET NULL,
  expense_category text
);
CREATE INDEX IF NOT EXISTS purchase_items_purchase_idx ON public.purchase_items (purchase_id, line_no);
CREATE INDEX IF NOT EXISTS purchase_items_machine_idx ON public.purchase_items (machine_id) WHERE machine_id IS NOT NULL;

ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.purchases, public.purchase_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.purchases, public.purchase_items TO authenticated;
-- 등록·삭제는 함수로만. 나중에 고칠 수 있는 칸만 직접 고친다 (결제 방법·예정일·계산서·메모·사진·번호)
GRANT UPDATE (payment_method, card_id, due_date, tax_invoice, memo, photo_paths, doc_number, statement_balance, updated_at) ON public.purchases TO authenticated;
GRANT ALL ON public.purchases, public.purchase_items TO service_role;

DROP POLICY IF EXISTS "Purchase viewers read" ON public.purchases;
DROP POLICY IF EXISTS "Purchase managers edit" ON public.purchases;
DROP POLICY IF EXISTS "Purchase viewers read items" ON public.purchase_items;
CREATE POLICY "Purchase viewers read" ON public.purchases FOR SELECT TO authenticated USING ((SELECT public.can_view_purchases()));
CREATE POLICY "Purchase managers edit" ON public.purchases FOR UPDATE TO authenticated
  USING ((SELECT public.can_manage_purchases())) WITH CHECK ((SELECT public.can_manage_purchases()));
CREATE POLICY "Purchase viewers read items" ON public.purchase_items FOR SELECT TO authenticated USING ((SELECT public.can_view_purchases()));

DROP TRIGGER IF EXISTS trg_audit ON public.purchases;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.purchases FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 출금(거래처에 보낸 돈): 보낸 통장과 증빙 사진
ALTER TABLE public.vendor_payments
  ADD COLUMN IF NOT EXISTS bank_account text,
  ADD COLUMN IF NOT EXISTS photo_paths text[] NOT NULL DEFAULT '{}';
DROP POLICY IF EXISTS "Staff vendor payments" ON public.vendor_payments;
DROP POLICY IF EXISTS "Purchase viewers read payments" ON public.vendor_payments;
DROP POLICY IF EXISTS "Purchase managers write payments" ON public.vendor_payments;
CREATE POLICY "Purchase viewers read payments" ON public.vendor_payments FOR SELECT TO authenticated USING ((SELECT public.can_view_purchases()));
CREATE POLICY "Purchase managers write payments" ON public.vendor_payments FOR ALL TO authenticated
  USING ((SELECT public.can_manage_purchases())) WITH CHECK ((SELECT public.can_manage_purchases()));

-- 명세서 원본(receipts 버킷)을 매입 담당도 올리고 본다
DROP POLICY IF EXISTS "purchase managers upload receipts" ON storage.objects;
DROP POLICY IF EXISTS "purchase viewers read receipts" ON storage.objects;
CREATE POLICY "purchase managers upload receipts" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'receipts' AND public.can_manage_purchases());
CREATE POLICY "purchase viewers read receipts" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'receipts' AND public.can_view_purchases());

-- 매입 등록: 전표 + 줄, 부품은 입고 대기, 기계·작업기는 기계관리 재고, 지출 1줄, 거래처는 없으면 만든다 (한 트랜잭션)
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
BEGIN
  IF NOT public.can_manage_purchases() THEN RAISE EXCEPTION '매입을 등록할 권한이 없어요'; END IF;
  IF _kind NOT IN ('parts', 'machine', 'attachment', 'other') THEN RAISE EXCEPTION '매입 종류가 잘못됐어요'; END IF;
  IF _source NOT IN ('manual', 'yanmar', 'statement') THEN RAISE EXCEPTION '매입 출처가 잘못됐어요'; END IF;
  IF _pay NOT IN ('외상', '현금', '계좌이체', '카드', '어음', '기타') THEN RAISE EXCEPTION '결제 방법이 잘못됐어요'; END IF;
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
    file_path, photo_paths, expense_group, owns_expenses, memo)
  VALUES (_date, _vendor_id, _vname, _biz, _kind, _source, _doc, _branch,
    nullif(p->>'supply_amount', '')::numeric::bigint, nullif(p->>'vat_amount', '')::numeric::bigint, _total, _pay,
    nullif(p->>'card_id', '')::uuid, CASE WHEN _pay IN ('외상', '어음') THEN nullif(p->>'due_date', '')::date END,
    coalesce((p->>'tax_invoice')::boolean, false), nullif(p->>'statement_balance', '')::numeric::bigint,
    nullif(p->>'file_path', ''), coalesce(ARRAY(SELECT jsonb_array_elements_text(coalesce(p->'photo_paths', '[]'::jsonb))), '{}'),
    _group::text, _own_exp, nullif(p->>'memo', ''))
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

-- 매입 지우기: 이미 입고한 부품·이미 판 기계가 있으면 막는다. 같이 만든 지출·입고 대기·재고 기계도 지운다
CREATE OR REPLACE FUNCTION public.delete_purchase(p_id uuid)
RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _p public.purchases;
BEGIN
  IF NOT public.can_manage_purchases() THEN RAISE EXCEPTION '매입을 지울 권한이 없어요'; END IF;
  SELECT * INTO _p FROM public.purchases WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지운 매입이에요'; END IF;
  IF _p.part_receipt_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.part_receipts r WHERE r.id = _p.part_receipt_id AND r.status IN ('partial', 'done')) THEN
    RAISE EXCEPTION '부품이 이미 입고돼서 지울 수 없어요. 부품 입고에서 먼저 정리해 주세요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.purchase_items i JOIN public.machines m ON m.id = i.machine_id
              WHERE i.purchase_id = p_id AND m.status IS DISTINCT FROM '재고중') THEN
    RAISE EXCEPTION '이 매입으로 들어온 기계 중 이미 판 것이 있어 지울 수 없어요';
  END IF;
  IF _p.owns_expenses AND _p.expense_group IS NOT NULL THEN
    DELETE FROM public.expenses WHERE receipt_group::text = _p.expense_group;
  END IF;
  IF _p.part_receipt_id IS NOT NULL THEN DELETE FROM public.part_receipts WHERE id = _p.part_receipt_id; END IF;
  DELETE FROM public.machines m USING public.purchase_items i WHERE i.purchase_id = p_id AND m.id = i.machine_id AND m.status = '재고중';
  DELETE FROM public.purchases WHERE id = p_id;
  RETURN _p.photo_paths;
END $$;

REVOKE ALL ON FUNCTION public.can_view_purchases(), public.can_manage_purchases(), public.create_purchase(jsonb), public.delete_purchase(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_purchases(), public.can_manage_purchases(), public.create_purchase(jsonb), public.delete_purchase(uuid) TO authenticated;

-- 예전 화면(앱이 아직 안 바뀐 휴대폰)이 부품 입고 대기를 바로 만들어도 매입 전표가 생기게
CREATE OR REPLACE FUNCTION public.part_receipt_to_purchase()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid;
BEGIN
  IF coalesce(current_setting('app.purchase_link', true), 'off') = 'on' THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.purchases WHERE part_receipt_id = NEW.id) THEN RETURN NEW; END IF;
  INSERT INTO public.purchases (purchase_date, vendor_id, vendor_name, business_number, kind, source, doc_number, branch,
    supply_amount, vat_amount, total_amount, payment_method, statement_balance, file_path, photo_paths, part_receipt_id,
    expense_group, owns_expenses, memo, created_by, created_at)
  VALUES (coalesce(NEW.doc_date, NEW.created_at::date), NEW.vendor_id, coalesce(NEW.vendor_name, '거래처'), NEW.business_number, 'parts',
    CASE WHEN NEW.source = 'yanmar' THEN 'yanmar' ELSE 'statement' END, NEW.doc_number, NEW.branch,
    NEW.supply_amount, NEW.vat_amount, coalesce(NEW.total_amount, 0), CASE WHEN NEW.payment_status = '외상' THEN '외상' ELSE '기타' END,
    NEW.statement_balance, NEW.file_path, coalesce(NEW.photo_paths, '{}'), NEW.id, NEW.expense_group, false, NEW.notes, NEW.created_by, NEW.created_at)
  RETURNING id INTO _id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_part_receipt_to_purchase ON public.part_receipts;
CREATE TRIGGER trg_part_receipt_to_purchase AFTER INSERT ON public.part_receipts FOR EACH ROW EXECUTE FUNCTION public.part_receipt_to_purchase();
-- 줄은 입고 대기 줄이 들어온 뒤 채운다
CREATE OR REPLACE FUNCTION public.part_receipt_items_to_purchase()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _pid uuid;
BEGIN
  SELECT id INTO _pid FROM public.purchases WHERE part_receipt_id = NEW.receipt_id AND source <> 'manual';
  IF _pid IS NULL OR EXISTS (SELECT 1 FROM public.purchase_items WHERE purchase_id = _pid AND line_no = NEW.line_no) THEN RETURN NEW; END IF;
  INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, part_code, alt_part_code, name, quantity, unit_price, amount)
  VALUES (_pid, NEW.line_no, '부품', NEW.part_code, NEW.alt_part_code, coalesce(NEW.part_name, NEW.part_code), NEW.quantity, NEW.unit_price, NEW.amount);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_part_receipt_items_to_purchase ON public.part_receipt_items;
CREATE TRIGGER trg_part_receipt_items_to_purchase AFTER INSERT ON public.part_receipt_items FOR EACH ROW EXECUTE FUNCTION public.part_receipt_items_to_purchase();
REVOKE ALL ON FUNCTION public.part_receipt_to_purchase(), public.part_receipt_items_to_purchase() FROM PUBLIC, anon, authenticated;

-- 지금까지 올린 부품 명세서를 매입 전표로 옮긴다
INSERT INTO public.purchases (purchase_date, vendor_id, vendor_name, business_number, kind, source, doc_number, branch,
  supply_amount, vat_amount, total_amount, payment_method, statement_balance, file_path, photo_paths, part_receipt_id,
  expense_group, owns_expenses, memo, created_by, created_at)
SELECT coalesce(r.doc_date, r.created_at::date), r.vendor_id, coalesce(r.vendor_name, v.name, '거래처'), r.business_number, 'parts',
       CASE WHEN r.source = 'yanmar' THEN 'yanmar' ELSE 'legacy' END, r.doc_number, r.branch, r.supply_amount, r.vat_amount, coalesce(r.total_amount, 0),
       CASE WHEN r.payment_status = '외상' THEN '외상' ELSE '기타' END, r.statement_balance, r.file_path, coalesce(r.photo_paths, '{}'), r.id,
       r.expense_group, r.source = 'yanmar', r.notes, r.created_by, r.created_at
  FROM public.part_receipts r LEFT JOIN public.vendors v ON v.id = r.vendor_id
 WHERE r.status <> 'cancelled' AND NOT EXISTS (SELECT 1 FROM public.purchases x WHERE x.part_receipt_id = r.id);
INSERT INTO public.purchase_items (purchase_id, line_no, item_kind, part_code, alt_part_code, name, quantity, unit_price, amount)
SELECT pu.id, i.line_no, '부품', i.part_code, i.alt_part_code, coalesce(i.part_name, i.part_code), i.quantity, i.unit_price, i.amount
  FROM public.part_receipt_items i JOIN public.purchases pu ON pu.part_receipt_id = i.receipt_id
 WHERE NOT EXISTS (SELECT 1 FROM public.purchase_items x WHERE x.purchase_id = pu.id);

-- 거래처 미지급 = 기초 + 외상·어음 매입 − 출금 (매입 전표 기준)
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
    SELECT sum(x.total_amount) AS amt, max(x.purchase_date) AS last_date FROM public.purchases x
     WHERE x.vendor_id = v.id AND x.payment_method IN ('외상', '어음')
       AND (v.opening_date IS NULL OR x.purchase_date > v.opening_date)) p ON true
  LEFT JOIN LATERAL (
    SELECT sum(x.amount) AS amt, max(x.paid_date) AS last_date FROM public.vendor_payments x
     WHERE x.vendor_id = v.id AND (v.opening_date IS NULL OR x.paid_date > v.opening_date)) pay ON true
  LEFT JOIN LATERAL (
    SELECT x.statement_balance, x.purchase_date FROM public.purchases x
     WHERE x.vendor_id = v.id AND x.statement_balance IS NOT NULL ORDER BY x.purchase_date DESC, x.created_at DESC LIMIT 1) s ON true
$function$;

-- 권한 채워 넣기: 업체·지출을 보던 사람은 매입 조회, 업체·지출을 등록하던 사람은 매입 등록·출금
INSERT INTO public.employee_permissions (employee_id, permission_key, is_allowed)
SELECT DISTINCT ep.employee_id, v.k, true
  FROM public.employee_permissions ep
  JOIN (VALUES ('view_vendors', 'view_purchases'), ('view_expenses', 'view_purchases'),
               ('manage_vendors', 'manage_purchases'), ('manage_expenses', 'manage_purchases')) AS v(src, k)
    ON ep.permission_key = v.src AND ep.is_allowed
ON CONFLICT (employee_id, permission_key) DO NOTHING;

-- 0113 얀마 월 판매정산서 (얀마농기코리아 → 대리점)
--
-- 얀마가 달마다(그달이 끝나고 열흘쯤) 보내는 「○○대리점 판매 정산서」를 줄 그대로 옮겨 둔다.
--  * yanmar_settlements: 한 달·한 지점에 한 장. 전월 이월금, 전자어음 발행일, 현금결제 기한,
--    정산 때 빼고 더하는 항목(adjustments: 조기결제수수료·과입금·클레임·50시간비용·융자금/판매금융잔액 …, 정산서 부호 그대로)
--  * yanmar_settlement_lines: 형식(기계)·부품매출·유상수리·외상매출금 줄. 공급가, VAT포함, 판매장려금(incentives),
--    현금결제 수수료, 판매장려금 및 수수료(어음/현금), 수금대상(어음 만기일·현금)
--  * yanmar_settlement_units: 정산서 기계 줄 ↔ 기계관리의 그 기계 (한 기계는 한 줄에만). 그 기계를 만든 얀마 매입 전표가 있으면 같이.
--    apply_yanmar_settlement_line이 기계 매입가(공급가 ÷ 대수, 부가세 빼고 — 농업인 판매는 영세율이라 손익은 공급가끼리)를,
--    0원으로 들어온 매입 전표에는 VAT포함 ÷ 대수(갚을 돈)를 채운다.
-- 볼 수 있는 사람: 관리자·「세무·마감 조회」(_can_view_accounting). 쓰기는 아래 함수로만.
-- 실제 금액은 데이터로만 들어가고 이 파일에는 없다.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('settlements', 'settlements', false, 20971520, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.yanmar_settlements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settle_month date NOT NULL CHECK (settle_month = date_trunc('month', settle_month)::date),
  branch text NOT NULL CHECK (branch IN ('장흥', '강진')),
  carry_over bigint NOT NULL DEFAULT 0,
  bill_cash_fee bigint NOT NULL DEFAULT 0,
  e_bill_issue_on date,
  cash_due_on date,
  adjustments jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(adjustments) = 'array'),
  file_path text,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ai')),
  note text CHECK (char_length(note) <= 500),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (settle_month, branch)
);

CREATE TABLE IF NOT EXISTS public.yanmar_settlement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id uuid NOT NULL REFERENCES public.yanmar_settlements(id) ON DELETE CASCADE,
  line_no integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('machine', 'parts', 'repair', 'other')),
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  qty integer CHECK (qty IS NULL OR qty <> 0),
  unit_price bigint,
  supply bigint NOT NULL DEFAULT 0,
  vat_incl bigint NOT NULL DEFAULT 0,
  incentives jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(incentives) = 'array'),
  cash_fee bigint NOT NULL DEFAULT 0,
  deduct_bill bigint NOT NULL DEFAULT 0,
  deduct_cash bigint NOT NULL DEFAULT 0,
  due_bill bigint,
  due_bill_on date,
  due_cash bigint,
  extra jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(extra) = 'object'),
  note text CHECK (char_length(note) <= 200)
);
CREATE INDEX IF NOT EXISTS yanmar_settlement_lines_settlement_idx ON public.yanmar_settlement_lines (settlement_id, line_no);

CREATE TABLE IF NOT EXISTS public.yanmar_settlement_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  line_id uuid NOT NULL REFERENCES public.yanmar_settlement_lines(id) ON DELETE CASCADE,
  machine_id uuid NOT NULL UNIQUE REFERENCES public.machines(id) ON DELETE CASCADE,
  purchase_item_id uuid UNIQUE REFERENCES public.purchase_items(id) ON DELETE SET NULL,
  unit_supply bigint NOT NULL,
  unit_total bigint NOT NULL,
  price_set boolean NOT NULL DEFAULT false,
  prev_price bigint,
  item_set boolean NOT NULL DEFAULT false,
  prev_item_unit bigint,
  prev_item_amount bigint,
  linked_by uuid DEFAULT auth.uid(),
  linked_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS yanmar_settlement_units_line_idx ON public.yanmar_settlement_units (line_id);

ALTER TABLE public.yanmar_settlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.yanmar_settlement_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.yanmar_settlement_units ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.yanmar_settlements, public.yanmar_settlement_lines, public.yanmar_settlement_units FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.yanmar_settlements, public.yanmar_settlement_lines, public.yanmar_settlement_units TO authenticated;
GRANT ALL ON public.yanmar_settlements, public.yanmar_settlement_lines, public.yanmar_settlement_units TO service_role;
DROP POLICY IF EXISTS "Accounting reads yanmar settlements" ON public.yanmar_settlements;
CREATE POLICY "Accounting reads yanmar settlements" ON public.yanmar_settlements FOR SELECT TO authenticated
  USING ((SELECT public._can_view_accounting()));
DROP POLICY IF EXISTS "Accounting reads yanmar settlement lines" ON public.yanmar_settlement_lines;
CREATE POLICY "Accounting reads yanmar settlement lines" ON public.yanmar_settlement_lines FOR SELECT TO authenticated
  USING ((SELECT public._can_view_accounting()));
DROP POLICY IF EXISTS "Accounting reads yanmar settlement units" ON public.yanmar_settlement_units;
CREATE POLICY "Accounting reads yanmar settlement units" ON public.yanmar_settlement_units FOR SELECT TO authenticated
  USING ((SELECT public._can_view_accounting()));

DROP TRIGGER IF EXISTS yanmar_settlements_updated_at ON public.yanmar_settlements;
CREATE TRIGGER yanmar_settlements_updated_at BEFORE UPDATE ON public.yanmar_settlements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_audit ON public.yanmar_settlements;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.yanmar_settlements
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.yanmar_settlement_lines;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.yanmar_settlement_lines
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.yanmar_settlement_units;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.yanmar_settlement_units
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 원본 파일: settlements 버킷 (세무·마감 권한만 올리고 보고 지운다)
DROP POLICY IF EXISTS "accounting reads settlements files" ON storage.objects;
CREATE POLICY "accounting reads settlements files" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'settlements' AND public._can_view_accounting());
DROP POLICY IF EXISTS "accounting uploads settlements files" ON storage.objects;
CREATE POLICY "accounting uploads settlements files" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'settlements' AND public._can_view_accounting());
DROP POLICY IF EXISTS "accounting deletes settlements files" ON storage.objects;
CREATE POLICY "accounting deletes settlements files" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'settlements' AND public._can_view_accounting());

-- 정산서 저장: 머리 + 줄 전체 (줄 id가 오면 고치고, 없으면 새로, 빠진 줄은 지운다 → 이어 둔 기계는 연결만 풀린다)
CREATE OR REPLACE FUNCTION public.save_yanmar_settlement(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _id uuid := nullif(p->>'id', '')::uuid;
  _month date := date_trunc('month', nullif(p->>'settle_month', '')::date)::date;
  _branch text := nullif(p->>'branch', '');
  _l jsonb; _ord bigint; _lid uuid; _keep uuid[] := '{}'; _kind text; _label text;
  _existing uuid;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 정산서를 넣을 수 있어요'; END IF;
  IF _month IS NULL THEN RAISE EXCEPTION '정산 달을 골라 주세요'; END IF;
  IF _branch IS NULL OR _branch NOT IN ('장흥', '강진') THEN RAISE EXCEPTION '지점(장흥·강진)을 골라 주세요'; END IF;
  IF jsonb_typeof(p->'lines') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'lines') = 0 THEN RAISE EXCEPTION '줄을 한 줄 이상 넣어 주세요'; END IF;
  IF jsonb_array_length(p->'lines') > 200 THEN RAISE EXCEPTION '줄이 너무 많아요'; END IF;
  IF jsonb_typeof(coalesce(p->'adjustments', '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION '공제 항목 형식이 잘못됐어요'; END IF;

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
      adjustments = coalesce(p->'adjustments', '[]'::jsonb), file_path = coalesce(nullif(p->>'file_path', ''), file_path),
      note = nullif(btrim(p->>'note'), '')
    WHERE id = _id;
    IF NOT FOUND THEN RAISE EXCEPTION '정산서를 찾지 못했어요 (이미 지웠을 수 있어요)'; END IF;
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
  RETURN _id;
END $$;

-- 정산서 지우기: 줄과 함께 지우고, 이어 둔 기계는 연결만 풀린다 (채운 매입가는 그대로). 원본 파일 경로를 돌려준다
CREATE OR REPLACE FUNCTION public.delete_yanmar_settlement(p_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _path text;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 정산서를 지울 수 있어요'; END IF;
  DELETE FROM public.yanmar_settlements WHERE id = p_id RETURNING file_path INTO _path;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지운 정산서예요'; END IF;
  RETURN _path;
END $$;

-- 정산서 기계 줄 ↔ 고른 기계 잇기 + 값 채우기 (한 트랜잭션)
--  * 기계 매입가 = 공급가 ÷ 대수 — 비어 있거나 0·1원일 때만 (p_overwrite면 덮어쓰고 전 값을 남긴다)
--  * 그 기계를 만든 얀마 매입 전표(반품 아님)가 있으면 그 품목 = VAT포함 ÷ 대수 — 0·1원일 때만 (p_overwrite면 덮어씀),
--    전표 합계·공급가·부가세를 품목 합으로 다시, 결제 예정일이 비었으면 어음 만기(어음)·현금 기한(외상)으로,
--    같이 만든 지출 줄(하나일 때)도 금액·부가세를 따라 고친다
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
   WHERE l.id = p_line;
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

  FOR _m IN SELECT m.id, m.model_name, m.purchase_price FROM public.machines m WHERE m.id = ANY(p_machines) FOR UPDATE LOOP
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

  FOR _pid IN SELECT DISTINCT x FROM unnest(_pids) x LOOP
    PERFORM public._yanmar_purchase_retotal(_pid, _l.due_bill_on, _l.cash_due_on);
  END LOOP;
  RETURN jsonb_build_object('machines', _n, 'machines_priced', _priced, 'machines_kept', _kept, 'items', _items,
    'unit_supply', _supply, 'unit_total', _total);
END $$;

-- 매입 전표 합계를 품목 합으로 다시 (공급가 = 합 ÷ 1.1), 결제 예정일 채우기, 같이 만든 지출 줄(하나일 때) 따라 고치기
CREATE OR REPLACE FUNCTION public._yanmar_purchase_retotal(p_purchase uuid, p_bill_on date, p_cash_on date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t bigint; _p record;
BEGIN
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

-- 연결 풀기: 이 연결로 채운 값이 그대로면 전 값으로 되돌린다 (그 뒤에 누가 고친 값은 그대로 둔다)
CREATE OR REPLACE FUNCTION public.unlink_yanmar_settlement_unit(p_machine uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _u record; _restored boolean := false; _item_restored boolean := false; _pid uuid;
BEGIN
  IF NOT (public._can_view_accounting() AND public.can_manage_purchases()) THEN
    RAISE EXCEPTION '세무·마감과 매입 관리 권한이 모두 있어야 연결을 풀 수 있어요';
  END IF;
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

REVOKE ALL ON FUNCTION public._yanmar_purchase_retotal(uuid, date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_yanmar_settlement(jsonb), public.delete_yanmar_settlement(uuid),
  public.apply_yanmar_settlement_line(uuid, uuid[], boolean), public.unlink_yanmar_settlement_unit(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_yanmar_settlement(jsonb), public.delete_yanmar_settlement(uuid),
  public.apply_yanmar_settlement_line(uuid, uuid[], boolean), public.unlink_yanmar_settlement_unit(uuid) TO authenticated;

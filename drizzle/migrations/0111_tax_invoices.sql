-- 0111 홈택스 매출·매입 세금계산서: 엑셀 업로드, 매입·지출과 대사, 매출 원장과 비교 (이슈 #96)
--
-- 원칙
--  1) 엑셀을 올려도 매입·지출·매출은 하나도 생기지 않는다. 계산서만 tax_invoices 에 쌓이고, 연결·지출 등록은 직원이 하나씩 누른다.
--  2) 주민등록번호 13자리는 어디에도 그대로 남기지 않는다. 화면에서 가리고, 여기서 한 번 더 가리고, CHECK 로 막는다.
--  3) 계산서 작성일이나 이을 매입·지출 날짜가 마감한 기간이면 연결·해제·지출 등록을 막는다 (0102).
--  4) 표는 읽기만 되고 쓰기는 아래 함수로만 한다.
--
-- 먼저 0110 을 적용한 다음 적용한다 (merge_customers·_trash_block_reason 은 지금 있는 함수를 감싼다).

-- ── 1) 사업자 정보: 세금계산서에 필요한 칸 ─────────────────────
ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS sub_business_no text,
  ADD COLUMN IF NOT EXISTS biz_type text,
  ADD COLUMN IF NOT EXISTS biz_class text,
  ADD COLUMN IF NOT EXISTS tax_email text;

-- ── 2) 도우미 함수 ────────────────────────────────────────────
-- 보기는 세무·마감 조회, 쓰기는 거기에 더해 관리자 또는 매입 등록 권한 (둘 다 퇴사자는 0097 에서 끊긴다)
CREATE OR REPLACE FUNCTION public._can_manage_tax_invoices()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public._can_view_accounting()
     AND (public.has_role(auth.uid(), 'admin') OR public.has_permission(auth.uid(), 'manage_purchases'))
$$;
REVOKE ALL ON FUNCTION public._can_manage_tax_invoices() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._can_manage_tax_invoices() TO authenticated;

-- 주민번호 모양(6자리 + 7자리)이 있는지 / 있으면 뒤 6자리를 가린다 (src/lib/hometaxExcel.ts maskResident 와 같은 규칙)
CREATE OR REPLACE FUNCTION public._tax_has_resident(p text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(p, '') ~ '(?<![0-9])[0-9]{6}[-–—.·[:space:]]{0,3}[0-9]{7}(?![0-9])'
$$;
CREATE OR REPLACE FUNCTION public._tax_mask(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT regexp_replace(p, '(?<![0-9])([0-9]{6})[-–—.·[:space:]]{0,3}([0-9])[0-9]{6}(?![0-9])', '\1-\2******', 'g')
$$;
-- 글자 칸 정리: 가리고, 공백을 줄이고, 비면 null
CREATE OR REPLACE FUNCTION public._tax_text(p text, p_max int)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT nullif(left(btrim(regexp_replace(public._tax_mask(normalize(coalesce(p, ''), NFKC)), '\s+', ' ', 'g')), p_max), '')
$$;
CREATE OR REPLACE FUNCTION public._tax_biz_digits(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN length(regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g')) = 10 THEN regexp_replace(p, '[^0-9]', '', 'g') END
$$;
REVOKE ALL ON FUNCTION public._tax_has_resident(text), public._tax_mask(text), public._tax_text(text, int), public._tax_biz_digits(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._tax_has_resident(text) TO service_role;

-- ── 3) 표 ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.tax_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id),
  doc_kind text NOT NULL DEFAULT '세금계산서' CHECK (doc_kind IN ('세금계산서', '계산서', '현금영수증')),
  direction text NOT NULL CHECK (direction IN ('sales', 'purchase')),
  tax_type text NOT NULL DEFAULT '과세' CHECK (tax_type IN ('과세', '영세', '면세')),
  nts_confirm_num text UNIQUE,
  write_date date NOT NULL,
  issue_date date,
  nts_send_date date,
  purpose_type text CHECK (purpose_type IN ('영수', '청구')),
  counterparty_id_type text NOT NULL DEFAULT 'other' CHECK (counterparty_id_type IN ('biz_no', 'resident_masked', 'other')),
  counterparty_biz_no text,
  counterparty_name text NOT NULL CHECK (btrim(counterparty_name) <> ''),
  counterparty_ceo text,
  counterparty_email text,
  customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  vendor_id uuid REFERENCES public.vendors(id) ON DELETE SET NULL,
  supply_amount bigint NOT NULL,
  vat_amount bigint NOT NULL,
  total_amount bigint NOT NULL,
  is_modified boolean NOT NULL DEFAULT false,
  reconcile_status text NOT NULL DEFAULT 'unmatched' CHECK (reconcile_status IN ('unmatched', 'partial', 'matched', 'ignored')),
  ignore_reason text,
  source text NOT NULL DEFAULT 'hometax_excel' CHECK (source IN ('hometax_excel', 'manual')),
  raw_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid DEFAULT auth.uid(),
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tax_invoices_total_check CHECK (total_amount = supply_amount + vat_amount),
  CONSTRAINT tax_invoices_vat_check CHECK (tax_type = '과세' OR vat_amount = 0),
  CONSTRAINT tax_invoices_party_no_check CHECK (
    CASE counterparty_id_type
      WHEN 'biz_no' THEN counterparty_biz_no IS NOT NULL AND counterparty_biz_no ~ '^[0-9]{10}$'
      WHEN 'resident_masked' THEN counterparty_biz_no IS NOT NULL AND counterparty_biz_no ~ '^([0-9]{6}|[0-9]{2}[*]{4}|[*]{6})-([0-9]?[*]{6}|[*]{7})$'
      ELSE counterparty_biz_no IS NULL OR length(regexp_replace(counterparty_biz_no, '[^0-9]', '', 'g')) < 13 END),
  -- 어느 글자 칸에도 13자리 주민번호가 그대로 남지 않게 하는 마지막 문
  CONSTRAINT tax_invoices_no_resident_check CHECK (NOT public._tax_has_resident(
    coalesce(counterparty_biz_no, '') || '|' || counterparty_name || '|' || coalesce(counterparty_ceo, '') || '|' || coalesce(counterparty_email, '')
    || '|' || coalesce(ignore_reason, '') || '|' || raw_summary::text))
);
CREATE INDEX IF NOT EXISTS tax_invoices_period_idx ON public.tax_invoices (direction, write_date);
CREATE INDEX IF NOT EXISTS tax_invoices_company_idx ON public.tax_invoices (company_id, write_date);
CREATE INDEX IF NOT EXISTS tax_invoices_customer_idx ON public.tax_invoices (customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS tax_invoices_vendor_idx ON public.tax_invoices (vendor_id) WHERE vendor_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.tax_invoice_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.tax_invoices(id) ON DELETE CASCADE,
  line_no int NOT NULL,
  item_date date,
  name text,
  spec text,
  quantity numeric,
  unit_price numeric,
  supply_amount bigint,
  vat_amount bigint,
  note text,
  UNIQUE (invoice_id, line_no),
  CONSTRAINT tax_invoice_items_no_resident_check CHECK (NOT public._tax_has_resident(coalesce(name, '') || '|' || coalesce(spec, '') || '|' || coalesce(note, '')))
);

-- 계산서 ↔ 매입·지출(뒤에 수리·판매도): 월합산(1:N)·분할(N:1) 모두 줄로 남긴다
CREATE TABLE IF NOT EXISTS public.tax_invoice_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.tax_invoices(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('purchase', 'expense', 'repair', 'part_sale', 'machine_sale', 'ledger_slip')),
  target_id uuid NOT NULL,
  allocated_amount bigint NOT NULL CHECK (allocated_amount <> 0),
  -- 이 연결이 지출을 새로 만들었는지: 해제하면 그 지출도 지운다
  created_expense boolean NOT NULL DEFAULT false,
  -- 이 연결이 매입의 「계산서 받음」을 켰는지: 직원이 먼저 켜 둔 표시는 해제해도 끄지 않는다
  flagged_purchase boolean NOT NULL DEFAULT false,
  created_by uuid DEFAULT auth.uid(),
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (invoice_id, target_type, target_id),
  CHECK (NOT created_expense OR target_type = 'expense')
);
CREATE INDEX IF NOT EXISTS tax_invoice_links_target_idx ON public.tax_invoice_links (target_type, target_id);
-- 계산서 한 장에서 지출은 한 번만: 동시에 눌러도 두 번째는 여기서 막힌다
CREATE UNIQUE INDEX IF NOT EXISTS tax_invoice_links_one_expense_idx ON public.tax_invoice_links (invoice_id) WHERE created_expense;

ALTER TABLE public.tax_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_invoice_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tax_invoices, public.tax_invoice_items, public.tax_invoice_links FROM anon, authenticated;
GRANT SELECT ON public.tax_invoices, public.tax_invoice_items, public.tax_invoice_links TO authenticated;
GRANT ALL ON public.tax_invoices, public.tax_invoice_items, public.tax_invoice_links TO service_role;
DROP POLICY IF EXISTS "Accounting reads tax invoices" ON public.tax_invoices;
CREATE POLICY "Accounting reads tax invoices" ON public.tax_invoices FOR SELECT TO authenticated USING ((SELECT public._can_view_accounting()));
DROP POLICY IF EXISTS "Accounting reads tax invoice items" ON public.tax_invoice_items;
CREATE POLICY "Accounting reads tax invoice items" ON public.tax_invoice_items FOR SELECT TO authenticated USING ((SELECT public._can_view_accounting()));
DROP POLICY IF EXISTS "Accounting reads tax invoice links" ON public.tax_invoice_links;
CREATE POLICY "Accounting reads tax invoice links" ON public.tax_invoice_links FOR SELECT TO authenticated USING ((SELECT public._can_view_accounting()));

DROP TRIGGER IF EXISTS set_tax_invoices_updated_at ON public.tax_invoices;
CREATE TRIGGER set_tax_invoices_updated_at BEFORE UPDATE ON public.tax_invoices FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_audit ON public.tax_invoices;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.tax_invoices FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.tax_invoice_links;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.tax_invoice_links FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- ── 4) 대사 상태 ──────────────────────────────────────────────
-- 매출 계산서는 고객별로 원장과 비교하므로, 어느 고객 것인지 알면 정리된 것(matched)이다
CREATE OR REPLACE FUNCTION public.tax_invoices_sales_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.direction = 'sales' AND NEW.reconcile_status <> 'ignored' THEN
    NEW.reconcile_status := CASE WHEN NEW.customer_id IS NULL THEN 'unmatched' ELSE 'matched' END;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_tax_invoices_sales_status ON public.tax_invoices;
CREATE TRIGGER trg_tax_invoices_sales_status BEFORE INSERT OR UPDATE ON public.tax_invoices
  FOR EACH ROW EXECUTE FUNCTION public.tax_invoices_sales_status();

-- 매입 계산서는 이은 금액으로: 없으면 unmatched, 모자라면 partial, 다 찼으면 matched
CREATE OR REPLACE FUNCTION public._tax_invoice_refresh(p_invoice uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.tax_invoices i
     SET reconcile_status = s.st
    FROM (SELECT t.id, CASE WHEN count(l.id) = 0 THEN 'unmatched' WHEN sum(l.allocated_amount) = t.total_amount THEN 'matched' ELSE 'partial' END st
            FROM public.tax_invoices t LEFT JOIN public.tax_invoice_links l ON l.invoice_id = t.id
           WHERE t.id = p_invoice GROUP BY t.id) s
   WHERE i.id = s.id AND i.direction = 'purchase' AND i.reconcile_status <> 'ignored' AND i.reconcile_status <> s.st
$$;
CREATE OR REPLACE FUNCTION public.tax_invoice_links_after()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM public._tax_invoice_refresh(OLD.invoice_id); END IF;
  IF TG_OP <> 'DELETE' THEN PERFORM public._tax_invoice_refresh(NEW.invoice_id); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_tax_invoice_links_after ON public.tax_invoice_links;
CREATE TRIGGER trg_tax_invoice_links_after AFTER INSERT OR UPDATE OR DELETE ON public.tax_invoice_links
  FOR EACH ROW EXECUTE FUNCTION public.tax_invoice_links_after();

CREATE OR REPLACE FUNCTION public._tax_open_check(p_date date, p_what text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public._is_closed_date(p_date) THEN PERFORM public._close_refuse(p_date, p_what); END IF;
END $$;

-- 매입·지출이 지워지면 연결도 지우고 상태를 다시 센다 (마감한 계산서와 이어져 있으면 막는다)
CREATE OR REPLACE FUNCTION public.tax_target_deleted()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d date;
BEGIN
  FOR _d IN SELECT i.write_date FROM public.tax_invoice_links l JOIN public.tax_invoices i ON i.id = l.invoice_id
             WHERE l.target_type = TG_ARGV[0] AND l.target_id = OLD.id LOOP
    PERFORM public._tax_open_check(_d, '세금계산서와 이어진 기록은');
  END LOOP;
  DELETE FROM public.tax_invoice_links WHERE target_type = TG_ARGV[0] AND target_id = OLD.id;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trg_tax_target_deleted ON public.purchases;
CREATE TRIGGER trg_tax_target_deleted AFTER DELETE ON public.purchases FOR EACH ROW EXECUTE FUNCTION public.tax_target_deleted('purchase');
DROP TRIGGER IF EXISTS trg_tax_target_deleted ON public.expenses;
CREATE TRIGGER trg_tax_target_deleted AFTER DELETE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.tax_target_deleted('expense');

-- 이어진 채로 금액·날짜·「계산서 받음」이 바뀌면 대사가 틀어지니, 먼저 연결을 풀게 한다
CREATE OR REPLACE FUNCTION public.tax_linked_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o jsonb := to_jsonb(OLD); n jsonb := to_jsonb(NEW); k text; _changed boolean := false;
BEGIN
  FOREACH k IN ARRAY CASE TG_ARGV[0] WHEN 'purchase' THEN ARRAY['tax_invoice', 'total_amount', 'is_return', 'purchase_date'] ELSE ARRAY['amount', 'vat', 'expense_date'] END LOOP
    IF (o->k) IS DISTINCT FROM (n->k) AND NOT (k = 'tax_invoice' AND (n->>k)::boolean) THEN _changed := true; END IF;
  END LOOP;
  IF _changed AND EXISTS (SELECT 1 FROM public.tax_invoice_links WHERE target_type = TG_ARGV[0] AND target_id = OLD.id) THEN
    RAISE EXCEPTION '세금계산서와 이어진 기록이에요. 세무·마감 → 세금계산서에서 연결을 먼저 풀어 주세요';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_tax_linked_guard ON public.purchases;
CREATE TRIGGER trg_tax_linked_guard BEFORE UPDATE ON public.purchases FOR EACH ROW EXECUTE FUNCTION public.tax_linked_guard('purchase');
DROP TRIGGER IF EXISTS trg_tax_linked_guard ON public.expenses;
CREATE TRIGGER trg_tax_linked_guard BEFORE UPDATE ON public.expenses FOR EACH ROW EXECUTE FUNCTION public.tax_linked_guard('expense');

-- ── 5) 엑셀 올리기 ────────────────────────────────────────────
-- p_rows = [{company_id, own_biz_no, doc_kind, direction, tax_type, nts_confirm_num, write_date, issue_date, nts_send_date, purpose_type,
--            counterparty_id_type, counterparty_biz_no, counterparty_name, counterparty_ceo, counterparty_email,
--            supply_amount, vat_amount, total_amount, is_modified, raw_summary{}, items[]}]
-- 승인번호가 이미 있으면 전송일·비고·이메일만 새로 하고, 금액·연결·대사 상태는 그대로 둔다.
-- 매입·지출·매출은 만들지 않는다.
CREATE OR REPLACE FUNCTION public.upsert_hometax_invoices(p_rows jsonb, p_file text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r jsonb; it jsonb; _n int; _at int := 0; _id uuid; _old public.tax_invoices; _c public.companies;
  _num text; _type text; _no text; _digits text; _raw jsonb; _cust uuid; _vend uuid; _own text; _who text;
  _new int := 0; _dup int := 0; _other int := 0; _diff int := 0;
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '세금계산서를 올릴 권한이 없어요'; END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) = 0 THEN RAISE EXCEPTION '올릴 세금계산서가 없어요'; END IF;
  _n := jsonb_array_length(p_rows);
  IF _n > 3000 THEN RAISE EXCEPTION '한 번에 3,000건까지예요. 기간을 나눠 다시 받아 주세요'; END IF;
  _who := public._actor_name(auth.uid());

  FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    _at := _at + 1; _id := NULL; _cust := NULL; _vend := NULL;
    _num := upper(regexp_replace(coalesce(r->>'nts_confirm_num', ''), '[^0-9A-Za-z]', '', 'g'));
    IF length(_num) <> 24 THEN RAISE EXCEPTION '%번째 계산서의 승인번호가 24자리가 아니에요', _at; END IF;

    SELECT * INTO _c FROM public.companies WHERE id = nullif(r->>'company_id', '')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION '%번째 계산서가 어느 사업장 것인지 골라 주세요', _at; END IF;
    _own := public._tax_biz_digits(r->>'own_biz_no');
    IF _own IS NOT NULL AND public._tax_biz_digits(_c.business_number) IS NOT NULL AND public._tax_biz_digits(_c.business_number) <> _own THEN
      RAISE EXCEPTION '%번째 계산서의 우리 사업자번호가 고른 사업장과 달라요', _at;
    END IF;

    -- 상대 번호: 10자리면 사업자번호, 13자리면 주민번호라 가려서 넣는다. 화면이 무엇이라고 보냈든 여기서 다시 정한다
    _no := btrim(normalize(coalesce(r->>'counterparty_biz_no', ''), NFKC));
    _digits := regexp_replace(_no, '[^0-9]', '', 'g');
    IF position('*' IN _no) > 0 THEN
      _no := regexp_replace(_no, '[^0-9*]', '', 'g');
      IF length(_no) = 13 THEN
        _type := 'resident_masked';
        _no := CASE WHEN left(_no, 6) ~ '^([0-9]{6}|[0-9]{2}[*]{4})$' THEN left(_no, 6) ELSE '******' END || '-' || CASE WHEN substr(_no, 7, 1) ~ '[0-9]' THEN substr(_no, 7, 1) ELSE '*' END || '******';
      ELSE _type := 'other'; _no := left(_no, 20); END IF;
    ELSIF length(_digits) = 10 THEN _type := 'biz_no'; _no := _digits;
    ELSIF length(_digits) = 13 THEN _type := 'resident_masked'; _no := left(_digits, 6) || '-' || substr(_digits, 7, 1) || '******';
    ELSIF length(_digits) > 10 THEN _type := 'other'; _no := NULL;
    ELSE _type := 'other'; _no := public._tax_text(_no, 20); END IF;

    -- 글자만 받아 가려서 남긴다
    SELECT coalesce(jsonb_object_agg(left(key, 30), public._tax_text(value, 300)), '{}'::jsonb) INTO _raw
      FROM (SELECT key, value FROM jsonb_each_text(CASE WHEN jsonb_typeof(r->'raw_summary') = 'object' THEN r->'raw_summary' ELSE '{}'::jsonb END)
             WHERE public._tax_text(value, 300) IS NOT NULL AND NOT public._tax_has_resident(key) LIMIT 12) x;
    IF public._tax_text(p_file, 120) IS NOT NULL THEN _raw := _raw || jsonb_build_object('파일', public._tax_text(p_file, 120)); END IF;

    -- 같은 사업자번호를 쓰는 고객·거래처가 딱 하나일 때만 알려 준다 (이름만 같은 것은 직원이 고른다)
    IF _type = 'biz_no' AND r->>'direction' = 'sales' THEN
      SELECT (array_agg(id))[1] INTO _cust FROM public.customers WHERE public._tax_biz_digits(business_number) = _no HAVING count(*) = 1;
    ELSIF _type = 'biz_no' THEN
      SELECT (array_agg(id))[1] INTO _vend FROM public.vendors WHERE public._tax_biz_digits(business_number) = _no HAVING count(*) = 1;
    END IF;

    INSERT INTO public.tax_invoices (company_id, doc_kind, direction, tax_type, nts_confirm_num, write_date, issue_date, nts_send_date, purpose_type,
        counterparty_id_type, counterparty_biz_no, counterparty_name, counterparty_ceo, counterparty_email, customer_id, vendor_id,
        supply_amount, vat_amount, total_amount, is_modified, source, raw_summary, created_by, created_by_name)
    VALUES (_c.id, coalesce(nullif(r->>'doc_kind', ''), '세금계산서'), r->>'direction', coalesce(nullif(r->>'tax_type', ''), '과세'), _num,
        (r->>'write_date')::date, nullif(r->>'issue_date', '')::date, nullif(r->>'nts_send_date', '')::date, nullif(r->>'purpose_type', ''),
        _type, _no, coalesce(public._tax_text(r->>'counterparty_name', 100), '(상호 없음)'), public._tax_text(r->>'counterparty_ceo', 50), public._tax_text(r->>'counterparty_email', 100),
        _cust, _vend, (r->>'supply_amount')::bigint, (r->>'vat_amount')::bigint, (r->>'total_amount')::bigint,
        coalesce((r->>'is_modified')::boolean, false), 'hometax_excel', _raw, auth.uid(), _who)
    ON CONFLICT (nts_confirm_num) DO NOTHING RETURNING id INTO _id;

    IF _id IS NULL THEN
      SELECT * INTO _old FROM public.tax_invoices WHERE nts_confirm_num = _num FOR UPDATE;
      -- 우리 사업자끼리 주고받은 계산서는 매출·매입 양쪽 파일에 같은 승인번호로 나온다: 먼저 올린 쪽만 남는다
      IF _old.direction IS DISTINCT FROM r->>'direction' OR _old.company_id <> _c.id THEN _other := _other + 1; CONTINUE; END IF;
      IF _old.total_amount <> (r->>'total_amount')::bigint OR _old.write_date <> (r->>'write_date')::date THEN _diff := _diff + 1; END IF;
      UPDATE public.tax_invoices SET
          nts_send_date = coalesce(nullif(r->>'nts_send_date', '')::date, nts_send_date),
          issue_date = coalesce(issue_date, nullif(r->>'issue_date', '')::date),
          counterparty_email = coalesce(counterparty_email, public._tax_text(r->>'counterparty_email', 100)),
          raw_summary = raw_summary || _raw
       WHERE id = _old.id;
      _dup := _dup + 1;
      CONTINUE;
    END IF;

    _new := _new + 1;
    IF jsonb_typeof(r->'items') = 'array' THEN
      _n := 0;
      FOR it IN SELECT value FROM jsonb_array_elements(r->'items') LIMIT 99 LOOP
        _n := _n + 1;
        INSERT INTO public.tax_invoice_items (invoice_id, line_no, item_date, name, spec, quantity, unit_price, supply_amount, vat_amount, note)
        VALUES (_id, _n, nullif(it->>'item_date', '')::date, public._tax_text(it->>'name', 200), public._tax_text(it->>'spec', 100), nullif(it->>'quantity', '')::numeric,
                nullif(it->>'unit_price', '')::numeric, nullif(it->>'supply_amount', '')::bigint, nullif(it->>'vat_amount', '')::bigint, public._tax_text(it->>'note', 200));
      END LOOP;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('inserted', _new, 'duplicate', _dup, 'other_side', _other, 'changed', _diff);
END $$;

-- ── 6) 매입·지출과 잇기 ───────────────────────────────────────
CREATE OR REPLACE FUNCTION public._tax_take_purchase_invoice(p_invoice uuid)
RETURNS public.tax_invoices LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _i public.tax_invoices;
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '세금계산서를 정리할 권한이 없어요'; END IF;
  SELECT * INTO _i FROM public.tax_invoices WHERE id = p_invoice FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '세금계산서를 찾지 못했어요. 화면을 새로 열어 주세요'; END IF;
  IF _i.direction <> 'purchase' THEN RAISE EXCEPTION '매입 세금계산서만 매입·지출과 이을 수 있어요'; END IF;
  IF _i.reconcile_status = 'ignored' THEN RAISE EXCEPTION '제외한 세금계산서예요. 「제외 취소」를 먼저 눌러 주세요'; END IF;
  PERFORM public._tax_open_check(_i.write_date, '세금계산서 정리는');
  RETURN _i;
END $$;

-- 얼마를 이을지: 계산서와 기록에 남은 금액 중 작은 쪽. 음수(수정세금계산서)는 반품·음수 지출하고만 잇는다
CREATE OR REPLACE FUNCTION public._tax_allocate(p_invoice public.tax_invoices, p_type text, p_target uuid, p_total bigint, p_amount bigint)
RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _left bigint; _tleft bigint; _amt bigint; _s int := sign(p_invoice.total_amount);
BEGIN
  IF _s = 0 OR p_total = 0 THEN RAISE EXCEPTION '0원이라 이을 수 없어요'; END IF;
  IF sign(p_total) <> _s THEN
    RAISE EXCEPTION '%', CASE WHEN _s < 0 THEN '음수(수정) 세금계산서는 반품이나 음수 지출하고만 이을 수 있어요' ELSE '반품·음수 기록은 음수(수정) 세금계산서하고만 이을 수 있어요' END;
  END IF;
  IF EXISTS (SELECT 1 FROM public.tax_invoice_links WHERE invoice_id = p_invoice.id AND target_type = p_type AND target_id = p_target) THEN RAISE EXCEPTION '이미 이어져 있어요'; END IF;
  SELECT p_invoice.total_amount - coalesce(sum(allocated_amount), 0) INTO _left FROM public.tax_invoice_links WHERE invoice_id = p_invoice.id;
  SELECT p_total - coalesce(sum(allocated_amount), 0) INTO _tleft FROM public.tax_invoice_links WHERE target_type = p_type AND target_id = p_target;
  IF _left * _s <= 0 THEN RAISE EXCEPTION '이 세금계산서는 금액이 모두 이어져 있어요'; END IF;
  IF _tleft * _s <= 0 THEN RAISE EXCEPTION '그 기록은 다른 세금계산서와 금액이 모두 이어져 있어요'; END IF;
  _amt := coalesce(p_amount, _s * least(_left * _s, _tleft * _s));
  IF _amt * _s <= 0 OR _amt * _s > least(_left * _s, _tleft * _s) THEN RAISE EXCEPTION '이을 금액이 남은 금액보다 커요'; END IF;
  RETURN _amt;
END $$;

CREATE OR REPLACE FUNCTION public.link_tax_invoice_to_purchase(p_invoice uuid, p_purchase uuid, p_amount bigint DEFAULT NULL, p_force boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _i public.tax_invoices := public._tax_take_purchase_invoice(p_invoice); _p public.purchases; _amt bigint; _id uuid; _pno text;
BEGIN
  SELECT * INTO _p FROM public.purchases WHERE id = p_purchase FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '매입을 찾지 못했어요. 지워졌는지 확인해 주세요'; END IF;
  PERFORM public._tax_open_check(_p.purchase_date, '매입의 세금계산서 연결은');
  _pno := coalesce(public._tax_biz_digits(_p.business_number), (SELECT public._tax_biz_digits(business_number) FROM public.vendors WHERE id = _p.vendor_id));
  IF NOT coalesce(p_force, false) AND _i.counterparty_id_type = 'biz_no' AND _pno IS NOT NULL AND _pno <> _i.counterparty_biz_no THEN
    RAISE EXCEPTION '세금계산서와 매입의 사업자번호가 달라요. 같은 거래가 맞는지 확인해 주세요' USING HINT = 'tax_party_mismatch';
  END IF;
  _amt := public._tax_allocate(_i, 'purchase', _p.id, CASE WHEN _p.is_return THEN -_p.total_amount ELSE _p.total_amount END, p_amount);
  INSERT INTO public.tax_invoice_links (invoice_id, target_type, target_id, allocated_amount, flagged_purchase, created_by_name)
  VALUES (_i.id, 'purchase', _p.id, _amt, NOT coalesce(_p.tax_invoice, false), public._actor_name(auth.uid())) RETURNING id INTO _id;
  IF NOT coalesce(_p.tax_invoice, false) THEN UPDATE public.purchases SET tax_invoice = true WHERE id = _p.id; END IF;
  IF _i.vendor_id IS NULL AND _p.vendor_id IS NOT NULL THEN UPDATE public.tax_invoices SET vendor_id = _p.vendor_id WHERE id = _i.id; END IF;
  RETURN jsonb_build_object('link_id', _id, 'allocated', _amt, 'status', (SELECT reconcile_status FROM public.tax_invoices WHERE id = _i.id));
END $$;

-- 월합산 한 장을 매입 여러 건과 한 번에 (하나라도 안 되면 모두 취소)
CREATE OR REPLACE FUNCTION public.link_tax_invoice_to_purchases(p_invoice uuid, p_purchases uuid[], p_force boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _p uuid; _r jsonb;
BEGIN
  IF coalesce(cardinality(p_purchases), 0) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION '이을 매입을 골라 주세요'; END IF;
  FOR _p IN SELECT DISTINCT x FROM unnest(p_purchases) x ORDER BY x LOOP
    _r := public.link_tax_invoice_to_purchase(p_invoice, _p, NULL, p_force);
  END LOOP;
  RETURN _r;
END $$;

-- 이미 적어 둔 지출(카드·영수증·통장)과 잇기: 같은 돈을 지출로 두 번 넣지 않게
CREATE OR REPLACE FUNCTION public.link_tax_invoice_to_expense(p_invoice uuid, p_expense uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _i public.tax_invoices := public._tax_take_purchase_invoice(p_invoice); _e public.expenses; _amt bigint; _id uuid;
BEGIN
  SELECT * INTO _e FROM public.expenses WHERE id = p_expense FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '지출을 찾지 못했어요. 지워졌는지 확인해 주세요'; END IF;
  PERFORM public._tax_open_check(_e.expense_date, '지출의 세금계산서 연결은');
  IF EXISTS (SELECT 1 FROM public.purchases WHERE expense_group = _e.receipt_group::text) THEN RAISE EXCEPTION '매입관리에서 들어온 지출이에요. 그 매입과 이어 주세요'; END IF;
  _amt := public._tax_allocate(_i, 'expense', _e.id, round(_e.amount)::bigint, NULL);
  INSERT INTO public.tax_invoice_links (invoice_id, target_type, target_id, allocated_amount, created_by_name)
  VALUES (_i.id, 'expense', _e.id, _amt, public._actor_name(auth.uid())) RETURNING id INTO _id;
  RETURN jsonb_build_object('link_id', _id, 'allocated', _amt, 'status', (SELECT reconcile_status FROM public.tax_invoices WHERE id = _i.id));
END $$;

-- 매입에 없는 일반 경비(전기·통신·임대료…)를 지출 한 줄로. p = {invoice_id, category, description, payment_method, branch, notes, force}
-- 날짜는 계산서 작성일, 금액·부가세는 계산서 그대로.
CREATE OR REPLACE FUNCTION public.create_expense_from_tax_invoice(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _i public.tax_invoices := public._tax_take_purchase_invoice(nullif(p->>'invoice_id', '')::uuid);
  _id uuid; _cat text := public._tax_text(p->>'category', 40); _norm text; _items text;
BEGIN
  IF _cat IS NULL THEN RAISE EXCEPTION '지출 분류를 골라 주세요'; END IF;
  IF _i.total_amount = 0 THEN RAISE EXCEPTION '0원 세금계산서는 지출로 넣을 수 없어요'; END IF;
  IF EXISTS (SELECT 1 FROM public.tax_invoice_links WHERE invoice_id = _i.id) THEN RAISE EXCEPTION '이미 매입이나 지출과 이어진 세금계산서예요'; END IF;
  -- 지출 날짜는 작성일과 같아서 _tax_take_purchase_invoice 가 이미 마감을 봤지만, 지출 쪽 말로도 한 번 더 막는다
  PERFORM public._tax_open_check(_i.write_date, '지출은');
  IF NOT coalesce((p->>'force')::boolean, false) THEN
    _norm := public._bank_norm_name(_i.counterparty_name);
    IF EXISTS (SELECT 1 FROM public.purchases b LEFT JOIN public.vendors v ON v.id = b.vendor_id
                WHERE b.total_amount = abs(_i.total_amount) AND b.is_return = (_i.total_amount < 0) AND b.purchase_date BETWEEN _i.write_date - 31 AND _i.write_date + 31
                  AND NOT EXISTS (SELECT 1 FROM public.tax_invoice_links l WHERE l.target_type = 'purchase' AND l.target_id = b.id)
                  AND (coalesce(public._tax_biz_digits(b.business_number), public._tax_biz_digits(v.business_number)) = _i.counterparty_biz_no OR public._bank_norm_name(coalesce(v.name, b.vendor_name)) = _norm)) THEN
      RAISE EXCEPTION '같은 거래처·금액의 매입이 매입관리에 있어요. 그 매입과 이어 주세요' USING HINT = 'tax_duplicate';
    END IF;
    IF EXISTS (SELECT 1 FROM public.expenses e
                WHERE round(e.amount) = _i.total_amount AND e.expense_date BETWEEN _i.write_date - 31 AND _i.write_date + 31
                  AND NOT EXISTS (SELECT 1 FROM public.tax_invoice_links l WHERE l.target_type = 'expense' AND l.target_id = e.id)
                  AND NOT EXISTS (SELECT 1 FROM public.purchases b WHERE b.expense_group = e.receipt_group::text)
                  AND (public._tax_biz_digits(e.business_number) = _i.counterparty_biz_no OR public._bank_norm_name(e.vendor) = _norm)) THEN
      RAISE EXCEPTION '같은 거래처·금액의 지출이 이미 있어요. 그 지출과 이어 주세요' USING HINT = 'tax_duplicate';
    END IF;
  END IF;
  SELECT left(string_agg(name, ', ' ORDER BY line_no), 200) INTO _items FROM public.tax_invoice_items WHERE invoice_id = _i.id AND name IS NOT NULL;
  INSERT INTO public.expenses (expense_date, vendor, business_number, category, description, amount, vat, payment_method, branch, notes, source, receipt_group, created_by)
  VALUES (_i.write_date, _i.counterparty_name, CASE WHEN _i.counterparty_id_type = 'biz_no' THEN _i.counterparty_biz_no END, _cat,
          coalesce(public._tax_text(p->>'description', 200), _items, _i.counterparty_name), _i.total_amount, _i.vat_amount,
          public._tax_text(p->>'payment_method', 20), public._tax_text(p->>'branch', 20), public._tax_text(p->>'notes', 200), 'tax_invoice', gen_random_uuid(), auth.uid())
  RETURNING id INTO _id;
  INSERT INTO public.tax_invoice_links (invoice_id, target_type, target_id, allocated_amount, created_expense, created_by_name)
  VALUES (_i.id, 'expense', _id, _i.total_amount, true, public._actor_name(auth.uid()));
  RETURN _id;
END $$;

-- 연결 풀기: 이 연결이 켠 「계산서 받음」만 끄고, 이 연결이 만든 지출은 같이 지운다 (남겨 두면 다시 등록할 때 두 번 잡힌다)
CREATE OR REPLACE FUNCTION public.unlink_tax_invoice_link(p_link uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _l public.tax_invoice_links; _i public.tax_invoices; _d date; _heir uuid;
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '세금계산서를 정리할 권한이 없어요'; END IF;
  SELECT * INTO _l FROM public.tax_invoice_links WHERE id = p_link;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 풀린 연결이에요'; END IF;
  -- 잇는 쪽과 같은 순서(계산서 → 기록)로 잠근다
  SELECT * INTO _i FROM public.tax_invoices WHERE id = _l.invoice_id FOR UPDATE;
  PERFORM public._tax_open_check(_i.write_date, '세금계산서 정리는');
  IF _l.target_type = 'purchase' THEN SELECT purchase_date INTO _d FROM public.purchases WHERE id = _l.target_id FOR UPDATE;
  ELSIF _l.target_type = 'expense' THEN SELECT expense_date INTO _d FROM public.expenses WHERE id = _l.target_id FOR UPDATE; END IF;
  PERFORM public._tax_open_check(_d, CASE WHEN _l.target_type = 'purchase' THEN '매입의 세금계산서 연결은' ELSE '지출의 세금계산서 연결은' END);
  DELETE FROM public.tax_invoice_links WHERE id = _l.id;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 풀린 연결이에요'; END IF;
  IF _l.flagged_purchase THEN
    -- 같은 매입에 다른 계산서가 남아 있으면 표시를 넘겨주고, 없으면 원래대로 끈다
    SELECT id INTO _heir FROM public.tax_invoice_links WHERE target_type = 'purchase' AND target_id = _l.target_id ORDER BY created_at, id LIMIT 1;
    IF _heir IS NOT NULL THEN UPDATE public.tax_invoice_links SET flagged_purchase = true WHERE id = _heir;
    ELSE UPDATE public.purchases SET tax_invoice = false WHERE id = _l.target_id; END IF;
  END IF;
  IF _l.created_expense THEN DELETE FROM public.expenses WHERE id = _l.target_id; END IF;
  RETURN jsonb_build_object('invoice_id', _i.id, 'deleted_expense', _l.created_expense, 'status', (SELECT reconcile_status FROM public.tax_invoices WHERE id = _i.id));
END $$;

-- ── 7) 제외 · 매출 고객 고르기 ────────────────────────────────
CREATE OR REPLACE FUNCTION public.ignore_tax_invoice(p_invoice uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _i public.tax_invoices; _why text := public._tax_text(p_reason, 200);
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '세금계산서를 정리할 권한이 없어요'; END IF;
  IF _why IS NULL OR length(_why) < 2 THEN RAISE EXCEPTION '제외하는 이유를 적어 주세요'; END IF;
  SELECT * INTO _i FROM public.tax_invoices WHERE id = p_invoice FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '세금계산서를 찾지 못했어요. 화면을 새로 열어 주세요'; END IF;
  PERFORM public._tax_open_check(_i.write_date, '세금계산서 정리는');
  IF EXISTS (SELECT 1 FROM public.tax_invoice_links WHERE invoice_id = _i.id) THEN RAISE EXCEPTION '이어진 매입·지출이 있어요. 연결을 먼저 풀어 주세요'; END IF;
  UPDATE public.tax_invoices SET reconcile_status = 'ignored', ignore_reason = _why WHERE id = _i.id;
END $$;

CREATE OR REPLACE FUNCTION public.unignore_tax_invoice(p_invoice uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _i public.tax_invoices;
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '세금계산서를 정리할 권한이 없어요'; END IF;
  SELECT * INTO _i FROM public.tax_invoices WHERE id = p_invoice FOR UPDATE;
  IF NOT FOUND OR _i.reconcile_status <> 'ignored' THEN RAISE EXCEPTION '제외한 세금계산서가 아니에요'; END IF;
  PERFORM public._tax_open_check(_i.write_date, '세금계산서 정리는');
  UPDATE public.tax_invoices SET reconcile_status = 'unmatched', ignore_reason = NULL WHERE id = _i.id;
END $$;

-- 매출 계산서가 어느 고객 것인지 (비교할 때만 쓰고 원장·미수금은 바뀌지 않는다). null 이면 고객을 뗀다
CREATE OR REPLACE FUNCTION public.set_tax_invoice_customer(p_invoice uuid, p_customer uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _i public.tax_invoices;
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '세금계산서를 정리할 권한이 없어요'; END IF;
  SELECT * INTO _i FROM public.tax_invoices WHERE id = p_invoice FOR UPDATE;
  IF NOT FOUND OR _i.direction <> 'sales' THEN RAISE EXCEPTION '매출 세금계산서에만 고객을 정할 수 있어요'; END IF;
  IF p_customer IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.customers WHERE id = p_customer) THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF;
  PERFORM public._tax_open_check(_i.write_date, '세금계산서 정리는');
  UPDATE public.tax_invoices SET customer_id = p_customer WHERE id = _i.id;
END $$;

-- ── 8) 매출 비교: 고객·과세 구분별 [거래 원장 매출] vs [홈택스 매출 계산서] ──
-- 원장 쪽은 부가세 집계(vat_summary)와 같은 줄. 미수 함께(bill_to) 고객의 계산서는 대표 장부로 모은다.
CREATE OR REPLACE FUNCTION public.tax_sales_compare(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date := public.ledger_switch_date();
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 1년 넘게는 볼 수 없어요'; END IF;
  RETURN coalesce((
    WITH led AS (
      SELECT l.customer_id cid, coalesce(l.tax_type, CASE WHEN coalesce(l.vat_amount, 0) <> 0 THEN '과세' ELSE '영세' END) tt,
             sum(coalesce(l.supply_amount, l.total_amount))::bigint supply, sum(coalesce(l.vat_amount, 0))::bigint vat, sum(l.total_amount)::bigint total
        FROM public.ledger_entries l
       WHERE l.kind = 'sale' AND coalesce(l.total_amount, 0) <> 0 AND l.entry_date BETWEEN p_from AND p_to
         AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
         AND coalesce(l.item_name, '') NOT LIKE '환불 지급%'
       GROUP BY 1, 2
    ), inv AS (
      SELECT coalesce(c.bill_to, i.customer_id) cid, i.tax_type tt, count(*)::int n,
             sum(i.supply_amount)::bigint supply, sum(i.vat_amount)::bigint vat, sum(i.total_amount)::bigint total
        FROM public.tax_invoices i LEFT JOIN public.customers c ON c.id = i.customer_id
       WHERE i.direction = 'sales' AND i.reconcile_status <> 'ignored' AND i.write_date BETWEEN p_from AND p_to
       GROUP BY 1, 2
    ), j AS (
      SELECT coalesce(led.cid, inv.cid) cid, coalesce(led.tt, inv.tt) tt, coalesce(led.supply, 0) l_supply, coalesce(led.vat, 0) l_vat, coalesce(led.total, 0) l_total,
             coalesce(inv.n, 0) i_n, coalesce(inv.supply, 0) i_supply, coalesce(inv.vat, 0) i_vat, coalesce(inv.total, 0) i_total
        FROM led FULL JOIN inv ON led.cid IS NOT DISTINCT FROM inv.cid AND led.tt = inv.tt
    )
    SELECT jsonb_agg(jsonb_build_object('customer_id', j.cid, 'customer', c.name, 'biz_no', public._tax_biz_digits(c.business_number), 'address', c.address, 'email', c.email,
             'tax_type', j.tt, 'ledger_supply', j.l_supply, 'ledger_vat', j.l_vat, 'ledger_total', j.l_total,
             'invoice_n', j.i_n, 'invoice_supply', j.i_supply, 'invoice_vat', j.i_vat, 'invoice_total', j.i_total)
             ORDER BY abs(j.l_total - j.i_total) DESC, c.name)
      FROM j LEFT JOIN public.customers c ON c.id = j.cid), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.tax_invoices_sales_status(), public._tax_invoice_refresh(uuid), public.tax_invoice_links_after(), public._tax_open_check(date, text),
  public.tax_target_deleted(), public.tax_linked_guard(), public._tax_take_purchase_invoice(uuid), public._tax_allocate(public.tax_invoices, text, uuid, bigint, bigint)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.upsert_hometax_invoices(jsonb, text), public.link_tax_invoice_to_purchase(uuid, uuid, bigint, boolean), public.link_tax_invoice_to_purchases(uuid, uuid[], boolean),
  public.link_tax_invoice_to_expense(uuid, uuid), public.create_expense_from_tax_invoice(jsonb), public.unlink_tax_invoice_link(uuid), public.ignore_tax_invoice(uuid, text),
  public.unignore_tax_invoice(uuid), public.set_tax_invoice_customer(uuid, uuid), public.tax_sales_compare(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_hometax_invoices(jsonb, text), public.link_tax_invoice_to_purchase(uuid, uuid, bigint, boolean), public.link_tax_invoice_to_purchases(uuid, uuid[], boolean),
  public.link_tax_invoice_to_expense(uuid, uuid), public.create_expense_from_tax_invoice(jsonb), public.unlink_tax_invoice_link(uuid), public.ignore_tax_invoice(uuid, text),
  public.unignore_tax_invoice(uuid), public.set_tax_invoice_customer(uuid, uuid), public.tax_sales_compare(date, date) TO authenticated;

-- ── 9) 다른 기능과 맞추기 ─────────────────────────────────────
-- 고객 합치기: 지금 있는 함수를 그대로 부르고 세금계산서의 고객만 먼저 옮긴다
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = '_merge_customers_before_tax') THEN
    ALTER FUNCTION public.merge_customers(uuid, uuid, text) RENAME TO _merge_customers_before_tax;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public._merge_customers_before_tax(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.merge_customers(p_src uuid, p_dst uuid, p_reason text DEFAULT NULL::text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _r jsonb; _n int := 0; _more jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION '관리자만 고객을 합칠 수 있어요'; END IF;
  IF p_src IS DISTINCT FROM p_dst AND EXISTS (SELECT 1 FROM public.customers WHERE id = p_dst) THEN
    UPDATE public.tax_invoices SET customer_id = p_dst WHERE customer_id = p_src;
    GET DIAGNOSTICS _n = ROW_COUNT;
  END IF;
  _r := public._merge_customers_before_tax(p_src, p_dst, p_reason);
  IF _n > 0 THEN
    _more := jsonb_build_object('tax_invoices.customer_id', _n);
    UPDATE public.customer_merge_log SET moved = coalesce(moved, '{}'::jsonb) || _more WHERE src_id = p_src AND dst_id = p_dst;
    _r := _r || _more;
  END IF;
  RETURN _r;
END $$;
REVOKE ALL ON FUNCTION public.merge_customers(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.merge_customers(uuid, uuid, text) TO service_role;

-- 휴지통: 세금계산서에서 만든 지출은 연결 없이 되살아나면 두 번 잡히므로 세금계산서 화면에서 다시 넣게 한다
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = '_trash_block_reason_before_tax') THEN
    ALTER FUNCTION public._trash_block_reason(bigint) RENAME TO _trash_block_reason_before_tax;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public._trash_block_reason(p_tx bigint)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(public._trash_block_reason_before_tax(p_tx),
    CASE WHEN EXISTS (SELECT 1 FROM public.deleted_rows d WHERE d.tx = p_tx AND d.table_name = 'expenses' AND d.data->>'source' = 'tax_invoice')
      THEN '세금계산서에서 등록한 지출이에요. 세무·마감 → 세금계산서에서 다시 등록해 주세요' END)
$$;
REVOKE ALL ON FUNCTION public._trash_block_reason_before_tax(bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._trash_block_reason(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._trash_block_reason(bigint) TO authenticated;

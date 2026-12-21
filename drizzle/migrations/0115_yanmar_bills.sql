-- 얀마 어음 · 조기결제 · 판매금융/융자금 (얀마 월 정산서 2단계)
--
-- 정산서 금액을 어음으로 끊은 뒤 만기 전에 미리 갚으면(조기결제) 얀마가 수수료를 돌려준다.
-- 얀마가 보내는 「조기결제 접수 양식」 엑셀을 화면에서 읽어 그대로 옮겨 둔다.
--  * yanmar_early_statements: 한 달·한 지점의 조기결제 내역 (수수료 합계 = 그 달 정산서 「조기결제수수료」)
--  * yanmar_bills: 어음 한 장 (매출월·기종·금액·어음번호·정상결제일·조기결제 제한일). 남은 금액으로 다시 끊은 수정어음은 parent_bill_id로 잇는다.
--    엑셀에 없는 어음은 직접 적고, 만기에 결제하면 settled_on을 적는다.
--  * yanmar_bill_payments: 어음을 미리 갚은 줄 (판매금융 · 융자금 · 현금, 날짜나 「8월」, 금액, 개월, 율, 수수료)
--  * yanmar_direct_payments(): 고객 거래 원장에 「융자금·판매금융」으로 적은 입금 (얀마로 바로 들어간 돈) — 얀마 쪽 숫자와 달별로 견준다.
-- 볼 수 있는 사람: 관리자·「세무·마감 조회」(_can_view_accounting). 쓰기는 아래 함수로만.
-- 실제 금액·어음번호는 데이터로만 들어가고 이 파일에는 없다.

CREATE TABLE IF NOT EXISTS public.yanmar_early_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch text NOT NULL CHECK (branch IN ('장흥', '강진')),
  statement_month date NOT NULL CHECK (statement_month = date_trunc('month', statement_month)::date),
  fee_total bigint NOT NULL DEFAULT 0,
  source_file text CHECK (char_length(source_file) <= 200),
  note text CHECK (char_length(note) <= 500),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (branch, statement_month)
);

CREATE TABLE IF NOT EXISTS public.yanmar_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch text NOT NULL CHECK (branch IN ('장흥', '강진')),
  sale_month date CHECK (sale_month IS NULL OR sale_month = date_trunc('month', sale_month)::date),
  items text CHECK (char_length(items) <= 200),
  amount bigint NOT NULL CHECK (amount > 0),
  bill_no text CHECK (bill_no IS NULL OR char_length(bill_no) BETWEEN 4 AND 40),
  bill_type text CHECK (char_length(bill_type) <= 20),
  issued_on date,
  due_on date,
  nominal_due_on date,
  early_limit_on date,
  parent_bill_id uuid REFERENCES public.yanmar_bills(id) ON DELETE SET NULL,
  statement_id uuid REFERENCES public.yanmar_early_statements(id) ON DELETE SET NULL,
  settled_on date,
  settled_note text CHECK (char_length(settled_note) <= 200),
  note text CHECK (char_length(note) <= 500),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS yanmar_bills_no_key ON public.yanmar_bills (branch, bill_no) WHERE bill_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS yanmar_bills_due_idx ON public.yanmar_bills (due_on);
CREATE INDEX IF NOT EXISTS yanmar_bills_parent_idx ON public.yanmar_bills (parent_bill_id) WHERE parent_bill_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.yanmar_bill_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id uuid NOT NULL REFERENCES public.yanmar_bills(id) ON DELETE CASCADE,
  statement_id uuid REFERENCES public.yanmar_early_statements(id) ON DELETE CASCADE,
  line_no integer NOT NULL DEFAULT 1,
  method text NOT NULL CHECK (method IN ('판매금융', '융자금', '현금', '기타')),
  paid_on date,
  paid_label text CHECK (char_length(paid_label) <= 20),
  amount bigint NOT NULL CHECK (amount > 0),
  months integer,
  rate numeric(8, 5),
  fee bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS yanmar_bill_payments_bill_idx ON public.yanmar_bill_payments (bill_id, line_no);
CREATE INDEX IF NOT EXISTS yanmar_bill_payments_statement_idx ON public.yanmar_bill_payments (statement_id);

ALTER TABLE public.yanmar_early_statements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.yanmar_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.yanmar_bill_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.yanmar_early_statements, public.yanmar_bills, public.yanmar_bill_payments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.yanmar_early_statements, public.yanmar_bills, public.yanmar_bill_payments TO authenticated;
GRANT ALL ON public.yanmar_early_statements, public.yanmar_bills, public.yanmar_bill_payments TO service_role;
DROP POLICY IF EXISTS "Accounting reads yanmar early statements" ON public.yanmar_early_statements;
CREATE POLICY "Accounting reads yanmar early statements" ON public.yanmar_early_statements FOR SELECT TO authenticated
  USING ((SELECT public._can_view_accounting()));
DROP POLICY IF EXISTS "Accounting reads yanmar bills" ON public.yanmar_bills;
CREATE POLICY "Accounting reads yanmar bills" ON public.yanmar_bills FOR SELECT TO authenticated
  USING ((SELECT public._can_view_accounting()));
DROP POLICY IF EXISTS "Accounting reads yanmar bill payments" ON public.yanmar_bill_payments;
CREATE POLICY "Accounting reads yanmar bill payments" ON public.yanmar_bill_payments FOR SELECT TO authenticated
  USING ((SELECT public._can_view_accounting()));

DROP TRIGGER IF EXISTS yanmar_early_statements_updated_at ON public.yanmar_early_statements;
CREATE TRIGGER yanmar_early_statements_updated_at BEFORE UPDATE ON public.yanmar_early_statements
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS yanmar_bills_updated_at ON public.yanmar_bills;
CREATE TRIGGER yanmar_bills_updated_at BEFORE UPDATE ON public.yanmar_bills
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS trg_audit ON public.yanmar_early_statements;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.yanmar_early_statements
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.yanmar_bills;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.yanmar_bills
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.yanmar_bill_payments;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.yanmar_bill_payments
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 조기결제 내역 한 장 넣기 (권한 확인 없는 안쪽 함수: 화면은 아래 save_yanmar_early_statement로만 부른다)
--  * 같은 달·같은 지점 내역이 있으면 replace가 켜져 있을 때만 그 내역의 조기결제 줄을 바꿔 넣는다
--  * 어음은 어음번호로 찾아 있으면 고치고(만기 결제 표시는 그대로) 없으면 만든다
--  * 수정어음은 원래 어음에 이어(parent_bill_id) 새 어음으로 만든다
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

  SELECT id INTO _sid FROM public.yanmar_early_statements WHERE branch = _branch AND statement_month = _month;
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

CREATE OR REPLACE FUNCTION public.save_yanmar_early_statement(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 조기결제 내역을 넣을 수 있어요'; END IF;
  RETURN public._save_yanmar_early_statement(p);
END $$;

-- 조기결제 내역 지우기: 그 내역의 조기결제 줄과, 그 내역이 들여온 어음(다른 줄이 없고 만기 결제 표시도 없는 것)을 같이 지운다
CREATE OR REPLACE FUNCTION public.delete_yanmar_early_statement(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 조기결제 내역을 지울 수 있어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.yanmar_early_statements WHERE id = p_id) THEN RAISE EXCEPTION '이미 지운 내역이에요'; END IF;
  DELETE FROM public.yanmar_bill_payments WHERE statement_id = p_id;
  DELETE FROM public.yanmar_bills b
   WHERE b.statement_id = p_id AND b.settled_on IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.yanmar_bill_payments x WHERE x.bill_id = b.id);
  DELETE FROM public.yanmar_early_statements WHERE id = p_id;
END $$;

-- 어음 직접 적기 · 고치기 (엑셀에 없는 어음)
CREATE OR REPLACE FUNCTION public.save_yanmar_bill(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _id uuid := nullif(p->>'id', '')::uuid;
  _branch text := nullif(p->>'branch', '');
  _amount bigint := coalesce(nullif(p->>'amount', '')::numeric, 0)::bigint;
  _no text := nullif(btrim(p->>'bill_no'), '');
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 어음을 적을 수 있어요'; END IF;
  IF _branch IS NULL OR _branch NOT IN ('장흥', '강진') THEN RAISE EXCEPTION '지점(장흥·강진)을 골라 주세요'; END IF;
  IF _amount <= 0 THEN RAISE EXCEPTION '어음 금액을 적어 주세요'; END IF;
  IF _no IS NOT NULL AND char_length(_no) NOT BETWEEN 4 AND 40 THEN RAISE EXCEPTION '어음번호는 4~40자로 적어 주세요'; END IF;
  IF _no IS NOT NULL AND EXISTS (SELECT 1 FROM public.yanmar_bills WHERE branch = _branch AND bill_no = _no AND id IS DISTINCT FROM _id) THEN
    RAISE EXCEPTION '같은 어음번호가 이미 있어요';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.yanmar_bills (branch, sale_month, items, amount, bill_no, bill_type, issued_on, due_on, early_limit_on, note, settled_on, settled_note)
    VALUES (_branch, date_trunc('month', nullif(p->>'sale_month', '')::date)::date, left(nullif(btrim(p->>'items'), ''), 200), _amount, _no,
            left(nullif(btrim(p->>'bill_type'), ''), 20), nullif(p->>'issued_on', '')::date, nullif(p->>'due_on', '')::date,
            nullif(p->>'early_limit_on', '')::date, left(nullif(btrim(p->>'note'), ''), 500), nullif(p->>'settled_on', '')::date,
            left(nullif(btrim(p->>'settled_note'), ''), 200))
    RETURNING id INTO _id;
  ELSE
    UPDATE public.yanmar_bills SET branch = _branch,
      sale_month = date_trunc('month', nullif(p->>'sale_month', '')::date)::date, items = left(nullif(btrim(p->>'items'), ''), 200),
      amount = _amount, bill_no = _no, bill_type = left(nullif(btrim(p->>'bill_type'), ''), 20),
      issued_on = nullif(p->>'issued_on', '')::date, due_on = nullif(p->>'due_on', '')::date, early_limit_on = nullif(p->>'early_limit_on', '')::date,
      note = left(nullif(btrim(p->>'note'), ''), 500), settled_on = nullif(p->>'settled_on', '')::date,
      settled_note = left(nullif(btrim(p->>'settled_note'), ''), 200)
    WHERE id = _id;
    IF NOT FOUND THEN RAISE EXCEPTION '어음을 찾지 못했어요 (이미 지웠을 수 있어요)'; END IF;
  END IF;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.delete_yanmar_bill(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 어음을 지울 수 있어요'; END IF;
  IF EXISTS (SELECT 1 FROM public.yanmar_bill_payments WHERE bill_id = p_id) THEN
    RAISE EXCEPTION '조기결제 내역이 붙은 어음이에요. 그 달 조기결제 내역을 지우면 같이 정리돼요';
  END IF;
  IF EXISTS (SELECT 1 FROM public.yanmar_bills WHERE parent_bill_id = p_id) THEN RAISE EXCEPTION '수정어음이 이어진 어음이에요. 수정어음부터 지워 주세요'; END IF;
  DELETE FROM public.yanmar_bills WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지운 어음이에요'; END IF;
END $$;

-- 만기에 결제함 표시 (p_on이 비면 표시를 지운다)
CREATE OR REPLACE FUNCTION public.set_yanmar_bill_settled(p_id uuid, p_on date, p_note text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 어음을 고칠 수 있어요'; END IF;
  UPDATE public.yanmar_bills SET settled_on = p_on, settled_note = CASE WHEN p_on IS NULL THEN NULL ELSE left(nullif(btrim(p_note), ''), 200) END WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION '어음을 찾지 못했어요'; END IF;
END $$;

-- 고객 거래 원장에 「융자금·판매금융」으로 적은 입금 (얀마로 바로 들어간 돈)
CREATE OR REPLACE FUNCTION public.yanmar_direct_payments(p_from date, p_to date)
RETURNS TABLE (paid_date date, method text, amount bigint, customer_id uuid, customer_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT fp.paid_date, fp.method, fp.amount::bigint, fr.customer_id, c.name
    FROM public.finance_payments fp
    JOIN public.finance_records fr ON fr.id = fp.finance_id
    LEFT JOIN public.customers c ON c.id = fr.customer_id
   WHERE public._can_view_accounting() AND NOT coalesce(fp.is_discount, false)
     AND fp.method IN ('융자금', '판매금융') AND fp.paid_date BETWEEN p_from AND p_to
   ORDER BY fp.paid_date DESC, fp.created_at DESC
   LIMIT 3000
$$;

REVOKE ALL ON FUNCTION public._save_yanmar_early_statement(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_yanmar_early_statement(jsonb), public.delete_yanmar_early_statement(uuid), public.save_yanmar_bill(jsonb),
  public.delete_yanmar_bill(uuid), public.set_yanmar_bill_settled(uuid, date, text), public.yanmar_direct_payments(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_yanmar_early_statement(jsonb), public.delete_yanmar_early_statement(uuid), public.save_yanmar_bill(jsonb),
  public.delete_yanmar_bill(uuid), public.set_yanmar_bill_settled(uuid, date, text), public.yanmar_direct_payments(date, date) TO authenticated;

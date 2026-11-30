-- 미수금 관리: 천년경영(신천년) 미수와 앱 미수금을 맞추고, 손님의 입금 약속을 기록한다.

-- 1) 천년경영 미수 = 고객마다 앱 미수금 1건 (source_type 'ledger')
--    amount = 천년경영 잔액 + 이 건에 기록된 입금 중 원장 기준일까지의 것 → 남은 돈 = 천년경영 잔액 − 기준일 뒤 앱 입금
ALTER TABLE public.finance_records
  ADD COLUMN IF NOT EXISTS mj_balance bigint,
  ADD COLUMN IF NOT EXISTS merged_into uuid REFERENCES public.finance_records(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS finance_records_one_ledger_per_customer
  ON public.finance_records (customer_id) WHERE source_type = 'ledger';
CREATE INDEX IF NOT EXISTS finance_payments_finance_id_idx ON public.finance_payments (finance_id);

-- 2) 언제 어느 원장 기준으로 맞췄는지
CREATE TABLE IF NOT EXISTS public.mj_receivable_syncs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  as_of date NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  synced_by uuid DEFAULT auth.uid(),
  synced_by_name text,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS mj_receivable_syncs_at_idx ON public.mj_receivable_syncs (synced_at DESC);
GRANT SELECT, INSERT ON public.mj_receivable_syncs TO authenticated;
GRANT ALL ON public.mj_receivable_syncs TO service_role;
ALTER TABLE public.mj_receivable_syncs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read mj syncs" ON public.mj_receivable_syncs FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));
CREATE POLICY "Staff insert mj syncs" ON public.mj_receivable_syncs FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_staff((SELECT auth.uid()))));

-- 3) 맞추기: p = {"as_of": "2026-11-26", "merge": [finance_id, ...]}
--    merge = 천년경영에 이미 들어간 앱 미수금 → 천년경영 미수 건으로 합친다 (기준일 뒤 입금은 옮긴다)
CREATE OR REPLACE FUNCTION public.sync_mj_receivables(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _d date;
  _fid uuid;
  _r public.finance_records;
  _lid uuid;
  _b record;
  _pre bigint; _all bigint; _amt bigint; _last date;
  _n int;
  _merged int := 0; _moved int := 0; _created int := 0; _updated int := 0;
  _summary jsonb;
BEGIN
  IF _uid IS NULL OR NOT (public.has_role(_uid, 'admin'::public.app_role) OR public.has_permission(_uid, 'manage_receivables')) THEN
    RAISE EXCEPTION '미수금 관리 권한이 있어야 맞출 수 있어요';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('sync_mj_receivables'));
  SELECT max(entry_date) INTO _d FROM public.ledger_entries WHERE book = 'new';
  IF _d IS NULL THEN RAISE EXCEPTION '가져온 신천년 원장이 없어요'; END IF;
  IF (p->>'as_of')::date IS DISTINCT FROM _d THEN
    RAISE EXCEPTION '원장이 그사이 바뀌었어요 (기준일 %). 창을 닫고 다시 열어 주세요', _d;
  END IF;

  FOR _fid IN SELECT (jsonb_array_elements_text(coalesce(p->'merge', '[]'::jsonb)))::uuid LOOP
    SELECT * INTO _r FROM public.finance_records WHERE id = _fid FOR UPDATE;
    IF NOT FOUND OR _r.record_type <> 'receivable' OR _r.source_type = 'ledger' OR _r.is_paid OR _r.customer_id IS NULL THEN CONTINUE; END IF;
    -- 신천년 원장이 있는 손님만 (없으면 합칠 곳이 없다)
    IF NOT EXISTS (SELECT 1 FROM public.ledger_entries WHERE book = 'new' AND customer_id = _r.customer_id) THEN CONTINUE; END IF;
    SELECT id INTO _lid FROM public.finance_records WHERE customer_id = _r.customer_id AND source_type = 'ledger';
    IF _lid IS NULL THEN
      INSERT INTO public.finance_records (record_type, source_type, customer_id, amount, paid_amount, is_paid, notes, created_by, updated_by, assignee, due_date)
      VALUES ('receivable', 'ledger', _r.customer_id, 0, 0, false, '천년경영 미수', _uid, _uid, _r.assignee, _r.due_date)
      RETURNING id INTO _lid;
      _created := _created + 1;
    ELSE
      UPDATE public.finance_records SET assignee = coalesce(assignee, _r.assignee), due_date = coalesce(due_date, _r.due_date)
       WHERE id = _lid AND (assignee IS NULL AND _r.assignee IS NOT NULL OR due_date IS NULL AND _r.due_date IS NOT NULL);
    END IF;
    UPDATE public.finance_payments SET finance_id = _lid WHERE finance_id = _fid AND paid_date > _d;
    GET DIAGNOSTICS _n = ROW_COUNT;
    _moved := _moved + _n;
    UPDATE public.finance_records
       SET paid_amount = coalesce((SELECT sum(amount) FROM public.finance_payments WHERE finance_id = _fid), 0),
           is_paid = true, merged_into = _lid, updated_by = _uid,
           notes = left(concat_ws(' · ', nullif(notes, ''), '천년경영 미수로 합침 (' || to_char(_d, 'YYYY-MM-DD') || ' 원장)'), 500)
     WHERE id = _fid;
    _merged := _merged + 1;
  END LOOP;

  FOR _b IN
    SELECT coalesce(m.customer_id, f.customer_id) AS cid, coalesce(m.balance, 0)::bigint AS bal, f.id AS fid
      FROM (SELECT customer_id, balance FROM public.mj_receivables() WHERE customer_id IS NOT NULL) m
      FULL JOIN (SELECT id, customer_id FROM public.finance_records WHERE source_type = 'ledger') f ON f.customer_id = m.customer_id
  LOOP
    IF _b.fid IS NULL THEN
      IF _b.bal <= 0 THEN CONTINUE; END IF;
      INSERT INTO public.finance_records (record_type, source_type, customer_id, amount, paid_amount, is_paid, mj_balance, notes, created_by, updated_by)
      VALUES ('receivable', 'ledger', _b.cid, _b.bal, 0, false, _b.bal, '천년경영 미수', _uid, _uid);
      _created := _created + 1;
      CONTINUE;
    END IF;
    SELECT coalesce(sum(amount) FILTER (WHERE paid_date <= _d), 0), coalesce(sum(amount), 0), max(paid_date)
      INTO _pre, _all, _last FROM public.finance_payments WHERE finance_id = _b.fid;
    _amt := greatest(_b.bal, 0) + _pre;
    UPDATE public.finance_records
       SET amount = _amt, paid_amount = _all, is_paid = (_amt - _all) <= 0, mj_balance = _b.bal, paid_date = _last, updated_by = _uid
     WHERE id = _b.fid
       AND (amount, paid_amount, is_paid, mj_balance) IS DISTINCT FROM (_amt, _all, (_amt - _all) <= 0, _b.bal);
    IF FOUND THEN _updated := _updated + 1; END IF;
  END LOOP;

  SELECT jsonb_build_object(
    'as_of', _d, 'created', _created, 'updated', _updated, 'merged', _merged, 'moved_payments', _moved,
    'customers', count(*) FILTER (WHERE NOT is_paid),
    'outstanding', coalesce(sum(amount - paid_amount) FILTER (WHERE NOT is_paid), 0))
    INTO _summary FROM public.finance_records WHERE source_type = 'ledger';
  INSERT INTO public.mj_receivable_syncs (as_of, synced_by_name, summary) VALUES (_d, public.my_employee_name(), _summary);
  RETURN _summary;
END $$;
REVOKE ALL ON FUNCTION public.sync_mj_receivables(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_mj_receivables(jsonb) TO authenticated;

-- 4) 입금 약속: 손님이 언제까지 얼마를 주기로 했는지
CREATE TABLE IF NOT EXISTS public.receivable_promises (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  promised_on date NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  note text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'cancelled', 'moved')),
  made_on date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Seoul')::date),
  created_by uuid DEFAULT auth.uid(),
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS receivable_promises_due_idx ON public.receivable_promises (promised_on);
CREATE INDEX IF NOT EXISTS receivable_promises_customer_idx ON public.receivable_promises (customer_id, promised_on);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.receivable_promises TO authenticated;
GRANT ALL ON public.receivable_promises TO service_role;
ALTER TABLE public.receivable_promises ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read promises" ON public.receivable_promises FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));
CREATE POLICY "Staff add promises" ON public.receivable_promises FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_staff((SELECT auth.uid()))));
CREATE POLICY "Staff edit promises" ON public.receivable_promises FOR UPDATE TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_staff((SELECT auth.uid()))));
CREATE POLICY "Creator or admin delete promises" ON public.receivable_promises FOR DELETE TO authenticated
  USING (created_by = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

CREATE OR REPLACE FUNCTION public.receivable_promises_stamp()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
    NEW.created_by_name := coalesce(public.my_employee_name(), NEW.created_by_name);
  ELSE
    NEW.created_by := OLD.created_by;
    NEW.created_by_name := OLD.created_by_name;
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS receivable_promises_stamp ON public.receivable_promises;
CREATE TRIGGER receivable_promises_stamp BEFORE INSERT OR UPDATE ON public.receivable_promises
  FOR EACH ROW EXECUTE FUNCTION public.receivable_promises_stamp();
DROP TRIGGER IF EXISTS trg_audit ON public.receivable_promises;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.receivable_promises
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 5) 고객 합치기: 약속도 옮기고, 두 고객 모두 천년경영 미수 건이 있으면 하나로 (입금은 남는 쪽으로)
CREATE OR REPLACE FUNCTION public.merge_customers(p_src uuid, p_dst uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  src customers%ROWTYPE; dst customers%ROWTYPE;
  moved jsonb := '{}'::jsonb; n int;
  r record;
  src_l uuid; dst_l uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION '관리자만 고객을 합칠 수 있어요'; END IF;
  IF p_src = p_dst THEN RAISE EXCEPTION '같은 고객이에요'; END IF;
  SELECT * INTO src FROM customers WHERE id = p_src FOR UPDATE;
  SELECT * INTO dst FROM customers WHERE id = p_dst FOR UPDATE;
  IF src.id IS NULL OR dst.id IS NULL THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF;
  IF src.user_id IS NOT NULL AND dst.user_id IS NOT NULL THEN RAISE EXCEPTION '두 고객 모두 앱 계정이 연결돼 있어요'; END IF;
  SELECT id INTO src_l FROM finance_records WHERE customer_id = p_src AND source_type = 'ledger';
  SELECT id INTO dst_l FROM finance_records WHERE customer_id = p_dst AND source_type = 'ledger';
  IF src_l IS NOT NULL AND dst_l IS NOT NULL THEN
    UPDATE finance_payments SET finance_id = dst_l WHERE finance_id = src_l;
    UPDATE finance_records SET merged_into = dst_l WHERE merged_into = src_l;
    UPDATE finance_records d SET assignee = coalesce(d.assignee, s.assignee), due_date = coalesce(d.due_date, s.due_date)
      FROM finance_records s WHERE d.id = dst_l AND s.id = src_l;
    DELETE FROM finance_records WHERE id = src_l;  -- 잔액은 다음 「천년경영 미수 맞추기」 때 합쳐진 원장으로 다시 계산
    moved := moved || jsonb_build_object('finance_records.ledger_merged', 1);
  END IF;
  FOR r IN SELECT * FROM (VALUES
    ('bank_deposits','customer_id'),('blade_sharpenings','customer_id'),('chat_rooms','related_customer_id'),('customer_drive_links','customer_id'),
    ('customer_legacy_codes','customer_id'),('documents','customer_id'),('finance_records','customer_id'),('insurance_repairs','customer_id'),
    ('ledger_entries','customer_id'),('machine_sales_history','from_customer_id'),('machine_sales_history','to_customer_id'),('machines','customer_id'),
    ('onsite_visits','customer_id'),('part_orders','customer_id'),('part_sales','customer_id'),('quotes','customer_id'),('repair_history','customer_id'),
    ('repair_logs','customer_id'),('tasks','related_customer_id'),('receivable_promises','customer_id')) AS t(tbl, col)
  LOOP
    IF to_regclass('public.' || r.tbl) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('UPDATE public.%I SET %I = $1 WHERE %I = $2', r.tbl, r.col, r.col) USING p_dst, p_src;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN moved := moved || jsonb_build_object(r.tbl || '.' || r.col, n); END IF;
  END LOOP;
  IF src.user_id IS NOT NULL THEN UPDATE customers SET user_id = NULL WHERE id = p_src; END IF;
  UPDATE customers SET
    phone = CASE WHEN coalesce(nullif(phone, ''), '') = '' THEN src.phone ELSE phone END,
    address = coalesce(nullif(address, ''), src.address),
    notes = CASE WHEN src.notes IS NULL OR src.notes = '' THEN notes ELSE concat_ws(E'\n', nullif(notes, ''), src.notes) END,
    user_id = coalesce(user_id, src.user_id)
  WHERE id = p_dst;
  INSERT INTO customer_merge_log (src_id, dst_id, src_row, moved, reason, merged_by)
    VALUES (p_src, p_dst, to_jsonb(src), moved, p_reason, auth.uid());
  DELETE FROM customers WHERE id = p_src;
  RETURN moved;
END $function$;

-- 손님 계정(anon)은 손대지 않는다
REVOKE ALL ON public.receivable_promises, public.mj_receivable_syncs FROM anon;

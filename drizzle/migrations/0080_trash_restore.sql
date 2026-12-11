-- 0080 휴지통: 지운 자료를 통째로(딸린 줄까지) 보관하고, 지운 사람(또는 관리자)이 되살린다.
-- 한 번에 지운 것(같은 트랜잭션)은 tx 로 묶여 한 묶음으로 되살아난다.
-- 되살리면 원래 id 그대로 다시 넣으므로 거래 원장·재고 트리거가 지울 때 되돌린 것을 다시 반영한다.

CREATE TABLE IF NOT EXISTS public.deleted_rows (
  id bigserial PRIMARY KEY,
  tx bigint NOT NULL DEFAULT txid_current(),
  table_name text NOT NULL,
  row_id text,
  data jsonb NOT NULL,
  deleted_by uuid DEFAULT auth.uid(),
  deleted_at timestamptz NOT NULL DEFAULT now(),
  legacy boolean NOT NULL DEFAULT false,
  restored_at timestamptz,
  restored_by uuid
);
CREATE INDEX IF NOT EXISTS deleted_rows_tx_idx ON public.deleted_rows (tx);
CREATE INDEX IF NOT EXISTS deleted_rows_at_idx ON public.deleted_rows (deleted_at DESC);
CREATE INDEX IF NOT EXISTS deleted_rows_row_idx ON public.deleted_rows (table_name, row_id);
CREATE INDEX IF NOT EXISTS deleted_rows_by_idx ON public.deleted_rows (deleted_by, deleted_at DESC);

ALTER TABLE public.deleted_rows ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin or own deleted rows read" ON public.deleted_rows;
CREATE POLICY "Admin or own deleted rows read" ON public.deleted_rows FOR SELECT TO authenticated
  USING (
    (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
    OR ((SELECT public.is_staff((SELECT auth.uid()))) AND deleted_by = (SELECT auth.uid()))
  );
REVOKE ALL ON public.deleted_rows FROM anon, authenticated;
GRANT SELECT ON public.deleted_rows TO authenticated;

-- 어떤 자료가 묶음의 「대표」인지 (작을수록 대표). 100 = 딸린 줄이라 혼자서는 목록에 안 보인다.
-- 되살릴 때도 이 순서로 넣는다 (부모 먼저).
CREATE OR REPLACE FUNCTION public._trash_priority(p_table text)
RETURNS int LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_table
    WHEN 'customers' THEN 1 WHEN 'machines' THEN 2 WHEN 'repairs' THEN 3 WHEN 'part_sales' THEN 4
    WHEN 'quotes' THEN 5 WHEN 'onsite_visits' THEN 6 WHEN 'insurance_repairs' THEN 7 WHEN 'purchases' THEN 8
    WHEN 'expenses' THEN 9 WHEN 'vendors' THEN 10 WHEN 'inventory' THEN 11 WHEN 'finance_records' THEN 12
    WHEN 'finance_payments' THEN 13 WHEN 'vendor_payments' THEN 14 WHEN 'receivable_promises' THEN 15
    WHEN 'repair_error_codes' THEN 16 WHEN 'machine_50h_services' THEN 17 WHEN 'customer_relations' THEN 18
    WHEN 'part_holds' THEN 19 WHEN 'machine_attachments' THEN 20
    ELSE 100 END
$$;

-- 지울 때 행 전체를 보관 (주민번호 칸은 남기지 않는다). 되살리는 중에 생기는 삭제는 보관하지 않는다.
CREATE OR REPLACE FUNCTION public.trash_capture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o jsonb;
BEGIN
  IF coalesce(current_setting('app.restoring', true), '') = 'on' THEN RETURN NULL; END IF;
  o := to_jsonb(OLD) - 'resident_number';
  INSERT INTO public.deleted_rows (table_name, row_id, data, deleted_by)
  VALUES (TG_TABLE_NAME, o->>'id', o, auth.uid());
  RETURN NULL;
END $$;

-- 고객을 지우면 천년경영 원장 줄이 같이 지워진다(cascade). 앱 줄은 되살릴 때 트리거가 다시 만들지만
-- 천년경영 줄은 다시 만들 수 없으므로 고객을 지우기 직전에 따로 보관한다.
CREATE OR REPLACE FUNCTION public.trash_capture_customer_ledger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF coalesce(current_setting('app.restoring', true), '') = 'on' THEN RETURN OLD; END IF;
  INSERT INTO public.deleted_rows (table_name, row_id, data, deleted_by)
  SELECT 'ledger_entries', l.id::text, to_jsonb(l), auth.uid()
    FROM public.ledger_entries l
   WHERE l.customer_id = OLD.id AND l.book <> 'app';
  RETURN OLD;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'customers','customer_legacy_codes','customer_relations','customer_drive_links','receivable_promises',
    'machines','machine_photos','machine_attachments','used_listings','machine_sales_history','machine_50h_services','machine_sale_costs',
    'repairs','repair_parts','repair_error_codes',
    'part_sales','part_sale_items',
    'quotes','quote_items','quote_part_items',
    'onsite_visits',
    'insurance_repairs','insurance_estimate_items','insurance_repair_photos',
    'expenses','finance_records','finance_payments',
    'inventory','vendors','vendor_payments',
    'part_holds','part_hold_items',
    'purchases','purchase_items','part_receipts','part_receipt_items'
  ] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_trash_capture ON public.%I', t);
      EXECUTE format('CREATE TRIGGER trg_trash_capture AFTER DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.trash_capture()', t);
    END IF;
  END LOOP;
END $$;

DROP TRIGGER IF EXISTS trg_trash_customer_ledger ON public.customers;
CREATE TRIGGER trg_trash_customer_ledger BEFORE DELETE ON public.customers
  FOR EACH ROW EXECUTE FUNCTION public.trash_capture_customer_ledger();

-- 변경 기록: 되살린 행은 「되살림」으로 남긴다
CREATE OR REPLACE FUNCTION public.audit_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  o jsonb; n jsonb; d jsonb := '{}'::jsonb; k text;
  skip text[] := ARRAY['updated_at','updated_by','created_at','resident_number','search_text','geocoded_address'];
BEGIN
  IF TG_OP = 'INSERT' THEN
    n := to_jsonb(NEW) - skip;
    INSERT INTO public.audit_log (table_name, row_id, action, changed, user_id)
    VALUES (TG_TABLE_NAME, n->>'id', CASE WHEN coalesce(current_setting('app.restoring', true), '') = 'on' THEN '되살림' ELSE '등록' END, n, auth.uid());
  ELSIF TG_OP = 'DELETE' THEN
    o := to_jsonb(OLD) - skip;
    INSERT INTO public.audit_log (table_name, row_id, action, changed, user_id) VALUES (TG_TABLE_NAME, o->>'id', '삭제', o, auth.uid());
  ELSE
    o := to_jsonb(OLD); n := to_jsonb(NEW);
    FOR k IN SELECT jsonb_object_keys(n) LOOP
      IF NOT (k = ANY (skip)) AND (o->k) IS DISTINCT FROM (n->k) THEN
        d := d || jsonb_build_object(k, jsonb_build_array(o->k, n->k));
      END IF;
    END LOOP;
    IF d = '{}'::jsonb THEN RETURN NULL; END IF;
    INSERT INTO public.audit_log (table_name, row_id, action, changed, user_id) VALUES (TG_TABLE_NAME, n->>'id', '수정', d, auth.uid());
  END IF;
  RETURN NULL;
END;
$function$;

-- 이 기능 전에 지운 것: 변경 기록(audit_log)에 남은 삭제를 옛 기록(legacy)으로 옮겨 둔다.
-- 딸린 줄(수리 부품 등)은 기록이 없어서 같이 돌아오지 않는다. 작업현황판·도면은 따로 되살리기가 있다.
INSERT INTO public.deleted_rows (tx, table_name, row_id, data, deleted_by, deleted_at, legacy)
SELECT -min(a.id) OVER (PARTITION BY a.at, a.user_id), a.table_name, a.row_id, a.changed, a.user_id, a.at, true
  FROM public.audit_log a
 WHERE a.action = '삭제' AND a.changed IS NOT NULL
   AND a.table_name NOT IN ('operation_rows', 'diagrams')
   AND NOT EXISTS (SELECT 1 FROM public.deleted_rows d WHERE d.legacy AND d.table_name = a.table_name AND d.row_id = a.row_id AND d.deleted_at = a.at);

-- 이 묶음을 여기서 되살릴 수 없는 이유 (없으면 NULL). 목록과 되살리기가 같은 규칙을 쓴다.
CREATE OR REPLACE FUNCTION public._trash_block_reason(p_tx bigint)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.deleted_rows d WHERE d.tx = p_tx
                  AND d.table_name IN ('purchases','purchase_items','part_receipts','part_receipt_items'))
      THEN '매입·입고를 지운 것은 여기서 되살릴 수 없어요. 매입관리에서 다시 등록해 주세요'
    WHEN EXISTS (SELECT 1 FROM public.deleted_rows d JOIN public.customer_merge_log m ON m.src_id::text = d.row_id
                  WHERE d.tx = p_tx AND d.table_name = 'customers')
      THEN '고객 합치기로 없어진 고객이에요. 합친 고객에 기록이 모두 옮겨져 있어요'
    WHEN EXISTS (SELECT 1 FROM public.deleted_rows d WHERE d.tx = p_tx AND d.table_name = 'finance_payments' AND d.data->>'origin_type' = 'slip')
      THEN '거래 입력을 지운 것은 여기서 되살릴 수 없어요. 거래 원장에서 다시 입력해 주세요'
    WHEN EXISTS (SELECT 1 FROM public.deleted_rows d WHERE d.tx = p_tx AND d.table_name = 'finance_payments' AND d.data->>'notes' LIKE '입금 문자 매칭%')
      THEN '입금 문자로 넣은 입금이에요. 미수금 관리 「입금 문자」에서 다시 승인해 주세요'
  END
$$;
REVOKE ALL ON FUNCTION public._trash_block_reason(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._trash_block_reason(bigint) TO authenticated;

-- 휴지통 목록: 한 번에 지운 묶음마다 한 줄 (내가 지운 것, 관리자는 전부 — RLS 그대로)
CREATE OR REPLACE FUNCTION public.trash_groups(p_before timestamptz DEFAULT NULL, p_limit int DEFAULT 50, p_kind text DEFAULT NULL)
RETURNS TABLE (tx bigint, deleted_at timestamptz, deleted_by uuid, legacy boolean, restored_at timestamptz, restored_by uuid,
               kind text, root_count int, roots jsonb, others jsonb, total int, blocked text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  WITH g AS (
    SELECT d.tx, min(d.deleted_at) AS deleted_at, (array_agg(d.deleted_by ORDER BY d.id))[1] AS deleted_by, bool_or(d.legacy) AS legacy,
           max(d.restored_at) AS restored_at, (array_agg(d.restored_by ORDER BY d.id) FILTER (WHERE d.restored_by IS NOT NULL))[1] AS restored_by,
           (array_agg(d.table_name ORDER BY public._trash_priority(d.table_name), d.id))[1] AS kind, count(*)::int AS total
      FROM public.deleted_rows d
     GROUP BY d.tx
  )
  SELECT g.tx, g.deleted_at, g.deleted_by, g.legacy, g.restored_at, g.restored_by, g.kind,
         (SELECT count(*)::int FROM public.deleted_rows d WHERE d.tx = g.tx AND d.table_name = g.kind),
         (SELECT jsonb_agg(jsonb_build_object('row_id', r.row_id, 'data', r.data) ORDER BY r.id)
            FROM (SELECT d.id, d.row_id, d.data FROM public.deleted_rows d WHERE d.tx = g.tx AND d.table_name = g.kind ORDER BY d.id LIMIT 20) r),
         (SELECT jsonb_object_agg(x.t, x.n) FROM (SELECT d.table_name AS t, count(*) AS n FROM public.deleted_rows d
            WHERE d.tx = g.tx AND d.table_name <> g.kind GROUP BY d.table_name) x),
         g.total,
         CASE WHEN g.restored_at IS NULL THEN public._trash_block_reason(g.tx) END
    FROM g
   WHERE public._trash_priority(g.kind) < 100
     AND (p_before IS NULL OR g.deleted_at < p_before)
     AND (p_kind IS NULL OR g.kind = p_kind)
   ORDER BY g.deleted_at DESC, g.tx DESC
   LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
$$;
REVOKE ALL ON FUNCTION public.trash_groups(timestamptz, int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trash_groups(timestamptz, int, text) TO authenticated;

-- 한 묶음을 되살린다. 지운 사람 본인 또는 관리자만. 부모부터 넣고, 연결된 자료가 아직 없으면 한 바퀴 더 돈다.
CREATE OR REPLACE FUNCTION public.restore_deleted(p_tx bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _uid uuid := auth.uid();
  _admin boolean;
  r record;
  _pending bigint[];
  _next bigint[];
  _cols text;
  _err text;
  _con text;
  _detail text;
  _done int := 0;
  _skipped int := 0;
  _missing int := 0;
  _cust uuid;
BEGIN
  IF _uid IS NULL OR NOT public.is_staff(_uid) THEN RAISE EXCEPTION '직원만 되살릴 수 있어요'; END IF;
  _admin := public.has_role(_uid, 'admin'::public.app_role);
  PERFORM pg_advisory_xact_lock(hashtext('restore_deleted'), (p_tx % 2147483647)::int);
  IF NOT EXISTS (SELECT 1 FROM public.deleted_rows WHERE tx = p_tx) THEN RAISE EXCEPTION '지운 기록을 찾지 못했어요'; END IF;
  IF EXISTS (SELECT 1 FROM public.deleted_rows WHERE tx = p_tx AND restored_at IS NOT NULL) THEN RAISE EXCEPTION '이미 되살렸어요'; END IF;
  IF NOT _admin AND EXISTS (SELECT 1 FROM public.deleted_rows WHERE tx = p_tx AND deleted_by IS DISTINCT FROM _uid) THEN
    RAISE EXCEPTION '내가 지운 것만 되살릴 수 있어요. 다른 사람이 지운 건 관리자에게 부탁해 주세요';
  END IF;
  _err := public._trash_block_reason(p_tx);
  IF _err IS NOT NULL THEN RAISE EXCEPTION '%', _err; END IF;

  PERFORM set_config('app.restoring', 'on', true);
  PERFORM set_config('app.bill_to_change', 'on', true);

  SELECT array_agg(d.id ORDER BY public._trash_priority(d.table_name), d.id) INTO _pending
    FROM public.deleted_rows d WHERE d.tx = p_tx;

  LOOP
    _next := '{}';
    FOR r IN SELECT d.* FROM public.deleted_rows d WHERE d.id = ANY(_pending)
              ORDER BY public._trash_priority(d.table_name), d.id LOOP
      IF to_regclass('public.' || r.table_name) IS NULL THEN _skipped := _skipped + 1; CONTINUE; END IF;
      -- 사진 파일이 이미 지워졌으면 그 사진 줄은 건너뛴다
      IF r.table_name = 'machine_photos' AND NOT EXISTS (
           SELECT 1 FROM storage.objects o WHERE o.bucket_id = coalesce(r.data->>'bucket', 'machine-photos') AND o.name = r.data->>'file_path') THEN
        _missing := _missing + 1; CONTINUE;
      END IF;
      IF r.table_name = 'insurance_repair_photos' AND NOT EXISTS (
           SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'insurance-photos' AND o.name = r.data->>'file_path') THEN
        _missing := _missing + 1; CONTINUE;
      END IF;
      BEGIN
        -- 기계를 다시 넣으면 중고 매물이 새로 생길 수 있다: 보관해 둔 원래 매물로 바꾼다
        IF r.table_name = 'used_listings' THEN
          DELETE FROM public.used_listings WHERE machine_id = (r.data->>'machine_id')::uuid AND id::text <> r.row_id;
        END IF;
        SELECT string_agg(quote_ident(a.attname), ',' ORDER BY a.attnum) INTO _cols
          FROM pg_attribute a
         WHERE a.attrelid = ('public.' || quote_ident(r.table_name))::regclass
           AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' AND a.attidentity = ''
           AND r.data ? a.attname;
        EXECUTE format('INSERT INTO public.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::public.%I, $1)',
                       r.table_name, _cols, _cols, r.table_name) USING r.data;
        _done := _done + 1;
      EXCEPTION
        WHEN foreign_key_violation THEN
          _next := _next || r.id;
          _err := SQLERRM;
        WHEN unique_violation THEN
          GET STACKED DIAGNOSTICS _con = CONSTRAINT_NAME, _detail = PG_EXCEPTION_DETAIL;
          IF _con LIKE '%\_pkey' THEN
            _skipped := _skipped + 1; -- 이미 있는 행 (먼저 되살렸거나 다시 만든 것)
          ELSE
            RAISE EXCEPTION '같은 값이 이미 다른 자료에 있어서 되살릴 수 없어요: %', coalesce(_detail, _con);
          END IF;
      END;
    END LOOP;
    EXIT WHEN cardinality(_next) = 0;
    IF cardinality(_next) = cardinality(_pending) THEN
      RAISE EXCEPTION '연결된 자료(고객·기계 등)가 지금 없어서 되살릴 수 없어요. 그 자료를 먼저 되살려 주세요 (%)', _err;
    END IF;
    _pending := _next;
  END LOOP;

  -- 되살린 고객·입금이 있으면 장부(미수) 다시 계산
  FOR _cust IN
    SELECT DISTINCT x.cid FROM (
      SELECT (d.data->>'id')::uuid AS cid FROM public.deleted_rows d WHERE d.tx = p_tx AND d.table_name = 'customers'
      UNION SELECT (d.data->>'customer_id')::uuid FROM public.deleted_rows d WHERE d.tx = p_tx AND d.table_name IN ('ledger_entries','finance_records')
    ) x WHERE x.cid IS NOT NULL
  LOOP
    IF EXISTS (SELECT 1 FROM public.customers c WHERE c.id = _cust) THEN
      PERFORM public._refresh_customer_account(_cust, false);
    END IF;
  END LOOP;

  UPDATE public.deleted_rows SET restored_at = now(), restored_by = _uid WHERE tx = p_tx;
  RETURN jsonb_build_object('restored', _done, 'skipped', _skipped, 'missing_photos', _missing);
END $$;
REVOKE ALL ON FUNCTION public.restore_deleted(bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_deleted(bigint) TO authenticated;

-- 방금 지운 것 되살리기 (삭제 알림의 「되살리기」): 그 자료가 들어 있는 가장 최근 묶음
CREATE OR REPLACE FUNCTION public.restore_last_deleted(p_table text, p_row_id text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _tx bigint;
BEGIN
  SELECT d.tx INTO _tx FROM public.deleted_rows d
   WHERE d.table_name = p_table AND d.row_id = p_row_id AND d.restored_at IS NULL
     AND (d.deleted_by = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role))
   ORDER BY d.deleted_at DESC, d.id DESC LIMIT 1;
  IF _tx IS NULL THEN RAISE EXCEPTION '되살릴 기록을 찾지 못했어요'; END IF;
  RETURN public.restore_deleted(_tx);
END $$;
REVOKE ALL ON FUNCTION public.restore_last_deleted(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_last_deleted(text, text) TO authenticated;

-- 180일 지난 휴지통은 비운다 (매일 새벽)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'trash-prune-daily';
    PERFORM cron.schedule('trash-prune-daily', '40 18 * * *', $c$DELETE FROM public.deleted_rows WHERE deleted_at < now() - interval '180 days'$c$);
  END IF;
END $$;

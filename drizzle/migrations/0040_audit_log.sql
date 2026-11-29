-- 변경 기록: 주요 표에서 누가 언제 무엇을 등록·수정·삭제했는지 남긴다 (트리거로만 쌓이고 고칠 수 없다).
-- 수정은 바뀐 칸만 {칸: [전, 후]}, 등록은 새 줄, 삭제는 지운 줄 전체(되살릴 때 참고). 주민번호 같은 민감 칸은 남기지 않는다.
CREATE TABLE IF NOT EXISTS public.audit_log (
  id bigserial PRIMARY KEY,
  table_name text NOT NULL,
  row_id text,
  action text NOT NULL CHECK (action IN ('등록','수정','삭제')),
  changed jsonb,
  user_id uuid,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_row_idx ON public.audit_log (table_name, row_id, at DESC);
CREATE INDEX IF NOT EXISTS audit_log_at_idx ON public.audit_log (at DESC);
CREATE INDEX IF NOT EXISTS audit_log_user_idx ON public.audit_log (user_id, at DESC);

GRANT SELECT ON public.audit_log TO authenticated;
GRANT ALL ON public.audit_log TO service_role;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

-- 관리자는 전부, 직원은 회사 공용 자료(고객·기계·수리·재고·방문수리·작업현황·입고·거래처)의 기록만
CREATE POLICY "Admin or shared-table staff read audit" ON public.audit_log FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
    OR ((SELECT public.is_staff((SELECT auth.uid())))
        AND table_name IN ('customers','machines','repairs','inventory','onsite_visits','operation_rows','part_receipts','vendors')));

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
    INSERT INTO public.audit_log (table_name, row_id, action, changed, user_id) VALUES (TG_TABLE_NAME, n->>'id', '등록', n, auth.uid());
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
REVOKE ALL ON FUNCTION public.audit_row() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['customers','machines','repairs','inventory','finance_records','finance_payments','expenses','quotes',
    'part_sales','onsite_visits','insurance_repairs','employees','vendors','part_receipts','attendance_records','leave_requests','operation_rows']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_audit ON public.%I', t);
    EXECUTE format('CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.audit_row()', t);
  END LOOP;
END $$;

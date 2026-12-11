-- 0082 견적서의 주민번호 칸(customer_ssn)은 휴지통·변경 기록에 남기지 않는다
CREATE OR REPLACE FUNCTION public.trash_capture()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE o jsonb;
BEGIN
  IF coalesce(current_setting('app.restoring', true), '') = 'on' THEN RETURN NULL; END IF;
  o := to_jsonb(OLD) - 'resident_number' - 'customer_ssn';
  INSERT INTO public.deleted_rows (table_name, row_id, data, deleted_by)
  VALUES (TG_TABLE_NAME, o->>'id', o, auth.uid());
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.audit_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  o jsonb; n jsonb; d jsonb := '{}'::jsonb; k text;
  skip text[] := ARRAY['updated_at','updated_by','created_at','resident_number','customer_ssn','search_text','geocoded_address'];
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

UPDATE public.audit_log SET changed = changed - 'customer_ssn' WHERE changed ? 'customer_ssn';
UPDATE public.deleted_rows SET data = data - 'customer_ssn' WHERE data ? 'customer_ssn';

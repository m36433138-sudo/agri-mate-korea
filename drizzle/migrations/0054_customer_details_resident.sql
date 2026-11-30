-- 고객 상세 정보: 우편번호·상세주소·다른 연락처·이메일·사업자등록번호, 그리고 주민등록번호(암호화, 권한자만)

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS zip_code text,
  ADD COLUMN IF NOT EXISTS address_detail text,
  ADD COLUMN IF NOT EXISTS phone2 text,
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS business_number text;

-- 주민등록번호는 고객 표에 두지 않는다: 암호화해서 따로, 화면에서 직접 읽을 수 없고 아래 함수로만 넣고 본다.
CREATE TABLE IF NOT EXISTS public.customer_private (
  customer_id uuid PRIMARY KEY REFERENCES public.customers(id) ON DELETE CASCADE,
  resident_enc bytea,
  resident_masked text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.customer_private ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_private FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.customer_private TO service_role;

-- 누가 언제 주민번호를 넣거나 봤는지 (관리자만 읽는다)
CREATE TABLE IF NOT EXISTS public.customer_private_access_log (
  id bigserial PRIMARY KEY,
  customer_id uuid,
  action text NOT NULL CHECK (action IN ('set', 'clear', 'view')),
  user_id uuid DEFAULT auth.uid(),
  at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.customer_private_access_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_private_access_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.customer_private_access_log TO authenticated;
GRANT ALL ON public.customer_private_access_log TO service_role;
CREATE POLICY "Admin reads resident access log" ON public.customer_private_access_log FOR SELECT TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

-- 암호화 키는 vault에만 (처음 한 번 만든다)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'customer_pii_key') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'customer_pii_key', '고객 주민등록번호 암호화 키');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.can_see_resident_numbers()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'view_resident_numbers'))
$$;

-- 넣기·지우기: 숫자 13자리만 받는다. 돌려주는 값은 가린 번호(앞 7자리)
CREATE OR REPLACE FUNCTION public.set_customer_resident(p_customer uuid, p_value text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _d text := regexp_replace(coalesce(p_value, ''), '\D', '', 'g');
  _key text;
  _masked text;
BEGIN
  IF NOT public.can_see_resident_numbers() THEN RAISE EXCEPTION '주민등록번호를 넣을 권한이 없어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.customers WHERE id = p_customer) THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF;
  IF _d = '' THEN
    DELETE FROM public.customer_private WHERE customer_id = p_customer;
    INSERT INTO public.customer_private_access_log (customer_id, action) VALUES (p_customer, 'clear');
    RETURN NULL;
  END IF;
  IF length(_d) <> 13 THEN RAISE EXCEPTION '주민등록번호는 숫자 13자리예요'; END IF;
  SELECT decrypted_secret INTO _key FROM vault.decrypted_secrets WHERE name = 'customer_pii_key' LIMIT 1;
  IF _key IS NULL THEN RAISE EXCEPTION '암호화 키가 없어요. 관리자에게 알려 주세요'; END IF;
  _masked := substr(_d, 1, 6) || '-' || substr(_d, 7, 1) || '******';
  INSERT INTO public.customer_private (customer_id, resident_enc, resident_masked, updated_by, updated_at)
  VALUES (p_customer, extensions.pgp_sym_encrypt(_d, _key), _masked, auth.uid(), now())
  ON CONFLICT (customer_id) DO UPDATE SET resident_enc = excluded.resident_enc, resident_masked = excluded.resident_masked,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  INSERT INTO public.customer_private_access_log (customer_id, action) VALUES (p_customer, 'set');
  RETURN _masked;
END $$;

-- 보기: 다 보여 줄 때마다 기록을 남긴다
CREATE OR REPLACE FUNCTION public.get_customer_resident(p_customer uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _key text; _enc bytea; _d text;
BEGIN
  IF NOT public.can_see_resident_numbers() THEN RAISE EXCEPTION '주민등록번호를 볼 권한이 없어요'; END IF;
  SELECT resident_enc INTO _enc FROM public.customer_private WHERE customer_id = p_customer;
  IF _enc IS NULL THEN RETURN NULL; END IF;
  SELECT decrypted_secret INTO _key FROM vault.decrypted_secrets WHERE name = 'customer_pii_key' LIMIT 1;
  _d := extensions.pgp_sym_decrypt(_enc, _key);
  INSERT INTO public.customer_private_access_log (customer_id, action) VALUES (p_customer, 'view');
  RETURN substr(_d, 1, 6) || '-' || substr(_d, 7);
END $$;

-- 화면 표시용: 등록돼 있는지(직원 모두), 가린 번호(권한자만)
CREATE OR REPLACE FUNCTION public.customer_resident_info(p_customer uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN NOT public.is_staff(auth.uid()) THEN NULL ELSE jsonb_build_object(
    'has', EXISTS (SELECT 1 FROM public.customer_private WHERE customer_id = p_customer AND resident_enc IS NOT NULL),
    'masked', CASE WHEN public.can_see_resident_numbers() THEN (SELECT resident_masked FROM public.customer_private WHERE customer_id = p_customer) END,
    'can', public.can_see_resident_numbers()) END
$$;

REVOKE ALL ON FUNCTION public.can_see_resident_numbers(), public.set_customer_resident(uuid, text), public.get_customer_resident(uuid),
  public.customer_resident_info(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_see_resident_numbers(), public.set_customer_resident(uuid, text), public.get_customer_resident(uuid),
  public.customer_resident_info(uuid) TO authenticated;

-- 고객 합치기: 남는 쪽에 주민번호가 없으면 옮긴다 (나머지는 0049와 같다)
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
    DELETE FROM finance_records WHERE id = src_l;
    moved := moved || jsonb_build_object('finance_records.ledger_merged', 1);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM customer_private WHERE customer_id = p_dst) THEN
    UPDATE customer_private SET customer_id = p_dst WHERE customer_id = p_src;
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
    zip_code = coalesce(nullif(zip_code, ''), src.zip_code),
    address_detail = coalesce(nullif(address_detail, ''), src.address_detail),
    phone2 = coalesce(nullif(phone2, ''), src.phone2),
    email = coalesce(nullif(email, ''), src.email),
    business_number = coalesce(nullif(business_number, ''), src.business_number),
    notes = CASE WHEN src.notes IS NULL OR src.notes = '' THEN notes ELSE concat_ws(E'\n', nullif(notes, ''), src.notes) END,
    user_id = coalesce(user_id, src.user_id)
  WHERE id = p_dst;
  INSERT INTO customer_merge_log (src_id, dst_id, src_row, moved, reason, merged_by)
    VALUES (p_src, p_dst, to_jsonb(src), moved, p_reason, auth.uid());
  DELETE FROM customers WHERE id = p_src;
  RETURN moved;
END $function$;

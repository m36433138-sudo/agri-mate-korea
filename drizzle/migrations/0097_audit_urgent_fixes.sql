-- 감사 보고서 0단계: 급한 결함 고치기
-- 1) 직원 주민번호 암호화 보관 (employee_private, 관리자만, 볼 때마다 기록)
-- 2) 퇴사 처리한 직원 계정은 직원 권한이 바로 꺼짐 (has_role / is_staff / has_permission)
-- 3) 재고 조정 기록에 조정한 사람 자동 기록
-- 4) 매입관리가 만든 지출은 지출 관리에서 따로 못 지움 (매입을 지우면 같이 지워짐)
-- 5) 감사 기록이 빠져 있던 표에 변경 기록 추가
-- 6) 중고 인수 한 번에 저장 (trade_in_machine)

-- ─── 1) 직원 주민번호 ───────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'employee_pii_key') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'employee_pii_key', '직원 주민등록번호 암호화 키');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.employee_private (
  employee_id uuid PRIMARY KEY,
  resident_enc bytea NOT NULL,
  resident_masked text NOT NULL,
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.employee_private ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_private FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.employee_private TO service_role;

CREATE TABLE IF NOT EXISTS public.employee_private_access_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('set', 'view', 'clear')),
  user_id uuid DEFAULT auth.uid(),
  at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.employee_private_access_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_private_access_log FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.employee_private_access_log TO authenticated;
GRANT ALL ON public.employee_private_access_log TO service_role;
DROP POLICY IF EXISTS "Admin reads employee resident log" ON public.employee_private_access_log;
CREATE POLICY "Admin reads employee resident log" ON public.employee_private_access_log FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role));

-- 숫자 6자리(생년월일만) 또는 13자리를 받아 암호화해 둔다. 빈 값이면 지운다. 권한 확인은 부르는 쪽이 한다
CREATE OR REPLACE FUNCTION public._employee_resident_store(p_employee uuid, p_value text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _d text := regexp_replace(coalesce(p_value, ''), '\D', '', 'g');
  _key text; _masked text;
BEGIN
  IF _d = '' THEN
    DELETE FROM public.employee_private WHERE employee_id = p_employee;
    INSERT INTO public.employee_private_access_log (employee_id, action) VALUES (p_employee, 'clear');
    RETURN NULL;
  END IF;
  IF length(_d) NOT IN (6, 13) THEN RAISE EXCEPTION '주민등록번호는 숫자 13자리(또는 앞 6자리)로 적어 주세요'; END IF;
  SELECT decrypted_secret INTO _key FROM vault.decrypted_secrets WHERE name = 'employee_pii_key' LIMIT 1;
  IF _key IS NULL THEN RAISE EXCEPTION '암호화 키가 없어요. 관리자에게 알려 주세요'; END IF;
  _masked := CASE WHEN length(_d) = 13 THEN substr(_d, 1, 6) || '-' || substr(_d, 7, 1) || '******' ELSE substr(_d, 1, 2) || '****' END;
  INSERT INTO public.employee_private (employee_id, resident_enc, resident_masked, updated_by, updated_at)
  VALUES (p_employee, extensions.pgp_sym_encrypt(_d, _key), _masked, auth.uid(), now())
  ON CONFLICT (employee_id) DO UPDATE SET resident_enc = excluded.resident_enc, resident_masked = excluded.resident_masked,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  INSERT INTO public.employee_private_access_log (employee_id, action) VALUES (p_employee, 'set');
  RETURN _masked;
END $$;
REVOKE ALL ON FUNCTION public._employee_resident_store(uuid, text) FROM PUBLIC, anon, authenticated;

-- employees.resident_number 칸에 들어오는 값은 암호화 보관으로 옮기고 칸은 비운다 (예전 화면이 보내도 평문이 남지 않음)
CREATE OR REPLACE FUNCTION public.employees_resident_encrypt()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.resident_number IS NOT NULL THEN
    IF btrim(NEW.resident_number) <> '' THEN
      PERFORM public._employee_resident_store(NEW.id, NEW.resident_number);
    END IF;
    NEW.resident_number := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_employees_resident_encrypt ON public.employees;
CREATE TRIGGER trg_employees_resident_encrypt BEFORE INSERT OR UPDATE OF resident_number ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.employees_resident_encrypt();

CREATE OR REPLACE FUNCTION public.set_employee_resident(p_employee uuid, p_value text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '직원 주민등록번호는 관리자만 넣을 수 있어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employees WHERE id = p_employee) THEN RAISE EXCEPTION '직원을 찾지 못했어요'; END IF;
  RETURN public._employee_resident_store(p_employee, p_value);
END $$;

CREATE OR REPLACE FUNCTION public.get_employee_resident(p_employee uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _key text; _enc bytea; _d text;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '직원 주민등록번호는 관리자만 볼 수 있어요'; END IF;
  SELECT resident_enc INTO _enc FROM public.employee_private WHERE employee_id = p_employee;
  IF _enc IS NULL THEN RETURN NULL; END IF;
  SELECT decrypted_secret INTO _key FROM vault.decrypted_secrets WHERE name = 'employee_pii_key' LIMIT 1;
  _d := extensions.pgp_sym_decrypt(_enc, _key);
  INSERT INTO public.employee_private_access_log (employee_id, action) VALUES (p_employee, 'view');
  RETURN CASE WHEN length(_d) = 13 THEN substr(_d, 1, 6) || '-' || substr(_d, 7) ELSE _d END;
END $$;

-- 관리자 화면 목록용: 누가 입력돼 있는지와 가린 값
CREATE OR REPLACE FUNCTION public.employee_resident_masked()
RETURNS TABLE (employee_id uuid, masked text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.employee_id, p.resident_masked FROM public.employee_private p
   WHERE public.has_role(auth.uid(), 'admin'::public.app_role)
$$;

REVOKE ALL ON FUNCTION public.set_employee_resident(uuid, text), public.get_employee_resident(uuid), public.employee_resident_masked()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_employee_resident(uuid, text), public.get_employee_resident(uuid), public.employee_resident_masked()
  TO authenticated;

-- 이미 평문으로 들어 있던 값 옮기기 (트리거가 암호화하고 칸을 비운다)
UPDATE public.employees SET resident_number = resident_number WHERE coalesce(btrim(resident_number), '') <> '';

-- ─── 2) 퇴사한 직원 계정은 직원 권한 없음 ─────────────────────
-- employees.is_active = false 이고 그 계정이 연결돼 있으면 'employee' 역할·권한을 없는 것으로 본다 (관리자 역할은 그대로)
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
    AND (_role <> 'employee'::public.app_role
         OR NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.user_id = _user_id AND e.is_active = false))
$$;

CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'admin')
    OR (EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = 'employee')
        AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.user_id = _user_id AND e.is_active = false))
$$;

CREATE OR REPLACE FUNCTION public.has_permission(_user_id uuid, _permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.employee_permissions ep
    WHERE ep.permission_key = _permission
      AND ep.is_allowed = true
      AND (
        ep.employee_id = _user_id
        OR ep.employee_id IN (SELECT e.id FROM public.employees e WHERE e.user_id = _user_id)
      )
  )
  AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE e.user_id = _user_id AND e.is_active = false)
$$;

-- ─── 3) 재고 조정한 사람 자동 기록 ────────────────────────────
CREATE OR REPLACE FUNCTION public.inventory_adjustments_stamp()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF nullif(btrim(coalesce(NEW.adjusted_by, '')), '') IS NULL AND auth.uid() IS NOT NULL THEN
    NEW.adjusted_by := public._actor_name(auth.uid());
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_inventory_adjustments_stamp ON public.inventory_adjustments;
CREATE TRIGGER trg_inventory_adjustments_stamp BEFORE INSERT ON public.inventory_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.inventory_adjustments_stamp();

-- ─── 4) 매입이 만든 지출은 매입관리에서만 지움 ─────────────────
CREATE OR REPLACE FUNCTION public.expenses_purchase_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF coalesce(current_setting('app.purchase_delete', true), '') = 'on' THEN RETURN OLD; END IF;
  IF OLD.receipt_group IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.purchases p WHERE p.owns_expenses AND p.expense_group = OLD.receipt_group::text) THEN
    RAISE EXCEPTION '매입관리에서 들어온 지출이에요. 매입관리에서 그 매입을 지우면 같이 지워져요';
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS trg_expenses_purchase_guard ON public.expenses;
CREATE TRIGGER trg_expenses_purchase_guard BEFORE DELETE ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.expenses_purchase_guard();

CREATE OR REPLACE FUNCTION public.delete_purchase(p_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE _p public.purchases; _it record; _inv public.inventory; _by text := public.my_employee_name();
BEGIN
  IF NOT public.can_manage_purchases() THEN RAISE EXCEPTION '매입을 지울 권한이 없어요'; END IF;
  SELECT * INTO _p FROM public.purchases WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지운 매입이에요'; END IF;

  IF _p.is_return THEN
    IF EXISTS (SELECT 1 FROM public.purchase_items WHERE purchase_id = p_id AND item_kind IN ('기계', '작업기')) THEN
      RAISE EXCEPTION '기계·작업기 반품은 되돌릴 수 없어요. 기계를 다시 매입으로 등록해 주세요';
    END IF;
    FOR _it IN SELECT part_code, name, quantity FROM public.purchase_items WHERE purchase_id = p_id AND item_kind = '부품' LOOP
      SELECT * INTO _inv FROM public.inventory WHERE branch = coalesce(_p.branch, '장흥') AND upper(part_code) = upper(_it.part_code) FOR UPDATE;
      IF FOUND THEN
        UPDATE public.inventory SET quantity = coalesce(quantity, 0) + _it.quantity::int WHERE id = _inv.id;
      ELSE
        INSERT INTO public.inventory (branch, part_code, part_name, quantity, min_stock) VALUES (coalesce(_p.branch, '장흥'), _it.part_code, _it.name, _it.quantity::int, 1)
        RETURNING * INTO _inv;
        _inv.quantity := 0;
      END IF;
      INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason, adjusted_by)
      VALUES (_inv.branch, _inv.part_code, coalesce(_inv.part_name, _it.name), coalesce(_inv.quantity, 0), coalesce(_inv.quantity, 0) + _it.quantity::int, _it.quantity::int,
              '매입 반품 취소 ← ' || _p.vendor_name, _by);
    END LOOP;
  ELSE
    IF EXISTS (SELECT 1 FROM public.purchases WHERE return_of = p_id) THEN
      RAISE EXCEPTION '반품 기록이 붙어 있어 지울 수 없어요. 반품부터 지워 주세요';
    END IF;
    IF _p.part_receipt_id IS NOT NULL AND EXISTS (
         SELECT 1 FROM public.part_receipts r WHERE r.id = _p.part_receipt_id AND r.status IN ('partial', 'done')) THEN
      RAISE EXCEPTION '부품이 이미 입고돼서 지울 수 없어요. 부품 입고에서 먼저 정리해 주세요';
    END IF;
    IF EXISTS (SELECT 1 FROM public.purchase_items i JOIN public.machines m ON m.id = i.machine_id
                WHERE i.purchase_id = p_id AND m.status IS DISTINCT FROM '재고중') THEN
      RAISE EXCEPTION '이 매입으로 들어온 기계 중 이미 판 것이 있어 지울 수 없어요';
    END IF;
    IF _p.part_receipt_id IS NOT NULL THEN DELETE FROM public.part_receipts WHERE id = _p.part_receipt_id; END IF;
    DELETE FROM public.machines m USING public.purchase_items i WHERE i.purchase_id = p_id AND m.id = i.machine_id AND m.status = '재고중';
  END IF;
  IF _p.owns_expenses AND _p.expense_group IS NOT NULL THEN
    PERFORM set_config('app.purchase_delete', 'on', true);
    DELETE FROM public.expenses WHERE receipt_group::text = _p.expense_group;
    PERFORM set_config('app.purchase_delete', 'off', true);
  END IF;
  DELETE FROM public.purchases WHERE id = p_id;
  RETURN _p.photo_paths;
END $function$;

-- ─── 5) 감사 기록이 빠져 있던 표 ──────────────────────────────
DO $$
DECLARE _t text;
BEGIN
  FOREACH _t IN ARRAY ARRAY['user_roles', 'employee_permissions', 'attachment_catalog', 'companies',
                            'assets_vehicles', 'assets_vehicle_maintenance', 'assets_equipment', 'assets_properties'] LOOP
    IF to_regclass('public.' || _t) IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_audit' AND tgrelid = ('public.' || _t)::regclass) THEN
      EXECUTE format('CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.audit_row()', _t);
    END IF;
  END LOOP;
END $$;

-- ─── 6) 중고 인수 한 번에 저장 ─────────────────────────────────
-- 손님 기계를 재고(중고기계)로 받는다: 기계 상태와 trade_in 이력을 한 트랜잭션으로 (중간에 실패해도 반쯤 바뀐 기계가 남지 않음)
CREATE OR REPLACE FUNCTION public.trade_in_machine(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _m public.machines;
  _date date := coalesce(nullif(p->>'date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _price bigint := nullif(p->>'price', '')::bigint;
  _hid uuid;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '중고 인수 권한이 없어요'; END IF;
  SELECT * INTO _m FROM public.machines WHERE id = (p->>'machine_id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '기계를 찾지 못했어요'; END IF;
  IF _m.status IS DISTINCT FROM '판매완료' THEN RAISE EXCEPTION '판매완료 상태인 기계만 중고로 받을 수 있어요'; END IF;
  IF _price IS NOT NULL AND _price < 0 THEN RAISE EXCEPTION '인수가는 0원 이상으로 적어 주세요'; END IF;

  UPDATE public.machines
     SET status = '재고중', machine_type = '중고기계', customer_id = NULL, sale_price = NULL, sale_date = NULL,
         entry_date = _date, purchase_price = _price
   WHERE id = _m.id;

  INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, prev_state)
  VALUES (_m.id, 'trade_in', _date, _m.customer_id, NULL, _price, nullif(btrim(coalesce(p->>'notes', '')), ''),
          jsonb_build_object('machine_type', _m.machine_type, 'status', _m.status, 'customer_id', _m.customer_id,
            'sale_price', _m.sale_price, 'sale_date', _m.sale_date, 'entry_date', _m.entry_date, 'purchase_price', _m.purchase_price))
  RETURNING id INTO _hid;
  RETURN _hid;
END $$;
REVOKE ALL ON FUNCTION public.trade_in_machine(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.trade_in_machine(jsonb) TO authenticated;

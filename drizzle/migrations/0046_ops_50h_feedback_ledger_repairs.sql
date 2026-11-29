-- 1) 작업현황판 「수리내역 기록」: 기사가 가져간 부품 중 수리에 실제로 들어간 수량 (null = 확인 전, 0 = 안 씀)
ALTER TABLE public.operation_repair_draft_parts ADD COLUMN IF NOT EXISTS used_qty integer;
ALTER TABLE public.operation_repair_draft_parts DROP CONSTRAINT IF EXISTS operation_repair_draft_parts_used_qty_check;
ALTER TABLE public.operation_repair_draft_parts ADD CONSTRAINT operation_repair_draft_parts_used_qty_check
  CHECK (used_qty IS NULL OR (used_qty >= 0 AND used_qty <= quantity));

-- 2) 50시간 A/S: 새 트랙터·콤바인을 판 뒤 첫 점검을 받았는지, YCMS(얀마 본사)에 등록했는지
CREATE TABLE IF NOT EXISTS public.machine_50h_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id uuid NOT NULL UNIQUE REFERENCES public.machines(id) ON DELETE CASCADE,
  done_on date,
  hours integer CHECK (hours IS NULL OR hours BETWEEN 0 AND 100000),
  technician text,
  ycms_done boolean NOT NULL DEFAULT false,
  ycms_done_on date,
  skipped boolean NOT NULL DEFAULT false,
  skip_reason text CHECK (skip_reason IS NULL OR length(skip_reason) <= 200),
  onsite_visit_id uuid REFERENCES public.onsite_visits(id) ON DELETE SET NULL,
  notes text CHECK (notes IS NULL OR length(notes) <= 1000),
  updated_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.machine_50h_services TO authenticated;
GRANT ALL ON public.machine_50h_services TO service_role;
ALTER TABLE public.machine_50h_services ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff read 50h services" ON public.machine_50h_services;
CREATE POLICY "Staff read 50h services" ON public.machine_50h_services FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff write 50h services" ON public.machine_50h_services;
CREATE POLICY "Staff write 50h services" ON public.machine_50h_services FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff update 50h services" ON public.machine_50h_services;
CREATE POLICY "Staff update 50h services" ON public.machine_50h_services FOR UPDATE TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid())))) WITH CHECK ((SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Admin delete 50h services" ON public.machine_50h_services;
CREATE POLICY "Admin delete 50h services" ON public.machine_50h_services FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

CREATE OR REPLACE FUNCTION public.touch_50h_service() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_touch ON public.machine_50h_services;
CREATE TRIGGER trg_touch BEFORE INSERT OR UPDATE ON public.machine_50h_services FOR EACH ROW EXECUTE FUNCTION public.touch_50h_service();
DROP TRIGGER IF EXISTS trg_audit ON public.machine_50h_services;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.machine_50h_services FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 3) 에러코드 기록에 직원 댓글과 「도움 됐어요 / 안 됐어요」 (고객 계정은 못 본다)
CREATE TABLE IF NOT EXISTS public.error_code_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id uuid NOT NULL REFERENCES public.repair_error_codes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  author_name text,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS error_code_comments_record_idx ON public.error_code_comments (record_id, created_at);
GRANT SELECT, INSERT, DELETE ON public.error_code_comments TO authenticated;
GRANT ALL ON public.error_code_comments TO service_role;
ALTER TABLE public.error_code_comments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff read error code comments" ON public.error_code_comments;
CREATE POLICY "Staff read error code comments" ON public.error_code_comments FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff add own error code comments" ON public.error_code_comments;
CREATE POLICY "Staff add own error code comments" ON public.error_code_comments FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_staff((SELECT auth.uid()))) AND user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Own or admin delete error code comments" ON public.error_code_comments;
CREATE POLICY "Own or admin delete error code comments" ON public.error_code_comments FOR DELETE TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

-- 쓴 사람 이름은 서버가 채운다 (화면이 다른 이름을 넣지 못하게)
CREATE OR REPLACE FUNCTION public.stamp_error_code_comment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.user_id := auth.uid();
  NEW.author_name := coalesce(public.my_employee_name(), '직원');
  NEW.created_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_stamp ON public.error_code_comments;
CREATE TRIGGER trg_stamp BEFORE INSERT ON public.error_code_comments FOR EACH ROW EXECUTE FUNCTION public.stamp_error_code_comment();

CREATE TABLE IF NOT EXISTS public.error_code_votes (
  record_id uuid NOT NULL REFERENCES public.repair_error_codes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  helpful boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (record_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.error_code_votes TO authenticated;
GRANT ALL ON public.error_code_votes TO service_role;
ALTER TABLE public.error_code_votes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff read error code votes" ON public.error_code_votes;
CREATE POLICY "Staff read error code votes" ON public.error_code_votes FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff own error code vote" ON public.error_code_votes;
CREATE POLICY "Staff own error code vote" ON public.error_code_votes FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK ((SELECT public.is_staff((SELECT auth.uid()))) AND user_id = (SELECT auth.uid()));

-- 4) 천년경영 원장 → 수리 이력: 고객·날짜 하나를 한 번만 가져오도록 원장 묶음 키를 남긴다
ALTER TABLE public.repairs ADD COLUMN IF NOT EXISTS ledger_key text;
CREATE UNIQUE INDEX IF NOT EXISTS repairs_ledger_key_uidx ON public.repairs (ledger_key) WHERE ledger_key IS NOT NULL;

-- 원장 묶음 하나를 수리 이력 하나로 (부품 포함) 한 트랜잭션에. 권한은 부르는 사람 그대로(수리 관리 권한).
-- 원장은 이미 천년경영에 기표된 것이라 accounting_posted = true, 미수금은 만들지 않고(천년경영이 미수 기준),
-- 부품은 is_imported = true 로 넣어 재고를 바꾸지 않는다. 같은 ledger_key가 있으면 아무것도 하지 않고 null.
CREATE OR REPLACE FUNCTION public.create_ledger_repair(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE
  v_key text := nullif(btrim(p->>'ledger_key'), '');
  v_id uuid;
  v_part jsonb;
  v_part_id uuid;
  v_code text;
  v_name text;
BEGIN
  IF v_key IS NULL THEN RAISE EXCEPTION '원장 키가 없어요'; END IF;
  IF (p->>'machine_id') IS NULL THEN RAISE EXCEPTION '기계를 골라 주세요'; END IF;
  IF EXISTS (SELECT 1 FROM public.repairs WHERE ledger_key = v_key) THEN RETURN NULL; END IF;

  INSERT INTO public.repairs (machine_id, repair_date, repair_content, technician, labor_cost, total_cost,
                              is_free_service, waived_amount, notes, accounting_posted, ledger_key)
  VALUES ((p->>'machine_id')::uuid, (p->>'repair_date')::date, coalesce(nullif(btrim(p->>'repair_content'), ''), '천년경영 원장 매출'),
          nullif(btrim(p->>'technician'), ''), coalesce((p->>'labor_cost')::int, 0),
          CASE WHEN coalesce((p->>'is_free')::boolean, false) THEN 0 ELSE coalesce((p->>'total_cost')::int, 0) END,
          coalesce((p->>'is_free')::boolean, false),
          CASE WHEN coalesce((p->>'is_free')::boolean, false) THEN coalesce((p->>'total_cost')::bigint, 0) ELSE 0 END,
          nullif(btrim(p->>'notes'), ''), true, v_key)
  RETURNING id INTO v_id;

  FOR v_part IN SELECT * FROM jsonb_array_elements(coalesce(p->'parts', '[]'::jsonb)) LOOP
    v_name := coalesce(nullif(btrim(v_part->>'name'), ''), '부품');
    v_code := coalesce(nullif(btrim(v_part->>'code'), ''), v_name);
    SELECT id INTO v_part_id FROM public.parts WHERE part_number = v_code LIMIT 1;
    IF v_part_id IS NULL THEN
      INSERT INTO public.parts (part_number, part_name) VALUES (v_code, v_name) RETURNING id INTO v_part_id;
    END IF;
    INSERT INTO public.repair_parts (repair_id, part_id, quantity, unit_price, branch, is_imported, notes)
    VALUES (v_id, v_part_id, greatest(coalesce((v_part->>'quantity')::numeric, 1), 0.01), coalesce((v_part->>'unit_price')::numeric, 0),
            coalesce(nullif(p->>'branch', ''), '장흥'), true, '천년경영 원장');
    v_part_id := NULL;
  END LOOP;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.create_ledger_repair(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_ledger_repair(jsonb) TO authenticated;

-- 로그인 안 한 접근은 표 권한부터 없앤다 (RLS도 authenticated만 허용)
REVOKE ALL ON public.machine_50h_services, public.error_code_comments, public.error_code_votes FROM anon;

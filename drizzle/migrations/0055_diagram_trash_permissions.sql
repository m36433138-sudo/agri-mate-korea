-- 부품 도면을 아무나 지우지 못하게: 삭제는 휴지통으로(되살리기 가능), 완전 삭제는 관리자만.
-- 권한을 더 잘게: 부품 도면·50시간 A/S·에러코드 기록이 각자 조회·관리 권한을 가진다 (지금 쓰던 사람은 그대로 쓰게 채워 준다).

-- 1) 도면 휴지통
CREATE TABLE IF NOT EXISTS public.diagram_trash (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  diagram_id uuid NOT NULL,
  title text,
  model_name text,
  kind text,
  image_path text,
  row_data jsonb NOT NULL,
  hotspots jsonb NOT NULL DEFAULT '[]'::jsonb,
  inbound jsonb NOT NULL DEFAULT '[]'::jsonb,
  estimate_items uuid[] NOT NULL DEFAULT '{}',
  deleted_by uuid DEFAULT auth.uid(),
  deleted_by_name text,
  deleted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS diagram_trash_at_idx ON public.diagram_trash (deleted_at DESC);
ALTER TABLE public.diagram_trash ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.diagram_trash FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.diagram_trash TO authenticated;
GRANT ALL ON public.diagram_trash TO service_role;

CREATE OR REPLACE FUNCTION public.can_delete_diagrams()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'delete_diagrams'))
$$;
CREATE OR REPLACE FUNCTION public.can_manage_diagrams()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'manage_diagrams'))
$$;

DROP POLICY IF EXISTS "Trash readers" ON public.diagram_trash;
CREATE POLICY "Trash readers" ON public.diagram_trash FOR SELECT TO authenticated USING ((SELECT public.can_delete_diagrams()));

-- 휴지통으로: 도면 줄·번호 표시·다른 도면에서 이 도면으로 가는 연결·보험 견적 연결을 함께 적어 두고 지운다
CREATE OR REPLACE FUNCTION public.trash_diagram(p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d public.diagrams; _t uuid;
BEGIN
  IF NOT public.can_delete_diagrams() THEN RAISE EXCEPTION '도면을 지울 권한이 없어요. 관리자에게 부탁해 주세요'; END IF;
  SELECT * INTO _d FROM public.diagrams WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '이미 지워진 도면이에요'; END IF;
  INSERT INTO public.diagram_trash (diagram_id, title, model_name, kind, image_path, row_data, hotspots, inbound, estimate_items, deleted_by_name)
  VALUES (
    _d.id, _d.title, _d.model_name, _d.kind, _d.image_path, to_jsonb(_d),
    coalesce((SELECT jsonb_agg(to_jsonb(hs.*)) FROM public.diagram_hotspots hs WHERE hs.diagram_id = p_id), '[]'::jsonb),
    coalesce((SELECT jsonb_agg(to_jsonb(hs.*)) FROM public.diagram_hotspots hs WHERE hs.target_diagram_id = p_id AND hs.diagram_id <> p_id), '[]'::jsonb),
    coalesce((SELECT array_agg(i.id) FROM public.insurance_estimate_items i WHERE i.diagram_id = p_id), '{}'),
    public.my_employee_name())
  RETURNING id INTO _t;
  DELETE FROM public.diagrams WHERE id = p_id;
  RETURN _t;
END $$;

-- 되살리기: 같은 번호로 다시 넣는다 (연결된 다른 도면이 지워졌으면 그 연결만 빼고)
CREATE OR REPLACE FUNCTION public.restore_diagram(p_trash uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.diagram_trash;
BEGIN
  IF NOT public.can_delete_diagrams() THEN RAISE EXCEPTION '도면을 되살릴 권한이 없어요'; END IF;
  SELECT * INTO _t FROM public.diagram_trash WHERE id = p_trash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '휴지통에 없는 도면이에요'; END IF;
  IF EXISTS (SELECT 1 FROM public.diagrams WHERE id = _t.diagram_id) THEN RAISE EXCEPTION '이미 되살린 도면이에요'; END IF;
  INSERT INTO public.diagrams SELECT * FROM jsonb_populate_record(NULL::public.diagrams, _t.row_data);
  -- 번호 표시 칸에 「h」(높이) 열이 있어 별칭은 hs로 쓴다
  INSERT INTO public.diagram_hotspots
    SELECT hs.* FROM jsonb_populate_recordset(NULL::public.diagram_hotspots, _t.hotspots) hs
     WHERE hs.target_diagram_id IS NULL OR EXISTS (SELECT 1 FROM public.diagrams x WHERE x.id = hs.target_diagram_id)
  ON CONFLICT DO NOTHING;
  INSERT INTO public.diagram_hotspots
    SELECT hs.* FROM jsonb_populate_recordset(NULL::public.diagram_hotspots, _t.inbound) hs
     WHERE EXISTS (SELECT 1 FROM public.diagrams x WHERE x.id = hs.diagram_id)
  ON CONFLICT DO NOTHING;
  UPDATE public.insurance_estimate_items SET diagram_id = _t.diagram_id WHERE id = ANY (_t.estimate_items) AND diagram_id IS NULL;
  DELETE FROM public.diagram_trash WHERE id = p_trash;
  RETURN _t.diagram_id;
END $$;

-- 완전 삭제 (관리자만): 휴지통 줄을 지우고 그림 경로를 돌려준다 (다른 도면이 같은 그림을 쓰면 null → 그림은 남긴다)
CREATE OR REPLACE FUNCTION public.purge_diagram(p_trash uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.diagram_trash;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '완전 삭제는 관리자만 할 수 있어요'; END IF;
  DELETE FROM public.diagram_trash WHERE id = p_trash RETURNING * INTO _t;
  IF NOT FOUND THEN RAISE EXCEPTION '휴지통에 없는 도면이에요'; END IF;
  IF _t.image_path IS NULL OR _t.image_path LIKE '/%'
     OR EXISTS (SELECT 1 FROM public.diagrams WHERE image_path = _t.image_path)
     OR EXISTS (SELECT 1 FROM public.diagram_trash WHERE image_path = _t.image_path) THEN
    RETURN NULL;
  END IF;
  RETURN _t.image_path;
END $$;

REVOKE ALL ON FUNCTION public.can_delete_diagrams(), public.can_manage_diagrams(), public.trash_diagram(uuid), public.restore_diagram(uuid), public.purge_diagram(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_delete_diagrams(), public.can_manage_diagrams(), public.trash_diagram(uuid), public.restore_diagram(uuid), public.purge_diagram(uuid) TO authenticated;

-- 2) 도면 쓰기는 「부품 도면 등록·수정」, 바로 지우기는 관리자만 (나머지는 휴지통 함수로)
DROP POLICY IF EXISTS "staff manage diagrams" ON public.diagrams;
DROP POLICY IF EXISTS "staff read diagrams" ON public.diagrams;
DROP POLICY IF EXISTS "diagram managers add" ON public.diagrams;
DROP POLICY IF EXISTS "diagram managers edit" ON public.diagrams;
DROP POLICY IF EXISTS "admin delete diagrams" ON public.diagrams;
CREATE POLICY "staff read diagrams" ON public.diagrams FOR SELECT TO authenticated USING ((SELECT public.is_staff((SELECT auth.uid()))));
CREATE POLICY "diagram managers add" ON public.diagrams FOR INSERT TO authenticated WITH CHECK ((SELECT public.can_manage_diagrams()));
CREATE POLICY "diagram managers edit" ON public.diagrams FOR UPDATE TO authenticated USING ((SELECT public.can_manage_diagrams())) WITH CHECK ((SELECT public.can_manage_diagrams()));
CREATE POLICY "admin delete diagrams" ON public.diagrams FOR DELETE TO authenticated USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

DROP POLICY IF EXISTS "staff manage diagram hotspots" ON public.diagram_hotspots;
DROP POLICY IF EXISTS "staff read diagram hotspots" ON public.diagram_hotspots;
DROP POLICY IF EXISTS "diagram managers write hotspots" ON public.diagram_hotspots;
CREATE POLICY "staff read diagram hotspots" ON public.diagram_hotspots FOR SELECT TO authenticated USING ((SELECT public.is_staff((SELECT auth.uid()))));
CREATE POLICY "diagram managers write hotspots" ON public.diagram_hotspots FOR ALL TO authenticated
  USING ((SELECT public.can_manage_diagrams())) WITH CHECK ((SELECT public.can_manage_diagrams()));

DROP POLICY IF EXISTS "staff delete diagram images" ON storage.objects;
DROP POLICY IF EXISTS "admin delete diagram images" ON storage.objects;
CREATE POLICY "admin delete diagram images" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'diagram-images' AND public.has_role(auth.uid(), 'admin'::public.app_role));
DROP POLICY IF EXISTS "staff upload diagram images" ON storage.objects;
DROP POLICY IF EXISTS "diagram managers upload images" ON storage.objects;
CREATE POLICY "diagram managers upload images" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'diagram-images' AND public.can_manage_diagrams());

-- 도면 변경도 변경 기록에 남긴다
DROP TRIGGER IF EXISTS trg_audit ON public.diagrams;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.diagrams FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 3) 50시간 A/S 쓰기는 「50시간 A/S 관리」
DROP POLICY IF EXISTS "Staff write 50h services" ON public.machine_50h_services;
DROP POLICY IF EXISTS "Staff update 50h services" ON public.machine_50h_services;
CREATE POLICY "Staff write 50h services" ON public.machine_50h_services FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_permission((SELECT auth.uid()), 'manage_first_service')));
CREATE POLICY "Staff update 50h services" ON public.machine_50h_services FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_permission((SELECT auth.uid()), 'manage_first_service')))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_permission((SELECT auth.uid()), 'manage_first_service')));

-- 4) 새 권한은 지금 그 화면을 쓰던 사람에게 그대로 채워 준다 (도면 삭제는 아무에게도 주지 않는다 — 관리자만)
INSERT INTO public.employee_permissions (employee_id, permission_key, is_allowed)
SELECT ep.employee_id, v.k, true
  FROM public.employee_permissions ep
  JOIN (VALUES ('view_parts', 'view_diagrams'), ('view_parts', 'manage_diagrams'),
               ('view_repairs', 'view_first_service'), ('view_repairs', 'manage_first_service'),
               ('view_repairs', 'view_error_codes'), ('view_repairs', 'manage_error_codes')) AS v(src, k)
    ON ep.permission_key = v.src AND ep.is_allowed
ON CONFLICT (employee_id, permission_key) DO NOTHING;

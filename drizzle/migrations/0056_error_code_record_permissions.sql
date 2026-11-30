-- 에러코드 기록: 새로 적는 건 직원 누구나(수리 등록 때 함께 들어간다), 완료 표시·고치기·지우기는 관리자 또는 「에러코드 기록 관리」(manage_error_codes)
DROP POLICY IF EXISTS "Staff manage error codes" ON public.repair_error_codes;
DROP POLICY IF EXISTS "Staff read error codes" ON public.repair_error_codes;
DROP POLICY IF EXISTS "Staff add error codes" ON public.repair_error_codes;
DROP POLICY IF EXISTS "Error code managers edit" ON public.repair_error_codes;
DROP POLICY IF EXISTS "Error code managers delete" ON public.repair_error_codes;
CREATE POLICY "Staff read error codes" ON public.repair_error_codes FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));
CREATE POLICY "Staff add error codes" ON public.repair_error_codes FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.is_staff((SELECT auth.uid()))));
CREATE POLICY "Error code managers edit" ON public.repair_error_codes FOR UPDATE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_permission((SELECT auth.uid()), 'manage_error_codes')))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_permission((SELECT auth.uid()), 'manage_error_codes')));
CREATE POLICY "Error code managers delete" ON public.repair_error_codes FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_permission((SELECT auth.uid()), 'manage_error_codes')));

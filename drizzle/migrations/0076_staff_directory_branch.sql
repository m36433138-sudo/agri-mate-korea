-- 실적 현황: 지점이 없는 수리이력은 담당 기사의 소속 지점으로 나눠 보도록 staff_directory에 지점을 더한다.
-- 반환 열이 바뀌므로 지우고 다시 만든다 (이 함수를 쓰는 뷰·함수는 없음).
DROP FUNCTION IF EXISTS public.staff_directory();

CREATE FUNCTION public.staff_directory()
RETURNS TABLE(id uuid, name text, team text, user_id uuid, is_admin boolean, branch text)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT e.id, e.name, e.team, e.user_id,
         EXISTS (SELECT 1 FROM public.user_roles r WHERE r.user_id = e.user_id AND r.role = 'admin') AS is_admin,
         e.branch
  FROM public.employees e
  WHERE public.is_staff(auth.uid()) AND e.is_active AND e.resigned_at IS NULL
  ORDER BY e.team NULLS LAST, e.name
$function$;

REVOKE EXECUTE ON FUNCTION public.staff_directory() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_directory() TO authenticated;

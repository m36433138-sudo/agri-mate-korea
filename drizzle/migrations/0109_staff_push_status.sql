-- 직원 알림 현황: 누가 휴대폰 알림을 켜 두었는지.
--  · 알림 받을 사람을 고를 때(수리 알림·조달 알림·달력·방문수리 기사 등) 「알림 안 켬」을 보여 주려고 직원 누구나 이름별 기기 수만 본다.
--  · 마지막으로 받은 때와 실패 이유는 관리자에게만 (앱·알림 설정 「직원 알림 현황」).
--  · push_subscriptions 는 지금처럼 자기 줄만 읽는다 (구독 주소·키는 여기서 내보내지 않는다).
CREATE OR REPLACE FUNCTION public.staff_push_status()
RETURNS TABLE(user_id uuid, name text, team text, branch text, devices int, working int, last_success_at timestamptz, last_error text, last_error_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH me AS (SELECT public.has_role(auth.uid(), 'admin'::public.app_role) AS admin)
  SELECT e.user_id, e.name, e.team, e.branch,
         count(p.id)::int AS devices,
         -- 마지막 발송이 성공했거나 아직 보낸 적이 없는 기기
         (count(p.id) FILTER (WHERE p.fail_count = 0))::int AS working,
         CASE WHEN me.admin THEN max(p.last_success_at) END,
         CASE WHEN me.admin THEN (array_agg(p.last_error ORDER BY p.last_error_at DESC NULLS LAST) FILTER (WHERE p.last_error IS NOT NULL))[1] END,
         CASE WHEN me.admin THEN max(p.last_error_at) END
    FROM public.employees e
    CROSS JOIN me
    LEFT JOIN public.push_subscriptions p ON p.user_id = e.user_id
   WHERE public.is_staff(auth.uid()) AND e.is_active AND e.resigned_at IS NULL AND e.user_id IS NOT NULL
   GROUP BY e.id, e.user_id, e.name, e.team, e.branch, me.admin
   ORDER BY e.team NULLS LAST, e.name
$$;
REVOKE ALL ON FUNCTION public.staff_push_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_push_status() TO authenticated;

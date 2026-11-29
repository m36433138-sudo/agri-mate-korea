-- 1) 천년경영(신천년) 고객별 미수 잔액: 계정마다 「마지막 전기이월 + 그 뒤 거래」 (화면 원장 카드와 같은 규칙).
--    구천년만 있는 고객은 미수 0 (미수는 신천년 기준). 직원 RLS 그대로 (INVOKER).
CREATE OR REPLACE FUNCTION public.mj_receivables()
 RETURNS TABLE (customer_id uuid, legacy_codes text, balance bigint, last_date date, last_payment date)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH e AS (
    SELECT customer_id, legacy_customer_code AS code, entry_date, kind, total_amount, paid_amount, discount_amount, created_at
      FROM public.ledger_entries WHERE book = 'new'
  ), lc AS (
    SELECT DISTINCT ON (customer_id, code) customer_id, code, entry_date AS lcd, total_amount AS lct
      FROM e WHERE kind = 'carry' ORDER BY customer_id, code, entry_date DESC, created_at DESC
  ), agg AS (
    SELECT e.customer_id, e.code,
      sum(CASE WHEN e.kind = 'carry' THEN 0
               WHEN lc.lcd IS NULL OR e.entry_date >= lc.lcd
                 THEN (CASE WHEN e.kind = 'sale' THEN coalesce(e.total_amount, 0) ELSE 0 END) - coalesce(e.paid_amount, 0) - coalesce(e.discount_amount, 0)
               ELSE 0 END) AS d,
      max(e.entry_date) AS last_date,
      max(e.entry_date) FILTER (WHERE e.kind = 'payment' AND coalesce(e.paid_amount, 0) > 0) AS last_payment,
      max(coalesce(lc.lct, 0)) AS carry
    FROM e LEFT JOIN lc ON lc.customer_id IS NOT DISTINCT FROM e.customer_id AND lc.code IS NOT DISTINCT FROM e.code
    GROUP BY e.customer_id, e.code
  )
  SELECT customer_id, string_agg(code, ',' ORDER BY code), sum(carry + d)::bigint, max(last_date), max(last_payment)
    FROM agg GROUP BY customer_id
$function$;
REVOKE ALL ON FUNCTION public.mj_receivables() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mj_receivables() TO authenticated;

-- 2) 나만의 고객: 직원마다 중점 관리할 고객 (본인 것만 보고 고친다)
CREATE TABLE IF NOT EXISTS public.customer_favorites (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, customer_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_favorites TO authenticated;
GRANT ALL ON public.customer_favorites TO service_role;
ALTER TABLE public.customer_favorites ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own favorites" ON public.customer_favorites FOR ALL TO authenticated
  USING (user_id = (SELECT auth.uid()) AND (SELECT public.is_staff((SELECT auth.uid()))))
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT public.is_staff((SELECT auth.uid()))));

-- 3) 전산 업데이트 소식: 무엇이 추가·개선·수정·삭제됐는지 모두에게 알린다 (쓰기는 관리자)
CREATE TABLE IF NOT EXISTS public.app_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('추가','개선','수정','삭제')),
  area text,
  title text NOT NULL,
  body text,
  published_on date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Seoul')::date,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_updates_pub_idx ON public.app_updates (published_on DESC, created_at DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.app_updates TO authenticated;
GRANT ALL ON public.app_updates TO service_role;
ALTER TABLE public.app_updates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read updates" ON public.app_updates FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));
CREATE POLICY "Admin write updates" ON public.app_updates FOR ALL TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

-- 그동안 바뀐 것 (처음 한 번)
INSERT INTO public.app_updates (kind, area, title, body, published_on, created_by)
SELECT * FROM (VALUES
  ('추가','인사관리','인사관리·내 휴가','인사카드(입사일·직급·고용형태·비상연락처), 근로기준법 기준 연차 자동 계산, 휴가 신청·승인(알림), 휴가 달력, 월간 근태(지각·조퇴·기록 없음·연장근무) 엑셀.', DATE '2026-11-28', NULL::uuid),
  ('수정','출퇴근','관리자 출퇴근 연결 오류','관리자 계정에 직원 정보가 여러 개 연결돼 출근이 안 되던 문제를 고쳤어요. 한 계정에 직원 정보는 하나만 연결돼요.', DATE '2026-11-28', NULL),
  ('개선','위치 공유','가만히 있어도 위치 갱신','안드로이드 앱에서 사무실·현장에 서 있어도 1분마다 위치가 갱신돼요 (전에는 30m 움직여야 했어요).', DATE '2026-11-28', NULL),
  ('추가','알림','수리 완료 알림','수리 저장 때 「알림 보낼 사람」을 고르면 「수리 완료」 알림이 가요. 앱·알림 설정에서 받을지 고를 수 있어요.', DATE '2026-11-28', NULL),
  ('추가','안드로이드 앱','광문농기 안드로이드 앱','앱·알림 설정에서 받을 수 있어요. 화면이 꺼져도 출근 중 위치 공유, 앱 알림.', DATE '2026-11-28', NULL),
  ('개선','지도','카카오맵','방문수리·직원 위치·위치 기록 지도가 카카오맵으로 바뀌고, 주소 찾기가 더 정확해져요.', DATE '2026-11-28', NULL),
  ('추가','보험 견적','도면 페이지 통째로 담기 · 인쇄 도면 옆 창고 위치','도면 한 페이지 부품을 한 번에 담고, 견적서 도면 옆에 장흥·강진 창고 위치·재고를 찍어요.', DATE '2026-11-27', NULL),
  ('추가','부품관리','빼놓은 부품 · 창고 이동','바로 쓸 부품을 누구 것·어디 뒀는지 사진과 함께 기록하고, 장흥↔강진 창고 사이 재고를 옮겨요.', DATE '2026-11-27', NULL),
  ('추가','고객','천년경영 거래 원장','고객 상세에서 천년경영 거래를 연·월별로 보고 거래명세서로 인쇄해요. 미수는 신천년 기준.', DATE '2026-11-26', NULL),
  ('추가','수리','수리 거래명세서 · 무상(서비스)','수리 저장 후 바로 거래명세서 인쇄, 무상 처리 시 원래 금액과 사유를 남겨요.', DATE '2026-11-26', NULL)
) v(kind, area, title, body, published_on, created_by)
WHERE NOT EXISTS (SELECT 1 FROM public.app_updates);

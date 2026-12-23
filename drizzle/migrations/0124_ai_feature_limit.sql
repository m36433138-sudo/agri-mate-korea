-- 기능마다 따로 거는 한 사람 하루 횟수. 비싼 AI를 쓰는 「사진으로 부품 찾기」부터 하루 3번.
-- ai_settings.feature_daily = {"기능 이름": 횟수}. 없는 기능은 따로 막지 않는다 (전체 per_user_daily 만).
-- 전체 횟수와 달리 관리자도 지킨다. 실패한 것과, 끝맺지 못하고 10분 넘게 「진행 중」인 것은 세지 않는다.

CREATE OR REPLACE FUNCTION public._ai_feature_daily_ok(p jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE v jsonb;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RETURN false; END IF;
  FOR v IN SELECT value FROM jsonb_each(p) LOOP
    IF v::text !~ '^\d{1,4}$' THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END $$;

ALTER TABLE public.ai_settings
  ADD COLUMN IF NOT EXISTS feature_daily jsonb NOT NULL DEFAULT '{"find-part-by-photo": 3}'::jsonb;
ALTER TABLE public.ai_settings DROP CONSTRAINT IF EXISTS ai_settings_feature_daily_ok;
ALTER TABLE public.ai_settings ADD CONSTRAINT ai_settings_feature_daily_ok CHECK (public._ai_feature_daily_ok(feature_daily));

CREATE OR REPLACE FUNCTION public._ai_feature_used(p_user uuid, p_feature text) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*)::integer FROM public.ai_usage
   WHERE day = (now() AT TIME ZONE 'Asia/Seoul')::date AND user_id = p_user AND feature = left(p_feature, 60)
     AND (status = 'ok' OR (status = 'running' AND created_at > now() - interval '10 minutes'));
$$;

CREATE OR REPLACE FUNCTION public.ai_claim(p_user uuid, p_feature text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.ai_settings;
  today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
  used integer;
  spent_krw numeric;
  is_admin boolean := public.has_role(p_user, 'admin');
  feature_limit integer;
  who text;
  msg text;
  new_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ai_claim'));
  SELECT * INTO s FROM public.ai_settings WHERE id;
  feature_limit := (s.feature_daily ->> p_feature)::integer;
  SELECT e.name INTO who FROM public.employees e WHERE e.user_id = p_user ORDER BY e.created_at LIMIT 1;
  IF who IS NULL THEN
    SELECT c.name INTO who FROM public.customers c WHERE c.user_id = p_user LIMIT 1;
  END IF;

  SELECT count(*) INTO used FROM public.ai_usage
   WHERE day = today AND user_id = p_user AND status IN ('running', 'ok');
  SELECT coalesce(sum(cost_usd), 0) * s.usd_krw INTO spent_krw FROM public.ai_usage WHERE day = today;

  IF NOT s.enabled THEN
    msg := 'AI 기능이 꺼져 있어요. 관리자에게 알려 주세요.';
  ELSIF spent_krw >= s.daily_budget_krw THEN
    msg := format('오늘 회사 전체 AI 사용 금액(%s원)을 다 썼어요. 내일 다시 쓸 수 있어요.', to_char(s.daily_budget_krw, 'FM999,999,999'));
  ELSIF NOT is_admin AND used >= s.per_user_daily THEN
    msg := format('오늘 AI를 %s번 다 썼어요. 내일 다시 쓸 수 있어요.', s.per_user_daily);
  ELSIF feature_limit IS NOT NULL AND public._ai_feature_used(p_user, p_feature) >= feature_limit THEN
    msg := format('이 기능은 한 사람 하루 %s번까지예요. 오늘은 다 썼고, 내일 다시 쓸 수 있어요.', feature_limit);
  END IF;

  IF msg IS NOT NULL THEN
    INSERT INTO public.ai_usage (day, user_id, user_name, feature, status, error, finished_at)
    VALUES (today, p_user, who, left(p_feature, 60), 'refused', msg, now());
    RETURN jsonb_build_object('ok', false, 'message', msg);
  END IF;

  INSERT INTO public.ai_usage (day, user_id, user_name, feature)
  VALUES (today, p_user, who, left(p_feature, 60)) RETURNING id INTO new_id;
  RETURN jsonb_build_object('ok', true, 'id', new_id, 'used', used + 1, 'limit', CASE WHEN is_admin THEN NULL ELSE s.per_user_daily END);
END $$;

-- 내가 오늘 이 기능을 몇 번 더 쓸 수 있는지 (화면 안내용). 따로 건 한도가 없으면 limit·left 가 null
CREATE OR REPLACE FUNCTION public.ai_feature_today(p_feature text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('used', u.n, 'limit', l.n, 'left', CASE WHEN l.n IS NOT NULL THEN greatest(l.n - u.n, 0) END)
    FROM (SELECT public._ai_feature_used(auth.uid(), p_feature) AS n) u,
         (SELECT (SELECT (feature_daily ->> p_feature)::integer FROM public.ai_settings WHERE id) AS n) l;
$$;

REVOKE ALL ON FUNCTION public._ai_feature_used(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_claim(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_claim(uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.ai_feature_today(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_feature_today(text) TO authenticated;

-- AI 하루 한도: 설정 한 줄 + 사용 기록.
-- 엣지 함수가 AI를 부르기 전에 ai_claim(사람, 기능)으로 오늘 한도를 확인하고 기록을 열며,
-- 끝나면 ai_finish로 토큰·비용을 채운다. 두 함수는 service_role만 부를 수 있다.

CREATE TABLE IF NOT EXISTS public.ai_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT true,
  per_user_daily integer NOT NULL DEFAULT 50 CHECK (per_user_daily >= 0),
  daily_budget_krw integer NOT NULL DEFAULT 5000 CHECK (daily_budget_krw >= 0),
  usd_krw numeric(8,2) NOT NULL DEFAULT 1450 CHECK (usd_krw > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.ai_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  day date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Seoul')::date,
  user_id uuid,
  user_name text,
  feature text NOT NULL,
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'ok', 'error', 'refused')),
  model text,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cache_read_tokens integer NOT NULL DEFAULT 0,
  cache_write_tokens integer NOT NULL DEFAULT 0,
  cost_usd numeric(12,6) NOT NULL DEFAULT 0,
  error text,
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS ai_usage_day_user_idx ON public.ai_usage (day, user_id);
CREATE INDEX IF NOT EXISTS ai_usage_created_idx ON public.ai_usage (created_at DESC);

ALTER TABLE public.ai_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ai_settings_read ON public.ai_settings;
CREATE POLICY ai_settings_read ON public.ai_settings FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
DROP POLICY IF EXISTS ai_settings_admin_update ON public.ai_settings;
CREATE POLICY ai_settings_admin_update ON public.ai_settings FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 사용 기록: 관리자는 전부, 본인은 자기 것만. 쓰기는 함수(service_role)만.
DROP POLICY IF EXISTS ai_usage_read ON public.ai_usage;
CREATE POLICY ai_usage_read ON public.ai_usage FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') OR user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.ai_settings_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.id := true;
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ai_settings_stamp ON public.ai_settings;
CREATE TRIGGER ai_settings_stamp BEFORE UPDATE ON public.ai_settings FOR EACH ROW EXECUTE FUNCTION public.ai_settings_stamp();

-- 한도 확인 + 기록 열기. 관리자는 한 사람 한도에서 빠지지만 회사 하루 금액 한도는 같이 지킨다.
CREATE OR REPLACE FUNCTION public.ai_claim(p_user uuid, p_feature text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.ai_settings;
  today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
  used integer;
  spent_krw numeric;
  is_admin boolean := public.has_role(p_user, 'admin');
  who text;
  msg text;
  new_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ai_claim'));
  SELECT * INTO s FROM public.ai_settings WHERE id;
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

CREATE OR REPLACE FUNCTION public.ai_finish(
  p_id uuid, p_status text, p_input integer, p_output integer, p_cache_read integer, p_cache_write integer,
  p_cost numeric, p_model text, p_error text
) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.ai_usage SET
    status = CASE WHEN p_status IN ('ok', 'error') THEN p_status ELSE 'error' END,
    input_tokens = greatest(coalesce(p_input, 0), 0),
    output_tokens = greatest(coalesce(p_output, 0), 0),
    cache_read_tokens = greatest(coalesce(p_cache_read, 0), 0),
    cache_write_tokens = greatest(coalesce(p_cache_write, 0), 0),
    cost_usd = greatest(coalesce(p_cost, 0), 0),
    model = left(p_model, 60),
    error = left(p_error, 500),
    finished_at = now()
  WHERE id = p_id AND status = 'running';
$$;

-- 내 오늘 사용 (화면 안내용)
CREATE OR REPLACE FUNCTION public.ai_my_today() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'used', (SELECT count(*) FROM public.ai_usage WHERE day = (now() AT TIME ZONE 'Asia/Seoul')::date AND user_id = auth.uid() AND status IN ('running', 'ok')),
    'limit', CASE WHEN public.has_role(auth.uid(), 'admin') THEN NULL ELSE (SELECT per_user_daily FROM public.ai_settings WHERE id) END,
    'enabled', (SELECT enabled FROM public.ai_settings WHERE id)
  );
$$;

REVOKE ALL ON FUNCTION public.ai_claim(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_finish(uuid, text, integer, integer, integer, integer, numeric, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_claim(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.ai_finish(uuid, text, integer, integer, integer, integer, numeric, text, text) TO service_role;
REVOKE ALL ON FUNCTION public.ai_my_today() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_my_today() TO authenticated;

GRANT SELECT, UPDATE ON public.ai_settings TO authenticated;
GRANT SELECT ON public.ai_usage TO authenticated;
GRANT ALL ON public.ai_settings, public.ai_usage TO service_role;

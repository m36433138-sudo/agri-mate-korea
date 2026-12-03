-- 0068 자동차 정기검사: 차량마다 검사 유효기간 만료일·주기·알림 받을 사람을 두고,
-- 「정기검사」 정비 기록을 남기면 새 만료일로 바뀐다. 매일 아침 pg_cron이 vehicle-reminders 함수를 불러
-- D-30·D-7·만료일·마지막 주·그 뒤 매주 관리자와 담당자에게 휴대폰 알림을 보낸다 (같은 단계는 한 번만).
-- 검사 기간: 만료일 전 90일 ~ 뒤 31일 (2025-01-01 시행). 단계 계산은 supabase/functions/_shared/vehicleInspection.ts 와 같다.

ALTER TABLE public.assets_vehicles
  ADD COLUMN IF NOT EXISTS inspection_due date,
  ADD COLUMN IF NOT EXISTS inspection_cycle_months integer,
  ADD COLUMN IF NOT EXISTS inspection_notify text;
DO $$ BEGIN
  ALTER TABLE public.assets_vehicles ADD CONSTRAINT assets_vehicles_inspection_cycle_chk
    CHECK (inspection_cycle_months IS NULL OR inspection_cycle_months BETWEEN 1 AND 60);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
COMMENT ON COLUMN public.assets_vehicles.inspection_due IS '자동차 정기검사 유효기간 만료일';
COMMENT ON COLUMN public.assets_vehicles.inspection_cycle_months IS '검사 주기(개월) — 새 만료일 추천용';
COMMENT ON COLUMN public.assets_vehicles.inspection_notify IS '정기검사 알림 받을 직원 이름 「김영일, 마성수」 (관리자는 늘 받음)';

ALTER TABLE public.assets_vehicle_maintenance
  ADD COLUMN IF NOT EXISTS next_inspection_due date,
  ADD COLUMN IF NOT EXISTS prev_inspection_due date;
COMMENT ON COLUMN public.assets_vehicle_maintenance.next_inspection_due IS '정기검사 기록: 검사 뒤 새 유효기간 만료일';
COMMENT ON COLUMN public.assets_vehicle_maintenance.prev_inspection_due IS '정기검사 기록 전 만료일 (기록을 지우면 되돌린다)';

-- 정기검사 기록 → 차량 만료일 (늦은 날짜로만 바꾸고, 기록을 지우면 되돌린다)
CREATE OR REPLACE FUNCTION public.vehicle_inspection_before_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.maintenance_type = '정기검사' AND NEW.next_inspection_due IS NOT NULL THEN
    NEW.prev_inspection_due := (SELECT inspection_due FROM public.assets_vehicles WHERE id = NEW.vehicle_id);
  ELSE
    NEW.prev_inspection_due := NULL;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.vehicle_inspection_after_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.maintenance_type = '정기검사' AND OLD.next_inspection_due IS NOT NULL
     AND (TG_OP = 'DELETE' OR NEW.next_inspection_due IS DISTINCT FROM OLD.next_inspection_due OR NEW.maintenance_type <> '정기검사') THEN
    UPDATE public.assets_vehicles SET inspection_due = OLD.prev_inspection_due
     WHERE id = OLD.vehicle_id AND inspection_due = OLD.next_inspection_due;
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.maintenance_type = '정기검사' AND NEW.next_inspection_due IS NOT NULL THEN
    UPDATE public.assets_vehicles SET inspection_due = NEW.next_inspection_due
     WHERE id = NEW.vehicle_id AND (inspection_due IS NULL OR inspection_due < NEW.next_inspection_due);
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_vehicle_inspection_before ON public.assets_vehicle_maintenance;
CREATE TRIGGER trg_vehicle_inspection_before BEFORE INSERT ON public.assets_vehicle_maintenance
  FOR EACH ROW EXECUTE FUNCTION public.vehicle_inspection_before_trg();
DROP TRIGGER IF EXISTS trg_vehicle_inspection_after ON public.assets_vehicle_maintenance;
CREATE TRIGGER trg_vehicle_inspection_after AFTER INSERT OR UPDATE OR DELETE ON public.assets_vehicle_maintenance
  FOR EACH ROW EXECUTE FUNCTION public.vehicle_inspection_after_trg();
REVOKE ALL ON FUNCTION public.vehicle_inspection_before_trg(), public.vehicle_inspection_after_trg() FROM PUBLIC, anon, authenticated;

-- 보낸 알림 (차량·만료일·단계마다 한 줄 → 같은 단계는 한 번만)
CREATE TABLE IF NOT EXISTS public.vehicle_inspection_alerts (
  vehicle_id uuid NOT NULL REFERENCES public.assets_vehicles(id) ON DELETE CASCADE,
  due date NOT NULL,
  stage text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  recipients integer NOT NULL DEFAULT 0,
  devices integer,
  delivered integer,
  error text,
  PRIMARY KEY (vehicle_id, due, stage)
);
ALTER TABLE public.vehicle_inspection_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vehicle_inspection_alerts FROM anon, authenticated;
GRANT SELECT ON public.vehicle_inspection_alerts TO authenticated;
GRANT ALL ON public.vehicle_inspection_alerts TO service_role;
DROP POLICY IF EXISTS "Staff read vehicle inspection alerts" ON public.vehicle_inspection_alerts;
CREATE POLICY "Staff read vehicle inspection alerts" ON public.vehicle_inspection_alerts FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));

-- 알림 단계 (src 쪽 alertStage 와 같아야 한다)
CREATE OR REPLACE FUNCTION public.vehicle_inspection_stage(p_due date, p_today date)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN p_due IS NULL OR p_today IS NULL OR p_due - p_today > 30 THEN NULL
    WHEN p_due - p_today > 7 THEN 'd30'
    WHEN p_due - p_today > 0 THEN 'd7'
    WHEN p_due - p_today > -24 THEN 'd0'
    WHEN p_due - p_today >= -31 THEN 'last'
    ELSE 'late' || ((p_today - p_due - 32) / 7)
  END
$$;

-- 오늘 보낼 알림을 집어(기록하고) 돌려준다: 사용중 차량, 받는 사람 = 관리자 + 그 차량 알림 받을 직원
CREATE OR REPLACE FUNCTION public.claim_vehicle_inspection_alerts(p_today date DEFAULT NULL)
RETURNS TABLE(vehicle_id uuid, name text, plate_number text, due date, days integer, stage text, recipients uuid[])
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  WITH t AS (SELECT coalesce(p_today, (now() AT TIME ZONE 'Asia/Seoul')::date) AS today),
  cand AS (
    SELECT v.id, v.name, v.plate_number, v.inspection_due, v.inspection_notify,
           public.vehicle_inspection_stage(v.inspection_due, t.today) AS st, t.today
      FROM public.assets_vehicles v, t
     WHERE v.status = '사용중' AND v.inspection_due IS NOT NULL
  ), who AS (
    SELECT c.id,
           ARRAY(SELECT DISTINCT u FROM (
                   SELECT r.user_id AS u FROM public.user_roles r WHERE r.role = 'admin'
                   UNION
                   SELECT e.user_id FROM public.employees e
                    WHERE e.user_id IS NOT NULL AND e.is_active AND e.resigned_at IS NULL
                      AND e.name IN (SELECT btrim(x) FROM regexp_split_to_table(coalesce(c.inspection_notify, ''), '[,·/]+') AS x WHERE btrim(x) <> '')
                 ) s WHERE u IS NOT NULL) AS ids
      FROM cand c WHERE c.st IS NOT NULL
  ), claimed AS (
    INSERT INTO public.vehicle_inspection_alerts AS a (vehicle_id, due, stage, recipients)
    SELECT c.id, c.inspection_due, c.st, cardinality(w.ids) FROM cand c JOIN who w ON w.id = c.id
    ON CONFLICT DO NOTHING
    RETURNING a.vehicle_id, a.due, a.stage
  )
  SELECT c.id, c.name, c.plate_number, c.inspection_due, (c.inspection_due - c.today)::integer, cl.stage, w.ids
    FROM claimed cl JOIN cand c ON c.id = cl.vehicle_id JOIN who w ON w.id = c.id
$$;
REVOKE ALL ON FUNCTION public.claim_vehicle_inspection_alerts(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_vehicle_inspection_alerts(date) TO service_role;

-- 예약 호출 확인: 값은 vault에만 두고, 함수는 맞는지만 묻는다
CREATE OR REPLACE FUNCTION public.check_cron_secret(p_name text, p_secret text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(length(p_secret) >= 32 AND EXISTS (
    SELECT 1 FROM vault.decrypted_secrets s WHERE s.name = 'cron_' || p_name AND s.decrypted_secret = p_secret), false)
$$;
REVOKE ALL ON FUNCTION public.check_cron_secret(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_cron_secret(text, text) TO service_role;

-- 매일 아침 08:10 (KST) = 23:10 UTC 에 vehicle-reminders 함수를 부른다
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'cron_vehicle_reminders') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'cron_vehicle_reminders', '차량 정기검사 알림(vehicle-reminders) 예약 호출 확인용');
  END IF;
END $$;
SELECT cron.schedule('vehicle-reminders-daily', '10 23 * * *', $job$
  SELECT net.http_post(
    url := 'https://kdycruiptkxwrwuyifhp.supabase.co/functions/v1/vehicle-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_vehicle_reminders')),
    body := '{}'::jsonb,
    timeout_milliseconds := 30000)
$job$);

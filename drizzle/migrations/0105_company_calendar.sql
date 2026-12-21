-- 0105 회사 달력
-- 직원 모두가 같이 보는 회사 일정: 얀마 본사·와이케이 건기 교육, 회의·행사, 출장·외근, 주말 출근(당번),
-- 개인 일정, 회사 쉬는 날. 법정 공휴일(src/lib/krHolidays.ts), 휴가(leave_calendar), 방문수리(onsite_visits)는
-- 화면이 같이 모아 보여 주고 이 표에는 넣지 않는다.
-- people 은 「김영일, 마성수」처럼 직원 이름(StaffPicker)이고 비어 있으면 전 직원·해당 없음이다.
-- 직원 누구나 보고 올릴 수 있고, 고치기·지우기는 올린 사람이나 관리자만 한다.

CREATE TABLE IF NOT EXISTS public.company_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL DEFAULT '회사' CHECK (kind IN ('교육', '회사', '출장', '근무', '개인', '휴무')),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  start_date date NOT NULL,
  end_date date NOT NULL,
  start_time time,
  end_time time,
  place text CHECK (place IS NULL OR char_length(place) <= 80),
  people text CHECK (people IS NULL OR char_length(people) <= 300),
  branch text CHECK (branch IS NULL OR branch IN ('장흥', '강진')),
  memo text CHECK (memo IS NULL OR char_length(memo) <= 1000),
  created_by uuid DEFAULT auth.uid(),
  created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT company_events_dates CHECK (end_date >= start_date AND end_date - start_date <= 92),
  CONSTRAINT company_events_end_time CHECK (end_time IS NULL OR start_time IS NOT NULL),
  CONSTRAINT company_events_time_order CHECK (start_time IS NULL OR end_time IS NULL OR end_date > start_date OR end_time > start_time)
);
CREATE INDEX IF NOT EXISTS company_events_start_idx ON public.company_events (start_date);
CREATE INDEX IF NOT EXISTS company_events_end_idx ON public.company_events (end_date);

ALTER TABLE public.company_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_events FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_events TO authenticated;

DROP POLICY IF EXISTS "Staff read company events" ON public.company_events;
CREATE POLICY "Staff read company events" ON public.company_events
  FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
DROP POLICY IF EXISTS "Staff add company events" ON public.company_events;
CREATE POLICY "Staff add company events" ON public.company_events
  FOR INSERT TO authenticated WITH CHECK (public.is_staff(auth.uid()));
DROP POLICY IF EXISTS "Owner or admin edit company events" ON public.company_events;
CREATE POLICY "Owner or admin edit company events" ON public.company_events
  FOR UPDATE TO authenticated
  USING (public.is_staff(auth.uid()) AND (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role)))
  WITH CHECK (public.is_staff(auth.uid()));
DROP POLICY IF EXISTS "Owner or admin delete company events" ON public.company_events;
CREATE POLICY "Owner or admin delete company events" ON public.company_events
  FOR DELETE TO authenticated
  USING (public.is_staff(auth.uid()) AND (created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role)));

-- 올린 사람은 서버가 적는다(화면이 보낸 값은 안 믿음). 고칠 때는 올린 사람·올린 때를 그대로 둔다.
CREATE OR REPLACE FUNCTION public.company_events_stamp()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  NEW.title := btrim(NEW.title);
  NEW.place := nullif(btrim(coalesce(NEW.place, '')), '');
  NEW.people := nullif(btrim(coalesce(NEW.people, '')), '');
  NEW.memo := nullif(btrim(coalesce(NEW.memo, '')), '');
  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NOT NULL THEN
      NEW.created_by := auth.uid();
      NEW.created_by_name := public._actor_name(auth.uid());
    END IF;
    NEW.created_at := now();
  ELSE
    NEW.created_by := OLD.created_by;
    NEW.created_by_name := OLD.created_by_name;
    NEW.created_at := OLD.created_at;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.company_events_stamp() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS company_events_stamp ON public.company_events;
CREATE TRIGGER company_events_stamp BEFORE INSERT OR UPDATE ON public.company_events
  FOR EACH ROW EXECUTE FUNCTION public.company_events_stamp();

DROP TRIGGER IF EXISTS trg_audit ON public.company_events;
CREATE TRIGGER trg_audit AFTER INSERT OR DELETE OR UPDATE ON public.company_events
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();

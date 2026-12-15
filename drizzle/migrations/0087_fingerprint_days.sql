-- 지문 출퇴근기(장흥·강진) 도장 기록
-- 기계에서 내려받은 엑셀(근태기록 시트)의 날짜별 도장을 사람·지점·날짜마다 한 줄로 둔다.
-- 도장이 없는 날도 빈 배열로 남겨 「도장 없음(기본 08:30~17:30)」과 「자료 없음」을 가른다.
-- 근무·연장 시간은 화면(src/lib/fingerprintAttendance.ts)이 규칙대로 계산한다 (첫 도장 = 출근, 마지막 도장 = 퇴근).

CREATE TABLE IF NOT EXISTS public.fingerprint_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_name text NOT NULL CHECK (char_length(employee_name) BETWEEN 1 AND 40),
  branch text NOT NULL CHECK (char_length(branch) BETWEEN 1 AND 20),
  work_date date NOT NULL,
  stamps text[] NOT NULL DEFAULT '{}',
  source_file text,
  imported_at timestamptz NOT NULL DEFAULT now(),
  imported_by uuid DEFAULT auth.uid(),
  UNIQUE (employee_name, branch, work_date)
);

CREATE INDEX IF NOT EXISTS fingerprint_days_date_idx ON public.fingerprint_days (work_date);

ALTER TABLE public.fingerprint_days ENABLE ROW LEVEL SECURITY;

-- 인사관리(관리자)만 보고 넣는다
DROP POLICY IF EXISTS "fingerprint_days admin all" ON public.fingerprint_days;
CREATE POLICY "fingerprint_days admin all" ON public.fingerprint_days
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.fingerprint_days TO authenticated;

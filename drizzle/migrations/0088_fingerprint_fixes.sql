-- 지문 근태: 관리자가 직접 고친 출근·퇴근 시각
-- 도장이 하나만 찍혔거나 빠진 날, 실제 출근·퇴근 시각을 적어 두면 계산이 도장 대신 이 시각을 쓴다.
-- 지문 기록(fingerprint_days)을 다시 올려도 지워지지 않게 따로 둔다 (사람·날짜마다 한 줄, 지점과 상관없이).

CREATE TABLE IF NOT EXISTS public.fingerprint_fixes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_name text NOT NULL CHECK (char_length(employee_name) BETWEEN 1 AND 40),
  work_date date NOT NULL,
  in_at text NOT NULL CHECK (in_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  out_at text NOT NULL CHECK (out_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  note text CHECK (note IS NULL OR char_length(note) <= 200),
  fixed_by uuid DEFAULT auth.uid(),
  fixed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_name, work_date),
  CHECK (out_at > in_at)
);

CREATE INDEX IF NOT EXISTS fingerprint_fixes_date_idx ON public.fingerprint_fixes (work_date);

-- 누가 언제 고쳤는지는 화면이 아니라 DB가 적는다
CREATE OR REPLACE FUNCTION public.fingerprint_fixes_stamp()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.fixed_by := auth.uid();
  NEW.fixed_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS fingerprint_fixes_stamp ON public.fingerprint_fixes;
CREATE TRIGGER fingerprint_fixes_stamp BEFORE INSERT OR UPDATE ON public.fingerprint_fixes
  FOR EACH ROW EXECUTE FUNCTION public.fingerprint_fixes_stamp();

DROP TRIGGER IF EXISTS trg_audit ON public.fingerprint_fixes;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.fingerprint_fixes
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();

ALTER TABLE public.fingerprint_fixes ENABLE ROW LEVEL SECURITY;

-- 인사관리(관리자)만 보고 고친다
DROP POLICY IF EXISTS "fingerprint_fixes admin all" ON public.fingerprint_fixes;
CREATE POLICY "fingerprint_fixes admin all" ON public.fingerprint_fixes
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.fingerprint_fixes TO authenticated;

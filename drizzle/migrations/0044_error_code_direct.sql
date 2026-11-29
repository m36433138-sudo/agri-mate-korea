-- 에러코드 기록을 수리 이력 없이도 바로 남긴다 (어떻게 해결했는지가 핵심).
-- 수리 이력에서 가져오면 repair_id 로 잇고, 바로 적으면 기계(machine_id) 또는 기종(model_name)만.
ALTER TABLE public.repair_error_codes ALTER COLUMN repair_id DROP NOT NULL;
ALTER TABLE public.repair_error_codes ADD COLUMN IF NOT EXISTS machine_id uuid REFERENCES public.machines(id) ON DELETE SET NULL;
ALTER TABLE public.repair_error_codes ADD COLUMN IF NOT EXISTS model_name text;
ALTER TABLE public.repair_error_codes ADD COLUMN IF NOT EXISTS occurred_on date;
ALTER TABLE public.repair_error_codes ADD COLUMN IF NOT EXISTS technician text;
ALTER TABLE public.repair_error_codes ADD COLUMN IF NOT EXISTS cause text;
ALTER TABLE public.repair_error_codes ADD COLUMN IF NOT EXISTS parts_used text;
CREATE INDEX IF NOT EXISTS repair_error_codes_machine_idx ON public.repair_error_codes (machine_id);

-- 고객 계정: 수리로 이어졌거나 바로 적은 기계가 내 기계인 기록만
DROP POLICY IF EXISTS "Customers view own error codes" ON public.repair_error_codes;
CREATE POLICY "Customers view own error codes" ON public.repair_error_codes FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM public.repairs r JOIN public.machines m ON m.id = r.machine_id JOIN public.customers c ON c.id = m.customer_id
             WHERE r.id = repair_error_codes.repair_id AND c.user_id = (SELECT auth.uid()))
    OR EXISTS (SELECT 1 FROM public.machines m JOIN public.customers c ON c.id = m.customer_id
             WHERE m.id = repair_error_codes.machine_id AND c.user_id = (SELECT auth.uid()))
  );

DROP TRIGGER IF EXISTS trg_audit ON public.repair_error_codes;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.repair_error_codes FOR EACH ROW EXECUTE FUNCTION public.audit_row();

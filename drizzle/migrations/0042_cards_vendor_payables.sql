-- 1) 회사 카드: 어느 카드를 누가 쓰는지, 지출 줄마다 어느 카드로 누가 썼는지
CREATE TABLE IF NOT EXISTS public.company_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  issuer text,
  last4 text CHECK (last4 IS NULL OR last4 ~ '^[0-9]{4}$'),
  holder text,
  branch text,
  is_active boolean NOT NULL DEFAULT true,
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_cards TO authenticated;
GRANT ALL ON public.company_cards TO service_role;
ALTER TABLE public.company_cards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "cards_select" ON public.company_cards FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR (public.has_role(auth.uid(), 'employee'::public.app_role) AND public.has_permission(auth.uid(), 'view_expenses')));
CREATE POLICY "cards_write" ON public.company_cards FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role) OR (public.has_role(auth.uid(), 'employee'::public.app_role) AND public.has_permission(auth.uid(), 'manage_expenses')))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) OR (public.has_role(auth.uid(), 'employee'::public.app_role) AND public.has_permission(auth.uid(), 'manage_expenses')));

ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS card_id uuid REFERENCES public.company_cards(id) ON DELETE SET NULL;
ALTER TABLE public.expenses ADD COLUMN IF NOT EXISTS used_by text;
CREATE INDEX IF NOT EXISTS expenses_card_idx ON public.expenses (card_id, expense_date);

-- 2) 거래처 미지급(우리가 줄 돈): 부품 매입 명세서(외상) − 입금. 명세서에 찍힌 잔액도 따로 남긴다.
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS opening_balance bigint NOT NULL DEFAULT 0;
ALTER TABLE public.vendors ADD COLUMN IF NOT EXISTS opening_date date;
ALTER TABLE public.part_receipts ADD COLUMN IF NOT EXISTS statement_balance bigint;
ALTER TABLE public.part_receipts ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT '외상';
DO $$ BEGIN
  ALTER TABLE public.part_receipts ADD CONSTRAINT part_receipts_payment_status_check CHECK (payment_status IN ('외상','결제완료'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- 물건이 들어올 때 찍은 사진 (part-photos 버킷)
ALTER TABLE public.part_receipts ADD COLUMN IF NOT EXISTS photo_paths text[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS public.vendor_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id uuid NOT NULL REFERENCES public.vendors(id) ON DELETE CASCADE,
  paid_date date NOT NULL,
  amount bigint NOT NULL CHECK (amount <> 0),
  method text,
  notes text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS vendor_payments_vendor_idx ON public.vendor_payments (vendor_id, paid_date DESC);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vendor_payments TO authenticated;
GRANT ALL ON public.vendor_payments TO service_role;
ALTER TABLE public.vendor_payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff vendor payments" ON public.vendor_payments FOR ALL TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_role((SELECT auth.uid()), 'employee'::public.app_role)))
  WITH CHECK ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.has_role((SELECT auth.uid()), 'employee'::public.app_role)));

DROP TRIGGER IF EXISTS trg_audit ON public.vendor_payments;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.vendor_payments FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.company_cards;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.company_cards FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 거래처별 미지급 잔액 = 기초 잔액(기준일까지) + 기준일 뒤 외상 매입 명세서 − 입금 (INVOKER: 직원 RLS 그대로)
CREATE OR REPLACE FUNCTION public.vendor_balances()
 RETURNS TABLE (vendor_id uuid, purchased bigint, paid bigint, balance bigint, last_purchase date, last_paid date, statement_balance bigint, statement_date date)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT v.id,
    coalesce(p.amt, 0)::bigint,
    coalesce(pay.amt, 0)::bigint,
    (v.opening_balance + coalesce(p.amt, 0) - coalesce(pay.amt, 0))::bigint,
    p.last_date, pay.last_date, s.statement_balance, s.doc_date
  FROM public.vendors v
  LEFT JOIN LATERAL (
    SELECT sum(coalesce(r.total_amount, 0)) AS amt, max(r.doc_date) AS last_date FROM public.part_receipts r
     WHERE r.vendor_id = v.id AND r.payment_status = '외상'
       AND (v.opening_date IS NULL OR coalesce(r.doc_date, r.created_at::date) > v.opening_date)) p ON true
  LEFT JOIN LATERAL (
    SELECT sum(x.amount) AS amt, max(x.paid_date) AS last_date FROM public.vendor_payments x
     WHERE x.vendor_id = v.id AND (v.opening_date IS NULL OR x.paid_date > v.opening_date)) pay ON true
  LEFT JOIN LATERAL (
    SELECT r.statement_balance, r.doc_date FROM public.part_receipts r
     WHERE r.vendor_id = v.id AND r.statement_balance IS NOT NULL ORDER BY r.doc_date DESC NULLS LAST, r.created_at DESC LIMIT 1) s ON true
$function$;
REVOKE ALL ON FUNCTION public.vendor_balances() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vendor_balances() TO authenticated;

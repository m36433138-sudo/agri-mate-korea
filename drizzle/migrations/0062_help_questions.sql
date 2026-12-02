-- 도우미(help-chat) 질문 기록: 직원이 어디서 막혔는지 관리자가 보고 화면을 고치려고.
-- 본인 질문만 쓰고 보고(도움 됐어요/안 됐어요 표시), 관리자는 전부 본다. AI는 아무것도 쓰지 않는다 — 화면이 답을 받은 뒤 직접 넣는다.

CREATE TABLE IF NOT EXISTS public.help_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  user_name text,
  route text,
  screen text,
  question text NOT NULL CHECK (length(question) BETWEEN 1 AND 2000),
  answer text CHECK (answer IS NULL OR length(answer) <= 8000),
  problems text[] NOT NULL DEFAULT '{}',
  helpful boolean,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS help_questions_created_idx ON public.help_questions (created_at DESC);
CREATE INDEX IF NOT EXISTS help_questions_user_idx ON public.help_questions (user_id, created_at DESC);

-- Supabase 기본 권한(새 표에 모두 허용)을 먼저 걷어 내고, 답은 못 고치고 「도움 됐어요」만 고치게
REVOKE ALL ON public.help_questions FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.help_questions TO authenticated;
GRANT UPDATE (helpful) ON public.help_questions TO authenticated;
GRANT ALL ON public.help_questions TO service_role;
ALTER TABLE public.help_questions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Own or admin read help" ON public.help_questions;
CREATE POLICY "Own or admin read help" ON public.help_questions FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));
DROP POLICY IF EXISTS "Staff add own help" ON public.help_questions;
CREATE POLICY "Staff add own help" ON public.help_questions FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT auth.uid()) AND (SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Own help feedback" ON public.help_questions;
CREATE POLICY "Own help feedback" ON public.help_questions FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS "Admin delete help" ON public.help_questions;
CREATE POLICY "Admin delete help" ON public.help_questions FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

-- 쓴 사람·이름은 서버가 채운다 (화면이 다른 사람 이름으로 못 넣게)
CREATE OR REPLACE FUNCTION public.help_questions_stamp()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  NEW.user_id := auth.uid();
  NEW.user_name := public.my_employee_name();
  NEW.created_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS help_questions_stamp ON public.help_questions;
CREATE TRIGGER help_questions_stamp BEFORE INSERT ON public.help_questions
  FOR EACH ROW EXECUTE FUNCTION public.help_questions_stamp();

-- 0081 변경 기록에 「되살림」을 허용한다 (휴지통에서 되살린 행, 0080 audit_row 참고)
ALTER TABLE public.audit_log DROP CONSTRAINT IF EXISTS audit_log_action_check;
ALTER TABLE public.audit_log ADD CONSTRAINT audit_log_action_check
  CHECK (action = ANY (ARRAY['등록'::text, '수정'::text, '삭제'::text, '되살림'::text]));

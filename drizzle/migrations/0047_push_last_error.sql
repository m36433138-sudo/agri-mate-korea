-- 알림이 기기로 안 갈 때 이유를 기기 줄에 남긴다 (「나에게 시험 알림 보내기」와 관리자가 원인을 바로 보게)
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS last_error text, ADD COLUMN IF NOT EXISTS last_error_at timestamptz;

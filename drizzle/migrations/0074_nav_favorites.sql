-- 메뉴 즐겨찾기: 사람마다 자주 쓰는 메뉴 주소 목록 (순서대로). 줄이 없으면 앱이 팀 기본값을 쓴다.
-- 계정에 저장해 휴대폰·PC에서 같게 보인다. 자기 줄만 읽고 쓴다.
CREATE TABLE IF NOT EXISTS public.nav_favorites (
  user_id uuid PRIMARY KEY DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  urls text[] NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT nav_favorites_urls_len CHECK (cardinality(urls) <= 30)
);

ALTER TABLE public.nav_favorites ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.nav_favorites TO authenticated;
GRANT ALL ON public.nav_favorites TO service_role;

DROP POLICY IF EXISTS "Own nav favorites read" ON public.nav_favorites;
CREATE POLICY "Own nav favorites read" ON public.nav_favorites FOR SELECT TO authenticated
  USING (user_id = auth.uid());
DROP POLICY IF EXISTS "Own nav favorites insert" ON public.nav_favorites;
CREATE POLICY "Own nav favorites insert" ON public.nav_favorites FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Own nav favorites update" ON public.nav_favorites;
CREATE POLICY "Own nav favorites update" ON public.nav_favorites FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Own nav favorites delete" ON public.nav_favorites;
CREATE POLICY "Own nav favorites delete" ON public.nav_favorites FOR DELETE TO authenticated
  USING (user_id = auth.uid());

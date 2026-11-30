-- 기계 등록에서 제품 카탈로그로 모델 고르기 + 단종 모델 표시

-- 1) 단종: 더 이상 안 나오는 모델. 기계 등록·도면에선 그대로 고르고, 견적 「제품 선택」에선 빠진다.
ALTER TABLE public.quote_products ADD COLUMN IF NOT EXISTS discontinued boolean NOT NULL DEFAULT false;

-- 2) 부품 도면에 있는 기종 이름과 도면 수 (카드에 「도면 N장」). 도면 표 RLS를 그대로 따른다.
CREATE OR REPLACE FUNCTION public.diagram_models()
RETURNS TABLE (model_name text, machine_type text, manufacturer text, figures integer)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT d.model_name, max(d.machine_type), max(d.manufacturer), count(*)::int
  FROM public.diagrams d
  WHERE d.model_name IS NOT NULL AND btrim(d.model_name) <> ''
  GROUP BY d.model_name
$$;
REVOKE ALL ON FUNCTION public.diagram_models() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.diagram_models() TO authenticated;

-- 3) 부품 도면에는 있는데 카탈로그(지금 파는 모델)에 없던 기종을 단종으로 넣는다.
--    이름은 기계관리에 실제로 많이 등록된 표기를 따른다 (YR6DZ-F, VP60SDXZ-F 등).
--    견적에 안 뜨게 is_active=false. 아직 파는 모델이면 카탈로그에서 「단종」만 풀면 된다.
INSERT INTO public.quote_products (name, spec, unit_price, category, machine_group, brand, notes, is_active, discontinued, sort_order)
SELECT v.name, v.spec, 0, v.category, v.grp, '얀마', '기계 등록용 (부품 도면 기종)', false, true, 0
FROM (VALUES
  ('EG765', NULL, '트랙터', '트랙터'), ('EG775', NULL, '트랙터', '트랙터'), ('EG782', NULL, '트랙터', '트랙터'),
  ('EG83Y', NULL, '트랙터', '트랙터'), ('FK453', NULL, '트랙터', '트랙터'), ('FK895', NULL, '트랙터', '트랙터'),
  ('YT463', NULL, '트랙터', '트랙터'), ('YT470', NULL, '트랙터', '트랙터'), ('YT490', NULL, '트랙터', '트랙터'),
  ('YT5101', NULL, '트랙터', '트랙터'), ('YT5113', NULL, '트랙터', '트랙터'),
  ('AW465', '4조', '자탈형 콤바인', '콤바인'), ('AW473', '4조', '자탈형 콤바인', '콤바인'), ('AW573', '5조', '자탈형 콤바인', '콤바인'),
  ('AW6114', '6조', '자탈형 콤바인', '콤바인'), ('AW7114', '7조', '자탈형 콤바인', '콤바인'), ('AW695', '6조', '자탈형 콤바인', '콤바인'),
  ('YH5101', '5조', '자탈형 콤바인', '콤바인'), ('YH6115', '6조', '자탈형 콤바인', '콤바인'), ('YH7115', '7조', '자탈형 콤바인', '콤바인'),
  ('YH6140', '6조', '자탈형 콤바인', '콤바인'), ('YH7140', '7조', '자탈형 콤바인', '콤바인'),
  ('VP6', '6조', '이앙기', '이앙기'), ('VP8', '8조', '이앙기', '이앙기'), ('VP60Z-F', '6조', '이앙기', '이앙기'),
  ('VP60DX', '6조', '이앙기', '이앙기'), ('VP60SDXZ-F', '6조', '이앙기', '이앙기'), ('VP80DXZ-F', '8조', '이앙기', '이앙기'),
  ('YR6DZ-F', '6조', '이앙기', '이앙기'), ('YR8DZ-F', '8조', '이앙기', '이앙기'), ('YR6DZG-F', '6조', '이앙기', '이앙기'),
  ('YR8DZG-F', '8조', '이앙기', '이앙기'), ('YR6DZAG-F', '6조', '이앙기', '이앙기'), ('YR8DZAG-F', '8조', '이앙기', '이앙기')
) AS v(name, spec, category, grp)
WHERE NOT EXISTS (SELECT 1 FROM public.quote_products q WHERE upper(btrim(q.name)) = v.name);

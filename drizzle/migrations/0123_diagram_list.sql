-- 부품 도면 목록을 한 번에 받는다. 예전에는 화면이 1,000장씩 수십 번 나눠 받아 도면이 3만 장을 넘자 10초 넘게 걸렸다.
-- 되풀이되는 칸(기종·종류·구분·제조사·판본·번호 범위)은 books에 한 번만 적고, 나머지는 칸별 배열로 보낸다.
-- p_since를 주면 그 뒤로 바뀐 도면만 보낸다. n·sum은 늘 전체 기준이라, 화면이 가진 목록과 다르면(지워진 도면 등) 전체를 다시 받는다.
-- 부르는 사람 권한으로 돌아 diagrams의 읽기 규칙(직원만)이 그대로 적용된다.
CREATE OR REPLACE FUNCTION public.diagram_list(p_since timestamptz DEFAULT NULL)
RETURNS json
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path TO 'public'
AS $$
  WITH d AS MATERIALIZED (
    SELECT id, title, image_path, sort_order, created_at,
           model_name, machine_type, kind, manufacturer, catalog_edition, serial_start, serial_end,
           (json_build_array(model_name, machine_type, kind, manufacturer, catalog_edition, serial_start, serial_end))::text AS k
      FROM public.diagrams
     WHERE p_since IS NULL OR updated_at >= p_since
  ), b AS MATERIALIZED (
    SELECT k, row_number() OVER (ORDER BY k) - 1 AS i FROM (SELECT DISTINCT k FROM d) u
  ), r AS MATERIALIZED (
    SELECT d.id, d.title, d.image_path, d.sort_order, floor(extract(epoch FROM d.created_at) * 1000)::bigint AS made, b.i
      FROM d JOIN b USING (k)
     ORDER BY d.sort_order, d.created_at DESC, d.id
  ), t AS (
    SELECT count(*) AS n, coalesce(sum(('x' || left(id::text, 8))::bit(32)::bigint), 0) AS s FROM public.diagrams
  )
  SELECT json_build_object(
    'at', floor(extract(epoch FROM now()) * 1000)::bigint,
    'n', (SELECT n FROM t), 'sum', (SELECT s FROM t),
    'books', coalesce((SELECT json_agg(k::json ORDER BY i) FROM b), '[]'::json),
    'id', coalesce((SELECT json_agg(id) FROM r), '[]'::json),
    'title', coalesce((SELECT json_agg(title) FROM r), '[]'::json),
    'path', coalesce((SELECT json_agg(image_path) FROM r), '[]'::json),
    'sort', coalesce((SELECT json_agg(sort_order) FROM r), '[]'::json),
    'made', coalesce((SELECT json_agg(made) FROM r), '[]'::json),
    'book', coalesce((SELECT json_agg(i) FROM r), '[]'::json));
$$;
REVOKE ALL ON FUNCTION public.diagram_list(timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.diagram_list(timestamptz) TO authenticated;

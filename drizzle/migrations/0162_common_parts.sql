-- 자주 나가는 부품: 고른 기종의 부품책에 있는 번호 가운데 거래 원장에서 실제로 많이 나간 것과, 사용설명서에 가는 때가 적힌 소모품.
-- 천년경영 줄은 품번이 규격 칸에, 전산 줄은 품번 칸에 있다. 손님 이름이나 금액은 돌려주지 않는다.
CREATE OR REPLACE FUNCTION public.common_parts(p_models text[])
RETURNS json
LANGUAGE sql
STABLE
SET search_path TO ''
SET jit TO 'off'
AS $function$
  WITH sheet AS (
    SELECT d.id, d.sort_order, d.model_name FROM public.diagrams d
    WHERE d.kind = 'diagram' AND d.model_name = ANY (p_models[1:40])
  ), book AS MATERIALIZED (
    SELECT upper(btrim(h.part_code)) AS code, max(h.part_name) AS name,
           (array_agg(h.diagram_id ORDER BY s.sort_order, s.id))[1] AS diagram_id, count(DISTINCT h.diagram_id) AS sheets
    FROM sheet s JOIN public.diagram_hotspots h ON h.diagram_id = s.id
    WHERE h.part_code <> '' AND h.target_diagram_id IS NULL GROUP BY 1
  ), line AS MATERIALIZED (
    -- 하루에 한 손님에게 나간 것은 한 번
    SELECT upper(btrim(CASE WHEN l.book = 'app' THEN l.item_code ELSE l.spec END)) AS code, l.customer_id, l.entry_date, sum(l.quantity) AS qty, max(l.item_name) AS name
    FROM public.ledger_entries l
    WHERE l.kind = 'sale' AND l.quantity > 0 AND length(CASE WHEN l.book = 'app' THEN l.item_code ELSE l.spec END) BETWEEN 6 AND 26
    GROUP BY 1, 2, 3
  ), sold AS MATERIALIZED (
    SELECT code, count(*) AS n, sum(qty) AS qty, max(entry_date) AS last_on, (array_agg(name ORDER BY entry_date DESC))[1] AS name
    FROM line WHERE code ~ '[0-9]{3}' GROUP BY code
  ), base AS MATERIALIZED (
    SELECT s.*, regexp_replace(regexp_replace(s.code, '^JD-', ''), '-(YNK|GM|W)$', '') AS plain FROM sold s
  ), link AS MATERIALIZED (
    -- 앞자리나 뒷자리가 같은 것만. 2로 시작하는 표준품(베어링, 볼트, 와셔)은 번호가 곧 크기라 잇지 않는다
    SELECT v.a, v.b FROM public.part_code_links l
    CROSS JOIN LATERAL (VALUES (upper(l.old_code), upper(l.new_code)), (upper(l.new_code), upper(l.old_code))) v(a, b)
    WHERE v.a !~ '^2[0-9]{4}-' AND v.b !~ '^2[0-9]{4}-'
      AND (split_part(v.a, '-', 1) = split_part(v.b, '-', 1) OR split_part(v.a, '-', 2) = split_part(v.b, '-', 2))
    GROUP BY 1, 2
  ), away AS MATERIALIZED (
    SELECT s.* FROM base s LEFT JOIN book b ON b.code = s.plain WHERE b.code IS NULL
  ), found AS (
    SELECT b.code, s.code AS sold_code, s.n, s.qty, s.last_on, s.name
    FROM base s JOIN book b ON b.code = s.plain
    UNION ALL
    -- 이 책에 없는 번호는 설계 변경으로 이어진 번호가 책에 있을 때만
    SELECT * FROM (
      SELECT DISTINCT ON (s.code) k.code, s.code AS sold_code, s.n, s.qty, s.last_on, s.name
      FROM away s JOIN link c ON c.a = s.plain JOIN book k ON k.code = c.b
      ORDER BY s.code, k.code DESC) x
  ), tally AS (
    SELECT f.code, sum(f.n) AS n, sum(f.qty) AS qty, max(f.last_on) AS last_on,
           (array_agg(f.name ORDER BY f.n DESC))[1] AS name,
           json_agg(json_build_object('code', f.sold_code, 'n', f.n) ORDER BY f.n DESC, f.sold_code) AS forms
    FROM found f GROUP BY f.code
  ), model AS MATERIALIZED (
    SELECT DISTINCT m.name FROM (SELECT DISTINCT model_name FROM sheet) s CROSS JOIN LATERAL regexp_split_to_table(s.model_name, '\s*/\s*') m(name)
  ), note AS (
    -- 정비 책과 사용설명서에서 가는 때, 장력, 필터를 적은 것
    SELECT DISTINCT ON (c.code) upper(c.code) AS code, n.id, n.title
    FROM public.service_notes n CROSS JOIN LATERAL unnest(n.part_codes) c(code)
    WHERE n.hidden_at IS NULL AND n.kind = '점검' AND n.title ~ '갈기|가는 때|교환|필터|장력|벨트|소모|주기'
      AND EXISTS (SELECT 1 FROM model m WHERE m.name = ANY (n.models || n.also))
    ORDER BY c.code, n.sort
  ), picked AS (
    SELECT b.code, coalesce(t.name, b.name) AS name, b.name AS book_name, b.diagram_id, b.sheets, coalesce(t.n, 0) AS n, coalesce(t.qty, 0) AS qty,
           t.last_on, coalesce(t.forms, '[]'::json) AS forms, o.title AS note
    FROM book b LEFT JOIN tally t ON t.code = b.code LEFT JOIN note o ON o.code = b.code
    WHERE t.n >= 2 OR o.code IS NOT NULL
    ORDER BY coalesce(t.n, 0) DESC, b.code LIMIT 300
  )
  SELECT json_build_object(
    'since', (SELECT min(l.entry_date) FROM public.ledger_entries l WHERE l.kind = 'sale'),
    'rows', coalesce((SELECT json_agg(p ORDER BY p.n DESC, p.code) FROM picked p), '[]'::json))
$function$;

REVOKE ALL ON FUNCTION public.common_parts(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.common_parts(text[]) TO authenticated;

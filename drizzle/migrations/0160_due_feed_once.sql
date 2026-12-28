-- 홈의 「이번 주에 할 일」이 3초 걸리던 것을 줄인다. 결과는 그대로다.
-- 1) 받을 돈 시효: 물을 때마다 그 값에 맞는 길로 찾게 한다 (SQL 함수는 값을 모른 채 길을 정해 두 배 느렸다). 같은 금액일 때 고르는 이름도 늘 같게 한다.
CREATE OR REPLACE FUNCTION public._receivable_limits(p_on date, p_customer uuid DEFAULT NULL)
RETURNS TABLE (account_id uuid, debtor_id uuid, claim_key text, claim_on date, title text, open_amount bigint, years int,
               book_base date, book_until date, proof_base date, proof_until date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET jit = off SET plan_cache_mode = force_custom_plan AS $$
#variable_conflict use_column
BEGIN RETURN QUERY
WITH s AS (SELECT public.ledger_switch_date() AS d),
bal AS MATERIALIZED (
  SELECT f.customer_id, sum(f.amount - f.paid_amount)::bigint AS owed
    FROM public.finance_records f JOIN public.customers c ON c.id = f.customer_id AND c.account_kind IS DISTINCT FROM 'walkin'
   WHERE f.source_type = 'ledger' AND (p_customer IS NULL OR f.customer_id = p_customer)
   GROUP BY 1 HAVING sum(f.amount - f.paid_amount) > 0),
lines AS (
  SELECT e.customer_id, coalesce(e.for_customer_id, e.customer_id) AS debtor, e.entry_date, e.item_name, coalesce(e.total_amount, 0) AS total, coalesce(e.discount_amount, 0) AS disc, e.origin_type, e.origin_id,
         CASE WHEN e.origin_id IS NOT NULL THEN e.origin_type || ':' || e.origin_id WHEN e.book = 'app' THEN e.source_key
              ELSE concat_ws(':', 'mj', e.book, e.legacy_customer_code, e.entry_date) END AS claim_key
    FROM public.ledger_entries e JOIN bal USING (customer_id), s
   WHERE e.kind IN ('sale', 'discount') AND e.entry_date <= p_on
     AND ((e.book = 'app' AND e.entry_date >= s.d) OR (e.book = 'new' AND e.entry_date < s.d) OR (e.book IN ('old-jh', 'old-gj') AND e.entry_date <= DATE '2025-10-31'))),
-- 그 자리에서 받은 돈과 보상 중고 값은 그 거래에서 바로 뺀다
spot AS (
  SELECT r.customer_id, p.origin_type || ':' || p.origin_id AS claim_key, sum(p.amount) AS paid
    FROM public.finance_payments p JOIN public.finance_records r ON r.id = p.finance_id JOIN bal ON bal.customer_id = r.customer_id
   WHERE p.origin_type IS NOT NULL AND p.origin_id IS NOT NULL GROUP BY 1, 2),
traded AS (
  SELECT 'machine:' || h.id AS claim_key, sum(t.price) AS paid
    FROM public.machine_sales_history h JOIN public.machine_sales_history t ON t.event_type = 'trade_in' AND t.machine_id <> h.machine_id
         AND (t.sale_history_id = h.id OR (t.sale_history_id IS NULL AND t.related_machine_id = h.machine_id AND t.event_date = h.event_date))
   WHERE h.event_type = 'sale' AND t.price > 0 GROUP BY 1),
claims AS (
  SELECT l.customer_id, l.debtor, l.claim_key, min(l.entry_date) AS claim_on, (array_agg(l.item_name ORDER BY l.total DESC, l.item_name))[1] AS title,
         bool_or(l.item_name ~ '(임대|사용료)') AS rent, sum(l.total - l.disc) AS gross
    FROM lines l GROUP BY 1, 2, 3),
plus AS (
  SELECT c.*, greatest(c.gross - coalesce(sp.paid, 0) - coalesce(tr.paid, 0), 0) AS net,
         row_number() OVER (PARTITION BY c.customer_id, c.gross ORDER BY c.claim_on DESC, c.claim_key DESC) AS rn
    FROM claims c LEFT JOIN spot sp ON sp.customer_id = c.customer_id AND sp.claim_key = c.claim_key LEFT JOIN traded tr ON tr.claim_key = c.claim_key WHERE c.gross > 0),
minus AS (SELECT customer_id, -gross AS gross, count(*) AS n FROM claims WHERE gross < 0 GROUP BY 1, 2), -- 같은 금액의 취소 줄과는 서로 지운다
walk AS (
  SELECT p.*, b.owed, coalesce(sum(p.net) OVER (PARTITION BY p.customer_id ORDER BY p.claim_on DESC, p.claim_key DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS newer
    FROM plus p JOIN bal b USING (customer_id) LEFT JOIN minus m USING (customer_id, gross) WHERE p.rn > coalesce(m.n, 0) AND p.net > 0),
open AS MATERIALIZED (SELECT w.*, least(w.net, w.owed - w.newer)::bigint AS open_amount FROM walk w WHERE w.owed > w.newer),
people AS (SELECT customer_id AS who FROM open UNION SELECT debtor FROM open),
-- 갚거나 인정한 날. 할인, 금융회사가 낸 돈, 맡아 둔 돈에서 뺀 것, 그 자리에서 받은 돈은 「빚을 인정한 것」으로 세지 않는다
acks AS MATERIALIZED (
  SELECT r.customer_id AS who, p.paid_date AS d, EXISTS (SELECT 1 FROM public.bank_tx_allocations a WHERE a.finance_payment_id = p.id) AS proof, NULL::text[] AS keys
    FROM public.finance_payments p JOIN public.finance_records r ON r.id = p.finance_id JOIN people ON people.who = r.customer_id
   WHERE NOT coalesce(p.is_discount, false) AND p.origin_type IS NULL AND p.advance_id IS NULL AND p.amount > 0 AND coalesce(p.method, '') NOT IN ('융자금', '판매금융', '계약금') AND p.paid_date <= p_on
  UNION ALL
  SELECT e.customer_id, e.entry_date, false, NULL FROM public.ledger_entries e JOIN people ON people.who = e.customer_id, s
   WHERE e.kind = 'payment' AND e.paid_amount > 0 AND e.book <> 'app' AND e.entry_date < s.d AND e.entry_date <= p_on
  UNION ALL
  SELECT v.customer_id, v.on_date, v.proof <> '없음', v.claim_keys FROM public.debt_events v JOIN people ON people.who = v.customer_id
   WHERE v.kind IN ('일부 변제', '잔액 확인서', '서명한 약속') AND v.on_date <= p_on),
-- 사람마다 한 번만 모은다 (줄마다 다시 찾으면 느리다). 특정 거래만 인정한 확인서는 아래 keyed 로 따로
sets AS MATERIALIZED (SELECT who, array_agg(DISTINCT d) AS d, array_agg(DISTINCT d) FILTER (WHERE proof) AS dp FROM acks WHERE keys IS NULL GROUP BY who),
keyed AS (SELECT a.who, k AS claim_key, array_agg(DISTINCT a.d) AS d, array_agg(DISTINCT a.d) FILTER (WHERE a.proof) AS dp FROM acks a, unnest(a.keys) k WHERE a.keys IS NOT NULL GROUP BY 1, 2),
won AS (
  SELECT o.claim_key, o.customer_id, max(v.on_date) AS d FROM open o JOIN public.debt_events v
      ON v.customer_id = o.debtor AND v.kind = '확정' AND v.on_date <= p_on AND (v.claim_keys IS NULL OR o.claim_key = ANY (v.claim_keys)) GROUP BY 1, 2)
SELECT o.customer_id, o.debtor, o.claim_key, o.claim_on, o.title, o.open_amount, y.n, bk.base_on, bk.until_on, pr.base_on, pr.until_on
  FROM open o LEFT JOIN won w USING (customer_id, claim_key)
  CROSS JOIN LATERAL (SELECT CASE WHEN w.d IS NOT NULL THEN 10 WHEN o.rent THEN 1 ELSE 3 END AS n, coalesce(w.d, o.claim_on) AS st) y
  LEFT JOIN sets sd ON sd.who = o.debtor LEFT JOIN sets sa ON sa.who = o.customer_id AND o.customer_id <> o.debtor LEFT JOIN keyed k ON k.who = o.debtor AND k.claim_key = o.claim_key
  CROSS JOIN LATERAL public._limit_from(y.st, y.n, coalesce(sd.d, '{}') || coalesce(sa.d, '{}') || coalesce(k.d, '{}')) bk
  CROSS JOIN LATERAL public._limit_from(y.st, y.n, coalesce(sd.dp, '{}') || coalesce(k.dp, '{}')) pr
UNION ALL
SELECT b.customer_id, b.customer_id, NULL, NULL, '언제 생겼는지 모르는 이월', x.rest, 3, NULL, NULL, NULL, NULL
  FROM bal b CROSS JOIN LATERAL (SELECT b.owed - coalesce(sum(o.open_amount), 0)::bigint AS rest FROM open o WHERE o.customer_id = b.customer_id) x
 WHERE x.rest > 0;
END $$;

-- 2) 기한 목록: 모으는 일을 두 번 하지 않고 한 번만 한다
CREATE OR REPLACE FUNCTION public.due_feed(p_days int DEFAULT 14)
RETURNS TABLE (source text, source_id text, area text, title text, due_on date, days int, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH t AS (SELECT (now() AT TIME ZONE 'Asia/Seoul')::date AS d),
  f AS MATERIALIZED (SELECT x.* FROM t CROSS JOIN LATERAL public._due_feed_all(t.d, t.d + least(greatest(p_days, 0), 120)) x),
  ok AS MATERIALIZED (SELECT a.audience, public._due_ok(auth.uid(), a.audience) AS y FROM (SELECT DISTINCT f.audience FROM f) a)
  SELECT f.source, f.source_id, f.area, f.title, f.due_on, (f.due_on - t.d)::int, f.url
    FROM t CROSS JOIN f JOIN ok ON ok.audience = f.audience AND ok.y
   WHERE f.people IS NULL OR auth.uid() = ANY (f.people)
   ORDER BY f.due_on, f.title
$$;

REVOKE ALL ON FUNCTION public._receivable_limits(date, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.due_feed(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.due_feed(int) TO authenticated;

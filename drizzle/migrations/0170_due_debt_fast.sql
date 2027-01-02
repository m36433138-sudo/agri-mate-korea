-- 홈의 「이번 주에 할 일」에서 받을 돈 시효를 빨리 찾는다. 결과는 그대로다 (src/lib/debtLimitsSql.test.ts 가 전체 계산과 견준다).
-- 기한이 이 사이에 닿으려면 1·3·10년 전 그 무렵에 거래, 입금, 확인서가 있어야 한다. 그런 고객만 먼저 추려 셈한다. 많으면 한 번에 다 세는 쪽이 빠르다.
CREATE OR REPLACE FUNCTION public._due_feed_debt(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET jit = off AS $$
DECLARE _who uuid[]; _n bigint; _d date;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public._can_manage_receivables() THEN RETURN; END IF;
  WITH w AS MATERIALIZED (SELECT y, (p_today - make_interval(years => y))::date - 1 AS f, (p_until - make_interval(years => y))::date + 1 AS u FROM unnest(ARRAY[1, 3, 10]) y),
  hit AS (
    SELECT e.customer_id AS id FROM w JOIN public.ledger_entries e ON e.entry_date BETWEEN w.f AND w.u WHERE e.kind IN ('sale', 'discount')
    UNION SELECT b.id FROM w JOIN public.finance_payments p ON p.paid_date BETWEEN w.f AND w.u JOIN public.finance_records r ON r.id = p.finance_id CROSS JOIN LATERAL (VALUES (r.customer_id), (public._bill_customer(r.customer_id))) b(id)
    UNION SELECT b.id FROM w JOIN public.debt_events v ON v.on_date BETWEEN w.f AND w.u CROSS JOIN LATERAL (VALUES (v.customer_id), (public._bill_customer(v.customer_id))) b(id))
  SELECT array_agg(o.id) INTO _who FROM (SELECT f.customer_id AS id FROM public.finance_records f WHERE f.source_type = 'ledger' GROUP BY 1 HAVING sum(f.amount - f.paid_amount) > 0) o JOIN hit USING (id);
  IF cardinality(_who) > 30 THEN
    SELECT count(*), min(x.d) INTO _n, _d FROM (SELECT min(l.proof_until) AS d FROM public._receivable_limits(p_today) l WHERE l.proof_until BETWEEN p_today AND p_until GROUP BY l.account_id) x;
  ELSE
    SELECT count(*), min(x.d) INTO _n, _d FROM (SELECT min(l.proof_until) AS d FROM unnest(_who) h(id) CROSS JOIN LATERAL public._receivable_limits(p_today, h.id) l WHERE l.proof_until BETWEEN p_today AND p_until GROUP BY l.account_id) x;
  END IF;
  IF _n > 0 THEN RETURN QUERY SELECT 'limit'::text, 'manage_receivables'::text, NULL::uuid[], '미수금'::text, '받을 돈 시효가 가까운 고객 ' || _n || '명 (참고)', _d, '/receivables?tab=limits'::text; END IF;
  RETURN QUERY SELECT 'court'::text, 'manage_receivables'::text, NULL::uuid[], '미수금'::text, '내용증명 뒤 6개월이 다가오는 고객 ' || count(*) || '명', min(x.d), '/receivables?tab=limits'::text
    FROM (SELECT (max(v.on_date) + interval '6 months')::date AS d FROM public.debt_events v WHERE v.kind = '내용증명' AND public._ledger_balance(public._bill_customer(v.customer_id)) > 0
           AND NOT EXISTS (SELECT 1 FROM public.debt_events c WHERE c.customer_id = v.customer_id AND c.kind IN ('지급명령 신청', '소송', '확정') AND c.on_date >= v.on_date) GROUP BY v.customer_id) x
   WHERE x.d BETWEEN p_today AND p_until HAVING count(*) > 0;
END $$;

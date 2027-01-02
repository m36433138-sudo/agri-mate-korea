-- 0170 은 1년 전 일반 판매까지 추려서 고객이 많아졌다. 1년은 임대료가 있는 고객, 10년은 확정 기록이 있는 고객에게만 해당된다. 결과는 그대로다.
CREATE OR REPLACE FUNCTION public._due_feed_debt(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET jit = off AS $$
DECLARE _who uuid[]; _n bigint; _d date;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public._can_manage_receivables() THEN RETURN; END IF;
  WITH w AS MATERIALIZED (SELECT y, (p_today - make_interval(years => y))::date - 1 AS f, (p_until - make_interval(years => y))::date + 1 AS u FROM unnest(ARRAY[1, 3, 10]) y),
  hit AS (
    SELECT w.y, e.customer_id AS id FROM w JOIN public.ledger_entries e ON e.entry_date BETWEEN w.f AND w.u WHERE e.kind IN ('sale', 'discount')
    UNION SELECT w.y, b.id FROM w JOIN public.finance_payments p ON p.paid_date BETWEEN w.f AND w.u JOIN public.finance_records r ON r.id = p.finance_id CROSS JOIN LATERAL (VALUES (r.customer_id), (public._bill_customer(r.customer_id))) b(id)
    UNION SELECT w.y, b.id FROM w JOIN public.debt_events v ON v.on_date BETWEEN w.f AND w.u CROSS JOIN LATERAL (VALUES (v.customer_id), (public._bill_customer(v.customer_id))) b(id)),
  owe AS (SELECT f.customer_id AS id FROM public.finance_records f WHERE f.source_type = 'ledger' GROUP BY 1 HAVING sum(f.amount - f.paid_amount) > 0)
  SELECT array_agg(DISTINCT o.id) INTO _who FROM owe o JOIN hit h USING (id)
   WHERE h.y = 3
      OR (h.y = 1 AND EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.customer_id = o.id AND e.item_name ~ '(임대|사용료)'))
      OR (h.y = 10 AND EXISTS (SELECT 1 FROM public.debt_events v WHERE v.kind = '확정' AND (v.customer_id = o.id OR public._bill_customer(v.customer_id) = o.id
                                 OR EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.customer_id = o.id AND e.for_customer_id = v.customer_id))));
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

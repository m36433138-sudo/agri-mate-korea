-- 통장 「잔액 끊김」을 같은 날 안에서는 순서가 바뀌어도 끊김으로 세지 않는다.
-- NH 일괄이체는 묶음을 접수한 시각(예 15:03:01)이 찍히지만 잔액은 몇 분 뒤 다른 거래와 섞여 움직여서,
-- 시각 순서로 줄을 세우면 잔액이 이어지지 않는 것처럼 보였다. 빠진 거래는 그 앞 잔액을 가진 줄이 어디에도 없으니 여전히 끊김으로 잡힌다.
-- 바뀐 곳은 gaps 의 NOT EXISTS 조건(1분 → 같은 날 또는 10분 안)뿐이다.
CREATE OR REPLACE FUNCTION public.bank_account_balances(p_on date DEFAULT NULL)
RETURNS TABLE (id uuid, company_id uuid, company_name text, entity_type text, branch text, nickname text, bank_code text, bank_name text, account_number_masked text,
  is_active boolean, sort_order int, opening_balance bigint, opening_date date, balance bigint, book_balance bigint, bank_balance bigint, bank_balance_at timestamptz,
  diff bigint, gap_count int, first_gap_on date, day_in bigint, day_out bigint, pending_in_count int, pending_in_amount bigint, pending_out_count int, pending_out_amount bigint,
  last_tx_at timestamptz, last_synced_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE _on date := coalesce(p_on, (now() AT TIME ZONE 'Asia/Seoul')::date);
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  RETURN QUERY
  WITH t AS (
    SELECT x.*, CASE x.direction WHEN 'in' THEN x.amount ELSE -x.amount END AS signed,
           row_number() OVER w AS rn,
           a.opening_balance + sum(CASE x.direction WHEN 'in' THEN x.amount ELSE -x.amount END) OVER (w ROWS UNBOUNDED PRECEDING) AS running,
           CASE WHEN row_number() OVER w = 1 THEN a.opening_balance ELSE lag(x.balance_after) OVER w END AS prev_balance
      FROM public.bank_transactions x JOIN public.bank_accounts a ON a.id = x.bank_account_id
     WHERE x.tx_date BETWEEN a.opening_date AND _on
    WINDOW w AS (PARTITION BY x.bank_account_id ORDER BY x.occurred_at, x.line_no NULLS LAST, x.created_at, x.id)
  ), gaps AS (
    SELECT t.bank_account_id, count(*)::int AS n, min(t.tx_date) AS first_on FROM t
     WHERE t.balance_after IS NOT NULL AND t.prev_balance IS NOT NULL AND t.prev_balance + t.signed <> t.balance_after
       -- 문자는 분까지만 찍히고, 일괄이체는 접수 시각이 찍혀 같은 날 안에서는 순서가 바뀔 수 있다 (자정 넘김은 10분까지)
       AND NOT EXISTS (SELECT 1 FROM public.bank_transactions y WHERE y.bank_account_id = t.bank_account_id AND y.id <> t.id
                          AND (y.tx_date = t.tx_date OR y.occurred_at BETWEEN t.occurred_at - interval '10 minutes' AND t.occurred_at + interval '10 minutes')
                          AND y.balance_after = t.balance_after - t.signed)
     GROUP BY 1
  ), last_known AS (
    SELECT DISTINCT ON (t.bank_account_id) t.bank_account_id, t.balance_after, t.occurred_at, t.running FROM t WHERE t.balance_after IS NOT NULL
     ORDER BY t.bank_account_id, t.rn DESC
  ), s AS (
    SELECT t.bank_account_id, sum(t.signed)::bigint AS net, max(t.occurred_at) AS last_at,
           coalesce(sum(t.amount) FILTER (WHERE t.tx_date = _on AND t.direction = 'in'), 0)::bigint AS d_in,
           coalesce(sum(t.amount) FILTER (WHERE t.tx_date = _on AND t.direction = 'out'), 0)::bigint AS d_out,
           (count(*) FILTER (WHERE t.match_status = 'pending' AND t.direction = 'in'))::int AS pin,
           coalesce(sum(t.amount) FILTER (WHERE t.match_status = 'pending' AND t.direction = 'in'), 0)::bigint AS pin_amt,
           (count(*) FILTER (WHERE t.match_status = 'pending' AND t.direction = 'out'))::int AS pout,
           coalesce(sum(t.amount) FILTER (WHERE t.match_status = 'pending' AND t.direction = 'out'), 0)::bigint AS pout_amt
      FROM t GROUP BY 1
  )
  SELECT a.id, a.company_id, c.company_name, c.entity_type, a.branch, a.nickname, a.bank_code, a.bank_name, a.account_number_masked, a.is_active, a.sort_order,
         a.opening_balance, a.opening_date,
         -- 은행 잔액을 알면 그 뒤 잔액 없는 줄만 더하고, 모르면 센 잔액
         coalesce(k.balance_after + (a.opening_balance + coalesce(s.net, 0) - k.running), a.opening_balance + coalesce(s.net, 0))::bigint,
         (a.opening_balance + coalesce(s.net, 0))::bigint, k.balance_after, k.occurred_at, (k.running - k.balance_after)::bigint,
         coalesce(g.n, 0), g.first_on, coalesce(s.d_in, 0)::bigint, coalesce(s.d_out, 0)::bigint,
         coalesce(s.pin, 0), coalesce(s.pin_amt, 0)::bigint, coalesce(s.pout, 0), coalesce(s.pout_amt, 0)::bigint, s.last_at, a.last_synced_at
    FROM public.bank_accounts a JOIN public.companies c ON c.id = a.company_id
    LEFT JOIN s ON s.bank_account_id = a.id LEFT JOIN last_known k ON k.bank_account_id = a.id LEFT JOIN gaps g ON g.bank_account_id = a.id
   ORDER BY a.is_active DESC, a.sort_order, c.sort_order, a.created_at;
END $$;

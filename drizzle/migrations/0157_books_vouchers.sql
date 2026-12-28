-- 저장되는 전표와 월 손익 (0157)
-- 화면(매출·매입·지출·통장·급여)이 원본이고, 전표는 거기서 다시 셈해 저장한 것이다. 저장할 때 트리거로 만들지 않으므로 현장 저장은 전혀 달라지지 않는다.
-- · 규칙은 src/lib/douzoneExport.ts · bankVouchers.ts 와 같다. 한쪽을 고치면 다른 쪽도 고친다(books2Sql.test.ts 가 줄마다 견준다)
-- · 마감한 달의 전표는 굳고, 뒤늦게 달라진 만큼은 아직 열린 첫날의 「정정」 전표 한 장으로 모은다
-- · 차변 = 대변은 표의 CHECK 가 지킨다. 표에는 아무도 직접 손대지 못하고 아래 함수로만 읽고 쓴다
-- · 적은 사람의 급여 합계는 곧 한 사람 월급이라 secret 으로 표시하고 급여를 보는 사람에게만 보인다

-- ───────── 1. 도움 함수 ─────────
/* 계정과 금액(+ 차변, − 대변)으로 전표 줄을 만든다. 0원은 뺀다 */
CREATE OR REPLACE FUNCTION public._gl_lines(p_keys text[], p_amounts bigint[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('k', t.k, 's', CASE WHEN t.a > 0 THEN 'D' ELSE 'C' END, 'a', abs(t.a)) ORDER BY t.i), '[]'::jsonb)
    FROM unnest(p_keys, p_amounts) WITH ORDINALITY t(k, a, i) WHERE coalesce(t.a, 0) <> 0
$$;
CREATE OR REPLACE FUNCTION public._gl_balanced(p jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT jsonb_typeof(p) = 'array' AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p) x WHERE coalesce(x->>'s', '') NOT IN ('D', 'C') OR coalesce(x->>'k', '') = '' OR coalesce((x->>'a')::bigint, 0) <= 0)
     AND coalesce((SELECT sum(CASE WHEN x->>'s' = 'D' THEN (x->>'a')::bigint ELSE -(x->>'a')::bigint END) FROM jsonb_array_elements(p) x), 0) = 0
$$;
CREATE OR REPLACE FUNCTION public._gl_clip(p text, n int DEFAULT 60) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE WHEN char_length(t) > n THEN left(t, n - 1) || '…' ELSE t END FROM (SELECT btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')) AS t) x
$$;
/* 돈이 오간 계정: douzoneExport.ts receiptKey / purchaseCreditKey / expenseCreditKey / vendorPaymentCreditKey 와 같다 */
CREATE OR REPLACE FUNCTION public._gl_money_key(p_what text, p_method text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT CASE p_what
    WHEN 'receipt' THEN CASE WHEN m = '대물' THEN 'inventory' WHEN m ~ '융자|판매금융' THEN 'payable' WHEN m ~ '현금' THEN 'cash' WHEN m ~ '카드' THEN 'card_receipt' WHEN m ~ '통장|이체|계좌|은행' THEN 'bank' ELSE 'receipt_other' END
    WHEN 'purchase' THEN CASE WHEN m ~ '외상' THEN 'payable' WHEN m ~ '어음' THEN 'note_payable' WHEN m ~ '체크' THEN 'bank' WHEN m ~ '카드|신용' THEN 'accrued' WHEN m ~ '현금' THEN 'cash' WHEN m ~ '이체|계좌|통장|은행' THEN 'bank' ELSE 'pay_other' END
    WHEN 'expense' THEN CASE WHEN m ~ '외상|카드|신용' AND m !~ '체크' THEN 'accrued' WHEN m ~ '어음' THEN 'note_payable' WHEN m ~ '현금' THEN 'cash' WHEN m ~ '체크|이체|계좌|통장|은행' THEN 'bank' ELSE 'pay_other' END
    WHEN 'vendor' THEN CASE WHEN m ~ '어음' THEN 'note_payable' WHEN m ~ '카드|신용' AND m !~ '체크' THEN 'accrued' WHEN m ~ '현금' THEN 'cash' WHEN m ~ '체크|이체|계좌|통장|은행' THEN 'bank' ELSE 'pay_other' END
    WHEN 'advance' THEN CASE WHEN m ~ '현금' THEN 'cash' WHEN m ~ '카드' THEN 'card_receipt' ELSE 'bank' END
  END FROM (SELECT btrim(coalesce(p_method, '')) AS m) x
$$;
/* 판 기계의 매입 원가. how: 원가표(판매 손익에 적음) / 매입가(기계에 적힌 매입가·받은 중고 값) / 모름. 부가세 포함으로 적힌 것이 분명하면 공급가로 바꾼다 */
CREATE OR REPLACE FUNCTION public._gl_machine_cost(p_history uuid) RETURNS TABLE(cost bigint, how text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT CASE WHEN x.c > 1 THEN CASE WHEN x.basis = '포함' AND x.c = x.pp THEN round(x.c / 1.1)::bigint ELSE x.c END END,
         CASE WHEN x.c > 1 THEN CASE WHEN x.sheet > 1 THEN '원가표' ELSE '매입가' END ELSE '모름' END
    FROM (SELECT sc.sheet, m.purchase_price::bigint AS pp, m.price_basis AS basis,
                 coalesce(nullif(greatest(sc.sheet, 1), 1),
                   (SELECT t.price::bigint FROM public.machine_sales_history t WHERE t.machine_id = h.machine_id AND t.event_type = 'trade_in' AND t.created_at < h.created_at AND coalesce(t.price, 0) > 0 ORDER BY t.created_at DESC LIMIT 1),
                   CASE WHEN NOT EXISTS (SELECT 1 FROM public.machine_sales_history n WHERE n.machine_id = h.machine_id AND n.created_at > h.created_at AND n.event_type IN ('sale', 'trade_in')) THEN m.purchase_price::bigint END) AS c
            FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id
            LEFT JOIN LATERAL (SELECT s.purchase_cost AS sheet FROM public.machine_sale_costs s WHERE s.history_id = h.id OR (s.history_id IS NULL AND s.machine_id = h.machine_id AND public._sale_cancelled(h.id)) ORDER BY (s.history_id IS NOT NULL) DESC LIMIT 1) sc ON true
           WHERE h.id = p_history) x
$$;

/* 장부 자산의 감가상각은 0158 이 채운다 */
DO $$ BEGIN
  IF to_regprocedure('public._gl_draft_assets(date, date)') IS NULL THEN
    CREATE FUNCTION public._gl_draft_assets(p_from date, p_to date)
      RETURNS TABLE(key text, d date, company_id uuid, branch text, partner text, memo text, flags text[], lines jsonb)
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS 'SELECT NULL::text, NULL::date, NULL::uuid, NULL::text, NULL::text, NULL::text, NULL::text[], NULL::jsonb WHERE false';
  END IF;
END $$;

-- ───────── 2. 원본에서 전표를 셈하기 (저장하지 않는다) ─────────
/* grp: trade = 세무사 자료와 같은 전표, close = 원가·급여·감가상각처럼 결산에 쓰는 전표. 줄이 비어 있으면 금액을 몰라 비워 둔 것 */
CREATE OR REPLACE FUNCTION public._gl_draft(p_from date, p_to date)
RETURNS TABLE(key text, grp text, source text, origin_type text, origin_id uuid, d date, company_id uuid, branch text, partner text, bizno text, memo text, vat jsonb, flags text[], lines jsonb, book text, secret boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
  WITH s AS (SELECT public.ledger_switch_date() AS d),
  l AS MATERIALIZED (
    SELECT e.*, CASE WHEN e.book = 'app' THEN 'app' ELSE 'mj' END AS src, coalesce(e.item_name, '') LIKE '환불 지급%' AS refund
      FROM public.ledger_entries e, s
     WHERE e.entry_date BETWEEN p_from AND p_to AND ((e.book = 'new' AND e.entry_date < s.d) OR (e.book = 'app' AND e.entry_date >= s.d))
       AND ((e.kind = 'sale' AND coalesce(e.total_amount, 0) <> 0) OR (e.kind = 'payment' AND coalesce(e.paid_amount, 0) <> 0) OR (e.kind = 'discount' AND coalesce(e.discount_amount, 0) <> 0))),
  cs AS MATERIALIZED (SELECT c.line_id, c.origin, c.origin_id, c.company_id FROM public._company_sales(p_from, p_to) c),
  -- 거래마다 사업자와 지점 (매출 줄이 있으면 _company_sales 의 답, 없으면 하나씩)
  o AS MATERIALIZED (
    SELECT x.origin_type, x.origin_id, b.branch, CASE WHEN c.known THEN c.co ELSE (SELECT z.company_id FROM public._company_of(x.origin_type, x.origin_id) z) END AS company_id
      FROM (SELECT DISTINCT l.origin_type, l.origin_id FROM l WHERE l.book = 'app' AND l.origin_id IS NOT NULL) x
      LEFT JOIN (SELECT cs.origin, cs.origin_id, min(cs.company_id::text)::uuid AS co, true AS known FROM cs WHERE cs.origin_id IS NOT NULL GROUP BY 1, 2) c ON c.origin = x.origin_type AND c.origin_id = x.origin_id
      LEFT JOIN LATERAL public._company_base(x.origin_type, x.origin_id) b ON true),
  sale AS (
    SELECT l.entry_date AS d, l.src, l.origin_type AS ot, l.origin_id AS oid, l.customer_id AS cid, coalesce(c.name, '(고객 없음)') AS partner, c.business_number AS bizno,
           CASE WHEN l.origin_type = 'machine' THEN 'machine' WHEN coalesce(l.item_name, '') ~ '^(공임|출장)' THEN 'labor' ELSE 'goods' END AS cls,
           coalesce(l.tax_type, CASE WHEN coalesce(l.vat_amount, 0) <> 0 THEN '과세' ELSE '영세' END) AS tax, l.refund,
           CASE WHEN l.refund THEN substring(l.item_name FROM '환불 지급\(([^)]*)\)') END AS rm, sign(l.total_amount)::int AS sg,
           sum(coalesce(l.vat_amount, 0))::bigint AS v, sum(l.total_amount)::bigint AS t,
           left(string_agg(DISTINCT regexp_replace(coalesce(l.item_name, ''), '\s+', ' ', 'g'), ', '), 120) AS items,
           min(CASE WHEN l.book = 'app' THEN o.company_id ELSE cs.company_id END::text)::uuid AS co, min(CASE WHEN l.book = 'app' THEN o.branch ELSE c.branch END) AS br
      FROM l LEFT JOIN public.customers c ON c.id = l.customer_id LEFT JOIN o ON o.origin_type = l.origin_type AND o.origin_id = l.origin_id LEFT JOIN cs ON cs.line_id = l.id
     WHERE l.kind = 'sale' GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12),
  rcpt AS (
    SELECT l.id, l.source_key AS sk, l.entry_date AS d, l.src, l.kind, l.origin_type AS ot, l.origin_id AS oid, l.customer_id AS cid, coalesce(c.name, '(고객 없음)') AS partner, c.business_number AS bizno,
           coalesce(fp.method, CASE WHEN l.origin_type = 'machine' AND coalesce(l.item_name, '') NOT LIKE '입금%' THEN '대물' ELSE substring(coalesce(l.item_name, '') FROM '^입금\(([^)]*)\)') END) AS method,
           fp.bank_account AS acct, CASE WHEN l.kind = 'discount' THEN l.discount_amount ELSE l.paid_amount END::bigint AS a, l.item_name AS item,
           CASE WHEN l.book = 'app' THEN o.company_id END AS co, CASE WHEN l.book = 'app' THEN o.branch ELSE c.branch END AS br
      FROM l LEFT JOIN public.customers c ON c.id = l.customer_id LEFT JOIN o ON o.origin_type = l.origin_type AND o.origin_id = l.origin_id
      LEFT JOIN public.finance_payments fp ON l.origin_type = 'payment' AND fp.id = l.origin_id
     WHERE l.kind IN ('payment', 'discount')),
  -- 통장: 월급은 날짜·통장별 합계만 (bank_flow_export 와 같은 묶음)
  pay AS (
    SELECT t.tx_date AS d, t.direction AS dir, a.period, b.id AS bid, b.nickname AS acct, b.company_id AS co, b.branch AS br, sum(a.amount)::bigint AS a, count(DISTINCT t.id)::int AS n, max(coalesce(t.counterparty, t.description, '')) AS who
      FROM public.bank_tx_allocations a JOIN public.bank_transactions t ON t.id = a.transaction_id JOIN public.bank_accounts b ON b.id = t.bank_account_id
     WHERE t.tx_date BETWEEN p_from AND p_to AND t.match_status = 'matched' AND a.kind = 'payroll' GROUP BY 1, 2, 3, 4, 5, 6, 7),
  bk AS (
    SELECT a.id, t.tx_date AS d, t.direction AS dir, a.kind, a.amount::bigint AS a, coalesce(a.fee, 0)::bigint AS fee, coalesce(a.label, '') AS label, a.period, a.note, coalesce(t.counterparty, t.description, '') AS party,
           b.nickname AS acct, b.company_id AS co, b.branch AS br, coalesce(ln.nickname, ln.loan_kind) AS loan, ln.lender, CASE WHEN ln.first_maturity - ln.start_date > 366 THEN 'bank:loan_long' ELSE 'bank:loan_short' END AS lk,
           c.name AS customer, v.name AS vendor, k.name AS card, a.vendor_payment_id IS NOT NULL AS posted, CASE WHEN t.direction = 'out' THEN 1 ELSE -1 END AS sg
      FROM public.bank_tx_allocations a JOIN public.bank_transactions t ON t.id = a.transaction_id JOIN public.bank_accounts b ON b.id = t.bank_account_id
      LEFT JOIN public.loans ln ON ln.id = a.loan_id LEFT JOIN public.customers c ON c.id = a.customer_id LEFT JOIN public.vendors v ON v.id = a.vendor_id LEFT JOIN public.company_cards k ON k.id = a.card_id
     WHERE t.tx_date BETWEEN p_from AND p_to AND t.match_status = 'matched' AND a.kind NOT IN ('customer', 'vendor', 'expense', 'payroll')),
  bk2 AS (
    SELECT bk.*, m.* FROM bk, LATERAL (SELECT
        CASE bk.kind WHEN 'card_settlement' THEN 'accrued'
          WHEN 'tax' THEN CASE WHEN bk.label IN ('국민연금', '건강보험', '고용·산재보험', '4대보험') THEN 'bank:insurance' WHEN bk.label IN ('원천세', '지방소득세') THEN 'bank:withholding' WHEN bk.label = '부가세' THEN 'bank:vat' WHEN bk.label = '법인세·종합소득세' THEN 'bank:corp_tax' ELSE 'bank:tax_other' END
          WHEN 'loan_principal' THEN bk.lk WHEN 'loan_in' THEN bk.lk WHEN 'loan_interest' THEN 'bank:loan_interest' WHEN 'bill' THEN 'note_payable' WHEN 'advance' THEN 'bank:advance'
          WHEN 'owner' THEN CASE WHEN bk.dir = 'out' THEN 'bank:owner_out' ELSE 'bank:owner_in' END WHEN 'deposit' THEN 'bank:deposit' WHEN 'interest_income' THEN 'bank:interest_income'
          WHEN 'insurance' THEN 'bank:misc_income' WHEN 'subsidy' THEN 'bank:misc_income' WHEN 'tax_refund' THEN 'bank:vat' WHEN 'vendor_refund' THEN 'payable'
          ELSE CASE WHEN bk.dir = 'out' THEN 'bank:unknown_out' ELSE 'bank:unknown_in' END END AS k,
        CASE bk.kind WHEN 'card_settlement' THEN '카드대금' WHEN 'tax' THEN '세금·보험' WHEN 'loan_principal' THEN '대출' WHEN 'loan_in' THEN '대출' WHEN 'loan_interest' THEN '대출' WHEN 'bill' THEN '어음' WHEN 'advance' THEN '계약금'
          WHEN 'owner' THEN '대표 돈' WHEN 'deposit' THEN '보증금' ELSE CASE WHEN bk.dir = 'out' AND bk.kind NOT IN ('card_payout', 'interest_income', 'insurance', 'subsidy', 'tax_refund', 'vendor_refund') THEN '그 밖 출금' ELSE '그 밖 입금' END END AS src) m
     WHERE bk.a <> 0 AND NOT (bk.kind = 'vendor_refund' AND bk.posted)),
  mon AS (SELECT g::date AS m0, (g + interval '1 month - 1 day')::date AS m1 FROM generate_series(date_trunc('month', p_from), date_trunc('month', least(p_to, (current_date + 31))), interval '1 month') g
           WHERE (g + interval '1 month - 1 day')::date BETWEEN p_from AND p_to),
  inv AS MATERIALIZED (
    SELECT date_trunc('month', v.move_date)::date AS m0, v.branch AS br, v.grp, -sum(v.amount)::bigint AS a, count(DISTINCT v.part_code) FILTER (WHERE coalesce(v.cost, 0) = 0)::int AS nocost
      FROM public._inv_valued_moves(least(p_to, current_date + 31)) v WHERE v.move_date >= date_trunc('month', p_from) AND v.op <> 'opening' AND v.grp IN ('출고', '기계')
       AND EXISTS (SELECT 1 FROM mon) GROUP BY 1, 2, 3),
  sold AS (
    -- 판 기계: 판 날에 원가를 넣고, 반납받으면 그날 되돌린다. 천년경영 때 기록(판매 이력 없음)은 기계에 적힌 매입가만 안다
    SELECT 'machine|' || h.id AS key, h.id AS hid, h.event_date AS d, 1 AS sg, concat_ws(' ', nullif(m.manufacturer, ''), m.model_name) AS label, c.cost, c.how, NULL::text AS sp
      FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id LEFT JOIN public.machine_sale_costs sc ON sc.history_id = h.id, LATERAL public._gl_machine_cost(h.id) c
     WHERE h.event_type = 'sale' AND h.event_date BETWEEN p_from AND p_to AND coalesce(m.machine_type, '') NOT IN ('타사기계', '타사구매') AND NOT (h.related_machine_id IS NOT NULL AND coalesce(h.price, 0) = 0 AND sc.id IS NULL)
    UNION ALL
    SELECT 'machine|' || r.id, x.id, r.event_date, -1, concat_ws(' ', nullif(m.manufacturer, ''), m.model_name) || ' 반납', c.cost, c.how, NULL
      FROM public.machine_sales_history r JOIN public.machines m ON m.id = r.machine_id
      JOIN LATERAL (SELECT h.id FROM public.machine_sales_history h WHERE h.machine_id = r.machine_id AND h.event_type = 'sale' AND h.created_at < r.created_at ORDER BY h.created_at DESC LIMIT 1) x ON true, LATERAL public._gl_machine_cost(x.id) c
     WHERE r.event_type = 'return' AND r.event_date BETWEEN p_from AND p_to AND coalesce(m.machine_type, '') NOT IN ('타사기계', '타사구매')
    UNION ALL
    SELECT 'machine|m' || m.id, NULL, m.sale_date, 1, concat_ws(' ', nullif(m.manufacturer, ''), m.model_name), CASE WHEN m.purchase_price > 1 THEN CASE WHEN m.price_basis = '포함' THEN round(m.purchase_price / 1.1)::bigint ELSE m.purchase_price::bigint END END,
           CASE WHEN m.purchase_price > 1 THEN '매입가' ELSE '모름' END, m.salesperson
      FROM public.machines m WHERE m.sale_date BETWEEN p_from AND p_to AND coalesce(m.machine_type, '') NOT IN ('타사기계', '타사구매')
       AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history x WHERE x.machine_id = m.id AND x.event_type = 'sale') AND NOT (m.mounted_on IS NOT NULL AND coalesce(m.sale_price, 0) = 0)),
  sold2 AS (SELECT sold.*, coalesce(b.branch, public._staff_branch(sold.sp)) AS br, CASE WHEN sold.hid IS NOT NULL THEN (SELECT z.company_id FROM public._company_of('machine', sold.hid) z) ELSE public._company_rule('기계 판매', public._staff_branch(sold.sp), sold.d) END AS co
              FROM sold LEFT JOIN LATERAL public._company_base('machine', sold.hid) b ON sold.hid IS NOT NULL),
  -- 급여: 확정한 급여의 귀속월 합계 (payroll_totals 와 같은 셈, 이름 없음)
  wage AS (
    SELECT r.id AS rid, r.company_id AS co, ((r.pay_month || '-01')::date + interval '1 month - 1 day')::date AS d, z.br, z.gross, z.tax, z.ei, z.cost, z.other, z.net, h.n AS heads
      FROM public.payroll_runs r
      JOIN LATERAL (SELECT count(*)::int AS n FROM public.payroll_slips x WHERE x.run_id = r.id) h ON h.n > 0
      JOIN LATERAL (
        SELECT q.br, sum(q.gross)::bigint AS gross, sum(q.it)::bigint AS tax, sum(q.ei)::bigint AS ei, sum(q.co)::bigint AS cost, sum(q.net)::bigint AS net, (sum(q.gross) - sum(q.it) - sum(q.ei) - sum(q.net))::bigint AS other FROM (
          SELECT CASE WHEN EXISTS (SELECT 1 FROM public.payroll_slips x WHERE x.run_id = r.id GROUP BY x.branch HAVING count(*) < 3) THEN NULL ELSE p.branch END AS br, p.gross, p.net,
                 coalesce((SELECT sum(i.amount) FROM public.payroll_slip_lines i WHERE i.slip_id = p.id AND i.item_code IN ('itax', 'ltax')), 0) AS it,
                 coalesce((SELECT sum(i.amount) FROM public.payroll_slip_lines i WHERE i.slip_id = p.id AND i.item_code IN ('np', 'hi', 'ltc', 'ei')), 0) AS ei,
                 coalesce((SELECT sum(i.amount) FROM public.payroll_slip_lines i WHERE i.slip_id = p.id AND i.side = '회사부담'), 0) AS co
            FROM public.payroll_slips p WHERE p.run_id = r.id) q GROUP BY q.br) z ON true
     WHERE r.status = '확정' AND ((r.pay_month || '-01')::date + interval '1 month - 1 day')::date BETWEEN p_from AND p_to)

  SELECT concat_ws('|', 'sale', x.src, coalesce(x.oid::text, x.d::text), x.cid, x.cls, x.tax, x.refund::int, x.rm, x.sg, CASE WHEN x.oid IS NULL THEN x.ot END, CASE WHEN x.oid IS NOT NULL THEN x.d END) AS key, 'trade' AS grp,
         CASE WHEN x.refund THEN '환불' WHEN x.t < 0 THEN '매출 취소' ELSE '매출' END AS source, x.ot, x.oid, x.d, x.co, x.br, x.partner, x.bizno, coalesce(nullif(public._gl_clip(x.items), ''), CASE WHEN x.refund THEN '환불 지급' ELSE '' END),
         CASE WHEN NOT x.refund THEN jsonb_build_object('code', CASE x.tax WHEN '영세' THEN '12' WHEN '면세' THEN '13' ELSE '11' END, 'supply', x.t - x.v, 'vat', x.v, 'total', x.t) END,
         array_remove(ARRAY[CASE WHEN x.cid IS NULL THEN '고객 없음' END, CASE WHEN x.refund AND public._gl_money_key('receipt', x.rm) = 'receipt_other' THEN '돌려준 방법 확인' END], NULL),
         CASE WHEN x.refund THEN public._gl_lines(ARRAY['receivable', public._gl_money_key('receipt', x.rm)], ARRAY[x.t, -x.t])
              ELSE public._gl_lines(ARRAY['receivable', 'sales_' || x.cls, 'vat_received'], ARRAY[x.t, -(x.t - x.v), -x.v]) END, x.src, false
    FROM sale x
  UNION ALL
  SELECT 'receipt|' || r.sk, 'trade', CASE WHEN r.kind = 'discount' THEN '할인' WHEN r.method = '대물' THEN '대물' WHEN btrim(coalesce(r.method, '')) = '계약금' THEN '계약금' ELSE '입금' END, r.ot, r.oid, r.d, r.co, r.br, r.partner, r.bizno,
         CASE WHEN r.kind = 'discount' THEN coalesce(nullif(public._gl_clip(r.item), ''), '입금 할인') WHEN r.method = '대물' THEN coalesce(nullif(public._gl_clip(r.item), ''), '보상 중고 (대물)') WHEN btrim(coalesce(r.method, '')) = '계약금' THEN '맡아 둔 계약금 쓰기'
              ELSE public._gl_clip(concat_ws(' ', '입금' || coalesce('(' || nullif(r.method, '') || ')', ''), CASE WHEN r.method ~ '융자|판매금융' THEN '얀마로 바로 들어감' END, replace(r.acct, ';', ' '))) END,
         NULL, array_remove(ARRAY[CASE WHEN r.cid IS NULL THEN '고객 없음' END, CASE WHEN r.kind = 'payment' AND btrim(coalesce(r.method, '')) <> '계약금' AND public._gl_money_key('receipt', r.method) = 'receipt_other' THEN '받은 방법 확인' END], NULL),
         public._gl_lines(ARRAY[CASE WHEN r.kind = 'discount' THEN 'sales_discount' WHEN btrim(coalesce(r.method, '')) = '계약금' THEN 'bank:advance' ELSE public._gl_money_key('receipt', r.method) END, 'receivable'], ARRAY[r.a, -r.a]), r.src, false
    FROM rcpt r
  UNION ALL
  SELECT 'purchase|' || p.id, 'trade', CASE WHEN z.sg < 0 THEN '매입 반품' ELSE '매입' END, 'purchase', p.id, p.purchase_date, c.company_id, p.branch, coalesce(v.name, p.vendor_name, '(거래처 없음)'), coalesce(p.business_number, v.business_number),
         coalesce(nullif(public._gl_clip(concat_ws(' · ', nullif((SELECT left(string_agg(i.name, ', ' ORDER BY i.line_no), 120) FROM public.purchase_items i WHERE i.purchase_id = p.id), ''), '카드 ' || k.name)), ''), nullif(public._gl_clip(p.doc_number), ''), '매입'),
         jsonb_build_object('code', CASE WHEN p.payment_method ~ '카드|신용' THEN CASE WHEN z.v > 0 THEN '57' ELSE '58' END WHEN z.v > 0 THEN '51' WHEN p.vat_mode = '영세' THEN '52' ELSE '53' END, 'supply', z.sg * (z.t - z.v), 'vat', z.sg * z.v, 'total', z.sg * z.t),
         array_remove(ARRAY[CASE WHEN NOT coalesce(p.tax_invoice, false) AND coalesce(p.payment_method, '') !~ '카드|신용' THEN '계산서 표시 안 됨' END, CASE WHEN p.vat_amount IS NULL THEN '부가세 안 적힘' END, CASE WHEN public._gl_money_key('purchase', p.payment_method) = 'pay_other' THEN '결제 방법 확인' END], NULL),
         public._gl_lines(ARRAY['inventory', 'vat_paid', public._gl_money_key('purchase', p.payment_method)], ARRAY[z.sg * (z.t - z.v), z.sg * z.v, -z.sg * z.t]), NULL, false
    FROM public.purchases p LEFT JOIN public.vendors v ON v.id = p.vendor_id LEFT JOIN public.company_cards k ON k.id = p.card_id
    CROSS JOIN LATERAL (SELECT CASE WHEN coalesce(p.is_return, false) THEN -1 ELSE 1 END AS sg, abs(coalesce(p.total_amount, 0))::bigint AS t, abs(coalesce(p.vat_amount, 0))::bigint AS v) z
    CROSS JOIN LATERAL public._company_of('purchase', p.id) c
   WHERE p.purchase_date BETWEEN p_from AND p_to AND coalesce(p.total_amount, 0) <> 0
  UNION ALL
  SELECT 'vendor_payment|' || p.id, 'trade', '출금', 'vendor_payment', p.id, p.paid_date, c.company_id, NULL, coalesce(v.name, '(거래처 없음)'), v.business_number,
         public._gl_clip(concat_ws(' ', '출금' || coalesce('(' || nullif(p.method, '') || ')', ''), replace(p.bank_account, ';', ' '), p.notes)), NULL,
         array_remove(ARRAY[CASE WHEN public._gl_money_key('vendor', p.method) = 'pay_other' THEN '낸 방법 확인' END], NULL),
         public._gl_lines(ARRAY['payable', public._gl_money_key('vendor', p.method)], ARRAY[p.amount::bigint, -p.amount::bigint]), NULL, false
    FROM public.vendor_payments p LEFT JOIN public.vendors v ON v.id = p.vendor_id CROSS JOIN LATERAL public._company_of('vendor_payment', p.id) c
   WHERE p.paid_date BETWEEN p_from AND p_to AND coalesce(p.amount, 0) <> 0
  UNION ALL
  SELECT 'expense|' || e.id, 'trade', '지출', 'expense', e.id, e.expense_date, c.company_id, e.branch, coalesce(nullif(btrim(e.vendor), ''), '(거래처 없음)'), e.business_number,
         public._gl_clip(concat_ws(' · ', nullif(e.category, ''), nullif(e.description, ''), '카드 ' || k.name)),
         CASE WHEN z.v > 0 THEN jsonb_build_object('code', CASE WHEN e.payment_method ~ '카드|신용' THEN '57' WHEN e.payment_method ~ '현금' THEN '61' ELSE '51' END, 'supply', z.sg * (z.t - z.v), 'vat', z.sg * z.v, 'total', z.sg * z.t) END,
         array_remove(ARRAY[CASE WHEN public._gl_money_key('expense', e.payment_method) = 'pay_other' THEN CASE WHEN coalesce(e.payment_method, '') <> '' THEN '낸 방법 확인' ELSE '결제 방법 없음' END END], NULL),
         public._gl_lines(ARRAY['exp:' || coalesce(nullif(e.category, ''), '기타'), 'vat_paid', public._gl_money_key('expense', e.payment_method)], ARRAY[z.sg * (z.t - z.v), z.sg * z.v, -z.sg * z.t]), NULL, false
    FROM public.expenses e LEFT JOIN public.company_cards k ON k.id = e.card_id
    CROSS JOIN LATERAL (SELECT sign(round(e.amount))::bigint AS sg, abs(round(coalesce(e.amount, 0)))::bigint AS t, least(abs(round(coalesce(e.vat, 0))), abs(round(coalesce(e.amount, 0))))::bigint AS v) z
    CROSS JOIN LATERAL public._company_of('expense', e.id) c
   WHERE e.expense_date BETWEEN p_from AND p_to AND round(coalesce(e.amount, 0)) <> 0
     AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group IS NOT NULL AND p.expense_group = e.receipt_group::text)
  UNION ALL
  SELECT concat_ws('|', 'bankpay', p.d, p.dir, p.period, p.bid), 'trade', '월급', 'bank', NULL, p.d, p.co, p.br, '직원', NULL,
         public._gl_clip(concat_ws(' · ', '월급', to_char((nullif(p.period, '') || '-01')::date, 'YYYY"년" FMMM"월분"'), CASE WHEN p.n > 1 THEN p.n || '건' END, p.acct)), NULL, ARRAY['급여 자료와 맞추기'],
         public._gl_lines(ARRAY['bank:payroll', 'bank'], CASE WHEN p.dir = 'out' THEN ARRAY[p.a, -p.a] ELSE ARRAY[-p.a, p.a] END), NULL,
         p.n = 1 AND NOT (p.who ~ '급여|월급|상여|대량|일괄' AND NOT EXISTS (SELECT 1 FROM public.employees e WHERE char_length(e.name) > 1 AND strpos(p.who, e.name) > 0))
    FROM pay p WHERE p.a <> 0
  UNION ALL
  SELECT 'bank|' || b.id, 'trade', b.src, 'bank', b.id, b.d, b.co, b.br,
         CASE b.kind WHEN 'card_settlement' THEN coalesce(b.card, b.party) WHEN 'tax' THEN coalesce(nullif(b.party, ''), b.label) WHEN 'advance' THEN coalesce(b.customer, b.party) WHEN 'owner' THEN '대표' WHEN 'card_payout' THEN coalesce(nullif(b.party, ''), '카드사')
              WHEN 'vendor_refund' THEN coalesce(b.vendor, b.party) WHEN 'loan_principal' THEN coalesce(b.lender, b.party) WHEN 'loan_in' THEN coalesce(b.lender, b.party) WHEN 'loan_interest' THEN coalesce(b.lender, b.party) ELSE b.party END, NULL,
         public._gl_clip(concat_ws(' · ', CASE b.kind WHEN 'card_settlement' THEN '카드대금' WHEN 'tax' THEN nullif(b.label, '') WHEN 'loan_principal' THEN '원금 갚음' WHEN 'loan_in' THEN '대출금 받음' WHEN 'loan_interest' THEN '대출 이자' WHEN 'bill' THEN '어음 갚음'
              WHEN 'advance' THEN CASE WHEN b.dir = 'out' THEN '계약금 돌려줌' ELSE '계약금 받음' END WHEN 'card_payout' THEN '카드사 입금' WHEN 'interest_income' THEN '예금 이자' WHEN 'subsidy' THEN '보조금' WHEN 'insurance' THEN '보험금' WHEN 'tax_refund' THEN '세금 환급' WHEN 'vendor_refund' THEN '거래처 환불' END,
              b.loan, nullif(b.note, ''), b.acct)), NULL,
         array_remove(ARRAY[CASE WHEN b.k = 'bank:insurance' THEN '회사 부담분 나누기' END, CASE WHEN b.kind IN ('loan_principal', 'loan_in', 'loan_interest') AND coalesce(b.lender, '') = '' THEN '어느 대출인지 확인' END,
              CASE WHEN b.kind = 'vendor_refund' THEN '거래처 외상에 안 넣음' END, CASE WHEN b.kind <> 'card_payout' AND b.k IN ('bank:tax_other', 'bank:owner_out', 'bank:owner_in', 'bank:deposit', 'bank:misc_income', 'bank:unknown_out', 'bank:unknown_in') OR b.kind = 'tax_refund' THEN '세무사 확인' END], NULL),
         CASE WHEN b.kind = 'card_payout' THEN public._gl_lines(ARRAY['bank', 'bank:card_fee', 'card_receipt'], ARRAY[b.a, b.fee, -(b.a + b.fee)]) ELSE public._gl_lines(ARRAY[b.k, 'bank'], ARRAY[b.sg * b.a, -b.sg * b.a]) END, NULL, false
    FROM bk2 b
  UNION ALL
  SELECT 'transfer|' || t.id, 'trade', '이체', 'bank', t.id, t.tx_date, f.company_id, f.branch, g.nickname, NULL, public._gl_clip(f.nickname || ' → ' || g.nickname), NULL, CASE WHEN t.inter_company THEN ARRAY['사업자가 다른 통장'] ELSE '{}'::text[] END,
         public._gl_lines(ARRAY['bank', 'bank'], ARRAY[t.amount::bigint, -t.amount::bigint]), NULL, false
    FROM public.bank_transactions t JOIN public.bank_accounts f ON f.id = t.bank_account_id JOIN public.bank_accounts g ON g.id = t.to_account_id
   WHERE t.direction = 'out' AND t.match_type = 'internal_transfer' AND t.tx_date BETWEEN p_from AND p_to
  UNION ALL
  SELECT 'advance|' || a.id, 'trade', '계약금', 'advance', a.id, a.received_on, a.company_id, NULL, c.name, NULL, public._gl_clip(concat_ws(' · ', '계약금 받음', a.purpose, a.method)), NULL, '{}'::text[],
         public._gl_lines(ARRAY[public._gl_money_key('advance', a.method), 'bank:advance'], ARRAY[a.amount, -a.amount]), NULL, false
    FROM public.customer_advances a JOIN public.customers c ON c.id = a.customer_id LEFT JOIN public.bank_deposits d ON d.id = a.bank_deposit_id WHERE a.received_on BETWEEN p_from AND p_to AND d.bank_transaction_id IS NULL
  UNION ALL
  SELECT 'refund|' || r.id, 'trade', '계약금', 'advance', a.id, r.refunded_on, a.company_id, NULL, c.name, NULL, public._gl_clip(concat_ws(' · ', '계약금 돌려줌', r.method)), NULL, '{}'::text[],
         public._gl_lines(ARRAY['bank:advance', public._gl_money_key('advance', r.method)], ARRAY[r.amount, -r.amount]), NULL, false
    FROM public.customer_advance_refunds r JOIN public.customer_advances a ON a.id = r.advance_id JOIN public.customers c ON c.id = a.customer_id WHERE r.refunded_on BETWEEN p_from AND p_to AND r.bank_transaction_id IS NULL
  -- ── 여기부터 결산에 쓰는 전표 (세무사 자료 엑셀에는 원래 없던 것) ──
  UNION ALL
  SELECT concat_ws('|', 'cogs', v.grp, v.m0, v.br), 'close', '부품 원가', 'stock', NULL, mon.m1, public._company_rule('재고', v.br, mon.m1), v.br, '재고 수불부', NULL,
         public._gl_clip(CASE WHEN v.grp = '기계' THEN '재고 기계 고치는 데 쓴 부품' ELSE '판 부품·수리에 쓴 부품' END || CASE WHEN v.nocost > 0 THEN ' · 단가 모르는 부품 ' || v.nocost || '가지' ELSE '' END), NULL,
         CASE WHEN v.nocost > 0 THEN ARRAY['단가 모르는 부품'] ELSE '{}'::text[] END, public._gl_lines(ARRAY[CASE WHEN v.grp = '기계' THEN 'cogs:repair' ELSE 'cogs' END, 'inventory'], ARRAY[v.a, -v.a]), NULL, false
    FROM inv v JOIN mon ON mon.m0 = v.m0 WHERE v.a <> 0 OR v.nocost > 0
  UNION ALL
  SELECT x.key, 'close', '기계 원가', 'machine', x.hid, x.d, x.co, x.br, x.label, NULL, public._gl_clip(x.label || CASE x.how WHEN '모름' THEN ' · 산 값을 몰라요' WHEN '매입가' THEN ' · 기계에 적힌 매입가로' ELSE '' END), NULL,
         CASE WHEN x.how = '모름' THEN ARRAY['기계 원가 모름'] ELSE '{}'::text[] END, public._gl_lines(ARRAY['cogs:machine', 'inventory'], ARRAY[x.sg * x.cost, -x.sg * x.cost]), NULL, false
    FROM sold2 x
  UNION ALL
  SELECT 'nodeduct|' || e.id, 'close', '공제 안 되는 부가세', 'expense', e.id, e.d, e.company_id, e.branch, coalesce(nullif(btrim(e.vendor), ''), '(거래처 없음)'), NULL, public._gl_clip(concat_ws(' · ', e.category, nullif(e.reason, e.category))), NULL, '{}'::text[],
         public._gl_lines(ARRAY['exp:' || coalesce(nullif(e.category, ''), '기타'), 'vat_paid'], ARRAY[z.v, -z.v]), NULL, false
    FROM public._expense_vat(p_from, p_to) e, LATERAL (SELECT sign(e.amount)::bigint * least(abs(e.vat), abs(e.amount)) AS v) z WHERE e.ok = false AND NOT e.owned AND z.v <> 0
  UNION ALL
  SELECT concat_ws('|', 'wage', w.rid, w.br), 'close', '급여', 'payroll', w.rid, w.d, w.co, w.br, '직원', NULL, public._gl_clip(to_char(w.d, 'YYYY"년" FMMM"월분"') || ' 급여 합계'), NULL, '{}'::text[],
         public._gl_lines(ARRAY['pay:wage', 'pay:insurance', 'bank:withholding', 'bank:insurance', 'pay:other', 'bank:payroll'], ARRAY[w.gross, w.cost, -w.tax, -(w.ei + w.cost), -w.other, -w.net]), NULL, w.heads < 5
    FROM wage w
  UNION ALL
  SELECT a.key, 'close', '감가상각', 'asset', NULL, a.d, a.company_id, a.branch, a.partner, NULL, a.memo, NULL, a.flags, a.lines, NULL, false FROM public._gl_draft_assets(p_from, p_to) a
$$;

-- ───────── 3. 저장하는 표 ─────────
CREATE TABLE IF NOT EXISTS public.gl_vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL,                                  -- 원본 하나에 전표 하나 (adjust|… = 정정)
  kind text NOT NULL DEFAULT 'auto' CHECK (kind IN ('auto', 'adjust')),
  grp text NOT NULL CHECK (grp IN ('trade', 'close', 'adjust')),
  source text NOT NULL,
  origin_type text, origin_id uuid,
  d date NOT NULL,
  company_id uuid REFERENCES public.companies(id),
  branch text,
  partner text, bizno text, memo text,
  vat jsonb,
  flags text[] NOT NULL DEFAULT '{}',
  lines jsonb NOT NULL CONSTRAINT gl_vouchers_balanced CHECK (public._gl_balanced(lines)),
  secret boolean NOT NULL DEFAULT false,              -- 몇 사람 안 되는 급여 합계
  frozen boolean NOT NULL DEFAULT false,              -- 마감해서 굳은 전표
  for_month date,                                     -- 정정: 어느 달 것을 고치는지
  detail jsonb,                                       -- 정정: 무엇이 달라졌는지
  hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.gl_vouchers IS '저장된 전표. 원본에서 gl_rebuild 가 다시 셈한다. 손으로 고치지 않는다';
CREATE UNIQUE INDEX IF NOT EXISTS gl_vouchers_open_key ON public.gl_vouchers (key) WHERE NOT frozen;
CREATE INDEX IF NOT EXISTS gl_vouchers_d_idx ON public.gl_vouchers (d, company_id);
CREATE INDEX IF NOT EXISTS gl_vouchers_origin_idx ON public.gl_vouchers (origin_type, origin_id);
CREATE TABLE IF NOT EXISTS public.gl_state (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  frozen_through date, ran_at timestamptz, ran_by_name text, took_ms int, result jsonb
);
INSERT INTO public.gl_state (id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE public.gl_vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gl_vouchers, public.gl_state FROM PUBLIC, anon, authenticated;

-- ───────── 4. 다시 셈하기 ─────────
/* 마감한 달과 원본이 달라진 만큼을 아직 열린 첫날의 정정 전표로 모은다 */
CREATE OR REPLACE FUNCTION public._gl_adjust(p_start date, p_frozen date, p_all boolean) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _from date := greatest(p_start, CASE WHEN p_all THEN p_start ELSE date_trunc('month', p_frozen - 400)::date END); _n int;
BEGIN
  IF p_frozen IS NULL OR p_frozen < _from THEN DELETE FROM public.gl_vouchers WHERE kind = 'adjust' AND NOT frozen; RETURN 0; END IF;
  WITH dr AS MATERIALIZED (SELECT x.*, md5(concat_ws('~', x.d, x.company_id, x.branch, x.secret, x.lines)) AS h FROM public._gl_draft(_from, p_frozen) x),
  st AS MATERIALIZED (SELECT v.*, md5(concat_ws('~', v.d, v.company_id, v.branch, v.secret, v.lines)) AS h FROM public.gl_vouchers v WHERE v.kind = 'auto' AND v.frozen AND v.d BETWEEN _from AND p_frozen),
  dif AS (
    SELECT q.m, q.co, q.br, q.sec, q.k, sum(q.a)::bigint AS a FROM (
      SELECT date_trunc('month', dr.d)::date AS m, dr.company_id AS co, dr.branch AS br, dr.secret AS sec, l->>'k' AS k, CASE WHEN l->>'s' = 'D' THEN 1 ELSE -1 END * (l->>'a')::bigint AS a FROM dr, jsonb_array_elements(dr.lines) l
      UNION ALL SELECT date_trunc('month', st.d)::date, st.company_id, st.branch, st.secret, l->>'k', CASE WHEN l->>'s' = 'D' THEN -1 ELSE 1 END * (l->>'a')::bigint FROM st, jsonb_array_elements(st.lines) l
      UNION ALL SELECT v.for_month, v.company_id, v.branch, v.secret, l->>'k', CASE WHEN l->>'s' = 'D' THEN -1 ELSE 1 END * (l->>'a')::bigint FROM public.gl_vouchers v, jsonb_array_elements(v.lines) l WHERE v.kind = 'adjust' AND v.frozen AND v.for_month >= date_trunc('month', _from)
    ) q GROUP BY 1, 2, 3, 4, 5 HAVING sum(q.a) <> 0),
  why AS (
    SELECT z.m, z.co, z.br, z.sec, jsonb_agg(z.j ORDER BY z.d, z.key) AS j FROM (
      SELECT date_trunc('month', coalesce(dr.d, st.d))::date AS m, coalesce(c.co, st.company_id) AS co, coalesce(dr.branch, st.branch) AS br, coalesce(dr.secret, st.secret) AS sec, coalesce(dr.d, st.d) AS d, coalesce(dr.key, st.key) AS key,
             jsonb_build_object('source', coalesce(dr.source, st.source), 'd', coalesce(dr.d, st.d), 'partner', coalesce(dr.partner, st.partner), 'was', public._gl_total(st.lines), 'now', public._gl_total(dr.lines),
               'why', CASE WHEN st.key IS NULL THEN '새로 생김' WHEN dr.key IS NULL THEN '없어짐' WHEN dr.company_id IS DISTINCT FROM st.company_id THEN '사업자가 바뀜' WHEN dr.branch IS DISTINCT FROM st.branch THEN '지점이 바뀜' ELSE '금액이 바뀜' END) AS j,
             row_number() OVER (PARTITION BY date_trunc('month', coalesce(dr.d, st.d)), coalesce(c.co, st.company_id), coalesce(dr.branch, st.branch), coalesce(dr.secret, st.secret) ORDER BY coalesce(dr.d, st.d), coalesce(dr.key, st.key)) AS rn
        FROM dr FULL JOIN st ON st.key = dr.key LEFT JOIN LATERAL (SELECT u AS co FROM unnest(ARRAY[dr.company_id, st.company_id]) u GROUP BY 1) c ON true
       WHERE dr.h IS DISTINCT FROM st.h) z WHERE z.rn <= 20 GROUP BY 1, 2, 3, 4),
  new AS (
    SELECT concat_ws('|', 'adjust', to_char(f.m, 'YYYY-MM'), coalesce(f.co::text, '-'), coalesce(f.br, '-'), f.sec::int) AS key, f.m, f.co, f.br, f.sec,
           jsonb_agg(jsonb_build_object('k', f.k, 's', CASE WHEN f.a > 0 THEN 'D' ELSE 'C' END, 'a', abs(f.a)) ORDER BY f.a <= 0, f.k) AS lines FROM dif f GROUP BY f.m, f.co, f.br, f.sec),
  n2 AS MATERIALIZED (SELECT new.*, w.j, md5(concat_ws('~', p_frozen, new.lines, w.j)) AS h FROM new LEFT JOIN why w ON w.m = new.m AND w.co IS NOT DISTINCT FROM new.co AND w.br IS NOT DISTINCT FROM new.br AND w.sec = new.sec),
  gone AS (DELETE FROM public.gl_vouchers v WHERE v.kind = 'adjust' AND NOT v.frozen AND NOT EXISTS (SELECT 1 FROM n2 WHERE n2.key = v.key) RETURNING 1),
  upd AS (UPDATE public.gl_vouchers v SET d = p_frozen + 1, lines = n2.lines, detail = n2.j, hash = n2.h, updated_at = now() FROM n2 WHERE v.key = n2.key AND NOT v.frozen AND v.hash <> n2.h RETURNING 1),
  ins AS (INSERT INTO public.gl_vouchers (key, kind, grp, source, d, company_id, branch, partner, memo, lines, secret, for_month, detail, hash)
          SELECT n2.key, 'adjust', 'adjust', '정정', p_frozen + 1, n2.co, n2.br, '', to_char(n2.m, 'YYYY"년" FMMM"월"') || ' 마감 뒤에 달라진 것', n2.lines, n2.sec, n2.m, n2.j, n2.h
            FROM n2 WHERE NOT EXISTS (SELECT 1 FROM public.gl_vouchers v WHERE v.key = n2.key AND NOT v.frozen) RETURNING 1)
  SELECT count(*)::int INTO _n FROM n2;
  RETURN _n;
END $$;
CREATE OR REPLACE FUNCTION public._gl_total(p jsonb) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$ SELECT coalesce(sum((x->>'a')::bigint), 0)::bigint FROM jsonb_array_elements(p) x WHERE x->>'s' = 'D' $$;

CREATE OR REPLACE FUNCTION public._gl_sync(p_all boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _start date := public.ledger_switch_date(); _closed date := public.accounting_closed_through(); _f date; _from date; _r record; _adj int; _t0 timestamptz := clock_timestamp(); _out jsonb;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('gl_rebuild'));
  SELECT frozen_through INTO _f FROM public.gl_state WHERE id = 1;
  IF _closed < _start THEN _closed := NULL; END IF;
  -- 다시 연 달: 굳은 것을 풀고 처음부터 다시 셈한다
  IF _f IS NOT NULL AND (_closed IS NULL OR _closed < _f) THEN
    DELETE FROM public.gl_vouchers WHERE kind = 'adjust' AND (NOT frozen OR _closed IS NULL OR d > _closed);
    DELETE FROM public.gl_vouchers v WHERE NOT v.frozen AND EXISTS (SELECT 1 FROM public.gl_vouchers z WHERE z.key = v.key AND z.frozen AND (_closed IS NULL OR z.d > _closed));
    UPDATE public.gl_vouchers SET frozen = false WHERE frozen AND (_closed IS NULL OR d > _closed);
    _f := _closed;
  END IF;
  _from := greatest(_start, coalesce(_f + 1, _start));
  WITH dr AS MATERIALIZED (
    SELECT x.*, md5(concat_ws('~', x.d, x.grp, x.source, x.company_id, x.branch, x.partner, x.bizno, x.memo, x.vat, x.flags, x.lines, x.secret)) AS h FROM public._gl_draft(_from, DATE '2999-12-31') x),
  gone AS (DELETE FROM public.gl_vouchers v WHERE v.kind = 'auto' AND NOT v.frozen AND NOT EXISTS (SELECT 1 FROM dr WHERE dr.key = v.key) RETURNING 1),
  upd AS (UPDATE public.gl_vouchers v SET grp = dr.grp, source = dr.source, origin_type = dr.origin_type, origin_id = dr.origin_id, d = dr.d, company_id = dr.company_id, branch = dr.branch, partner = dr.partner, bizno = dr.bizno,
                 memo = dr.memo, vat = dr.vat, flags = dr.flags, lines = dr.lines, secret = dr.secret, hash = dr.h, updated_at = now()
            FROM dr WHERE v.key = dr.key AND v.kind = 'auto' AND NOT v.frozen AND v.hash <> dr.h RETURNING 1),
  ins AS (INSERT INTO public.gl_vouchers (key, grp, source, origin_type, origin_id, d, company_id, branch, partner, bizno, memo, vat, flags, lines, secret, hash)
          SELECT dr.key, dr.grp, dr.source, dr.origin_type, dr.origin_id, dr.d, dr.company_id, dr.branch, dr.partner, dr.bizno, dr.memo, dr.vat, dr.flags, dr.lines, dr.secret, dr.h
            FROM dr WHERE NOT EXISTS (SELECT 1 FROM public.gl_vouchers v WHERE v.key = dr.key AND NOT v.frozen) RETURNING 1)
  SELECT (SELECT count(*) FROM ins)::int AS added, (SELECT count(*) FROM upd)::int AS changed, (SELECT count(*) FROM gone)::int AS removed, (SELECT count(*) FROM dr)::int AS n INTO _r;
  _adj := public._gl_adjust(_start, _f, p_all);
  IF _closed IS NOT NULL AND (_f IS NULL OR _closed > _f) THEN
    UPDATE public.gl_vouchers SET frozen = true WHERE NOT frozen AND d <= _closed;
    -- 정정 전표도 함께 굳었으므로 더 고칠 것은 없다
    _f := _closed;
  END IF;
  _out := jsonb_build_object('added', _r.added, 'changed', _r.changed, 'removed', _r.removed, 'same', _r.n - _r.added - _r.changed, 'adjusts', _adj);
  UPDATE public.gl_state SET frozen_through = _f, ran_at = now(), ran_by_name = left(coalesce(public._actor_name(auth.uid()), '전산'), 40), took_ms = (extract(epoch FROM clock_timestamp() - _t0) * 1000)::int, result = _out WHERE id = 1;
  RETURN _out;
END $$;

/* 화면의 「다시 셈하기」. p_max_age_min 분 안에 셈한 것이 있으면 그대로 쓴다 */
CREATE OR REPLACE FUNCTION public.gl_rebuild(p_max_age_min int DEFAULT 0, p_all boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _s record;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 전표를 다시 셈할 수 있어요'; END IF;
  SELECT * INTO _s FROM public.gl_state WHERE id = 1;
  IF p_max_age_min > 0 AND _s.ran_at > now() - make_interval(mins => p_max_age_min) AND _s.frozen_through IS NOT DISTINCT FROM (CASE WHEN public.accounting_closed_through() >= public.ledger_switch_date() THEN public.accounting_closed_through() END) THEN
    RETURN _s.result || '{"skipped": true}'::jsonb;
  END IF;
  RETURN public._gl_sync(p_all);
END $$;

-- ───────── 5. 읽기 ─────────
CREATE OR REPLACE FUNCTION public.gl_status() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _pay boolean := public._can_view_payroll();
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  RETURN (SELECT jsonb_build_object('start_on', public.ledger_switch_date(), 'closed_through', public.accounting_closed_through(), 'frozen_through', s.frozen_through, 'ran_at', s.ran_at, 'ran_by', s.ran_by_name, 'result', s.result,
      'n', (SELECT count(*) FROM public.gl_vouchers v WHERE _pay OR NOT v.secret), 'last', (SELECT max(v.d) FROM public.gl_vouchers v WHERE v.grp = 'trade'),
      'companies', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.company_name, 'type', c.entity_type) ORDER BY c.sort_order, c.company_name) FROM public.companies c), '[]'::jsonb)) FROM public.gl_state s WHERE s.id = 1);
END $$;

/* 전표 목록. p: from, to, company(uuid | 'none'), branch, source, flag, group, q, limit, offset. 화면은 100개씩, 꾸러미는 한꺼번에 */
CREATE OR REPLACE FUNCTION public.gl_list(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _from date := (p->>'from')::date; _to date := (p->>'to')::date; _co text := nullif(p->>'company', ''); _q text := lower(regexp_replace(coalesce(p->>'q', ''), '\s', '', 'g')); _pay boolean := public._can_view_payroll(); _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from OR _to - _from > 400 THEN RAISE EXCEPTION '기간을 확인해 주세요(1년까지)'; END IF;
  WITH base AS MATERIALIZED (
    SELECT v.*, public._gl_total(v.lines) AS total FROM public.gl_vouchers v
     WHERE v.d BETWEEN _from AND _to AND (_co IS NULL OR (_co = 'none' AND v.company_id IS NULL) OR v.company_id::text = _co) AND (nullif(p->>'branch', '') IS NULL OR v.branch = p->>'branch')),
  vis AS MATERIALIZED (SELECT * FROM base WHERE _pay OR NOT base.secret),
  f AS MATERIALIZED (SELECT * FROM vis v WHERE (nullif(p->>'group', '') IS NULL OR v.grp = p->>'group') AND (nullif(p->>'source', '') IS NULL OR v.source = p->>'source')
       AND (nullif(p->>'flag', '') IS NULL OR p->>'flag' = ANY (v.flags) OR (p->>'flag' = '*' AND cardinality(v.flags) > 0))
       AND (_q = '' OR lower(regexp_replace(concat(v.partner, v.memo, v.source), '\s', '', 'g')) LIKE '%' || replace(replace(_q, '%', '\%'), '_', '\_') || '%' OR v.total::text = replace(_q, ',', '')))
  SELECT jsonb_build_object('n', (SELECT count(*) FROM f), 'total', (SELECT coalesce(sum(f.total), 0) FROM f), 'hidden', (SELECT count(*) FROM base WHERE base.secret AND NOT _pay),
    'sources', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.n DESC) FROM (SELECT v.source, count(*)::int AS n, sum(v.total)::bigint AS total FROM vis v GROUP BY 1) x), '[]'::jsonb),
    'flags', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.n DESC) FROM (SELECT u AS label, count(*)::int AS n FROM vis v, unnest(v.flags) u GROUP BY 1) x), '[]'::jsonb),
    'no_company', (SELECT count(*) FROM vis WHERE vis.company_id IS NULL),
    'rows', coalesce((SELECT jsonb_agg(x.j ORDER BY x.d DESC, x.key) FROM (
        SELECT f.d, f.key, to_jsonb(f) - ARRAY['hash', 'secret', 'created_at'] AS j FROM f ORDER BY f.d DESC, f.key LIMIT least(coalesce((p->>'limit')::int, 100), 20000) OFFSET coalesce((p->>'offset')::int, 0)) x), '[]'::jsonb)) INTO _out;
  RETURN _out;
END $$;

/* 계정별 달 합계 (net = 차변 − 대변). 시작일부터는 저장된 전표, 그 전은 같은 규칙으로 그 자리에서 셈한다(천년경영 기준). 화면(src/lib/profitLoss.ts)이 손익으로 묶는다 */
CREATE OR REPLACE FUNCTION public.gl_sums(p_from date, p_to date, p_company text DEFAULT NULL, p_branch text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _s date := public.ledger_switch_date(); _pay boolean := public._can_view_payroll(); _co text := nullif(p_company, ''); _br text := nullif(p_branch, ''); _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 400 THEN RAISE EXCEPTION '기간을 확인해 주세요(1년까지)'; END IF;
  WITH a AS MATERIALIZED (
    SELECT v.d, v.grp, v.source, v.company_id, v.branch, v.flags, v.lines, v.secret, v.vat FROM public.gl_vouchers v WHERE v.d BETWEEN greatest(p_from, _s) AND p_to
    UNION ALL SELECT x.d, x.grp, x.source, x.company_id, x.branch, x.flags, x.lines, x.secret, x.vat FROM public._gl_draft(p_from, least(p_to, _s - 1)) x WHERE p_from < _s),
  f AS MATERIALIZED (SELECT a.* FROM a WHERE (_co IS NULL OR (_co = 'none' AND a.company_id IS NULL) OR a.company_id::text = _co) AND (_br IS NULL OR (_br = 'none' AND a.branch IS NULL) OR a.branch = _br)),
  l AS (SELECT to_char(f.d, 'YYYY-MM') AS ym, f.grp, x->>'k' AS k, CASE WHEN x->>'s' = 'D' THEN (x->>'a')::bigint ELSE 0 END AS dr, CASE WHEN x->>'s' = 'C' THEN (x->>'a')::bigint ELSE 0 END AS cr FROM f, jsonb_array_elements(f.lines) x WHERE _pay OR NOT f.secret)
  SELECT jsonb_build_object('from', p_from, 'to', p_to, 'start_on', _s, 'ran_at', (SELECT s.ran_at FROM public.gl_state s WHERE s.id = 1),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.ym, q.k) FROM (SELECT l.ym, l.grp, l.k, sum(l.dr)::bigint AS dr, sum(l.cr)::bigint AS cr FROM l GROUP BY 1, 2, 3) q), '[]'::jsonb),
    -- 모르는 것: 0원으로 보이지 않게 따로 센다
    'unknown', jsonb_build_object(
      'machines', (SELECT count(*) FROM f WHERE '기계 원가 모름' = ANY (f.flags)), 'parts', (SELECT count(*) FROM f WHERE '단가 모르는 부품' = ANY (f.flags)),
      'machine_price', (SELECT count(*) FROM f WHERE f.source = '기계 원가' AND f.lines <> '[]'::jsonb),
      'no_company', (SELECT jsonb_build_object('all', (SELECT count(*) FROM a AS y WHERE y.company_id IS NULL), 'n', count(*), 'sales', coalesce(sum((a.vat->>'supply')::bigint) FILTER (WHERE a.source IN ('매출', '매출 취소')), 0)) FROM a WHERE a.company_id IS NULL AND a.grp = 'trade' AND a.source IN ('매출', '매출 취소', '매입', '매입 반품', '지출')),
      'no_branch', (SELECT count(*) FROM a WHERE a.branch IS NULL AND a.source IN ('매출', '매출 취소', '지출')),
      'pay_hidden', (SELECT count(*) FROM f WHERE f.secret AND f.source = '급여' AND NOT _pay),
      'pay_months', coalesce((SELECT jsonb_agg(DISTINCT to_char(f.d, 'YYYY-MM')) FROM f WHERE f.source = '급여'), '[]'::jsonb),
      'asset_months', coalesce((SELECT jsonb_agg(DISTINCT to_char(f.d, 'YYYY-MM')) FROM f WHERE f.source = '감가상각'), '[]'::jsonb),
      'adjusts', (SELECT count(*) FROM f WHERE f.grp = 'adjust'),
      'parts_from', (SELECT min(m.move_date) FROM public.inventory_moves m),
      -- 거래 입력에서 창고 부품과 잇지 않고 이름만 적어 판 줄: 산 값을 알 수 없다
      'loose', (SELECT count(*) FROM public.ledger_entries l WHERE l.book = 'app' AND l.kind = 'sale' AND l.origin_type = 'slip' AND l.entry_date BETWEEN greatest(p_from, _s) AND p_to AND l.stock_branch IS NULL AND l.total_amount > 0
                  AND coalesce(l.item_name, '') !~ '^(공임|출장|환불 지급)'
                  AND EXISTS (SELECT 1 FROM public.gl_vouchers v WHERE v.origin_type = 'slip' AND v.origin_id = l.origin_id AND v.source = '매출' AND (_co IS NULL OR (_co = 'none' AND v.company_id IS NULL) OR v.company_id::text = _co) AND (_br IS NULL OR (_br = 'none' AND v.branch IS NULL) OR v.branch = _br))),
      'bank_pending', (SELECT count(*) FROM public.bank_transactions t WHERE t.match_status = 'pending' AND t.tx_date BETWEEN p_from AND p_to))) INTO _out;
  RETURN _out;
END $$;

/* 저장된 전표의 합계가 지금 있는 화면들과 같은지 나란히. 다르면 까닭이 될 만한 것을 함께 준다 */
CREATE OR REPLACE FUNCTION public.gl_check(p_from date, p_to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _s date := public.ledger_switch_date(); _from date := greatest(p_from, _s); _v jsonb; _e jsonb; _m record; _r record; _mg record; _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_to < _from THEN RETURN jsonb_build_object('start_on', _s, 'rows', '[]'::jsonb); END IF;
  _v := public.vat_summary(_from, p_to); _e := public.accounting_export(_from, p_to);
  SELECT coalesce(sum((v.vat->>'total')::bigint) FILTER (WHERE v.source IN ('매출', '매출 취소')), 0) AS sales, coalesce(sum((v.vat->>'vat')::bigint) FILTER (WHERE v.source IN ('매출', '매출 취소')), 0) AS svat,
         coalesce(sum((v.vat->>'total')::bigint) FILTER (WHERE v.source IN ('매입', '매입 반품')), 0) AS buy, coalesce(sum((v.vat->>'vat')::bigint) FILTER (WHERE v.source IN ('매입', '매입 반품')), 0) AS bvat,
         coalesce(sum((v.vat->>'vat')::bigint) FILTER (WHERE v.source = '지출'), 0) AS evat,
         coalesce(sum((v.vat->>'total')::bigint) FILTER (WHERE v.source IN ('매출', '매출 취소') AND v.origin_type IN ('repair', 'part_sale', 'machine')), 0) AS shop,
         coalesce(sum(t.net) FILTER (WHERE v.source = '지출'), 0) AS exp, coalesce(sum(t.net) FILTER (WHERE v.source IN ('입금', '대물', '계약금') AND v.origin_type IS DISTINCT FROM 'bank' AND v.origin_type IS DISTINCT FROM 'advance'), 0) AS got,
         coalesce(sum(t.net) FILTER (WHERE v.source = '할인'), 0) AS disc, count(*) AS n INTO _m
    FROM public.gl_vouchers v, LATERAL (SELECT public._gl_total(v.lines) * CASE v.source WHEN '지출' THEN CASE WHEN v.lines->0->>'s' = 'C' THEN -1 ELSE 1 END ELSE CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(v.lines) x WHERE x->>'k' = 'receivable' AND x->>'s' = 'D') THEN -1 ELSE 1 END END AS net) t
   WHERE v.kind = 'auto' AND v.grp = 'trade' AND v.d BETWEEN _from AND p_to;
  SELECT (SELECT coalesce(sum((x->>'total')::bigint), 0) FROM jsonb_array_elements(_v->'sales') x) AS sales, (SELECT coalesce(sum((x->>'vat')::bigint), 0) FROM jsonb_array_elements(_v->'sales') x) AS svat,
         (SELECT coalesce(sum((CASE WHEN (x->>'is_return')::boolean THEN -1 ELSE 1 END) * (x->>'total')::bigint), 0) FROM jsonb_array_elements(_v->'purchases') x) AS buy, (SELECT coalesce(sum((CASE WHEN (x->>'is_return')::boolean THEN -1 ELSE 1 END) * (x->>'vat')::bigint), 0) FROM jsonb_array_elements(_v->'purchases') x) AS bvat,
         (SELECT coalesce(sum((x->>'vat')::bigint), 0) FROM jsonb_array_elements(_v->'expenses') x) AS evat, (SELECT coalesce(sum((x->>'amount')::bigint), 0) FROM jsonb_array_elements(_v->'expenses') x) AS exp,
         (SELECT coalesce(sum((x->>'amount')::bigint) FILTER (WHERE x->>'kind' = 'payment'), 0) FROM jsonb_array_elements(_e->'receipts') x) AS got, (SELECT coalesce(sum((x->>'amount')::bigint) FILTER (WHERE x->>'kind' = 'discount'), 0) FROM jsonb_array_elements(_e->'receipts') x) AS disc INTO _r;
  -- 경영 현황·실적 현황의 판매(수리 날짜·부품 판매·기계 판매). 원장에 안 올라간 거래와 반납만큼 다를 수 있다
  SELECT (SELECT coalesce(sum(r.total_cost), 0) FROM public.repairs r WHERE r.repair_date BETWEEN _from AND p_to AND NOT coalesce(r.stock_repair, false))::bigint
       + (SELECT coalesce(sum(x.total_amount), 0) FROM public.part_sales x WHERE x.sale_date BETWEEN _from AND p_to)::bigint
       + (SELECT coalesce(sum(m.sale_price), 0) FROM public.machines m WHERE m.sale_date BETWEEN _from AND p_to AND (m.mounted_on IS NULL OR m.sale_price > 0) AND coalesce(m.machine_type, '') NOT IN ('타사기계', '타사구매'))::bigint AS sales,
       (SELECT coalesce(sum(l.discount_amount), 0) FROM public.ledger_entries l WHERE l.book = 'app' AND l.kind = 'discount' AND l.origin_type = 'part_sale' AND l.entry_date BETWEEN _from AND p_to)::bigint AS sale_disc,
       (SELECT coalesce(sum(l.total_amount), 0) FROM public.ledger_entries l WHERE l.book = 'app' AND l.kind = 'sale' AND l.origin_type = 'machine' AND (l.item_name LIKE '매출 취소%' OR l.item_name LIKE '반납 공제%') AND l.entry_date BETWEEN _from AND p_to)::bigint AS back INTO _mg;
  _out := jsonb_build_object('start_on', _s, 'from', _from, 'to', p_to, 'n', _m.n,
    'rows', jsonb_build_array(
      jsonb_build_object('label', '매출', 'screen', '부가세 집계', 'mine', _m.sales, 'theirs', _r.sales), jsonb_build_object('label', '매출 부가세', 'screen', '부가세 집계', 'mine', _m.svat, 'theirs', _r.svat),
      jsonb_build_object('label', '매입', 'screen', '부가세 집계', 'mine', _m.buy, 'theirs', _r.buy), jsonb_build_object('label', '매입 부가세', 'screen', '부가세 집계', 'mine', _m.bvat, 'theirs', _r.bvat),
      jsonb_build_object('label', '지출', 'screen', '부가세 집계', 'mine', _m.exp, 'theirs', _r.exp), jsonb_build_object('label', '지출 부가세', 'screen', '부가세 집계', 'mine', _m.evat, 'theirs', _r.evat),
      jsonb_build_object('label', '받은 돈', 'screen', '세무사 자료', 'mine', _m.got, 'theirs', _r.got), jsonb_build_object('label', '깎아 준 돈', 'screen', '세무사 자료', 'mine', _m.disc, 'theirs', _r.disc),
      jsonb_build_object('label', '수리·부품·기계 판매', 'screen', '경영 현황', 'mine', _m.shop, 'theirs', _mg.sales, 'soft', true)),
    'reasons', jsonb_build_object('sale_discount', _mg.sale_disc, 'returned', _mg.back,
      'outside', (SELECT coalesce(sum(r.total_cost), 0)::bigint FROM public.repairs r WHERE r.repair_date BETWEEN _from AND p_to AND NOT coalesce(r.stock_repair, false) AND NOT EXISTS (SELECT 1 FROM public.ledger_entries l WHERE l.book = 'app' AND l.origin_type = 'repair' AND l.origin_id = r.id))
               + (SELECT coalesce(sum(x.total_amount), 0)::bigint FROM public.part_sales x WHERE x.sale_date BETWEEN _from AND p_to AND NOT EXISTS (SELECT 1 FROM public.ledger_entries l WHERE l.book = 'app' AND l.origin_type = 'part_sale' AND l.origin_id = x.id))
               + (SELECT coalesce(sum(m.sale_price), 0)::bigint FROM public.machines m WHERE m.sale_date BETWEEN _from AND p_to AND (m.mounted_on IS NULL OR m.sale_price > 0) AND coalesce(m.machine_type, '') NOT IN ('타사기계', '타사구매')
                    AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history h JOIN public.ledger_entries l ON l.origin_type = 'machine' AND l.origin_id = h.id AND l.book = 'app' WHERE h.machine_id = m.id AND h.event_type = 'sale')),
      'adjusts', (SELECT count(*) FROM public.gl_vouchers v WHERE v.kind = 'adjust' AND v.for_month BETWEEN date_trunc('month', _from) AND p_to)));
  RETURN _out;
END $$;

-- ───────── 6. 권한 ─────────
REVOKE ALL ON FUNCTION public._gl_lines(text[], bigint[]), public._gl_balanced(jsonb), public._gl_clip(text, int), public._gl_money_key(text, text), public._gl_machine_cost(uuid), public._gl_draft_assets(date, date), public._gl_draft(date, date),
  public._gl_adjust(date, date, boolean), public._gl_total(jsonb), public._gl_sync(boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_rebuild(int, boolean), public.gl_status(), public.gl_list(jsonb), public.gl_sums(date, date, text, text), public.gl_check(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gl_rebuild(int, boolean), public.gl_status(), public.gl_list(jsonb), public.gl_sums(date, date, text, text), public.gl_check(date, date) TO authenticated, service_role;

-- 세금계산서 맞추기: 매출 계산서의 고객 추천(이름·대표자·입금 내역), 한꺼번에 정하기, 통장 입금·출금과 계산서 비교.
-- 읽고 추천만 하는 함수와, 직원이 누른 것을 저장하는 함수 하나(set_tax_invoice_customers). 원장·미수금·통장은 바꾸지 않는다.

-- ── 1) 이름 열쇠 ──────────────────────────────────────────────
-- 「농업회사법인 돌담」 「돌담(주」 → 돌담, 「○○농업협동조합」 → ○○농협, 「농업기술센타」 → 농업기술센터
CREATE OR REPLACE FUNCTION public._party_core(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT regexp_replace(replace(regexp_replace(public._bank_norm_name(p), '(농업|농협)협동조합', '농협', 'g'), '센타', '센터'),
    '영농조합법인|영농조합|농업회사법인|영농$', '', 'g')
$$;
-- 괄호 밖·안(닫히지 않고 잘린 괄호도), 앞 번호(007-)를 뗀 이름들. 두 글자부터
CREATE OR REPLACE FUNCTION public._party_keys(p text)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  WITH s AS (SELECT regexp_replace(regexp_replace(translate(coalesce(p, ''), '（）', '()'), '^\s*[0-9]+\s*-\s*', ''), '\((주|유|재|사)(\)|$)', '', 'g') v),
  parts AS (
    SELECT split_part(v, '(', 1) x FROM s
    UNION ALL SELECT regexp_split_to_table(m[1], '[,·/&]') FROM s, regexp_matches(s.v, '\(([^)]*)', 'g') m
  )
  SELECT coalesce(array_agg(DISTINCT k), '{}') FROM (SELECT public._party_core(x) k FROM parts) q WHERE length(k) >= 2
$$;
-- 우리 사업장끼리 주고받은 계산서 (본점 ↔ 지점)
CREATE OR REPLACE FUNCTION public._tax_own_numbers()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(array_agg(n), '{}') FROM (SELECT public._tax_biz_digits(business_number) n FROM public.companies) q WHERE n IS NOT NULL
$$;

-- ── 2) 매출 계산서의 고객 추천 (상대마다 한 줄) ───────────────
-- via: known 같은 상대의 다른 계산서에 정한 고객 · name 이름이 같음 · part 괄호 속 이름·상호 · ceo 대표자 이름 · deposit 그 이름으로 들어온 입금이 이 고객 원장에 있음 · amount 같은 금액 매출이 이 고객뿐
-- level: sure 이름(괄호·대표자)이 맞고 원장·입금으로도 확인됨 · likely 한 명으로 좁혀지지만 사람이 볼 것 · check 여럿이거나 금액만 같음 · none 후보 없음
CREATE OR REPLACE FUNCTION public.tax_customer_hints(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date := public.ledger_switch_date(); _own text[] := public._tax_own_numbers();
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 400 THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  RETURN coalesce((
    WITH inv AS MATERIALIZED (
      SELECT i.id, i.counterparty_name nm, i.counterparty_biz_no no, i.counterparty_id_type idt, i.counterparty_ceo ceo, i.write_date wd, i.total_amount amt, i.is_modified md,
             public._bank_norm_name(i.counterparty_name) nk, public._party_keys(i.counterparty_name) keys,
             CASE WHEN i.counterparty_id_type = 'biz_no' THEN public._bank_norm_name(i.counterparty_ceo) END ck
        FROM public.tax_invoices i
       WHERE i.direction = 'sales' AND i.customer_id IS NULL AND i.reconcile_status <> 'ignored' AND i.write_date BETWEEN p_from AND p_to
         AND NOT (i.counterparty_id_type = 'biz_no' AND i.counterparty_biz_no = ANY (_own))
    ), cu AS MATERIALIZED (
      SELECT c.id, c.name, c.address, public._bank_norm_name(c.name) nk, public._party_keys(c.name) keys FROM public.customers c
    ), ck AS MATERIALIZED (SELECT cu.id, k FROM cu, unnest(cu.keys) k),
    led AS MATERIALIZED (
      SELECT coalesce(l.for_customer_id, l.customer_id) cid, l.entry_date d, l.kind, CASE WHEN l.kind = 'sale' THEN l.total_amount ELSE l.paid_amount END::bigint amt
        FROM public.ledger_entries l
       WHERE l.kind IN ('sale', 'payment') AND l.entry_date BETWEEN p_from - 60 AND p_to + 120
         AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
    ), day AS MATERIALIZED (SELECT cid, d, kind, sum(amt)::bigint amt FROM led GROUP BY 1, 2, 3),
    money AS MATERIALIZED (SELECT cid, d, kind, amt FROM day WHERE amt > 0 UNION SELECT cid, d, kind, amt FROM led WHERE amt > 0),
    names AS MATERIALIZED (SELECT DISTINCT i.nk, x FROM inv i, unnest(i.keys) x),
    bank AS MATERIALIZED (SELECT t.id, t.tx_date d, t.amount::bigint amt, x FROM public.bank_transactions t, unnest(public._party_keys(t.counterparty)) x
       WHERE t.direction = 'in' AND t.amount >= 100000 AND t.tx_date BETWEEN p_from - 60 AND p_to + 120),
    dep AS MATERIALIZED ( -- 그 이름으로 들어온 입금과 같은 날(±3일)·같은 금액을 적은 고객이 한 명뿐일 때만
      SELECT q.nk, (array_agg(DISTINCT m.cid))[1] cid, q.d, q.amt
        FROM (SELECT DISTINCT n.nk, b.id, b.d, b.amt FROM names n JOIN bank b USING (x)) q
        JOIN money m ON m.kind = 'payment' AND m.amt = q.amt AND m.d BETWEEN q.d - 3 AND q.d + 3
       GROUP BY q.nk, q.id, q.d, q.amt HAVING count(DISTINCT m.cid) = 1
    ), via AS (
      SELECT DISTINCT i.id, k.customer_id cid, 'known' v, NULL::date d FROM inv i JOIN public.tax_invoices k
        ON k.direction = 'sales' AND k.customer_id IS NOT NULL AND k.counterparty_name = i.nm AND k.counterparty_biz_no IS NOT DISTINCT FROM i.no
      UNION SELECT i.id, c.id, 'name', NULL FROM inv i JOIN cu c ON c.nk = i.nk AND length(i.nk) >= 2
      UNION SELECT i.id, k.id, 'part', NULL FROM inv i JOIN LATERAL unnest(i.keys) x ON true JOIN ck k ON k.k = x JOIN cu c ON c.id = k.id AND c.nk <> i.nk
      UNION SELECT i.id, k.id, 'ceo', NULL FROM inv i JOIN ck k ON k.k = i.ck WHERE length(i.ck) >= 2
      UNION SELECT i.id, dep.cid, 'deposit', min(dep.d) FROM inv i JOIN dep ON dep.nk = i.nk AND dep.d BETWEEN i.wd - 60 AND i.wd + 120 GROUP BY 1, 2
      UNION SELECT i.id, (array_agg(DISTINCT m.cid))[1], 'amount', NULL FROM inv i JOIN money m ON m.kind = 'sale' AND m.amt = i.amt AND m.d BETWEEN i.wd - 14 AND i.wd + 14
             WHERE i.amt >= 1000000 GROUP BY i.id HAVING count(DISTINCT m.cid) = 1
    ), cand AS (
      SELECT v.id, v.cid, array_agg(DISTINCT v.v) via, min(v.d) dep_on FROM via v GROUP BY 1, 2
    ), act AS ( -- 앞뒤 60일 안에 거래한 날 수
      SELECT k.id, k.cid, count(DISTINCT x.d) n FROM cand k JOIN inv i ON i.id = k.id JOIN day x ON x.cid = k.cid AND x.d BETWEEN i.wd - 60 AND i.wd + 60 GROUP BY 1, 2
    ), same AS ( -- 같은 금액의 매출·입금 가운데 가장 가까운 날
      SELECT k.id, k.cid, (array_agg(m.d ORDER BY abs(m.d - i.wd)) FILTER (WHERE m.kind = 'sale' AND abs(m.d - i.wd) <= 45))[1] sale_on,
             (array_agg(m.d ORDER BY abs(m.d - i.wd)) FILTER (WHERE m.kind = 'payment'))[1] pay_on
        FROM cand k JOIN inv i ON i.id = k.id JOIN money m ON m.cid = k.cid AND m.amt = i.amt AND m.d BETWEEN i.wd - 60 AND i.wd + 60 GROUP BY 1, 2
    ), pc AS ( -- 상대·고객마다 근거 모으기
      SELECT i.nm, i.no, k.cid, max(k.dep_on) deposit_on, max(s.sale_on) sale_on, max(s.pay_on) pay_on, (SELECT array_agg(DISTINCT v) FROM cand k2 JOIN inv i2 ON i2.id = k2.id, unnest(k2.via) v WHERE k2.cid = k.cid AND i2.nm = i.nm AND i2.no IS NOT DISTINCT FROM i.no) via,
             count(*) FILTER (WHERE a.n > 0) active, count(*) FILTER (WHERE s.id IS NOT NULL) same, count(*) FILTER (WHERE k.dep_on IS NOT NULL) deposits
        FROM cand k JOIN inv i ON i.id = k.id LEFT JOIN act a ON a.id = k.id AND a.cid = k.cid LEFT JOIN same s ON s.id = k.id AND s.cid = k.cid GROUP BY 1, 2, 3
    ), ranked AS (
      SELECT pc.*, count(*) FILTER (WHERE 'name' = ANY (via)) OVER (PARTITION BY nm, no) names,
             CASE WHEN 'known' = ANY (via) THEN 1 WHEN 'name' = ANY (via) THEN CASE WHEN same + deposits > 0 THEN 2 WHEN active > 0 THEN 3 ELSE 5 END
                  WHEN via && '{part,ceo}' THEN CASE WHEN same + deposits > 0 THEN 4 WHEN active > 0 THEN 6 ELSE 8 END WHEN deposits > 0 THEN 7 ELSE 9 END rk FROM pc
    ), top AS (
      SELECT DISTINCT ON (nm, no) nm, no, cid, rk, names, count(*) OVER (PARTITION BY nm, no, rk) many FROM ranked ORDER BY nm, no, rk, same + deposits DESC, active DESC, cid
    ), party AS (
      SELECT i.nm, i.no, max(i.nk) nk, max(CASE WHEN i.idt = 'biz_no' THEN i.ceo END) ceo, count(*) n, sum(i.amt)::bigint total, max(i.wd) last,
             jsonb_agg(jsonb_build_object('id', i.id, 'on', i.wd, 'total', i.amt, 'modified', i.md) ORDER BY i.wd DESC, i.id) js FROM inv i GROUP BY 1, 2
    )
    SELECT jsonb_agg(jsonb_build_object('name', p.nm, 'no', p.no, 'ceo', p.ceo, 'n', p.n, 'total', p.total, 'invoices', p.js, 'pick', CASE WHEN t.many = 1 AND t.rk < 9 THEN t.cid END,
             'level', CASE WHEN t.cid IS NULL THEN 'none' WHEN t.many > 1 OR t.rk = 9 OR (t.rk = 5 AND t.names > 1) THEN 'check'
                           WHEN t.rk IN (1, 2, 4) THEN 'sure'
                           -- 이름만 같을 때: 같은 이름 고객이 또 있거나, 생년월일이 다른 같은 이름의 계산서가 또 있으면 사람이 본다
                           WHEN t.rk = 3 AND t.names = 1 AND NOT EXISTS (SELECT 1 FROM party o WHERE o.nk = p.nk AND o.no <> p.no AND o.no LIKE '%*%' AND p.no LIKE '%*%') THEN 'sure'
                           ELSE 'likely' END,
             'cands', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'address', c.address, 'via', to_jsonb(r.via), 'active', r.active, 'same', r.same, 'deposits', r.deposits,
                                 'deposit_on', r.deposit_on, 'sale_on', r.sale_on, 'pay_on', r.pay_on) ORDER BY r.rk, r.same + r.deposits DESC, r.active DESC, c.id)
                        FROM ranked r JOIN cu c ON c.id = r.cid WHERE r.nm = p.nm AND r.no IS NOT DISTINCT FROM p.no), '[]'::jsonb)) ORDER BY p.last DESC, p.nm, p.no)
      FROM party p LEFT JOIN top t ON t.nm = p.nm AND t.no IS NOT DISTINCT FROM p.no), '[]'::jsonb);
END $$;

-- ── 3) 고객 한꺼번에 정하기 ───────────────────────────────────
-- [{invoice, customer}] 최대 1,000건. 아직 고객이 없는 매출 계산서만 채우고 이미 정한 것은 그대로 둔다. 전부 되거나 전부 안 된다.
CREATE OR REPLACE FUNCTION public.set_tax_invoice_customers(p_rows jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n int; _d date;
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '세금계산서를 정리할 권한이 없어요'; END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) = 0 THEN RAISE EXCEPTION '정할 계산서가 없어요'; END IF;
  IF jsonb_array_length(p_rows) > 1000 THEN RAISE EXCEPTION '한 번에 1,000건까지 정할 수 있어요'; END IF;
  IF (SELECT count(DISTINCT r.invoice) <> count(*) FROM jsonb_to_recordset(p_rows) r(invoice uuid, customer uuid)) THEN RAISE EXCEPTION '같은 계산서가 두 번 들어 있어요'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_rows) r(invoice uuid, customer uuid) WHERE NOT EXISTS (SELECT 1 FROM public.customers c WHERE c.id = r.customer)) THEN RAISE EXCEPTION '고객을 찾지 못했어요. 새로고침해 주세요'; END IF;
  PERFORM 1 FROM public.tax_invoices i WHERE i.id IN (SELECT r.invoice FROM jsonb_to_recordset(p_rows) r(invoice uuid)) ORDER BY i.id FOR UPDATE;
  SELECT min(i.write_date) INTO _d FROM public.tax_invoices i JOIN jsonb_to_recordset(p_rows) r(invoice uuid) ON r.invoice = i.id
   WHERE i.direction = 'sales' AND i.customer_id IS NULL AND i.reconcile_status <> 'ignored';
  IF _d IS NOT NULL THEN PERFORM public._tax_open_check(_d, '세금계산서 정리는'); END IF;
  UPDATE public.tax_invoices i SET customer_id = r.customer FROM jsonb_to_recordset(p_rows) r(invoice uuid, customer uuid)
   WHERE r.invoice = i.id AND i.direction = 'sales' AND i.customer_id IS NULL AND i.reconcile_status <> 'ignored';
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;

-- ── 4) 통장 입금·출금 ↔ 계산서 ───────────────────────────────
-- 거래마다 상대(party)를 찾고, 상대마다 그 기간의 계산서를 돌려준다. 있음·모자람·없음은 화면(src/lib/taxCash.ts)이 정한다.
-- how: matched 정리한 고객·거래처 · name 이름 · cut 잘린 이름 · ledger 같은 날 같은 금액을 적은 고객 · none 계산서 있는 상대가 아님
CREATE OR REPLACE FUNCTION public.tax_cash_match(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date := public.ledger_switch_date(); _own text[] := public._tax_own_numbers();
  _staff text[] := ARRAY(SELECT public._bank_norm_name(e.name) FROM public.employees e); _ours text[] := ARRAY(SELECT public._party_core(o.company_name) FROM public.companies o);
BEGIN
  IF NOT (public._can_view_accounting() AND public._can_view_bank()) THEN RETURN NULL; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 460 THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  RETURN (
    WITH inv AS MATERIALIZED (
      SELECT i.id, CASE i.direction WHEN 'sales' THEN 'in' ELSE 'out' END side, i.write_date d, i.total_amount amt, i.tax_type tt, i.counterparty_name nm, i.counterparty_ceo ceo, i.counterparty_id_type idt,
             i.vendor_id vid, coalesce(c.bill_to, i.customer_id) cid,
             coalesce('c:' || coalesce(c.bill_to, i.customer_id), 'v:' || i.vendor_id, 'b:' || CASE WHEN i.counterparty_id_type = 'biz_no' THEN i.counterparty_biz_no END, 'n:' || public._bank_norm_name(i.counterparty_name)) pid
        FROM public.tax_invoices i LEFT JOIN public.customers c ON c.id = i.customer_id
       WHERE i.reconcile_status <> 'ignored' AND i.write_date BETWEEN p_from AND p_to
         AND NOT (i.counterparty_id_type = 'biz_no' AND i.counterparty_biz_no = ANY (_own))
    ), party AS MATERIALIZED (
      SELECT side, pid, (array_agg(cid))[1] cid, (array_agg(vid))[1] vid, max(nm) nm,
             jsonb_agg(jsonb_build_object('id', id, 'on', d, 'total', amt, 'type', tt, 'name', nm) ORDER BY d) js FROM inv GROUP BY 1, 2
    ), pk AS MATERIALIZED ( -- 상대를 알아볼 이름들: 계산서 상호·대표자, 고객·업체 이름, 배운 이름
      SELECT i.side, i.pid, k FROM inv i, unnest(public._party_keys(i.nm)) k
      UNION SELECT i.side, i.pid, k FROM inv i, unnest(public._party_keys(regexp_replace(i.ceo, '\s*외\s*[0-9]+\s*(명|인).*$', ''))) k WHERE i.idt = 'biz_no'
      UNION SELECT p.side, p.pid, k FROM party p JOIN public.customers c ON c.id = p.cid OR c.bill_to = p.cid, unnest(public._party_keys(c.name)) k
      UNION SELECT p.side, p.pid, k FROM party p JOIN public.vendors v ON v.id = p.vid, unnest(public._party_keys(v.name) || public._party_keys(v.representative)) k
      UNION SELECT p.side, p.pid, a.alias_norm FROM party p JOIN public.counterparty_aliases a ON (p.side = 'in' AND a.customer_id = p.cid) OR (p.side = 'out' AND a.vendor_id = p.vid)
    ), tx AS MATERIALIZED (
      SELECT t.id, t.direction side, t.tx_date d, t.amount::bigint amt, t.counterparty nm, concat_ws(' ', t.description, t.memo) ds, public._bank_norm_name(t.counterparty) nk, public._party_keys(t.counterparty) keys
        FROM public.bank_transactions t
       WHERE t.tx_date BETWEEN p_from AND p_to AND t.match_type IS DISTINCT FROM 'internal_transfer' AND NOT (t.match_status = 'ignored' AND t.match_type = 'none')
    ), hit AS (
      SELECT t.id, p.pid, 1 r FROM tx t JOIN public.bank_tx_allocations a ON a.transaction_id = t.id LEFT JOIN public.customers c ON c.id = a.customer_id
        JOIN party p ON p.side = t.side AND p.pid IN ('c:' || coalesce(c.bill_to, c.id), 'v:' || a.vendor_id)
      UNION SELECT t.id, pk.pid, 2 FROM tx t JOIN LATERAL unnest(t.keys) x ON true JOIN pk ON pk.side = t.side AND pk.k = x
      -- 통장에는 긴 상호가 잘려서 찍힌다
      UNION SELECT t.id, pk.pid, 3 FROM tx t JOIN LATERAL unnest(t.keys) x ON length(x) >= 5 JOIN pk ON pk.side = t.side AND length(pk.k) >= 5 AND pk.k <> x AND (starts_with(pk.k, x) OR starts_with(x, pk.k))
      UNION SELECT q.id, 'c:' || q.cid, 4 FROM (
        SELECT t.id, (array_agg(DISTINCT coalesce(c.bill_to, c.id)))[1] cid FROM tx t JOIN public.ledger_entries l ON l.kind = 'payment' AND l.paid_amount = t.amt AND l.entry_date BETWEEN t.d - 1 AND t.d + 1
             AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s)) JOIN public.customers c ON c.id = coalesce(l.for_customer_id, l.customer_id)
         WHERE t.side = 'in' AND t.amt >= 100000 GROUP BY t.id HAVING count(DISTINCT coalesce(c.bill_to, c.id)) = 1) q
        WHERE EXISTS (SELECT 1 FROM party p WHERE p.side = 'in' AND p.pid = 'c:' || q.cid)
    ), pick AS (
      SELECT DISTINCT ON (h.id) h.id, h.pid, h.r, count(*) OVER (PARTITION BY h.id, h.r) many
        FROM (SELECT id, pid, min(r) r FROM hit GROUP BY 1, 2) h JOIN tx t ON t.id = h.id
       ORDER BY h.id, h.r, (SELECT min(abs(i.d - t.d)) FROM inv i WHERE i.side = t.side AND i.pid = h.pid AND i.amt = t.amt) NULLS LAST, h.pid
    )
    SELECT jsonb_build_object(
      'parties', coalesce((SELECT jsonb_agg(jsonb_build_object('key', pid, 'side', side, 'name', coalesce((SELECT c.name FROM public.customers c WHERE c.id = cid), (SELECT v.name FROM public.vendors v WHERE v.id = vid), nm),
                    'customer_id', cid, 'vendor_id', vid, 'invoices', js)) FROM party), '[]'::jsonb),
      'txs', coalesce((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'side', t.side, 'on', t.d, 'amount', t.amt, 'name', t.nm, 'desc', t.ds, 'key', coalesce(p.pid, 'n:' || coalesce(t.keys[1], t.nk)),
                    'how', CASE p.r WHEN 1 THEN 'matched' WHEN 2 THEN 'name' WHEN 3 THEN 'cut' WHEN 4 THEN 'ledger' ELSE 'none' END, 'many', coalesce(p.many, 0) > 1,
                    'staff', t.keys && _staff, 'own', t.keys && _ours) ORDER BY t.d, t.id)
                  FROM tx t LEFT JOIN pick p ON p.id = t.id), '[]'::jsonb)));
END $$;

-- ── 5) 매출 비교에서 우리 사업장끼리 계산서 빼기 ──────────────
-- 본점 ↔ 지점 계산서는 거래 원장에 없는 거래라 「초과 발급」으로 잡히던 것. 나머지는 0114 와 같다.
CREATE OR REPLACE FUNCTION public.tax_sales_compare(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s date := public.ledger_switch_date(); _own text[] := public._tax_own_numbers();
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from THEN RAISE EXCEPTION '기간을 확인해 주세요'; END IF;
  IF p_to - p_from > 400 THEN RAISE EXCEPTION '한 번에 1년 넘게는 볼 수 없어요'; END IF;
  RETURN coalesce((
    WITH led AS (
      SELECT l.customer_id cid, coalesce(l.tax_type, CASE WHEN coalesce(l.vat_amount, 0) <> 0 THEN '과세' ELSE '영세' END) tt,
             sum(coalesce(l.supply_amount, l.total_amount))::bigint supply, sum(coalesce(l.vat_amount, 0))::bigint vat, sum(l.total_amount)::bigint total
        FROM public.ledger_entries l
       WHERE l.kind = 'sale' AND coalesce(l.total_amount, 0) <> 0 AND l.entry_date BETWEEN p_from AND p_to
         AND ((l.book = 'new' AND l.entry_date < _s) OR (l.book = 'app' AND l.entry_date >= _s))
         AND coalesce(l.item_name, '') NOT LIKE '환불 지급%'
       GROUP BY 1, 2
    ), inv AS (
      SELECT coalesce(c.bill_to, i.customer_id) cid, i.tax_type tt, count(*)::int n,
             sum(i.supply_amount)::bigint supply, sum(i.vat_amount)::bigint vat, sum(i.total_amount)::bigint total
        FROM public.tax_invoices i LEFT JOIN public.customers c ON c.id = i.customer_id
       WHERE i.direction = 'sales' AND i.reconcile_status <> 'ignored' AND i.write_date BETWEEN p_from AND p_to
         AND NOT (i.counterparty_id_type = 'biz_no' AND i.counterparty_biz_no = ANY (_own))
       GROUP BY 1, 2
    ), j AS (
      SELECT coalesce(led.cid, inv.cid) cid, coalesce(led.tt, inv.tt) tt, coalesce(led.supply, 0) l_supply, coalesce(led.vat, 0) l_vat, coalesce(led.total, 0) l_total,
             coalesce(inv.n, 0) i_n, coalesce(inv.supply, 0) i_supply, coalesce(inv.vat, 0) i_vat, coalesce(inv.total, 0) i_total
        FROM led FULL JOIN inv ON led.cid IS NOT DISTINCT FROM inv.cid AND led.tt = inv.tt
    )
    SELECT jsonb_agg(jsonb_build_object('customer_id', j.cid, 'customer', c.name, 'biz_no', public._tax_biz_digits(c.business_number), 'address', c.address, 'email', c.email,
             'tax_type', j.tt, 'ledger_supply', j.l_supply, 'ledger_vat', j.l_vat, 'ledger_total', j.l_total,
             'invoice_n', j.i_n, 'invoice_supply', j.i_supply, 'invoice_vat', j.i_vat, 'invoice_total', j.i_total)
             ORDER BY abs(j.l_total - j.i_total) DESC, c.name)
      FROM j LEFT JOIN public.customers c ON c.id = j.cid), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public._party_core(text), public._party_keys(text), public._tax_own_numbers() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tax_customer_hints(date, date), public.set_tax_invoice_customers(jsonb), public.tax_cash_match(date, date), public.tax_sales_compare(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tax_customer_hints(date, date), public.set_tax_invoice_customers(jsonb), public.tax_cash_match(date, date), public.tax_sales_compare(date, date) TO authenticated;

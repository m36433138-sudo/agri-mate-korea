-- 못 받은 돈 정리: 미수마다 거래일·입금·확인서로 시효를 어림해 보이고, 연락·확인서·내용증명을 기록한다.
-- 원장 숫자는 하나도 바꾸지 않는다. 계산은 참고이고 최종 판단은 변호사가 한다.
-- 3년(민법 163조), 임대·사용료 1년(164조), 판결·지급명령 확정 10년(165조), 내용증명 뒤 6개월 안에 법원(174조)

CREATE TABLE IF NOT EXISTS public.debt_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT, -- 빚진 사람 본인 (서명하거나 갚은 사람)
  kind text NOT NULL CHECK (kind IN ('연락', '일부 변제', '잔액 확인서', '서명한 약속', '내용증명', '지급명령 신청', '소송', '가압류', '확정')),
  on_date date NOT NULL,
  promised_on date,
  proof text NOT NULL DEFAULT '없음' CHECK (proof IN ('없음', '서명', '통장', '문자·녹음', '우체국', '법원')),
  claim_keys text[], -- 비면 그 사람 빚 전부
  amount bigint CHECK (amount > 0),
  ref_no text CHECK (char_length(ref_no) <= 60),
  note text CHECK (char_length(note) <= 500),
  created_by uuid DEFAULT auth.uid(), created_by_name text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS debt_events_customer_idx ON public.debt_events (customer_id, on_date DESC);
ALTER TABLE public.debt_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.debt_events FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_audit ON public.debt_events;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.debt_events FOR EACH ROW EXECUTE FUNCTION public.audit_row();

CREATE OR REPLACE FUNCTION public._can_see_receivables()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public._can_manage_receivables() OR (auth.uid() IS NOT NULL AND public.has_permission(auth.uid(), 'view_receivables'))
$$;

-- 시작일에서 _years 년. 그 안에 갚거나 인정하면 그날부터 다시 센다. 이미 지난 뒤의 것은 되살리지 않는다
CREATE OR REPLACE FUNCTION public._limit_from(_start date, _years int, _acks date[])
RETURNS TABLE (base_on date, until_on date) LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE d date; b date := _start;
BEGIN
  FOR d IN SELECT x FROM unnest(coalesce(_acks, '{}'::date[])) x WHERE x >= _start ORDER BY x LOOP
    EXIT WHEN d > (b + make_interval(years => _years))::date;
    b := d;
  END LOOP;
  RETURN QUERY SELECT b, (b + make_interval(years => _years))::date;
END $$;

-- 고객마다 지금 잔액을 가장 최근 거래부터 거꾸로 채워(=오래된 것부터 갚은 것으로 보아) 어느 거래의 돈이 남았는지 나눈다.
-- book_* 는 우리 장부의 입금까지 믿은 날짜, proof_* 는 통장 짝·서명처럼 보여 줄 수 있는 것만 센 날짜. 합계는 늘 장부 잔액과 같다.
CREATE OR REPLACE FUNCTION public._receivable_limits(p_on date, p_customer uuid DEFAULT NULL)
RETURNS TABLE (account_id uuid, debtor_id uuid, claim_key text, claim_on date, title text, open_amount bigint, years int,
               book_base date, book_until date, proof_base date, proof_until date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' SET jit = off AS $$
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
  SELECT l.customer_id, l.debtor, l.claim_key, min(l.entry_date) AS claim_on, (array_agg(l.item_name ORDER BY l.total DESC))[1] AS title,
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
 WHERE x.rest > 0
$$;

-- ───────── 화면 ─────────
CREATE OR REPLACE FUNCTION public.debt_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET jit = off AS $$
DECLARE _t date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF NOT public._can_see_receivables() THEN RAISE EXCEPTION '미수금을 볼 권한이 없어요'; END IF;
  RETURN jsonb_build_object('today', _t, 'can', public._can_manage_receivables(), 'items', coalesce((
    WITH l AS (SELECT * FROM public._receivable_limits(_t)),
    a AS (SELECT account_id, sum(open_amount)::bigint AS owed, min(proof_until) FILTER (WHERE proof_until >= _t) AS proof_until, coalesce(sum(open_amount) FILTER (WHERE proof_until < _t AND book_until >= _t), 0)::bigint AS weak,
                 coalesce(sum(open_amount) FILTER (WHERE claim_key IS NULL), 0)::bigint AS unknown, coalesce(sum(open_amount) FILTER (WHERE book_until < _t), 0)::bigint AS over,
                 min(claim_on) AS oldest, array_agg(DISTINCT debtor_id) AS people
            FROM l GROUP BY 1)
    SELECT jsonb_agg(jsonb_build_object('id', a.account_id, 'name', c.name, 'phone', c.phone, 'owed', a.owed, 'proof_until', a.proof_until, 'weak', a.weak,
             'unknown', a.unknown, 'over', a.over, 'oldest', a.oldest,
             'contact', (SELECT max(v.on_date) FROM public.debt_events v WHERE v.kind = '연락' AND v.customer_id = ANY (a.people || a.account_id)),
             'mail', (SELECT max(v.on_date) FROM public.debt_events v WHERE v.kind = '내용증명' AND v.customer_id = ANY (a.people || a.account_id)),
             'court', (SELECT max(v.on_date) FROM public.debt_events v WHERE v.kind IN ('지급명령 신청', '소송', '확정') AND v.customer_id = ANY (a.people || a.account_id)),
             'promise', (SELECT min(p.promised_on) FROM public.receivable_promises p WHERE p.status = 'open' AND p.customer_id = ANY (a.people || a.account_id) AND p.promised_on >= _t))
             ORDER BY (a.weak > 0) DESC, a.proof_until NULLS LAST, a.owed DESC)
      FROM a JOIN public.customers c ON c.id = a.account_id), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.debt_detail(p_customer uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET jit = off AS $$
DECLARE _t date := (now() AT TIME ZONE 'Asia/Seoul')::date; _c public.customers; _claims jsonb; _people uuid[];
BEGIN
  IF NOT public._can_see_receivables() THEN RAISE EXCEPTION '미수금을 볼 권한이 없어요'; END IF;
  SELECT * INTO _c FROM public.customers WHERE id = p_customer AND account_kind IS DISTINCT FROM 'walkin';
  IF NOT FOUND THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF;
  SELECT coalesce(jsonb_agg(to_jsonb(l) - 'account_id' ORDER BY l.claim_on NULLS FIRST, l.claim_key), '[]'::jsonb), array_agg(DISTINCT l.debtor_id) INTO _claims, _people FROM public._receivable_limits(_t, p_customer) l;
  _people := coalesce(_people, '{}'::uuid[]) || p_customer;
  RETURN jsonb_build_object('today', _t, 'can', public._can_manage_receivables(), 'owed', public._ledger_balance(p_customer), 'claims', _claims,
    'customer', jsonb_build_object('id', _c.id, 'name', _c.name, 'phone', _c.phone, 'address', _c.address),
    'people', (SELECT jsonb_agg(DISTINCT jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'address', c.address)) FROM public.customers c WHERE c.id = ANY (_people)),
    'events', coalesce((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'customer_id', v.customer_id, 'kind', v.kind, 'on_date', v.on_date, 'promised_on', v.promised_on, 'proof', v.proof, 'claim_keys', v.claim_keys, 'amount', v.amount,
                          'ref_no', v.ref_no, 'note', v.note, 'by', v.created_by_name) ORDER BY v.on_date DESC, v.created_at DESC) FROM public.debt_events v WHERE v.customer_id = ANY (_people)), '[]'::jsonb),
    'promises', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'on', p.promised_on, 'amount', p.amount, 'note', p.note) ORDER BY p.promised_on) FROM public.receivable_promises p WHERE p.status = 'open' AND p.customer_id = ANY (_people) AND p.promised_on >= _t - 60), '[]'::jsonb),
    'payments', coalesce((SELECT jsonb_agg(to_jsonb(x) ORDER BY x."on" DESC) FROM (SELECT p.paid_date AS "on", p.amount, p.method, EXISTS (SELECT 1 FROM public.bank_tx_allocations a WHERE a.finance_payment_id = p.id) AS bank
                 FROM public.finance_payments p JOIN public.finance_records r ON r.id = p.finance_id WHERE r.customer_id = p_customer AND NOT coalesce(p.is_discount, false) ORDER BY p.paid_date DESC, p.created_at DESC LIMIT 5) x), '[]'::jsonb));
END $$;

-- p {id, customer_id, kind, on_date, promised_on, proof, claim_keys, amount, ref_no, note}. id 는 화면이 만들어 보내므로 두 번 눌러도 한 줄이다
CREATE OR REPLACE FUNCTION public.save_debt_event(p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _id uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()); _k text := p->>'kind'; _t date := (now() AT TIME ZONE 'Asia/Seoul')::date;
  _on date := nullif(p->>'on_date', '')::date; _pr date := nullif(p->>'promised_on', '')::date; _proof text := coalesce(nullif(p->>'proof', ''), '없음');
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금을 다루는 권한이 필요해요'; END IF;
  PERFORM 1 FROM public.customers WHERE id = (p->>'customer_id')::uuid AND account_kind IS DISTINCT FROM 'walkin';
  IF NOT FOUND THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF;
  IF _k IS NULL OR _k NOT IN ('연락', '일부 변제', '잔액 확인서', '서명한 약속', '내용증명', '지급명령 신청', '소송', '가압류', '확정') THEN RAISE EXCEPTION '무엇을 적을지 골라 주세요'; END IF;
  IF _on IS NULL OR _on > _t THEN RAISE EXCEPTION '한 날을 오늘까지로 적어 주세요'; END IF;
  IF _pr IS NOT NULL AND _pr < _on THEN RAISE EXCEPTION '갚기로 한 날이 연락한 날보다 빨라요'; END IF;
  IF _k IN ('잔액 확인서', '서명한 약속') THEN _proof := '서명'; END IF;
  INSERT INTO public.debt_events (id, customer_id, kind, on_date, promised_on, proof, claim_keys, amount, ref_no, note, created_by, created_by_name)
  VALUES (_id, (p->>'customer_id')::uuid, _k, _on, _pr, _proof,
          CASE WHEN jsonb_typeof(p->'claim_keys') = 'array' AND jsonb_array_length(p->'claim_keys') > 0 THEN ARRAY(SELECT jsonb_array_elements_text(p->'claim_keys')) END,
          nullif(p->>'amount', '')::numeric::bigint, nullif(left(btrim(coalesce(p->>'ref_no', '')), 60), ''), nullif(left(btrim(coalesce(p->>'note', '')), 500), ''), auth.uid(), public._actor_name(auth.uid()))
  ON CONFLICT (id) DO NOTHING;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.delete_debt_event(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_manage_receivables() THEN RAISE EXCEPTION '미수금을 다루는 권한이 필요해요'; END IF;
  DELETE FROM public.debt_events WHERE id = p_id;
END $$;

-- 고객 합치기: 못 받은 돈 기록도 남는 고객으로 (나머지는 0121 본문 그대로)
CREATE OR REPLACE FUNCTION public.merge_customers(p_src uuid, p_dst uuid, p_reason text DEFAULT NULL::text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE _r jsonb; _n int := 0; _d int := 0; _more jsonb := '{}'::jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION '관리자만 고객을 합칠 수 있어요'; END IF;
  IF p_src IS DISTINCT FROM p_dst AND EXISTS (SELECT 1 FROM public.customers WHERE id = p_dst) THEN
    UPDATE public.tax_invoices SET customer_id = p_dst WHERE customer_id = p_src;
    GET DIAGNOSTICS _n = ROW_COUNT;
    UPDATE public.debt_events SET customer_id = p_dst WHERE customer_id = p_src;
    GET DIAGNOSTICS _d = ROW_COUNT;
  END IF;
  _r := public._merge_customers_before_tax(p_src, p_dst, p_reason);
  IF _n > 0 THEN _more := _more || jsonb_build_object('tax_invoices.customer_id', _n); END IF;
  IF _d > 0 THEN _more := _more || jsonb_build_object('debt_events.customer_id', _d); END IF;
  IF _more <> '{}'::jsonb THEN
    UPDATE public.customer_merge_log SET moved = coalesce(moved, '{}'::jsonb) || _more WHERE src_id = p_src AND dst_id = p_dst;
    _r := _r || _more;
  END IF;
  RETURN _r;
END $$;

-- 다가오는 기한: 몇 명인지만 (이름·금액 없음). 볼 수 없는 사람이 부르면 세지 않는다
INSERT INTO public.due_sources (key, sort) VALUES ('debt', 72) ON CONFLICT (key) DO NOTHING;
CREATE OR REPLACE FUNCTION public._due_feed_debt(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' SET jit = off AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public._can_manage_receivables() THEN RETURN; END IF;
  RETURN QUERY SELECT 'limit'::text, 'manage_receivables'::text, NULL::uuid[], '미수금'::text, '받을 돈 시효가 가까운 고객 ' || count(*) || '명 (참고)', min(x.d), '/receivables?tab=limits'::text
    FROM (SELECT min(l.proof_until) AS d FROM public._receivable_limits(p_today) l WHERE l.proof_until BETWEEN p_today AND p_until GROUP BY l.account_id) x HAVING count(*) > 0;
  RETURN QUERY SELECT 'court'::text, 'manage_receivables'::text, NULL::uuid[], '미수금'::text, '내용증명 뒤 6개월이 다가오는 고객 ' || count(*) || '명', min(x.d), '/receivables?tab=limits'::text
    FROM (SELECT (max(v.on_date) + interval '6 months')::date AS d FROM public.debt_events v WHERE v.kind = '내용증명' AND public._ledger_balance(public._bill_customer(v.customer_id)) > 0
           AND NOT EXISTS (SELECT 1 FROM public.debt_events c WHERE c.customer_id = v.customer_id AND c.kind IN ('지급명령 신청', '소송', '확정') AND c.on_date >= v.on_date) GROUP BY v.customer_id) x
   WHERE x.d BETWEEN p_today AND p_until HAVING count(*) > 0;
END $$;

REVOKE ALL ON FUNCTION public._can_see_receivables(), public._limit_from(date, int, date[]), public._receivable_limits(date, uuid), public._due_feed_debt(date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.debt_list(), public.debt_detail(uuid), public.save_debt_event(jsonb), public.delete_debt_event(uuid), public.merge_customers(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.debt_list(), public.debt_detail(uuid), public.save_debt_event(jsonb), public.delete_debt_event(uuid), public.merge_customers(uuid, uuid, text) TO authenticated;

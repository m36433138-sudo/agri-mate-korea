-- 다가오는 기한(직접 적기·끝냄·미루기·회사 기한 켜기·아침 알림 한 통)과 경영 현황 한 화면. 0138 바탕 위에 더한다.
-- 새로 만드는 것뿐이고, 있는 자료를 바꾸거나 지우지 않는다. 금액은 알림·기한 제목에 넣지 않는다.

-- ═════════ 1. 회사 기한 규칙 ═════════
ALTER TABLE public.due_rules
  ADD COLUMN IF NOT EXISTS sort int NOT NULL DEFAULT 100,
  ADD COLUMN IF NOT EXISTS hint text,
  ADD COLUMN IF NOT EXISTS starts_on date,
  ADD COLUMN IF NOT EXISTS ends_on date,
  ADD COLUMN IF NOT EXISTS pick_one text,            -- 같은 이름끼리는 하나만 켠다 (원천세 매달/반기)
  ADD COLUMN IF NOT EXISTS notify_days int NOT NULL DEFAULT 7 CHECK (notify_days BETWEEN 0 AND 60),
  ADD COLUMN IF NOT EXISTS covered_by text[] NOT NULL DEFAULT '{}',  -- 이 이름꼴의 due_sources 가 켜지면 여기 줄은 숨긴다 (세무 달력 'tax%')
  ADD COLUMN IF NOT EXISTS changed_by_name text;

ALTER TABLE public.due_items
  ADD COLUMN IF NOT EXISTS people uuid[],            -- 이 사람들에게만 (없으면 audience 전부)
  ADD COLUMN IF NOT EXISTS notify_days int NOT NULL DEFAULT 7 CHECK (notify_days BETWEEN 0 AND 60),
  ADD COLUMN IF NOT EXISTS repeat text CHECK (repeat IN ('monthly', 'yearly')),
  ADD COLUMN IF NOT EXISTS repeat_day int CHECK (repeat_day BETWEEN 1 AND 31),
  ADD COLUMN IF NOT EXISTS shift boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS series_id uuid,
  ADD COLUMN IF NOT EXISTS rolled_from uuid,
  ADD COLUMN IF NOT EXISTS moves jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS done_note text CHECK (char_length(done_note) <= 500),
  ADD COLUMN IF NOT EXISTS created_by uuid,
  ADD COLUMN IF NOT EXISTS created_by_name text;
CREATE UNIQUE INDEX IF NOT EXISTS due_items_series_one ON public.due_items (series_id, legal_on) WHERE series_id IS NOT NULL;

-- 아침 알림을 안 받겠다고 한 사람만 (줄이 없으면 받는다)
CREATE TABLE IF NOT EXISTS public.due_prefs (
  user_id uuid PRIMARY KEY,
  digest boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.due_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.due_prefs FROM PUBLIC, anon, authenticated;

-- 근거(주소·확인한 날)가 있는 것만. 회사가 해당되는지 모르는 것은 꺼 두고 까닭을 hint 에 적는다
INSERT INTO public.due_rules (key, sort, title, area, months, day, entity_types, audience, url, law, source_url, checked_on, is_active, starts_on, ends_on, pick_one, notify_days, covered_by, hint) VALUES
  ('vat_final', 10, '부가세 확정신고·납부', '세금', '{1,7}', 25, '{corp,sole}', 'view_accounting', '/accounting', '부가가치세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7694', '2026-12-27', true, NULL, NULL, NULL, 14, '{tax%}', '사업자마다 한 줄씩 나와요'),
  ('vat_prelim', 11, '부가세 예정신고·고지 납부', '세금', '{4,10}', 25, '{corp,sole}', 'view_accounting', '/accounting', '부가가치세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7693', '2026-12-27', true, NULL, NULL, NULL, 14, '{tax%}', '법인은 예정신고, 개인과 작은 법인은 고지서가 오면 내요. 고지서가 안 온 곳은 「해당 없음」으로 끝내세요'),
  ('withholding_monthly', 20, '원천세·지방소득세 신고·납부', '세금', '{1,2,3,4,5,6,7,8,9,10,11,12}', 10, NULL, 'view_accounting', '/accounting', '소득세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7702', '2026-12-27', false, NULL, NULL, 'withholding', 7, '{tax%}', '매달 신고하면 이것을 켜세요. 반기 납부 승인을 받았으면 아래 「반기」를 켜세요. 모르면 세무사에게 물어보세요'),
  ('withholding_half', 21, '원천세·지방소득세 반기 신고·납부', '세금', '{1,7}', 10, NULL, 'view_accounting', '/accounting', '소득세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7702', '2026-12-27', false, NULL, NULL, 'withholding', 7, '{tax%}', '반기 납부 승인을 받은 사업자만 해당돼요 (세무사 확인)'),
  ('withholding_apply', 22, '원천세 반기 납부 신청(원할 때)', '세금', '{6,12}', 31, NULL, 'view_accounting', NULL, '소득세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7702', '2026-12-27', false, NULL, NULL, NULL, 21, '{}', '매달 내는 것을 반기로 바꾸고 싶을 때만 켜세요 (세무사 확인)'),
  ('withholding_wage_h2', 23, '근로 간이지급명세서(2026년 하반기분)', '세금', '{1}', 31, NULL, 'view_accounting', NULL, '소득세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=239032', '2026-12-27', true, '2027-01-01', '2027-01-31', NULL, 14, '{tax%}', '월급을 준 사업자가 내요'),
  ('withholding_wage_month', 24, '근로 간이지급명세서(지난달 지급분)', '세금', '{1,2,3,4,5,6,7,8,9,10,11,12}', 31, NULL, 'view_accounting', NULL, '소득세법', 'https://guide.taxmedicenter.com/january-2027-payroll-tax/', '2026-12-27', true, '2027-02-01', NULL, NULL, 7, '{tax%}', '2027년 1월 지급분부터 매달로 바뀌어요. 없애자는 법안이 국회에 있어 세무사 확인이 필요해요'),
  ('withholding_year_end', 25, '연말정산 지급명세서 제출', '세금', '{3}', 10, NULL, 'view_accounting', NULL, '소득세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7702', '2026-12-27', true, NULL, NULL, NULL, 30, '{tax%}', '2월 월급에서 연말정산을 하고 3월 10일까지 내요'),
  ('interest_statement', 26, '이자·배당·기타소득 지급명세서', '세금', '{2}', 31, NULL, 'view_accounting', NULL, '소득세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7702', '2026-12-27', false, NULL, NULL, NULL, 14, '{tax%}', '개인에게 이자·배당 등을 준 적이 있을 때만 켜세요'),
  ('corp_tax', 30, '법인세 신고·납부', '세금', '{3}', 31, '{corp}', 'view_accounting', '/accounting', '법인세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7702', '2026-12-27', false, NULL, NULL, NULL, 30, '{tax%}', '12월에 결산하는 법인이면 켜세요. 성실신고 대상 법인은 4월 말이에요 (세무사 확인)'),
  ('corp_local_tax', 31, '법인지방소득세 신고·납부', '세금', '{4}', 30, '{corp}', 'view_accounting', '/accounting', '지방세법', 'https://www.geumcheon.go.kr/portal/contents.do?key=2200', '2026-12-27', false, NULL, NULL, NULL, 14, '{tax%}', '12월에 결산하는 법인이면 켜세요 (세무사 확인)'),
  ('corp_tax_mid', 32, '법인세 중간예납', '세금', '{8}', 31, '{corp}', 'view_accounting', '/accounting', '법인세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7702', '2026-12-27', false, NULL, NULL, NULL, 14, '{tax%}', '12월에 결산하는 법인이면 켜세요 (세무사 확인)'),
  ('income_tax', 33, '종합소득세 신고·납부', '세금', '{5}', 31, '{sole}', 'view_accounting', '/accounting', '소득세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7702', '2026-12-27', true, NULL, NULL, 'income', 30, '{tax%}', '성실신고확인 대상이면 아래 6월 30일 것으로 바꾸세요'),
  ('income_tax_sincere', 34, '종합소득세 신고·납부(성실신고확인)', '세금', '{6}', 30, '{sole}', 'view_accounting', '/accounting', '소득세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7702', '2026-12-27', false, NULL, NULL, 'income', 30, '{tax%}', '성실신고확인 대상인 개인사업자만 해당돼요 (세무사 확인)'),
  ('income_tax_mid', 35, '소득세 중간예납', '세금', '{11}', 30, '{sole}', 'view_accounting', '/accounting', '소득세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7702', '2026-12-27', false, NULL, NULL, NULL, 14, '{tax%}', '11월에 고지서가 오는 개인사업자만 해당돼요'),
  ('resident_tax', 36, '주민세 사업소분 신고·납부', '세금', '{8}', 31, '{corp,sole}', 'view_accounting', '/accounting', '지방세법', 'https://news.seoul.go.kr/gov/?p=505473', '2026-12-27', true, NULL, NULL, NULL, 14, '{tax%}', '8월 1일부터 31일까지예요'),
  ('tax_invoice_monthly', 37, '지난달 세금계산서 월합계 발급', '세금', '{1,2,3,4,5,6,7,8,9,10,11,12}', 10, NULL, 'view_accounting', '/accounting?tab=invoice', '부가가치세법', 'https://www.nts.go.kr/nts/cm/cntnts/cntntsView.do?cntntsId=7789', '2026-12-27', false, NULL, NULL, NULL, 5, '{tax%}', '한 달 치를 모아 다음 달 10일까지 끊는 거래처가 있으면 켜세요'),
  ('insurance_monthly', 40, '4대보험료 납부', '4대보험', '{1,2,3,4,5,6,7,8,9,10,11,12}', 10, NULL, 'view_accounting', NULL, '국민연금법 등', 'https://guide.taxmedicenter.com/employment-insurance-settlement/', '2026-12-27', true, NULL, NULL, NULL, 3, '{}', '자동이체거나, 월급을 전산에서 계산해 급여 쪽에서 알려 주면 끄세요'),
  ('insurance_total_pay', 41, '고용·산재보험 보수총액 신고', '4대보험', '{3}', 15, NULL, 'view_accounting', NULL, '고용보험법', 'https://guide.taxmedicenter.com/wage-total-report/', '2026-12-27', true, NULL, '2027-12-31', NULL, 21, '{}', '2026년분이 예전 방식으로는 마지막이에요 (노무사 확인)'),
  ('pension_base', 42, '국민연금 기준소득월액 바뀜 확인', '4대보험', '{7}', 10, NULL, 'admin', NULL, '국민연금법', 'https://www.nps.or.kr/pnsinfo/ntpsklg/getOHAF0038M0.do', '2026-12-27', true, NULL, NULL, NULL, 7, '{}', '7월 월급부터 새 금액으로 떼요'),
  ('minimum_wage', 50, '최저임금·보험료율 바뀐 것 월급에 넣기', '노무', '{1}', 5, NULL, 'admin', NULL, '최저임금법', 'https://moel.go.kr/news/enews/report/enewsView.do?news_seq=19744', '2026-12-27', true, NULL, NULL, NULL, 7, '{}', '2027년은 한 시간 10,700원, 한 달(209시간) 2,236,300원이에요'),
  ('harassment_training', 51, '성희롱 예방교육(한 해 한 번)', '노무', '{12}', 31, NULL, 'admin', NULL, '남녀고용평등법', 'https://www.moel.go.kr/policy/policydata/view.do?bbs_seq=20260301034', '2026-12-27', true, NULL, NULL, NULL, 45, '{}', '직원이 10명이 넘으면 글로 붙여 두는 것으로 대신할 수 없어요. 참석한 사람 서명을 남겨 두세요'),
  ('disability_training', 52, '장애인 인식개선 교육(한 해 한 번)', '노무', '{12}', 31, NULL, 'admin', NULL, '장애인고용법', 'https://www.moel.go.kr/policy/policydata/view.do?bbs_seq=20260301034', '2026-12-27', true, NULL, NULL, NULL, 45, '{}', '성희롱 예방교육과 같은 날 하면 편해요'),
  ('safety_training', 53, '산업안전보건교육(반기)', '노무', '{6,12}', 31, NULL, 'admin', NULL, '산업안전보건법', 'https://seumedu.kr/custom/safety_view.html?no=64&p=6', '2026-12-27', false, NULL, NULL, NULL, 30, '{}', '업종에 따라 대상과 시간이 달라요. 노무사에게 확인하고 켜세요'),
  ('pension_training', 54, '퇴직연금 교육(한 해 한 번)', '노무', '{12}', 31, NULL, 'admin', NULL, '퇴직급여법', 'https://shiftee.io/ko/blog/article/2027-labor-law-amendments', '2026-12-27', false, NULL, NULL, NULL, 45, '{}', '퇴직연금에 든 사업장만 해당돼요'),
  ('annual_leave_check', 55, '남은 연차 확인하고 알리기', '노무', '{10}', 1, NULL, 'admin', '/hr', '근로기준법 61조', 'https://www.bizforms.co.kr/365guide/view.asp?number=246', '2026-12-27', false, NULL, NULL, NULL, 14, '{}', '연차 사용촉진을 하려면 정해진 때에 글로 알려야 해요. 하실 때만 켜세요 (노무사 확인)'),
  ('risk_assessment', 56, '위험성평가 기록하기(한 해 한 번)', '노무', '{11}', 30, NULL, 'admin', NULL, '산업안전보건법 36조', 'https://casenote.kr/법령/산업안전보건법/제36조', '2026-12-27', false, NULL, NULL, NULL, 30, '{}', '50명 미만은 2028년부터 과태료가 생겨요. 미리 해 두고 싶으면 켜세요'),
  ('year_end_check', 57, '내년 요율·공휴일·취업규칙 확인', '사내', '{12}', 20, NULL, 'admin', NULL, NULL, NULL, NULL, true, NULL, NULL, NULL, 14, '{}', '내년에 바뀌는 보험료율, 최저임금, 취업규칙에 고칠 것을 한 번에 봐요'),
  ('holiday_table', 58, '전산 공휴일 표 늘리기', '사내', '{7}', 1, NULL, 'admin', NULL, NULL, NULL, NULL, true, '2028-07-01', '2028-07-31', NULL, 30, '{}', '전산에 2028년까지만 들어 있어요. 개발 담당에게 알려 주세요')
ON CONFLICT (key) DO NOTHING;

-- 규칙 → 할 일. 기한(쉬는 날이면 밀린 날)이 p_from~p_to 안인 것만. p_key 가 없으면 켜진 규칙 전부
CREATE OR REPLACE FUNCTION public._due_fill(p_from date, p_to date, p_key text DEFAULT NULL)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n int;
BEGIN
  INSERT INTO public.due_items (rule_key, company_id, title, area, audience, legal_on, due_on, flow_key, url, notify_days, shift)
  SELECT r.key, c.id, left(concat_ws(' · ', r.title, c.company_name), 100), r.area, r.audience, d.on_day, x.due, r.flow_key, r.url, r.notify_days, r.shift
    FROM public.due_rules r
    CROSS JOIN generate_series(date_trunc('month', p_from - 15), least(p_to, DATE '2028-12-31'), interval '1 month') g(m)
    CROSS JOIN LATERAL (SELECT least(g.m::date + (r.day - 1), (g.m + interval '1 month - 1 day')::date) AS on_day) d
    CROSS JOIN LATERAL (SELECT CASE WHEN r.shift THEN public._loan_business_day(d.on_day) ELSE d.on_day END AS due) x
    LEFT JOIN public.companies c ON r.entity_types IS NOT NULL AND c.entity_type = ANY (r.entity_types)
   WHERE r.is_active AND (p_key IS NULL OR r.key = p_key) AND extract(month FROM g.m)::int = ANY (r.months)
     AND x.due BETWEEN p_from AND p_to AND d.on_day >= coalesce(r.starts_on, d.on_day) AND d.on_day <= coalesce(r.ends_on, d.on_day)
     AND (r.entity_types IS NULL OR c.id IS NOT NULL)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;
CREATE OR REPLACE FUNCTION public.due_items_fill(p_from date, p_to date)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '관리자만 할 수 있어요'; END IF;
  RETURN public._due_fill(p_from, p_to);
END $$;

-- 다른 꾸러미(세무 달력 등)가 같은 기한을 맡으면 여기 규칙은 숨긴다
CREATE OR REPLACE FUNCTION public._due_rule_covered(p_rule text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.due_rules r JOIN public.due_sources s ON s.is_active AND s.key LIKE ANY (r.covered_by) WHERE r.key = p_rule)
$$;

-- ═════════ 2. 기한이 나오는 곳 ═════════
CREATE OR REPLACE FUNCTION public._due_feed_item(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH hid AS MATERIALIZED (SELECT r.key FROM public.due_rules r WHERE NOT r.is_active OR public._due_rule_covered(r.key))
  SELECT i.id::text, i.audience, i.people, i.area, i.title, i.due_on, coalesce(CASE WHEN i.flow_key IS NOT NULL THEN '/flow/' || i.flow_key END, i.url, '/due?id=' || i.id)
    FROM public.due_items i
   WHERE i.status = 'todo' AND i.due_on <= p_until AND (i.rule_key IS NULL OR i.rule_key NOT IN (SELECT h.key FROM hid h))
$$;

-- 입금 약속마다 얼마 들어왔나 (src/lib/promises.ts evaluatePromises 와 같은 규칙, 시험으로 견준다)
CREATE OR REPLACE FUNCTION public._promise_views(p_today date)
RETURNS TABLE (id uuid, customer_id uuid, promised_on date, amount bigint, received bigint, done_on date, state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE
  _asof date := public.ledger_switch_date() - 1;
  c record; pay record; v public.receivable_promises[]; _got bigint[]; _done date[]; _left bigint; _take bigint; i int;
BEGIN
  FOR c IN SELECT p.customer_id AS cid, array_agg(p ORDER BY p.promised_on, p.made_on, p.created_at) AS ps, min(p.made_on) AS since
             FROM public.receivable_promises p WHERE p.status = 'open' GROUP BY p.customer_id LOOP
    v := c.ps; _got := array_fill(0::bigint, ARRAY[cardinality(v)]); _done := array_fill(NULL::date, ARRAY[cardinality(v)]);
    FOR pay IN
      SELECT x.d, x.amt, x.at FROM (
        SELECT l.entry_date AS d, l.paid_amount::bigint AS amt, NULL::timestamptz AS at FROM public.ledger_entries l
         WHERE l.customer_id = c.cid AND l.book = 'new' AND l.kind = 'payment' AND l.paid_amount > 0 AND l.entry_date BETWEEN c.since AND _asof
        UNION ALL
        SELECT f.paid_date, f.amount, f.created_at FROM public.finance_payments f JOIN public.finance_records r ON r.id = f.finance_id
         WHERE r.customer_id = c.cid AND NOT f.is_discount AND f.amount > 0 AND f.paid_date >= c.since AND f.paid_date > _asof) x
       ORDER BY x.d, x.at NULLS FIRST
    LOOP
      _left := pay.amt;
      FOR i IN 1..cardinality(v) LOOP
        EXIT WHEN _left <= 0;
        -- 약속을 받은 뒤 들어온 돈만. 같은 날이면 적은 시각으로, 시각이 없으면 「오늘 준다」는 약속일 때만
        CONTINUE WHEN _got[i] >= v[i].amount OR pay.d < v[i].made_on
          OR (pay.d = v[i].made_on AND NOT CASE WHEN pay.at IS NOT NULL AND v[i].created_at IS NOT NULL THEN pay.at >= v[i].created_at ELSE v[i].promised_on = v[i].made_on END);
        _take := least(_left, v[i].amount - _got[i]);
        _got[i] := _got[i] + _take; _left := _left - _take;
        IF _got[i] >= v[i].amount THEN _done[i] := pay.d; END IF;
      END LOOP;
    END LOOP;
    FOR i IN 1..cardinality(v) LOOP
      id := v[i].id; customer_id := c.cid; promised_on := v[i].promised_on; amount := v[i].amount; received := _got[i]; done_on := _done[i];
      state := CASE WHEN _got[i] >= v[i].amount THEN CASE WHEN _done[i] > v[i].promised_on THEN 'late' ELSE 'kept' END
                    WHEN v[i].promised_on >= p_today THEN 'upcoming' WHEN _asof < v[i].promised_on THEN 'unknown'
                    WHEN _got[i] > 0 THEN 'partial' ELSE 'missed' END;
      RETURN NEXT;
    END LOOP;
  END LOOP;
END $$;

-- 약속: 다 받은 것은 빼고, 못 받은 것은 2주까지만 (그 뒤는 미수금 관리 「입금 약속」에서 본다)
CREATE OR REPLACE FUNCTION public._due_feed_promise(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT v.id::text, 'view_receivables', NULL::uuid[], '미수금', '입금 약속 · ' || c.name, v.promised_on, '/receivables?tab=promise'
    FROM public._promise_views(p_today) v JOIN public.customers c ON c.id = v.customer_id
   WHERE v.received < v.amount AND v.promised_on BETWEEN p_today - 14 AND p_until
$$;

-- 얀마 정산서 현금: 어음을 적어 둔 달은 어음으로 낼 수 없는 줄만, 아니면 전부 현금으로 낼 때의 금액 (src/lib/yanmarSettlement.ts cashToPay)
CREATE OR REPLACE FUNCTION public._yanmar_cash_dues()
RETURNS TABLE (id uuid, branch text, settle_month date, due_on date, amount bigint, by_bill boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.id, s.branch, s.settle_month, s.cash_due_on,
         (coalesce((SELECT sum(l.due_cash) FROM public.yanmar_settlement_lines l WHERE l.settlement_id = s.id AND (NOT b.y OR l.due_bill IS NULL)), 0)
          + coalesce(s.carry_over, 0) + coalesce((SELECT sum((a->>'amount')::numeric) FROM jsonb_array_elements(coalesce(s.adjustments, '[]'::jsonb)) a), 0))::bigint, b.y
    FROM public.yanmar_settlements s
    CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM public.yanmar_bills x WHERE x.branch = s.branch AND x.sale_month = s.settle_month AND x.parent_bill_id IS NULL) AS y) b
   WHERE s.cash_due_on IS NOT NULL
$$;
-- 낸 표시가 없으므로 기한이 지나면 「지난 것」이라고 하지 않고 뺀다
CREATE OR REPLACE FUNCTION public._due_feed_settle(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT x.id::text, 'view_accounting', NULL::uuid[], '얀마', format('얀마 정산서 현금 내는 날 · %s %s월분', x.branch, extract(month FROM x.settle_month)), x.due_on, '/purchases?tab=settle'
    FROM public._yanmar_cash_dues() x WHERE x.amount > 0 AND x.due_on BETWEEN p_today AND p_until
$$;
-- 차량은 번호까지, 대출 이자는 「이자 알림」을 켜 둔 대출만 (예전 홈 띠와 같게)
CREATE OR REPLACE FUNCTION public._due_feed_vehicle(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT v.id::text, 'view_assets', NULL::uuid[], '차량', '정기검사 · ' || v.name || coalesce('(' || nullif(btrim(v.plate_number), '') || ')', ''), v.inspection_due, '/assets?tab=vehicles'
    FROM public.assets_vehicles v WHERE v.status = '사용중' AND v.inspection_due <= p_until
$$;
CREATE OR REPLACE FUNCTION public._due_feed_loan_interest(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT l.id::text, 'view_bank', NULL::uuid[], '대출', '이자 나가는 날 · ' || coalesce(nullif(btrim(l.nickname), ''), l.lender || ' ' || l.loan_kind), n.d, '/bank?tab=loan&loan=' || l.id
    FROM public.loans l CROSS JOIN LATERAL (SELECT public.loan_next_interest(l.interest_day, l.interest_cycle_months, l.start_date, p_today) AS d) n
   WHERE l.status = 'active' AND l.interest_alert AND n.d < l.maturity_date AND n.d <= p_until
$$;
-- 받을 날(만기)을 적어 둔 미수: 지난 것은 한 달까지만
CREATE OR REPLACE FUNCTION public._due_feed_receivable(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT f.id::text, 'view_receivables', NULL::uuid[], '미수금', '받을 날 · ' || coalesce(c.name, '고객 미지정'), f.due_date, '/receivables?tab=app'
    FROM public.finance_records f LEFT JOIN public.customers c ON c.id = f.customer_id
   WHERE f.record_type = 'receivable' AND NOT coalesce(f.is_paid, false) AND f.amount > coalesce(f.paid_amount, 0) AND f.due_date BETWEEN p_today - 30 AND p_until
$$;
INSERT INTO public.due_sources (key, sort) VALUES ('settle', 65), ('receivable', 75) ON CONFLICT (key) DO NOTHING;

-- ═════════ 3. 화면: 목록·직접 적기·끝냄·미루기 ═════════
CREATE OR REPLACE FUNCTION public._due_names(p uuid[])
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT string_agg(coalesce(public._actor_name(x.u), '?'), ', ' ORDER BY x.n) FROM unnest(p) WITH ORDINALITY x(u, n)
$$;
CREATE OR REPLACE FUNCTION public._due_item_seen(p public.due_items, p_uid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN NOT public.is_staff(p_uid) THEN false WHEN p.created_by = p_uid OR public.has_role(p_uid, 'admin'::public.app_role) THEN true
              WHEN p.people IS NOT NULL THEN p_uid = ANY (p.people) ELSE public._due_ok(p_uid, p.audience) END
$$;
CREATE OR REPLACE FUNCTION public._due_item_json(p public.due_items, p_uid uuid, p_today date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('source', 'item', 'id', p.id, 'area', p.area, 'title', p.title, 'due_on', p.due_on, 'legal_on', p.legal_on, 'days', p.due_on - p_today,
    'url', CASE WHEN p.flow_key IS NOT NULL THEN '/flow/' || p.flow_key ELSE p.url END,
    'kind', CASE WHEN p.rule_key IS NULL THEN 'own' ELSE 'rule' END, 'status', p.status, 'done_on', p.done_on, 'done_by', p.done_by_name, 'done_note', p.done_note,
    'note', p.note, 'audience', p.audience, 'people', p.people, 'who', public._due_names(p.people), 'repeat', p.repeat, 'notify_days', p.notify_days, 'shift', p.shift,
    'moved', jsonb_array_length(p.moves), 'moved_from', p.moves->-1->>'from', 'by', p.created_by_name,
    'can_edit', p.rule_key IS NULL AND (p.created_by = p_uid OR public.has_role(p_uid, 'admin'::public.app_role)),
    'can_move', p.area NOT IN ('세금', '4대보험') OR p.rule_key IS NULL,
    'law', (SELECT r.law FROM public.due_rules r WHERE r.key = p.rule_key), 'source_url', (SELECT r.source_url FROM public.due_rules r WHERE r.key = p.rule_key),
    'hint', (SELECT r.hint FROM public.due_rules r WHERE r.key = p.rule_key))
$$;

-- p_all: 관리자가 다른 사람에게만 맡긴 것까지 볼 때
CREATE OR REPLACE FUNCTION public.due_list(p_days int DEFAULT 400, p_all boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _u uuid := auth.uid(); _t date := (now() AT TIME ZONE 'Asia/Seoul')::date; _admin boolean := public.has_role(auth.uid(), 'admin'::public.app_role);
  _items jsonb; _done jsonb; _until date := _t + least(greatest(coalesce(p_days, 400), 0), 400);
BEGIN
  IF NOT public.is_staff(_u) THEN RAISE EXCEPTION '직원만 볼 수 있어요'; END IF;
  -- 켜 둔 규칙인데 아직 줄이 없으면 만든다 (아침 알림이 하루 쉬었거나 처음 켰을 때)
  IF EXISTS (SELECT 1 FROM public.due_rules r WHERE r.is_active AND coalesce(r.ends_on, _t) >= _t AND coalesce(r.starts_on, _t) <= _t + 400
              AND NOT EXISTS (SELECT 1 FROM public.due_items i WHERE i.rule_key = r.key AND i.due_on >= _t)) THEN PERFORM public._due_fill(_t, _t + 400); END IF;
  WITH f AS MATERIALIZED (SELECT * FROM public._due_feed_all(_t, _until)),
  ok AS MATERIALIZED (SELECT a.audience, public._due_ok(_u, a.audience) AS y FROM (SELECT DISTINCT f.audience FROM f) a),
  seen AS (
    SELECT f.*, i AS item, row_number() OVER (PARTITION BY i.rule_key, i.company_id ORDER BY f.due_on) AS rn
      FROM f LEFT JOIN public.due_items i ON f.source = 'item' AND i.id::text = f.source_id JOIN ok ON ok.audience = f.audience
     WHERE CASE WHEN f.people IS NULL THEN ok.y ELSE _u = ANY (f.people) END OR i.created_by = _u OR (p_all AND _admin)
  )
  SELECT coalesce(jsonb_agg(CASE WHEN (s.item).id IS NULL THEN jsonb_build_object('source', s.source, 'id', s.source_id, 'area', s.area, 'title', s.title, 'due_on', s.due_on, 'days', s.due_on - _t, 'url', s.url, 'kind', 'auto')
                                 ELSE public._due_item_json(s.item, _u, _t) END ORDER BY s.due_on, s.title), '[]'::jsonb) INTO _items
    FROM seen s
   -- 되풀이되는 회사 기한은 가까운 것만 (열두 달 치가 줄줄이 나오지 않게)
   WHERE (s.item).rule_key IS NULL OR s.rn = 1 OR s.due_on <= _t + 45;
  SELECT coalesce(jsonb_agg(public._due_item_json(x.i, _u, _t) ORDER BY x.at DESC), '[]'::jsonb) INTO _done FROM (
    SELECT i, i.updated_at AS at FROM public.due_items i WHERE i.status <> 'todo' AND i.updated_at > now() - interval '30 days'
       AND (CASE WHEN i.people IS NULL THEN public._due_ok(_u, i.audience) ELSE _u = ANY (i.people) END OR i.created_by = _u OR (p_all AND _admin))
     ORDER BY i.updated_at DESC LIMIT 30) x;
  RETURN jsonb_build_object('today', _t, 'admin', _admin, 'items', _items, 'done', _done,
    'digest', coalesce((SELECT d.digest FROM public.due_prefs d WHERE d.user_id = _u), true),
    -- 매달인지 반기인지처럼 아직 아무것도 안 고른 것
    'to_pick', CASE WHEN _admin THEN (SELECT count(*) FROM (SELECT r.pick_one FROM public.due_rules r WHERE r.pick_one IS NOT NULL GROUP BY r.pick_one
        HAVING NOT bool_or(r.is_active) AND NOT bool_or(public._due_rule_covered(r.key))) z) ELSE 0 END);
END $$;

-- 직접 적기·고치기. id 는 화면이 만들어 보낸다 (두 번 눌러도 한 줄)
CREATE OR REPLACE FUNCTION public.save_due_item(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _u uuid := auth.uid(); _t date := (now() AT TIME ZONE 'Asia/Seoul')::date; _id uuid := (p->>'id')::uuid; _old public.due_items; _r public.due_items;
  _title text := btrim(coalesce(p->>'title', '')); _on date := (p->>'due_on')::date; _people uuid[]; _aud text := coalesce(p->>'audience', 'staff');
  _area text := coalesce(nullif(btrim(p->>'area'), ''), '사내'); _rep text := nullif(p->>'repeat', ''); _nd int := coalesce((p->>'notify_days')::int, 3);
  _shift boolean := coalesce((p->>'shift')::boolean, false); _due date; _url text := nullif(btrim(p->>'url'), '');
BEGIN
  IF NOT public.is_staff(_u) THEN RAISE EXCEPTION '직원만 적을 수 있어요'; END IF;
  IF _id IS NULL THEN RAISE EXCEPTION '다시 시도해 주세요'; END IF;
  IF char_length(_title) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION '무엇을 할지 100자 안으로 적어 주세요'; END IF;
  IF _on IS NULL OR _on > _t + 3700 OR _on < _t - 400 THEN RAISE EXCEPTION '날짜를 확인해 주세요'; END IF;
  IF _area NOT IN ('사내', '세금', '4대보험', '노무', '등기·허가', '보험·계약', '거래처') THEN RAISE EXCEPTION '분야를 골라 주세요'; END IF;
  IF _rep IS NOT NULL AND _rep NOT IN ('monthly', 'yearly') THEN RAISE EXCEPTION '되풀이를 다시 골라 주세요'; END IF;
  IF _nd NOT BETWEEN 0 AND 60 THEN RAISE EXCEPTION '알림은 60일 전까지만 돼요'; END IF;
  IF _url IS NOT NULL AND (_url !~ '^/[^/]' OR char_length(_url) > 200) THEN RAISE EXCEPTION '전산 화면 주소만 넣을 수 있어요'; END IF;
  IF _aud NOT IN ('staff', 'admin') THEN RAISE EXCEPTION '누가 볼지 골라 주세요'; END IF;
  IF _aud = 'admin' AND NOT public.has_role(_u, 'admin'::public.app_role) THEN RAISE EXCEPTION '관리자만 고를 수 있어요'; END IF;
  SELECT array_agg(DISTINCT x::uuid) INTO _people FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p->'people') = 'array' THEN p->'people' ELSE '[]'::jsonb END) x;
  IF EXISTS (SELECT 1 FROM unnest(_people) x WHERE NOT public.is_staff(x)) THEN RAISE EXCEPTION '지금 일하는 직원만 고를 수 있어요'; END IF;
  _due := CASE WHEN _shift THEN public._loan_business_day(_on) ELSE _on END;
  SELECT * INTO _old FROM public.due_items i WHERE i.id = _id FOR UPDATE;
  IF FOUND THEN
    IF _old.rule_key IS NOT NULL THEN RAISE EXCEPTION '회사 기한은 「회사 기한 고르기」에서 켜고 꺼요'; END IF;
    IF NOT (_old.created_by = _u OR public.has_role(_u, 'admin'::public.app_role)) THEN RAISE EXCEPTION '적은 사람이나 관리자만 고칠 수 있어요'; END IF;
    IF _old.status <> 'todo' THEN RAISE EXCEPTION '이미 끝낸 기한이에요. 먼저 되돌려 주세요'; END IF;
    UPDATE public.due_items i SET title = _title, area = _area, audience = _aud, people = _people, notify_days = _nd, repeat = _rep, shift = _shift, url = _url,
           note = nullif(left(btrim(coalesce(p->>'note', '')), 500), ''), updated_at = now(),
           legal_on = CASE WHEN _on = i.due_on THEN i.legal_on ELSE _on END, due_on = CASE WHEN _on = i.due_on AND _shift = i.shift THEN i.due_on ELSE _due END,
           repeat_day = CASE WHEN _on = i.due_on THEN coalesce(i.repeat_day, extract(day FROM i.legal_on)::int) ELSE extract(day FROM _on)::int END,
           moves = CASE WHEN _on = i.due_on THEN i.moves ELSE '[]'::jsonb END, series_id = coalesce(i.series_id, CASE WHEN _rep IS NOT NULL THEN i.id END)
     WHERE i.id = _id RETURNING * INTO _r;
  ELSE
    INSERT INTO public.due_items (id, title, area, audience, people, legal_on, due_on, notify_days, repeat, repeat_day, shift, url, note, series_id, created_by, created_by_name)
    VALUES (_id, _title, _area, _aud, _people, _on, _due, _nd, _rep, extract(day FROM _on)::int, _shift, _url, nullif(left(btrim(coalesce(p->>'note', '')), 500), ''),
            CASE WHEN _rep IS NOT NULL THEN _id END, _u, public._actor_name(_u))
    RETURNING * INTO _r;
  END IF;
  RETURN public._due_item_json(_r, _u, _t);
END $$;

-- 끝냄(done) · 해당 없음(skip) · 되돌리기(todo). 되풀이하는 것은 끝낼 때 다음 줄을 만들고, 되돌리면 그 줄을 지운다
CREATE OR REPLACE FUNCTION public.set_due_status(p_id uuid, p_status text, p_note text DEFAULT NULL, p_on date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _u uuid := auth.uid(); _t date := (now() AT TIME ZONE 'Asia/Seoul')::date; _i public.due_items; _m date; _next date; _made uuid; _k int := 0;
BEGIN
  SELECT * INTO _i FROM public.due_items i WHERE i.id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT public._due_item_seen(_i, _u) THEN RAISE EXCEPTION '이 기한을 찾지 못했거나 볼 권한이 없어요'; END IF;
  IF p_status NOT IN ('todo', 'done', 'skip') THEN RAISE EXCEPTION '다시 시도해 주세요'; END IF;
  IF _i.status = p_status THEN RETURN public._due_item_json(_i, _u, _t); END IF;
  IF p_status = 'skip' AND char_length(btrim(coalesce(p_note, ''))) < 2 THEN RAISE EXCEPTION '왜 안 해도 되는지 적어 주세요'; END IF;
  IF p_on > _t THEN RAISE EXCEPTION '끝낸 날은 오늘까지만 고를 수 있어요'; END IF;
  IF p_status = 'todo' THEN
    DELETE FROM public.due_items n WHERE n.rolled_from = _i.id AND n.status = 'todo' AND n.moves = '[]'::jsonb;
    UPDATE public.due_items i SET status = 'todo', done_on = NULL, done_by_name = NULL, done_note = NULL, updated_at = now() WHERE i.id = p_id RETURNING * INTO _i;
    RETURN public._due_item_json(_i, _u, _t);
  END IF;
  UPDATE public.due_items i SET status = p_status, done_on = coalesce(p_on, _t), done_by_name = public._actor_name(_u), done_note = nullif(left(btrim(coalesce(p_note, '')), 500), ''), updated_at = now()
   WHERE i.id = p_id RETURNING * INTO _i;
  IF _i.repeat IS NOT NULL THEN
    -- 원래 날짜(31일이면 그달 말일)로 다음 차례. 오래 밀렸으면 오늘 뒤 첫 차례
    _m := date_trunc('month', _i.legal_on)::date;
    LOOP
      _k := _k + 1; _m := (_m + CASE _i.repeat WHEN 'monthly' THEN interval '1 month' ELSE interval '1 year' END)::date;
      _next := least(_m + (coalesce(_i.repeat_day, extract(day FROM _i.legal_on)::int) - 1), (_m + interval '1 month - 1 day')::date);
      EXIT WHEN _next >= _t OR _k > 60;
    END LOOP;
    INSERT INTO public.due_items (title, area, audience, people, legal_on, due_on, notify_days, repeat, repeat_day, shift, url, note, series_id, rolled_from, created_by, created_by_name)
    VALUES (_i.title, _i.area, _i.audience, _i.people, _next, CASE WHEN _i.shift THEN public._loan_business_day(_next) ELSE _next END, _i.notify_days, _i.repeat, _i.repeat_day, _i.shift, _i.url, _i.note,
            coalesce(_i.series_id, _i.id), _i.id, _i.created_by, _i.created_by_name)
    ON CONFLICT DO NOTHING RETURNING due_on, id INTO _next, _made;
  END IF;
  RETURN public._due_item_json(_i, _u, _t) || jsonb_build_object('next_on', CASE WHEN _made IS NOT NULL THEN _next END);
END $$;

-- 미루기. 바로 앞 날짜로 다시 부르면 미룬 것을 되돌린다
CREATE OR REPLACE FUNCTION public.move_due_item(p_id uuid, p_to date, p_why text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _u uuid := auth.uid(); _t date := (now() AT TIME ZONE 'Asia/Seoul')::date; _i public.due_items;
BEGIN
  SELECT * INTO _i FROM public.due_items i WHERE i.id = p_id FOR UPDATE;
  IF NOT FOUND OR NOT public._due_item_seen(_i, _u) THEN RAISE EXCEPTION '이 기한을 찾지 못했거나 볼 권한이 없어요'; END IF;
  IF _i.status <> 'todo' THEN RAISE EXCEPTION '이미 끝낸 기한이에요'; END IF;
  IF p_to = _i.due_on THEN RETURN public._due_item_json(_i, _u, _t); END IF;
  IF p_to::text = _i.moves->-1->>'from' THEN
    UPDATE public.due_items i SET due_on = p_to, moves = i.moves - (-1), updated_at = now() WHERE i.id = p_id RETURNING * INTO _i;
    RETURN public._due_item_json(_i, _u, _t);
  END IF;
  IF _i.rule_key IS NOT NULL AND _i.area IN ('세금', '4대보험') THEN RAISE EXCEPTION '법으로 정한 날이라 미룰 수 없어요. 늦었으면 끝낸 날을 적고 「끝냄」을 눌러 주세요'; END IF;
  IF p_to IS NULL OR p_to <= _i.due_on OR p_to < _t OR p_to > _t + 400 THEN RAISE EXCEPTION '지금 날짜보다 뒤, 오늘 뒤 날짜를 골라 주세요'; END IF;
  UPDATE public.due_items i SET due_on = p_to, updated_at = now(),
         moves = i.moves || jsonb_build_array(jsonb_build_object('from', i.due_on, 'to', p_to, 'by', public._actor_name(_u), 'at', now(), 'why', nullif(left(btrim(coalesce(p_why, '')), 200), '')))
   WHERE i.id = p_id RETURNING * INTO _i;
  RETURN public._due_item_json(_i, _u, _t);
END $$;

-- 잘못 적은 것 지우기 (직접 적은 것만)
CREATE OR REPLACE FUNCTION public.delete_due_item(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _i public.due_items;
BEGIN
  SELECT * INTO _i FROM public.due_items i WHERE i.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF _i.rule_key IS NOT NULL THEN RAISE EXCEPTION '회사 기한은 지우지 않고 「해당 없음」으로 끝내요'; END IF;
  IF auth.uid() IS NULL OR NOT public.is_staff(auth.uid()) OR NOT (_i.created_by = auth.uid() OR public.has_role(auth.uid(), 'admin'::public.app_role)) THEN RAISE EXCEPTION '적은 사람이나 관리자만 지울 수 있어요'; END IF;
  DELETE FROM public.due_items i WHERE i.id = p_id;
END $$;

-- ═════════ 4. 회사 기한 켜고 끄기 (관리자) ═════════
CREATE OR REPLACE FUNCTION public.due_rules_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF NOT public._due_ok(auth.uid(), 'admin') THEN RAISE EXCEPTION '관리자만 할 수 있어요'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('key', r.key, 'title', r.title, 'area', r.area, 'months', r.months, 'day', r.day, 'audience', r.audience, 'law', r.law,
      'source_url', r.source_url, 'checked_on', r.checked_on, 'hint', r.hint, 'on', r.is_active, 'pick_one', r.pick_one, 'notify_days', r.notify_days, 'entity', r.entity_types,
      'starts_on', r.starts_on, 'ends_on', r.ends_on, 'covered', public._due_rule_covered(r.key), 'by', r.changed_by_name,
      'next_on', (SELECT min(i.due_on) FROM public.due_items i WHERE i.rule_key = r.key AND i.status = 'todo' AND i.due_on >= _t)) ORDER BY r.sort, r.key), '[]'::jsonb) FROM public.due_rules r);
END $$;

CREATE OR REPLACE FUNCTION public.set_due_rule(p_key text, p_on boolean, p_audience text DEFAULT NULL, p_notify_days int DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t date := (now() AT TIME ZONE 'Asia/Seoul')::date; _r public.due_rules; _off text[];
BEGIN
  IF NOT public._due_ok(auth.uid(), 'admin') THEN RAISE EXCEPTION '관리자만 할 수 있어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('due_rules'));
  SELECT * INTO _r FROM public.due_rules r WHERE r.key = p_key;
  IF NOT FOUND THEN RAISE EXCEPTION '그 기한을 찾지 못했어요'; END IF;
  IF p_audience IS NOT NULL AND p_audience NOT IN ('admin', 'view_accounting', 'staff') THEN RAISE EXCEPTION '누가 볼지 골라 주세요'; END IF;
  IF p_on AND _r.pick_one IS NOT NULL THEN
    WITH off AS (UPDATE public.due_rules r SET is_active = false, changed_by_name = public._actor_name(auth.uid()), updated_at = now()
                  WHERE r.pick_one = _r.pick_one AND r.key <> p_key AND r.is_active RETURNING r.key)
    SELECT array_agg(o.key) INTO _off FROM off o;
  END IF;
  UPDATE public.due_rules r SET is_active = coalesce(p_on, r.is_active), audience = coalesce(p_audience, r.audience), notify_days = coalesce(p_notify_days, r.notify_days),
         changed_by_name = public._actor_name(auth.uid()), updated_at = now() WHERE r.key = p_key RETURNING * INTO _r;
  -- 아직 손대지 않은 저절로 만든 줄만 다시 만든다. 끝낸 것과 미룬 것은 그대로 둔다
  DELETE FROM public.due_items i WHERE i.rule_key = ANY (coalesce(_off, '{}') || p_key) AND i.status = 'todo' AND i.moves = '[]'::jsonb AND i.due_on >= _t;
  UPDATE public.due_items i SET audience = _r.audience, notify_days = _r.notify_days WHERE i.rule_key = p_key AND i.status = 'todo';
  IF _r.is_active THEN PERFORM public._due_fill(_t, _t + 400, p_key); END IF;
  RETURN public.due_rules_list();
END $$;

-- ═════════ 5. 아침 알림 한 통 ═════════
CREATE OR REPLACE FUNCTION public.set_due_digest(p_on boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION '직원만 할 수 있어요'; END IF;
  INSERT INTO public.due_prefs (user_id, digest) VALUES (auth.uid(), p_on) ON CONFLICT (user_id) DO UPDATE SET digest = excluded.digest, updated_at = now();
  RETURN p_on;
END $$;

-- 0138 것에 「며칠 전부터」와 「안 받음」, 오늘 할 일 수, 알림에 적을 줄을 더했다 (돌려주는 칸이 늘어 새로 만든다)
DROP FUNCTION IF EXISTS public.claim_due_digest(date, text[]);
CREATE FUNCTION public.claim_due_digest(p_today date DEFAULT NULL, p_skip text[] DEFAULT ARRAY['vehicle', 'loan', 'loan_interest'])
RETURNS TABLE (user_id uuid, n int, overdue int, titles text[], today_n int, lines jsonb)
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
  WITH t AS (SELECT coalesce(p_today, (now() AT TIME ZONE 'Asia/Seoul')::date) AS d),
  staged AS (
    SELECT f.*, (f.due_on - t.d) AS days,
           -- 하루 못 돌아도 다음 날 보낸다: 8일보다 앞은 early 한 번, 7~4일 전 d7, 3~2일 전 d3, 전날 d1, 그날 d0, 지나면 7일마다 late0, late1 …
           CASE WHEN f.due_on < t.d THEN 'late' || ((t.d - f.due_on - 1) / 7) WHEN f.due_on = t.d THEN 'd0'
                WHEN f.due_on - t.d = 1 THEN 'd1' WHEN f.due_on - t.d <= 3 THEN 'd3' WHEN f.due_on - t.d <= 7 THEN 'd7' ELSE 'early' END AS stage
      FROM t CROSS JOIN LATERAL public._due_feed_all(t.d, t.d + 60) f
      LEFT JOIN public.due_items i ON f.source = 'item' AND i.id::text = f.source_id
     WHERE NOT f.source = ANY (p_skip) AND f.due_on - t.d <= coalesce(i.notify_days, 7)
  ), who AS (
    SELECT DISTINCT u.user_id FROM public.user_roles u
     WHERE u.role IN ('admin'::public.app_role, 'employee'::public.app_role) AND public.is_staff(u.user_id)
       AND NOT EXISTS (SELECT 1 FROM public.due_prefs q WHERE q.user_id = u.user_id AND NOT q.digest)
  ), claimed AS (
    INSERT INTO public.due_alerts AS a (source, source_id, due_on, stage, user_id)
    SELECT s.source, s.source_id, s.due_on, s.stage, w.user_id FROM staged s CROSS JOIN who w
     WHERE (CASE WHEN s.people IS NULL THEN public._due_ok(w.user_id, s.audience) ELSE w.user_id = ANY (s.people) END)
    ON CONFLICT DO NOTHING RETURNING a.source, a.source_id, a.due_on, a.user_id
  )
  SELECT c.user_id, count(*)::int, (count(*) FILTER (WHERE s.days < 0))::int, (array_agg(s.title ORDER BY s.due_on, s.title))[1:3], (count(*) FILTER (WHERE s.days = 0))::int,
         (jsonb_agg(jsonb_build_object('title', s.title, 'days', s.days) ORDER BY s.due_on, s.title))
    FROM claimed c JOIN staged s USING (source, source_id, due_on) GROUP BY 1
$$;
-- 보낸 결과를 적거나(p_error 없음), 보내다 멈췄으면 지워서 다음 날 다시 보내게 한다
CREATE OR REPLACE FUNCTION public.finish_due_digest(p_user uuid, p_delivered int, p_error text DEFAULT NULL, p_retry boolean DEFAULT false)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n int;
BEGIN
  IF p_retry THEN DELETE FROM public.due_alerts a WHERE a.user_id = p_user AND a.sent_at > now() - interval '1 hour' AND a.delivered = 0;
  ELSE UPDATE public.due_alerts a SET delivered = greatest(coalesce(p_delivered, 0), 0), error = left(p_error, 500) WHERE a.user_id = p_user AND a.sent_at > now() - interval '1 hour' AND a.delivered = 0 AND a.error IS NULL; END IF;
  GET DIAGNOSTICS _n = ROW_COUNT; RETURN _n;
END $$;

-- ═════════ 6. 경영 현황 (대표가 아침에 보는 한 화면) ═════════
-- 숫자는 모두 이미 있는 화면과 같은 규칙으로 센다. 권한이 없는 칸은 null 로 준다 (「0원」과 「못 봄」을 가른다).
-- 공급가·원가표(machine_price_book)와 사람별 월급은 여기서 읽지 않는다.
CREATE OR REPLACE FUNCTION public._mg_sales(p_today date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH t AS (SELECT date_trunc('month', p_today)::date AS m0, extract(day FROM p_today)::int AS dd),
  p AS ( -- 이번 달은 1일~말일, 견주는 달은 같은 날까지 (src/lib/performanceStats.ts periodRanges)
    SELECT 'cur' AS k, t.m0 AS f, (t.m0 + interval '1 month - 1 day')::date AS e FROM t
    UNION ALL SELECT 'prev', (t.m0 - interval '1 month')::date, least((t.m0 - interval '1 month')::date + (t.dd - 1), t.m0 - 1) FROM t
    UNION ALL SELECT 'year', (t.m0 - interval '1 year')::date, least((t.m0 - interval '1 year')::date + (t.dd - 1), (t.m0 - interval '1 year' + interval '1 month - 1 day')::date) FROM t
  ), s AS MATERIALIZED (
    SELECT 'repair' AS k, r.repair_date AS d, CASE WHEN r.stock_repair THEN 0 ELSE coalesce(r.total_cost, 0) END::bigint AS amt FROM public.repairs r, t WHERE r.repair_date BETWEEN t.m0 - 370 AND t.m0 + 31
    UNION ALL SELECT 'part', x.sale_date, coalesce(x.total_amount, 0)::bigint FROM public.part_sales x, t WHERE x.sale_date BETWEEN t.m0 - 370 AND t.m0 + 31
    UNION ALL SELECT 'machine', m.sale_date, coalesce(m.sale_price, 0)::bigint FROM public.machines m, t
               WHERE m.sale_date BETWEEN t.m0 - 370 AND t.m0 + 31 AND (m.mounted_on IS NULL OR m.sale_price > 0) AND coalesce(m.machine_type, '') NOT IN ('타사기계', '타사구매')
  ), kinds(k) AS (VALUES ('machine'), ('repair'), ('part')),
  per AS (SELECT p.k AS pk, p.f, p.e, q.k, count(s.k)::int AS n, coalesce(sum(s.amt), 0)::bigint AS amt FROM p CROSS JOIN kinds q LEFT JOIN s ON s.k = q.k AND s.d BETWEEN p.f AND p.e GROUP BY 1, 2, 3, 4),
  mon AS (SELECT g.m::date AS m, q.k, coalesce(sum(s.amt), 0)::bigint AS amt FROM t CROSS JOIN generate_series(t.m0 - interval '12 months', t.m0, interval '1 month') g(m) CROSS JOIN kinds q
            LEFT JOIN s ON s.k = q.k AND s.d >= g.m AND s.d < g.m + interval '1 month' GROUP BY 1, 2)
  SELECT (SELECT jsonb_object_agg(a.pk, a.j) FROM (SELECT per.pk, jsonb_build_object('from', per.f, 'to', per.e) || jsonb_object_agg(per.k, jsonb_build_object('n', per.n, 'amt', per.amt)) AS j FROM per GROUP BY per.pk, per.f, per.e) a)
    || jsonb_build_object(
      'months', (SELECT jsonb_agg(b.j ORDER BY b.m) FROM (SELECT mon.m, jsonb_build_object('ym', to_char(mon.m, 'YYYY-MM')) || jsonb_object_agg(mon.k, mon.amt) AS j FROM mon GROUP BY mon.m) b),
      -- 처음 적은 날보다 앞과는 견주지 않는다 (기록이 없는 것이지 0원이 아니다)
      'since', jsonb_build_object('repair', (SELECT min(r.repair_date) FROM public.repairs r), 'part', (SELECT min(x.sale_date) FROM public.part_sales x), 'machine', (SELECT min(m.sale_date) FROM public.machines m)),
      -- 「거래 입력」으로 적은 매출은 실적 현황에 안 들어가므로 따로 알려 준다
      'slip', (SELECT jsonb_build_object('n', count(DISTINCT l.origin_id), 'amt', coalesce(sum(l.total_amount), 0)::bigint) FROM public.ledger_entries l, p
                WHERE p.k = 'cur' AND l.book = 'app' AND l.origin_type = 'slip' AND l.kind = 'sale' AND l.entry_date BETWEEN p.f AND p.e AND l.item_name NOT LIKE '환불 지급%'))
$$;

-- 앞으로 60일 들어오고 나갈 돈: 적혀 있는 약속·기한만 (예상). 기한 지난 나갈 돈은 오늘 나가는 것으로 본다
CREATE OR REPLACE FUNCTION public._mg_flow(p_today date, p_until date, p_in boolean, p_vendor boolean, p_yanmar boolean, p_loan boolean)
RETURNS TABLE (kind text, title text, on_day date, amount bigint, url text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
DECLARE l record; _d date;
BEGIN
  IF p_in THEN RETURN QUERY SELECT 'promise'::text, c.name, v.promised_on, (v.amount - v.received)::bigint, '/receivables?tab=promise'::text
    FROM public._promise_views(p_today) v JOIN public.customers c ON c.id = v.customer_id WHERE v.received < v.amount AND v.promised_on BETWEEN p_today AND p_until; END IF;
  IF p_vendor THEN RETURN QUERY SELECT 'vendor'::text, x.vendor_name, x.due_date, -x.remaining, '/purchases?purchase=' || x.id
    FROM public._purchase_open_dues() x WHERE NOT x.is_yanmar AND x.due_date <= p_until; END IF;
  IF p_yanmar THEN
    RETURN QUERY SELECT 'bill'::text, '얀마 어음 · ' || b.branch, b.due_on, -b.remaining, '/purchases?tab=settle'::text FROM public._yanmar_open_bills() b WHERE b.due_on <= p_until;
    RETURN QUERY SELECT 'settle'::text, format('얀마 정산서 현금 · %s %s월분', x.branch, extract(month FROM x.settle_month)), x.due_on, -x.amount, '/purchases?tab=settle'::text
      FROM public._yanmar_cash_dues() x WHERE x.amount > 0 AND x.due_on BETWEEN p_today AND p_until;
  END IF;
  IF p_loan THEN
    FOR l IN SELECT n.*, coalesce(nullif(btrim(n.nickname), ''), n.lender || ' ' || n.loan_kind) AS nm, r.applied_rate AS rate FROM public.loans n
              LEFT JOIN LATERAL (SELECT e.applied_rate FROM public.loan_events e WHERE e.loan_id = n.id AND e.kind = '금리변경' AND e.applied_rate IS NOT NULL
                                  ORDER BY (e.event_date <= p_today) DESC, CASE WHEN e.event_date <= p_today THEN e.event_date END DESC, e.event_date, e.created_at DESC LIMIT 1) r ON true
              WHERE n.status = 'active' LOOP
      _d := public.loan_next_interest(l.interest_day, l.interest_cycle_months, l.start_date, p_today);
      WHILE _d IS NOT NULL AND _d <= p_until AND _d < l.maturity_date AND l.rate IS NOT NULL LOOP
        kind := 'interest'; title := '대출 이자 · ' || l.nm; on_day := _d; amount := -round(l.balance * l.rate / 100 / 12 * coalesce(nullif(l.interest_cycle_months, 0), 1)); url := '/bank?tab=loan&loan=' || l.id;
        RETURN NEXT;
        _d := public.loan_next_interest(l.interest_day, l.interest_cycle_months, l.start_date, _d + 1);
      END LOOP;
      -- 만기 원금은 대개 연장하므로 흐름에 넣지 않고 따로 보인다 (화면이 가른다)
      IF l.maturity_date <= p_until THEN kind := 'maturity'; title := '대출 만기 · ' || l.nm; on_day := l.maturity_date; amount := -l.balance; url := '/bank?tab=loan&loan=' || l.id; RETURN NEXT; END IF;
    END LOOP;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public._is_yanmar_hq(p text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT regexp_replace(regexp_replace(lower(coalesce(p, '')), '\(주\)|㈜|주식회사|\(유\)|유한회사', '', 'g'), '[^a-z0-9가-힣]', '', 'g') ~ '^(한국)?(얀마|yanmar)(농기)?(코리아|한국|korea)?(부품|제품|본사)*$'
$$;

CREATE OR REPLACE FUNCTION public.management_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _u uuid := auth.uid(); _t date := (now() AT TIME ZONE 'Asia/Seoul')::date; _m0 date := date_trunc('month', _t)::date; _m1 date := (_m0 + interval '1 month - 1 day')::date;
  _admin boolean := public.has_role(auth.uid(), 'admin'::public.app_role); _sw date := public.ledger_switch_date(); _r jsonb; _x jsonb; _n int;
  _stats boolean; _recv boolean; _purch boolean; _acc boolean; _bank boolean; _exp boolean; _cost boolean; _op boolean; _visit boolean;
BEGIN
  IF NOT public._due_ok(_u, 'view_management') THEN RAISE EXCEPTION '경영 현황을 볼 권한이 없어요'; END IF;
  _stats := public._due_ok(_u, 'view_stats'); _recv := public._due_ok(_u, 'view_receivables'); _purch := public._due_ok(_u, 'view_purchases') OR public._due_ok(_u, 'manage_purchases');
  _acc := public._can_view_accounting(); _bank := public._can_view_bank(); _exp := public._due_ok(_u, 'view_expenses'); _cost := public.can_view_sale_costs();
  _op := public._due_ok(_u, 'view_operations'); _visit := public._due_ok(_u, 'view_onsite') OR public._due_ok(_u, 'manage_onsite');
  _r := jsonb_build_object('today', _t, 'admin', _admin, 'switch_date', _sw, 'sales', CASE WHEN _stats THEN public._mg_sales(_t) END);

  -- 받을 돈: 미수금 관리와 같은 셈
  IF _recv THEN
    WITH o AS MATERIALIZED (SELECT f.customer_id, f.due_date, (f.amount - coalesce(f.paid_amount, 0))::bigint AS left_amt FROM public.finance_records f WHERE f.record_type = 'receivable' AND NOT coalesce(f.is_paid, false) AND f.amount > coalesce(f.paid_amount, 0)),
    a AS MATERIALIZED (SELECT o.customer_id, sum(o.left_amt)::bigint AS amt FROM o WHERE o.customer_id IS NOT NULL GROUP BY 1),
    old AS MATERIALIZED (SELECT a.customer_id, a.amt, c.name, z.d FROM a JOIN public.customers c ON c.id = a.customer_id CROSS JOIN LATERAL (
        SELECT max(l.entry_date) AS d FROM public.ledger_entries l WHERE l.customer_id = a.customer_id AND l.kind IN ('sale', 'payment') AND ((l.book = 'new' AND l.entry_date < _sw) OR l.book = 'app')) z
       WHERE z.d IS NULL OR z.d < _t - 180),
    pv AS MATERIALIZED (SELECT v.*, c.name FROM public._promise_views(_t) v JOIN public.customers c ON c.id = v.customer_id),
    late AS MATERIALIZED (SELECT * FROM pv WHERE pv.state IN ('missed', 'partial', 'unknown'))
    SELECT jsonb_build_object('total', (SELECT coalesce(sum(o.left_amt), 0)::bigint FROM o), 'n', (SELECT count(*) FROM o),
      'overdue', (SELECT coalesce(sum(o.left_amt), 0)::bigint FROM o WHERE o.due_date < _t), 'overdue_n', (SELECT count(*) FROM o WHERE o.due_date < _t),
      'month_in', (SELECT coalesce(sum(p.amount), 0)::bigint FROM public.finance_payments p WHERE p.paid_date BETWEEN _m0 AND _m1 AND NOT p.is_discount),
      'old', jsonb_build_object('n', (SELECT count(*) FROM old), 'amt', (SELECT coalesce(sum(old.amt), 0)::bigint FROM old),
        'top', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.customer_id, 'name', q.name, 'amt', q.amt, 'last', q.d) ORDER BY q.amt DESC), '[]'::jsonb) FROM (SELECT * FROM old ORDER BY old.amt DESC LIMIT 5) q)),
      'promise', jsonb_build_object('n', (SELECT count(*) FROM pv WHERE pv.promised_on BETWEEN _m0 AND _m1), 'promised', (SELECT coalesce(sum(pv.amount), 0)::bigint FROM pv WHERE pv.promised_on BETWEEN _m0 AND _m1),
        'received', (SELECT coalesce(sum(least(pv.received, pv.amount)), 0)::bigint FROM pv WHERE pv.promised_on BETWEEN _m0 AND _m1),
        'late_n', (SELECT count(*) FROM late), 'unknown_n', (SELECT count(*) FROM late WHERE late.state = 'unknown'), 'late_amt', (SELECT coalesce(sum(late.amount - late.received), 0)::bigint FROM late),
        'late', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.customer_id, 'name', q.name, 'on', q.promised_on, 'amt', q.amount - q.received) ORDER BY q.promised_on), '[]'::jsonb) FROM (SELECT * FROM late ORDER BY late.promised_on LIMIT 5) q)),
      'deposits', (SELECT count(*) FROM public.bank_deposits d WHERE d.status = 'pending')) INTO _x;
    _r := _r || jsonb_build_object('receivable', _x);
  END IF;

  -- 줄 돈: 거래처(얀마 본사 빼고) · 얀마 어음과 정산서 · 카드
  IF _purch THEN
    WITH b AS MATERIALIZED (SELECT v.id, v.name, x.balance FROM public.vendor_balances() x JOIN public.vendors v ON v.id = x.vendor_id WHERE x.balance > 0 AND NOT public._is_yanmar_hq(v.name)),
    d AS MATERIALIZED (SELECT * FROM public._purchase_open_dues() q WHERE NOT q.is_yanmar)
    SELECT jsonb_build_object('total', (SELECT coalesce(sum(b.balance), 0)::bigint FROM b), 'n', (SELECT count(*) FROM b),
      -- 매입 관리 「미지급」에는 얀마 본사도 들어 있다. 여기서는 어음·정산서로 세므로 얼마인지 알려만 준다
      'hq', (SELECT coalesce(sum(x.balance), 0)::bigint FROM public.vendor_balances() x JOIN public.vendors v ON v.id = x.vendor_id WHERE x.balance > 0 AND public._is_yanmar_hq(v.name)),
      'late', (SELECT coalesce(sum(d.remaining), 0)::bigint FROM d WHERE d.due_date < _t), 'late_n', (SELECT count(*) FROM d WHERE d.due_date < _t),
      'nodate', (SELECT coalesce(sum(d.remaining), 0)::bigint FROM d WHERE d.due_date IS NULL), 'nodate_n', (SELECT count(*) FROM d WHERE d.due_date IS NULL),
      'top', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'amt', q.balance) ORDER BY q.balance DESC), '[]'::jsonb) FROM (SELECT * FROM b ORDER BY b.balance DESC LIMIT 5) q)) INTO _x;
    _r := _r || jsonb_build_object('payable', _x);
  END IF;
  IF _acc THEN
    _r := _r || jsonb_build_object('yanmar', jsonb_build_object(
      'bills', (SELECT coalesce(sum(b.remaining), 0)::bigint FROM public._yanmar_open_bills() b), 'bills_n', (SELECT count(*) FROM public._yanmar_open_bills()),
      'bills_late', (SELECT count(*) FROM public._yanmar_open_bills() b WHERE b.due_on < _t),
      'cash', (SELECT coalesce(jsonb_agg(jsonb_build_object('branch', x.branch, 'month', x.settle_month, 'on', x.due_on, 'amt', x.amount) ORDER BY x.due_on), '[]'::jsonb) FROM public._yanmar_cash_dues() x WHERE x.due_on >= _t AND x.amount > 0)));
  END IF;
  IF _exp THEN
    _r := _r || jsonb_build_object('cards', (SELECT jsonb_build_object('cur', coalesce(sum(e.amount) FILTER (WHERE e.expense_date >= _m0), 0)::bigint, 'prev', coalesce(sum(e.amount) FILTER (WHERE e.expense_date < _m0), 0)::bigint)
      FROM public.expenses e WHERE e.payment_method = '카드' AND e.expense_date BETWEEN (_m0 - interval '1 month')::date AND _m1));
  END IF;

  -- 통장과 대출
  IF _bank THEN
    SELECT jsonb_build_object('balance', coalesce(sum(b.balance), 0)::bigint, 'n', count(*), 'last_at', max(b.last_tx_at), 'gaps', count(*) FILTER (WHERE b.diff <> 0),
      'out_n', coalesce(sum(b.pending_out_count), 0)::int, 'out_amt', coalesce(sum(b.pending_out_amount), 0)::bigint, 'in_n', coalesce(sum(b.pending_in_count), 0)::int,
      'accounts', coalesce(jsonb_agg(jsonb_build_object('name', b.nickname, 'company', b.company_name, 'balance', b.balance, 'last_at', b.last_tx_at) ORDER BY b.balance DESC), '[]'::jsonb)) INTO _x
      FROM public.bank_account_balances(_t) b WHERE b.is_active;
    _r := _r || jsonb_build_object('bank', _x, 'loans', (SELECT jsonb_build_object('n', count(*), 'balance', coalesce(sum(l.balance), 0)::bigint, 'next', min(l.maturity_date)) FROM public.loans l WHERE l.status = 'active'));
  END IF;
  _r := _r || jsonb_build_object('flow', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', f.kind, 'title', f.title, 'on', f.on_day, 'amt', f.amount, 'url', f.url) ORDER BY f.on_day, f.kind, f.title), '[]'::jsonb)
    FROM public._mg_flow(_t, _t + 60, _recv, _purch, _acc, _bank) f));

  -- 재고: 기계는 「손익·매출 › 재고 원가」, 부품은 「재고 수불부」 기말과 같은 셈
  _r := _r || jsonb_build_object('stock', jsonb_build_object(
    'machines', CASE WHEN _cost THEN (SELECT jsonb_build_object('n', count(*), 'amt', coalesce(sum(coalesce(m.purchase_cost, m.purchase_hint, 0) + m.parts_cost + m.labor_cost + m.transport_cost + m.other_cost + m.repair_parts + m.repair_labor), 0)::bigint,
        'missing', count(*) FILTER (WHERE m.purchase_cost IS NULL AND m.purchase_hint IS NULL), 'old', count(*) FILTER (WHERE m.entry_date < _t - 365)) FROM public.machine_stock_costs() m) END,
    'parts', CASE WHEN _acc THEN (SELECT jsonb_build_object('n', count(*) FILTER (WHERE i.close_qty > 0), 'amt', coalesce(sum(i.close_amt), 0)::bigint, 'missing', count(*) FILTER (WHERE i.close_qty > 0 AND coalesce(i.avg_cost, 0) = 0)) FROM public.inventory_ledger(_t, _t) i) END));

  -- 일: 단계 이름은 화면이 작업현황판과 같은 규칙으로 정한다 (글자와 날짜를 그대로 준다)
  IF _op THEN
    _r := _r || jsonb_build_object('board', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'branch', o.branch, 'label', o.status_label, 'in', o.entry_date, 'start', o.repair_start_date, 'done', o.repair_done_date, 'out', o.dispatch_date,
      'name', o.customer_name, 'machine', concat_ws(' ', nullif(btrim(o.machine), ''), nullif(btrim(o.model), '')), 'tech', o.technician, 'at', (o.updated_at AT TIME ZONE 'Asia/Seoul')::date)), '[]'::jsonb)
      FROM public.operation_rows o WHERE o.source_tab = 'active' AND NOT coalesce(o.is_completed, false)));
  END IF;
  IF _visit THEN
    _r := _r || jsonb_build_object('visits', jsonb_build_object(
      'open', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.customer_name, 'status', v.status, 'on', v.scheduled_on, 'tech', v.technician)), '[]'::jsonb) FROM public.onsite_visits v WHERE v.status IS DISTINCT FROM '완료'),
      'need', (SELECT count(*) FROM public.onsite_visits v WHERE v.status = '완료' AND v.repair_id IS NULL AND btrim(coalesce(v.no_repair_reason, '')) = '')));
  END IF;
  IF _stats THEN
    -- 이번 달 사람마다 끝낸 일 (실적 현황 techStats: 수리 + 방문수리, 수리로 이은 방문은 한 번만)
    WITH r AS MATERIALIZED (SELECT q.id, q.technician FROM public.repairs q WHERE q.repair_date BETWEEN _m0 AND _m1)
    SELECT jsonb_agg(jsonb_build_object('tech', z.technician, 'n', z.n)) INTO _x FROM (SELECT y.technician, count(*) AS n FROM (
      SELECT r.technician FROM r UNION ALL
      SELECT v.technician FROM public.onsite_visits v WHERE v.status = '완료' AND coalesce(v.completed_on, v.scheduled_on, (v.updated_at AT TIME ZONE 'Asia/Seoul')::date) BETWEEN _m0 AND _m1
         AND (v.repair_id IS NULL OR v.repair_id NOT IN (SELECT r.id FROM r))) y GROUP BY y.technician) z;
    _r := _r || jsonb_build_object('done_by', coalesce(_x, '[]'::jsonb));
  END IF;
  _r := _r || jsonb_build_object('off_today', (SELECT coalesce(jsonb_agg(e.name ORDER BY e.name), '[]'::jsonb) FROM (SELECT DISTINCT e.name FROM public.leave_requests l JOIN public.employees e ON e.id = l.employee_id
    WHERE l.status = '승인' AND _t BETWEEN l.start_date AND l.end_date AND NOT public.kr_is_holiday(_t)) e));

  -- 막힌 것: 월마감 화면이 세는 것과 같은 함수
  IF _acc THEN
    _x := NULL;
    IF _t - 1 >= greatest(_sw, _t - 400) AND _t - 1 > coalesce(public.accounting_closed_through(), _sw - 1) THEN
      BEGIN _x := public.accounting_close_preview(_t - 1) -> 'checks'; EXCEPTION WHEN raise_exception THEN _x := NULL; END;
    END IF;
    _r := _r || jsonb_build_object('close', jsonb_build_object('switch_date', _sw, 'closed_through', public.accounting_closed_through(), 'checks', _x));
  END IF;

  -- 월급: 이름 없는 합계만, 관리자에게만, 5명이 넘는 달만 (급여 꾸러미가 있을 때)
  IF _admin AND to_regprocedure('public.payroll_totals(date, date)') IS NOT NULL THEN
    BEGIN
      EXECUTE 'SELECT jsonb_build_object(''month'', z.m, ''people'', z.h, ''amt'', z.a) FROM (SELECT pay_month AS m, sum(headcount)::int AS h, sum(gross + co_insurance)::bigint AS a FROM public.payroll_totals($1, $2) GROUP BY 1 ORDER BY 1 DESC LIMIT 1) z WHERE z.h >= 5'
        INTO _x USING (_m0 - interval '2 months')::date, _m1;
      _r := _r || jsonb_build_object('payroll', _x);
    EXCEPTION WHEN OTHERS THEN NULL; END;
  END IF;

  SELECT jsonb_build_object('late', count(*) FILTER (WHERE d.days < 0), 'today', count(*) FILTER (WHERE d.days = 0), 'week', count(*) FILTER (WHERE d.days BETWEEN 1 AND 7),
    'items', coalesce((jsonb_agg(jsonb_build_object('title', d.title, 'area', d.area, 'on', d.due_on, 'days', d.days, 'url', d.url) ORDER BY d.due_on, d.title) FILTER (WHERE d.rn <= 5)), '[]'::jsonb)) INTO _x
    FROM (SELECT f.*, row_number() OVER (ORDER BY f.due_on, f.title) AS rn FROM public.due_feed(7) f) d;
  RETURN _r || jsonb_build_object('due', _x);
END $$;

-- ═════════ 7. 누가 부를 수 있나 ═════════
REVOKE ALL ON FUNCTION public._due_fill(date, date, text), public._due_rule_covered(text), public._due_feed_item(date, date), public._promise_views(date), public._due_feed_promise(date, date), public._yanmar_cash_dues(),
  public._due_feed_settle(date, date), public._due_feed_receivable(date, date), public._due_names(uuid[]), public._due_item_seen(public.due_items, uuid), public._due_item_json(public.due_items, uuid, date),
  public._mg_sales(date), public._mg_flow(date, date, boolean, boolean, boolean, boolean), public._is_yanmar_hq(text),
  public.due_items_fill(date, date), public.due_list(int, boolean), public.save_due_item(jsonb), public.set_due_status(uuid, text, text, date), public.move_due_item(uuid, date, text), public.delete_due_item(uuid),
  public.due_rules_list(), public.set_due_rule(text, boolean, text, int), public.set_due_digest(boolean), public.claim_due_digest(date, text[]), public.finish_due_digest(uuid, int, text, boolean),
  public.management_overview() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.due_items_fill(date, date), public.due_list(int, boolean), public.save_due_item(jsonb), public.set_due_status(uuid, text, text, date), public.move_due_item(uuid, date, text),
  public.delete_due_item(uuid), public.due_rules_list(), public.set_due_rule(text, boolean, text, int), public.set_due_digest(boolean), public.management_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.due_items_fill(date, date), public.claim_due_digest(date, text[]), public.finish_due_digest(uuid, int, text, boolean) TO service_role;

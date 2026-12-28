-- 급여 조건과 요율: 사람마다 날짜가 붙은 조건 한 줄, 항목표, 날짜가 붙은 요율표(출처와 함께), 회사별 급여 설정, 받을 계좌(암호화).
-- 표는 누구에게도 바로 열지 않는다. 볼 사람 명단(payroll_viewers, 0145)에 있는 사람만 아래 함수로 읽고 쓴다.
-- 돈이 든 표라 변경 기록(audit_row)·휴지통(trash_capture)을 붙이지 않는다. 남길 것은 payroll_log 에만.

ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL;   -- 소속 사업자

-- ═════════ 항목표 ═════════
CREATE TABLE IF NOT EXISTS public.pay_items (
  code text PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9_]{1,30}$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 30),
  side text NOT NULL CHECK (side IN ('지급', '공제', '회사부담')),
  how text NOT NULL CHECK (how IN ('매달', '자동', '그때')),   -- 매달 = 조건에 적는 금액, 자동 = 전산이 셈, 그때 = 그 달에만 넣음
  ordinary boolean NOT NULL DEFAULT false,      -- 통상임금(연장수당의 밑값)에 넣는지
  min_wage boolean NOT NULL DEFAULT false,      -- 최저임금 비교에 넣는지
  tax_free text CHECK (tax_free IN ('비과세_식대', '비과세_자가운전', '비과세_보육')),
  unchecked boolean NOT NULL DEFAULT false,     -- 노무사에게 아직 안 물어본 항목
  hint text CHECK (char_length(hint) <= 200),
  sort int NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.pay_items (code, name, side, how, ordinary, min_wage, tax_free, unchecked, hint, sort) VALUES
  ('base', '기본급', '지급', '자동', true, true, NULL, false, NULL, 10),
  ('meal', '식대', '지급', '매달', true, true, '비과세_식대', true, '달마다 똑같이 돈으로 주면 대개 통상임금에 들어가요. 회사가 밥을 주면 비과세가 안 돼요.', 20),
  ('car', '자가운전보조금', '지급', '매달', false, false, '비과세_자가운전', true, '본인 차를 업무에 쓰고 출장비를 따로 안 받을 때만 비과세예요.', 21),
  ('childcare', '보육수당', '지급', '매달', false, false, '비과세_보육', true, '6세 이하 자녀 수만큼 비과세예요.', 22),
  ('duty', '직책수당', '지급', '매달', true, true, NULL, false, NULL, 23),
  ('skill', '기술수당', '지급', '매달', true, true, NULL, false, NULL, 24),
  ('allowance', '그 밖의 수당(매달)', '지급', '매달', true, true, NULL, true, '달마다 정해 두고 주는 수당이에요.', 25),
  ('fixed_ot', '고정연장수당', '지급', '자동', false, false, NULL, false, '실제 연장이 더 많으면 차액 줄이 따로 생겨요.', 30),
  ('ot', '연장근로수당', '지급', '자동', false, false, NULL, false, NULL, 31),
  ('ot_gap', '고정연장보다 더 일한 차액', '지급', '자동', false, false, NULL, false, NULL, 32),
  ('extra', '더 일한 시간(가산 없음)', '지급', '자동', false, false, NULL, false, '반차를 쓴 날 정해진 시간 밖에서 일했지만 하루 8시간은 안 넘은 시간이에요.', 33),
  ('night', '야간근로수당', '지급', '자동', false, false, NULL, false, NULL, 34),
  ('hol', '휴일근로수당(8시간까지)', '지급', '자동', false, false, NULL, false, NULL, 35),
  ('hol_over', '휴일근로수당(8시간 넘음)', '지급', '자동', false, false, NULL, false, NULL, 36),
  ('ot_old', '연장수당(시간당 정한 금액)', '지급', '자동', false, false, NULL, false, '예전 방식: 주 40시간 넘은 시간 × 직원마다 정한 시급.', 37),
  ('absent', '결근·무급 시간', '지급', '자동', false, false, NULL, false, '일하지 않은 시간만큼만 빼요. 벌로 더 빼면 안 돼요.', 40),
  ('leave_pay', '연차수당', '지급', '그때', false, false, NULL, false, '못 쓴 연차를 돈으로 줄 때 날수를 넣어요.', 50),
  ('bonus', '상여금', '지급', '그때', false, false, NULL, true, '달마다·명절마다 정해 두고 주면 통상임금에 들어갈 수 있어요.', 51),
  ('other_pay', '그 밖의 지급', '지급', '그때', false, false, NULL, false, NULL, 52),
  ('np', '국민연금', '공제', '자동', false, false, NULL, false, NULL, 60),
  ('hi', '건강보험', '공제', '자동', false, false, NULL, false, NULL, 61),
  ('ltc', '장기요양보험', '공제', '자동', false, false, NULL, false, NULL, 62),
  ('ei', '고용보험', '공제', '자동', false, false, NULL, false, NULL, 63),
  ('itax', '소득세', '공제', '자동', false, false, NULL, false, '세무사가 준 금액을 넣어요. 전산이 세액표로 셈하지 않아요.', 64),
  ('ltax', '지방소득세', '공제', '자동', false, false, NULL, false, '소득세의 10%예요.', 65),
  ('other_ded', '그 밖의 공제', '공제', '그때', false, false, NULL, false, '법에 정한 것이나 본인이 동의한 것만 뺄 수 있어요.', 70),
  ('np_co', '국민연금(회사)', '회사부담', '자동', false, false, NULL, false, NULL, 80),
  ('hi_co', '건강보험(회사)', '회사부담', '자동', false, false, NULL, false, NULL, 81),
  ('ltc_co', '장기요양보험(회사)', '회사부담', '자동', false, false, NULL, false, NULL, 82),
  ('ei_co', '고용보험(회사)', '회사부담', '자동', false, false, NULL, false, NULL, 83),
  ('wc_co', '산재보험(회사)', '회사부담', '자동', false, false, NULL, false, NULL, 84)
ON CONFLICT (code) DO NOTHING;

-- ═════════ 요율표 (출처가 확인된 것만 넣는다) ═════════
CREATE TABLE IF NOT EXISTS public.payroll_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('최저시급', '국민연금', '건강보험', '장기요양', '고용_실업', '고용_안정', '산재', '비과세_식대', '비과세_자가운전', '비과세_보육')),
  company_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,   -- 산재처럼 사업장마다 다른 것만
  starts_on date NOT NULL,
  emp_rate numeric(9, 7) CHECK (emp_rate BETWEEN 0 AND 1), co_rate numeric(9, 7) CHECK (co_rate BETWEEN 0 AND 1),
  base_min bigint, base_max bigint,             -- 국민연금 기준소득월액 하한·상한
  fee_min bigint, fee_max bigint,               -- 건강보험료 한 달 하한·상한 (회사 몫까지 더한 금액)
  amount bigint CHECK (amount > 0),
  valid_to date,                                -- 이 날 뒤에는 새 값이 나온다고 정해진 것
  status text NOT NULL DEFAULT '확정' CHECK (status IN ('확정', '예정', '안 바뀜')),
  source_url text CHECK (char_length(source_url) <= 400), checked_on date, note text CHECK (char_length(note) <= 300),
  updated_by_name text, updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(emp_rate, co_rate, amount) > 0), CHECK (kind <> '산재' OR company_id IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS payroll_rates_one ON public.payroll_rates (kind, starts_on, coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid));
INSERT INTO public.payroll_rates (kind, starts_on, emp_rate, co_rate, base_min, base_max, fee_min, fee_max, amount, valid_to, status, source_url, checked_on, note) VALUES
  ('최저시급', '2026-01-01', NULL, NULL, NULL, NULL, NULL, NULL, 10320, NULL, '확정', 'https://moel.go.kr/news/enews/report/enewsView.do?news_seq=19744', '2026-12-28', NULL),
  ('최저시급', '2027-01-01', NULL, NULL, NULL, NULL, NULL, NULL, 10700, NULL, '확정', 'https://moel.go.kr/news/enews/report/enewsView.do?news_seq=19744', '2026-12-28', '고용노동부 고시 2026-08-05'),
  ('국민연금', '2026-07-01', 0.0475, 0.0475, 410000, 6590000, NULL, NULL, NULL, NULL, '확정', 'https://www.nps.or.kr/pnsinfo/ntpsklg/getOHAF0038M0.do', '2026-12-28', NULL),
  ('국민연금', '2027-01-01', 0.05, 0.05, 410000, 6590000, NULL, NULL, NULL, '2027-06-30', '확정', 'https://www.nps.or.kr/pnsinfo/ntpsklg/getOHAF0038M0.do', '2026-12-28', '2027년 7월에 하한·상한이 다시 바뀌어요. 그때 새 줄을 넣어 주세요.'),
  ('건강보험', '2026-01-01', 0.03595, 0.03595, NULL, NULL, 20160, 9183480, NULL, NULL, '확정', 'https://www.nhis.or.kr/lm/lmxsrv/law/lawFullContent.do?SEQ=39', '2026-12-28', NULL),
  ('건강보험', '2027-01-01', 0.03595, 0.03595, NULL, NULL, NULL, NULL, NULL, NULL, '확정', 'https://www.fnnews.com/news/202609081816350463', '2026-12-28', '요율은 그대로예요. 2027년 하한·상한 금액은 아직 확인하지 못해 비워 뒀어요.'),
  ('장기요양', '2026-01-01', 0.1314, 0.1314, NULL, NULL, NULL, NULL, NULL, NULL, '확정', 'https://eiec.kdi.re.kr/policy/materialView.do?num=288866', '2026-12-28', '건강보험료에 곱하는 비율이에요.'),
  ('장기요양', '2027-01-01', 0.139, 0.139, NULL, NULL, NULL, NULL, NULL, NULL, '확정', 'https://eiec.kdi.re.kr/policy/materialView.do?num=288866', '2026-12-28', '건강보험료에 곱하는 비율이에요. 2026-12-22 의결'),
  ('고용_실업', '2026-01-01', 0.009, 0.009, NULL, NULL, NULL, NULL, NULL, NULL, '확정', 'https://tilnote.io/pages/6b2c45f07f628ca6a130591e', '2026-12-28', NULL),
  ('고용_실업', '2027-01-01', 0.01, 0.01, NULL, NULL, NULL, NULL, NULL, NULL, '예정', 'https://www.etnews.com/20260901000131', '2026-12-28', '올린다는 안만 확인했어요. 근로복지공단·고용노동부 발표를 보고 「확정」 또는 「안 바뀌었어요」를 눌러 주세요.'),
  ('고용_안정', '2026-01-01', NULL, 0.0025, NULL, NULL, NULL, NULL, NULL, NULL, '확정', 'https://tilnote.io/pages/6b2c45f07f628ca6a130591e', '2026-12-28', '150명 미만 회사. 회사만 내요.'),
  ('비과세_식대', '2026-01-01', NULL, NULL, NULL, NULL, NULL, NULL, 200000, NULL, '확정', 'https://www.watax.kr/year-end/year-end-non-taxable-income', '2026-12-28', '한 달 한도'),
  ('비과세_자가운전', '2026-01-01', NULL, NULL, NULL, NULL, NULL, NULL, 200000, NULL, '확정', 'https://www.watax.kr/year-end/year-end-non-taxable-income', '2026-12-28', '한 달 한도'),
  ('비과세_보육', '2026-01-01', NULL, NULL, NULL, NULL, NULL, NULL, 200000, NULL, '확정', 'https://viva100.com/article/20251231500323', '2026-12-28', '6세 이하 자녀 1명마다 한 달 한도')
ON CONFLICT DO NOTHING;

-- ═════════ 회사별 급여 설정 ═════════
CREATE TABLE IF NOT EXISTS public.payroll_company_settings (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  first_month text NOT NULL CHECK (first_month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),     -- 전산 급여를 시작하는 달
  pay_day smallint NOT NULL CHECK (pay_day BETWEEN 1 AND 31),                          -- 31 = 말일
  pay_month_offset smallint NOT NULL DEFAULT 1 CHECK (pay_month_offset IN (0, 1)),     -- 0 = 일한 달에 줌, 1 = 다음 달에 줌
  holiday_shift text NOT NULL DEFAULT '앞' CHECK (holiday_shift IN ('앞', '뒤')),        -- 월급날이 쉬는 날이면
  withholding_cycle text NOT NULL DEFAULT '매월' CHECK (withholding_cycle IN ('매월', '반기')),
  filer text NOT NULL DEFAULT '세무사' CHECK (filer IN ('세무사', '직접')),
  ot_basis text NOT NULL DEFAULT '법' CHECK (ot_basis IN ('법', '지금 방식', '큰 쪽')),     -- 수당을 무엇으로 줄지
  account_note text CHECK (char_length(account_note) <= 200),
  updated_by_name text, updated_at timestamptz NOT NULL DEFAULT now()
);

-- ═════════ 사람마다 급여 조건 (바뀔 때마다 새 줄) ═════════
CREATE TABLE IF NOT EXISTS public.employee_pay_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  starts_on date NOT NULL,
  kind text NOT NULL DEFAULT '정규' CHECK (kind IN ('정규', '기간제', '단시간', '일용', '임원')),
  job text NOT NULL CHECK (char_length(btrim(job)) BETWEEN 1 AND 60),
  base_pay bigint NOT NULL CHECK (base_pay BETWEEN 0 AND 1000000000),
  monthly_hours numeric(6, 2) NOT NULL DEFAULT 209 CHECK (monthly_hours > 0 AND monthly_hours <= 260),
  overtime boolean NOT NULL DEFAULT true,       -- 연장·야간·휴일 수당을 셈할지 (대표·임원은 끔)
  fixed_ot_hours numeric(5, 1) NOT NULL DEFAULT 0 CHECK (fixed_ot_hours BETWEEN 0 AND 60),
  fixed_ot_pay bigint NOT NULL DEFAULT 0 CHECK (fixed_ot_pay >= 0),
  old_hourly int NOT NULL DEFAULT 0 CHECK (old_hourly >= 0),   -- 예전 방식의 연장 시급 (나란히 보기)
  items jsonb NOT NULL DEFAULT '[]'::jsonb,     -- 매달 주는 수당 [{code, amount}]
  dependents smallint NOT NULL DEFAULT 1 CHECK (dependents BETWEEN 1 AND 20),   -- 본인 포함
  children_8_20 smallint NOT NULL DEFAULT 0 CHECK (children_8_20 BETWEEN 0 AND 20),
  children_u6 smallint NOT NULL DEFAULT 0 CHECK (children_u6 BETWEEN 0 AND 20),
  np_on boolean NOT NULL DEFAULT true, np_base bigint CHECK (np_base > 0),      -- 공단에 신고한 기준소득월액
  hi_on boolean NOT NULL DEFAULT true, hi_base bigint CHECK (hi_base > 0),      -- 공단에 신고한 보수월액
  ei_on boolean NOT NULL DEFAULT true, wc_on boolean NOT NULL DEFAULT true,
  min_wage_note text CHECK (char_length(min_wage_note) <= 200),   -- 최저임금보다 적어도 되는 까닭 (수습 등, 노무사 확인)
  note text CHECK (char_length(note) <= 300),
  created_by_name text, updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (employee_id, starts_on), CHECK (jsonb_typeof(items) = 'array'), CHECK ((fixed_ot_hours = 0) = (fixed_ot_pay = 0))
);
CREATE TABLE IF NOT EXISTS public.payroll_skips (
  employee_id uuid PRIMARY KEY REFERENCES public.employees(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 2 AND 100),
  set_by_name text, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.employee_pay_accounts (
  employee_id uuid PRIMARY KEY REFERENCES public.employees(id) ON DELETE RESTRICT,
  bank_name text NOT NULL CHECK (char_length(btrim(bank_name)) BETWEEN 1 AND 30),
  holder text NOT NULL CHECK (char_length(btrim(holder)) BETWEEN 1 AND 40),
  account_enc bytea NOT NULL, account_masked text NOT NULL,
  updated_by_name text, updated_at timestamptz NOT NULL DEFAULT now()
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['pay_items', 'payroll_rates', 'payroll_company_settings', 'employee_pay_terms', 'payroll_skips', 'employee_pay_accounts'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'payroll_account_key') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'payroll_account_key', '급여 계좌번호 암호화 키');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public._payroll_need(p_write boolean) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_view_payroll() THEN RAISE EXCEPTION '급여는 볼 사람으로 정한 사람만 볼 수 있어요' USING HINT = 'payroll_denied'; END IF;
  IF p_write AND NOT public._can_manage_payroll() THEN RAISE EXCEPTION '급여를 보기만 할 수 있어요. 고치려면 대표에게 말해 주세요' USING HINT = 'payroll_denied'; END IF;
END $$;
/** 이 조건으로 확정한 급여가 있는지. 급여 표가 생기는 0147 이 바꾼다 */
CREATE OR REPLACE FUNCTION public._pay_terms_used(p_terms uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT false $$;
/** 그날에 쓰는 요율: 가장 가까운 앞 날짜의 「확정」. 회사 것이 있으면 회사 것 */
CREATE OR REPLACE FUNCTION public._pay_rate(p_kind text, p_company uuid, p_on date) RETURNS public.payroll_rates
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT r FROM public.payroll_rates r WHERE r.kind = p_kind AND r.status = '확정' AND r.starts_on <= p_on AND (r.company_id IS NULL OR r.company_id = p_company)
   ORDER BY (r.company_id IS NOT NULL) DESC, r.starts_on DESC LIMIT 1
$$;

/** 직원 조건·요율·설정 화면이 읽는 하나 */
CREATE OR REPLACE FUNCTION public.payroll_setup() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  PERFORM public._payroll_need(false);
  RETURN jsonb_build_object('level', public._payroll_level(), 'today', _today,
    'companies', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.company_name, 'settings', to_jsonb(s) - 'company_id') ORDER BY c.is_default DESC, c.sort_order, c.company_name), '[]'::jsonb)
                    FROM public.companies c LEFT JOIN public.payroll_company_settings s ON s.company_id = c.id),
    'items', (SELECT coalesce(jsonb_agg(to_jsonb(i) - 'updated_at' ORDER BY i.sort, i.code), '[]'::jsonb) FROM public.pay_items i),
    'rates', (SELECT coalesce(jsonb_agg(to_jsonb(r) - 'updated_at' ORDER BY r.kind, r.starts_on DESC), '[]'::jsonb) FROM public.payroll_rates r),
    'people', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'branch', e.branch, 'team', e.team, 'position', e.position, 'join', e.join_date, 'resigned', e.resigned_at, 'active', e.is_active, 'birth', e.birth_date IS NOT NULL,
                  'has_account', e.user_id IS NOT NULL, 'company_id', e.company_id, 'skip', k.reason, 'old_salary', nullif(e.salary, 0), 'old_hourly', nullif(e.overtime_hourly_rate, 0),
                  'bank', CASE WHEN a.employee_id IS NOT NULL THEN jsonb_build_object('bank', a.bank_name, 'holder', a.holder, 'masked', a.account_masked) END,
                  'terms', (SELECT coalesce(jsonb_agg(to_jsonb(t) - 'employee_id' - 'updated_at' || jsonb_build_object('used', public._pay_terms_used(t.id)) ORDER BY t.starts_on DESC), '[]'::jsonb) FROM public.employee_pay_terms t WHERE t.employee_id = e.id))
                  ORDER BY e.is_active DESC, e.branch, e.name), '[]'::jsonb)
                 FROM public.employees e LEFT JOIN public.payroll_skips k ON k.employee_id = e.id LEFT JOIN public.employee_pay_accounts a ON a.employee_id = e.id
                WHERE e.is_active OR e.resigned_at > _today - 400 OR EXISTS (SELECT 1 FROM public.employee_pay_terms t WHERE t.employee_id = e.id)));
END $$;

CREATE OR REPLACE FUNCTION public.save_pay_terms(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid := nullif(p->>'id', '')::uuid; _e uuid := (p->>'employee_id')::uuid; _emp public.employees; _x record; _items jsonb := '[]'::jsonb; _n public.employee_pay_terms; _was date;
BEGIN
  PERFORM public._payroll_need(true);
  SELECT * INTO _emp FROM public.employees WHERE id = _e FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '직원을 찾지 못했어요'; END IF;
  IF (p->>'company_id') IS NULL THEN RAISE EXCEPTION '어느 사업자 소속인지 골라 주세요'; END IF;
  IF (p->>'starts_on') IS NULL THEN RAISE EXCEPTION '언제부터인지 날짜를 넣어 주세요'; END IF;
  IF length(btrim(coalesce(p->>'job', ''))) = 0 THEN RAISE EXCEPTION '하는 일을 적어 주세요 (임금대장에 들어가요)'; END IF;
  IF (p->>'base_pay') IS NULL THEN RAISE EXCEPTION '기본급을 넣어 주세요'; END IF;
  FOR _x IN SELECT v->>'code' AS code, (v->>'amount')::bigint AS amount FROM jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) v LOOP
    IF coalesce(_x.amount, 0) = 0 THEN CONTINUE; END IF;
    IF _x.amount < 0 THEN RAISE EXCEPTION '수당은 0원보다 커야 해요'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.pay_items i WHERE i.code = _x.code AND i.how = '매달' AND i.side = '지급') THEN RAISE EXCEPTION '매달 주는 수당이 아닌 항목이 섞였어요'; END IF;
    IF _items @> jsonb_build_array(jsonb_build_object('code', _x.code)) THEN RAISE EXCEPTION '같은 수당이 두 번 들어 있어요'; END IF;
    _items := _items || jsonb_build_object('code', _x.code, 'amount', _x.amount);
  END LOOP;
  IF _id IS NOT NULL THEN
    SELECT starts_on INTO _was FROM public.employee_pay_terms WHERE id = _id AND employee_id = _e FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '고칠 조건을 찾지 못했어요'; END IF;
    IF public._pay_terms_used(_id) THEN RAISE EXCEPTION '이 조건으로 이미 확정한 급여가 있어요. 바뀌는 날짜로 새로 적어 주세요' USING HINT = 'pay_terms_used'; END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.employee_pay_terms t WHERE t.employee_id = _e AND t.starts_on = (p->>'starts_on')::date AND t.id IS DISTINCT FROM _id) THEN
    RAISE EXCEPTION '같은 날짜부터 쓰는 조건이 이미 있어요. 그 조건을 고쳐 주세요';
  END IF;
  _n := jsonb_populate_record(NULL::public.employee_pay_terms, (p - 'items' - 'created_by_name' - 'updated_at') || jsonb_build_object('id', coalesce(_id, gen_random_uuid()), 'items', _items, 'created_by_name', public._actor_name(auth.uid()), 'updated_at', now(),
    'kind', coalesce(p->>'kind', '정규'), 'monthly_hours', coalesce((p->>'monthly_hours')::numeric, 209), 'overtime', coalesce((p->>'overtime')::boolean, true), 'fixed_ot_hours', coalesce((p->>'fixed_ot_hours')::numeric, 0),
    'fixed_ot_pay', coalesce((p->>'fixed_ot_pay')::bigint, 0), 'old_hourly', coalesce((p->>'old_hourly')::int, 0), 'dependents', coalesce((p->>'dependents')::int, 1), 'children_8_20', coalesce((p->>'children_8_20')::int, 0),
    'children_u6', coalesce((p->>'children_u6')::int, 0), 'np_on', coalesce((p->>'np_on')::boolean, true), 'hi_on', coalesce((p->>'hi_on')::boolean, true), 'ei_on', coalesce((p->>'ei_on')::boolean, true), 'wc_on', coalesce((p->>'wc_on')::boolean, true)));
  IF (_n.fixed_ot_hours = 0) <> (_n.fixed_ot_pay = 0) THEN RAISE EXCEPTION '고정연장은 시간과 금액을 둘 다 넣어 주세요'; END IF;
  DELETE FROM public.employee_pay_terms WHERE id = _n.id;
  INSERT INTO public.employee_pay_terms SELECT (_n).*;
  DELETE FROM public.payroll_skips WHERE employee_id = _e;
  UPDATE public.employees e SET company_id = t.company_id FROM (SELECT x.company_id FROM public.employee_pay_terms x WHERE x.employee_id = _e AND x.starts_on <= (now() AT TIME ZONE 'Asia/Seoul')::date ORDER BY x.starts_on DESC LIMIT 1) t
   WHERE e.id = _e AND e.company_id IS DISTINCT FROM t.company_id;
  PERFORM public._payroll_say(CASE WHEN _id IS NULL THEN '조건 새로 적음' ELSE '조건 고침' END, _e, NULL, _n.starts_on::text || '부터');
  RETURN _n.id;
END $$;
CREATE OR REPLACE FUNCTION public.delete_pay_terms(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.employee_pay_terms;
BEGIN
  PERFORM public._payroll_need(true);
  IF public._pay_terms_used(p_id) THEN RAISE EXCEPTION '이 조건으로 확정한 급여가 있어서 지울 수 없어요' USING HINT = 'pay_terms_used'; END IF;
  DELETE FROM public.employee_pay_terms WHERE id = p_id RETURNING * INTO _t;
  IF _t.id IS NULL THEN RAISE EXCEPTION '이미 지워졌어요'; END IF;
  PERFORM public._payroll_say('조건 지움', _t.employee_id, NULL, _t.starts_on::text || '부터');
END $$;
CREATE OR REPLACE FUNCTION public.set_payroll_skip(p_employee uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public._payroll_need(true);
  IF nullif(btrim(coalesce(p_reason, '')), '') IS NULL THEN DELETE FROM public.payroll_skips WHERE employee_id = p_employee;
  ELSE
    INSERT INTO public.payroll_skips (employee_id, reason, set_by_name) VALUES (p_employee, btrim(p_reason), public._actor_name(auth.uid()))
    ON CONFLICT (employee_id) DO UPDATE SET reason = excluded.reason, set_by_name = excluded.set_by_name, updated_at = now();
  END IF;
  PERFORM public._payroll_say('급여 안 만듦', p_employee, NULL, coalesce(nullif(btrim(coalesce(p_reason, '')), ''), '다시 만듦'));
END $$;

/** 항목의 통상임금·최저임금 표시와 「노무사에게 물어봤어요」 */
CREATE OR REPLACE FUNCTION public.save_pay_item(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _i public.pay_items;
BEGIN
  PERFORM public._payroll_need(true);
  SELECT * INTO _i FROM public.pay_items WHERE code = p->>'code' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '항목을 찾지 못했어요'; END IF;
  IF _i.how = '자동' THEN RAISE EXCEPTION '전산이 셈하는 항목이라 바꿀 수 없어요'; END IF;
  UPDATE public.pay_items SET name = coalesce(nullif(btrim(p->>'name'), ''), name), ordinary = coalesce((p->>'ordinary')::boolean, ordinary), min_wage = coalesce((p->>'min_wage')::boolean, min_wage),
         unchecked = coalesce((p->>'unchecked')::boolean, unchecked), active = coalesce((p->>'active')::boolean, active), updated_at = now() WHERE code = _i.code;
  PERFORM public._payroll_say('항목 고침', NULL, NULL, _i.name);
END $$;

CREATE OR REPLACE FUNCTION public.save_payroll_rate(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid := coalesce(nullif(p->>'id', '')::uuid, gen_random_uuid()); _n public.payroll_rates;
BEGIN
  PERFORM public._payroll_need(true);
  IF (p->>'starts_on') IS NULL THEN RAISE EXCEPTION '언제부터인지 날짜를 넣어 주세요'; END IF;
  _n := jsonb_populate_record(NULL::public.payroll_rates, (p - 'updated_at' - 'updated_by_name') || jsonb_build_object('id', _id, 'status', coalesce(p->>'status', '확정'), 'checked_on', coalesce(p->>'checked_on', (now() AT TIME ZONE 'Asia/Seoul')::date::text), 'updated_by_name', public._actor_name(auth.uid()), 'updated_at', now()));
  IF num_nonnulls(_n.emp_rate, _n.co_rate, _n.amount) = 0 THEN RAISE EXCEPTION '요율이나 금액을 넣어 주세요'; END IF;
  IF _n.kind = '산재' AND _n.company_id IS NULL THEN RAISE EXCEPTION '산재 요율은 사업자마다 달라요. 사업자를 골라 주세요'; END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_rates r WHERE r.kind = _n.kind AND r.starts_on = _n.starts_on AND r.company_id IS NOT DISTINCT FROM _n.company_id AND r.id <> _id) THEN RAISE EXCEPTION '같은 날짜부터 쓰는 값이 이미 있어요. 그 줄을 고쳐 주세요'; END IF;
  DELETE FROM public.payroll_rates WHERE id = _id;
  INSERT INTO public.payroll_rates SELECT (_n).*;
  PERFORM public._payroll_say('요율 저장', NULL, NULL, _n.kind || ' ' || _n.starts_on || ' ' || _n.status);
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION public.save_payroll_settings(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _c uuid := (p->>'company_id')::uuid;
BEGIN
  PERFORM public._payroll_need(true);
  IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = _c) THEN RAISE EXCEPTION '사업자를 골라 주세요'; END IF;
  IF (p->>'pay_day') IS NULL OR (p->>'first_month') IS NULL THEN RAISE EXCEPTION '시작하는 달과 월급날을 넣어 주세요'; END IF;
  INSERT INTO public.payroll_company_settings (company_id, first_month, pay_day, pay_month_offset, holiday_shift, withholding_cycle, filer, ot_basis, account_note, updated_by_name)
  VALUES (_c, p->>'first_month', (p->>'pay_day')::smallint, coalesce((p->>'pay_month_offset')::smallint, 1), coalesce(p->>'holiday_shift', '앞'), coalesce(p->>'withholding_cycle', '매월'), coalesce(p->>'filer', '세무사'), coalesce(p->>'ot_basis', '법'),
          nullif(btrim(coalesce(p->>'account_note', '')), ''), public._actor_name(auth.uid()))
  ON CONFLICT (company_id) DO UPDATE SET first_month = excluded.first_month, pay_day = excluded.pay_day, pay_month_offset = excluded.pay_month_offset, holiday_shift = excluded.holiday_shift, withholding_cycle = excluded.withholding_cycle,
    filer = excluded.filer, ot_basis = excluded.ot_basis, account_note = excluded.account_note, updated_by_name = excluded.updated_by_name, updated_at = now();
  PERFORM public._payroll_say('급여 설정', NULL, NULL, (SELECT company_name FROM public.companies WHERE id = _c));
END $$;

-- 받을 계좌: 암호로 넣고, 풀어 볼 때마다 기록
CREATE OR REPLACE FUNCTION public._pay_account_key() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'payroll_account_key' LIMIT 1 $$;
CREATE OR REPLACE FUNCTION public.save_pay_account(p_employee uuid, p_bank text, p_holder text, p_number text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d text := regexp_replace(coalesce(p_number, ''), '[^0-9]', '', 'g'); _mask text;
BEGIN
  PERFORM public._payroll_need(true);
  IF length(_d) = 0 AND btrim(coalesce(p_bank, '')) = '' THEN
    DELETE FROM public.employee_pay_accounts WHERE employee_id = p_employee;
    PERFORM public._payroll_say('계좌 지움', p_employee, NULL); RETURN NULL;
  END IF;
  IF length(_d) NOT BETWEEN 8 AND 20 THEN RAISE EXCEPTION '계좌번호 숫자를 다시 봐 주세요 (8~20자리)'; END IF;
  IF btrim(coalesce(p_bank, '')) = '' OR btrim(coalesce(p_holder, '')) = '' THEN RAISE EXCEPTION '은행과 예금주를 넣어 주세요'; END IF;
  _mask := repeat('*', length(_d) - 4) || right(_d, 4);
  INSERT INTO public.employee_pay_accounts (employee_id, bank_name, holder, account_enc, account_masked, updated_by_name)
  VALUES (p_employee, btrim(p_bank), btrim(p_holder), extensions.pgp_sym_encrypt(_d, public._pay_account_key()), _mask, public._actor_name(auth.uid()))
  ON CONFLICT (employee_id) DO UPDATE SET bank_name = excluded.bank_name, holder = excluded.holder, account_enc = excluded.account_enc, account_masked = excluded.account_masked, updated_by_name = excluded.updated_by_name, updated_at = now();
  PERFORM public._payroll_say('계좌 저장', p_employee, NULL);
  RETURN _mask;
END $$;
CREATE OR REPLACE FUNCTION public.reveal_pay_account(p_employee uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n text;
BEGIN
  PERFORM public._payroll_need(true);
  SELECT extensions.pgp_sym_decrypt(a.account_enc, public._pay_account_key()) INTO _n FROM public.employee_pay_accounts a WHERE a.employee_id = p_employee;
  IF _n IS NULL THEN RAISE EXCEPTION '적어 둔 계좌가 없어요'; END IF;
  PERFORM public._payroll_say('계좌 봄', p_employee, NULL);
  RETURN _n;
END $$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['_payroll_need(boolean)', '_pay_terms_used(uuid)', '_pay_rate(text,uuid,date)', '_pay_account_key()'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon, authenticated';
  END LOOP;
  FOREACH f IN ARRAY ARRAY['payroll_setup()', 'save_pay_terms(jsonb)', 'delete_pay_terms(uuid)', 'set_payroll_skip(uuid,text)', 'save_pay_item(jsonb)', 'save_payroll_rate(jsonb)', 'save_payroll_settings(jsonb)', 'save_pay_account(uuid,text,text,text)', 'reveal_pay_account(uuid)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated';
  END LOOP;
END $$;

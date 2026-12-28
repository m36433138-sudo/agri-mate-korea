-- 월급날: 근태 확정(0147) + 조건·요율(0148) → 사람별 명세서 → 확정 → 보내기 → 이체 → 세금·보험. 금액은 모두 서버가 셈한다.
-- 표는 아무에게도 열지 않는다. 급여 명단(payroll_viewers)과 본인(보낸 명세서만)만 아래 함수로 본다. 변경 기록·휴지통을 붙이지 않는다.

CREATE TABLE IF NOT EXISTS public.payroll_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  pay_month text NOT NULL CHECK (pay_month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
  kind text NOT NULL DEFAULT '급여' CHECK (kind IN ('급여', '정정')),
  parent_run_id uuid REFERENCES public.payroll_runs(id) ON DELETE RESTRICT,
  closing_id uuid REFERENCES public.work_closings(id) ON DELETE RESTRICT, closing_rev int,
  pay_date date NOT NULL,
  basis text NOT NULL DEFAULT '법' CHECK (basis IN ('법', '지금 방식', '큰 쪽')),
  status text NOT NULL DEFAULT '작성중' CHECK (status IN ('작성중', '확정')),
  head_count int NOT NULL DEFAULT 0, gross bigint NOT NULL DEFAULT 0, tax_free bigint NOT NULL DEFAULT 0, deducted bigint NOT NULL DEFAULT 0, net bigint NOT NULL DEFAULT 0, company_cost bigint NOT NULL DEFAULT 0,
  built_at timestamptz NOT NULL DEFAULT now(),
  confirmed_by_name text, confirmed_at timestamptz,
  rev int NOT NULL DEFAULT 1, note text CHECK (char_length(note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = '정정') = (parent_run_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS payroll_runs_one ON public.payroll_runs (company_id, pay_month) WHERE kind = '급여';
CREATE TABLE IF NOT EXISTS public.payroll_slips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  terms_id uuid REFERENCES public.employee_pay_terms(id) ON DELETE SET NULL,   -- 확정한 급여가 쓰는 조건은 save_pay_terms 가 지키고, 작성 중이면 비워서 「다시 계산」으로 이끈다
  parent_slip_id uuid REFERENCES public.payroll_slips(id) ON DELETE RESTRICT,   -- 정정이면 원래 명세서
  -- 확정한 날 그대로 굳은 값 (임금대장·명세서에 적는 것)
  emp_name text NOT NULL, emp_no text NOT NULL, birth_date date, join_date date, branch text, job text, kind text,
  hourly_wage numeric(12, 4) NOT NULL DEFAULT 0,            -- 통상시급
  monthly_hours numeric(6, 2) NOT NULL DEFAULT 209, ordinary_pay bigint NOT NULL DEFAULT 0,
  period_from date, period_to date,
  work_days int NOT NULL DEFAULT 0, real_min int NOT NULL DEFAULT 0, ot_min int NOT NULL DEFAULT 0, night_min int NOT NULL DEFAULT 0, hol_min int NOT NULL DEFAULT 0, hol_over_min int NOT NULL DEFAULT 0, absent_min int NOT NULL DEFAULT 0,
  law_pay bigint NOT NULL DEFAULT 0,                        -- 법 기준으로 셈한 연장·야간·휴일 수당
  old_pay bigint NOT NULL DEFAULT 0,                        -- 지금까지 쓰던 방식(시간 × 정한 시급)
  gross bigint NOT NULL DEFAULT 0, tax_free bigint NOT NULL DEFAULT 0, deducted bigint NOT NULL DEFAULT 0, net bigint NOT NULL DEFAULT 0, company_cost bigint NOT NULL DEFAULT 0,
  memo text CHECK (char_length(memo) <= 300),               -- 본인에게 보이는 한마디
  issued_at timestamptz, issued_how text CHECK (issued_how IN ('사내 전산', '종이')), issued_by_name text,
  first_viewed_at timestamptz,
  question text CHECK (char_length(question) <= 500), question_at timestamptz, answer text CHECK (char_length(answer) <= 500), answered_by_name text, answered_at timestamptz,
  UNIQUE (run_id, employee_id), CHECK (net = gross - deducted), CHECK ((issued_at IS NULL) = (issued_how IS NULL))
);
CREATE INDEX IF NOT EXISTS payroll_slips_emp_idx ON public.payroll_slips (employee_id);
CREATE INDEX IF NOT EXISTS payroll_slips_parent_idx ON public.payroll_slips (parent_slip_id) WHERE parent_slip_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS public.payroll_slip_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slip_id uuid NOT NULL REFERENCES public.payroll_slips(id) ON DELETE CASCADE,
  item_code text NOT NULL REFERENCES public.pay_items(code) ON DELETE RESTRICT,
  seq smallint NOT NULL DEFAULT 0,
  side text NOT NULL CHECK (side IN ('지급', '공제', '회사부담')),
  name text NOT NULL CHECK (char_length(name) <= 60),
  qty numeric(8, 2), unit text CHECK (unit IN ('시간', '일')),
  formula text CHECK (char_length(formula) <= 300),         -- 계산방법 (명세서에 그대로 찍힘)
  calc_amount bigint NOT NULL DEFAULT 0,                    -- 전산이 셈한 값
  amount bigint NOT NULL DEFAULT 0,
  tax_free_amount bigint NOT NULL DEFAULT 0,                -- 정정이면 차이라서 0보다 작을 수 있다
  fix_reason text CHECK (char_length(fix_reason) <= 200),
  manual boolean NOT NULL DEFAULT false,                    -- 사람이 더한 줄
  filled boolean NOT NULL DEFAULT true,                     -- 소득세처럼 사람이 채워야 하는 줄을 채웠는지
  sort int NOT NULL DEFAULT 0,
  UNIQUE (slip_id, item_code, seq),
  CHECK (amount = calc_amount OR char_length(btrim(coalesce(fix_reason, ''))) >= 2)
);
CREATE TABLE IF NOT EXISTS public.payroll_remits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('소득세', '지방소득세', '국민연금', '건강보험', '고용보험', '산재보험')),   -- 건강보험에 장기요양 포함
  base_month text NOT NULL,                                 -- 세금 = 급여를 준 달, 보험 = 일한 달
  due_on date NOT NULL,
  employee_part bigint NOT NULL DEFAULT 0, company_part bigint NOT NULL DEFAULT 0,
  billed bigint CHECK (billed >= 0),                        -- 고지서 금액
  diff_note text CHECK (char_length(diff_note) <= 300),
  UNIQUE (company_id, kind, base_month)
);
CREATE TABLE IF NOT EXISTS public.payroll_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slip_id uuid REFERENCES public.payroll_slips(id) ON DELETE RESTRICT,
  remit_id uuid REFERENCES public.payroll_remits(id) ON DELETE RESTRICT,
  paid_on date NOT NULL, amount bigint NOT NULL CHECK (amount > 0),
  method text NOT NULL CHECK (method IN ('은행', '현금')),
  by_hand boolean NOT NULL DEFAULT true,                    -- 사람이 「보냈어요」를 눌렀는지 (통장에서 이은 것만 있으면 false)
  bank_transaction_id uuid REFERENCES public.bank_transactions(id) ON DELETE RESTRICT,
  created_by_name text, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(slip_id, remit_id) = 1), CHECK (by_hand OR bank_transaction_id IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS payroll_payments_slip ON public.payroll_payments (slip_id) WHERE slip_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS payroll_payments_remit ON public.payroll_payments (remit_id) WHERE remit_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payroll_payments_tx ON public.payroll_payments (bank_transaction_id) WHERE bank_transaction_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS public.payroll_compare (        -- 세무사 급여대장 금액 (두 달 나란히 맞춰 보기)
  run_id uuid NOT NULL REFERENCES public.payroll_runs(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  amounts jsonb NOT NULL CHECK (jsonb_typeof(amounts) = 'object'),   -- {gross, np, hi, ltc, ei, itax, ltax, deducted, net}
  reason text CHECK (char_length(reason) <= 300),
  by_name text, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, employee_id)
);
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['payroll_runs', 'payroll_slips', 'payroll_slip_lines', 'payroll_remits', 'payroll_payments', 'payroll_compare'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
  END LOOP;
END $$;

-- 앞 파일의 두 자리를 진짜로 바꾼다
CREATE OR REPLACE FUNCTION public._work_month_locked(p_month text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM public.payroll_runs r WHERE r.pay_month = p_month AND r.kind = '급여' AND r.status = '확정')
              THEN '이 달 급여를 이미 확정해서 근태를 다시 열 수 없어요. 급여 담당이 급여 확정을 먼저 풀어야 해요' END
$$;
CREATE OR REPLACE FUNCTION public._pay_terms_used(p_terms uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.payroll_slips s JOIN public.payroll_runs r ON r.id = s.run_id WHERE s.terms_id = p_terms AND r.status = '확정')
$$;

-- ═════════ 셈 ═════════
CREATE OR REPLACE FUNCTION public._won(p numeric) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT to_char(p, 'FM999,999,999,990') || '원' $$;
CREATE OR REPLACE FUNCTION public._min_text(p int) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT concat_ws(' ', CASE WHEN p >= 60 THEN (p / 60) || '시간' END, CASE WHEN p % 60 > 0 OR p < 60 THEN (p % 60) || '분' END)
$$;
CREATE OR REPLACE FUNCTION public._payroll_pay_date(p_company uuid, p_month text) RETURNS date
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s public.payroll_company_settings; _m date; _d date; _i int := 0;
BEGIN
  SELECT * INTO _s FROM public.payroll_company_settings WHERE company_id = p_company;
  IF NOT FOUND THEN RETURN NULL; END IF;
  _m := ((p_month || '-01')::date + make_interval(months => _s.pay_month_offset))::date;
  _d := least(_m + _s.pay_day - 1, (_m + interval '1 month - 1 day')::date);
  WHILE public.kr_is_holiday(_d) AND _i < 15 LOOP _d := _d + CASE WHEN _s.holiday_shift = '뒤' THEN 1 ELSE -1 END; _i := _i + 1; END LOOP;
  RETURN _d;
END $$;

CREATE OR REPLACE FUNCTION public._payroll_put(p_slip uuid, p_code text, p_calc bigint, p_qty numeric, p_unit text, p_formula text) RETURNS text
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.payroll_slip_lines AS l (slip_id, item_code, side, name, qty, unit, formula, calc_amount, amount, sort)
  SELECT p_slip, i.code, i.side, i.name, p_qty, p_unit, left(p_formula, 300), p_calc, p_calc, i.sort FROM public.pay_items i WHERE i.code = p_code
  ON CONFLICT (slip_id, item_code, seq) DO UPDATE SET name = excluded.name, qty = excluded.qty, unit = excluded.unit, formula = excluded.formula, calc_amount = excluded.calc_amount,
    amount = CASE WHEN l.fix_reason IS NULL THEN excluded.calc_amount ELSE l.amount END
  RETURNING item_code
$$;

/** 한 사람의 지급·공제·회사 부담을 처음부터 다시 셈한다. 사람이 고친 줄(이유 있음)·더한 줄·소득세는 지킨다 */
CREATE OR REPLACE FUNCTION public._payroll_build(p_slip uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _s public.payroll_slips; _r public.payroll_runs; _e public.employees; _t public.employee_pay_terms; _w public.work_people; _c public.work_closings; _x record; _it record;
  _m1 date; _m2 date; _all int; _days int; _keep text[] := '{}'; _ord bigint; _h numeric; _base bigint; _text text; _parts text[]; _sum bigint; _n numeric; _fixed bigint := 0; _ot bigint; _law bigint := 0; _old bigint := 0; _basis text;
  _rate public.payroll_rates; _ltc public.payroll_rates; _ei public.payroll_rates; _st public.payroll_rates; _taxable bigint; _fee bigint; _cof bigint; _hi bigint; _gross bigint; _free bigint; _ded bigint; _co bigint; _first boolean;
BEGIN
  SELECT * INTO _s FROM public.payroll_slips WHERE id = p_slip;
  SELECT * INTO _r FROM public.payroll_runs WHERE id = _s.run_id;
  SELECT * INTO _e FROM public.employees WHERE id = _s.employee_id;
  SELECT * INTO _c FROM public.work_closings WHERE id = _r.closing_id;
  _m1 := (_r.pay_month || '-01')::date; _m2 := (_m1 + interval '1 month - 1 day')::date; _all := _m2 - _m1 + 1;
  SELECT * INTO _t FROM public.employee_pay_terms t WHERE t.employee_id = _e.id AND t.starts_on <= least(_m2, coalesce(_e.resigned_at, _m2)) ORDER BY t.starts_on DESC LIMIT 1;
  SELECT * INTO _w FROM public.work_people w WHERE w.closing_id = _r.closing_id AND w.employee_id = _e.id;
  _days := greatest(0, least(_m2, coalesce(_e.resigned_at, _m2)) - greatest(_m1, coalesce(_e.join_date, _m1)) + 1);

  -- 통상시급 = (기본급 + 통상임금에 넣는 매달 수당) ÷ 한 달 기준 시간, 소수 넷째 자리까지
  SELECT _t.base_pay + coalesce(sum((v->>'amount')::bigint), 0) INTO _ord FROM jsonb_array_elements(_t.items) v JOIN public.pay_items i ON i.code = v->>'code' WHERE i.ordinary;
  _h := round(_ord / _t.monthly_hours, 4);

  -- ① 기본급과 매달 수당: 달 중간에 들어오거나 나가거나 조건이 바뀌면 달력 날수로 나눈다 (1원 미만 올림)
  IF _days > 0 THEN
    FOR _it IN SELECT 'base' AS code, NULL::text AS free, 0 AS srt
               UNION ALL SELECT DISTINCT i.code, i.tax_free, i.sort FROM public.employee_pay_terms t CROSS JOIN LATERAL jsonb_array_elements(t.items) v JOIN public.pay_items i ON i.code = v->>'code' WHERE t.employee_id = _e.id AND t.starts_on <= _m2
               UNION ALL SELECT 'fixed_ot', NULL, 900 ORDER BY 3 LOOP
      _sum := 0; _parts := '{}';
      FOR _x IN SELECT q.amt, least(_m2, q.t_to, coalesce(_e.resigned_at, _m2)) - greatest(_m1, q.t_from, coalesce(_e.join_date, _m1)) + 1 AS d FROM (
          SELECT t.starts_on AS t_from, coalesce(lead(t.starts_on) OVER (ORDER BY t.starts_on) - 1, DATE '2999-12-31') AS t_to,
                 CASE _it.code WHEN 'base' THEN t.base_pay WHEN 'fixed_ot' THEN CASE WHEN t.overtime THEN t.fixed_ot_pay ELSE 0 END
                      ELSE coalesce((SELECT (v->>'amount')::bigint FROM jsonb_array_elements(t.items) v WHERE v->>'code' = _it.code), 0) END AS amt
            FROM public.employee_pay_terms t WHERE t.employee_id = _e.id) q
        WHERE q.t_from <= _m2 AND q.t_to >= _m1 ORDER BY q.t_from LOOP
        IF _x.d <= 0 OR _x.amt = 0 THEN CONTINUE; END IF;
        _sum := _sum + CASE WHEN _x.d = _all THEN _x.amt ELSE ceil(_x.amt * _x.d::numeric / _all) END;
        IF _x.d < _all THEN _parts := _parts || (public._won(_x.amt) || ' × ' || _x.d || '일 ÷ ' || _all || '일'); END IF;
      END LOOP;
      IF _sum = 0 AND _it.code <> 'base' THEN CONTINUE; END IF;
      IF _it.code = 'fixed_ot' THEN _fixed := _sum; END IF;
      _keep := _keep || public._payroll_put(p_slip, _it.code, _sum, CASE WHEN _it.code = 'fixed_ot' THEN _t.fixed_ot_hours END, CASE WHEN _it.code = 'fixed_ot' THEN '시간' END,
        CASE WHEN cardinality(_parts) > 0 THEN array_to_string(_parts, ' + ') WHEN _it.code = 'fixed_ot' THEN '미리 정한 연장 ' || (_t.fixed_ot_hours::float8)::text || '시간 몫' END);
    END LOOP;
  END IF;

  -- ② 연장·야간·휴일: 근태 확정에서 온 시간. 1원 미만은 올린다 (모자라지 않게)
  IF _t.overtime AND _w.employee_id IS NOT NULL THEN
    _ot := ceil(_h * 1.5 * _w.ot_min / 60);
    _law := greatest(_ot - _fixed, 0) + ceil(_h * _w.extra_min / 60) + ceil(_h * 0.5 * _w.night_min / 60) + ceil(_h * 1.5 * _w.hol_min / 60) + ceil(_h * 2 * _w.hol_over_min / 60);
    _old := greatest(ceil(_t.old_hourly::numeric * _w.legacy_ot_min / 60) - _fixed, 0);
    _basis := CASE _r.basis WHEN '큰 쪽' THEN CASE WHEN _old > _law THEN '지금 방식' ELSE '법' END ELSE _r.basis END;
    _text := '통상시급 ' || to_char(_h, 'FM999,990.00') || '원';
    IF _basis = '지금 방식' THEN
      IF _w.legacy_ot_min > 0 THEN _keep := _keep || public._payroll_put(p_slip, 'ot_old', _old, round(_w.legacy_ot_min / 60.0, 2), '시간', '정한 시급 ' || public._won(_t.old_hourly) || ' × ' || public._min_text(_w.legacy_ot_min) || ' (주 40시간 넘은 시간)' || CASE WHEN _fixed > 0 THEN ' − 고정연장 ' || public._won(_fixed) ELSE '' END); END IF;
    ELSE
      IF _w.ot_min > 0 AND _fixed = 0 THEN _keep := _keep || public._payroll_put(p_slip, 'ot', _ot, round(_w.ot_min / 60.0, 2), '시간', _text || ' × 1.5 × ' || public._min_text(_w.ot_min)); END IF;
      IF _ot > _fixed AND _fixed > 0 THEN _keep := _keep || public._payroll_put(p_slip, 'ot_gap', _ot - _fixed, round(_w.ot_min / 60.0, 2), '시간', _text || ' × 1.5 × ' || public._min_text(_w.ot_min) || ' = ' || public._won(_ot) || ' − 고정연장 ' || public._won(_fixed)); END IF;
      IF _w.extra_min > 0 THEN _keep := _keep || public._payroll_put(p_slip, 'extra', ceil(_h * _w.extra_min / 60)::bigint, round(_w.extra_min / 60.0, 2), '시간', _text || ' × 1 × ' || public._min_text(_w.extra_min)); END IF;
      IF _w.night_min > 0 THEN _keep := _keep || public._payroll_put(p_slip, 'night', ceil(_h * 0.5 * _w.night_min / 60)::bigint, round(_w.night_min / 60.0, 2), '시간', _text || ' × 0.5 × ' || public._min_text(_w.night_min)); END IF;
      IF _w.hol_min > 0 THEN _keep := _keep || public._payroll_put(p_slip, 'hol', ceil(_h * 1.5 * _w.hol_min / 60)::bigint, round(_w.hol_min / 60.0, 2), '시간', _text || ' × 1.5 × ' || public._min_text(_w.hol_min)); END IF;
      IF _w.hol_over_min > 0 THEN _keep := _keep || public._payroll_put(p_slip, 'hol_over', ceil(_h * 2 * _w.hol_over_min / 60)::bigint, round(_w.hol_over_min / 60.0, 2), '시간', _text || ' × 2 × ' || public._min_text(_w.hol_over_min)); END IF;
    END IF;
  END IF;
  -- 결근·무급: 일하지 않은 시간만큼만 (1원 미만 버려서 더 빼지 않는다)
  IF coalesce(_w.absent_min, 0) > 0 THEN
    SELECT amount INTO _base FROM public.payroll_slip_lines WHERE slip_id = p_slip AND item_code = 'base';
    _keep := _keep || public._payroll_put(p_slip, 'absent', -least(floor(_h * _w.absent_min / 60), coalesce(_base, 0))::bigint, round(_w.absent_min / 60.0, 2), '시간', '통상시급 ' || to_char(_h, 'FM999,990.00') || '원 × ' || public._min_text(_w.absent_min));
  END IF;
  -- 연차수당은 날수만 사람이 넣고 금액은 셈한다
  UPDATE public.payroll_slip_lines l SET calc_amount = ceil(_h * 8 * l.qty), amount = CASE WHEN l.fix_reason IS NULL THEN ceil(_h * 8 * l.qty) ELSE l.amount END,
         formula = '통상시급 ' || to_char(_h, 'FM999,990.00') || '원 × 8시간 × ' || (l.qty::float8)::text || '일' WHERE l.slip_id = p_slip AND l.item_code = 'leave_pay';

  -- ③ 비과세: 항목마다 한도까지만
  UPDATE public.payroll_slip_lines l SET tax_free_amount = CASE WHEN i.tax_free IS NULL OR l.side <> '지급' THEN 0
      ELSE greatest(0, least(l.amount, coalesce((public._pay_rate(i.tax_free, _r.company_id, _m1)).amount, 0) * CASE WHEN i.tax_free = '비과세_보육' THEN _t.children_u6 ELSE 1 END)) END
    FROM public.pay_items i WHERE i.code = l.item_code AND l.slip_id = p_slip;
  DELETE FROM public.payroll_slip_lines l WHERE l.slip_id = p_slip AND l.side = '지급' AND NOT l.manual AND l.fix_reason IS NULL AND NOT (l.item_code = ANY (_keep));
  UPDATE public.payroll_slip_lines l SET calc_amount = 0, formula = NULL, qty = NULL WHERE l.slip_id = p_slip AND l.side = '지급' AND NOT l.manual AND l.fix_reason IS NOT NULL AND NOT (l.item_code = ANY (_keep));
  SELECT coalesce(sum(amount), 0), coalesce(sum(tax_free_amount), 0) INTO _gross, _free FROM public.payroll_slip_lines WHERE slip_id = p_slip AND side = '지급';
  _taxable := greatest(_gross - _free, 0); _keep := '{}';

  -- ④ 공제와 회사 부담 (보험료는 10원 미만 버림). 1일에 다니고 있던 달만 국민연금·건강보험을 낸다
  _first := coalesce(_e.join_date, _m1) <= _m1 AND coalesce(_e.resigned_at, _m1) >= _m1;
  IF _t.np_on AND _first AND _t.np_base IS NOT NULL THEN
    _rate := public._pay_rate('국민연금', _r.company_id, _m1);
    IF _rate.id IS NOT NULL THEN
      _n := least(greatest(_t.np_base, coalesce(_rate.base_min, 0)), coalesce(_rate.base_max, _t.np_base));
      _keep := _keep || public._payroll_put(p_slip, 'np', (floor(_n * _rate.emp_rate / 10) * 10)::bigint, NULL, NULL, '기준소득월액 ' || public._won(_n) || ' × ' || (_rate.emp_rate * 100)::float8 || '%');
      _keep := _keep || public._payroll_put(p_slip, 'np_co', (floor(_n * _rate.co_rate / 10) * 10)::bigint, NULL, NULL, NULL);
    END IF;
  END IF;
  IF _t.hi_on AND _first AND _t.hi_base IS NOT NULL THEN
    _rate := public._pay_rate('건강보험', _r.company_id, _m1); _ltc := public._pay_rate('장기요양', _r.company_id, _m1);
    IF _rate.id IS NOT NULL AND _ltc.id IS NOT NULL THEN
      _fee := (floor(_t.hi_base * _rate.emp_rate / 10) * 10)::bigint; _cof := (floor(_t.hi_base * _rate.co_rate / 10) * 10)::bigint;
      IF _rate.fee_max IS NOT NULL THEN _fee := least(_fee, _rate.fee_max / 2); _cof := least(_cof, _rate.fee_max / 2); END IF;
      IF _rate.fee_min IS NOT NULL THEN _fee := greatest(_fee, _rate.fee_min / 2); _cof := greatest(_cof, _rate.fee_min / 2); END IF;
      _keep := _keep || public._payroll_put(p_slip, 'hi', _fee, NULL, NULL, '보수월액 ' || public._won(_t.hi_base) || ' × ' || (_rate.emp_rate * 100)::float8 || '%');
      SELECT amount INTO _hi FROM public.payroll_slip_lines WHERE slip_id = p_slip AND item_code = 'hi';
      _keep := _keep || public._payroll_put(p_slip, 'ltc', (floor(_hi * _ltc.emp_rate / 10) * 10)::bigint, NULL, NULL, '건강보험료 ' || public._won(_hi) || ' × ' || (_ltc.emp_rate * 100)::float8 || '%');
      _keep := _keep || public._payroll_put(p_slip, 'hi_co', _cof, NULL, NULL, NULL);
      _keep := _keep || public._payroll_put(p_slip, 'ltc_co', (floor(_cof * _ltc.co_rate / 10) * 10)::bigint, NULL, NULL, NULL);
    END IF;
  END IF;
  IF _t.ei_on AND _taxable > 0 THEN
    _ei := public._pay_rate('고용_실업', _r.company_id, _m1); _st := public._pay_rate('고용_안정', _r.company_id, _m1);
    IF _ei.id IS NOT NULL THEN
      _keep := _keep || public._payroll_put(p_slip, 'ei', (floor(_taxable * _ei.emp_rate / 10) * 10)::bigint, NULL, NULL, '과세 급여 ' || public._won(_taxable) || ' × ' || (_ei.emp_rate * 100)::float8 || '%');
      _keep := _keep || public._payroll_put(p_slip, 'ei_co', (floor(_taxable * _ei.co_rate / 10) * 10 + floor(_taxable * coalesce(_st.co_rate, 0) / 10) * 10)::bigint, NULL, NULL, NULL);
    END IF;
  END IF;
  IF _t.wc_on AND _taxable > 0 THEN
    _rate := public._pay_rate('산재', _r.company_id, _m1);
    IF _rate.id IS NOT NULL THEN _keep := _keep || public._payroll_put(p_slip, 'wc_co', (floor(_taxable * _rate.co_rate / 10) * 10)::bigint, NULL, NULL, NULL); END IF;
  END IF;
  -- 소득세는 사람이 넣는다 (빈 줄을 만들어 두고 채워야 확정된다). 지방소득세는 그 10%
  INSERT INTO public.payroll_slip_lines (slip_id, item_code, side, name, filled, sort) SELECT p_slip, i.code, i.side, i.name, false, i.sort FROM public.pay_items i WHERE i.code = 'itax' ON CONFLICT (slip_id, item_code, seq) DO NOTHING;
  SELECT amount INTO _fee FROM public.payroll_slip_lines WHERE slip_id = p_slip AND item_code = 'itax';
  _keep := _keep || 'itax'::text || public._payroll_put(p_slip, 'ltax', (floor(_fee * 0.1 / 10) * 10)::bigint, NULL, NULL, '소득세의 10%');
  DELETE FROM public.payroll_slip_lines l WHERE l.slip_id = p_slip AND l.side <> '지급' AND NOT l.manual AND l.fix_reason IS NULL AND NOT (l.item_code = ANY (_keep));
  UPDATE public.payroll_slip_lines l SET calc_amount = 0, formula = NULL WHERE l.slip_id = p_slip AND l.side <> '지급' AND NOT l.manual AND l.fix_reason IS NOT NULL AND NOT (l.item_code = ANY (_keep));

  SELECT coalesce(sum(amount) FILTER (WHERE side = '공제'), 0), coalesce(sum(amount) FILTER (WHERE side = '회사부담'), 0) INTO _ded, _co FROM public.payroll_slip_lines WHERE slip_id = p_slip;
  UPDATE public.payroll_slips SET terms_id = _t.id, emp_name = _e.name, emp_no = upper(left(replace(_e.id::text, '-', ''), 6)), birth_date = _e.birth_date, join_date = _e.join_date, branch = _e.branch, job = _t.job, kind = _t.kind,
    hourly_wage = _h, monthly_hours = _t.monthly_hours, ordinary_pay = _ord, period_from = _c.period_from, period_to = _c.period_to,
    work_days = coalesce(_w.work_days, 0), real_min = coalesce(_w.real_min, 0), ot_min = coalesce(_w.ot_min, 0), night_min = coalesce(_w.night_min, 0), hol_min = coalesce(_w.hol_min, 0), hol_over_min = coalesce(_w.hol_over_min, 0), absent_min = coalesce(_w.absent_min, 0),
    law_pay = _law, old_pay = _old, gross = _gross, tax_free = _free, deducted = _ded, net = _gross - _ded, company_cost = _co WHERE id = p_slip;
END $$;

CREATE OR REPLACE FUNCTION public._payroll_sum(p_run uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.payroll_runs r SET head_count = z.n, gross = z.gross, tax_free = z.free, deducted = z.ded, net = z.net, company_cost = z.co, rev = r.rev + 1
    FROM (SELECT count(*)::int AS n, coalesce(sum(s.gross), 0) AS gross, coalesce(sum(s.tax_free), 0) AS free, coalesce(sum(s.deducted), 0) AS ded, coalesce(sum(s.net), 0) AS net, coalesce(sum(s.company_cost), 0) AS co
            FROM public.payroll_slips s WHERE s.run_id = p_run) z WHERE r.id = p_run
$$;
CREATE OR REPLACE FUNCTION public._payroll_lock(p_company uuid, p_month text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$ SELECT pg_advisory_xact_lock(hashtext('payroll|' || p_company || '|' || p_month)) $$;

/** 이 회사에서 이 달 급여를 줄 사람: 달력 달에 하루라도 다녔거나, 계산 기간에 일한 기록이 있는 사람 */
CREATE OR REPLACE FUNCTION public._payroll_people(p_month text, p_closing uuid)
RETURNS TABLE (employee_id uuid, name text, company_id uuid, terms_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.id, e.name, coalesce(t.company_id, e.company_id), t.id
    FROM (SELECT (p_month || '-01')::date AS m1, ((p_month || '-01')::date + interval '1 month - 1 day')::date AS m2) d CROSS JOIN public.employees e
    LEFT JOIN LATERAL (SELECT x.id, x.company_id FROM public.employee_pay_terms x WHERE x.employee_id = e.id AND x.starts_on <= least(d.m2, coalesce(e.resigned_at, d.m2)) ORDER BY x.starts_on DESC LIMIT 1) t ON true
   WHERE NOT EXISTS (SELECT 1 FROM public.payroll_skips k WHERE k.employee_id = e.id)
     AND ((coalesce(e.join_date, d.m1) <= d.m2 AND (e.resigned_at >= d.m1 OR (e.is_active AND e.resigned_at IS NULL)))
       OR EXISTS (SELECT 1 FROM public.work_people w WHERE w.closing_id = p_closing AND w.employee_id = e.id AND w.ot_min + w.night_min + w.hol_min + w.hol_over_min + w.extra_min + w.legacy_ot_min > 0))
$$;

/** 한 명세서의 항목별 금액 {code: 금액} (정정이면 원래 것 + 그때까지의 정정) */
CREATE OR REPLACE FUNCTION public._payroll_amounts(p_slip uuid, p_until timestamptz DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_object_agg(z.item_code, z.a), '{}'::jsonb) FROM (
    SELECT l.item_code, sum(l.amount) AS a FROM public.payroll_slip_lines l JOIN public.payroll_slips s ON s.id = l.slip_id
     WHERE s.id = p_slip OR (s.parent_slip_id = p_slip AND (p_until IS NULL OR s.issued_at <= p_until)) GROUP BY 1) z
$$;
CREATE OR REPLACE FUNCTION public._payroll_prev(p_run uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT x.id FROM public.payroll_runs r JOIN public.payroll_runs x ON x.company_id = r.company_id AND x.kind = '급여' AND x.status = '확정' AND x.pay_month < r.pay_month WHERE r.id = p_run ORDER BY x.pay_month DESC LIMIT 1
$$;
/** 지난번 급여와 지급·공제가 하나라도 다른 사람 (지난번에 없던 사람도) */
CREATE OR REPLACE FUNCTION public._payroll_changed(p_run uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.id FROM public.payroll_slips s LEFT JOIN public.payroll_slips o ON o.run_id = public._payroll_prev(p_run) AND o.employee_id = s.employee_id
   WHERE s.run_id = p_run AND (o.id IS NULL OR EXISTS (
     SELECT 1 FROM (SELECT l.item_code, sum(l.amount) AS a FROM public.payroll_slip_lines l WHERE l.slip_id = s.id AND l.side <> '회사부담' GROUP BY 1) n
       FULL JOIN (SELECT l.item_code, sum(l.amount) AS a FROM public.payroll_slip_lines l WHERE l.slip_id = o.id AND l.side <> '회사부담' GROUP BY 1) p ON p.item_code = n.item_code
      WHERE coalesce(n.a, 0) <> coalesce(p.a, 0) AND NOT (coalesce(n.item_code, p.item_code) IN ('itax', 'ltax')
        AND EXISTS (SELECT 1 FROM public.payroll_slip_lines t WHERE t.slip_id = s.id AND t.item_code = 'itax' AND NOT t.filled))))
$$;

/** 확정을 막는 것(block)과 알고만 있으면 되는 것(warn). 글에 금액은 넣지 않는다 */
CREATE OR REPLACE FUNCTION public._payroll_checks(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.payroll_runs; _c public.work_closings; _m1 date; _m2 date; _out jsonb := '[]'::jsonb; _wage bigint; _x record; _a text[]; _i int;
BEGIN
  SELECT * INTO _r FROM public.payroll_runs WHERE id = p_run;
  SELECT * INTO _c FROM public.work_closings WHERE id = _r.closing_id;
  _m1 := (_r.pay_month || '-01')::date; _m2 := (_m1 + interval '1 month - 1 day')::date;
  -- 전체
  IF _c.status IS DISTINCT FROM '확정' THEN _out := _out || jsonb_build_object('level', 'block', 'key', 'work', 'text', '근태 확정이 풀렸어요. 근태를 다시 확정해 주세요', 'url', '/payroll?tab=work&month=' || _r.pay_month); END IF;
  IF _c.rev IS DISTINCT FROM _r.closing_rev OR _r.built_at < greatest(
       (SELECT max(t.updated_at) FROM public.employee_pay_terms t WHERE t.starts_on <= _m2), (SELECT max(t.updated_at) FROM public.payroll_rates t), (SELECT max(t.updated_at) FROM public.pay_items t),
       (SELECT max(e.updated_at) FROM public.employees e JOIN public.payroll_slips s ON s.employee_id = e.id WHERE s.run_id = p_run))
     OR EXISTS (SELECT 1 FROM public._payroll_people(_r.pay_month, _r.closing_id) p WHERE p.company_id = _r.company_id AND p.terms_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.payroll_slips s WHERE s.run_id = p_run AND s.employee_id = p.employee_id AND s.terms_id = p.terms_id))
     OR EXISTS (SELECT 1 FROM public.payroll_slips s WHERE s.run_id = p_run AND NOT EXISTS (SELECT 1 FROM public._payroll_people(_r.pay_month, _r.closing_id) p WHERE p.employee_id = s.employee_id AND p.company_id = _r.company_id)) THEN
    _out := _out || jsonb_build_object('level', 'block', 'key', 'stale', 'text', '근태·조건·요율이나 직원 정보가 바뀌었어요. 「다시 계산」을 눌러 주세요');
  END IF;
  IF public._is_closed_date(_r.pay_date) THEN _out := _out || jsonb_build_object('level', 'block', 'key', 'closed', 'text', '월급날(' || to_char(_r.pay_date, 'FMMM"월" FMDD"일"') || ')이 이미 마감한 기간이에요', 'url', '/accounting?tab=close'); END IF;
  FOR _x IN SELECT k.kind, r.id AS ok, r.valid_to, r.starts_on FROM (VALUES ('최저시급'), ('국민연금'), ('건강보험'), ('장기요양'), ('고용_실업'), ('산재')) k(kind) LEFT JOIN LATERAL (SELECT (public._pay_rate(k.kind, _r.company_id, _m1)).*) r ON true LOOP
    IF EXISTS (SELECT 1 FROM public.payroll_rates y WHERE y.kind = _x.kind AND y.status = '예정' AND y.starts_on <= _m1 AND (y.company_id IS NULL OR y.company_id = _r.company_id) AND y.starts_on > coalesce(_x.starts_on, DATE '1900-01-01')) THEN
      _out := _out || jsonb_build_object('level', 'block', 'key', 'rate', 'text', replace(_x.kind, '_실업', '보험') || ' 새 요율이 아직 「예정」이에요. 확정됐는지 보고 눌러 주세요', 'url', '/payroll?tab=rates');
    ELSIF _x.ok IS NULL AND _x.kind = '산재' THEN _out := _out || jsonb_build_object('level', 'warn', 'key', 'wc', 'text', '산재보험 요율이 비어 있어 회사 부담에서 빠졌어요 (직원 월급에는 영향이 없어요)', 'url', '/payroll?tab=rates');
    ELSIF _x.ok IS NULL THEN _out := _out || jsonb_build_object('level', 'block', 'key', 'rate', 'text', replace(_x.kind, '_실업', '보험') || ' 값이 없어요', 'url', '/payroll?tab=rates');
    ELSIF _x.valid_to < _m1 THEN _out := _out || jsonb_build_object('level', 'block', 'key', 'rate', 'text', _x.kind || ' 값은 ' || to_char(_x.valid_to, 'YYYY"년" FMMM"월"') || '까지 것이에요. 새 값을 넣어 주세요', 'url', '/payroll?tab=rates'); END IF;
  END LOOP;
  SELECT _out || coalesce(jsonb_agg(jsonb_build_object('level', 'block', 'key', 'terms', 'employee_id', p.employee_id, 'text', p.name || '님 급여 조건이 비어 있어요', 'url', '/payroll?tab=terms&who=' || p.employee_id) ORDER BY p.name), '[]'::jsonb) INTO _out
    FROM public._payroll_people(_r.pay_month, _r.closing_id) p WHERE p.terms_id IS NULL AND (p.company_id IS NULL OR p.company_id = _r.company_id);
  -- 사람마다
  _wage := (public._pay_rate('최저시급', _r.company_id, _m1)).amount;
  FOR _x IN SELECT s.*, t.kind AS t_kind, t.min_wage_note, t.np_on, t.np_base, t.hi_on, t.hi_base, t.overtime, t.old_hourly, e.join_date AS j, e.resigned_at AS q, w.employee_id AS w_id, w.over52_weeks, w.legacy_ot_min,
        (SELECT l.filled FROM public.payroll_slip_lines l WHERE l.slip_id = s.id AND l.item_code = 'itax') AS tax_ok,
        EXISTS (SELECT 1 FROM public.payroll_slip_lines l WHERE l.slip_id = s.id AND l.item_code = 'ot_old') AS old_used,
        (SELECT count(*) FROM public.employee_pay_terms y WHERE y.employee_id = s.employee_id AND y.starts_on > _m1 AND y.starts_on <= _m2 AND y.starts_on > coalesce(e.join_date, _m1)) AS new_terms,
        (t.base_pay + coalesce((SELECT sum((v->>'amount')::bigint) FROM jsonb_array_elements(t.items) v JOIN public.pay_items i ON i.code = v->>'code' WHERE i.min_wage), 0)) / t.monthly_hours AS per_hour
      FROM public.payroll_slips s JOIN public.employee_pay_terms t ON t.id = s.terms_id JOIN public.employees e ON e.id = s.employee_id LEFT JOIN public.work_people w ON w.closing_id = _r.closing_id AND w.employee_id = s.employee_id
     WHERE s.run_id = p_run ORDER BY s.emp_name LOOP
    _a := '{}';   -- level, key, text 를 셋씩
    IF (SELECT min(y.starts_on) FROM public.employee_pay_terms y WHERE y.employee_id = _x.employee_id) > greatest(_m1, coalesce(_x.j, _m1)) THEN _a := _a || ARRAY['block', 'gap', '님 급여 조건이 이 달 중간부터 시작해요. 첫날부터 쓰는 조건을 적어 주세요']; END IF;
    IF _x.j IS NULL THEN _a := _a || ARRAY['block', 'join', '님 입사일이 비어 있어요 (인사관리에서 넣어 주세요)']; END IF;
    IF _x.t_kind <> '임원' AND _x.per_hour < _wage THEN
      IF _x.min_wage_note IS NULL THEN _a := _a || ARRAY['block', 'min', '님 월급이 최저임금보다 적어요']; ELSE _a := _a || ARRAY['warn', 'min', '님 월급이 최저임금보다 적어요 (적어 둔 까닭: ' || _x.min_wage_note || ')']; END IF;
    END IF;
    IF _x.np_on AND _x.np_base IS NULL THEN _a := _a || ARRAY['block', 'np', '님 국민연금 기준소득월액이 비어 있어요']; END IF;
    IF _x.hi_on AND _x.hi_base IS NULL THEN _a := _a || ARRAY['block', 'hi', '님 건강보험 보수월액이 비어 있어요']; END IF;
    IF NOT coalesce(_x.tax_ok, false) THEN _a := _a || ARRAY['block', 'itax', '님 소득세를 아직 안 넣었어요']; END IF;
    IF _x.net < 0 THEN _a := _a || ARRAY['block', 'net', '님은 뗄 돈이 줄 돈보다 많아요']; END IF;
    IF _r.basis = '지금 방식' AND _x.overtime AND _x.legacy_ot_min > 0 AND _x.old_hourly = 0 THEN _a := _a || ARRAY['block', 'old', '님 예전 방식의 연장 시급이 비어 있어요']; END IF;
    IF _x.old_used AND _x.old_pay < _x.law_pay THEN _a := _a || ARRAY['warn', 'law', '님 연장·휴일 수당이 법 기준보다 적어요']; END IF;
    IF _x.overtime AND _x.w_id IS NULL THEN _a := _a || ARRAY['warn', 'nowork', '님은 근태를 안 봐서 연장·휴일 수당이 0원이에요']; END IF;
    IF _x.over52_weeks > 0 THEN _a := _a || ARRAY['warn', 'over52', '님이 한 주 52시간을 넘긴 주가 ' || _x.over52_weeks || '번 있어요']; END IF;
    IF _x.j > _m1 AND _x.j <= _m2 THEN _a := _a || ARRAY['warn', 'mid', '님은 달 중간에 들어와 날수로 나눴고, 국민연금·건강보험은 0원으로 뒀어요 (세무사 확인)']; END IF;
    IF _x.q <= _m2 THEN _a := _a || ARRAY['warn', 'quit', '님은 그만둔 달이에요. 퇴사한 날부터 14일 안에 줘야 하고, 보험 정산은 세무사에게 물어봐 주세요']; END IF;
    IF _x.new_terms > 0 THEN _a := _a || ARRAY['warn', 'changed', '님은 달 중간에 조건이 바뀌어 날수로 나눴고, 수당은 새 조건으로 셈했어요']; END IF;
    IF _x.absent_min > 0 THEN _a := _a || ARRAY['warn', 'absent', '님 결근·무급 시간을 뺐어요. 그 주 주휴수당은 안 뺐어요']; END IF;
    IF _x.birth_date IS NULL THEN _a := _a || ARRAY['warn', 'birth', '님 생년월일이 비어 있어 명세서에 사원번호만 찍혀요']; END IF;
    FOR _i IN 1 .. coalesce(array_length(_a, 1), 0) / 3 LOOP
      _out := _out || jsonb_build_object('level', _a[_i * 3 - 2], 'key', _a[_i * 3 - 1], 'employee_id', _x.employee_id, 'text', _x.emp_name || _a[_i * 3],
        'url', CASE WHEN _a[_i * 3 - 1] IN ('min', 'np', 'hi', 'old', 'gap') THEN '/payroll?tab=terms&who=' || _x.employee_id END);
    END LOOP;
  END LOOP;
  SELECT count(*)::int INTO _i FROM public.pay_items i WHERE i.unchecked AND i.active AND EXISTS (SELECT 1 FROM public.payroll_slip_lines l JOIN public.payroll_slips s ON s.id = l.slip_id WHERE s.run_id = p_run AND l.item_code = i.code);
  _i := _i + coalesce((SELECT cardinality(w.unchecked) FROM public.work_rules w WHERE w.valid_from <= _m2 ORDER BY w.valid_from DESC LIMIT 1), 0);
  IF _i > 0 THEN _out := _out || jsonb_build_object('level', 'warn', 'key', 'unchecked', 'text', '노무사에게 아직 안 물어본 규칙·항목이 ' || _i || '가지 있어요', 'url', '/payroll?tab=rates'); END IF;
  RETURN _out;
END $$;

-- ═════════ 만들기 · 고치기 · 확정 ═════════
CREATE OR REPLACE FUNCTION public.prepare_payroll(p_company uuid, p_month text, p_pay_date date DEFAULT NULL, p_basis text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _set public.payroll_company_settings; _c public.work_closings; _r public.payroll_runs; _p record; _id uuid;
BEGIN
  PERFORM public._payroll_need(true);
  IF p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION '몇 월 급여인지 알 수 없어요'; END IF;
  SELECT * INTO _set FROM public.payroll_company_settings WHERE company_id = p_company;
  IF NOT FOUND THEN RAISE EXCEPTION '이 사업자의 월급날을 먼저 정해 주세요' USING HINT = 'payroll_settings'; END IF;
  IF p_month < _set.first_month THEN RAISE EXCEPTION '전산 급여는 %부터 시작하기로 했어요', _set.first_month; END IF;
  PERFORM public._payroll_lock(p_company, p_month);
  SELECT * INTO _r FROM public.payroll_runs WHERE company_id = p_company AND pay_month = p_month AND kind = '급여' FOR UPDATE;
  IF _r.status = '확정' THEN RETURN _r.id; END IF;
  SELECT * INTO _c FROM public.work_closings WHERE pay_month = p_month;
  IF p_pay_date NOT BETWEEN (p_month || '-01')::date AND ((p_month || '-01')::date + interval '3 months')::date THEN RAISE EXCEPTION '월급날을 다시 봐 주세요'; END IF;
  IF _c.status IS DISTINCT FROM '확정' THEN RAISE EXCEPTION '% 근태가 아직 확정 전이에요', ltrim(split_part(p_month, '-', 2), '0') || '월' USING HINT = 'work_open'; END IF;
  IF _r.id IS NULL THEN
    INSERT INTO public.payroll_runs (company_id, pay_month, closing_id, closing_rev, pay_date, basis) VALUES (p_company, p_month, _c.id, _c.rev, coalesce(p_pay_date, public._payroll_pay_date(p_company, p_month)), coalesce(p_basis, _set.ot_basis)) RETURNING * INTO _r;
  ELSE
    UPDATE public.payroll_runs SET closing_id = _c.id, closing_rev = _c.rev, pay_date = coalesce(p_pay_date, pay_date), basis = coalesce(p_basis, basis), built_at = now() WHERE id = _r.id RETURNING * INTO _r;
  END IF;
  DELETE FROM public.payroll_slips s WHERE s.run_id = _r.id AND NOT EXISTS (SELECT 1 FROM public._payroll_people(p_month, _c.id) p WHERE p.employee_id = s.employee_id AND p.company_id = p_company AND p.terms_id IS NOT NULL);
  FOR _p IN SELECT * FROM public._payroll_people(p_month, _c.id) p WHERE p.company_id = p_company AND p.terms_id IS NOT NULL ORDER BY p.name LOOP
    INSERT INTO public.payroll_slips (run_id, employee_id, emp_name, emp_no) VALUES (_r.id, _p.employee_id, _p.name, '-') ON CONFLICT (run_id, employee_id) DO NOTHING;
    SELECT id INTO _id FROM public.payroll_slips WHERE run_id = _r.id AND employee_id = _p.employee_id;
    PERFORM public._payroll_build(_id);
  END LOOP;
  PERFORM public._payroll_sum(_r.id);
  PERFORM public._payroll_say('계산', NULL, _r.id, p_month);
  RETURN _r.id;
END $$;

/** 작성 중인 급여를 잠그고 돌려준다. 그 사이 다른 사람이 바꿨으면 거절 */
CREATE OR REPLACE FUNCTION public._payroll_open(p_run uuid, p_rev int) RETURNS public.payroll_runs
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.payroll_runs;
BEGIN
  PERFORM public._payroll_need(true);
  SELECT * INTO _r FROM public.payroll_runs WHERE id = p_run FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '급여를 찾지 못했어요'; END IF;
  IF _r.status = '확정' THEN RAISE EXCEPTION '이미 확정한 급여예요. 확정을 풀거나, 보낸 뒤라면 「정정 명세서」로 고쳐 주세요' USING HINT = 'payroll_confirmed'; END IF;
  IF _r.rev IS DISTINCT FROM p_rev THEN RAISE EXCEPTION '보는 사이에 다른 사람이 고쳤어요. 다시 보고 눌러 주세요' USING HINT = 'payroll_changed'; END IF;
  RETURN _r;
END $$;

/** op: fix(줄 금액 고침, 이유) · calc(계산값으로) · itax(소득세 넣기) · add(그 달에만 주거나 빼는 것) · remove(더한 줄 지움) · memo · itax_last(지난달 소득세 그대로) */
CREATE OR REPLACE FUNCTION public.edit_payroll(p_run uuid, p_rev int, p jsonb) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.payroll_runs := public._payroll_open(p_run, p_rev); _op text := p->>'op'; _l public.payroll_slip_lines; _slip uuid; _i public.pay_items; _amt bigint := (p->>'amount')::bigint; _days numeric := (p->>'days')::numeric; _prev uuid; _x record; _emp uuid;
BEGIN
  IF _op IN ('fix', 'calc', 'remove') THEN
    SELECT l.* INTO _l FROM public.payroll_slip_lines l JOIN public.payroll_slips s ON s.id = l.slip_id WHERE l.id = (p->>'line_id')::uuid AND s.run_id = p_run FOR UPDATE OF l;
    IF NOT FOUND THEN RAISE EXCEPTION '고칠 줄을 찾지 못했어요' USING HINT = 'payroll_changed'; END IF;
    _slip := _l.slip_id;
  ELSE
    SELECT s.id INTO _slip FROM public.payroll_slips s WHERE s.id = (p->>'slip_id')::uuid AND s.run_id = p_run;
    IF _slip IS NULL AND coalesce(_op, '') NOT IN ('itax_last', 'itax_all') THEN RAISE EXCEPTION '고칠 사람을 찾지 못했어요' USING HINT = 'payroll_changed'; END IF;
  END IF;
  IF _op = 'fix' THEN
    IF _l.item_code = 'itax' THEN RAISE EXCEPTION '소득세는 소득세 칸에 넣어 주세요'; END IF;
    IF _amt IS NULL THEN RAISE EXCEPTION '금액을 넣어 주세요'; END IF;
    IF length(btrim(coalesce(p->>'reason', ''))) < 2 THEN RAISE EXCEPTION '고치는 이유를 적어 주세요'; END IF;
    IF _l.item_code = 'absent' THEN _amt := -abs(_amt); ELSIF _amt < 0 THEN RAISE EXCEPTION '0원보다 작은 금액은 넣을 수 없어요'; END IF;
    UPDATE public.payroll_slip_lines SET amount = _amt, fix_reason = left(btrim(p->>'reason'), 200) WHERE id = _l.id;
  ELSIF _op = 'calc' THEN
    UPDATE public.payroll_slip_lines SET amount = calc_amount, fix_reason = NULL WHERE id = _l.id;
  ELSIF _op = 'remove' THEN
    IF NOT _l.manual THEN RAISE EXCEPTION '전산이 셈한 줄은 지울 수 없어요. 금액을 고쳐 주세요'; END IF;
    DELETE FROM public.payroll_slip_lines WHERE id = _l.id;
  ELSIF _op = 'itax' THEN
    IF _amt IS NULL OR _amt < 0 THEN RAISE EXCEPTION '소득세를 0원 이상으로 넣어 주세요'; END IF;
    UPDATE public.payroll_slip_lines SET amount = _amt, calc_amount = _amt, filled = true WHERE slip_id = _slip AND item_code = 'itax';
  ELSIF _op = 'itax_all' THEN          -- 세무사가 준 금액을 한 번에: [{slip_id, amount}]
    IF jsonb_typeof(p->'rows') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'rows') = 0 THEN RAISE EXCEPTION '소득세를 넣은 사람이 없어요'; END IF;
    FOR _x IN SELECT (v->>'slip_id')::uuid AS id, (v->>'amount')::bigint AS amount FROM jsonb_array_elements(p->'rows') v LOOP
      IF _x.amount IS NULL OR _x.amount < 0 THEN RAISE EXCEPTION '소득세를 0원 이상으로 넣어 주세요'; END IF;
      IF NOT EXISTS (SELECT 1 FROM public.payroll_slips s WHERE s.id = _x.id AND s.run_id = p_run) THEN RAISE EXCEPTION '고칠 사람을 찾지 못했어요' USING HINT = 'payroll_changed'; END IF;
      UPDATE public.payroll_slip_lines SET amount = _x.amount, calc_amount = _x.amount, filled = true WHERE slip_id = _x.id AND item_code = 'itax';
      PERFORM public._payroll_build(_x.id);
    END LOOP;
  ELSIF _op = 'itax_last' THEN
    _prev := public._payroll_prev(p_run);
    IF _prev IS NULL THEN RAISE EXCEPTION '지난달 급여가 없어요'; END IF;
    UPDATE public.payroll_slip_lines l SET amount = o.amount, calc_amount = o.amount, filled = true FROM public.payroll_slips s, public.payroll_slips os, public.payroll_slip_lines o
     WHERE l.slip_id = s.id AND s.run_id = p_run AND l.item_code = 'itax' AND NOT l.filled AND os.run_id = _prev AND os.employee_id = s.employee_id AND o.slip_id = os.id AND o.item_code = 'itax' AND os.gross - os.tax_free = s.gross - s.tax_free AND os.terms_id = s.terms_id;
    FOR _x IN SELECT id FROM public.payroll_slips WHERE run_id = p_run LOOP PERFORM public._payroll_build(_x.id); END LOOP;
  ELSIF _op = 'add' THEN
    SELECT * INTO _i FROM public.pay_items WHERE code = p->>'code' AND how = '그때';
    IF NOT FOUND THEN RAISE EXCEPTION '더할 수 있는 항목이 아니에요'; END IF;
    IF _i.code = 'leave_pay' THEN
      IF _days IS NULL OR _days <= 0 OR _days > 60 THEN RAISE EXCEPTION '연차 날수를 넣어 주세요'; END IF;
      _amt := 0;
    ELSIF _amt IS NULL OR _amt <= 0 THEN RAISE EXCEPTION '금액을 넣어 주세요';
    ELSIF length(btrim(coalesce(p->>'name', ''))) < 2 AND _i.code IN ('other_pay', 'other_ded') THEN RAISE EXCEPTION '무엇인지 적어 주세요 (명세서에 찍혀요)'; END IF;
    INSERT INTO public.payroll_slip_lines (slip_id, item_code, seq, side, name, qty, unit, calc_amount, amount, manual, sort)
    SELECT _slip, _i.code, coalesce((SELECT max(l.seq) + 1 FROM public.payroll_slip_lines l WHERE l.slip_id = _slip AND l.item_code = _i.code), 0), _i.side, left(CASE WHEN btrim(coalesce(p->>'name', '')) <> '' THEN btrim(p->>'name') ELSE _i.name END, 60),
           CASE WHEN _i.code = 'leave_pay' THEN _days END, CASE WHEN _i.code = 'leave_pay' THEN '일' END, _amt, _amt, true, _i.sort;
  ELSIF _op = 'memo' THEN UPDATE public.payroll_slips SET memo = nullif(left(btrim(coalesce(p->>'memo', '')), 300), '') WHERE id = _slip;
  ELSE RAISE EXCEPTION '모르는 일이에요'; END IF;
  IF _slip IS NOT NULL THEN
    PERFORM public._payroll_build(_slip);
    SELECT employee_id INTO _emp FROM public.payroll_slips WHERE id = _slip;
  END IF;
  PERFORM public._payroll_sum(p_run);
  PERFORM public._payroll_say('줄 고침', _emp, p_run, concat_ws(' · ', CASE _op WHEN 'fix' THEN _l.name WHEN 'calc' THEN _l.name || ' 계산값으로' WHEN 'remove' THEN _l.name || ' 지움' WHEN 'itax' THEN '소득세' WHEN 'itax_all' THEN '소득세 ' || jsonb_array_length(p->'rows') || '명' WHEN 'itax_last' THEN '지난달 소득세 그대로' WHEN 'add' THEN _i.name || ' 더함' ELSE '한마디' END, nullif(btrim(coalesce(p->>'reason', '')), '')));
  RETURN (SELECT rev FROM public.payroll_runs WHERE id = p_run);
END $$;

/** 낼 세금·보험을 확정한 급여에서 다시 모은다 */
CREATE OR REPLACE FUNCTION public._payroll_remits_sync(p_company uuid, p_ins_month text, p_tax_month text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _half boolean := (SELECT withholding_cycle = '반기' FROM public.payroll_company_settings WHERE company_id = p_company); _t date := (p_tax_month || '-01')::date;
BEGIN
  INSERT INTO public.payroll_remits AS m (company_id, kind, base_month, due_on, employee_part, company_part)
  SELECT p_company, k.kind, CASE WHEN k.tax THEN p_tax_month ELSE p_ins_month END,
         public._loan_business_day(CASE WHEN NOT k.tax THEN ((p_ins_month || '-10')::date + interval '1 month')::date
           WHEN coalesce(_half, false) THEN CASE WHEN extract(month FROM _t) <= 6 THEN make_date(extract(year FROM _t)::int, 7, 10) ELSE make_date(extract(year FROM _t)::int + 1, 1, 10) END
           ELSE (_t + interval '1 month 9 days')::date END),
         coalesce(sum(l.amount) FILTER (WHERE l.item_code = ANY (k.emp)), 0), coalesce(sum(l.amount) FILTER (WHERE l.item_code = ANY (k.co)), 0)
    FROM (VALUES ('소득세', true, ARRAY['itax'], '{}'::text[]), ('지방소득세', true, ARRAY['ltax'], '{}'), ('국민연금', false, ARRAY['np'], ARRAY['np_co']), ('건강보험', false, ARRAY['hi', 'ltc'], ARRAY['hi_co', 'ltc_co']),
                 ('고용보험', false, ARRAY['ei'], ARRAY['ei_co']), ('산재보험', false, '{}'::text[], ARRAY['wc_co'])) k(kind, tax, emp, co)
    LEFT JOIN public.payroll_runs r ON r.company_id = p_company AND r.status = '확정' AND CASE WHEN k.tax THEN to_char(r.pay_date, 'YYYY-MM') = p_tax_month ELSE r.pay_month = p_ins_month END
    LEFT JOIN public.payroll_slips s ON s.run_id = r.id LEFT JOIN public.payroll_slip_lines l ON l.slip_id = s.id
   GROUP BY k.kind, k.tax
  ON CONFLICT (company_id, kind, base_month) DO UPDATE SET due_on = excluded.due_on, employee_part = excluded.employee_part, company_part = excluded.company_part;
  DELETE FROM public.payroll_remits m WHERE m.company_id = p_company AND m.base_month IN (p_ins_month, p_tax_month) AND m.employee_part = 0 AND m.company_part = 0 AND m.billed IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.payroll_payments y WHERE y.remit_id = m.id);
END $$;

CREATE OR REPLACE FUNCTION public.confirm_payroll(p_run uuid, p_rev int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.payroll_runs; _b jsonb;
BEGIN
  PERFORM public._payroll_need(true);
  SELECT * INTO _r FROM public.payroll_runs WHERE id = p_run FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '급여를 찾지 못했어요'; END IF;
  IF _r.status = '확정' THEN RETURN jsonb_build_object('already', true); END IF;
  IF _r.rev IS DISTINCT FROM p_rev THEN RAISE EXCEPTION '보는 사이에 금액이 바뀌었어요. 다시 보고 눌러 주세요' USING HINT = 'payroll_changed'; END IF;
  IF public._is_closed_date(_r.pay_date) THEN PERFORM public._close_refuse(_r.pay_date, '급여는'); END IF;
  IF _r.head_count = 0 THEN RAISE EXCEPTION '급여를 줄 사람이 없어요'; END IF;
  SELECT x INTO _b FROM jsonb_array_elements(public._payroll_checks(p_run)) x WHERE x->>'level' = 'block' LIMIT 1;
  IF _b IS NOT NULL THEN RAISE EXCEPTION '%', _b->>'text' USING HINT = 'payroll_blocked:' || (_b->>'key'); END IF;
  UPDATE public.payroll_runs SET status = '확정', confirmed_at = now(), confirmed_by_name = public._actor_name(auth.uid()), rev = rev + 1 WHERE id = p_run;
  PERFORM public._payroll_remits_sync(_r.company_id, _r.pay_month, to_char(_r.pay_date, 'YYYY-MM'));
  PERFORM public._payroll_say('확정', NULL, p_run, _r.pay_month);
  RETURN jsonb_build_object('already', false);
END $$;
CREATE OR REPLACE FUNCTION public.reopen_payroll(p_run uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.payroll_runs;
BEGIN
  PERFORM public._payroll_need(true);
  IF length(btrim(coalesce(p_reason, ''))) < 2 THEN RAISE EXCEPTION '확정을 푸는 이유를 적어 주세요'; END IF;
  SELECT * INTO _r FROM public.payroll_runs WHERE id = p_run AND kind = '급여' FOR UPDATE;
  IF _r.status IS DISTINCT FROM '확정' THEN RAISE EXCEPTION '확정한 급여가 아니에요'; END IF;
  IF public._is_closed_date(_r.pay_date) THEN PERFORM public._close_refuse(_r.pay_date, '급여는'); END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_slips s WHERE s.run_id = p_run AND s.issued_at IS NOT NULL) THEN RAISE EXCEPTION '명세서를 이미 보냈어요. 아직 아무도 안 봤으면 「거두기」를 먼저 하고, 봤으면 「정정 명세서」로 고쳐 주세요' USING HINT = 'payroll_issued'; END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_payments y JOIN public.payroll_slips s ON s.id = y.slip_id WHERE s.run_id = p_run) THEN RAISE EXCEPTION '이미 보낸 월급이 있어요. 이체 표시를 먼저 풀어 주세요' USING HINT = 'payroll_paid'; END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_payments y JOIN public.payroll_remits m ON m.id = y.remit_id WHERE m.company_id = _r.company_id
       AND ((m.kind IN ('소득세', '지방소득세') AND m.base_month = to_char(_r.pay_date, 'YYYY-MM')) OR (m.kind NOT IN ('소득세', '지방소득세') AND m.base_month = _r.pay_month))) THEN
    RAISE EXCEPTION '이 급여의 세금·보험을 이미 냈다고 적었어요. 그 표시를 먼저 풀어 주세요' USING HINT = 'payroll_paid'; END IF;
  UPDATE public.payroll_runs SET status = '작성중', confirmed_at = NULL, confirmed_by_name = NULL, rev = rev + 1 WHERE id = p_run;
  PERFORM public._payroll_remits_sync(_r.company_id, _r.pay_month, to_char(_r.pay_date, 'YYYY-MM'));
  PERFORM public._payroll_say('확정 풀기', NULL, p_run, btrim(p_reason));
END $$;

-- ═════════ 명세서 보내기 ═════════
/** 보낸다. 돌려주는 names 는 화면이 알림을 보낼 사람 (알림에는 금액을 안 넣는다) */
CREATE OR REPLACE FUNCTION public.issue_payslips(p_run uuid, p_slips uuid[] DEFAULT NULL, p_how text DEFAULT '사내 전산') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _names text[]; _n int;
BEGIN
  PERFORM public._payroll_need(true);
  IF p_how NOT IN ('사내 전산', '종이') THEN RAISE EXCEPTION '어떻게 줬는지 골라 주세요'; END IF;
  PERFORM 1 FROM public.payroll_runs WHERE id = p_run AND status = '확정' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '먼저 금액을 확정해 주세요'; END IF;
  WITH done AS (
    UPDATE public.payroll_slips s SET issued_at = now(), issued_how = p_how, issued_by_name = public._actor_name(auth.uid()) FROM public.employees e
     WHERE s.run_id = p_run AND s.issued_at IS NULL AND e.id = s.employee_id AND (p_slips IS NULL OR s.id = ANY (p_slips)) AND (p_how = '종이' OR (e.user_id IS NOT NULL AND e.is_active)) RETURNING s.emp_name)
  SELECT count(*)::int, array_agg(emp_name ORDER BY emp_name) INTO _n, _names FROM done;
  IF _n > 0 THEN PERFORM public._payroll_say('명세서 보냄', NULL, p_run, p_how || ' ' || _n || '명'); END IF;
  RETURN jsonb_build_object('count', _n, 'names', to_jsonb(coalesce(CASE WHEN p_how = '사내 전산' THEN _names END, '{}'::text[])),
    'left', (SELECT count(*) FROM public.payroll_slips s WHERE s.run_id = p_run AND s.issued_at IS NULL));
END $$;
CREATE OR REPLACE FUNCTION public.recall_payslips(p_run uuid, p_reason text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n int; _who text;
BEGIN
  PERFORM public._payroll_need(true);
  IF length(btrim(coalesce(p_reason, ''))) < 2 THEN RAISE EXCEPTION '거두는 이유를 적어 주세요'; END IF;
  PERFORM 1 FROM public.payroll_runs WHERE id = p_run AND kind = '급여' FOR UPDATE;
  SELECT s.emp_name INTO _who FROM public.payroll_slips s WHERE s.run_id = p_run AND (s.first_viewed_at IS NOT NULL OR s.issued_how = '종이') LIMIT 1;
  IF EXISTS (SELECT 1 FROM public.payroll_runs f WHERE f.parent_run_id = p_run) THEN RAISE EXCEPTION '정정 명세서를 이미 보내서 거둘 수 없어요' USING HINT = 'payroll_viewed'; END IF;
  IF _who IS NOT NULL THEN RAISE EXCEPTION '%님이 이미 받아 봤어요. 「정정 명세서」로 고쳐 주세요', _who USING HINT = 'payroll_viewed'; END IF;
  UPDATE public.payroll_slips SET issued_at = NULL, issued_how = NULL, issued_by_name = NULL WHERE run_id = p_run AND issued_at IS NOT NULL;
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n > 0 THEN PERFORM public._payroll_say('명세서 거둠', NULL, p_run, btrim(p_reason)); END IF;
  RETURN _n;
END $$;

/** 보낸 뒤 틀린 것: 원래 명세서는 그대로 두고 차이만 담은 정정 명세서를 만들어 바로 보낸다. lines = [{code, amount(고친 뒤 금액)}] */
CREATE OR REPLACE FUNCTION public.correct_payslip(p_slip uuid, p_lines jsonb, p_reason text, p_pay_date date, p_dry boolean DEFAULT true) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s public.payroll_slips; _r public.payroll_runs; _now jsonb; _x record; _fix jsonb := '[]'::jsonb; _run uuid; _new uuid; _g bigint; _f bigint; _d bigint; _c bigint; _bg bigint; _bd bigint; _how text; _lim bigint; _kids int;
BEGIN
  PERFORM public._payroll_need(true);
  SELECT * INTO _s FROM public.payroll_slips WHERE id = p_slip AND parent_slip_id IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '원래 명세서를 찾지 못했어요'; END IF;
  IF _s.issued_at IS NULL THEN RAISE EXCEPTION '아직 안 보낸 명세서예요. 확정을 풀고 고치면 돼요'; END IF;
  SELECT * INTO _r FROM public.payroll_runs WHERE id = _s.run_id;
  IF length(btrim(coalesce(p_reason, ''))) < 2 THEN RAISE EXCEPTION '고치는 이유를 적어 주세요 (본인에게 보여요)'; END IF;
  IF p_pay_date IS NULL OR p_pay_date < _r.pay_date THEN RAISE EXCEPTION '차액을 줄 날을 원래 월급날 뒤로 넣어 주세요'; END IF;
  IF public._is_closed_date(p_pay_date) THEN PERFORM public._close_refuse(p_pay_date, '급여는'); END IF;
  _now := public._payroll_amounts(p_slip);
  SELECT coalesce(t.children_u6, 0) INTO _kids FROM public.employee_pay_terms t WHERE t.id = _s.terms_id;
  FOR _x IN SELECT i.code, i.side, i.sort, i.tax_free, (v.e->>'amount')::bigint AS want, coalesce((_now->>i.code)::bigint, 0) AS was, v.e->>'code' AS asked,
                   coalesce((SELECT l.name FROM public.payroll_slip_lines l WHERE l.slip_id = p_slip AND l.item_code = i.code ORDER BY l.seq LIMIT 1), i.name) AS name
              FROM jsonb_array_elements(p_lines) v(e) LEFT JOIN public.pay_items i ON i.code = v.e->>'code' LOOP
    IF _x.code IS NULL THEN RAISE EXCEPTION '모르는 항목이에요'; END IF;
    IF _x.want IS NULL OR (_x.want < 0 AND _x.code <> 'absent') THEN RAISE EXCEPTION '금액을 다시 봐 주세요'; END IF;
    IF _x.want = _x.was OR _fix @> jsonb_build_array(jsonb_build_object('code', _x.code)) THEN CONTINUE; END IF;
    _lim := CASE WHEN _x.tax_free IS NULL THEN 0 ELSE coalesce((public._pay_rate(_x.tax_free, _r.company_id, (_r.pay_month || '-01')::date)).amount, 0) * CASE WHEN _x.tax_free = '비과세_보육' THEN _kids ELSE 1 END END;
    _fix := _fix || jsonb_build_object('code', _x.code, 'side', _x.side, 'name', _x.name, 'was', _x.was, 'want', _x.want, 'free', least(_x.want, _lim) - least(_x.was, _lim), 'sort', _x.sort);
  END LOOP;
  IF _fix = '[]'::jsonb THEN RAISE EXCEPTION '바뀐 금액이 없어요'; END IF;
  SELECT coalesce(sum(f.want - f.was) FILTER (WHERE f.side = '지급'), 0), coalesce(sum(f.want - f.was) FILTER (WHERE f.side = '공제'), 0), coalesce(sum(f.want - f.was) FILTER (WHERE f.side = '회사부담'), 0), coalesce(sum(f.free), 0) INTO _g, _d, _c, _f
    FROM jsonb_to_recordset(_fix) AS f(side text, was bigint, want bigint, free bigint);
  SELECT coalesce(sum((_now->>i.code)::bigint) FILTER (WHERE i.side = '지급'), 0), coalesce(sum((_now->>i.code)::bigint) FILTER (WHERE i.side = '공제'), 0) INTO _bg, _bd FROM public.pay_items i WHERE _now ? i.code;
  IF _bg + _g - _bd - _d < 0 THEN RAISE EXCEPTION '고친 뒤에 뗄 돈이 줄 돈보다 많아져요'; END IF;
  IF NOT coalesce(p_dry, true) THEN
    PERFORM public._payroll_lock(_r.company_id, _r.pay_month);
    INSERT INTO public.payroll_runs (company_id, pay_month, kind, parent_run_id, closing_id, closing_rev, pay_date, basis, status, confirmed_at, confirmed_by_name, note)
    VALUES (_r.company_id, _r.pay_month, '정정', _r.id, _r.closing_id, _r.closing_rev, p_pay_date, _r.basis, '확정', now(), public._actor_name(auth.uid()), left(btrim(p_reason), 300)) RETURNING id INTO _run;
    _how := CASE WHEN EXISTS (SELECT 1 FROM public.employees e WHERE e.id = _s.employee_id AND e.user_id IS NOT NULL AND e.is_active) THEN '사내 전산' ELSE '종이' END;
    INSERT INTO public.payroll_slips (run_id, employee_id, terms_id, parent_slip_id, emp_name, emp_no, birth_date, join_date, branch, job, kind, hourly_wage, monthly_hours, ordinary_pay, period_from, period_to, work_days, real_min, ot_min, night_min, hol_min, hol_over_min, absent_min,
      gross, tax_free, deducted, net, company_cost, memo, issued_at, issued_how, issued_by_name)
    VALUES (_run, _s.employee_id, _s.terms_id, p_slip, _s.emp_name, _s.emp_no, _s.birth_date, _s.join_date, _s.branch, _s.job, _s.kind, _s.hourly_wage, _s.monthly_hours, _s.ordinary_pay, _s.period_from, _s.period_to, _s.work_days, _s.real_min, _s.ot_min, _s.night_min, _s.hol_min, _s.hol_over_min, _s.absent_min,
      _g, _f, _d, _g - _d, _c, left(btrim(p_reason), 300), clock_timestamp(), _how, public._actor_name(auth.uid())) RETURNING id INTO _new;
    INSERT INTO public.payroll_slip_lines (slip_id, item_code, side, name, formula, calc_amount, amount, tax_free_amount, manual, sort)
    SELECT _new, f.code, f.side, f.name, '고치기 전 ' || public._won(f.was) || ' → 고친 뒤 ' || public._won(f.want), f.want - f.was, f.want - f.was, f.free, true, f.sort
      FROM jsonb_to_recordset(_fix) AS f(code text, side text, name text, was bigint, want bigint, free bigint, sort int);
    PERFORM public._payroll_sum(_run);
    PERFORM public._payroll_remits_sync(_r.company_id, _r.pay_month, to_char(p_pay_date, 'YYYY-MM'));
    PERFORM public._payroll_say('정정 명세서', _s.employee_id, _run, btrim(p_reason));
  END IF;
  RETURN jsonb_build_object('before', jsonb_build_object('gross', _bg, 'deducted', _bd, 'net', _bg - _bd), 'after', jsonb_build_object('gross', _bg + _g, 'deducted', _bd + _d, 'net', _bg + _g - _bd - _d), 'diff', _g - _d,
    'slip_id', _new, 'how', _how, 'name', _s.emp_name);
END $$;

/** 명세서 한 장 (법에서 정한 것 모두). 회사 부담은 넣지 않는다 */
CREATE OR REPLACE FUNCTION public._payslip_doc(p_slip uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH s AS (SELECT x.*, r.pay_month, r.pay_date, r.kind AS run_kind, r.note, c.company_name, c.ceo_name FROM public.payroll_slips x JOIN public.payroll_runs r ON r.id = x.run_id JOIN public.companies c ON c.id = r.company_id WHERE x.id = p_slip),
       b AS (SELECT CASE WHEN s.parent_slip_id IS NULL THEN '{}'::jsonb ELSE public._payroll_amounts(s.parent_slip_id, s.issued_at - interval '1 microsecond') END AS was FROM s),
       l AS (SELECT l.side, l.name, l.item_code, l.qty, l.unit, l.formula, l.amount, l.tax_free_amount, l.sort, l.seq, NULL::bigint AS was FROM public.payroll_slip_lines l, s WHERE l.slip_id = s.id AND s.parent_slip_id IS NULL AND l.side <> '회사부담' AND (l.amount <> 0 OR l.item_code = 'itax')
             UNION ALL
             SELECT i.side, coalesce((SELECT z.name FROM public.payroll_slip_lines z WHERE z.slip_id IN (s.id, s.parent_slip_id) AND z.item_code = i.code ORDER BY z.seq LIMIT 1), i.name), i.code, NULL, NULL, d.formula,
                    coalesce((b.was->>i.code)::bigint, 0) + coalesce(d.amount, 0), 0, i.sort, 0, coalesce((b.was->>i.code)::bigint, 0)
               FROM s CROSS JOIN b JOIN public.pay_items i ON i.side <> '회사부담' LEFT JOIN public.payroll_slip_lines d ON d.slip_id = s.id AND d.item_code = i.code
              WHERE s.parent_slip_id IS NOT NULL AND (b.was ? i.code OR d.id IS NOT NULL) AND (coalesce((b.was->>i.code)::bigint, 0) <> 0 OR coalesce(d.amount, 0) <> 0))
  SELECT jsonb_build_object('id', s.id, 'kind', s.run_kind, 'parent_id', s.parent_slip_id, 'reason', CASE WHEN s.run_kind = '정정' THEN s.note END, 'month', s.pay_month, 'pay_date', s.pay_date, 'company', s.company_name, 'ceo', s.ceo_name,
    'name', s.emp_name, 'emp_no', s.emp_no, 'birth', s.birth_date, 'join', s.join_date, 'branch', s.branch, 'job', s.job, 'period_from', s.period_from, 'period_to', s.period_to, 'hourly', s.hourly_wage, 'monthly_hours', s.monthly_hours, 'ordinary', s.ordinary_pay,
    'work_days', s.work_days, 'real_min', s.real_min, 'ot_min', s.ot_min, 'night_min', s.night_min, 'hol_min', s.hol_min, 'hol_over_min', s.hol_over_min, 'absent_min', s.absent_min,
    'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object('side', l.side, 'code', l.item_code, 'name', l.name, 'qty', l.qty, 'unit', l.unit, 'formula', l.formula, 'amount', l.amount, 'tax_free', l.tax_free_amount, 'was', l.was) ORDER BY l.sort, l.seq), '[]'::jsonb) FROM l),
    'gross', (SELECT coalesce(sum(l.amount), 0) FROM l WHERE l.side = '지급'), 'deducted', (SELECT coalesce(sum(l.amount), 0) FROM l WHERE l.side = '공제'),
    'net', (SELECT coalesce(sum(CASE l.side WHEN '지급' THEN l.amount ELSE -l.amount END), 0) FROM l), 'diff', CASE WHEN s.parent_slip_id IS NOT NULL THEN s.net END,
    'memo', CASE WHEN s.run_kind = '급여' THEN s.memo END, 'issued_at', s.issued_at, 'issued_how', s.issued_how, 'viewed_at', s.first_viewed_at,
    'question', s.question, 'question_at', s.question_at, 'answer', s.answer, 'answered_by', s.answered_by_name, 'answered_at', s.answered_at,
    'corrections', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'issued_at', z.issued_at) ORDER BY z.issued_at), '[]'::jsonb) FROM public.payroll_slips z WHERE z.parent_slip_id = s.id))
    FROM s
$$;
CREATE OR REPLACE FUNCTION public.payslip_view(p_slip uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _s public.payroll_slips;
BEGIN
  PERFORM public._payroll_need(false);
  SELECT * INTO _s FROM public.payroll_slips WHERE id = p_slip;
  IF NOT FOUND THEN RAISE EXCEPTION '명세서를 찾지 못했어요'; END IF;
  PERFORM public._payroll_say('명세서 봄', _s.employee_id, _s.run_id);
  RETURN public._payslip_doc(p_slip);
END $$;

-- 본인: 보낸 명세서만
CREATE OR REPLACE FUNCTION public.my_payslips() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', r.kind, 'month', r.pay_month, 'pay_date', r.pay_date, 'company', c.company_name, 'issued_at', s.issued_at, 'viewed', s.first_viewed_at IS NOT NULL, 'answered', s.answer IS NOT NULL) ORDER BY r.pay_month DESC, s.issued_at DESC), '[]'::jsonb)
    FROM public.payroll_slips s JOIN public.payroll_runs r ON r.id = s.run_id JOIN public.companies c ON c.id = r.company_id JOIN public.employees e ON e.id = s.employee_id
   WHERE e.user_id = auth.uid() AND public.is_staff(auth.uid()) AND s.issued_at IS NOT NULL AND r.status = '확정'
$$;
CREATE OR REPLACE FUNCTION public.my_payslip(p_slip uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.payroll_slips s SET first_viewed_at = coalesce(s.first_viewed_at, now()) FROM public.employees e
   WHERE s.id = p_slip AND e.id = s.employee_id AND e.user_id = auth.uid() AND public.is_staff(auth.uid()) AND s.issued_at IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION '내 명세서가 아니거나 아직 안 나온 명세서예요' USING HINT = 'payslip_none'; END IF;
  RETURN public._payslip_doc(p_slip);
END $$;
CREATE OR REPLACE FUNCTION public.send_payslip_question(p_slip uuid, p_question text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF length(btrim(coalesce(p_question, ''))) < 2 THEN RAISE EXCEPTION '무엇이 궁금한지 적어 주세요'; END IF;
  UPDATE public.payroll_slips s SET question = left(btrim(p_question), 500), question_at = now(), answer = NULL, answered_by_name = NULL, answered_at = NULL FROM public.employees e
   WHERE s.id = p_slip AND e.id = s.employee_id AND e.user_id = auth.uid() AND public.is_staff(auth.uid()) AND s.issued_at IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION '내 명세서가 아니에요' USING HINT = 'payslip_none'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.answer_payslip(p_slip uuid, p_answer text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n text;
BEGIN
  PERFORM public._payroll_need(true);
  IF length(btrim(coalesce(p_answer, ''))) < 2 THEN RAISE EXCEPTION '답을 적어 주세요'; END IF;
  UPDATE public.payroll_slips SET answer = left(btrim(p_answer), 500), answered_by_name = public._actor_name(auth.uid()), answered_at = now() WHERE id = p_slip AND question IS NOT NULL RETURNING emp_name INTO _n;
  IF _n IS NULL THEN RAISE EXCEPTION '물어본 것이 없어요'; END IF;
  RETURN _n;
END $$;

-- ═════════ 이체 · 세금보험 ═════════
/** 은행에 올릴 목록. 계좌번호를 푸는 곳이라 받을 때마다 기록한다 */
CREATE OR REPLACE FUNCTION public.payroll_transfer_list(p_run uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public._payroll_need(true);
  IF NOT EXISTS (SELECT 1 FROM public.payroll_runs WHERE id = p_run AND status = '확정') THEN RAISE EXCEPTION '먼저 금액을 확정해 주세요'; END IF;
  PERFORM public._payroll_say('이체 목록 받음', NULL, p_run);
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('slip_id', s.id, 'name', s.emp_name, 'amount', s.net, 'bank', a.bank_name, 'holder', a.holder, 'number', extensions.pgp_sym_decrypt(a.account_enc, public._pay_account_key())) ORDER BY s.emp_name), '[]'::jsonb)
            FROM public.payroll_slips s LEFT JOIN public.employee_pay_accounts a ON a.employee_id = s.employee_id
           WHERE s.run_id = p_run AND s.net > 0 AND NOT EXISTS (SELECT 1 FROM public.payroll_payments y WHERE y.slip_id = s.id));
END $$;
CREATE OR REPLACE FUNCTION public.mark_payroll_paid(p_run uuid, p_slips uuid[], p_on date, p_method text DEFAULT '은행') RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n int;
BEGIN
  PERFORM public._payroll_need(true);
  IF p_on IS NULL OR p_on > (now() AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '보낸 날을 다시 봐 주세요 (아직 안 보낸 날은 넣을 수 없어요)'; END IF;
  IF public._is_closed_date(p_on) THEN PERFORM public._close_refuse(p_on, '월급 이체는'); END IF;
  PERFORM 1 FROM public.payroll_runs WHERE id = p_run AND status = '확정' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '먼저 금액을 확정해 주세요'; END IF;
  INSERT INTO public.payroll_payments (slip_id, paid_on, amount, method, created_by_name)
  SELECT s.id, p_on, s.net, p_method, public._actor_name(auth.uid()) FROM public.payroll_slips s WHERE s.run_id = p_run AND s.net > 0 AND (p_slips IS NULL OR s.id = ANY (p_slips))
  ON CONFLICT (slip_id) WHERE slip_id IS NOT NULL DO NOTHING;
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n > 0 THEN PERFORM public._payroll_say('이체 표시', NULL, p_run, p_on || ' ' || _n || '명'); END IF;
  RETURN _n;
END $$;
CREATE OR REPLACE FUNCTION public.unmark_payroll_paid(p_run uuid, p_slips uuid[], p_reason text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n int; _d date;
BEGIN
  PERFORM public._payroll_need(true);
  IF length(btrim(coalesce(p_reason, ''))) < 2 THEN RAISE EXCEPTION '푸는 이유를 적어 주세요'; END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_payments y JOIN public.payroll_slips s ON s.id = y.slip_id WHERE s.run_id = p_run AND (p_slips IS NULL OR s.id = ANY (p_slips)) AND y.bank_transaction_id IS NOT NULL) THEN
    RAISE EXCEPTION '통장 거래와 이어진 이체예요. 통장·자금에서 짝을 먼저 풀어 주세요' USING HINT = 'payroll_bank'; END IF;
  SELECT max(y.paid_on) INTO _d FROM public.payroll_payments y JOIN public.payroll_slips s ON s.id = y.slip_id WHERE s.run_id = p_run AND (p_slips IS NULL OR s.id = ANY (p_slips)) AND public._is_closed_date(y.paid_on);
  IF _d IS NOT NULL THEN PERFORM public._close_refuse(_d, '월급 이체는'); END IF;
  DELETE FROM public.payroll_payments y USING public.payroll_slips s WHERE s.id = y.slip_id AND s.run_id = p_run AND (p_slips IS NULL OR s.id = ANY (p_slips));
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n > 0 THEN PERFORM public._payroll_say('이체 표시 풂', NULL, p_run, btrim(p_reason)); END IF;
  RETURN _n;
END $$;
/** 낼 돈 한 줄: 고지서 금액, 차이 이유, 낸 날. paid_on 을 비우면 「냈음」을 푼다 */
CREATE OR REPLACE FUNCTION public.save_payroll_remit(p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _m public.payroll_remits; _y public.payroll_payments; _on date := (p->>'paid_on')::date; _amt bigint;
BEGIN
  PERFORM public._payroll_need(true);
  SELECT * INTO _m FROM public.payroll_remits WHERE id = (p->>'id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '낼 돈을 찾지 못했어요'; END IF;
  UPDATE public.payroll_remits SET billed = (p->>'billed')::bigint, diff_note = nullif(left(btrim(coalesce(p->>'diff_note', '')), 300), '') WHERE id = _m.id RETURNING * INTO _m;
  SELECT * INTO _y FROM public.payroll_payments WHERE remit_id = _m.id;
  _amt := coalesce(_m.billed, _m.employee_part + _m.company_part);
  IF _y.bank_transaction_id IS NOT NULL THEN
    IF _on IS DISTINCT FROM _y.paid_on THEN RAISE EXCEPTION '통장 거래와 이어진 납부예요. 통장·자금에서 짝을 먼저 풀어 주세요' USING HINT = 'payroll_bank'; END IF;
    RETURN;
  END IF;
  IF _on > (now() AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '아직 오지 않은 날이에요'; END IF;
  IF _on IS NOT NULL AND public._is_closed_date(_on) AND _on IS DISTINCT FROM _y.paid_on THEN PERFORM public._close_refuse(_on, '세금·보험 납부는'); END IF;
  IF _y.paid_on IS NOT NULL AND public._is_closed_date(_y.paid_on) AND (_on IS DISTINCT FROM _y.paid_on OR _amt <> _y.amount) THEN PERFORM public._close_refuse(_y.paid_on, '세금·보험 납부는'); END IF;
  DELETE FROM public.payroll_payments WHERE id = _y.id;
  IF _on IS NOT NULL AND _amt > 0 THEN INSERT INTO public.payroll_payments (remit_id, paid_on, amount, method, created_by_name) VALUES (_m.id, _on, _amt, '은행', public._actor_name(auth.uid())); END IF;
  PERFORM public._payroll_say('세금·보험', NULL, NULL, _m.kind || ' ' || _m.base_month || CASE WHEN _on IS NULL THEN '' ELSE ' 냈음 ' || _on END);
END $$;

/** 통장 출금 짝짓기 (0146 의 bank_target_sources): 월급 한 번에, 한 사람 몫(급여 명단에 있는 사람에게만), 세금·보험. 제목에 이름·금액 없음 */
CREATE OR REPLACE FUNCTION public._bank_targets_payroll() RETURNS TABLE (ref_id uuid, kind text, title text, amount bigint, due_on date, company_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH open AS (SELECT s.id, s.net, r.id AS run_id, r.pay_month, r.pay_date, r.company_id, r.kind FROM public.payroll_slips s JOIN public.payroll_runs r ON r.id = s.run_id
                 WHERE r.status = '확정' AND s.net > 0 AND NOT EXISTS (SELECT 1 FROM public.payroll_payments y WHERE y.slip_id = s.id AND (y.bank_transaction_id IS NOT NULL OR y.method = '현금')))
  SELECT o.run_id, 'payroll', ltrim(split_part(o.pay_month, '-', 2), '0') || '월 월급' || CASE WHEN o.kind = '정정' THEN ' 정정분' ELSE '' END || ' 한 번에', sum(o.net)::bigint, o.pay_date, o.company_id FROM open o GROUP BY o.run_id, o.pay_month, o.kind, o.pay_date, o.company_id
  UNION ALL
  SELECT o.id, 'payroll', ltrim(split_part(o.pay_month, '-', 2), '0') || '월 월급 한 사람 몫', o.net, o.pay_date, o.company_id FROM open o WHERE public._can_view_payroll()
  UNION ALL
  SELECT m.id, 'payroll_remit', ltrim(split_part(m.base_month, '-', 2), '0') || '월분 ' || m.kind, coalesce(m.billed, m.employee_part + m.company_part), m.due_on, m.company_id FROM public.payroll_remits m
   WHERE coalesce(m.billed, m.employee_part + m.company_part) > 0 AND NOT EXISTS (SELECT 1 FROM public.payroll_payments y WHERE y.remit_id = m.id AND y.bank_transaction_id IS NOT NULL)
$$;
CREATE OR REPLACE FUNCTION public._bank_target_apply_payroll(p_ref uuid, p_tx uuid, p_amount bigint, p_undo boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _on date; _want bigint; _ids uuid[]; _m public.payroll_remits; _co uuid;
BEGIN
  IF p_undo THEN
    -- 손으로 「보냈어요」를 눌러 둔 것은 그 표시만 남기고, 통장에서만 생긴 것은 지운다
    UPDATE public.payroll_payments y SET bank_transaction_id = NULL WHERE y.bank_transaction_id = p_tx AND y.by_hand AND (y.remit_id = p_ref OR y.slip_id IN (SELECT s.id FROM public.payroll_slips s WHERE s.id = p_ref OR s.run_id = p_ref));
    DELETE FROM public.payroll_payments y WHERE y.bank_transaction_id = p_tx AND NOT y.by_hand AND (y.remit_id = p_ref OR y.slip_id IN (SELECT s.id FROM public.payroll_slips s WHERE s.id = p_ref OR s.run_id = p_ref));
    PERFORM public._payroll_say('통장 짝 풂', NULL, NULL);
    RETURN;
  END IF;
  SELECT t.tx_date INTO _on FROM public.bank_transactions t WHERE t.id = p_tx;
  IF _on IS NULL THEN RAISE EXCEPTION '통장 거래를 찾지 못했어요'; END IF;
  SELECT * INTO _m FROM public.payroll_remits WHERE id = p_ref FOR UPDATE;
  IF _m.id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.payroll_payments y WHERE y.remit_id = p_ref AND y.bank_transaction_id IS NOT NULL) THEN RAISE EXCEPTION '이미 다른 출금과 이어졌어요'; END IF;
    UPDATE public.payroll_remits SET billed = p_amount WHERE id = p_ref AND coalesce(billed, employee_part + company_part) <> p_amount;
    INSERT INTO public.payroll_payments (remit_id, paid_on, amount, method, by_hand, bank_transaction_id, created_by_name) VALUES (p_ref, _on, p_amount, '은행', false, p_tx, public._actor_name(auth.uid()))
    ON CONFLICT (remit_id) WHERE remit_id IS NOT NULL DO UPDATE SET bank_transaction_id = excluded.bank_transaction_id, paid_on = excluded.paid_on, amount = excluded.amount;
  ELSE
    PERFORM 1 FROM public.payroll_runs r WHERE r.id = p_ref OR r.id = (SELECT s.run_id FROM public.payroll_slips s WHERE s.id = p_ref) FOR UPDATE;
    SELECT array_agg(s.id), sum(s.net) INTO _ids, _want FROM public.payroll_slips s JOIN public.payroll_runs r ON r.id = s.run_id WHERE (s.id = p_ref OR s.run_id = p_ref) AND r.status = '확정' AND s.net > 0
       AND NOT EXISTS (SELECT 1 FROM public.payroll_payments y WHERE y.slip_id = s.id AND (y.bank_transaction_id IS NOT NULL OR y.method = '현금'));
    IF _ids IS NULL THEN RAISE EXCEPTION '이미 이어졌거나 확정이 풀린 월급이에요'; END IF;
    IF _want <> p_amount THEN RAISE EXCEPTION '통장 금액이 전산의 월급 합계와 달라요. 급여 담당에게 확인해 주세요' USING HINT = 'payroll_amount'; END IF;
    INSERT INTO public.payroll_payments (slip_id, paid_on, amount, method, by_hand, bank_transaction_id, created_by_name) SELECT s.id, _on, s.net, '은행', false, p_tx, public._actor_name(auth.uid()) FROM public.payroll_slips s WHERE s.id = ANY (_ids)
    ON CONFLICT (slip_id) WHERE slip_id IS NOT NULL DO UPDATE SET bank_transaction_id = excluded.bank_transaction_id, paid_on = excluded.paid_on;
  END IF;
  PERFORM public._payroll_say('통장 짝', NULL, NULL);
END $$;
DO $$ BEGIN
  IF to_regclass('public.bank_target_sources') IS NOT NULL THEN
    EXECUTE $q$INSERT INTO public.bank_target_sources (key, label) VALUES ('payroll', '월급·세금보험') ON CONFLICT (key) DO NOTHING$q$;
  END IF;
END $$;

-- ═════════ 세무사 금액과 맞춰 보기 · 대장 ═════════
CREATE OR REPLACE FUNCTION public.save_payroll_compare(p_run uuid, p_rows jsonb, p_fill_tax boolean DEFAULT false) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.payroll_runs; _x jsonb; _n int := 0; _s uuid; _t int := 0;
BEGIN
  PERFORM public._payroll_need(true);
  SELECT * INTO _r FROM public.payroll_runs WHERE id = p_run AND kind = '급여' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '급여를 찾지 못했어요'; END IF;
  FOR _x IN SELECT v FROM jsonb_array_elements(p_rows) v LOOP
    SELECT s.id INTO _s FROM public.payroll_slips s WHERE s.run_id = p_run AND s.employee_id = (_x->>'employee_id')::uuid;
    IF _s IS NULL THEN RAISE EXCEPTION '이 급여에 없는 사람이 섞였어요'; END IF;
    IF _x->'amounts' IS NULL OR _x->'amounts' = '{}'::jsonb THEN DELETE FROM public.payroll_compare WHERE run_id = p_run AND employee_id = (_x->>'employee_id')::uuid;
    ELSE
      INSERT INTO public.payroll_compare (run_id, employee_id, amounts, reason, by_name) VALUES (p_run, (_x->>'employee_id')::uuid, _x->'amounts', nullif(left(btrim(coalesce(_x->>'reason', '')), 300), ''), public._actor_name(auth.uid()))
      ON CONFLICT (run_id, employee_id) DO UPDATE SET amounts = excluded.amounts, reason = excluded.reason, by_name = excluded.by_name, updated_at = now();
    END IF;
    IF p_fill_tax AND _r.status = '작성중' AND (_x->'amounts'->>'itax') IS NOT NULL THEN
      UPDATE public.payroll_slip_lines SET amount = (_x->'amounts'->>'itax')::bigint, calc_amount = (_x->'amounts'->>'itax')::bigint, filled = true WHERE slip_id = _s AND item_code = 'itax';
      PERFORM public._payroll_build(_s); _t := _t + 1;
    END IF;
    _n := _n + 1;
  END LOOP;
  IF _t > 0 THEN PERFORM public._payroll_sum(p_run); END IF;
  PERFORM public._payroll_say('세무사 금액 넣음', NULL, p_run, _n || '명');
  RETURN _n;
END $$;
/** 사람별 엑셀·임금대장을 내려받을 때 남기는 기록 */
CREATE OR REPLACE FUNCTION public.log_payroll_export(p_run uuid, p_what text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public._payroll_need(false);
  PERFORM public._payroll_say('엑셀 받음', NULL, p_run, left(p_what, 60));
END $$;

/** 급여 화면이 읽는 하나: 회사·달 */
CREATE OR REPLACE FUNCTION public.payroll_month(p_company uuid, p_month text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.payroll_runs; _prev uuid; _set public.payroll_company_settings; _c public.work_closings; _changed uuid[];
BEGIN
  PERFORM public._payroll_need(false);
  SELECT * INTO _r FROM public.payroll_runs WHERE company_id = p_company AND pay_month = p_month AND kind = '급여';
  SELECT * INTO _set FROM public.payroll_company_settings WHERE company_id = p_company;
  SELECT * INTO _c FROM public.work_closings WHERE pay_month = p_month;
  _prev := public._payroll_prev(_r.id); _changed := ARRAY(SELECT public._payroll_changed(_r.id));
  RETURN jsonb_build_object('company', (SELECT jsonb_build_object('id', c.id, 'name', c.company_name) FROM public.companies c WHERE c.id = p_company), 'month', p_month, 'can', public._can_manage_payroll(),
    'settings', CASE WHEN _set.company_id IS NOT NULL THEN to_jsonb(_set) - 'updated_by_name' - 'updated_at' END, 'pay_date', coalesce(_r.pay_date, public._payroll_pay_date(p_company, p_month)),
    'work', jsonb_build_object('status', coalesce(_c.status, '아직'), 'from', _c.period_from, 'to', _c.period_to, 'by', _c.confirmed_by_name, 'at', _c.confirmed_at),
    'no_terms', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.employee_id, 'name', p.name) ORDER BY p.name), '[]'::jsonb) FROM public._payroll_people(p_month, _c.id) p WHERE p.terms_id IS NULL AND (p.company_id IS NULL OR p.company_id = p_company)),
    'run', CASE WHEN _r.id IS NOT NULL THEN to_jsonb(_r) END,
    'prev_month', (SELECT x.pay_month FROM public.payroll_runs x WHERE x.id = _prev),
    'checks', CASE WHEN _r.status = '작성중' THEN public._payroll_checks(_r.id) ELSE '[]'::jsonb END,
    'slips', (SELECT coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('changed', s.id = ANY (_changed), 'prev', CASE WHEN o.id IS NOT NULL THEN public._payroll_amounts(o.id, o.issued_at) END, 'prev_net', o.net,
                  'user', e.user_id IS NOT NULL AND e.is_active, 'bank', CASE WHEN a.employee_id IS NOT NULL THEN a.bank_name || ' ' || a.account_masked END,
                  'lines', (SELECT coalesce(jsonb_agg(to_jsonb(l) - 'slip_id' ORDER BY l.sort, l.seq), '[]'::jsonb) FROM public.payroll_slip_lines l WHERE l.slip_id = s.id),
                  'paid', (SELECT jsonb_build_object('on', y.paid_on, 'method', y.method, 'bank', y.bank_transaction_id IS NOT NULL) FROM public.payroll_payments y WHERE y.slip_id = s.id),
                  'compare', (SELECT jsonb_build_object('amounts', k.amounts, 'reason', k.reason) FROM public.payroll_compare k WHERE k.run_id = _r.id AND k.employee_id = s.employee_id)) ORDER BY s.emp_name), '[]'::jsonb)
                FROM public.payroll_slips s JOIN public.employees e ON e.id = s.employee_id LEFT JOIN public.payroll_slips o ON o.run_id = _prev AND o.employee_id = s.employee_id LEFT JOIN public.employee_pay_accounts a ON a.employee_id = s.employee_id WHERE s.run_id = _r.id),
    'fixes', (SELECT coalesce(jsonb_agg(jsonb_build_object('run_id', f.id, 'slip_id', s.id, 'parent', s.parent_slip_id, 'name', s.emp_name, 'reason', f.note, 'pay_date', f.pay_date, 'net', s.net, 'issued_at', s.issued_at, 'viewed_at', s.first_viewed_at,
                  'paid', (SELECT jsonb_build_object('on', y.paid_on, 'method', y.method, 'bank', y.bank_transaction_id IS NOT NULL) FROM public.payroll_payments y WHERE y.slip_id = s.id)) ORDER BY s.issued_at), '[]'::jsonb)
                FROM public.payroll_runs f JOIN public.payroll_slips s ON s.run_id = f.id WHERE f.parent_run_id = _r.id),
    'remits', (SELECT coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('paid_on', y.paid_on, 'paid_amount', y.amount, 'bank', y.bank_transaction_id IS NOT NULL) ORDER BY m.due_on, array_position(ARRAY['소득세', '지방소득세', '국민연금', '건강보험', '고용보험', '산재보험'], m.kind)), '[]'::jsonb)
                 FROM public.payroll_remits m LEFT JOIN public.payroll_payments y ON y.remit_id = m.id WHERE m.company_id = p_company AND ((m.kind NOT IN ('소득세', '지방소득세') AND m.base_month = p_month) OR (m.kind IN ('소득세', '지방소득세') AND m.base_month = to_char(coalesce(_r.pay_date, public._payroll_pay_date(p_company, p_month)), 'YYYY-MM')))),
    'log', (SELECT coalesce(jsonb_agg(jsonb_build_object('at', g.at, 'who', g.actor_name, 'action', g.action, 'note', g.note) ORDER BY g.id DESC), '[]'::jsonb) FROM (SELECT * FROM public.payroll_log l WHERE l.run_id = _r.id AND l.action <> '명세서 봄' ORDER BY l.id DESC LIMIT 60) g));
END $$;
/** 회사마다 달 목록 (금액 없음) */
CREATE OR REPLACE FUNCTION public.payroll_months() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public._payroll_need(false);
  RETURN jsonb_build_object('level', public._payroll_level(),
    'companies', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.company_name, 'first_month', s.first_month) ORDER BY s.company_id IS NULL, c.is_default DESC, c.sort_order, c.company_name), '[]'::jsonb) FROM public.companies c LEFT JOIN public.payroll_company_settings s ON s.company_id = c.id),
    'runs', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'company_id', r.company_id, 'month', r.pay_month, 'status', r.status, 'pay_date', r.pay_date, 'people', r.head_count,
               'issued', (SELECT count(*) FROM public.payroll_slips s WHERE s.run_id = r.id AND s.issued_at IS NOT NULL), 'unpaid', (SELECT count(*) FROM public.payroll_slips s WHERE s.run_id = r.id AND s.net > 0 AND NOT EXISTS (SELECT 1 FROM public.payroll_payments y WHERE y.slip_id = s.id)),
               'questions', (SELECT count(*) FROM public.payroll_slips s WHERE s.run_id = r.id AND s.question IS NOT NULL AND s.answer IS NULL),
               'compared', (SELECT count(*) FROM public.payroll_compare k WHERE k.run_id = r.id)) ORDER BY r.pay_month DESC), '[]'::jsonb) FROM public.payroll_runs r WHERE r.kind = '급여'));
END $$;

/** 세무·마감 담당에게는 이름 없는 합계만. 한 지점이 3명보다 적으면 그 사람 월급이 드러나므로 지점을 나누지 않는다 */
CREATE OR REPLACE FUNCTION public.payroll_totals(p_from date, p_to date)
RETURNS TABLE (payroll_run_id uuid, company_id uuid, branch text, pay_month date, pay_date date, headcount int, gross bigint, nontax bigint, income_tax bigint, local_tax bigint, emp_insurance bigint, co_insurance bigint, other_deduct bigint, net bigint, confirmed_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
#variable_conflict use_column
BEGIN
  IF NOT (public._can_view_accounting() OR public._can_view_payroll()) THEN RAISE EXCEPTION '급여 합계를 볼 권한이 없어요'; END IF;
  RETURN QUERY
  WITH b AS (SELECT s.run_id, CASE WHEN bool_or(z.n < 3) OVER (PARTITION BY s.run_id) THEN NULL ELSE s.branch END AS br, s.id, s.gross, s.tax_free, s.deducted, s.net
               FROM public.payroll_slips s JOIN (SELECT x.run_id, x.branch, count(*) AS n FROM public.payroll_slips x GROUP BY 1, 2) z ON z.run_id = s.run_id AND z.branch IS NOT DISTINCT FROM s.branch),
       l AS (SELECT l.slip_id, sum(l.amount) FILTER (WHERE l.item_code = 'itax') AS it, sum(l.amount) FILTER (WHERE l.item_code = 'ltax') AS lt, sum(l.amount) FILTER (WHERE l.item_code IN ('np', 'hi', 'ltc', 'ei')) AS ei, sum(l.amount) FILTER (WHERE l.side = '회사부담') AS co
               FROM public.payroll_slip_lines l GROUP BY 1)
  SELECT r.id, r.company_id, b.br, (r.pay_month || '-01')::date, r.pay_date, count(*)::int, sum(b.gross)::bigint, sum(b.tax_free)::bigint, coalesce(sum(l.it), 0)::bigint, coalesce(sum(l.lt), 0)::bigint, coalesce(sum(l.ei), 0)::bigint, coalesce(sum(l.co), 0)::bigint,
         (sum(b.deducted) - coalesce(sum(l.it), 0) - coalesce(sum(l.lt), 0) - coalesce(sum(l.ei), 0))::bigint, sum(b.net)::bigint, r.confirmed_at
    FROM public.payroll_runs r JOIN b ON b.run_id = r.id LEFT JOIN l ON l.slip_id = b.id WHERE r.status = '확정' AND r.pay_date BETWEEN p_from AND p_to GROUP BY r.id, b.br ORDER BY r.pay_date, r.id, b.br;
END $$;

-- ═════════ 월급날 순서 (payday) — subject = 2027-01, company = 사업자 ═════════
INSERT INTO public.flow_kinds (key, title, sort) VALUES ('payday', '월급날', 20) ON CONFLICT (key) DO NOTHING;
CREATE OR REPLACE FUNCTION public._flow_can_payday(p_write boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT CASE WHEN p_write THEN public._can_manage_payroll() ELSE public._can_view_payroll() END $$;
CREATE OR REPLACE FUNCTION public._flow_suggest_payday() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('subject', z.m, 'title', to_char((z.m || '-01')::date, 'FMMM"월 월급"') || CASE WHEN (SELECT count(*) FROM public.payroll_company_settings) > 1 THEN ' · ' || z.name ELSE '' END, 'company', z.company_id, 'due_on', z.d) ORDER BY z.d, z.name), '[]'::jsonb)
    FROM (SELECT s.company_id, c.company_name AS name, to_char(g.m, 'YYYY-MM') AS m, public._payroll_pay_date(s.company_id, to_char(g.m, 'YYYY-MM')) AS d
            FROM public.payroll_company_settings s JOIN public.companies c ON c.id = s.company_id
            CROSS JOIN LATERAL generate_series(greatest((s.first_month || '-01')::date, (date_trunc('month', now()) - interval '3 months')::date)::timestamp, date_trunc('month', now() AT TIME ZONE 'Asia/Seoul'), interval '1 month') g(m)) z
   WHERE z.d <= (now() AT TIME ZONE 'Asia/Seoul')::date + 12
     AND NOT EXISTS (SELECT 1 FROM public.payroll_runs r WHERE r.company_id = z.company_id AND r.pay_month = z.m AND r.kind = '급여' AND r.status = '확정'
                       AND NOT EXISTS (SELECT 1 FROM public.payroll_slips x WHERE x.run_id = r.id AND (x.issued_at IS NULL OR (x.net > 0 AND NOT EXISTS (SELECT 1 FROM public.payroll_payments y WHERE y.slip_id = x.id)))))
$$;
CREATE OR REPLACE FUNCTION public._flow_facts_payday(p_subject text, p_company uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.payroll_runs; _c public.work_closings; _set boolean; _chk jsonb := '[]'::jsonb; _block jsonb; _done boolean; _n int := 0; _noissue int := 0; _noacc int := 0; _unread int := 0; _unpaid int := 0; _changed int := 0; _remit int := 0; _due date; _url text;
BEGIN
  IF p_subject !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' THEN RAISE EXCEPTION '몇 월 월급인지 알 수 없어요'; END IF;
  IF p_company IS NULL THEN RAISE EXCEPTION '어느 사업자 월급인지 골라 주세요'; END IF;
  _url := '/payroll?company=' || p_company || '&month=' || p_subject;
  _set := EXISTS (SELECT 1 FROM public.payroll_company_settings s WHERE s.company_id = p_company);
  SELECT * INTO _c FROM public.work_closings WHERE pay_month = p_subject;
  SELECT * INTO _r FROM public.payroll_runs WHERE company_id = p_company AND pay_month = p_subject AND kind = '급여';
  _done := coalesce(_r.status = '확정', false);
  IF _r.id IS NOT NULL THEN
    IF NOT _done THEN _chk := public._payroll_checks(_r.id); END IF;
    SELECT count(*), count(*) FILTER (WHERE s.issued_at IS NULL), count(*) FILTER (WHERE s.issued_at IS NULL AND NOT (e.user_id IS NOT NULL AND e.is_active)), count(*) FILTER (WHERE s.issued_at IS NOT NULL AND s.issued_how = '사내 전산' AND s.first_viewed_at IS NULL),
           count(*) FILTER (WHERE s.net > 0 AND NOT EXISTS (SELECT 1 FROM public.payroll_payments y WHERE y.slip_id = s.id))
      INTO _n, _noissue, _noacc, _unread, _unpaid FROM public.payroll_slips s JOIN public.employees e ON e.id = s.employee_id WHERE s.run_id = _r.id;
    SELECT count(*) INTO _changed FROM public._payroll_changed(_r.id);
    SELECT count(*), min(m.due_on) INTO _remit, _due FROM public.payroll_remits m WHERE m.company_id = p_company AND NOT EXISTS (SELECT 1 FROM public.payroll_payments y WHERE y.remit_id = m.id)
       AND ((m.kind NOT IN ('소득세', '지방소득세') AND m.base_month = p_subject) OR (m.kind IN ('소득세', '지방소득세') AND m.base_month = to_char(_r.pay_date, 'YYYY-MM')));
  END IF;
  -- 같은 까닭은 한 줄로 (사람마다 한 줄이면 길어진다)
  SELECT coalesce(jsonb_agg(jsonb_build_object('text', CASE WHEN z.n = 1 THEN z.t ELSE z.t || ' 외 ' || (z.n - 1) || '건' END, 'url', coalesce(z.u, _url))), '[]'::jsonb) INTO _block
    FROM (SELECT min(x->>'text') AS t, min(x->>'url') AS u, count(*) AS n FROM jsonb_array_elements(_chk) x WHERE x->>'level' = 'block' GROUP BY x->>'key') z;
  RETURN jsonb_build_array(
    jsonb_build_object('key', 'work', 'kind', 'auto', 'done', _done OR coalesce(_c.status = '확정', false), 'facts', jsonb_build_object('rev', _c.rev),
      'blocked', CASE WHEN NOT _set THEN jsonb_build_array(jsonb_build_object('text', '월급날과 시작하는 달을 먼저 정해 주세요', 'url', '/payroll?tab=rates&company=' || p_company)) ELSE '[]'::jsonb END),
    jsonb_build_object('key', 'lines', 'kind', 'confirm', 'done', _done, 'facts', jsonb_build_object('people', _n, 'changed', _changed, 'left', jsonb_array_length(_block), 'rev', _r.rev, 'made', _r.id IS NOT NULL, 'first', _r.id IS NOT NULL AND public._payroll_prev(_r.id) IS NULL),
      'blocked', CASE WHEN _r.id IS NULL THEN jsonb_build_array(jsonb_build_object('text', '아직 계산하기 전이에요. 급여대장에서 「계산하기」를 눌러 주세요', 'url', _url)) ELSE _block END),
    jsonb_build_object('key', 'confirm', 'kind', 'action', 'done', _done, 'facts', jsonb_build_object('people', _n, 'pay_date', _r.pay_date),
      'blocked', CASE WHEN _done THEN '[]'::jsonb ELSE _block END),
    jsonb_build_object('key', 'issue', 'kind', 'action', 'done', _done AND _n > 0 AND _noissue = 0, 'facts', jsonb_build_object('left', _noissue, 'paper', _noacc, 'unread', _unread)),
    jsonb_build_object('key', 'pay', 'kind', 'action', 'done', _done AND _n > 0 AND _unpaid = 0, 'facts', jsonb_build_object('left', _unpaid, 'pay_date', _r.pay_date)),
    jsonb_build_object('key', 'remit', 'kind', 'outside', 'facts', jsonb_build_object('left', _remit, 'due', _due)));
END $$;

INSERT INTO public.due_sources (key, sort) VALUES ('payroll', 60) ON CONFLICT (key) DO NOTHING;
CREATE OR REPLACE FUNCTION public._due_feed_payroll(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH who AS (SELECT coalesce(array_agg(v.user_id), '{}'::uuid[]) AS u FROM public.payroll_viewers v WHERE public.is_staff(v.user_id)),
       days AS (SELECT s.company_id, c.company_name, to_char(g.m, 'YYYY-MM') AS m, public._payroll_pay_date(s.company_id, to_char(g.m, 'YYYY-MM')) AS d
                  FROM public.payroll_company_settings s JOIN public.companies c ON c.id = s.company_id
                  CROSS JOIN LATERAL generate_series(greatest((s.first_month || '-01')::date, (date_trunc('month', p_today) - interval '2 months')::date)::timestamp, date_trunc('month', p_until::timestamp), interval '1 month') g(m))
  SELECT 'day|' || x.company_id || '|' || x.m, 'staff', who.u, '급여', '월급날 · ' || x.company_name, coalesce(r.pay_date, x.d), '/payroll?company=' || x.company_id || '&month=' || x.m
    FROM days x CROSS JOIN who LEFT JOIN public.payroll_runs r ON r.company_id = x.company_id AND r.pay_month = x.m AND r.kind = '급여'
   WHERE coalesce(r.pay_date, x.d) <= p_until AND NOT (coalesce(r.status = '확정', false) AND NOT EXISTS (SELECT 1 FROM public.payroll_slips s WHERE s.run_id = r.id AND s.net > 0 AND NOT EXISTS (SELECT 1 FROM public.payroll_payments y WHERE y.slip_id = s.id)))
  UNION ALL
  SELECT 'remit|' || m.company_id || '|' || m.tax || '|' || m.due_on, 'staff', who.u, '급여', CASE WHEN m.tax THEN '원천세(소득세·지방소득세) 내는 날 · ' ELSE '4대보험 내는 날 · ' END || c.company_name, m.due_on, '/payroll?tab=remits&company=' || m.company_id
         || coalesce('&month=' || (SELECT max(r.pay_month) FROM public.payroll_runs r WHERE r.company_id = m.company_id AND r.status = '확정' AND CASE WHEN m.tax THEN to_char(r.pay_date, 'YYYY-MM') ELSE r.pay_month END = m.base), '')
    FROM (SELECT y.company_id, y.kind IN ('소득세', '지방소득세') AS tax, y.due_on, min(y.base_month) AS base FROM public.payroll_remits y WHERE y.due_on <= p_until AND coalesce(y.billed, y.employee_part + y.company_part) > 0
             AND NOT EXISTS (SELECT 1 FROM public.payroll_payments z WHERE z.remit_id = y.id) GROUP BY 1, 2, 3) m JOIN public.companies c ON c.id = m.company_id CROSS JOIN who
$$;

DO $$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['_work_month_locked(text)', '_pay_terms_used(uuid)', '_won(numeric)', '_min_text(int)', '_payroll_pay_date(uuid,text)', '_payroll_put(uuid,text,bigint,numeric,text,text)', '_payroll_build(uuid)', '_payroll_sum(uuid)', '_payroll_lock(uuid,text)',
    '_payroll_people(text,uuid)', '_payroll_amounts(uuid,timestamptz)', '_payroll_prev(uuid)', '_payroll_changed(uuid)', '_payroll_checks(uuid)', '_payroll_open(uuid,int)', '_payroll_remits_sync(uuid,text,text)', '_payslip_doc(uuid)', '_bank_targets_payroll()',
    '_bank_target_apply_payroll(uuid,uuid,bigint,boolean)', '_flow_can_payday(boolean)', '_flow_suggest_payday()', '_flow_facts_payday(text,uuid)', '_due_feed_payroll(date,date)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon, authenticated';
  END LOOP;
  FOREACH f IN ARRAY ARRAY['prepare_payroll(uuid,text,date,text)', 'edit_payroll(uuid,int,jsonb)', 'confirm_payroll(uuid,int)', 'reopen_payroll(uuid,text)', 'issue_payslips(uuid,uuid[],text)', 'recall_payslips(uuid,text)', 'correct_payslip(uuid,jsonb,text,date,boolean)', 'payslip_view(uuid)',
    'my_payslips()', 'my_payslip(uuid)', 'send_payslip_question(uuid,text)', 'answer_payslip(uuid,text)', 'payroll_transfer_list(uuid)', 'mark_payroll_paid(uuid,uuid[],date,text)', 'unmark_payroll_paid(uuid,uuid[],text)', 'save_payroll_remit(jsonb)', 'save_payroll_compare(uuid,jsonb,boolean)',
    'log_payroll_export(uuid,text)', 'payroll_month(uuid,text)', 'payroll_months()', 'payroll_totals(date,date)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated';
  END LOOP;
END $$;

-- 급여를 전산에서 하는 사업자의 원천세 기한은 급여(_due_feed_payroll)가 알린다. 세금 달력(0144)이 같은 날을 또 알리지 않게 뺀다
CREATE OR REPLACE FUNCTION public._due_feed_tax(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH a AS (
    SELECT s.rule_key, s.due_on, s.title, c.company_name AS co FROM public._tax_schedule(p_today - 90, p_until) s LEFT JOIN public.companies c ON c.id = s.company_id
     WHERE NOT s.alt
       AND NOT (s.rule_key = 'withholding' AND EXISTS (SELECT 1 FROM public.payroll_company_settings k WHERE k.company_id = s.company_id AND k.first_month <= to_char(s.due_on - interval '1 month', 'YYYY-MM')))
       AND NOT EXISTS (SELECT 1 FROM public.tax_tasks t WHERE t.rule_key = s.rule_key AND t.period_key = s.period_key AND t.company_id IS NOT DISTINCT FROM s.company_id AND t.state IN ('신고됨', '냄', '해당 없음') AND NOT (t.state = '신고됨' AND coalesce(t.amount, 0) > 0))
    UNION ALL
    SELECT 'custom:' || t.id, t.due_on, t.title, c.company_name FROM public.tax_tasks t LEFT JOIN public.companies c ON c.id = t.company_id WHERE t.rule_key = 'custom' AND t.state IN ('할 일', '자료 보냄') AND t.due_on BETWEEN p_today - 90 AND p_until)
  SELECT a.rule_key || ':' || a.due_on, 'view_accounting', NULL::uuid[], '세무', min(a.title) || CASE WHEN count(a.co) > 1 THEN ' (사업자 ' || count(DISTINCT a.co) || '곳)' WHEN count(a.co) = 1 THEN ' (' || min(a.co) || ')' ELSE '' END, a.due_on, '/accounting?tab=calendar'
    FROM a GROUP BY a.rule_key, a.due_on
$$;
ALTER FUNCTION public._due_feed_tax(date, date) SET jit = off;

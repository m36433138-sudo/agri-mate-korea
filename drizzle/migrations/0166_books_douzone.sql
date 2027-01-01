-- 회계 장부 보완 (0166): 손 전표의 부가세 칸, 여러 장 한꺼번에, 전표 한 장 읽기, 거래처 코드, 거래처별 초기이월, 자금(일일자금명세·자금계획), 매입매출장
-- · 손 전표의 부가세(gl_manual.vat)는 승인될 때 gl_vouchers.vat 로 간다. 부가세 집계·세무사 자료·꾸러미는 출처 이름(매출·매입·지출)으로 세므로 「직접 입력」은 거기에 다시 세이지 않는다
-- · 거래처 코드(gl_partners)는 이름 곁에 두는 번호다. 장부는 지금처럼 이름으로 묶는다. 통장·카드는 가린 번호만 든다
-- · 거래처별 초기이월은 사업자 기초 잔액(gl_openings)의 계정 금액을 거래처로 나눈 것뿐이다: 계정 합계는 언제나 gl_openings 와 같다
-- · 자금 함수는 통장 권한으로 읽고, 다른 화면의 금액(약속·업체 결제일·어음)은 그 화면 권한이 있을 때만 넣는다. 급여 금액은 어디에도 넣지 않는다

-- ───────── 1. 표 ─────────
ALTER TABLE public.gl_manual ADD COLUMN IF NOT EXISTS partner text;
ALTER TABLE public.gl_manual ADD COLUMN IF NOT EXISTS pc int;
ALTER TABLE public.gl_manual ADD COLUMN IF NOT EXISTS vat jsonb;
CREATE INDEX IF NOT EXISTS gl_vouchers_partner_idx ON public.gl_vouchers (partner, d);
CREATE INDEX IF NOT EXISTS gl_vouchers_vat_idx ON public.gl_vouchers (d) WHERE vat IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.gl_partners (
  code int PRIMARY KEY CHECK (code BETWEEN 101 AND 99999),
  kind text NOT NULL CHECK (kind IN ('customer', 'vendor', 'bank', 'card', 'etc')),
  ref uuid,                                           -- 고객·업체·통장·카드의 id. 다른 표를 가리켜서 외래 열쇠는 없다 (합치거나 지워져도 코드는 남는다)
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80 AND NOT public._tax_has_resident(name)),
  bizno text CHECK (bizno IS NULL OR bizno ~ '^[0-9]{10}$'),
  is_active boolean NOT NULL DEFAULT true,
  memo text CHECK (memo IS NULL OR (char_length(memo) <= 200 AND NOT public._tax_has_resident(memo))),
  created_at timestamptz NOT NULL DEFAULT now(), created_by_name text,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by_name text,
  CONSTRAINT gl_partners_range CHECK (CASE kind WHEN 'bank' THEN code BETWEEN 98000 AND 99599 WHEN 'card' THEN code BETWEEN 99600 AND 99999 ELSE code BETWEEN 101 AND 97999 END),
  CONSTRAINT gl_partners_ref CHECK ((kind = 'etc') = (ref IS NULL))
);
COMMENT ON TABLE public.gl_partners IS '거래처 코드. 일반 101~97999, 금융기관 98000~99599, 카드 99600~99999. 계좌·카드 번호 전체는 넣지 않는다';
CREATE UNIQUE INDEX IF NOT EXISTS gl_partners_ref_key ON public.gl_partners (kind, ref) WHERE ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS gl_partners_name_idx ON public.gl_partners (name);

CREATE TABLE IF NOT EXISTS public.gl_partner_openings (
  company_id uuid PRIMARY KEY REFERENCES public.companies(id),
  rows jsonb NOT NULL DEFAULT '[]'::jsonb,            -- [{k: acc:번호, partner, pc?, dr, cr}]
  rev int NOT NULL DEFAULT 1,
  saved_by uuid, saved_by_name text, saved_at timestamptz
);
COMMENT ON TABLE public.gl_partner_openings IS '거래처별 초기이월: 사업자 기초 잔액의 계정 금액을 거래처로 나눈 것. 잔액의 주인은 gl_openings';

CREATE TABLE IF NOT EXISTS public.fund_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  on_day date NOT NULL,
  dir text NOT NULL CHECK (dir IN ('in', 'out')),
  amount bigint NOT NULL CHECK (amount > 0 AND amount < 1000000000000),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80 AND NOT public._tax_has_resident(title)),
  grp text CHECK (grp IS NULL OR char_length(grp) <= 30),
  company_id uuid REFERENCES public.companies(id),
  repeat text NOT NULL DEFAULT 'none' CHECK (repeat IN ('none', 'monthly')),
  until date,
  done boolean NOT NULL DEFAULT false,
  memo text CHECK (memo IS NULL OR (char_length(memo) <= 200 AND NOT public._tax_has_resident(memo))),
  rev int NOT NULL DEFAULT 1,
  created_by uuid, created_by_name text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), updated_by_name text,
  CHECK (until IS NULL OR until >= on_day)
);
COMMENT ON TABLE public.fund_plans IS '손으로 적은 자금 계획 (들어올 돈·나갈 돈). 장부·통장·미수에는 아무것도 적지 않는다';
CREATE INDEX IF NOT EXISTS fund_plans_day_idx ON public.fund_plans (on_day);
ALTER TABLE public.gl_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gl_partner_openings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fund_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gl_partners, public.gl_partner_openings, public.fund_plans FROM PUBLIC, anon, authenticated;

ALTER TABLE public.gl_book_log DROP CONSTRAINT IF EXISTS gl_book_log_what_check;
ALTER TABLE public.gl_book_log ADD CONSTRAINT gl_book_log_what_check CHECK (what IN ('manual', 'opening', 'account', 'partner', 'popening'));

-- ───────── 2. 손 전표의 부가세 칸 ─────────
/* 부가세 계정의 「acc:번호」. 관리자가 계정 대응을 바꿨으면 그 번호 */
CREATE OR REPLACE FUNCTION public._gl_vat_acc(p_buy boolean) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT 'acc:' || coalesce((SELECT m.code FROM public.accounting_account_map m WHERE m.key = CASE WHEN p_buy THEN 'vat_paid' ELSE 'vat_received' END), CASE WHEN p_buy THEN '135' ELSE '255' END)
$$;
/* 사업자등록번호: 숫자 10자리만. 13자리(주민등록번호)는 받지 않는다 */
CREATE OR REPLACE FUNCTION public._gl_bizno(p text, p_strict boolean) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
DECLARE _d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
BEGIN
  IF _d = '' THEN RETURN NULL; END IF;
  IF char_length(_d) = 10 THEN RETURN _d; END IF;
  IF NOT p_strict THEN RETURN NULL; END IF;
  IF char_length(_d) = 13 THEN RAISE EXCEPTION '주민등록번호는 적을 수 없어요. 사업자등록번호 10자리만 적어 주세요'; END IF;
  RAISE EXCEPTION '사업자등록번호는 숫자 10자리로 적어 주세요';
END $$;
/*
 * 부가세 칸을 살피고 아는 열쇠만 남긴다. 금액은 원 단위 정수(취소·반품은 음수), total = supply + vat.
 * 세액이 없는 유형은 vat 0. p_strict(승인 올릴 때): 분개의 부가세 계정 금액이 vat 와 같아야 한다.
 * 매입에서 공제받지 못하는 것(유형 54 또는 no_deduct)은 세액이 원가에 들어가므로 분개에 부가세대급금이 없어야 한다.
 */
CREATE OR REPLACE FUNCTION public._gl_manual_vat(p jsonb, p_lines jsonb, p_strict boolean) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _t text; _s bigint; _v bigint; _tot bigint; _buy boolean; _pay text; _item text; _nd text; _acc text; _in bigint; _num text;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) = 'null' THEN RETURN NULL; END IF;
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION '부가세 칸을 확인해 주세요' USING HINT = 'gl_vat'; END IF;
  _t := coalesce(p->>'type', p->>'code', '');
  IF _t !~ '^(1[1-9]|2[0-4]|5[1-9]|6[0-4])$' THEN RAISE EXCEPTION '과세유형을 골라 주세요(매출 11~24, 매입 51~64)' USING HINT = 'gl_vat'; END IF;
  _buy := _t >= '50';
  FOREACH _num IN ARRAY ARRAY['supply', 'vat', 'total'] LOOP
    IF coalesce(p->>_num, '0') !~ '^-?[0-9]{1,13}$' THEN RAISE EXCEPTION '공급가액·부가세·합계는 원 단위 숫자로 적어 주세요' USING HINT = 'gl_vat'; END IF;
  END LOOP;
  _s := coalesce(p->>'supply', '0')::bigint; _v := coalesce(p->>'vat', '0')::bigint; _tot := coalesce(p->>'total', '0')::bigint;
  IF _tot <> _s + _v THEN RAISE EXCEPTION '합계(%)가 공급가액과 부가세를 더한 값(%)과 달라요', _tot, _s + _v USING HINT = 'gl_vat'; END IF;
  IF (_s > 0 AND _v < 0) OR (_s < 0 AND _v > 0) THEN RAISE EXCEPTION '공급가액과 부가세의 더하기·빼기가 서로 달라요' USING HINT = 'gl_vat'; END IF;
  IF _t IN ('12', '13', '16', '18', '19', '20', '23', '24', '52', '53', '58', '59', '60', '62') AND _v <> 0 THEN RAISE EXCEPTION '이 유형(%)은 부가세가 없어요. 부가세를 0으로 두거나 유형을 바꿔 주세요', _t USING HINT = 'gl_vat'; END IF;
  _pay := coalesce(nullif(p->>'pay', ''), 'credit');
  IF _pay NOT IN ('cash', 'credit', 'mix', 'card') THEN RAISE EXCEPTION '분개 유형(현금·외상·혼합·카드)을 골라 주세요' USING HINT = 'gl_vat'; END IF;
  _item := nullif(left(btrim(regexp_replace(coalesce(p->>'item', ''), '\s+', ' ', 'g')), 80), '');
  IF public._tax_has_resident(_item) THEN RAISE EXCEPTION '품명에 주민등록번호처럼 보이는 숫자가 있어요. 빼고 적어 주세요'; END IF;
  IF coalesce(p->>'qty', '0') !~ '^-?[0-9]{1,9}(\.[0-9]{1,3})?$' OR coalesce(p->>'price', '0') !~ '^-?[0-9]{1,13}(\.[0-9]{1,2})?$' THEN RAISE EXCEPTION '수량과 단가는 숫자로 적어 주세요' USING HINT = 'gl_vat'; END IF;
  _nd := nullif(btrim(coalesce(p->>'no_deduct', '')), '');
  IF _nd IS NOT NULL AND (NOT _buy OR _nd !~ '^[0-9]{1,2}$') THEN RAISE EXCEPTION '공제받지 못하는 까닭은 매입에서 번호로 골라 주세요' USING HINT = 'gl_vat'; END IF;
  IF p_strict THEN
    _acc := public._gl_vat_acc(_buy);
    SELECT coalesce(sum(CASE WHEN (x->>'s' = 'D') = _buy THEN (x->>'a')::bigint ELSE -(x->>'a')::bigint END), 0) INTO _in FROM jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) x WHERE x->>'k' = _acc;
    IF _buy AND (_t = '54' OR _nd IS NOT NULL) THEN
      IF _in <> 0 THEN RAISE EXCEPTION '공제받지 못하는 매입은 부가세가 원가에 들어가요. 분개에서 부가세대급금(%) 줄을 빼 주세요', substr(_acc, 5) USING HINT = 'gl_vat'; END IF;
    ELSIF _in <> _v THEN
      RAISE EXCEPTION '분개의 부가세 계정(%) 금액 %원이 부가세 칸 %원과 달라요', substr(_acc, 5), _in, _v USING HINT = 'gl_vat';
    END IF;
  END IF;
  RETURN jsonb_strip_nulls(jsonb_build_object('type', _t, 'item', _item, 'qty', CASE WHEN p ? 'qty' AND jsonb_typeof(p->'qty') <> 'null' THEN (p->>'qty')::numeric END,
    'price', CASE WHEN p ? 'price' AND jsonb_typeof(p->'price') <> 'null' THEN (p->>'price')::numeric END, 'supply', _s, 'vat', _v, 'total', _tot, 'pay', _pay,
    'bizno', public._gl_bizno(p->>'bizno', true), 'e', coalesce((p->>'e')::boolean, false), 'no_deduct', _nd));
END $$;

/* 줄에 거래처 코드(pc)도 남긴다. 나머지 규칙은 0164 그대로 */
CREATE OR REPLACE FUNCTION public._gl_manual_lines(p jsonb, p_strict boolean) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
DECLARE _x jsonb; _out jsonb := '[]'::jsonb; _k text; _s text; _a bigint; _p text; _m text; _pc int; _n int := 0;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'array' THEN RAISE EXCEPTION '전표 줄을 확인해 주세요'; END IF;
  IF jsonb_array_length(p) > 200 THEN RAISE EXCEPTION '전표 한 장에는 200줄까지 적을 수 있어요. 나눠서 적어 주세요'; END IF;
  FOR _x IN SELECT e FROM jsonb_array_elements(p) e LOOP
    _n := _n + 1;
    IF jsonb_typeof(_x) <> 'object' THEN RAISE EXCEPTION '%번째 줄을 확인해 주세요', _n; END IF;
    _k := btrim(coalesce(_x->>'k', '')); _s := coalesce(_x->>'s', '');
    IF _s NOT IN ('D', 'C') THEN RAISE EXCEPTION '%번째 줄이 차변인지 대변인지 골라 주세요', _n; END IF;
    IF _k <> '' AND _k !~ '^acc:[0-9]{3,6}$' THEN RAISE EXCEPTION '%번째 줄의 계정을 목록에서 골라 주세요', _n; END IF;
    IF coalesce(_x->>'a', '0') !~ '^[0-9]{1,13}$' THEN RAISE EXCEPTION '%번째 줄의 금액은 원 단위 숫자로 적어 주세요', _n; END IF;
    _a := coalesce(_x->>'a', '0')::bigint;
    IF p_strict AND _k = '' THEN RAISE EXCEPTION '%번째 줄에 계정이 없어요', _n; END IF;
    IF p_strict AND _a = 0 THEN RAISE EXCEPTION '%번째 줄에 금액이 없어요', _n; END IF;
    _p := nullif(left(btrim(regexp_replace(coalesce(_x->>'p', ''), '\s+', ' ', 'g')), 80), '');
    _m := nullif(left(btrim(regexp_replace(coalesce(_x->>'m', ''), '\s+', ' ', 'g')), 200), '');
    IF public._tax_has_resident(concat_ws(' ', _p, _m)) THEN RAISE EXCEPTION '%번째 줄에 주민등록번호처럼 보이는 숫자가 있어요. 빼고 적어 주세요', _n; END IF;
    _pc := CASE WHEN coalesce(_x->>'pc', '') ~ '^[0-9]{3,5}$' AND (_x->>'pc')::int BETWEEN 101 AND 99999 THEN (_x->>'pc')::int END;
    _out := _out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('k', _k, 's', _s, 'a', _a, 'p', _p, 'm', _m, 'pc', _pc, 't', CASE WHEN _x->>'t' = 'c' THEN 'c' END))); -- t = c: 결차·결대(결산) 줄
  END LOOP;
  IF p_strict THEN
    IF _n < 2 THEN RAISE EXCEPTION '차변과 대변을 한 줄씩은 적어야 해요'; END IF;
    IF NOT public._gl_balanced(_out) THEN RAISE EXCEPTION '차변 합과 대변 합이 달라요. 맞춘 뒤에 올려 주세요' USING HINT = 'gl_unbalanced'; END IF;
  END IF;
  RETURN _out;
END $$;

CREATE OR REPLACE FUNCTION public._gl_manual_json(m public.gl_manual) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT jsonb_build_object('id', m.id, 'rev', m.rev, 'no', m.no, 'd', m.d, 'company_id', m.company_id, 'branch', m.branch, 'memo', m.memo, 'lines', m.lines,
    'total', (SELECT coalesce(sum((x->>'a')::bigint), 0) FROM jsonb_array_elements(m.lines) x WHERE x->>'s' = 'D'), 'status', m.status, 'reason', m.reason,
    'created_by', m.created_by, 'created_by_name', m.created_by_name, 'created_at', m.created_at, 'updated_at', m.updated_at, 'decided_by_name', m.decided_by_name, 'decided_at', m.decided_at,
    'closed', public._is_closed_date(m.d), 'mine', m.created_by IS NOT DISTINCT FROM auth.uid(), 'partner', m.partner, 'pc', m.pc, 'vat', m.vat)
$$;
/* 승인된 전표를 저장된 전표에 한 장으로. 부가세 칸에는 저절로 만든 전표와 같은 열쇠 code 를 더하고, 줄의 거래처 코드는 뺀다(코드를 바꿔도 굳은 전표를 건드리지 않게) */
CREATE OR REPLACE FUNCTION public._gl_manual_post(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  DELETE FROM public.gl_vouchers WHERE key = 'manual|' || p_id::text;
  INSERT INTO public.gl_vouchers (key, kind, grp, source, origin_type, origin_id, d, company_id, branch, partner, bizno, memo, vat, lines, hash)
  SELECT 'manual|' || m.id::text, 'manual', 'trade', '직접 입력', 'gl_manual', m.id, m.d, m.company_id, m.branch,
         coalesce(m.partner, (SELECT CASE WHEN count(DISTINCT x->>'p') = 1 THEN min(x->>'p') END FROM jsonb_array_elements(m.lines) x WHERE nullif(x->>'p', '') IS NOT NULL)), m.vat->>'bizno', m.memo,
         CASE WHEN m.vat IS NOT NULL THEN m.vat || jsonb_build_object('code', m.vat->>'type') END, z.lines,
         md5(concat_ws('~', m.d, m.company_id, m.branch, m.memo, z.lines, m.partner, m.vat))
    FROM public.gl_manual m CROSS JOIN LATERAL (SELECT coalesce(jsonb_agg(x.l - 'pc' - 't' ORDER BY x.i), '[]'::jsonb) AS lines FROM jsonb_array_elements(m.lines) WITH ORDINALITY x(l, i)) z
   WHERE m.id = p_id AND m.status = 'approved';
END $$;

/* p {id?, from?, to?, company?, branch?, status?, q?, limit?, offset?}. 0164 와 같고 찾는 말이 전표 머리의 거래처도 본다 */
CREATE OR REPLACE FUNCTION public.gl_manual_list(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _from date := nullif(p->>'from', '')::date; _to date := nullif(p->>'to', '')::date; _co uuid := nullif(p->>'company', '')::uuid; _br text := nullif(p->>'branch', ''); _st text := nullif(p->>'status', ''); _id uuid := nullif(p->>'id', '')::uuid;
  _q text := lower(regexp_replace(coalesce(p->>'q', ''), '\s', '', 'g')); _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  WITH f AS MATERIALIZED (
    SELECT m, public._gl_manual_json(m) AS j FROM public.gl_manual m
     WHERE (_id IS NULL OR m.id = _id) AND (_from IS NULL OR m.d >= _from) AND (_to IS NULL OR m.d <= _to) AND (_co IS NULL OR m.company_id = _co) AND (_br IS NULL OR (_br = 'none' AND m.branch IS NULL) OR m.branch = _br) AND (_st IS NULL OR m.status = _st)),
  g AS MATERIALIZED (SELECT f.* FROM f WHERE _q = '' OR lower(regexp_replace(concat((f.m).memo, (f.m).partner, (f.m).lines::text, (f.m).vat->>'item', (f.m).created_by_name), '\s', '', 'g')) LIKE '%' || replace(replace(_q, '%', '\%'), '_', '\_') || '%' OR (f.j->>'total') = replace(_q, ',', ''))
  SELECT jsonb_build_object('n', (SELECT count(*) FROM g), 'waiting', (SELECT count(*) FROM public.gl_manual m WHERE m.status = 'waiting'),
    'can_write', public._can_write_books(), 'can_approve', public._gl_admin(),
    'rows', coalesce((SELECT jsonb_agg(x.j ORDER BY x.d DESC, x.no DESC) FROM (SELECT (g.m).d AS d, (g.m).no AS no, g.j FROM g ORDER BY (g.m).d DESC, (g.m).no DESC, (g.m).id LIMIT least(coalesce((p->>'limit')::int, 100), 5000) OFFSET coalesce((p->>'offset')::int, 0)) x), '[]'::jsonb)) INTO _out;
  RETURN _out;
END $$;

/* p {id?, rev?, d, company_id, branch, memo, lines, submit, approve?, client_key?, partner?, pc?, vat?}. 쓰는 중(draft)은 차·대가 안 맞아도 저장된다 */
CREATE OR REPLACE FUNCTION public.gl_manual_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _uid uuid := auth.uid(); _id uuid := nullif(p->>'id', '')::uuid; _approve boolean := coalesce((p->>'approve')::boolean, false); _submit boolean := coalesce((p->>'submit')::boolean, false) OR coalesce((p->>'approve')::boolean, false);
  _d date; _co uuid := nullif(p->>'company_id', '')::uuid; _br text := nullif(left(btrim(coalesce(p->>'branch', '')), 20), ''); _memo text := nullif(left(btrim(regexp_replace(coalesce(p->>'memo', ''), '\s+', ' ', 'g')), 200), '');
  _key text := nullif(left(coalesce(p->>'client_key', ''), 80), ''); _lines jsonb; _m public.gl_manual; _old public.gl_manual; _who text; _status text; _no int;
  _pt text := nullif(left(btrim(regexp_replace(coalesce(p->>'partner', ''), '\s+', ' ', 'g')), 80), ''); _pc int; _vat jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 해요'; END IF;
  IF NOT public._can_write_books() THEN RAISE EXCEPTION '전표 입력 권한이 있어야 전표를 적을 수 있어요'; END IF;
  IF _approve AND NOT public._gl_admin() THEN RAISE EXCEPTION '승인은 관리자만 할 수 있어요. 「승인 올리기」로 저장해 주세요'; END IF;
  _d := public._gl_date(p->>'d', '전표 날짜');
  IF _co IS NULL OR NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _co) THEN RAISE EXCEPTION '어느 사업자의 전표인지 골라 주세요'; END IF;
  IF public._tax_has_resident(concat_ws(' ', _memo, _pt)) THEN RAISE EXCEPTION '적요나 거래처에 주민등록번호처럼 보이는 숫자가 있어요. 빼고 적어 주세요'; END IF;
  IF coalesce(p->>'pc', '') <> '' THEN
    IF p->>'pc' !~ '^[0-9]{3,5}$' OR NOT EXISTS (SELECT 1 FROM public.gl_partners g WHERE g.code = (p->>'pc')::int) THEN RAISE EXCEPTION '거래처 코드를 목록에서 골라 주세요' USING HINT = 'gl_partner_code'; END IF;
    _pc := (p->>'pc')::int;
  END IF;
  _lines := public._gl_manual_lines(p->'lines', _submit);
  _vat := public._gl_manual_vat(p->'vat', _lines, _submit);
  PERFORM public._gl_manual_ready(_d, CASE WHEN _submit THEN _lines ELSE '[]'::jsonb END);
  _who := left(coalesce(public._actor_name(_uid), '전산'), 40);
  _status := CASE WHEN _approve THEN 'approved' WHEN _submit THEN 'waiting' ELSE 'draft' END;
  IF _id IS NULL AND _key IS NOT NULL THEN
    SELECT * INTO _m FROM public.gl_manual WHERE created_by = _uid AND client_key = _key;
    IF FOUND THEN RETURN public._gl_manual_json(_m) || '{"replayed": true}'::jsonb; END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('gl_manual|' || _co::text || '|' || extract(year FROM _d)::int));
  IF _id IS NOT NULL THEN
    SELECT * INTO _old FROM public.gl_manual WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '전표를 찾을 수 없어요. 지워졌을 수 있어요' USING HINT = 'gl_gone'; END IF;
    IF _old.rev <> coalesce((p->>'rev')::int, -1) THEN RAISE EXCEPTION '다른 사람이 먼저 이 전표를 고쳤어요. 다시 열어서 고쳐 주세요' USING HINT = 'gl_stale'; END IF;
    IF _old.status = 'approved' THEN RAISE EXCEPTION '승인된 전표는 고칠 수 없어요. 관리자가 승인을 풀면 고칠 수 있어요' USING HINT = 'gl_approved'; END IF;
    -- 0166 을 모르는 화면(열어 둔 옛 탭)이 부가세 칸 없이 다시 저장해도 적어 둔 칸이 사라지지 않게
    IF NOT p ? 'vat' THEN _vat := public._gl_manual_vat(_old.vat, _lines, _submit); END IF;
    IF NOT p ? 'partner' THEN _pt := _old.partner; END IF;
    IF NOT p ? 'pc' THEN _pc := _old.pc; END IF;
  END IF;
  IF _id IS NULL OR _old.company_id <> _co OR _old.yr <> extract(year FROM _d)::int THEN
    SELECT coalesce(max(m.no), 0) + 1 INTO _no FROM public.gl_manual m WHERE m.company_id = _co AND m.yr = extract(year FROM _d)::int;
  ELSE _no := _old.no; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.gl_manual (no, yr, d, company_id, branch, memo, lines, status, client_key, created_by, created_by_name, updated_by_name, decided_by, decided_by_name, decided_at, partner, pc, vat)
    VALUES (_no, extract(year FROM _d)::int, _d, _co, _br, _memo, _lines, _status, _key, _uid, _who, _who, CASE WHEN _approve THEN _uid END, CASE WHEN _approve THEN _who END, CASE WHEN _approve THEN now() END, _pt, _pc, _vat) RETURNING * INTO _m;
    PERFORM public._gl_log('manual', _m.id::text, CASE _status WHEN 'approved' THEN 'create+approve' WHEN 'waiting' THEN 'create+submit' ELSE 'create' END, NULL, to_jsonb(_m) - 'client_key');
  ELSE
    UPDATE public.gl_manual SET no = _no, yr = extract(year FROM _d)::int, d = _d, company_id = _co, branch = _br, memo = _memo, lines = _lines, status = _status, rev = rev + 1,
           reason = CASE WHEN _status = 'draft' THEN reason END, updated_at = now(), updated_by_name = _who, partner = _pt, pc = _pc, vat = _vat,
           decided_by = CASE WHEN _approve THEN _uid END, decided_by_name = CASE WHEN _approve THEN _who END, decided_at = CASE WHEN _approve THEN now() END
     WHERE id = _id RETURNING * INTO _m;
    PERFORM public._gl_log('manual', _m.id::text, CASE _status WHEN 'approved' THEN 'update+approve' WHEN 'waiting' THEN 'update+submit' ELSE 'update' END, to_jsonb(_old) - 'client_key', to_jsonb(_m) - 'client_key');
  END IF;
  IF _approve THEN PERFORM public._gl_manual_post(_m.id); END IF;
  RETURN public._gl_manual_json(_m);
END $$;

/* p {id, rev, act: approve | reject | reopen, reason}. 0164 와 같고, 승인할 때 부가세 칸과 분개가 맞는지도 본다 */
CREATE OR REPLACE FUNCTION public.gl_manual_decide(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _uid uuid := auth.uid(); _id uuid := nullif(p->>'id', '')::uuid; _act text := coalesce(p->>'act', ''); _why text := nullif(left(btrim(coalesce(p->>'reason', '')), 200), ''); _old public.gl_manual; _m public.gl_manual; _who text;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 해요'; END IF;
  IF NOT public._gl_admin() THEN RAISE EXCEPTION '전표 승인은 관리자만 할 수 있어요'; END IF;
  IF _act NOT IN ('approve', 'reject', 'reopen') THEN RAISE EXCEPTION '무엇을 할지 확인해 주세요'; END IF;
  SELECT * INTO _old FROM public.gl_manual WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '전표를 찾을 수 없어요. 지워졌을 수 있어요' USING HINT = 'gl_gone'; END IF;
  IF _old.rev <> coalesce((p->>'rev')::int, -1) THEN RAISE EXCEPTION '다른 사람이 먼저 이 전표를 고쳤어요. 다시 열어서 확인해 주세요' USING HINT = 'gl_stale'; END IF;
  _who := left(coalesce(public._actor_name(_uid), '전산'), 40);
  IF _act = 'approve' THEN
    IF _old.status <> 'waiting' THEN RAISE EXCEPTION '승인을 기다리는 전표만 승인할 수 있어요'; END IF;
    PERFORM public._gl_manual_lines(_old.lines, true);
    PERFORM public._gl_manual_vat(_old.vat, _old.lines, true);
    PERFORM public._gl_manual_ready(_old.d, _old.lines);
    UPDATE public.gl_manual SET status = 'approved', rev = rev + 1, reason = NULL, decided_by = _uid, decided_by_name = _who, decided_at = now(), updated_at = now() WHERE id = _id RETURNING * INTO _m;
    PERFORM public._gl_manual_post(_id);
  ELSIF _act = 'reject' THEN
    IF _old.status <> 'waiting' THEN RAISE EXCEPTION '승인을 기다리는 전표만 돌려보낼 수 있어요'; END IF;
    IF _why IS NULL OR char_length(_why) < 2 THEN RAISE EXCEPTION '돌려보내는 까닭을 적어 주세요'; END IF;
    UPDATE public.gl_manual SET status = 'rejected', rev = rev + 1, reason = _why, decided_by = _uid, decided_by_name = _who, decided_at = now(), updated_at = now() WHERE id = _id RETURNING * INTO _m;
  ELSE
    IF _old.status <> 'approved' THEN RAISE EXCEPTION '승인된 전표만 승인을 풀 수 있어요'; END IF;
    IF public._is_closed_date(_old.d) THEN PERFORM public._close_refuse(_old.d, '전표는'); END IF;
    DELETE FROM public.gl_vouchers WHERE key = 'manual|' || _id::text;
    UPDATE public.gl_manual SET status = 'waiting', rev = rev + 1, reason = _why, decided_by = NULL, decided_by_name = NULL, decided_at = NULL, updated_at = now() WHERE id = _id RETURNING * INTO _m;
  END IF;
  PERFORM public._gl_log('manual', _id::text, _act, jsonb_build_object('status', _old.status, 'rev', _old.rev), jsonb_build_object('status', _m.status, 'rev', _m.rev, 'reason', _why));
  RETURN public._gl_manual_json(_m);
END $$;

/*
 * p {ids(200장까지), act: move | copy | delete | submit | approve, d?}. 한 거래로 하고, 못 한 전표는 까닭과 함께 skipped 에 남긴다.
 * 규칙은 한 장짜리 함수를 그대로 부르므로 같다 (승인된 것·마감한 날짜·남의 것·관리자만 승인).
 */
CREATE OR REPLACE FUNCTION public.gl_manual_bulk(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _act text := coalesce(p->>'act', ''); _d date; _id uuid; _m public.gl_manual; _r jsonb; _done int := 0; _skip jsonb := '[]'::jsonb; _news jsonb := '[]'::jsonb; _why text; _body jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 해요'; END IF;
  IF NOT public._can_write_books() THEN RAISE EXCEPTION '전표 입력 권한이 있어야 해요'; END IF;
  IF _act NOT IN ('move', 'copy', 'delete', 'submit', 'approve') THEN RAISE EXCEPTION '무엇을 할지 확인해 주세요'; END IF;
  IF _act = 'approve' AND NOT public._gl_admin() THEN RAISE EXCEPTION '전표 승인은 관리자만 할 수 있어요'; END IF;
  IF jsonb_typeof(p->'ids') <> 'array' OR jsonb_array_length(p->'ids') = 0 THEN RAISE EXCEPTION '전표를 골라 주세요'; END IF;
  IF jsonb_array_length(p->'ids') > 200 THEN RAISE EXCEPTION '한 번에 200장까지 할 수 있어요'; END IF;
  IF _act = 'move' OR (_act = 'copy' AND nullif(p->>'d', '') IS NOT NULL) THEN _d := public._gl_date(p->>'d', '옮길 날짜'); END IF;
  FOR _id IN SELECT DISTINCT e::uuid FROM jsonb_array_elements_text(p->'ids') e WHERE e ~ '^[0-9a-fA-F-]{36}$' LOOP
    BEGIN
      SELECT * INTO _m FROM public.gl_manual WHERE id = _id;
      IF NOT FOUND THEN RAISE EXCEPTION '전표를 찾을 수 없어요. 지워졌을 수 있어요'; END IF;
      _body := jsonb_build_object('d', _m.d, 'company_id', _m.company_id, 'branch', _m.branch, 'memo', _m.memo, 'lines', _m.lines, 'partner', _m.partner, 'pc', _m.pc, 'vat', _m.vat);
      IF _act = 'move' THEN
        IF _m.d = _d THEN RAISE EXCEPTION '이미 그 날짜예요'; END IF;
        PERFORM public.gl_manual_save(_body || jsonb_build_object('id', _m.id, 'rev', _m.rev, 'd', _d, 'submit', _m.status = 'waiting'));
      ELSIF _act = 'copy' THEN
        _r := public.gl_manual_save(_body || jsonb_build_object('d', coalesce(_d, _m.d), 'submit', false));
        _news := _news || jsonb_build_array(_r->'id');
      ELSIF _act = 'submit' THEN
        IF _m.status NOT IN ('draft', 'rejected') THEN RAISE EXCEPTION '쓰는 중이거나 돌려받은 전표만 올릴 수 있어요'; END IF;
        PERFORM public.gl_manual_save(_body || jsonb_build_object('id', _m.id, 'rev', _m.rev, 'submit', true));
      ELSIF _act = 'approve' THEN
        PERFORM public.gl_manual_decide(jsonb_build_object('id', _m.id, 'rev', _m.rev, 'act', 'approve'));
      ELSE
        PERFORM public.gl_manual_delete(jsonb_build_object('id', _m.id, 'rev', _m.rev));
      END IF;
      _done := _done + 1;
    EXCEPTION WHEN raise_exception OR check_violation THEN
      GET STACKED DIAGNOSTICS _why = MESSAGE_TEXT;
      _skip := _skip || jsonb_build_array(jsonb_build_object('id', _id, 'why', _why));
    END;
  END LOOP;
  RETURN jsonb_build_object('done', _done, 'skipped', _skip, 'news', _news);
END $$;

/*
 * p {id?(gl_vouchers.id) | key? | manual?(gl_manual.id)}: 전표 한 장. 손 전표는 승인 전 것도 읽고, 고칠 수 있는지를 함께 준다.
 * 급여를 못 보는 사람에게 secret 전표는 줄 없이 hidden 으로만 알린다.
 */
CREATE OR REPLACE FUNCTION public.gl_voucher(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _v public.gl_vouchers; _m public.gl_manual; _mid uuid := CASE WHEN coalesce(p->>'manual', '') ~ '^[0-9a-fA-F-]{36}$' THEN (p->>'manual')::uuid END; _hide boolean; _w boolean := public._can_write_books(); _adm boolean := public._gl_admin(); _pt text;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF _mid IS NOT NULL THEN
    SELECT * INTO _m FROM public.gl_manual WHERE id = _mid;
    IF NOT FOUND THEN RAISE EXCEPTION '전표를 찾을 수 없어요. 지워졌을 수 있어요' USING HINT = 'gl_gone'; END IF;
    SELECT * INTO _v FROM public.gl_vouchers WHERE key = 'manual|' || _mid::text;
  ELSE
    IF coalesce(p->>'id', '') ~ '^[0-9a-fA-F-]{36}$' THEN SELECT * INTO _v FROM public.gl_vouchers WHERE id = (p->>'id')::uuid;
    ELSIF nullif(p->>'key', '') IS NOT NULL THEN SELECT * INTO _v FROM public.gl_vouchers WHERE key = p->>'key' ORDER BY frozen, d DESC LIMIT 1; END IF;
    IF _v.id IS NULL THEN RAISE EXCEPTION '전표를 찾을 수 없어요. 다시 셈하면서 바뀌었을 수 있어요' USING HINT = 'gl_gone'; END IF;
    IF _v.kind = 'manual' THEN SELECT * INTO _m FROM public.gl_manual WHERE id = _v.origin_id; END IF;
  END IF;
  _hide := coalesce(_v.secret, false) AND NOT public._can_view_payroll();
  -- 장부와 전표 목록은 이런 전표를 아예 빼고 장수만 알린다. 여기서도 날짜와 사업자만 남기고 적요·거래처·원본은 비운다
  IF _hide THEN _v.memo := NULL; _v.partner := NULL; _v.bizno := NULL; _v.vat := NULL; _v.flags := '{}'; _v.origin_type := NULL; _v.origin_id := NULL; END IF;
  _pt := CASE WHEN _m.id IS NOT NULL THEN coalesce(_m.partner, _v.partner) ELSE _v.partner END;
  RETURN jsonb_build_object('id', _v.id, 'key', _v.key, 'kind', coalesce(_v.kind, 'manual'), 'source', coalesce(_v.source, '직접 입력'), 'd', coalesce(_m.d, _v.d),
    'company_id', coalesce(_m.company_id, _v.company_id), 'company', (SELECT c.company_name FROM public.companies c WHERE c.id = coalesce(_m.company_id, _v.company_id)), 'branch', CASE WHEN _m.id IS NOT NULL THEN _m.branch ELSE _v.branch END,
    'partner', _pt, 'pc', coalesce(_m.pc, (SELECT CASE WHEN count(*) = 1 THEN min(g.code) END FROM public.gl_partners g WHERE g.name = _pt)),
    'bizno', CASE WHEN _m.id IS NOT NULL THEN _m.vat->>'bizno' ELSE public._gl_bizno(_v.bizno, false) END, 'memo', CASE WHEN _m.id IS NOT NULL THEN _m.memo ELSE _v.memo END,
    'vat', CASE WHEN _m.id IS NOT NULL THEN CASE WHEN _m.vat IS NOT NULL THEN _m.vat || jsonb_build_object('code', _m.vat->>'type') END ELSE _v.vat END,
    'flags', to_jsonb(coalesce(_v.flags, '{}'::text[])), 'lines', CASE WHEN _hide THEN '[]'::jsonb WHEN _m.id IS NOT NULL THEN _m.lines ELSE _v.lines END,
    'total', CASE WHEN _hide THEN 0 ELSE public._gl_total(CASE WHEN _m.id IS NOT NULL THEN _m.lines ELSE _v.lines END) END,
    'origin_type', _v.origin_type, 'origin_id', _v.origin_id, 'frozen', coalesce(_v.frozen, false), 'closed', public._is_closed_date(coalesce(_m.d, _v.d)), 'hidden', _hide,
    'manual', CASE WHEN _m.id IS NOT NULL THEN jsonb_build_object('id', _m.id, 'rev', _m.rev, 'no', _m.no, 'status', _m.status, 'reason', _m.reason, 'mine', _m.created_by IS NOT DISTINCT FROM auth.uid(),
      'created_by_name', _m.created_by_name, 'created_at', _m.created_at, 'updated_at', _m.updated_at, 'decided_by_name', _m.decided_by_name, 'decided_at', _m.decided_at,
      'can_edit', _w AND _m.status <> 'approved', 'can_delete', _w AND _m.status <> 'approved' AND (_adm OR _m.created_by IS NOT DISTINCT FROM auth.uid()), 'can_approve', _adm AND _m.status = 'waiting') END);
END $$;

-- ───────── 3. 거래처 코드 ─────────
/* 코드가 가리키는 원본의 지금 이름과 사업자번호. 원본이 없어졌으면(합치기·삭제) gone */
CREATE OR REPLACE FUNCTION public._gl_partner_rows()
RETURNS TABLE (code int, kind text, ref uuid, name text, bizno text, is_active boolean, memo text, gone boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT g.code, g.kind, g.ref,
         left(coalesce(nullif(btrim(c.name), ''), nullif(btrim(v.name), ''), CASE WHEN b.id IS NOT NULL THEN concat_ws(' ', b.bank_name, b.nickname) END, nullif(btrim(k.name), ''), g.name), 80),
         CASE g.kind WHEN 'customer' THEN public._gl_bizno(c.business_number, false) WHEN 'vendor' THEN public._gl_bizno(v.business_number, false) WHEN 'etc' THEN g.bizno END,
         g.is_active AND (g.kind = 'etc' OR coalesce(c.id, v.id, b.id, k.id) IS NOT NULL) AND coalesce(b.is_active, true) AND coalesce(k.is_active, true),
         CASE g.kind WHEN 'bank' THEN coalesce(b.account_number_masked, g.memo) WHEN 'card' THEN coalesce('끝 ' || k.last4, g.memo) ELSE g.memo END,
         g.kind <> 'etc' AND coalesce(c.id, v.id, b.id, k.id) IS NULL
    FROM public.gl_partners g
    LEFT JOIN public.customers c ON g.kind = 'customer' AND c.id = g.ref
    LEFT JOIN public.vendors v ON g.kind = 'vendor' AND v.id = g.ref
    LEFT JOIN public.bank_accounts b ON g.kind = 'bank' AND b.id = g.ref
    LEFT JOIN public.company_cards k ON g.kind = 'card' AND k.id = g.ref
$$;
/* 아직 코드가 없는 고객(현장 손님 빼고)·업체·통장·카드 */
CREATE OR REPLACE FUNCTION public._gl_partner_missing()
RETURNS TABLE (kind text, ref uuid, name text, bizno text, memo text, ord timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT 'customer', c.id, left(btrim(c.name), 80), public._gl_bizno(c.business_number, false), NULL::text, c.created_at FROM public.customers c
   WHERE c.account_kind IS DISTINCT FROM 'walkin' AND btrim(coalesce(c.name, '')) <> '' AND NOT public._tax_has_resident(c.name) AND NOT EXISTS (SELECT 1 FROM public.gl_partners g WHERE g.kind = 'customer' AND g.ref = c.id)
  UNION ALL
  SELECT 'vendor', v.id, left(btrim(v.name), 80), public._gl_bizno(v.business_number, false), NULL, v.created_at FROM public.vendors v
   WHERE btrim(coalesce(v.name, '')) <> '' AND NOT public._tax_has_resident(v.name) AND NOT EXISTS (SELECT 1 FROM public.gl_partners g WHERE g.kind = 'vendor' AND g.ref = v.id)
  UNION ALL
  SELECT 'bank', b.id, left(concat_ws(' ', b.bank_name, b.nickname), 80), NULL, CASE WHEN NOT public._tax_has_resident(b.account_number_masked) THEN left(b.account_number_masked, 200) END, b.created_at FROM public.bank_accounts b
   WHERE NOT public._tax_has_resident(concat_ws(' ', b.bank_name, b.nickname)) AND NOT EXISTS (SELECT 1 FROM public.gl_partners g WHERE g.kind = 'bank' AND g.ref = b.id) -- 별명에 계좌번호 13자리를 통째로 적은 통장 하나 때문에 코드 만들기가 모두 멈추지 않게
  UNION ALL
  SELECT 'card', k.id, left(btrim(k.name), 80), NULL, '끝 ' || k.last4, k.created_at FROM public.company_cards k
   WHERE btrim(coalesce(k.name, '')) <> '' AND NOT public._tax_has_resident(k.name) AND NOT EXISTS (SELECT 1 FROM public.gl_partners g WHERE g.kind = 'card' AND g.ref = k.id)
$$;

/* p {q?, kind?, range?: [from, to], active?, limit?, offset?} */
CREATE OR REPLACE FUNCTION public.gl_partner_list(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _q text := lower(regexp_replace(coalesce(p->>'q', ''), '\s', '', 'g')); _kind text := nullif(p->>'kind', ''); _lo int; _hi int; _act boolean := CASE WHEN p ? 'active' AND jsonb_typeof(p->'active') = 'boolean' THEN (p->>'active')::boolean END; _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF jsonb_typeof(p->'range') = 'array' THEN
    _lo := CASE WHEN coalesce(p->'range'->>0, '') ~ '^[0-9]{1,5}$' THEN (p->'range'->>0)::int END; _hi := CASE WHEN coalesce(p->'range'->>1, '') ~ '^[0-9]{1,5}$' THEN (p->'range'->>1)::int END;
  END IF;
  WITH f AS MATERIALIZED (
    SELECT r.* FROM public._gl_partner_rows() r
     WHERE (_kind IS NULL OR r.kind = _kind) AND (_lo IS NULL OR r.code >= _lo) AND (_hi IS NULL OR r.code <= _hi) AND (_act IS NULL OR r.is_active = _act)
       AND (_q = '' OR lower(regexp_replace(r.name, '\s', '', 'g')) LIKE '%' || replace(replace(_q, '%', '\%'), '_', '\_') || '%' OR r.code::text LIKE _q || '%' OR (_q ~ '^[0-9-]{3,}$' AND r.bizno LIKE replace(_q, '-', '') || '%')))
  SELECT jsonb_build_object('n', (SELECT count(*) FROM f), 'can_write', public._can_write_books(), 'missing', (SELECT count(*) FROM public._gl_partner_missing()),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object('code', x.code, 'kind', x.kind, 'ref', x.ref, 'name', x.name, 'bizno', x.bizno, 'is_active', x.is_active, 'memo', CASE WHEN x.gone THEN concat_ws(' · ', '합쳐지거나 지워진 거래처', x.memo) ELSE x.memo END) ORDER BY x.code)
                        FROM (SELECT * FROM f ORDER BY f.code LIMIT least(greatest(coalesce((p->>'limit')::int, 200), 1), 5000) OFFSET greatest(coalesce((p->>'offset')::int, 0), 0)) x), '[]'::jsonb)) INTO _out;
  RETURN _out;
END $$;

/* 코드 없는 것에 차례로 번호를 준다(만든 순서). 되풀이해도 더 생기지 않고, 이름이 바뀐 것은 적어 둔 이름만 맞춘다 */
CREATE OR REPLACE FUNCTION public.gl_partner_sync() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _who text := left(coalesce(public._actor_name(auth.uid()), '전산'), 40); _g int; _b int; _k int; _n record;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 해요'; END IF;
  IF NOT public._can_write_books() THEN RAISE EXCEPTION '전표 입력 권한이 있어야 거래처 코드를 만들 수 있어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('gl_partners'));
  SELECT coalesce(max(g.code) FILTER (WHERE g.code <= 97999), 100), coalesce(max(g.code) FILTER (WHERE g.code BETWEEN 98000 AND 99599), 97999), coalesce(max(g.code) FILTER (WHERE g.code >= 99600), 99599) INTO _g, _b, _k FROM public.gl_partners g;
  SELECT count(*) FILTER (WHERE m.kind IN ('customer', 'vendor')) AS g, count(*) FILTER (WHERE m.kind = 'bank') AS b, count(*) FILTER (WHERE m.kind = 'card') AS k,
         count(*) FILTER (WHERE m.kind = 'customer') AS c, count(*) FILTER (WHERE m.kind = 'vendor') AS v INTO _n FROM public._gl_partner_missing() m;
  IF _g + _n.g > 97999 OR _b + _n.b > 99599 OR _k + _n.k > 99999 THEN RAISE EXCEPTION '거래처 코드 번호대가 모자라요. 쓰지 않는 코드를 정리한 뒤에 다시 해 주세요' USING HINT = 'gl_partner_code'; END IF;
  INSERT INTO public.gl_partners (code, kind, ref, name, bizno, memo, created_by_name, updated_by_name)
  SELECT CASE WHEN m.kind = 'bank' THEN _b WHEN m.kind = 'card' THEN _k ELSE _g END + row_number() OVER (PARTITION BY CASE WHEN m.kind IN ('customer', 'vendor') THEN 'g' ELSE m.kind END ORDER BY (m.kind = 'vendor'), m.ord, m.ref),
         m.kind, m.ref, m.name, m.bizno, m.memo, _who, _who FROM public._gl_partner_missing() m;
  -- 이름·사업자번호가 그 화면에서 바뀐 것은 적어 둔 값만 따라가게 한다 (원본이 없어진 것은 마지막 이름을 지킨다)
  UPDATE public.gl_partners g SET name = r.name, bizno = r.bizno, updated_at = now() FROM public._gl_partner_rows() r
   WHERE r.code = g.code AND g.kind <> 'etc' AND NOT r.gone AND (g.name IS DISTINCT FROM r.name OR g.bizno IS DISTINCT FROM r.bizno) AND NOT public._tax_has_resident(r.name);
  IF _n.g + _n.b + _n.k > 0 THEN PERFORM public._gl_log('partner', 'sync', 'sync', NULL, jsonb_build_object('customer', _n.c, 'vendor', _n.v, 'bank', _n.b, 'card', _n.k)); END IF;
  RETURN jsonb_build_object('added', _n.g + _n.b + _n.k, 'customer', _n.c, 'vendor', _n.v, 'bank', _n.b, 'card', _n.k);
END $$;

/*
 * p {code?, new_code?, name?, bizno?, is_active?, memo?, remove?}.
 * code 없이 = 기타 거래처 더하기. code + new_code = 코드 바꾸기(같은 번호대 안에서, 적어 둔 전표와 초기이월의 코드도 따라 바뀐다).
 * 고객·업체·통장·카드의 이름과 사업자번호는 그 화면의 것을 쓰므로 여기서 바꾸지 않는다. 지우기는 쓰인 적 없는 기타 거래처만.
 */
CREATE OR REPLACE FUNCTION public.gl_partner_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _who text := left(coalesce(public._actor_name(auth.uid()), '전산'), 40); _code int; _new int; _old public.gl_partners; _row public.gl_partners;
  _name text := nullif(left(btrim(regexp_replace(coalesce(p->>'name', ''), '\s+', ' ', 'g')), 80), ''); _memo text := nullif(left(btrim(coalesce(p->>'memo', '')), 200), ''); _biz text; _used boolean;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 해요'; END IF;
  IF NOT public._can_write_books() THEN RAISE EXCEPTION '전표 입력 권한이 있어야 거래처 코드를 고칠 수 있어요'; END IF;
  IF coalesce(p->>'code', '') <> '' AND p->>'code' !~ '^[0-9]{3,5}$' OR coalesce(p->>'new_code', '') <> '' AND p->>'new_code' !~ '^[0-9]{3,5}$' THEN RAISE EXCEPTION '거래처 코드는 숫자 3~5자리예요' USING HINT = 'gl_partner_code'; END IF;
  _code := nullif(p->>'code', '')::int; _new := nullif(p->>'new_code', '')::int;
  IF public._tax_has_resident(concat_ws(' ', _name, _memo)) THEN RAISE EXCEPTION '주민등록번호처럼 보이는 숫자가 있어요. 빼고 적어 주세요'; END IF;
  _biz := public._gl_bizno(p->>'bizno', true);
  PERFORM pg_advisory_xact_lock(hashtext('gl_partners'));
  IF _code IS NULL THEN
    IF _name IS NULL THEN RAISE EXCEPTION '거래처 이름을 적어 주세요'; END IF;
    IF _new IS NULL THEN SELECT coalesce(max(g.code), 100) + 1 INTO _new FROM public.gl_partners g WHERE g.code <= 97999; END IF;
    IF _new NOT BETWEEN 101 AND 97999 THEN RAISE EXCEPTION '기타 거래처의 코드는 101~97999 안에서 정해 주세요' USING HINT = 'gl_partner_code'; END IF;
    IF EXISTS (SELECT 1 FROM public.gl_partners g WHERE g.code = _new) THEN RAISE EXCEPTION '코드 %는 이미 쓰고 있어요', _new USING HINT = 'gl_partner_code'; END IF;
    INSERT INTO public.gl_partners (code, kind, name, bizno, is_active, memo, created_by_name, updated_by_name) VALUES (_new, 'etc', _name, _biz, coalesce((p->>'is_active')::boolean, true), _memo, _who, _who) RETURNING * INTO _row;
    PERFORM public._gl_log('partner', _row.code::text, 'create', NULL, to_jsonb(_row));
  ELSE
    SELECT * INTO _old FROM public.gl_partners WHERE code = _code FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '거래처 코드 %를 찾을 수 없어요', _code USING HINT = 'gl_partner_code'; END IF;
    _used := EXISTS (SELECT 1 FROM public.gl_manual m WHERE m.pc = _code OR m.lines @> jsonb_build_array(jsonb_build_object('pc', _code)))
          OR EXISTS (SELECT 1 FROM public.gl_partner_openings o WHERE o.rows @> jsonb_build_array(jsonb_build_object('pc', _code)));
    IF coalesce((p->>'remove')::boolean, false) THEN
      IF _old.kind <> 'etc' THEN RAISE EXCEPTION '고객·업체·통장·카드의 코드는 지우지 못해요. 「쓰지 않음」으로 꺼 주세요' USING HINT = 'gl_partner_used'; END IF;
      IF _used THEN RAISE EXCEPTION '이 코드는 전표나 초기이월에 쓰여서 지울 수 없어요. 「쓰지 않음」으로 꺼 주세요' USING HINT = 'gl_partner_used'; END IF;
      DELETE FROM public.gl_partners WHERE code = _code;
      PERFORM public._gl_log('partner', _code::text, 'delete', to_jsonb(_old), NULL);
      RETURN jsonb_build_object('removed', true);
    END IF;
    IF _new IS NOT NULL AND _new <> _code THEN
      IF (CASE _old.kind WHEN 'bank' THEN _new NOT BETWEEN 98000 AND 99599 WHEN 'card' THEN _new NOT BETWEEN 99600 AND 99999 ELSE _new NOT BETWEEN 101 AND 97999 END) THEN
        RAISE EXCEPTION '이 거래처의 코드는 %번대 안에서 정해 주세요', CASE _old.kind WHEN 'bank' THEN '98000~99599' WHEN 'card' THEN '99600~99999' ELSE '101~97999' END USING HINT = 'gl_partner_code'; END IF;
      IF EXISTS (SELECT 1 FROM public.gl_partners g WHERE g.code = _new) THEN RAISE EXCEPTION '코드 %는 이미 쓰고 있어요', _new USING HINT = 'gl_partner_code'; END IF;
      -- 적어 둔 전표와 초기이월의 코드 글자도 함께 바꾼다 (이름·금액은 그대로라 장부는 달라지지 않는다)
      UPDATE public.gl_manual m SET pc = CASE WHEN m.pc = _code THEN _new ELSE m.pc END,
             lines = (SELECT coalesce(jsonb_agg(CASE WHEN x.l->'pc' = to_jsonb(_code) THEN x.l || jsonb_build_object('pc', _new) ELSE x.l END ORDER BY x.i), '[]'::jsonb) FROM jsonb_array_elements(m.lines) WITH ORDINALITY x(l, i))
       WHERE m.pc = _code OR m.lines @> jsonb_build_array(jsonb_build_object('pc', _code));
      UPDATE public.gl_partner_openings o SET rows = (SELECT coalesce(jsonb_agg(CASE WHEN x.l->'pc' = to_jsonb(_code) THEN x.l || jsonb_build_object('pc', _new) ELSE x.l END ORDER BY x.i), '[]'::jsonb) FROM jsonb_array_elements(o.rows) WITH ORDINALITY x(l, i))
       WHERE o.rows @> jsonb_build_array(jsonb_build_object('pc', _code));
    END IF;
    UPDATE public.gl_partners g SET code = coalesce(_new, g.code), name = CASE WHEN g.kind = 'etc' AND _name IS NOT NULL THEN _name ELSE g.name END, bizno = CASE WHEN g.kind = 'etc' AND p ? 'bizno' THEN _biz ELSE g.bizno END,
           is_active = coalesce((p->>'is_active')::boolean, g.is_active), memo = CASE WHEN p ? 'memo' AND g.kind IN ('customer', 'vendor', 'etc') THEN _memo ELSE g.memo END, updated_at = now(), updated_by_name = _who
     WHERE g.code = _code RETURNING * INTO _row;
    PERFORM public._gl_log('partner', _row.code::text, CASE WHEN _row.code <> _code THEN 'recode' ELSE 'update' END, to_jsonb(_old), to_jsonb(_row));
  END IF;
  RETURN (SELECT jsonb_build_object('code', r.code, 'kind', r.kind, 'ref', r.ref, 'name', r.name, 'bizno', r.bizno, 'is_active', r.is_active, 'memo', r.memo) FROM public._gl_partner_rows() r WHERE r.code = _row.code);
END $$;

/*
 * p {code? | name?, company?, branch?}: 가이드 칸에 보일 거래처 한 곳.
 * 잔액과 최근 전표는 장부에 적힌 이름으로 찾는다 (이름이 같은 고객 둘은 장부에서 갈리지 않는다).
 * habits = 최근 400일 이 거래처 전표의 차·대 계정 조합과 횟수 → 자동분개 추천.
 */
CREATE OR REPLACE FUNCTION public.gl_partner_card(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _code int := CASE WHEN coalesce(p->>'code', '') ~ '^[0-9]{3,5}$' THEN (p->>'code')::int END; _name text := nullif(btrim(coalesce(p->>'name', '')), ''); _co text := nullif(p->>'company', ''); _br text := nullif(p->>'branch', '');
  _pay boolean := public._can_view_payroll(); _t date := (now() AT TIME ZONE 'Asia/Seoul')::date; _pj jsonb; _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF _co IS NOT NULL AND _co <> 'none' AND _co !~ '^[0-9a-fA-F-]{36}$' THEN RAISE EXCEPTION '사업자를 확인해 주세요'; END IF;
  IF _code IS NOT NULL THEN
    SELECT jsonb_build_object('code', r.code, 'kind', r.kind, 'ref', r.ref, 'name', r.name, 'bizno', r.bizno, 'is_active', r.is_active, 'memo', r.memo) INTO _pj FROM public._gl_partner_rows() r WHERE r.code = _code;
    IF _pj IS NULL THEN RAISE EXCEPTION '거래처 코드 %를 찾을 수 없어요', _code USING HINT = 'gl_partner_code'; END IF;
    _name := _pj->>'name';
  ELSIF _name IS NOT NULL THEN
    -- 이름 하나에 코드가 하나일 때만 그 코드의 것으로 본다
    SELECT CASE WHEN count(*) = 1 THEN (jsonb_agg(jsonb_build_object('code', r.code, 'kind', r.kind, 'ref', r.ref, 'name', r.name, 'bizno', r.bizno, 'is_active', r.is_active, 'memo', r.memo)))->0 END INTO _pj FROM public._gl_partner_rows() r WHERE r.name = _name;
  ELSE RAISE EXCEPTION '거래처를 골라 주세요'; END IF;
  WITH vs AS MATERIALIZED (
    SELECT v.* FROM public.gl_vouchers v
     WHERE (v.partner = _name OR (v.kind = 'manual' AND v.lines @> jsonb_build_array(jsonb_build_object('p', _name))))
       AND (_co IS NULL OR (_co = 'none' AND v.company_id IS NULL) OR v.company_id::text = _co) AND (_br IS NULL OR (_br = 'none' AND v.branch IS NULL) OR v.branch = _br)),
  vis AS MATERIALIZED (SELECT * FROM vs WHERE _pay OR NOT vs.secret),
  sd AS MATERIALIZED (
    SELECT vis.id, vis.d, vis.created_at, vis.lines, (SELECT coalesce(jsonb_agg(DISTINCT x->>'k' ORDER BY x->>'k'), '[]'::jsonb) FROM jsonb_array_elements(vis.lines) x WHERE x->>'s' = 'D') AS dr,
           (SELECT coalesce(jsonb_agg(DISTINCT x->>'k' ORDER BY x->>'k'), '[]'::jsonb) FROM jsonb_array_elements(vis.lines) x WHERE x->>'s' = 'C') AS cr
      FROM vis WHERE vis.d > _t - 400 AND vis.kind <> 'adjust' AND vis.lines <> '[]'::jsonb),
  hb AS (SELECT sd.dr, sd.cr, count(*)::int AS n, max(sd.d) AS last, (array_agg(sd.lines ORDER BY sd.d DESC, sd.created_at DESC, sd.id))[1] AS lines FROM sd GROUP BY sd.dr, sd.cr)
  SELECT jsonb_build_object('partner', _pj, 'name', _name,
    'bizno', coalesce(_pj->>'bizno', (SELECT public._gl_bizno(vis.bizno, false) FROM vis WHERE public._gl_bizno(vis.bizno, false) IS NOT NULL ORDER BY vis.d DESC LIMIT 1)),
    'balances', coalesce((SELECT jsonb_agg(jsonb_build_object('k', b.k, 'bal', b.bal) ORDER BY b.k) FROM (
        SELECT f.k, sum(f.amt)::bigint AS bal FROM public._gl_flat(_t, _co, _br, NULL) f WHERE f.p = _name AND (_pay OR NOT f.secret) GROUP BY f.k HAVING sum(f.amt) <> 0) b), '[]'::jsonb),
    'recent', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'd', r.d, 'source', r.source, 'kind', r.kind, 'memo', r.memo, 'total', public._gl_total(r.lines),
          'dr', (SELECT coalesce(jsonb_agg(DISTINCT x->>'k'), '[]'::jsonb) FROM jsonb_array_elements(r.lines) x WHERE x->>'s' = 'D'), 'cr', (SELECT coalesce(jsonb_agg(DISTINCT x->>'k'), '[]'::jsonb) FROM jsonb_array_elements(r.lines) x WHERE x->>'s' = 'C')) ORDER BY r.d DESC, r.id)
        FROM (SELECT * FROM vis ORDER BY vis.d DESC, vis.id LIMIT 8) r), '[]'::jsonb),
    'habits', coalesce((SELECT jsonb_agg(jsonb_build_object('dr', h.dr, 'cr', h.cr, 'n', h.n, 'last', h.last, 'lines', h.lines) ORDER BY h.n DESC, h.last DESC) FROM (SELECT * FROM hb ORDER BY hb.n DESC, hb.last DESC LIMIT 10) h), '[]'::jsonb),
    'hidden', (SELECT count(*) FROM vs WHERE vs.secret AND NOT _pay)) INTO _out;
  RETURN _out;
END $$;

-- ───────── 4. 거래처별 초기이월 ─────────
/*
 * 한 사업자의 기초 잔액 가운데 거래처로 나눈 계정의 줄. 나눈 합이 그 계정의 기초 금액과 다르면 다른 만큼을 거래처 없는 줄(i = 0)로 남겨 계정 합계를 지킨다.
 * gl_openings 의 그 계정 줄에 이미 거래처가 적혀 있으면 나눈 것을 쓰지 않는다 (한쪽만 쓴다).
 */
CREATE OR REPLACE FUNCTION public._gl_popen(p_co uuid) RETURNS TABLE (k text, p text, amt bigint, i int)
LANGUAGE sql STABLE SET search_path TO '' AS $$
  WITH po AS (SELECT r.l->>'k' AS k, nullif(btrim(r.l->>'partner'), '') AS p, coalesce((r.l->>'dr')::bigint, 0) - coalesce((r.l->>'cr')::bigint, 0) AS amt, r.i::int AS i
                FROM public.gl_partner_openings q CROSS JOIN LATERAL jsonb_array_elements(q.rows) WITH ORDINALITY r(l, i) WHERE q.company_id = p_co),
  op AS (SELECT x->>'k' AS k, sum(coalesce((x->>'dr')::bigint, 0) - coalesce((x->>'cr')::bigint, 0))::bigint AS amt, bool_or(nullif(btrim(x->>'p'), '') IS NOT NULL) AS has_p
           FROM public.gl_openings o CROSS JOIN LATERAL jsonb_array_elements(o.lines) x WHERE o.company_id = p_co GROUP BY 1),
  ok AS (SELECT s.k, coalesce(op.amt, 0) AS open, sum(s.amt)::bigint AS sum FROM po s LEFT JOIN op ON op.k = s.k WHERE NOT coalesce(op.has_p, false) GROUP BY s.k, op.amt)
  SELECT po.k, po.p, po.amt, po.i FROM po JOIN ok ON ok.k = po.k WHERE po.amt <> 0
  UNION ALL
  SELECT ok.k, NULL::text, ok.open - ok.sum, 0 FROM ok WHERE ok.open <> ok.sum
$$;

/* 장부에 드는 줄. 0164 와 같고, 기초 잔액 가운데 거래처로 나눈 계정은 나눈 줄로 바꿔 넣는다 */
CREATE OR REPLACE FUNCTION public._gl_flat(p_until date, p_co text, p_br text, p_keys text[])
RETURNS TABLE (vid uuid, d date, k text, amt bigint, p text, m text, i int, opening boolean, secret boolean)
LANGUAGE sql STABLE SET search_path TO '' SET jit TO 'off' AS $$
  SELECT v.id, v.d, x.l->>'k', CASE WHEN x.l->>'s' = 'D' THEN (x.l->>'a')::bigint ELSE -(x.l->>'a')::bigint END,
         coalesce(nullif(btrim(x.l->>'p'), ''), nullif(btrim(v.partner), '')), coalesce(nullif(x.l->>'m', ''), v.memo), x.i::int, false, v.secret
    FROM public.gl_vouchers v LEFT JOIN public.gl_openings o ON o.company_id = v.company_id AND o.as_of IS NOT NULL
         CROSS JOIN LATERAL jsonb_array_elements(v.lines) WITH ORDINALITY x(l, i)
   WHERE v.d <= p_until AND (o.as_of IS NULL OR v.d > o.as_of)
     AND (p_co IS NULL OR (p_co = 'none' AND v.company_id IS NULL) OR v.company_id::text = p_co) AND (p_br IS NULL OR (p_br = 'none' AND v.branch IS NULL) OR v.branch = p_br)
     AND (p_keys IS NULL OR x.l->>'k' = ANY (p_keys))
  UNION ALL
  SELECT NULL::uuid, o.as_of, x.l->>'k', coalesce((x.l->>'dr')::bigint, 0) - coalesce((x.l->>'cr')::bigint, 0), nullif(btrim(x.l->>'p'), ''), NULL::text, x.i::int, true, false
    FROM public.gl_openings o CROSS JOIN LATERAL (SELECT coalesce(array_agg(DISTINCT s.k), '{}'::text[]) AS ks FROM public._gl_popen(o.company_id) s) sk
         CROSS JOIN LATERAL jsonb_array_elements(o.lines) WITH ORDINALITY x(l, i)
   WHERE o.as_of IS NOT NULL AND o.as_of <= p_until AND (p_co IS NULL OR o.company_id::text = p_co) AND (p_br IS NULL OR p_br = 'none') AND (p_keys IS NULL OR x.l->>'k' = ANY (p_keys))
     AND NOT (x.l->>'k' = ANY (sk.ks))
  UNION ALL
  SELECT NULL::uuid, o.as_of, s.k, s.amt, s.p, NULL::text, 100000 + s.i, true, false
    FROM public.gl_openings o CROSS JOIN LATERAL public._gl_popen(o.company_id) s
   WHERE o.as_of IS NOT NULL AND o.as_of <= p_until AND (p_co IS NULL OR o.company_id::text = p_co) AND (p_br IS NULL OR p_br = 'none') AND (p_keys IS NULL OR s.k = ANY (p_keys))
$$;

CREATE OR REPLACE FUNCTION public.gl_partner_opening_get(p_company uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _q public.gl_partner_openings; _o public.gl_openings;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_company) THEN RAISE EXCEPTION '사업자를 골라 주세요'; END IF;
  SELECT * INTO _q FROM public.gl_partner_openings WHERE company_id = p_company;
  SELECT * INTO _o FROM public.gl_openings WHERE company_id = p_company;
  RETURN jsonb_build_object('company_id', p_company, 'rev', coalesce(_q.rev, 0), 'as_of', _o.as_of, 'rows', coalesce(_q.rows, '[]'::jsonb), 'can_write', public._can_write_books(), 'saved_by_name', _q.saved_by_name, 'saved_at', _q.saved_at,
    'check', coalesce((SELECT jsonb_agg(jsonb_build_object('k', z.k, 'opening', z.opening, 'sum', z.sum, 'ok', z.opening = z.sum AND NOT z.has_p, 'in_opening', z.has_p) ORDER BY z.k) FROM (
        SELECT s.k, coalesce(op.amt, 0)::bigint AS opening, s.sum, coalesce(op.has_p, false) AS has_p
          FROM (SELECT r->>'k' AS k, sum(coalesce((r->>'dr')::bigint, 0) - coalesce((r->>'cr')::bigint, 0))::bigint AS sum FROM jsonb_array_elements(coalesce(_q.rows, '[]'::jsonb)) r GROUP BY 1) s
          LEFT JOIN (SELECT x->>'k' AS k, sum(coalesce((x->>'dr')::bigint, 0) - coalesce((x->>'cr')::bigint, 0))::bigint AS amt, bool_or(nullif(btrim(x->>'p'), '') IS NOT NULL) AS has_p
                       FROM jsonb_array_elements(coalesce(_o.lines, '[]'::jsonb)) x GROUP BY 1) op ON op.k = s.k) z), '[]'::jsonb));
END $$;
/* p {company_id, rev, rows [{k, partner, pc?, dr, cr}]}. 합이 기초 잔액과 달라도 저장된다 (check 로 알린다). 기초 잔액의 기준일이 마감한 기간이면 거절 */
CREATE OR REPLACE FUNCTION public.gl_partner_opening_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _co uuid := nullif(p->>'company_id', '')::uuid; _rev int := coalesce((p->>'rev')::int, 0); _q public.gl_partner_openings; _o public.gl_openings; _x jsonb; _rows jsonb := '[]'::jsonb; _n int := 0; _k text; _pt text; _dr bigint; _cr bigint; _pc int;
  _who text := left(coalesce(public._actor_name(auth.uid()), '전산'), 40); _dup text;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 해요'; END IF;
  IF NOT public._can_write_books() THEN RAISE EXCEPTION '전표 입력 권한이 있어야 초기이월을 넣을 수 있어요'; END IF;
  IF _co IS NULL OR NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _co) THEN RAISE EXCEPTION '사업자를 골라 주세요'; END IF;
  IF jsonb_typeof(coalesce(p->'rows', '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION '초기이월 줄을 확인해 주세요'; END IF;
  IF jsonb_array_length(coalesce(p->'rows', '[]'::jsonb)) > 5000 THEN RAISE EXCEPTION '거래처별 초기이월은 5,000줄까지 넣을 수 있어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('gl_openings|' || _co::text));
  SELECT * INTO _o FROM public.gl_openings WHERE company_id = _co;
  SELECT * INTO _q FROM public.gl_partner_openings WHERE company_id = _co FOR UPDATE;
  IF coalesce(_q.rev, 0) <> _rev THEN RAISE EXCEPTION '다른 사람이 먼저 초기이월을 고쳤어요. 다시 열어서 고쳐 주세요' USING HINT = 'gl_stale'; END IF;
  FOR _x IN SELECT e FROM jsonb_array_elements(coalesce(p->'rows', '[]'::jsonb)) e LOOP
    _n := _n + 1;
    _k := btrim(coalesce(_x->>'k', ''));
    IF _k !~ '^acc:[0-9]{3,6}$' THEN RAISE EXCEPTION '%번째 줄의 계정을 목록에서 골라 주세요', _n; END IF;
    IF coalesce(_x->>'dr', '0') !~ '^[0-9]{1,13}$' OR coalesce(_x->>'cr', '0') !~ '^[0-9]{1,13}$' THEN RAISE EXCEPTION '%번째 줄의 금액은 원 단위 숫자로 적어 주세요', _n; END IF;
    _dr := coalesce(_x->>'dr', '0')::bigint; _cr := coalesce(_x->>'cr', '0')::bigint;
    CONTINUE WHEN _dr = 0 AND _cr = 0;
    _pt := nullif(left(btrim(regexp_replace(coalesce(_x->>'partner', ''), '\s+', ' ', 'g')), 80), '');
    IF _pt IS NULL THEN RAISE EXCEPTION '%번째 줄에 거래처가 없어요', _n; END IF;
    IF public._tax_has_resident(_pt) THEN RAISE EXCEPTION '%번째 줄에 주민등록번호처럼 보이는 숫자가 있어요. 빼고 적어 주세요', _n; END IF;
    _pc := CASE WHEN coalesce(_x->>'pc', '') ~ '^[0-9]{3,5}$' AND (_x->>'pc')::int BETWEEN 101 AND 99999 THEN (_x->>'pc')::int END;
    _rows := _rows || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('k', _k, 'partner', _pt, 'pc', _pc, 'dr', _dr, 'cr', _cr)));
  END LOOP;
  IF jsonb_array_length(_rows) > 0 THEN
    IF _o.as_of IS NULL THEN RAISE EXCEPTION '사업자의 기초 잔액(전기이월)을 먼저 넣어 주세요. 거래처별 초기이월은 그 금액을 거래처로 나누는 것이에요'; END IF;
    -- 한쪽만 쓴다: 기초 잔액 줄에 거래처를 적어 둔 계정은 여기서 다시 나누지 않는다
    SELECT string_agg(DISTINCT substr(x->>'k', 5), ', ') INTO _dup FROM jsonb_array_elements(_o.lines) x WHERE nullif(btrim(x->>'p'), '') IS NOT NULL AND _rows @> jsonb_build_array(jsonb_build_object('k', x->>'k'));
    IF _dup IS NOT NULL THEN RAISE EXCEPTION '계정 %는 전기이월에 거래처가 이미 적혀 있어요. 한쪽에만 적어 주세요', _dup USING HINT = 'gl_opening_has_partner'; END IF;
  END IF;
  PERFORM 1 FROM public.ledger_settings s WHERE s.id = 1 FOR SHARE;
  IF public._is_closed_date(_o.as_of) THEN PERFORM public._close_refuse(_o.as_of, '초기이월은'); END IF;
  INSERT INTO public.gl_partner_openings (company_id, rows, rev, saved_by, saved_by_name, saved_at) VALUES (_co, _rows, 1, auth.uid(), _who, now())
    ON CONFLICT (company_id) DO UPDATE SET rows = excluded.rows, rev = public.gl_partner_openings.rev + 1, saved_by = excluded.saved_by, saved_by_name = excluded.saved_by_name, saved_at = excluded.saved_at;
  PERFORM public._gl_log('popening', _co::text, CASE WHEN jsonb_array_length(_rows) = 0 THEN 'clear' ELSE 'save' END, CASE WHEN _q.company_id IS NULL THEN NULL ELSE jsonb_build_object('rows', _q.rows) END, jsonb_build_object('rows', _rows));
  RETURN public.gl_partner_opening_get(_co);
END $$;

-- ───────── 5. 매입매출장 ─────────
/*
 * p {from, to, company?, branch?, side: sale | buy | all, type?, q?, limit?, offset?}: 부가세 칸이 있는 전표.
 * 유형 번호는 화면이 정한다. 여기서는 셈에 쓸 증빙만 준다: 홈택스 계산서와 이어졌는지, 카드, 현금영수증, 공제 여부.
 * 판매는 계산서와 한 건씩 이어 두지 않으므로 invoice 가 null(모름)이다.
 */
CREATE OR REPLACE FUNCTION public.gl_trades(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _from date; _to date; _co text := nullif(p->>'company', ''); _br text := nullif(p->>'branch', ''); _side text := coalesce(nullif(p->>'side', ''), 'all'); _type text := nullif(p->>'type', '');
  _q text := lower(regexp_replace(coalesce(p->>'q', ''), '\s', '', 'g')); _pay boolean := public._can_view_payroll(); _lim int := least(greatest(coalesce((p->>'limit')::int, 500), 1), 20000); _off int := greatest(coalesce((p->>'offset')::int, 0), 0); _out jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  _from := public._gl_date(p->>'from', '기간'); _to := public._gl_date(p->>'to', '기간');
  IF _to < _from OR _to - _from > 400 THEN RAISE EXCEPTION '기간을 확인해 주세요(1년까지)'; END IF;
  IF _side NOT IN ('sale', 'buy', 'all') THEN RAISE EXCEPTION '매출인지 매입인지 확인해 주세요'; END IF;
  IF _co IS NOT NULL AND _co <> 'none' AND _co !~ '^[0-9a-fA-F-]{36}$' THEN RAISE EXCEPTION '사업자를 확인해 주세요'; END IF;
  WITH base AS MATERIALIZED (
    SELECT v.id, v.d, v.key, v.kind, v.source, v.partner, v.bizno, v.memo, v.vat, v.company_id, v.branch, v.origin_type, v.origin_id, v.secret, coalesce(v.vat->>'code', v.vat->>'type', '') AS code
      FROM public.gl_vouchers v
     WHERE v.vat IS NOT NULL AND v.d BETWEEN _from AND _to AND (_co IS NULL OR (_co = 'none' AND v.company_id IS NULL) OR v.company_id::text = _co) AND (_br IS NULL OR (_br = 'none' AND v.branch IS NULL) OR v.branch = _br)),
  f AS MATERIALIZED (
    SELECT b.*, CASE WHEN b.code >= '50' THEN 'buy' ELSE 'sale' END AS side FROM base b
     WHERE (_pay OR NOT b.secret) AND (_side = 'all' OR (_side = 'buy') = (b.code >= '50')) AND (_type IS NULL OR b.code = _type)
       AND (_q = '' OR lower(regexp_replace(concat(b.partner, b.memo, b.vat->>'item', b.bizno), '\s', '', 'g')) LIKE '%' || replace(replace(_q, '%', '\%'), '_', '\_') || '%' OR abs((b.vat->>'total')::bigint)::text = replace(_q, ',', ''))),
  pg AS (SELECT * FROM f ORDER BY f.d, f.key, f.id LIMIT _lim OFFSET _off)
  SELECT jsonb_build_object('n', (SELECT count(*) FROM f),
    'sums', (SELECT jsonb_build_object('supply', coalesce(sum((f.vat->>'supply')::bigint), 0), 'vat', coalesce(sum((f.vat->>'vat')::bigint), 0), 'total', coalesce(sum((f.vat->>'total')::bigint), 0)) FROM f),
    'hidden', (SELECT count(*) FROM base WHERE base.secret AND NOT _pay), 'no_company', (SELECT count(*) FROM f WHERE f.company_id IS NULL),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object('id', g.id, 'd', g.d, 'kind', g.kind, 'source', g.source, 'side', g.side, 'code', g.code, 'partner', g.partner, 'bizno', public._gl_bizno(g.bizno, false), 'memo', g.memo,
          'item', g.vat->>'item', 'qty', g.vat->'qty', 'price', g.vat->'price', 'supply', (g.vat->>'supply')::bigint, 'vat', (g.vat->>'vat')::bigint, 'total', (g.vat->>'total')::bigint,
          'company_id', g.company_id, 'branch', g.branch, 'origin_type', g.origin_type, 'origin_id', g.origin_id, 'pay', g.vat->>'pay', 'e', g.vat->'e', 'no_deduct', g.vat->>'no_deduct',
          'proof', CASE
            WHEN g.kind = 'manual' THEN jsonb_build_object('invoice', g.vat->'e', 'card', g.code IN ('17', '18', '19', '57', '58', '59'), 'cash_receipt', g.code IN ('22', '23', '24', '61', '62'),
                                                            'deduct', CASE WHEN g.side = 'buy' THEN g.code <> '54' AND g.vat->>'no_deduct' IS NULL END, 'proof_type', NULL)
            WHEN pu.id IS NOT NULL THEN jsonb_build_object('invoice', coalesce(pu.tax_invoice, false), 'card', coalesce(pu.payment_method, '') ~ '카드|신용', 'cash_receipt', false,
                                                            'deduct', coalesce(pu.tax_invoice, false) OR coalesce(pu.payment_method, '') ~ '카드|신용', 'proof_type', NULL)
            WHEN ex.id IS NOT NULL THEN jsonb_build_object('invoice', coalesce(ex.proof_type IN ('세금계산서', '계산서'), false) OR EXISTS (SELECT 1 FROM public.tax_invoice_links l WHERE l.target_type = 'expense' AND l.target_id = ex.id),
                                                            'card', coalesce(ex.proof_type = '카드', coalesce(ex.payment_method, '') ~ '카드|신용'), 'cash_receipt', coalesce(ex.proof_type = '현금영수증', false),
                                                            'deduct', ex.vat_deductible, 'proof_type', ex.proof_type)
            ELSE jsonb_build_object('invoice', NULL, 'card', false, 'cash_receipt', false, 'deduct', NULL, 'proof_type', NULL) END) ORDER BY g.d, g.key, g.id)
        FROM pg g LEFT JOIN public.purchases pu ON g.origin_type = 'purchase' AND pu.id = g.origin_id LEFT JOIN public.expenses ex ON g.origin_type = 'expense' AND ex.id = g.origin_id), '[]'::jsonb)) INTO _out;
  RETURN _out;
END $$;

-- ───────── 6. 자금 ─────────
/*
 * 날짜별 들어올 돈·나갈 돈: 손으로 적은 계획 + 전산이 아는 것(경영 현황의 60일 흐름과 같은 출처).
 * 다른 화면의 금액은 그 화면 권한이 있을 때만 넣는다. 지난 날짜인데 아직 남은 것은 기간이 오늘을 품을 때 함께 준다.
 */
CREATE OR REPLACE FUNCTION public._fund_flows(p_from date, p_to date)
RETURNS TABLE (on_day date, dir text, amount bigint, title text, src text, id uuid, grp text, company_id uuid, done boolean, url text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
#variable_conflict use_column
DECLARE _u uuid := auth.uid(); _t date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  RETURN QUERY
  SELECT f.on_day, f.dir, f.amount, f.title, 'plan'::text, f.id, f.grp, f.company_id, f.done, NULL::text FROM public.fund_plans f
   WHERE f.repeat = 'none' AND (f.on_day BETWEEN p_from AND p_to OR (NOT f.done AND f.on_day < p_from AND f.on_day < _t AND p_from <= _t AND p_to >= _t))
  UNION ALL
  SELECT z.d, f.dir, f.amount, f.title, 'plan', f.id, f.grp, f.company_id, false, NULL FROM public.fund_plans f
   CROSS JOIN LATERAL generate_series(0, 36) n
   CROSS JOIN LATERAL (SELECT m.m0 + least(extract(day FROM f.on_day)::int, extract(day FROM m.m0 + interval '1 month - 1 day')::int) - 1 AS d FROM (SELECT (date_trunc('month', f.on_day) + make_interval(months => n))::date AS m0) m) z
   WHERE f.repeat = 'monthly' AND NOT f.done AND z.d BETWEEN p_from AND p_to AND z.d <= coalesce(f.until, (f.on_day + interval '1 year')::date)
  UNION ALL
  SELECT g.on_day, CASE WHEN g.amount >= 0 THEN 'in' ELSE 'out' END, abs(g.amount)::bigint, g.title, CASE g.kind WHEN 'interest' THEN 'loan_interest' WHEN 'maturity' THEN 'loan_due' ELSE g.kind END, NULL::uuid, NULL::text, NULL::uuid, false, g.url
    FROM public._mg_flow(_t, greatest(p_to, _t), public._due_ok(_u, 'view_receivables'), public._due_ok(_u, 'view_purchases') OR public._due_ok(_u, 'manage_purchases'), public._can_view_accounting(), true) g
   WHERE g.amount <> 0 AND g.on_day <= p_to AND (g.on_day >= p_from OR (g.on_day < _t AND p_from <= _t AND p_to >= _t));
END $$;
/* 권한이 없어 빠진 출처의 이름 */
CREATE OR REPLACE FUNCTION public._fund_missing() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT to_jsonb(array_remove(ARRAY[CASE WHEN NOT public._due_ok(auth.uid(), 'view_receivables') THEN 'promise' END,
    CASE WHEN NOT (public._due_ok(auth.uid(), 'view_purchases') OR public._due_ok(auth.uid(), 'manage_purchases')) THEN 'vendor' END, CASE WHEN NOT public._can_view_accounting() THEN 'bill' END, CASE WHEN NOT public._can_view_accounting() THEN 'settle' END], NULL))
$$;
CREATE OR REPLACE FUNCTION public._fund_flow_json(p_from date, p_to date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('on', f.on_day, 'dir', f.dir, 'amount', f.amount, 'title', f.title, 'src', f.src, 'id', f.id, 'grp', f.grp, 'company_id', f.company_id, 'done', f.done, 'url', f.url,
           'late', f.on_day < (now() AT TIME ZONE 'Asia/Seoul')::date AND NOT f.done) ORDER BY f.on_day, f.src, f.title, f.amount), '[]'::jsonb)
    FROM public._fund_flows(p_from, p_to) f
$$;

/* 일일자금명세: 통장마다 전일잔액·입금·출금·당일잔액(통장 화면과 같은 값), 현금, 그날 들고 난 줄, 어음·대출 잔액, 앞으로 7일 */
CREATE OR REPLACE FUNCTION public.fund_daily(p_on date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _on date := coalesce(p_on, (now() AT TIME ZONE 'Asia/Seoul')::date); _acc boolean := public._can_view_accounting(); _sees boolean; _out jsonb;
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  IF _on < DATE '2000-01-01' OR _on > (now() AT TIME ZONE 'Asia/Seoul')::date + 1 THEN RAISE EXCEPTION '날짜를 확인해 주세요'; END IF;
  _sees := public._bank_sees_payroll();
  SELECT jsonb_build_object('on', _on,
    'accounts', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'name', a.nickname, 'bank', a.bank_name, 'masked', a.account_number_masked, 'company_id', a.company_id, 'company', a.company_name,
          'prev', CASE WHEN a.opening_date <= _on THEN coalesce(y.balance, a.opening_balance) END, 'in', a.day_in, 'out', a.day_out, 'bal', CASE WHEN a.opening_date <= _on THEN a.balance END,
          'last_on', (a.last_tx_at AT TIME ZONE 'Asia/Seoul')::date, 'gaps', a.gap_count) ORDER BY a.sort_order, a.nickname)
        FROM public.bank_account_balances(_on) a LEFT JOIN public.bank_account_balances(_on - 1) y ON y.id = a.id AND y.opening_date <= _on - 1 WHERE a.is_active OR a.day_in <> 0 OR a.day_out <> 0 OR a.balance <> 0), '[]'::jsonb),
    'cash', (SELECT coalesce(jsonb_agg(jsonb_build_object('branch', c.branch, 'prev', c.before_balance, 'in', c.period_in, 'out', c.period_out, 'bal', c.before_balance + c.period_in - c.period_out)), '[]'::jsonb) FROM public.cash_book_summary(_on, _on) c
              WHERE c.opening_date IS NOT NULL OR c.balance <> 0 OR c.period_in <> 0 OR c.period_out <> 0), -- 현금 출납부를 쓰지 않는 지점은 0 이 아니라 줄이 없다
    'bills', CASE WHEN _acc THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'branch', b.branch, 'due_on', b.due_on, 'left', b.remaining, 'late', b.due_on < _on) ORDER BY b.due_on NULLS LAST, b.id), '[]'::jsonb) FROM public._yanmar_open_bills() b) END,
    'loans', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'name', coalesce(nullif(btrim(n.nickname), ''), n.lender || ' ' || n.loan_kind), 'company_id', n.company_id, 'bal', n.balance, 'maturity', n.maturity_date) ORDER BY n.maturity_date, n.id), '[]'::jsonb)
                FROM public.loans n WHERE n.status = 'active'),
    'moves', coalesce((SELECT jsonb_agg(m.j ORDER BY m.ord, m.at, m.seq) FROM (
        SELECT 1 AS ord, t.occurred_at AS at, coalesce(t.line_no, 0) AS seq, jsonb_build_object('src', 'bank', 'at', CASE WHEN t.time_known THEN t.occurred_at END, 'account', a.nickname, 'dir', t.direction, 'amount', t.amount,
                 'party', t.counterparty, 'memo', t.description, 'sorted', t.match_status <> 'pending') AS j
          FROM public.bank_transactions t JOIN public.bank_accounts a ON a.id = t.bank_account_id WHERE t.tx_date = _on AND t.tx_date >= a.opening_date AND (_sees OR NOT (t.match_kinds @> ARRAY['payroll']))
        UNION ALL
        SELECT 2, NULL, e.seq_no, jsonb_build_object('src', 'cash', 'at', NULL, 'account', '현금 ' || e.branch, 'dir', e.direction, 'amount', e.amount, 'party', e.counterparty, 'memo', e.description, 'sorted', true)
          FROM public.cash_book_entries e WHERE e.entry_date = _on) m), '[]'::jsonb),
    'hidden_payroll', CASE WHEN _sees THEN 0 ELSE (SELECT count(*) FROM public.bank_transactions t WHERE t.tx_date = _on AND t.match_kinds @> ARRAY['payroll']) END,
    'next7', public._fund_flow_json(_on, _on + 7), -- 기준일 것부터. 기한이 지났는데 안 끝난 것은 late 로 함께 (기간이 오늘을 품을 때)
    'missing', public._fund_missing()) INTO _out;
  RETURN _out;
END $$;

/* 자금 계획의 밑감: 날짜별 줄과 오늘 통장·현금 잔액. 기간은 180일까지. 모두 예상이다 */
CREATE OR REPLACE FUNCTION public.fund_outlook(p_from date, p_to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _t date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 180 THEN RAISE EXCEPTION '기간을 확인해 주세요(180일까지)'; END IF;
  RETURN jsonb_build_object('from', p_from, 'to', p_to, 'today', _t,
    'bal', (SELECT sum(a.balance)::bigint FROM public.bank_account_balances(_t) a WHERE a.is_active AND a.opening_date <= _t),
    'cash', (SELECT sum(c.balance)::bigint FROM public.cash_book_summary(_t, _t) c WHERE c.opening_date IS NOT NULL OR c.balance <> 0),
    'rows', public._fund_flow_json(p_from, p_to), 'missing', public._fund_missing());
END $$;

CREATE OR REPLACE FUNCTION public._fund_plan_json(f public.fund_plans) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO '' AS $$
  SELECT jsonb_build_object('id', f.id, 'rev', f.rev, 'on', f.on_day, 'dir', f.dir, 'amount', f.amount, 'title', f.title, 'grp', f.grp, 'company_id', f.company_id, 'repeat', f.repeat, 'until', f.until, 'done', f.done, 'memo', f.memo,
    'created_by_name', f.created_by_name, 'updated_at', f.updated_at)
$$;
/* p {from?, to?, done?}: 손으로 적은 계획. 달마다 되풀이하는 것은 날짜와 상관없이 함께 준다 */
CREATE OR REPLACE FUNCTION public.fund_plan_list(p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _from date := nullif(p->>'from', '')::date; _to date := nullif(p->>'to', '')::date; _done boolean := CASE WHEN jsonb_typeof(p->'done') = 'boolean' THEN (p->>'done')::boolean END;
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  RETURN jsonb_build_object('can_write', public._can_manage_bank(),
    'rows', coalesce((SELECT jsonb_agg(public._fund_plan_json(f) ORDER BY f.on_day, f.created_at, f.id) FROM public.fund_plans f
                       WHERE (_done IS NULL OR f.done = _done) AND (f.repeat = 'monthly' OR ((_from IS NULL OR f.on_day >= _from) AND (_to IS NULL OR f.on_day <= _to)))), '[]'::jsonb));
END $$;
/* p {id?, rev?, on, dir, amount, title, grp?, company_id?, repeat?, until?, done?, memo?} */
CREATE OR REPLACE FUNCTION public.fund_plan_save(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _id uuid := nullif(p->>'id', '')::uuid; _on date; _until date; _dir text := coalesce(p->>'dir', ''); _title text := nullif(left(btrim(regexp_replace(coalesce(p->>'title', ''), '\s+', ' ', 'g')), 80), '');
  _grp text := nullif(left(btrim(coalesce(p->>'grp', '')), 30), ''); _memo text := nullif(left(btrim(coalesce(p->>'memo', '')), 200), ''); _co uuid := nullif(p->>'company_id', '')::uuid; _rep text := coalesce(nullif(p->>'repeat', ''), 'none');
  _who text := left(coalesce(public._actor_name(auth.uid()), '직원'), 40); _old public.fund_plans; _f public.fund_plans;
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  IF NOT public._can_manage_bank() THEN RAISE EXCEPTION '통장·자금을 고칠 권한이 있어야 계획을 적을 수 있어요'; END IF;
  _on := public._gl_date(p->>'on', '날짜');
  IF nullif(p->>'until', '') IS NOT NULL THEN _until := public._gl_date(p->>'until', '끝나는 날'); END IF;
  IF _dir NOT IN ('in', 'out') THEN RAISE EXCEPTION '들어올 돈인지 나갈 돈인지 골라 주세요'; END IF;
  IF coalesce(p->>'amount', '') !~ '^[0-9]{1,12}$' OR (p->>'amount')::bigint <= 0 THEN RAISE EXCEPTION '금액을 원 단위 숫자로 적어 주세요'; END IF;
  IF _title IS NULL THEN RAISE EXCEPTION '무엇인지 제목을 적어 주세요'; END IF;
  IF public._tax_has_resident(concat_ws(' ', _title, _memo, _grp)) THEN RAISE EXCEPTION '주민등록번호처럼 보이는 숫자가 있어요. 빼고 적어 주세요'; END IF;
  IF _rep NOT IN ('none', 'monthly') THEN RAISE EXCEPTION '되풀이 방법을 확인해 주세요'; END IF;
  IF _rep = 'none' THEN _until := NULL; ELSIF _until IS NOT NULL AND _until < _on THEN RAISE EXCEPTION '끝나는 날이 시작보다 앞이에요'; END IF;
  IF _co IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _co) THEN RAISE EXCEPTION '사업자를 확인해 주세요'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.fund_plans (on_day, dir, amount, title, grp, company_id, repeat, until, done, memo, created_by, created_by_name, updated_by_name)
    VALUES (_on, _dir, (p->>'amount')::bigint, _title, _grp, _co, _rep, _until, coalesce((p->>'done')::boolean, false), _memo, auth.uid(), _who, _who) RETURNING * INTO _f;
  ELSE
    SELECT * INTO _old FROM public.fund_plans WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '계획을 찾을 수 없어요. 지워졌을 수 있어요' USING HINT = 'gl_gone'; END IF;
    IF _old.rev <> coalesce((p->>'rev')::int, -1) THEN RAISE EXCEPTION '다른 사람이 먼저 이 계획을 고쳤어요. 다시 열어서 고쳐 주세요' USING HINT = 'gl_stale'; END IF;
    UPDATE public.fund_plans SET on_day = _on, dir = _dir, amount = (p->>'amount')::bigint, title = _title, grp = _grp, company_id = _co, repeat = _rep, until = _until, done = coalesce((p->>'done')::boolean, done), memo = _memo,
           rev = rev + 1, updated_at = now(), updated_by_name = _who WHERE id = _id RETURNING * INTO _f;
  END IF;
  RETURN public._fund_plan_json(_f);
END $$;
/* p {id, rev} */
CREATE OR REPLACE FUNCTION public.fund_plan_delete(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _id uuid := nullif(p->>'id', '')::uuid; _old public.fund_plans;
BEGIN
  IF NOT public._can_view_bank() THEN RAISE EXCEPTION '통장을 볼 권한이 없어요'; END IF;
  IF NOT public._can_manage_bank() THEN RAISE EXCEPTION '통장·자금을 고칠 권한이 있어야 계획을 지울 수 있어요'; END IF;
  SELECT * INTO _old FROM public.fund_plans WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('deleted', false); END IF;
  IF _old.rev <> coalesce((p->>'rev')::int, -1) THEN RAISE EXCEPTION '다른 사람이 먼저 이 계획을 고쳤어요. 다시 열어서 확인해 주세요' USING HINT = 'gl_stale'; END IF;
  DELETE FROM public.fund_plans WHERE id = _id;
  RETURN jsonb_build_object('deleted', true);
END $$;

-- ───────── 7. 권한 ─────────
REVOKE ALL ON FUNCTION public._gl_vat_acc(boolean), public._gl_bizno(text, boolean), public._gl_manual_vat(jsonb, jsonb, boolean), public._gl_manual_lines(jsonb, boolean), public._gl_manual_json(public.gl_manual), public._gl_manual_post(uuid),
  public._gl_partner_rows(), public._gl_partner_missing(), public._gl_popen(uuid), public._gl_flat(date, text, text, text[]), public._fund_flows(date, date), public._fund_missing(), public._fund_flow_json(date, date),
  public._fund_plan_json(public.fund_plans) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.gl_manual_list(jsonb), public.gl_manual_save(jsonb), public.gl_manual_decide(jsonb), public.gl_manual_bulk(jsonb), public.gl_voucher(jsonb), public.gl_partner_list(jsonb), public.gl_partner_sync(), public.gl_partner_save(jsonb),
  public.gl_partner_card(jsonb), public.gl_partner_opening_get(uuid), public.gl_partner_opening_save(jsonb), public.gl_trades(jsonb), public.fund_daily(date), public.fund_outlook(date, date), public.fund_plan_list(jsonb), public.fund_plan_save(jsonb),
  public.fund_plan_delete(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gl_manual_list(jsonb), public.gl_manual_save(jsonb), public.gl_manual_decide(jsonb), public.gl_manual_bulk(jsonb), public.gl_voucher(jsonb), public.gl_partner_list(jsonb), public.gl_partner_sync(), public.gl_partner_save(jsonb),
  public.gl_partner_card(jsonb), public.gl_partner_opening_get(uuid), public.gl_partner_opening_save(jsonb), public.gl_trades(jsonb), public.fund_daily(date), public.fund_outlook(date, date), public.fund_plan_list(jsonb), public.fund_plan_save(jsonb),
  public.fund_plan_delete(jsonb) TO authenticated, service_role;

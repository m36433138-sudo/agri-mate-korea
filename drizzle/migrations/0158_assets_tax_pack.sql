-- 장부 자산(고정자산)과 감가상각, 세무사 꾸러미 기록 (0158). 0157 다음에 실행한다.
-- · 상각 방법·내용연수·상각률은 사람이(세무사가) 정한 값만 쓴다. 전산은 정해 주지 않고, 확인 전이면 「세무사 확인 전」으로 보인다
-- · 상각비는 매달 말일의 결산 전표로 들어간다(0157 _gl_draft_assets). 마감한 달 것이 달라지면 정정 전표로 간다
-- · 꾸러미 파일은 이 컴퓨터(휴대폰)에서 만들고 저장하지 않는다. 여기에는 무엇을 언제 보냈는지만 남는다. 전산이 보내지 않는다

CREATE TABLE IF NOT EXISTS public.fixed_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid REFERENCES public.companies(id),
  branch text CHECK (branch IN ('장흥', '강진')),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  category text NOT NULL CHECK (category IN ('토지', '건물', '차량', '기계장치', '비품')),
  source_table text CHECK (source_table IN ('assets_vehicles', 'assets_equipment', 'assets_properties')),
  source_id uuid,
  acquired_on date NOT NULL CHECK (acquired_on BETWEEN DATE '1950-01-01' AND DATE '2100-12-31'),
  cost bigint NOT NULL CHECK (cost BETWEEN 1 AND 100000000000),
  method text NOT NULL DEFAULT '안 정함' CHECK (method IN ('정액', '정률', '안 함', '안 정함')),
  life_years int CHECK (life_years BETWEEN 1 AND 60),
  rate numeric CHECK (rate > 0 AND rate < 1),          -- 정률법 상각률 (세무사가 알려 준 값, 0.451 = 45.1%)
  confirmed boolean NOT NULL DEFAULT false,            -- 세무사가 확인한 방법·내용연수인지
  opening_accumulated bigint NOT NULL DEFAULT 0 CHECK (opening_accumulated >= 0),
  opening_on date,                                     -- 이 날까지 이미 상각한 돈이 opening_accumulated
  disposed_on date, disposed_amount bigint CHECK (disposed_amount >= 0),
  memo text CHECK (char_length(memo) <= 300),
  deleted_at timestamptz,
  created_by uuid DEFAULT auth.uid(), updated_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fixed_assets_method CHECK (CASE method WHEN '정액' THEN life_years IS NOT NULL WHEN '정률' THEN rate IS NOT NULL AND life_years IS NOT NULL ELSE true END AND (category <> '토지' OR method = '안 함')),
  CONSTRAINT fixed_assets_opening CHECK (opening_accumulated <= cost AND (opening_accumulated = 0 OR opening_on IS NOT NULL) AND (opening_on IS NULL OR opening_on >= acquired_on)),
  CONSTRAINT fixed_assets_disposed CHECK (disposed_on IS NULL OR disposed_on >= acquired_on),
  CONSTRAINT fixed_assets_source CHECK ((source_table IS NULL) = (source_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS fixed_assets_source_key ON public.fixed_assets (source_table, source_id) WHERE deleted_at IS NULL AND source_id IS NOT NULL;
ALTER TABLE public.fixed_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fixed_assets FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_audit ON public.fixed_assets;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.fixed_assets FOR EACH ROW EXECUTE FUNCTION public.audit_row();

/* 달마다의 상각비 (src/lib/fixedAssets.ts schedule 과 같다).
   정액: 매달 floor(산 값 ÷ 내용연수 ÷ 12), 마지막 달에 1,000원만 남기고 나머지. 정률: 해마다 첫 장부가 × 상각률 ÷ 12. 산 달부터 세고 판 달까지 센다 */
CREATE OR REPLACE FUNCTION public._fa_schedule(p_id uuid, p_until date)
RETURNS TABLE(m date, amount bigint, accumulated bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
#variable_conflict use_column
DECLARE _a public.fixed_assets; _m date; _end date; _acc bigint; _cap bigint; _i int; _x bigint; _ym bigint := 0;
BEGIN
  SELECT * INTO _a FROM public.fixed_assets f WHERE f.id = p_id;
  IF NOT FOUND OR _a.method NOT IN ('정액', '정률') THEN RETURN; END IF;
  _cap := greatest(_a.cost - 1000, 0); _acc := _a.opening_accumulated;
  _m := date_trunc('month', coalesce(_a.opening_on + 1, _a.acquired_on))::date;
  _end := date_trunc('month', least(p_until, coalesce(_a.disposed_on, p_until)))::date;
  _ym := floor((_a.cost - _acc) * coalesce(_a.rate, 0) / 12)::bigint;
  WHILE _m <= _end AND _acc < _cap LOOP
    _i := (extract(year FROM _m)::int - extract(year FROM _a.acquired_on)::int) * 12 + extract(month FROM _m)::int - extract(month FROM _a.acquired_on)::int + 1;
    IF _a.method = '정액' THEN _x := CASE WHEN _i >= _a.life_years * 12 THEN _cap - _acc ELSE _a.cost / (_a.life_years * 12) END;
    ELSE
      IF extract(month FROM _m) = 1 THEN _ym := floor((_a.cost - _acc) * _a.rate / 12)::bigint; END IF;
      _x := _ym;
    END IF;
    _x := least(_x, _cap - _acc);
    IF _x <= 0 THEN RETURN; END IF;
    _acc := _acc + _x; m := _m; amount := _x; accumulated := _acc; RETURN NEXT;
    _m := (_m + interval '1 month')::date;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public._gl_draft_assets(p_from date, p_to date)
RETURNS TABLE(key text, d date, company_id uuid, branch text, partner text, memo text, flags text[], lines jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT 'dep|' || f.id || '|' || to_char(s.m, 'YYYY-MM'), e.d, f.company_id, f.branch, f.name, to_char(s.m, 'YYYY"년" FMMM"월분"') || ' 감가상각 · ' || f.method, CASE WHEN f.confirmed THEN '{}'::text[] ELSE ARRAY['내용연수 세무사 확인 전'] END,
         public._gl_lines(ARRAY['asset:dep', 'asset:acc:' || f.category], ARRAY[s.amount, -s.amount])
    FROM public.fixed_assets f, LATERAL public._fa_schedule(f.id, least(p_to, (date_trunc('month', current_date) + interval '1 month - 1 day')::date)) s, LATERAL (SELECT (s.m + interval '1 month - 1 day')::date AS d) e
   WHERE f.deleted_at IS NULL AND e.d BETWEEN p_from AND p_to
$$;

CREATE OR REPLACE FUNCTION public.fixed_asset_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _t date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  RETURN jsonb_build_object('can', public._can_manage_tax_invoices(), 'today', _t, 'closed_through', public.accounting_closed_through(),
    'companies', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', c.company_name) ORDER BY c.sort_order, c.company_name) FROM public.companies c), '[]'::jsonb),
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(f) - ARRAY['created_by', 'deleted_at'] || jsonb_build_object('company', c.company_name, 'done', coalesce(s.acc, f.opening_accumulated), 'month', coalesce(s.now, 0), 'year', coalesce(s.yr, 0)) ORDER BY f.disposed_on IS NOT NULL, f.category, f.acquired_on DESC, f.name)
        FROM public.fixed_assets f LEFT JOIN public.companies c ON c.id = f.company_id
        LEFT JOIN LATERAL (SELECT max(x.accumulated) AS acc, sum(x.amount) FILTER (WHERE x.m = date_trunc('month', _t)) AS now, sum(x.amount) FILTER (WHERE x.m >= date_trunc('year', _t)) AS yr FROM public._fa_schedule(f.id, _t) x) s ON true
       WHERE f.deleted_at IS NULL), '[]'::jsonb),
    -- 자산관리에 적어 뒀는데 장부 자산에는 아직 없는 것
    'waiting', coalesce((SELECT jsonb_agg(to_jsonb(w) ORDER BY w.price DESC NULLS LAST, w.name) FROM (
        SELECT 'assets_vehicles' AS source_table, v.id AS source_id, v.name, '차량' AS category, v.purchase_date AS bought, v.purchase_price AS price FROM public.assets_vehicles v WHERE v.status = '사용중'
        UNION ALL SELECT 'assets_equipment', e.id, e.name, '비품', e.purchase_date, e.purchase_price FROM public.assets_equipment e WHERE e.status <> '폐기'
        UNION ALL SELECT 'assets_properties', p.id, p.name, CASE WHEN p.property_type = '토지' THEN '토지' ELSE '건물' END, p.purchase_date, p.purchase_price FROM public.assets_properties p) w
       WHERE NOT EXISTS (SELECT 1 FROM public.fixed_assets f WHERE f.deleted_at IS NULL AND f.source_table = w.source_table AND f.source_id = w.source_id)), '[]'::jsonb));
END $$;

/* 넣기·고치기. rev(updated_at)가 다르면 남이 먼저 고친 것이라 거절한다. key 가 같으면 두 번 눌러도 한 번 */
CREATE OR REPLACE FUNCTION public.save_fixed_asset(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _id uuid := nullif(p->>'id', '')::uuid; _new uuid := nullif(p->>'new_id', '')::uuid; _o public.fixed_assets; _who text := left(coalesce(public._actor_name(auth.uid()), '직원'), 40);
        _cat text := p->>'category'; _m text := coalesce(nullif(p->>'method', ''), '안 정함'); _co uuid := nullif(p->>'company_id', '')::uuid; _name text := btrim(coalesce(p->>'name', ''));
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '장부 자산을 적을 권한이 없어요(세무·마감 + 매입 등록 권한)'; END IF;
  IF _name = '' THEN RAISE EXCEPTION '이름을 적어 주세요'; END IF;
  IF _cat = '토지' THEN _m := '안 함'; END IF;
  IF coalesce((p->>'cost')::bigint, 0) < 1 THEN RAISE EXCEPTION '산 값을 적어 주세요'; END IF;
  IF nullif(p->>'acquired_on', '') IS NULL THEN RAISE EXCEPTION '산 날을 골라 주세요'; END IF;
  IF _m IN ('정액', '정률') AND nullif(p->>'life_years', '') IS NULL THEN RAISE EXCEPTION '몇 해 동안 나눌지(내용연수) 적어 주세요'; END IF;
  IF _m = '정률' AND nullif(p->>'rate', '') IS NULL THEN RAISE EXCEPTION '정률법은 세무사가 알려 준 상각률이 있어야 해요'; END IF;
  IF _co IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _co) THEN RAISE EXCEPTION '사업자를 찾지 못했어요'; END IF;
  IF coalesce((p->>'opening_accumulated')::bigint, 0) > 0 AND nullif(p->>'opening_on', '') IS NULL THEN RAISE EXCEPTION '이미 상각한 돈이 언제까지 것인지 날짜를 골라 주세요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('fixed_assets'));
  IF _id IS NULL THEN
    IF _new IS NOT NULL AND EXISTS (SELECT 1 FROM public.fixed_assets f WHERE f.id = _new) THEN RETURN _new; END IF;
    IF nullif(p->>'source_id', '') IS NOT NULL AND EXISTS (SELECT 1 FROM public.fixed_assets f WHERE f.deleted_at IS NULL AND f.source_table = p->>'source_table' AND f.source_id = (p->>'source_id')::uuid) THEN RAISE EXCEPTION '이미 장부에 넣은 자산이에요'; END IF;
    INSERT INTO public.fixed_assets (id, company_id, branch, name, category, source_table, source_id, acquired_on, cost, method, life_years, rate, confirmed, opening_accumulated, opening_on, disposed_on, disposed_amount, memo, updated_by_name)
    VALUES (coalesce(_new, gen_random_uuid()), _co, nullif(p->>'branch', ''), _name, _cat, nullif(p->>'source_table', ''), nullif(p->>'source_id', '')::uuid, (p->>'acquired_on')::date, (p->>'cost')::bigint, _m,
            nullif(p->>'life_years', '')::int, nullif(p->>'rate', '')::numeric, coalesce((p->>'confirmed')::boolean, false) AND _m IN ('정액', '정률'), coalesce((p->>'opening_accumulated')::bigint, 0), nullif(p->>'opening_on', '')::date,
            nullif(p->>'disposed_on', '')::date, nullif(p->>'disposed_amount', '')::bigint, nullif(btrim(coalesce(p->>'memo', '')), ''), _who) RETURNING id INTO _id;
    RETURN _id;
  END IF;
  SELECT * INTO _o FROM public.fixed_assets f WHERE f.id = _id AND f.deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '자산을 찾지 못했어요. 그 사이 지워졌을 수 있어요'; END IF;
  IF nullif(p->>'rev', '') IS NOT NULL AND _o.updated_at <> (p->>'rev')::timestamptz THEN RAISE EXCEPTION '다른 사람이 먼저 고쳤어요. 닫고 다시 열어 주세요' USING HINT = 'asset_changed'; END IF;
  UPDATE public.fixed_assets SET company_id = _co, branch = nullif(p->>'branch', ''), name = _name, category = _cat, acquired_on = (p->>'acquired_on')::date, cost = (p->>'cost')::bigint, method = _m,
         life_years = nullif(p->>'life_years', '')::int, rate = nullif(p->>'rate', '')::numeric, confirmed = coalesce((p->>'confirmed')::boolean, false) AND _m IN ('정액', '정률'),
         opening_accumulated = coalesce((p->>'opening_accumulated')::bigint, 0), opening_on = nullif(p->>'opening_on', '')::date, disposed_on = nullif(p->>'disposed_on', '')::date, disposed_amount = nullif(p->>'disposed_amount', '')::bigint,
         memo = nullif(btrim(coalesce(p->>'memo', '')), ''), updated_by_name = _who, updated_at = clock_timestamp() WHERE id = _id;
  RETURN _id;
END $$;
/* 장부에서 빼기 / 되살리기 (줄은 남긴다) */
CREATE OR REPLACE FUNCTION public.drop_fixed_asset(p_id uuid, p_undo boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public._can_manage_tax_invoices() THEN RAISE EXCEPTION '장부 자산을 고칠 권한이 없어요'; END IF;
  UPDATE public.fixed_assets SET deleted_at = CASE WHEN p_undo THEN NULL ELSE now() END, updated_by_name = left(coalesce(public._actor_name(auth.uid()), '직원'), 40) WHERE id = p_id AND (deleted_at IS NULL) <> p_undo;
  IF NOT FOUND THEN RAISE EXCEPTION '%', CASE WHEN p_undo THEN '되살릴 자산이 없어요' ELSE '이미 뺀 자산이에요' END; END IF;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION '같은 자산이 이미 장부에 있어요';
END $$;

-- ───────── 세무사 꾸러미 ─────────
CREATE TABLE IF NOT EXISTS public.tax_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id),
  period_from date NOT NULL, period_to date NOT NULL,
  version int NOT NULL,
  snapshot jsonb NOT NULL,          -- 전표마다 [지문, 날짜, 종류, 금액]. 다음 묶음에서 무엇이 바뀌었는지 견준다
  snap_hash text NOT NULL,
  totals jsonb NOT NULL DEFAULT '{}',
  notes jsonb NOT NULL DEFAULT '[]',   -- 세무사가 물어본 것과 답
  made_by_name text, made_at timestamptz NOT NULL DEFAULT now(),
  sent_on date, sent_how text CHECK (char_length(sent_how) <= 40), sent_by_name text,
  CONSTRAINT tax_packages_period CHECK (period_to >= period_from AND period_to - period_from <= 400),
  CONSTRAINT tax_packages_version UNIQUE (company_id, period_from, period_to, version)
);
ALTER TABLE public.tax_packages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tax_packages FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._tax_package_json(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT to_jsonb(t) - ARRAY['snapshot', 'snap_hash'] || jsonb_build_object('company', c.company_name) FROM public.tax_packages t JOIN public.companies c ON c.id = t.company_id WHERE t.id = p_id
$$;
/* 묶음 만들기: 전표를 다시 셈하고 이 기간의 지문을 남긴다. 지난 묶음과 똑같으면 새 번호를 만들지 않는다 */
CREATE OR REPLACE FUNCTION public.tax_package_make(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' SET jit TO 'off' AS $$
DECLARE _co uuid := (p->>'company_id')::uuid; _from date := (p->>'from')::date; _to date := (p->>'to')::date; _pay boolean := public._can_view_payroll(); _snap jsonb; _h text; _last public.tax_packages; _sent public.tax_packages; _id uuid; _new boolean := false; _tot jsonb; _chg jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 묶음을 만들 수 있어요'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = _co) THEN RAISE EXCEPTION '사업자를 골라 주세요'; END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from OR _to - _from > 400 THEN RAISE EXCEPTION '기간을 확인해 주세요(1년까지)'; END IF;
  IF _to < public.ledger_switch_date() THEN RAISE EXCEPTION '장부를 시작하기 전 기간이에요. 「세무사 자료」에서 엑셀을 받아 주세요'; END IF;
  PERFORM public._gl_sync(false);
  PERFORM pg_advisory_xact_lock(hashtext('tax_package|' || _co));
  SELECT coalesce(jsonb_object_agg(v.key || '@' || v.d, jsonb_build_array(left(v.hash, 12), v.d, v.source, public._gl_total(v.lines), v.partner, v.secret)), '{}'::jsonb) INTO _snap
    FROM public.gl_vouchers v WHERE v.company_id = _co AND v.d BETWEEN _from AND _to;
  _h := md5(_snap::text);
  SELECT * INTO _last FROM public.tax_packages t WHERE t.company_id = _co AND t.period_from = _from AND t.period_to = _to ORDER BY t.version DESC LIMIT 1;
  IF _last.id IS NOT NULL AND _last.snap_hash = _h THEN _id := _last.id;
  ELSE
    SELECT jsonb_build_object('n', count(*), 'sales', coalesce(sum((v.vat->>'total')::bigint) FILTER (WHERE v.source IN ('매출', '매출 취소')), 0), 'buys', coalesce(sum((v.vat->>'total')::bigint) FILTER (WHERE v.source IN ('매입', '매입 반품')), 0),
             'flagged', count(*) FILTER (WHERE cardinality(v.flags) > 0)) INTO _tot FROM public.gl_vouchers v WHERE v.company_id = _co AND v.d BETWEEN _from AND _to;
    INSERT INTO public.tax_packages (company_id, period_from, period_to, version, snapshot, snap_hash, totals, notes, made_by_name)
    VALUES (_co, _from, _to, coalesce(_last.version, 0) + 1, _snap, _h, _tot, coalesce(_last.notes, '[]'::jsonb), left(coalesce(public._actor_name(auth.uid()), '직원'), 40)) RETURNING id INTO _id;
    _new := true;
  END IF;
  -- 마지막으로 「보냈어요」 한 묶음과 견준다
  SELECT * INTO _sent FROM public.tax_packages t WHERE t.company_id = _co AND t.period_from = _from AND t.period_to = _to AND t.sent_on IS NOT NULL AND t.id <> _id ORDER BY t.version DESC LIMIT 1;
  IF _sent.id IS NOT NULL THEN
    SELECT jsonb_build_object('version', _sent.version, 'sent_on', _sent.sent_on, 'n', count(*), 'rows', coalesce(jsonb_agg(jsonb_build_object('what', x.what, 'd', x.d, 'source', x.source, 'partner', x.partner, 'was', x.was, 'now', x.now) ORDER BY x.d, x.source) FILTER (WHERE x.rn <= 2000), '[]'::jsonb)) INTO _chg FROM (
      SELECT CASE WHEN o.key IS NULL THEN '새로 생김' WHEN n.key IS NULL THEN '없어짐' ELSE '바뀜' END AS what, coalesce(n.value, o.value)->>1 AS d, coalesce(n.value, o.value)->>2 AS source, coalesce(n.value, o.value)->>4 AS partner,
             CASE WHEN sec.y AND NOT _pay THEN NULL ELSE (o.value->>3)::bigint END AS was, CASE WHEN sec.y AND NOT _pay THEN NULL ELSE (n.value->>3)::bigint END AS now, row_number() OVER () AS rn
        FROM jsonb_each(_sent.snapshot) o FULL JOIN jsonb_each(_snap) n ON n.key = o.key, LATERAL (SELECT coalesce((o.value->>5)::boolean, false) OR coalesce((n.value->>5)::boolean, false) AS y) sec
       WHERE o.value->>0 IS DISTINCT FROM n.value->>0) x;
  END IF;
  RETURN jsonb_build_object('pack', public._tax_package_json(_id), 'new', _new, 'changed', _chg);
END $$;
CREATE OR REPLACE FUNCTION public.tax_package_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  RETURN coalesce((SELECT jsonb_agg(public._tax_package_json(x.id) ORDER BY x.made_at DESC) FROM (SELECT t.id, t.made_at FROM public.tax_packages t ORDER BY t.made_at DESC LIMIT 100) x), '[]'::jsonb);
END $$;
/* 사람이 보낸 뒤에 누른다. p: id, on, how (on 이 비면 되돌리기) */
CREATE OR REPLACE FUNCTION public.tax_package_sent(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _on date := nullif(p->>'on', '')::date; _t public.tax_packages;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 표시할 수 있어요'; END IF;
  SELECT * INTO _t FROM public.tax_packages t WHERE t.id = (p->>'id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '묶음을 찾지 못했어요'; END IF;
  IF _on > (now() AT TIME ZONE 'Asia/Seoul')::date OR _on < (_t.made_at AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '보낸 날은 묶음을 만든 날부터 오늘까지예요'; END IF;
  UPDATE public.tax_packages SET sent_on = _on, sent_how = CASE WHEN _on IS NOT NULL THEN nullif(btrim(coalesce(p->>'how', '')), '') END, sent_by_name = CASE WHEN _on IS NOT NULL THEN left(coalesce(public._actor_name(auth.uid()), '직원'), 40) END WHERE id = _t.id;
  RETURN public._tax_package_json(_t.id);
END $$;
/* 세무사가 물어본 것과 답. p: id, i(고칠 줄, 없으면 새 줄), q, a. 물음을 비우면 그 줄을 지운다 */
CREATE OR REPLACE FUNCTION public.tax_package_note(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _t public.tax_packages; _i int := nullif(p->>'i', '')::int; _q text := btrim(coalesce(p->>'q', '')); _a text := btrim(coalesce(p->>'a', '')); _n jsonb; _row jsonb;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 적을 수 있어요'; END IF;
  IF char_length(_q) > 500 OR char_length(_a) > 500 THEN RAISE EXCEPTION '500자까지 적을 수 있어요'; END IF;
  IF public._tax_has_resident(_q || ' ' || _a) THEN RAISE EXCEPTION '주민등록번호는 적지 않아요. 세무사와 직접 주고받아 주세요'; END IF;
  SELECT * INTO _t FROM public.tax_packages t WHERE t.id = (p->>'id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '묶음을 찾지 못했어요'; END IF;
  _n := _t.notes; _row := jsonb_build_object('q', _q, 'a', nullif(_a, ''), 'by', left(coalesce(public._actor_name(auth.uid()), '직원'), 40), 'on', (now() AT TIME ZONE 'Asia/Seoul')::date);
  IF _i IS NULL THEN
    IF _q = '' THEN RAISE EXCEPTION '세무사가 물어본 것을 적어 주세요'; END IF;
    IF jsonb_array_length(_n) >= 50 THEN RAISE EXCEPTION '한 묶음에 50개까지 적을 수 있어요'; END IF;
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_n) x WHERE x->>'q' = _q) THEN _n := _n || jsonb_build_array(_row); END IF;
  ELSIF _i < 0 OR _i >= jsonb_array_length(_n) THEN RAISE EXCEPTION '그 사이 바뀌었어요. 다시 열어 주세요';
  ELSIF _q = '' THEN _n := _n - _i;
  ELSE _n := jsonb_set(_n, ARRAY[_i::text], _row); END IF;
  UPDATE public.tax_packages SET notes = _n WHERE id = _t.id;
  RETURN public._tax_package_json(_t.id);
END $$;

REVOKE ALL ON FUNCTION public._fa_schedule(uuid, date), public._gl_draft_assets(date, date), public._tax_package_json(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fixed_asset_list(), public.save_fixed_asset(jsonb), public.drop_fixed_asset(uuid, boolean), public.tax_package_make(jsonb), public.tax_package_list(), public.tax_package_sent(jsonb), public.tax_package_note(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fixed_asset_list(), public.save_fixed_asset(jsonb), public.drop_fixed_asset(uuid, boolean), public.tax_package_make(jsonb), public.tax_package_list(), public.tax_package_sent(jsonb), public.tax_package_note(jsonb) TO authenticated, service_role;

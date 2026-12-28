-- 부품 재고 실사와 얀마 재고조정 파일 기록.
-- 실사 하나(stock_counts) = 창고 하나를 언제부터 언제까지 누가 센다. 세면 그 자리에서 재고가 맞춰지고(stock_count_save),
-- 센 기록은 stock_count_entries 에 한 줄씩 남는다(지우지 않고 되돌림 표시만). 얀마 파일은 만든 순간의 줄을 그대로 남겨
-- 다시 내려받고, 올린 뒤 바뀐 부품을 찾는다. 표는 모두 읽기만 되고, 쓰는 일은 아래 함수로만 한다.

CREATE TABLE IF NOT EXISTS public.stock_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch text NOT NULL CHECK (branch IN ('장흥', '강진')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 60),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  columns text[],                              -- null = 전체 열. 열 이름(Q, JF …)과 '기타', '위치 없음'
  people jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{name, user_id, columns}] columns null = 다 같이
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  client_key uuid,                             -- 「시작」을 두 번 눌러도 하나만
  total_parts int, left_parts int, left_columns jsonb,  -- 마칠 때의 모습 [{col, left}]
  close_note text, closed_at timestamptz, closed_by_name text,
  created_by uuid, created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on AND ends_on - starts_on <= 365),
  CHECK (jsonb_typeof(people) = 'array')
);
-- 창고마다 진행 중인 실사는 하나만
CREATE UNIQUE INDEX IF NOT EXISTS stock_counts_one_open ON public.stock_counts (branch) WHERE status = 'open';
CREATE UNIQUE INDEX IF NOT EXISTS stock_counts_client_key ON public.stock_counts (client_key, branch) WHERE client_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.stock_count_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  count_id uuid NOT NULL REFERENCES public.stock_counts(id),
  save_key uuid NOT NULL,                      -- 한 번 누른 것(여러 부품이면 같은 값). 같은 요청이 두 번 와도 한 번만
  part_code text NOT NULL,
  part_name text NOT NULL,
  spot text,                                   -- 어느 자리에서 셌는지
  system_qty int NOT NULL,
  counted_qty int NOT NULL CHECK (counted_qty >= 0),
  main_before text, sub_before text, main_after text, sub_after text,
  made boolean NOT NULL DEFAULT false,         -- 재고에 없던 부품을 새로 넣음
  sales_price int, ref_cost int,               -- 셀 때의 판매가와 원가(원가는 볼 수 있는 사람만)
  memo text CHECK (char_length(memo) <= 200),
  user_id uuid, user_name text,
  at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz, undone_name text,
  UNIQUE (save_key, part_code)
);
CREATE INDEX IF NOT EXISTS stock_count_entries_count_idx ON public.stock_count_entries (count_id, part_code, id);

CREATE TABLE IF NOT EXISTS public.yanmar_warehouse_codes (
  branch text PRIMARY KEY CHECK (branch IN ('장흥', '강진')),
  code text NOT NULL CHECK (code ~ '^[0-9A-Z]{2}$'),
  updated_by_name text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.yanmar_stock_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  count_id uuid NOT NULL REFERENCES public.stock_counts(id),
  branch text NOT NULL CHECK (branch IN ('장흥', '강진')),
  client_key uuid NOT NULL UNIQUE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),   -- 파일 이름에 넣는 열 이름 (JA-JC)
  columns text[] NOT NULL,
  only_fixed boolean NOT NULL DEFAULT false,
  with_left boolean NOT NULL DEFAULT false,    -- 안 센 부품도 전산 수량 그대로 넣음
  warehouse text NOT NULL,
  row_count int NOT NULL,
  made_on date NOT NULL,
  created_by uuid, created_by_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  uploaded_at timestamptz, uploaded_by_name text
);
CREATE INDEX IF NOT EXISTS yanmar_stock_files_count_idx ON public.yanmar_stock_files (count_id);

CREATE TABLE IF NOT EXISTS public.yanmar_stock_file_lines (
  file_id uuid NOT NULL REFERENCES public.yanmar_stock_files(id) ON DELETE CASCADE,
  n int NOT NULL,
  part_code text NOT NULL, name text NOT NULL, name_en text,
  sales_price int NOT NULL, quantity int NOT NULL CHECK (quantity >= 0),
  main text, sub text,
  PRIMARY KEY (file_id, part_code)
);

ALTER TABLE public.stock_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_count_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.yanmar_warehouse_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.yanmar_stock_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.yanmar_stock_file_lines ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stock_counts, public.stock_count_entries, public.yanmar_warehouse_codes, public.yanmar_stock_files, public.yanmar_stock_file_lines FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.stock_counts, public.yanmar_warehouse_codes, public.yanmar_stock_files TO authenticated;
GRANT ALL ON public.stock_counts, public.stock_count_entries, public.yanmar_warehouse_codes, public.yanmar_stock_files, public.yanmar_stock_file_lines TO service_role;
DROP POLICY IF EXISTS "Staff read stock counts" ON public.stock_counts;
CREATE POLICY "Staff read stock counts" ON public.stock_counts FOR SELECT TO authenticated USING ((SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff read yanmar warehouse codes" ON public.yanmar_warehouse_codes;
CREATE POLICY "Staff read yanmar warehouse codes" ON public.yanmar_warehouse_codes FOR SELECT TO authenticated USING ((SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Staff read yanmar stock files" ON public.yanmar_stock_files;
CREATE POLICY "Staff read yanmar stock files" ON public.yanmar_stock_files FOR SELECT TO authenticated USING ((SELECT public.is_staff((SELECT auth.uid()))));

DROP TRIGGER IF EXISTS trg_audit ON public.stock_counts;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.stock_counts FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 계획·마치기·얀마 파일: 관리자 또는 재고 조정 권한
CREATE OR REPLACE FUNCTION public._can_run_stock_count()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND public.is_staff(auth.uid())
     AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'adjust_inventory'))
$$;

-- 세기: 위의 사람, 또는 진행 중인 그 실사에 맡은 사람으로 적힌 직원
CREATE OR REPLACE FUNCTION public._can_stock_count(p_people jsonb)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public._can_run_stock_count()
      OR (public.is_staff(auth.uid()) AND EXISTS (SELECT 1 FROM jsonb_array_elements(p_people) e WHERE e->>'user_id' = auth.uid()::text))
$$;

CREATE OR REPLACE FUNCTION public._can_see_part_cost()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.is_staff(auth.uid()) AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'view_purchases')
      OR public.has_permission(auth.uid(), 'manage_purchases') OR public.has_permission(auth.uid(), 'view_accounting'))
$$;

-- 위치 글자 다듬기: 앞뒤·겹친 빈칸만 정리한다 (모양은 적은 그대로)
CREATE OR REPLACE FUNCTION public._stock_loc(p text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT nullif(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')), '') $$;

-- 실사 시작(창고마다 하나씩)과 고치기(id 가 있으면: 이름·기간·할 열·맡은 사람)
CREATE OR REPLACE FUNCTION public.save_stock_count(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _id uuid := nullif(p->>'id', '')::uuid;
  _key uuid := nullif(p->>'key', '')::uuid;
  _title text := btrim(coalesce(p->>'title', ''));
  _from date := (p->>'starts_on')::date;
  _to date := (p->>'ends_on')::date;
  _cols text[]; _people jsonb := '[]'; _it jsonb; _e record; _c public.stock_counts; _b text; _ids jsonb := '[]'; _new uuid;
BEGIN
  IF NOT public._can_run_stock_count() THEN RAISE EXCEPTION '재고 실사를 정하는 일은 관리자나 「재고 조정」 권한이 있는 사람만 할 수 있어요'; END IF;
  IF char_length(_title) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION '실사 이름을 1~60자로 적어 주세요'; END IF;
  IF _from IS NULL OR _to IS NULL THEN RAISE EXCEPTION '시작일과 마칠 날을 골라 주세요'; END IF;
  IF _to < _from THEN RAISE EXCEPTION '마칠 날이 시작일보다 빨라요'; END IF;
  IF _to - _from > 365 THEN RAISE EXCEPTION '실사 기간은 1년을 넘을 수 없어요'; END IF;
  IF jsonb_typeof(p->'columns') = 'array' AND jsonb_array_length(p->'columns') > 0 THEN
    SELECT array_agg(x ORDER BY o) INTO _cols FROM jsonb_array_elements_text(p->'columns') WITH ORDINALITY t(x, o);
  END IF;
  FOR _it IN SELECT * FROM jsonb_array_elements(coalesce(p->'people', '[]')) LOOP
    SELECT e.name, e.user_id INTO _e FROM public.employees e
     WHERE btrim(e.name) = btrim(_it->>'name') AND e.is_active AND e.resigned_at IS NULL
     ORDER BY (e.user_id IS NULL), e.created_at LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION '「%」 님을 직원 목록에서 못 찾았어요. 맡은 사람을 다시 골라 주세요', _it->>'name'; END IF;
    _people := _people || jsonb_build_object('name', _e.name, 'user_id', _e.user_id,
      'columns', CASE WHEN jsonb_typeof(_it->'columns') = 'array' AND jsonb_array_length(_it->'columns') > 0 THEN _it->'columns' ELSE 'null'::jsonb END);
  END LOOP;

  IF _id IS NOT NULL THEN
    SELECT * INTO _c FROM public.stock_counts WHERE id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION '실사를 찾을 수 없어요'; END IF;
    IF _c.status <> 'open' THEN RAISE EXCEPTION '이미 마친 실사예요. 고치려면 먼저 「다시 열기」를 눌러 주세요' USING HINT = 'count_closed'; END IF;
    UPDATE public.stock_counts SET title = _title, starts_on = _from, ends_on = _to, columns = _cols, people = _people, updated_at = now() WHERE id = _id;
    RETURN jsonb_build_array(_id);
  END IF;

  IF jsonb_typeof(p->'branches') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'branches') = 0 THEN RAISE EXCEPTION '창고를 골라 주세요'; END IF;
  FOR _b IN SELECT DISTINCT x FROM jsonb_array_elements_text(p->'branches') x ORDER BY 1 LOOP
    PERFORM pg_advisory_xact_lock(hashtext('stock_count|' || _b));
    SELECT id INTO _new FROM public.stock_counts WHERE client_key = _key AND branch = _b;
    IF _new IS NULL THEN
      IF EXISTS (SELECT 1 FROM public.stock_counts WHERE branch = _b AND status = 'open') THEN
        RAISE EXCEPTION '%은 이미 진행 중인 재고 실사가 있어요. 그 실사를 마친 다음 새로 시작해 주세요', _b USING HINT = 'count_open';
      END IF;
      INSERT INTO public.stock_counts (branch, title, starts_on, ends_on, columns, people, client_key, created_by, created_by_name)
      VALUES (_b, _title, _from, _to, _cols, _people, _key, auth.uid(), public._actor_name(auth.uid())) RETURNING id INTO _new;
    END IF;
    _ids := _ids || to_jsonb(_new);
  END LOOP;
  RETURN _ids;
END $$;

-- 마치기: 안 센 부품이 남았으면 이유가 있어야 한다
CREATE OR REPLACE FUNCTION public.close_stock_count(p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _c public.stock_counts; _left int := coalesce((p->>'left')::int, 0); _note text := nullif(btrim(coalesce(p->>'note', '')), '');
BEGIN
  IF NOT public._can_run_stock_count() THEN RAISE EXCEPTION '재고 실사를 마치는 일은 관리자나 「재고 조정」 권한이 있는 사람만 할 수 있어요'; END IF;
  SELECT * INTO _c FROM public.stock_counts WHERE id = (p->>'id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '실사를 찾을 수 없어요'; END IF;
  IF _c.status = 'closed' THEN RETURN; END IF;
  -- 전체 열을 세는 실사는 남은 수를 서버도 세어 본다 (화면이 오래돼 0으로 보냈을 때)
  IF _c.columns IS NULL THEN
    SELECT greatest(_left, count(*)::int) INTO _left FROM public.inventory i
     WHERE i.branch = _c.branch AND (coalesce(i.quantity, 0) <> 0 OR public._stock_loc(i.location_main) IS NOT NULL OR public._stock_loc(i.location_sub) IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM public.stock_count_entries e WHERE e.count_id = _c.id AND e.part_code = i.part_code AND e.undone_at IS NULL);
  END IF;
  IF _left > 0 AND coalesce(char_length(_note), 0) < 2 THEN
    RAISE EXCEPTION '아직 안 센 부품이 %개 있어요. 왜 여기서 마치는지 적어 주세요', _left USING HINT = 'count_left';
  END IF;
  UPDATE public.stock_counts SET status = 'closed', closed_at = now(), closed_by_name = public._actor_name(auth.uid()), close_note = left(_note, 300),
         total_parts = (p->>'total')::int, left_parts = _left, left_columns = p->'left_columns', updated_at = now() WHERE id = _c.id;
END $$;

CREATE OR REPLACE FUNCTION public.reopen_stock_count(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _c public.stock_counts;
BEGIN
  IF NOT public._can_run_stock_count() THEN RAISE EXCEPTION '다시 여는 일은 관리자나 「재고 조정」 권한이 있는 사람만 할 수 있어요'; END IF;
  SELECT * INTO _c FROM public.stock_counts WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '실사를 찾을 수 없어요'; END IF;
  IF _c.status = 'open' THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('stock_count|' || _c.branch));
  IF EXISTS (SELECT 1 FROM public.stock_counts WHERE branch = _c.branch AND status = 'open') THEN
    RAISE EXCEPTION '%은 다른 재고 실사가 진행 중이라 다시 열 수 없어요', _c.branch USING HINT = 'count_open';
  END IF;
  UPDATE public.stock_counts SET status = 'open', closed_at = NULL, closed_by_name = NULL, close_note = NULL, total_parts = NULL, left_parts = NULL, left_columns = NULL, updated_at = now()
   WHERE id = p_id;
END $$;

-- 잘못 만든 계획 지우기: 하나도 안 셌고 파일도 없을 때만
CREATE OR REPLACE FUNCTION public.delete_stock_count(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public._can_run_stock_count() THEN RAISE EXCEPTION '지우는 일은 관리자나 「재고 조정」 권한이 있는 사람만 할 수 있어요'; END IF;
  PERFORM 1 FROM public.stock_counts WHERE id = p_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.stock_count_entries WHERE count_id = p_id) OR EXISTS (SELECT 1 FROM public.yanmar_stock_files WHERE count_id = p_id) THEN
    RAISE EXCEPTION '이미 센 기록이 있어 지울 수 없어요. 「실사 마치기」로 끝내 주세요';
  END IF;
  DELETE FROM public.stock_counts WHERE id = p_id;
END $$;

-- 센 기록 한 줄을 화면에 보내는 모양 (줄 수가 많아 이름 없이 순서로)
CREATE OR REPLACE FUNCTION public._stock_entry(e public.stock_count_entries)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_array(e.id, e.part_code, e.save_key, e.spot, e.system_qty, e.counted_qty, e.main_before, e.sub_before, e.main_after, e.sub_after,
                           e.made, e.user_id, e.user_name, e.at, e.memo, e.undone_at IS NOT NULL, e.part_name)
$$;

-- 세는 화면 한 번에 받기. p_since 를 주면 그 뒤에 바뀐 재고와 센 기록만 (다른 사람이 센 것, 그 사이 팔린 것)
CREATE OR REPLACE FUNCTION public.stock_count_load(p_id uuid, p_since timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _c public.stock_counts; _after timestamptz := coalesce(p_since - interval '30 seconds', '-infinity');
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION '직원만 볼 수 있어요'; END IF;
  SELECT * INTO _c FROM public.stock_counts WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION '실사를 찾을 수 없어요' USING HINT = 'count_missing'; END IF;
  RETURN jsonb_build_object(
    'now', now(), 'full', p_since IS NULL, 'count', to_jsonb(_c) - 'client_key', 'me', auth.uid(),
    'can_run', public._can_run_stock_count(), 'can_count', _c.status = 'open' AND public._can_stock_count(_c.people),
    'rows', (SELECT count(*) FROM public.inventory i WHERE i.branch = _c.branch),
    'parts', (SELECT coalesce(jsonb_agg(jsonb_build_array(i.part_code, i.part_name, coalesce(i.quantity, 0), i.location_main, i.location_sub, i.alt_part_code)), '[]')
                FROM public.inventory i WHERE i.branch = _c.branch AND i.updated_at >= _after),
    'entries', (SELECT coalesce(jsonb_agg(public._stock_entry(e) ORDER BY e.id), '[]')
                  FROM public.stock_count_entries e WHERE e.count_id = _c.id AND greatest(e.at, e.undone_at) >= _after),
    'holds', (SELECT coalesce(jsonb_object_agg(x.part_code, x.n), '{}') FROM (
                SELECT hi.part_code, sum(hi.quantity) AS n FROM public.part_holds h JOIN public.part_hold_items hi ON hi.hold_id = h.id
                 WHERE h.status = 'held' AND h.branch = _c.branch GROUP BY 1) x),
    'waits', (SELECT coalesce(jsonb_object_agg(x.part_code, x.n), '{}') FROM (
                SELECT ri.part_code, sum(ri.quantity) AS n FROM public.part_receipts r JOIN public.part_receipt_items ri ON ri.receipt_id = r.id
                 WHERE r.status IN ('pending', 'partial') AND ri.status = 'pending' AND r.branch = _c.branch GROUP BY 1) x),
    'files', (SELECT coalesce(jsonb_agg(to_jsonb(f) - 'client_key' ORDER BY f.created_at DESC), '[]') FROM public.yanmar_stock_files f WHERE f.count_id = _c.id),
    'warehouse', (SELECT w.code FROM public.yanmar_warehouse_codes w WHERE w.branch = _c.branch),
    -- 얀마에 올린 뒤 수량·위치가 다시 바뀐 부품
    'drift', (SELECT coalesce(jsonb_agg(u.part_code), '[]') FROM (
                SELECT DISTINCT ON (l.part_code) l.part_code, l.quantity, l.main, l.sub
                  FROM public.yanmar_stock_files f JOIN public.yanmar_stock_file_lines l ON l.file_id = f.id
                 WHERE f.count_id = _c.id AND f.uploaded_at IS NOT NULL ORDER BY l.part_code, f.created_at DESC) u
                LEFT JOIN public.inventory i ON i.branch = _c.branch AND i.part_code = u.part_code
               WHERE coalesce(i.quantity, 0) IS DISTINCT FROM u.quantity OR public._stock_loc(i.location_main) IS DISTINCT FROM u.main OR public._stock_loc(i.location_sub) IS DISTINCT FROM u.sub));
END $$;

-- 첫 화면: 지금까지의 실사 목록과 창고 코드
CREATE OR REPLACE FUNCTION public.stock_count_board()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION '직원만 볼 수 있어요'; END IF;
  RETURN jsonb_build_object('can_run', public._can_run_stock_count(), 'me', auth.uid(),
    'counts', (SELECT coalesce(jsonb_agg(to_jsonb(c) - 'client_key' || jsonb_build_object(
                 'counted', (SELECT count(DISTINCT e.part_code) FROM public.stock_count_entries e WHERE e.count_id = c.id AND e.undone_at IS NULL)) ORDER BY c.starts_on DESC, c.created_at DESC), '[]')
                 FROM (SELECT * FROM public.stock_counts ORDER BY (status = 'open') DESC, starts_on DESC, created_at DESC LIMIT 40) c));
END $$;

-- 세기: 줄마다 「맞아요」/고치기. 화면이 보던 수량·위치(seen)와 지금이 다르면 고치지 않고 지금 값을 돌려준다.
CREATE OR REPLACE FUNCTION public.stock_count_save(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _c public.stock_counts; _key uuid := (p->>'key')::uuid; _it jsonb; _code text; _inv public.inventory; _o public.inventory;
  _e public.stock_count_entries; _qty int; _main text; _sub text; _was int; _out jsonb := '[]'; _supply record; _new boolean; _made boolean; _who text; _name text; _price int;
BEGIN
  SELECT * INTO _c FROM public.stock_counts WHERE id = (p->>'count_id')::uuid FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION '실사를 찾을 수 없어요' USING HINT = 'count_missing'; END IF;
  IF _c.status <> 'open' THEN RAISE EXCEPTION '이미 마친 실사라 고칠 수 없어요. 더 세려면 「다시 열기」가 필요해요' USING HINT = 'count_closed'; END IF;
  IF NOT public._can_stock_count(_c.people) THEN RAISE EXCEPTION '이 실사의 맡은 사람만 셀 수 있어요. 맡은 사람에 넣어 달라고 해 주세요' USING HINT = 'count_denied'; END IF;
  IF _key IS NULL OR jsonb_typeof(p->'items') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'items') NOT BETWEEN 1 AND 300 THEN RAISE EXCEPTION '저장할 내용이 없어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('stock_save|' || _key));
  _who := public._actor_name(auth.uid());

  -- 여러 줄이면 언제나 같은 순서로 잠근다 (두 사람이 같은 자리를 눌러도 서로 막히지 않게)
  FOR _it IN SELECT x FROM jsonb_array_elements(p->'items') x ORDER BY x->>'code' LOOP
    _new := jsonb_typeof(_it->'create') IS NOT DISTINCT FROM 'object';
    _code := CASE WHEN _new THEN upper(regexp_replace(coalesce(_it->>'code', ''), '\s', '', 'g')) ELSE coalesce(_it->>'code', '') END;
    SELECT * INTO _e FROM public.stock_count_entries WHERE save_key = _key AND part_code = _code;
    IF FOUND THEN  -- 같은 요청이 다시 옴
      SELECT * INTO _inv FROM public.inventory WHERE branch = _c.branch AND part_code = _code;
      _out := _out || jsonb_build_object('code', _code, 'status', 'saved', 'entry', public._stock_entry(_e),
        'part', jsonb_build_array(_code, _inv.part_name, coalesce(_inv.quantity, 0), _inv.location_main, _inv.location_sub, _inv.alt_part_code));
      CONTINUE;
    END IF;
    _qty := (_it->>'qty')::int; _main := public._stock_loc(_it->>'main'); _sub := public._stock_loc(_it->>'sub'); _made := false;
    IF _qty IS NULL OR _qty NOT BETWEEN 0 AND 99999 THEN RAISE EXCEPTION '수량은 0개부터 99,999개까지 넣을 수 있어요'; END IF;

    SELECT * INTO _inv FROM public.inventory WHERE branch = _c.branch AND part_code = _code FOR UPDATE;
    IF NOT FOUND AND NOT _new THEN
      _out := _out || jsonb_build_object('code', _code, 'status', 'missing'); CONTINUE;
    END IF;
    IF NOT FOUND THEN
      IF char_length(_code) NOT BETWEEN 2 AND 40 THEN RAISE EXCEPTION '품번을 확인해 주세요'; END IF;
      IF char_length(_main) > 8 OR char_length(_sub) > 8 THEN RAISE EXCEPTION '위치는 8자까지 적을 수 있어요 (얀마 전산 규칙)'; END IF;
      SELECT * INTO _o FROM public.inventory WHERE part_code = _code AND branch <> _c.branch LIMIT 1;
      SELECT s.part_name, s.supply_price INTO _supply FROM public.yanmar_supply_prices s WHERE s.part_code = _code;
      _name := coalesce(nullif(btrim(_it->'create'->>'name'), ''), _o.part_name, _supply.part_name);
      IF _name IS NULL THEN RAISE EXCEPTION '처음 보는 품번이에요. 부품 이름을 적어 주세요' USING HINT = 'part_name'; END IF;
      -- 판매가: 다른 창고(두 창고는 늘 같은 값) → 적은 값 → 얀마 공급가 × 1.1 × 1.35 (src/lib/partPricing.ts 와 같은 셈)
      _price := coalesce(_o.sales_price, (_it->'create'->>'price')::int,
                  CASE WHEN _supply.supply_price > 0 THEN (floor(_supply.supply_price * 1.1 * 1.35 / 100 + 0.5) * 100)::int END);
      INSERT INTO public.inventory (branch, part_code, alt_part_code, part_name, part_name_en, quantity, purchase_price, sales_price, location_main, location_sub, min_stock)
      VALUES (_c.branch, _code, _o.alt_part_code, left(_name, 200), coalesce(_o.part_name_en, _supply.part_name), _qty, _o.purchase_price, _price, _main, _sub, 1)
      ON CONFLICT (branch, part_code) DO NOTHING RETURNING * INTO _inv;
      IF NOT FOUND THEN  -- 그 사이 다른 사람이 넣음
        SELECT * INTO _inv FROM public.inventory WHERE branch = _c.branch AND part_code = _code;
        _out := _out || jsonb_build_object('code', _code, 'status', 'changed',
          'part', jsonb_build_array(_inv.part_code, _inv.part_name, coalesce(_inv.quantity, 0), _inv.location_main, _inv.location_sub, _inv.alt_part_code));
        CONTINUE;
      END IF;
      _made := true; _was := 0;
    ELSE
      _was := coalesce(_inv.quantity, 0);
      IF _new OR _was IS DISTINCT FROM (_it->'seen'->>'q')::int
         OR public._stock_loc(_inv.location_main) IS DISTINCT FROM public._stock_loc(_it->'seen'->>'m')
         OR public._stock_loc(_inv.location_sub) IS DISTINCT FROM public._stock_loc(_it->'seen'->>'s') THEN
        _out := _out || jsonb_build_object('code', _code, 'status', 'changed',
          'part', jsonb_build_array(_inv.part_code, _inv.part_name, _was, _inv.location_main, _inv.location_sub, _inv.alt_part_code));
        CONTINUE;
      END IF;
      IF (char_length(_main) > 8 AND _main IS DISTINCT FROM public._stock_loc(_inv.location_main))
         OR (char_length(_sub) > 8 AND _sub IS DISTINCT FROM public._stock_loc(_inv.location_sub)) THEN
        RAISE EXCEPTION '위치는 8자까지 적을 수 있어요 (얀마 전산 규칙)';
      END IF;
      IF _qty <> _was OR _main IS DISTINCT FROM public._stock_loc(_inv.location_main) OR _sub IS DISTINCT FROM public._stock_loc(_inv.location_sub) THEN
        UPDATE public.inventory SET quantity = _qty, location_main = _main, location_sub = _sub WHERE id = _inv.id;
      END IF;
    END IF;
    IF _qty <> _was THEN  -- 수불부 이름표는 이 줄이 붙인다 (이유 「재고 실사」 → 묶음 조정)
      INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason)
      VALUES (_c.branch, _code, _inv.part_name, _was, _qty, _qty - _was, '재고 실사');
    END IF;
    INSERT INTO public.stock_count_entries (count_id, save_key, part_code, part_name, spot, system_qty, counted_qty, main_before, sub_before, main_after, sub_after, made, sales_price, ref_cost, memo, user_id, user_name)
    VALUES (_c.id, _key, _code, _inv.part_name, left(nullif(btrim(_it->>'spot'), ''), 40), _was, _qty,
            CASE WHEN NOT _made THEN public._stock_loc(_inv.location_main) END, CASE WHEN NOT _made THEN public._stock_loc(_inv.location_sub) END, _main, _sub,
            _made, _inv.sales_price, public._inv_ref_cost(_code, _inv.purchase_price), left(nullif(btrim(_it->>'memo'), ''), 200), auth.uid(), _who) RETURNING * INTO _e;
    _out := _out || jsonb_build_object('code', _code, 'status', 'saved', 'entry', public._stock_entry(_e),
      'part', jsonb_build_array(_code, _inv.part_name, _qty, _main, _sub, _inv.alt_part_code));
  END LOOP;
  RETURN jsonb_build_object('now', now(), 'items', _out);
END $$;

-- 방금 것 되돌리기: 그 뒤 아무도 안 바꿨을 때만, 한 번 누른 것 전부 함께
CREATE OR REPLACE FUNCTION public.stock_count_undo(p_count uuid, p_key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _c public.stock_counts; _e public.stock_count_entries; _inv public.inventory; _out jsonb := '[]'; _who text; _n int := 0;
BEGIN
  SELECT * INTO _c FROM public.stock_counts WHERE id = p_count FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION '실사를 찾을 수 없어요' USING HINT = 'count_missing'; END IF;
  IF _c.status <> 'open' THEN RAISE EXCEPTION '이미 마친 실사라 되돌릴 수 없어요' USING HINT = 'count_closed'; END IF;
  IF NOT public._can_stock_count(_c.people) THEN RAISE EXCEPTION '이 실사의 맡은 사람만 되돌릴 수 있어요' USING HINT = 'count_denied'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('stock_save|' || p_key));
  _who := public._actor_name(auth.uid());
  FOR _e IN SELECT * FROM public.stock_count_entries WHERE count_id = _c.id AND save_key = p_key ORDER BY part_code LOOP
    _n := _n + 1;
    SELECT * INTO _inv FROM public.inventory WHERE branch = _c.branch AND part_code = _e.part_code FOR UPDATE;
    IF _e.undone_at IS NULL THEN
      IF _e.user_id IS DISTINCT FROM auth.uid() AND NOT public._can_run_stock_count() THEN RAISE EXCEPTION '다른 사람이 센 것은 되돌릴 수 없어요'; END IF;
      IF EXISTS (SELECT 1 FROM public.stock_count_entries x WHERE x.count_id = _c.id AND x.part_code = _e.part_code AND x.id > _e.id AND x.undone_at IS NULL) THEN
        RAISE EXCEPTION '% 은(는) 그 뒤에 다시 센 기록이 있어 되돌릴 수 없어요', _e.part_code USING HINT = 'count_moved';
      END IF;
      IF _e.made OR _e.system_qty <> _e.counted_qty OR _e.main_before IS DISTINCT FROM _e.main_after OR _e.sub_before IS DISTINCT FROM _e.sub_after THEN
        IF _inv.id IS NULL OR coalesce(_inv.quantity, 0) <> _e.counted_qty OR public._stock_loc(_inv.location_main) IS DISTINCT FROM _e.main_after OR public._stock_loc(_inv.location_sub) IS DISTINCT FROM _e.sub_after THEN
          RAISE EXCEPTION '% 은(는) 그 뒤 재고가 바뀌어(지금 %개) 되돌릴 수 없어요. 지금 수량으로 다시 세어 주세요', _e.part_code, coalesce(_inv.quantity, 0) USING HINT = 'count_moved';
        END IF;
        UPDATE public.inventory SET quantity = _e.system_qty, location_main = _e.main_before, location_sub = _e.sub_before WHERE id = _inv.id;
        IF _e.system_qty <> _e.counted_qty THEN
          INSERT INTO public.inventory_adjustments (branch, part_code, part_name, previous_qty, new_qty, adjustment_qty, reason)
          VALUES (_c.branch, _e.part_code, _inv.part_name, _e.counted_qty, _e.system_qty, _e.system_qty - _e.counted_qty, '재고 실사 되돌리기');
        END IF;
        IF _e.made THEN  -- 이 버튼이 넣은 줄이므로 같이 뺀다 (휴지통 줄은 만들지 않는다)
          PERFORM set_config('app.trash_skip', 'on', true);
          DELETE FROM public.inventory WHERE id = _inv.id;
          PERFORM set_config('app.trash_skip', '', true);
          _inv.id := NULL;
        END IF;
      END IF;
      UPDATE public.stock_count_entries SET undone_at = now(), undone_name = _who WHERE id = _e.id RETURNING * INTO _e;
      IF _inv.id IS NOT NULL THEN SELECT * INTO _inv FROM public.inventory WHERE id = _inv.id; END IF;
    END IF;
    _out := _out || jsonb_build_object('code', _e.part_code, 'entry', public._stock_entry(_e), 'part',
      CASE WHEN _inv.id IS NULL THEN 'null'::jsonb ELSE jsonb_build_array(_inv.part_code, _inv.part_name, coalesce(_inv.quantity, 0), _inv.location_main, _inv.location_sub, _inv.alt_part_code) END);
  END LOOP;
  IF _n = 0 THEN RAISE EXCEPTION '되돌릴 기록을 못 찾았어요'; END IF;
  RETURN jsonb_build_object('now', now(), 'items', _out);
END $$;

-- 이 창고에 없는 품번의 이름·판매가 찾기 (다른 창고, 얀마 공급가 표)
CREATE OR REPLACE FUNCTION public.stock_count_lookup(p_branch text, p_code text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH c AS (SELECT upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')) AS code)
  SELECT CASE WHEN public.is_staff(auth.uid()) THEN jsonb_build_object('code', c.code,
      'name', coalesce(o.part_name, s.part_name), 'name_en', coalesce(o.part_name_en, s.part_name),
      'price', coalesce(o.sales_price, CASE WHEN s.supply_price > 0 THEN (floor(s.supply_price * 1.1 * 1.35 / 100 + 0.5) * 100)::int END),
      'other', CASE WHEN o.id IS NOT NULL THEN jsonb_build_object('branch', o.branch, 'qty', coalesce(o.quantity, 0), 'main', o.location_main) END,
      'supply', s.part_code IS NOT NULL) END
    FROM c LEFT JOIN LATERAL (SELECT * FROM public.inventory i WHERE i.part_code = c.code AND i.branch <> p_branch LIMIT 1) o ON true
           LEFT JOIN public.yanmar_supply_prices s ON s.part_code = c.code
$$;

-- 결과: 부품마다 한 줄. [품번, 이름, 자리, 처음 전산 수량, 센 수량, 늘고 준 수량, 앞 위치, 뒤 위치, 앞 서브, 뒤 서브, 새 부품, 누가, 언제, 메모, 판매가, 원가]
CREATE OR REPLACE FUNCTION public.stock_count_result(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _cost boolean := public._can_see_part_cost();
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION '직원만 볼 수 있어요'; END IF;
  RETURN jsonb_build_object('cost', _cost, 'rows', (
    SELECT coalesce(jsonb_agg(jsonb_build_array(f.part_code, l.part_name, l.spot, f.system_qty, l.counted_qty, s.delta, f.main_before, l.main_after, f.sub_before, l.sub_after,
                      s.made, l.user_name, l.at, s.memo, coalesce(l.sales_price, 0), CASE WHEN _cost THEN l.ref_cost END) ORDER BY f.part_code), '[]')
      FROM (SELECT e.part_code, min(e.id) AS a, max(e.id) AS b, sum(e.counted_qty - e.system_qty)::int AS delta, bool_or(e.made) AS made, string_agg(e.memo, ' / ' ORDER BY e.id) AS memo
              FROM public.stock_count_entries e WHERE e.count_id = p_id AND e.undone_at IS NULL GROUP BY e.part_code) s
      JOIN public.stock_count_entries f ON f.id = s.a JOIN public.stock_count_entries l ON l.id = s.b));
END $$;

-- 얀마 파일에 넣을 줄 (지금 재고 그대로). 줄: [품번, 이름, 영어 이름, 판매가, 수량, 위치, 서브 위치]
CREATE OR REPLACE FUNCTION public.yanmar_file_rows(p_count uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public._can_run_stock_count() THEN RAISE EXCEPTION '얀마 파일은 관리자나 「재고 조정」 권한이 있는 사람만 만들 수 있어요'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_array(i.part_code, i.part_name, i.part_name_en, coalesce(i.sales_price, 0), coalesce(i.quantity, 0), public._stock_loc(i.location_main), public._stock_loc(i.location_sub))), '[]')
            FROM public.inventory i JOIN public.stock_counts c ON c.id = p_count AND i.branch = c.branch);
END $$;

CREATE OR REPLACE FUNCTION public._yanmar_file_json(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('file', to_jsonb(f) - 'client_key', 'rows', (
      SELECT coalesce(jsonb_agg(jsonb_build_array(l.part_code, l.name, l.name_en, l.sales_price, l.quantity, l.main, l.sub) ORDER BY l.n), '[]')
        FROM public.yanmar_stock_file_lines l WHERE l.file_id = f.id))
    FROM public.yanmar_stock_files f WHERE f.id = p_id
$$;

-- 파일 만들기: 이 순간의 재고로 줄을 정해 남기고 돌려준다. 마이너스 수량·8자 넘는 위치는 넣지 않는다(skipped)
CREATE OR REPLACE FUNCTION public.yanmar_file_make(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _c public.stock_counts; _key uuid := (p->>'key')::uuid; _id uuid; _wh text; _n int; _skip jsonb;
BEGIN
  IF NOT public._can_run_stock_count() THEN RAISE EXCEPTION '얀마 파일은 관리자나 「재고 조정」 권한이 있는 사람만 만들 수 있어요'; END IF;
  SELECT * INTO _c FROM public.stock_counts WHERE id = (p->>'count_id')::uuid;
  IF NOT FOUND THEN RAISE EXCEPTION '실사를 찾을 수 없어요' USING HINT = 'count_missing'; END IF;
  IF _key IS NULL THEN RAISE EXCEPTION '다시 눌러 주세요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('yanmar_file|' || _key));
  SELECT id INTO _id FROM public.yanmar_stock_files WHERE client_key = _key;
  IF _id IS NOT NULL THEN RETURN public._yanmar_file_json(_id) || jsonb_build_object('skipped', '[]'::jsonb); END IF;
  SELECT code INTO _wh FROM public.yanmar_warehouse_codes WHERE branch = _c.branch;
  IF _wh IS NULL THEN RAISE EXCEPTION '% 창고의 얀마 창고 코드(두 자리)를 먼저 넣어 주세요', _c.branch USING HINT = 'yanmar_code'; END IF;
  IF jsonb_typeof(p->'codes') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'codes') NOT BETWEEN 1 AND 20000 THEN RAISE EXCEPTION '파일에 넣을 부품이 없어요'; END IF;
  INSERT INTO public.yanmar_stock_files (count_id, branch, client_key, label, columns, only_fixed, with_left, warehouse, row_count, made_on, created_by, created_by_name)
  VALUES (_c.id, _c.branch, _key, left(btrim(p->>'label'), 80), ARRAY(SELECT jsonb_array_elements_text(p->'columns')), coalesce((p->>'only_fixed')::boolean, false), coalesce((p->>'with_left')::boolean, false), _wh, 0,
          (now() AT TIME ZONE 'Asia/Seoul')::date, auth.uid(), public._actor_name(auth.uid())) RETURNING id INTO _id;
  WITH want AS (SELECT x.code, min(x.o) AS o FROM jsonb_array_elements_text(p->'codes') WITH ORDINALITY x(code, o) GROUP BY 1),
  have AS (SELECT w.o, w.code, i.part_name, i.part_name_en, coalesce(i.sales_price, 0) AS price, i.quantity, public._stock_loc(i.location_main) AS main, public._stock_loc(i.location_sub) AS sub, i.id
             FROM want w LEFT JOIN public.inventory i ON i.branch = _c.branch AND i.part_code = w.code),
  put AS (INSERT INTO public.yanmar_stock_file_lines (file_id, n, part_code, name, name_en, sales_price, quantity, main, sub)
          SELECT _id, row_number() OVER (ORDER BY o), code, part_name, nullif(btrim(part_name_en), ''), greatest(price, 0), coalesce(quantity, 0), main, sub FROM have
           WHERE id IS NOT NULL AND coalesce(quantity, 0) >= 0 AND coalesce(char_length(main), 0) <= 8 AND coalesce(char_length(sub), 0) <= 8 RETURNING part_code)
  SELECT (SELECT count(*) FROM put), (SELECT coalesce(jsonb_agg(h.code), '[]') FROM have h WHERE NOT EXISTS (SELECT 1 FROM put x WHERE x.part_code = h.code)) INTO _n, _skip;
  IF _n = 0 THEN RAISE EXCEPTION '파일에 넣을 수 있는 부품이 없어요'; END IF;
  UPDATE public.yanmar_stock_files SET row_count = _n WHERE id = _id;
  RETURN public._yanmar_file_json(_id) || jsonb_build_object('skipped', _skip);
END $$;

-- 만들었던 파일 그대로 다시 받기
CREATE OR REPLACE FUNCTION public.yanmar_file_get(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public._can_run_stock_count() THEN RAISE EXCEPTION '얀마 파일은 관리자나 「재고 조정」 권한이 있는 사람만 받을 수 있어요'; END IF;
  RETURN public._yanmar_file_json(p_id);
END $$;

-- 「얀마에 올렸어요」 켜고 끄기
CREATE OR REPLACE FUNCTION public.yanmar_file_uploaded(p_id uuid, p_done boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public._can_run_stock_count() THEN RAISE EXCEPTION '관리자나 「재고 조정」 권한이 있는 사람만 할 수 있어요'; END IF;
  UPDATE public.yanmar_stock_files SET uploaded_at = CASE WHEN p_done THEN coalesce(uploaded_at, now()) END, uploaded_by_name = CASE WHEN p_done THEN coalesce(uploaded_by_name, public._actor_name(auth.uid())) END WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION '파일 기록을 찾을 수 없어요'; END IF;
END $$;

-- 잘못 만든 파일 기록 지우기 (올렸다고 표시한 것은 못 지운다)
CREATE OR REPLACE FUNCTION public.delete_yanmar_file(p_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public._can_run_stock_count() THEN RAISE EXCEPTION '관리자나 「재고 조정」 권한이 있는 사람만 할 수 있어요'; END IF;
  IF EXISTS (SELECT 1 FROM public.yanmar_stock_files WHERE id = p_id AND uploaded_at IS NOT NULL) THEN RAISE EXCEPTION '얀마에 올린 파일 기록은 지울 수 없어요. 먼저 「얀마에 올렸어요」를 풀어 주세요'; END IF;
  DELETE FROM public.yanmar_stock_files WHERE id = p_id;
END $$;

CREATE OR REPLACE FUNCTION public.save_yanmar_warehouse_code(p_branch text, p_code text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _code text := upper(btrim(coalesce(p_code, '')));
BEGIN
  IF NOT public._can_run_stock_count() THEN RAISE EXCEPTION '창고 코드는 관리자나 「재고 조정」 권한이 있는 사람만 고칠 수 있어요'; END IF;
  IF p_branch NOT IN ('장흥', '강진') THEN RAISE EXCEPTION '창고를 골라 주세요'; END IF;
  IF _code !~ '^[0-9A-Z]{2}$' THEN RAISE EXCEPTION '창고 코드는 숫자나 영문 두 자리예요'; END IF;
  IF EXISTS (SELECT 1 FROM public.yanmar_warehouse_codes WHERE code = _code AND branch <> p_branch) THEN RAISE EXCEPTION '다른 창고가 쓰는 코드예요. 장흥과 강진은 코드가 달라야 해요'; END IF;
  INSERT INTO public.yanmar_warehouse_codes (branch, code, updated_by_name) VALUES (p_branch, _code, public._actor_name(auth.uid()))
  ON CONFLICT (branch) DO UPDATE SET code = excluded.code, updated_by_name = excluded.updated_by_name, updated_at = now();
END $$;

-- 기한 모으기: 진행 중인 실사의 마칠 날. 맡은 사람이 있으면 그 사람들에게, 없으면 재고 조정 권한에게
CREATE OR REPLACE FUNCTION public._due_feed_stock_count(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.id::text, CASE WHEN x.ids IS NULL THEN 'adjust_inventory' ELSE 'staff' END, x.ids, '재고 실사', '재고 실사 · ' || c.branch, c.ends_on, '/parts?tab=count&count=' || c.id
    FROM public.stock_counts c
    CROSS JOIN LATERAL (SELECT array_agg((e->>'user_id')::uuid) AS ids FROM jsonb_array_elements(c.people) e WHERE e->>'user_id' IS NOT NULL) x
   WHERE c.status = 'open' AND c.ends_on <= p_until
$$;
INSERT INTO public.due_sources (key, sort) VALUES ('stock_count', 90) ON CONFLICT (key) DO NOTHING;

REVOKE ALL ON FUNCTION public._can_run_stock_count(), public._can_stock_count(jsonb), public._can_see_part_cost(), public._stock_loc(text), public._stock_entry(public.stock_count_entries),
  public._yanmar_file_json(uuid), public._due_feed_stock_count(date, date),
  public.save_stock_count(jsonb), public.close_stock_count(jsonb), public.reopen_stock_count(uuid), public.delete_stock_count(uuid), public.stock_count_load(uuid, timestamptz), public.stock_count_board(),
  public.stock_count_save(jsonb), public.stock_count_undo(uuid, uuid), public.stock_count_lookup(text, text), public.stock_count_result(uuid),
  public.yanmar_file_rows(uuid), public.yanmar_file_make(jsonb), public.yanmar_file_get(uuid), public.yanmar_file_uploaded(uuid, boolean), public.delete_yanmar_file(uuid), public.save_yanmar_warehouse_code(text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_stock_count(jsonb), public.close_stock_count(jsonb), public.reopen_stock_count(uuid), public.delete_stock_count(uuid), public.stock_count_load(uuid, timestamptz), public.stock_count_board(),
  public.stock_count_save(jsonb), public.stock_count_undo(uuid, uuid), public.stock_count_lookup(text, text), public.stock_count_result(uuid),
  public.yanmar_file_rows(uuid), public.yanmar_file_make(jsonb), public.yanmar_file_get(uuid), public.yanmar_file_uploaded(uuid, boolean), public.delete_yanmar_file(uuid), public.save_yanmar_warehouse_code(text, text)
  TO authenticated;

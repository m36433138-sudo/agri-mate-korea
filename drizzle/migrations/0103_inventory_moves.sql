-- 0103 재고 수불부: 재고 수량이 바뀔 때마다 한 줄씩 남기고(inventory_moves), 이동평균단가로 금액을 매긴다.
-- 지금까지는 수리 부품 차감·직접 수정이 inventory_adjustments 에 안 남아 수불부를 만들 수 없었다.
-- 재고 표(inventory)에 AFTER 트리거를 달아 어떤 경로로 바뀌든 빠짐없이 적고,
-- 사유는 같은 트랜잭션의 inventory_adjustments 기록(입고·판매·창고 이동·거래 입력·매입 반품…)이나 수리 부품에서 붙인다.
-- 이 마이그레이션을 적용한 순간의 재고가 「기초」 줄이 된다 (그 전 기간은 기록이 없다).

CREATE TABLE IF NOT EXISTS public.inventory_moves (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  move_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Seoul')::date),
  tx bigint NOT NULL DEFAULT txid_current(),
  op text NOT NULL CHECK (op IN ('opening', 'insert', 'update', 'delete', 'rekey')),
  branch text NOT NULL,
  part_code text NOT NULL,
  part_name text,
  qty integer NOT NULL,            -- 늘면 +, 줄면 −
  qty_after integer NOT NULL,      -- 그 줄 뒤 그 지점 재고
  ref_cost integer,                -- 그때 매입가 (없으면 얀마 공급가)
  kind text,                       -- 입고/판매/수리/창고 이동/거래 입력/매입 반품/조정/기초/되살림 (없으면 직접 수정·새 부품·부품 삭제)
  reason text,
  ref_type text,
  ref_id uuid,
  adj_id uuid,                     -- 짝이 된 inventory_adjustments.id
  actor uuid DEFAULT auth.uid(),
  actor_name text
);
CREATE INDEX IF NOT EXISTS inventory_moves_code_idx ON public.inventory_moves (part_code, at, id);
CREATE INDEX IF NOT EXISTS inventory_moves_tx_idx ON public.inventory_moves (tx);
CREATE INDEX IF NOT EXISTS inventory_moves_date_idx ON public.inventory_moves (move_date);
CREATE INDEX IF NOT EXISTS inventory_moves_key_idx ON public.inventory_moves (branch, part_code, id);

ALTER TABLE public.inventory_moves ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS inventory_moves_read ON public.inventory_moves;
CREATE POLICY inventory_moves_read ON public.inventory_moves FOR SELECT TO authenticated USING (public._can_view_accounting());
REVOKE ALL ON public.inventory_moves FROM anon;
GRANT SELECT ON public.inventory_moves TO authenticated;

-- inventory_adjustments 사유 → 수불부 종류
CREATE OR REPLACE FUNCTION public._inv_kind(p_reason text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_reason IS NULL THEN NULL
    WHEN p_reason LIKE '입고%' THEN '입고'
    WHEN p_reason LIKE '매입 반품 취소%' THEN '매입 반품 취소'
    WHEN p_reason LIKE '매입 반품%' THEN '매입 반품'
    WHEN p_reason LIKE '부품 판매 취소%' THEN '판매 취소'
    WHEN p_reason LIKE '부품 판매%' THEN '판매'
    WHEN p_reason LIKE '창고 이동%' THEN '창고 이동'
    WHEN p_reason LIKE '거래 입력 반품%' THEN '거래 입력 반품'
    WHEN p_reason LIKE '거래 입력 취소%' THEN '거래 입력 취소'
    WHEN p_reason LIKE '거래 입력%' THEN '거래 입력'
    ELSE '조정'
  END
$$;

-- 수불부 칸: 기초 / 매입 / 출고 / 이동 / 조정 (src/lib/stockLedger.ts groupOf 와 같아야 한다)
CREATE OR REPLACE FUNCTION public._inv_group(p_kind text, p_op text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_op = 'opening' THEN '기초'
    WHEN p_kind IN ('입고', '매입 반품', '매입 반품 취소') THEN '매입'
    WHEN p_kind IN ('판매', '판매 취소', '수리', '거래 입력', '거래 입력 반품', '거래 입력 취소') THEN '출고'
    WHEN p_kind = '창고 이동' THEN '이동'
    ELSE '조정'
  END
$$;

-- 그때 단가: 재고의 매입가, 없으면 얀마 공급가 (입고 단가와 같은 값이다)
CREATE OR REPLACE FUNCTION public._inv_ref_cost(p_code text, p_purchase integer)
RETURNS integer LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(nullif(p_purchase, 0),
                  (SELECT nullif(round(s.supply_price)::integer, 0) FROM public.yanmar_supply_prices s WHERE s.part_code = p_code))
$$;

-- 재고 수량이 바뀐 줄마다 한 줄 (판매가·위치만 바뀐 수정은 남기지 않는다)
CREATE OR REPLACE FUNCTION public.inventory_moves_log()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _uid uuid := auth.uid();
  _who text;
  _kind text := CASE WHEN current_setting('app.restoring', true) = 'on' THEN '되살림' END;
BEGIN
  _who := CASE WHEN _uid IS NULL THEN NULL ELSE public._actor_name(_uid) END;
  IF TG_OP = 'INSERT' THEN
    IF coalesce(NEW.quantity, 0) <> 0 THEN
      INSERT INTO public.inventory_moves (op, branch, part_code, part_name, qty, qty_after, ref_cost, kind, actor, actor_name)
      VALUES ('insert', NEW.branch, NEW.part_code, NEW.part_name, NEW.quantity, NEW.quantity,
              public._inv_ref_cost(NEW.part_code, NEW.purchase_price), _kind, _uid, _who);
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    IF coalesce(OLD.quantity, 0) <> 0 THEN
      INSERT INTO public.inventory_moves (op, branch, part_code, part_name, qty, qty_after, ref_cost, actor, actor_name)
      VALUES ('delete', OLD.branch, OLD.part_code, OLD.part_name, -OLD.quantity, 0,
              public._inv_ref_cost(OLD.part_code, OLD.purchase_price), _uid, _who);
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.branch IS DISTINCT FROM OLD.branch OR NEW.part_code IS DISTINCT FROM OLD.part_code THEN
    -- 지점·부품번호를 바꾼 수정: 옛 칸에서 빼고 새 칸에 넣는다
    IF coalesce(OLD.quantity, 0) <> 0 THEN
      INSERT INTO public.inventory_moves (op, branch, part_code, part_name, qty, qty_after, ref_cost, actor, actor_name)
      VALUES ('rekey', OLD.branch, OLD.part_code, OLD.part_name, -OLD.quantity, 0,
              public._inv_ref_cost(OLD.part_code, OLD.purchase_price), _uid, _who);
    END IF;
    IF coalesce(NEW.quantity, 0) <> 0 THEN
      INSERT INTO public.inventory_moves (op, branch, part_code, part_name, qty, qty_after, ref_cost, actor, actor_name)
      VALUES ('rekey', NEW.branch, NEW.part_code, NEW.part_name, NEW.quantity, NEW.quantity,
              public._inv_ref_cost(NEW.part_code, NEW.purchase_price), _uid, _who);
    END IF;
  ELSIF coalesce(NEW.quantity, 0) <> coalesce(OLD.quantity, 0) THEN
    INSERT INTO public.inventory_moves (op, branch, part_code, part_name, qty, qty_after, ref_cost, kind, actor, actor_name)
    VALUES ('update', NEW.branch, NEW.part_code, NEW.part_name, coalesce(NEW.quantity, 0) - coalesce(OLD.quantity, 0), coalesce(NEW.quantity, 0),
            public._inv_ref_cost(NEW.part_code, NEW.purchase_price), _kind, _uid, _who);
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS zz_inventory_moves_log ON public.inventory;
CREATE TRIGGER zz_inventory_moves_log
  AFTER INSERT OR DELETE OR UPDATE OF quantity, branch, part_code ON public.inventory
  FOR EACH ROW EXECUTE FUNCTION public.inventory_moves_log();

-- inventory_adjustments 기록이 들어오면 짝이 되는 줄에 사유를 붙인다.
-- RPC·트리거는 재고를 먼저 바꾸고 같은 트랜잭션에서 기록을 남긴다.
-- 재고 조정 화면은 재고를 고친 뒤 따로 기록을 남기므로, 같은 사람이 10분 안에 만든 같은 수량 줄을 찾는다.
CREATE OR REPLACE FUNCTION public.inventory_adjustments_link_move()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _mid bigint;
BEGIN
  SELECT m.id INTO _mid FROM public.inventory_moves m
   WHERE m.tx = txid_current() AND m.branch = NEW.branch AND m.part_code = NEW.part_code
     AND m.qty = NEW.adjustment_qty AND m.adj_id IS NULL AND m.kind IS NULL AND m.op IN ('insert', 'update')
   ORDER BY m.id DESC LIMIT 1;
  IF _mid IS NULL THEN
    SELECT m.id INTO _mid FROM public.inventory_moves m
     WHERE m.branch = NEW.branch AND m.part_code = NEW.part_code AND m.qty = NEW.adjustment_qty
       AND m.adj_id IS NULL AND m.kind IS NULL AND m.op IN ('insert', 'update')
       AND m.actor IS NOT DISTINCT FROM auth.uid() AND m.at > now() - interval '10 minutes'
     ORDER BY m.id DESC LIMIT 1;
  END IF;
  IF _mid IS NOT NULL THEN
    UPDATE public.inventory_moves
       SET adj_id = NEW.id, reason = NEW.reason, kind = coalesce(public._inv_kind(NEW.reason), '조정'),
           actor_name = coalesce(actor_name, NEW.adjusted_by)
     WHERE id = _mid;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS zz_inventory_adjustments_link ON public.inventory_adjustments;
CREATE TRIGGER zz_inventory_adjustments_link
  AFTER INSERT ON public.inventory_adjustments
  FOR EACH ROW EXECUTE FUNCTION public.inventory_adjustments_link_move();

-- 수리 부품이 재고를 바꾼 줄(adjust_inventory_for_repair_parts 는 기록을 안 남긴다)에 「수리」를 붙인다.
-- 부품·지점·수량이 그대로인 수정은 +/− 두 줄이 서로 지워지니 둘 다 지운다.
CREATE OR REPLACE FUNCTION public.repair_parts_label_moves()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  _old_code text; _new_code text;
  _old_branch text; _new_branch text;
  _rid uuid;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT p.part_number INTO _old_code FROM public.parts p WHERE p.id = OLD.part_id;
    _old_branch := OLD.branch; _rid := OLD.repair_id;
  END IF;
  IF TG_OP IN ('UPDATE', 'INSERT') THEN
    SELECT p.part_number INTO _new_code FROM public.parts p WHERE p.id = NEW.part_id;
    _new_branch := NEW.branch; _rid := NEW.repair_id;
  END IF;

  IF TG_OP = 'UPDATE' AND _old_code IS NOT DISTINCT FROM _new_code AND _old_branch IS NOT DISTINCT FROM _new_branch
     AND OLD.quantity IS NOT DISTINCT FROM NEW.quantity
     AND coalesce(OLD.is_imported, false) = coalesce(NEW.is_imported, false) THEN
    DELETE FROM public.inventory_moves WHERE id IN (
      SELECT m.id FROM public.inventory_moves m
       WHERE m.tx = txid_current() AND m.kind IS NULL AND m.op = 'update' AND m.adj_id IS NULL
         AND m.part_code = _new_code AND m.branch = _new_branch AND m.qty IN (NEW.quantity, -NEW.quantity)
       ORDER BY m.id DESC LIMIT 2);
    RETURN NEW;
  END IF;

  UPDATE public.inventory_moves m
     SET kind = '수리', reason = CASE WHEN m.qty < 0 THEN '수리 부품' ELSE '수리 부품 되돌림' END,
         ref_type = 'repair', ref_id = _rid
   WHERE m.tx = txid_current() AND m.kind IS NULL AND m.op = 'update' AND m.adj_id IS NULL
     AND ((m.part_code = _old_code AND m.branch = _old_branch) OR (m.part_code = _new_code AND m.branch = _new_branch));
  RETURN coalesce(NEW, OLD);
END $$;

DROP TRIGGER IF EXISTS zz_repair_parts_label_moves ON public.repair_parts;
CREATE TRIGGER zz_repair_parts_label_moves
  AFTER INSERT OR DELETE OR UPDATE ON public.repair_parts
  FOR EACH ROW EXECUTE FUNCTION public.repair_parts_label_moves();

-- 기초: 지금 재고 (한 번만)
INSERT INTO public.inventory_moves (op, branch, part_code, part_name, qty, qty_after, ref_cost, kind, reason, actor)
SELECT 'opening', i.branch, i.part_code, i.part_name, i.quantity, i.quantity,
       public._inv_ref_cost(i.part_code, i.purchase_price), '기초', '수불부 시작 재고', NULL
  FROM public.inventory i
 WHERE coalesce(i.quantity, 0) <> 0
   AND NOT EXISTS (SELECT 1 FROM public.inventory_moves m WHERE m.op = 'opening');

-- 이동평균단가로 줄마다 금액을 매긴다 (부품번호별, 지점마다 따로).
-- 입고(매입가가 있는 들어옴)와 기초는 그 단가로 평균을 다시 내고, 창고 이동으로 들어온 것은 보낸 지점의 평균단가로,
-- 나머지(판매·수리·조정·반품…)는 그때 평균단가로 매긴다. 처음 보는 부품은 그 줄의 단가(매입가, 없으면 공급가)로 시작한다.
CREATE OR REPLACE FUNCTION public._inv_valued_moves(p_to date, p_code text DEFAULT NULL)
RETURNS TABLE (
  id bigint, at timestamptz, move_date date, branch text, part_code text, part_name text,
  op text, kind text, grp text, reason text, ref_type text, ref_id uuid, actor_name text,
  qty integer, cost numeric, amount bigint, qty_after integer, avg_after numeric
)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
DECLARE
  r record;
  _code text := NULL;
  _br text[]; _q numeric[]; _a numeric[];
  _i int; _src int;
  _c numeric; _qb numeric; _ab numeric;
BEGIN
  FOR r IN
    SELECT m.* FROM public.inventory_moves m
     WHERE m.move_date <= p_to AND (p_code IS NULL OR m.part_code = p_code)
     ORDER BY m.part_code, m.at, m.id
  LOOP
    IF _code IS DISTINCT FROM r.part_code THEN
      _code := r.part_code; _br := '{}'; _q := '{}'; _a := '{}';
    END IF;
    _i := array_position(_br, r.branch);
    IF _i IS NULL THEN
      _br := _br || r.branch; _q := _q || 0::numeric; _a := _a || NULL::numeric; _i := array_length(_br, 1);
    END IF;
    _qb := _q[_i]; _ab := _a[_i];
    IF _ab IS NULL THEN _ab := r.ref_cost; END IF;

    IF r.qty > 0 AND (r.op = 'opening' OR r.kind = '입고') AND r.ref_cost IS NOT NULL THEN
      _c := r.ref_cost;
      _ab := CASE WHEN _qb <= 0 OR _ab IS NULL THEN _c ELSE (_qb * _ab + r.qty * _c) / (_qb + r.qty) END;
    ELSIF r.qty > 0 AND r.kind = '창고 이동' THEN
      SELECT array_position(_br, m2.branch) INTO _src FROM public.inventory_moves m2
       WHERE m2.tx = r.tx AND m2.part_code = r.part_code AND m2.kind = '창고 이동' AND m2.qty < 0 AND m2.branch <> r.branch
       LIMIT 1;
      _c := coalesce(CASE WHEN _src IS NOT NULL THEN _a[_src] END, _ab);
      IF _c IS NOT NULL THEN
        _ab := CASE WHEN _qb <= 0 OR _ab IS NULL THEN _c ELSE (_qb * _ab + r.qty * _c) / (_qb + r.qty) END;
      END IF;
    ELSE
      _c := _ab;
    END IF;
    _qb := _qb + r.qty;
    _q[_i] := _qb; _a[_i] := _ab;

    id := r.id; at := r.at; move_date := r.move_date; branch := r.branch; part_code := r.part_code; part_name := r.part_name;
    op := r.op; kind := r.kind; grp := public._inv_group(r.kind, r.op); reason := r.reason;
    ref_type := r.ref_type; ref_id := r.ref_id; actor_name := r.actor_name;
    qty := r.qty; cost := _c; amount := round(r.qty * coalesce(_c, 0))::bigint;
    qty_after := _qb::integer; avg_after := _ab;
    RETURN NEXT;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public._inv_valued_moves(date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._inv_valued_moves(date, text) TO authenticated;

-- 수불부: 지점·부품번호마다 기초·매입·출고·이동·조정·기말 (수량과 이동평균 금액)
-- 기초는 p_from 전(과 「기초」 줄)까지의 재고, 기말은 p_to 까지. 금액이 기초+매입−출고+이동+조정과 다르면 reval_amt(단가 보정)에 남는다.
CREATE OR REPLACE FUNCTION public.inventory_ledger(p_from date, p_to date, p_branch text DEFAULT NULL)
RETURNS TABLE (
  branch text, part_code text, part_name text,
  open_qty integer, open_amt bigint, in_qty integer, in_amt bigint, out_qty integer, out_amt bigint,
  move_qty integer, move_amt bigint, adj_qty integer, adj_amt bigint,
  close_qty integer, close_amt bigint, reval_amt bigint, avg_cost numeric
)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to THEN RAISE EXCEPTION '기간을 다시 골라 주세요'; END IF;
  RETURN QUERY
  WITH v AS (
    SELECT * FROM public._inv_valued_moves(p_to) x WHERE p_branch IS NULL OR x.branch = p_branch
  ), o AS (
    SELECT DISTINCT ON (v.branch, v.part_code) v.branch, v.part_code, v.qty_after AS q, v.avg_after AS a
      FROM v WHERE v.move_date < p_from OR v.op = 'opening'
     ORDER BY v.branch, v.part_code, v.at DESC, v.id DESC
  ), c AS (
    SELECT DISTINCT ON (v.branch, v.part_code) v.branch, v.part_code, v.part_name, v.qty_after AS q, v.avg_after AS a
      FROM v ORDER BY v.branch, v.part_code, v.at DESC, v.id DESC
  ), g AS (
    SELECT v.branch, v.part_code,
           coalesce(sum(v.qty) FILTER (WHERE v.grp = '매입'), 0) AS iq, coalesce(sum(v.amount) FILTER (WHERE v.grp = '매입'), 0) AS ia,
           coalesce(-sum(v.qty) FILTER (WHERE v.grp = '출고'), 0) AS oq, coalesce(-sum(v.amount) FILTER (WHERE v.grp = '출고'), 0) AS oa,
           coalesce(sum(v.qty) FILTER (WHERE v.grp = '이동'), 0) AS mq, coalesce(sum(v.amount) FILTER (WHERE v.grp = '이동'), 0) AS ma,
           coalesce(sum(v.qty) FILTER (WHERE v.grp = '조정'), 0) AS jq, coalesce(sum(v.amount) FILTER (WHERE v.grp = '조정'), 0) AS ja
      FROM v WHERE v.move_date >= p_from AND v.op <> 'opening'
     GROUP BY v.branch, v.part_code
  )
  SELECT c.branch, c.part_code, coalesce(i.part_name::text, c.part_name),
         coalesce(o.q, 0)::integer, round(coalesce(o.q, 0) * coalesce(o.a, 0))::bigint,
         coalesce(g.iq, 0)::integer, coalesce(g.ia, 0)::bigint,
         coalesce(g.oq, 0)::integer, coalesce(g.oa, 0)::bigint,
         coalesce(g.mq, 0)::integer, coalesce(g.ma, 0)::bigint,
         coalesce(g.jq, 0)::integer, coalesce(g.ja, 0)::bigint,
         c.q::integer, round(c.q * coalesce(c.a, 0))::bigint,
         (round(c.q * coalesce(c.a, 0)) - round(coalesce(o.q, 0) * coalesce(o.a, 0))
           - coalesce(g.ia, 0) + coalesce(g.oa, 0) - coalesce(g.ma, 0) - coalesce(g.ja, 0))::bigint,
         round(c.a, 2)
    FROM c
    LEFT JOIN o ON o.branch = c.branch AND o.part_code = c.part_code
    LEFT JOIN g ON g.branch = c.branch AND g.part_code = c.part_code
    LEFT JOIN public.inventory i ON i.branch = c.branch AND i.part_code = c.part_code
   WHERE coalesce(o.q, 0) <> 0 OR c.q <> 0 OR g.branch IS NOT NULL
   ORDER BY c.part_code, c.branch;
END $$;
REVOKE ALL ON FUNCTION public.inventory_ledger(date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inventory_ledger(date, date, text) TO authenticated;

-- 한 부품의 줄별 수불 (기간 안), 이동평균단가·금액·남은 수량과 같이
CREATE OR REPLACE FUNCTION public.inventory_part_moves(p_code text, p_from date, p_to date)
RETURNS TABLE (
  id bigint, at timestamptz, move_date date, branch text, part_name text,
  op text, kind text, grp text, reason text, ref_type text, ref_id uuid, actor_name text,
  qty integer, cost numeric, amount bigint, qty_after integer, avg_after numeric
)
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  RETURN QUERY
  SELECT v.id, v.at, v.move_date, v.branch, v.part_name, v.op, v.kind, v.grp, v.reason, v.ref_type, v.ref_id, v.actor_name,
         v.qty, round(v.cost, 2), v.amount, v.qty_after, round(v.avg_after, 2)
    FROM public._inv_valued_moves(p_to, p_code) v
   WHERE v.move_date >= p_from OR v.op = 'opening'
   ORDER BY v.at, v.id;
END $$;
REVOKE ALL ON FUNCTION public.inventory_part_moves(text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inventory_part_moves(text, date, date) TO authenticated;

-- 수불부 시작일 + 기록과 지금 재고가 어긋난 칸 (트리거를 거치지 않은 변경이 있으면 생긴다)
CREATE OR REPLACE FUNCTION public.inventory_moves_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public AS $$
DECLARE
  _start timestamptz;
  _bad jsonb;
  _n integer;
BEGIN
  IF NOT public._can_view_accounting() THEN RAISE EXCEPTION '세무·마감 권한이 있어야 볼 수 있어요'; END IF;
  SELECT min(m.at) INTO _start FROM public.inventory_moves m WHERE m.op = 'opening';
  WITH s AS (
    SELECT m.branch, m.part_code, sum(m.qty) AS q FROM public.inventory_moves m GROUP BY 1, 2
  ), d AS (
    SELECT coalesce(i.branch::text, s.branch) AS branch, coalesce(i.part_code::text, s.part_code) AS part_code,
           coalesce(i.quantity, 0) AS stock, coalesce(s.q, 0)::integer AS moves
      FROM public.inventory i FULL JOIN s ON s.branch = i.branch AND s.part_code = i.part_code
     WHERE coalesce(i.quantity, 0) <> coalesce(s.q, 0)
  )
  SELECT count(*)::integer,
         coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT * FROM d ORDER BY d.part_code, d.branch LIMIT 20) x), '[]'::jsonb)
    INTO _n, _bad FROM d;
  RETURN jsonb_build_object(
    'started_at', _start,
    'started_on', (_start AT TIME ZONE 'Asia/Seoul')::date,
    'mismatch_count', _n,
    'mismatches', _bad
  );
END $$;
REVOKE ALL ON FUNCTION public.inventory_moves_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inventory_moves_status() TO authenticated;

-- 기계 판매 마무리: 알릴 흠 → 인수증 → 사용·안전 설명 → 농업기계 신고 → 면세유 카드. 판매 저장(sell_machine)은 그대로 두고 저장된 뒤에 붙는다.
-- 신고는 사람이 직접 하고 여기에는 했다는 표시만 남긴다. 기한과 근거는 machine_filing_rules 한 곳에만 있다.

CREATE TABLE IF NOT EXISTS public.machine_filing_rules (
  kind text PRIMARY KEY CHECK (kind IN ('신품 판매', '중고 매입', '중고 판매')),
  days int NOT NULL CHECK (days BETWEEN 1 AND 60),
  -- 모름 = 아직 안 정함(할 일로 보인다), 우리 = 우리가 신고, 본사 = 본사가 신고, 안 함 = 우리 업소는 대상이 아님
  who text NOT NULL DEFAULT '모름' CHECK (who IN ('모름', '우리', '본사', '안 함')),
  law text NOT NULL, source_url text, checked_on date,
  updated_by_name text, updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.machine_filing_rules (kind, days, law, source_url, checked_on) VALUES
  ('신품 판매', 10, '농업기계화 촉진법 9조의3 · 시행규칙 14조의3·4', 'https://www.nepla.ai/law/농업기계화촉진법', '2026-12-27'),
  ('중고 매입', 15, '농업기계화 촉진법 9조의7', 'https://www.nepla.ai/law/농업기계화촉진법', '2026-12-27'),
  ('중고 판매', 15, '농업기계화 촉진법 9조의7', 'https://www.nepla.ai/law/농업기계화촉진법', '2026-12-27')
ON CONFLICT (kind) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.machine_filings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id uuid NOT NULL REFERENCES public.machines(id) ON DELETE CASCADE,
  history_id uuid, -- machine_sales_history.id. 되살리기가 같은 id로 다시 넣으므로 FK 없음. 「중고 입고」로 들인 기계는 null
  kind text NOT NULL REFERENCES public.machine_filing_rules(kind),
  event_on date NOT NULL,
  due_on date NOT NULL,
  status text NOT NULL DEFAULT '할 일' CHECK (status IN ('할 일', '신고함', '본사가 신고', '대상 아님')),
  filed_on date,
  receipt_no text CHECK (char_length(receipt_no) <= 60),
  reason text CHECK (char_length(reason) <= 200),
  done_by uuid, done_by_name text, done_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT machine_filings_one UNIQUE (machine_id, kind, event_on),
  CONSTRAINT machine_filings_filed CHECK (status <> '신고함' OR filed_on IS NOT NULL),
  CONSTRAINT machine_filings_reason CHECK (status <> '대상 아님' OR char_length(btrim(coalesce(reason, ''))) >= 2)
);
CREATE INDEX IF NOT EXISTS machine_filings_history_idx ON public.machine_filings (history_id);
CREATE INDEX IF NOT EXISTS machine_filings_open_idx ON public.machine_filings (due_on) WHERE status = '할 일';

-- 판매 한 건의 마무리 기록 (id = 그 판매의 machine_sales_history.id. 판매를 지웠다 되살리면 그대로 다시 이어진다)
CREATE TABLE IF NOT EXISTS public.machine_sale_closings (
  id uuid PRIMARY KEY,
  flaws text CHECK (char_length(flaws) <= 1000), flaws_none boolean NOT NULL DEFAULT false, flaws_by_name text, flaws_at timestamptz,
  delivered_on date, receiver_name text CHECK (char_length(receiver_name) <= 40),
  receiver_rel text CHECK (receiver_rel IN ('본인', '배우자', '가족', '직원', '대리인')),
  place text CHECK (char_length(place) <= 100), items text CHECK (char_length(items) <= 300), paper_place text CHECK (char_length(paper_place) <= 100),
  handover_by_name text, handover_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT machine_sale_closings_handover CHECK (delivered_on IS NULL OR (receiver_name IS NOT NULL AND receiver_rel IS NOT NULL))
);

ALTER TABLE public.machines ADD COLUMN IF NOT EXISTS built_on date; -- 만든(들여온) 때. 모르면 비움

ALTER TABLE public.machine_filing_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.machine_filings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.machine_sale_closings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.machine_filing_rules, public.machine_filings, public.machine_sale_closings FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit ON public.machine_filings;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.machine_filings FOR EACH ROW EXECUTE FUNCTION public.audit_row();
DROP TRIGGER IF EXISTS trg_audit ON public.machine_sale_closings;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.machine_sale_closings FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- ───────── 신고할 것 만들기 ─────────
-- 법에서 말하는 세 기종만. 작업기와 타사기계(고객 것 등록)는 아니다
CREATE OR REPLACE FUNCTION public._filing_target(p_kind text, p_class text, p_type text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(p_kind = '본기계' AND p_class ~ '(트랙터|콤바인|이앙기)' AND p_type IN ('새기계', '중고기계'), false)
$$;

CREATE OR REPLACE FUNCTION public._filing_put(p_machine uuid, p_history uuid, p_kind text, p_on date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _r public.machine_filing_rules;
BEGIN
  SELECT * INTO _r FROM public.machine_filing_rules WHERE kind = p_kind;
  -- 「중고 입고」로 먼저 생긴 줄이 있으면 새로 만들지 않고 이력에 잇는다
  IF p_history IS NOT NULL AND p_kind = '중고 매입' THEN
    UPDATE public.machine_filings f SET history_id = p_history, event_on = p_on, due_on = p_on + _r.days, updated_at = now()
     WHERE f.machine_id = p_machine AND f.kind = p_kind AND f.history_id IS NULL AND abs(f.event_on - p_on) <= 15
       AND NOT EXISTS (SELECT 1 FROM public.machine_filings x WHERE x.machine_id = p_machine AND x.kind = p_kind AND x.event_on = p_on AND x.id <> f.id);
    IF FOUND THEN RETURN; END IF;
  END IF;
  INSERT INTO public.machine_filings (machine_id, history_id, kind, event_on, due_on, status, reason)
  VALUES (p_machine, p_history, p_kind, p_on, p_on + _r.days,
          CASE _r.who WHEN '본사' THEN '본사가 신고' WHEN '안 함' THEN '대상 아님' ELSE '할 일' END,
          CASE _r.who WHEN '안 함' THEN '우리 업소는 신고 대상이 아니라고 정해 뒀어요' END)
  ON CONFLICT (machine_id, kind, event_on) DO UPDATE SET history_id = coalesce(excluded.history_id, public.machine_filings.history_id);
END $$;

CREATE OR REPLACE FUNCTION public._filing_from_history(p_history uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _h record;
BEGIN
  SELECT h.id, h.machine_id, h.event_type, h.event_date, m.machine_type, m.kind, m.classification INTO _h
    FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id WHERE h.id = p_history;
  IF NOT FOUND OR _h.event_type NOT IN ('sale', 'trade_in') OR NOT public._filing_target(_h.kind, _h.classification, _h.machine_type) THEN RETURN; END IF;
  PERFORM public._filing_put(_h.machine_id, _h.id,
    CASE WHEN _h.event_type = 'trade_in' THEN '중고 매입' WHEN _h.machine_type = '새기계' THEN '신품 판매' ELSE '중고 판매' END, _h.event_date);
END $$;

CREATE OR REPLACE FUNCTION public.machine_filings_history_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- 사람이 표시한 줄(신고함 등)은 남긴다: 신고도 고쳐야 한다고 화면이 말한다
    DELETE FROM public.machine_filings f WHERE f.history_id = OLD.id AND f.done_by IS NULL;
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.machine_id IS DISTINCT FROM OLD.machine_id THEN
      DELETE FROM public.machine_filings f USING public.machine_filings d
       WHERE f.history_id = NEW.id AND d.machine_id = NEW.machine_id AND d.kind = f.kind AND d.event_on = f.event_on AND d.id <> f.id;
      UPDATE public.machine_filings f SET machine_id = NEW.machine_id WHERE f.history_id = NEW.id;
    END IF;
    IF NEW.event_date IS DISTINCT FROM OLD.event_date THEN
      UPDATE public.machine_filings f SET event_on = NEW.event_date, due_on = NEW.event_date + r.days, updated_at = now()
        FROM public.machine_filing_rules r
       WHERE f.history_id = NEW.id AND r.kind = f.kind
         AND NOT EXISTS (SELECT 1 FROM public.machine_filings x WHERE x.machine_id = f.machine_id AND x.kind = f.kind AND x.event_on = NEW.event_date AND x.id <> f.id);
    END IF;
    IF EXISTS (SELECT 1 FROM public.machine_filings f WHERE f.history_id = NEW.id) THEN RETURN NULL; END IF;
    IF NEW.event_date IS NOT DISTINCT FROM OLD.event_date THEN RETURN NULL; END IF;
  END IF;
  -- 지난 판매까지 저절로 만들면 이미 본사가 한 것이 쏟아진다. 앞선 15일까지만 만들고 나머지는 관리자가 찾아서 넣는다
  IF NEW.event_date >= _today - 15 THEN PERFORM public._filing_from_history(NEW.id); END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS zz_machine_filings_history ON public.machine_sales_history;
CREATE TRIGGER zz_machine_filings_history AFTER INSERT OR DELETE OR UPDATE OF event_date, machine_id ON public.machine_sales_history
  FOR EACH ROW EXECUTE FUNCTION public.machine_filings_history_trg();

-- 「중고 입고」·매입 명세서로 들인 중고 (판매 이력 줄이 없다)
CREATE OR REPLACE FUNCTION public.machine_filings_entry_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF coalesce(current_setting('app.restoring', true), '') = 'on' THEN RETURN NULL; END IF;
  IF NEW.entry_date >= (now() AT TIME ZONE 'Asia/Seoul')::date - 15 AND public._filing_target(NEW.kind, NEW.classification, NEW.machine_type) THEN
    PERFORM public._filing_put(NEW.id, NULL, '중고 매입', NEW.entry_date);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS zz_machine_filings_entry ON public.machines;
CREATE TRIGGER zz_machine_filings_entry AFTER INSERT ON public.machines
  FOR EACH ROW WHEN (NEW.machine_type = '중고기계' AND NEW.status = '재고중') EXECUTE FUNCTION public.machine_filings_entry_trg();

-- 기계 합치기: 이력에 안 이어진 줄도 남는 기계로 옮긴다 (나머지는 0102 본문 그대로)
CREATE OR REPLACE FUNCTION public.merge_machines(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE _prev text := coalesce(current_setting('app.close_merge', true), ''); _r jsonb;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN
    RAISE EXCEPTION '기계 합치기는 관리자만 할 수 있어요';
  END IF;
  PERFORM set_config('app.close_merge', 'on', true);
  UPDATE public.machine_filings f SET machine_id = nullif(p->>'dst_id', '')::uuid
   WHERE f.machine_id = nullif(p->>'src_id', '')::uuid AND f.history_id IS NULL
     AND EXISTS (SELECT 1 FROM public.machines d WHERE d.id = nullif(p->>'dst_id', '')::uuid)
     AND NOT EXISTS (SELECT 1 FROM public.machine_filings x WHERE x.machine_id = nullif(p->>'dst_id', '')::uuid AND x.kind = f.kind AND x.event_on = f.event_on);
  _r := public._merge_machines_core(p);
  PERFORM set_config('app.close_merge', _prev, true);
  RETURN _r;
END $$;

-- ───────── 읽기 ─────────
CREATE OR REPLACE FUNCTION public._filing_json(f public.machine_filings)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', f.id, 'machine_id', f.machine_id, 'history_id', f.history_id, 'kind', f.kind, 'event_on', f.event_on, 'due_on', f.due_on, 'status', f.status,
    'filed_on', f.filed_on, 'receipt_no', f.receipt_no, 'reason', f.reason, 'done_by_name', f.done_by_name, 'done_at', f.done_at,
    'who', r.who, 'law', r.law, 'source_url', r.source_url, 'days', r.days,
    'gone', f.history_id IS NOT NULL AND h.id IS NULL,
    'returned', h.event_type = 'sale' AND EXISTS (SELECT 1 FROM public.machine_sales_history x WHERE x.machine_id = h.machine_id AND x.event_type = 'return' AND x.created_at > h.created_at),
    'machine', jsonb_build_object('model', m.model_name, 'maker', m.manufacturer, 'class', m.classification, 'type', m.machine_type,
      'serial', CASE WHEN m.serial_number LIKE '미확인-%' THEN NULL ELSE m.serial_number END, 'engine', m.engine_number, 'built_on', m.built_on),
    'price', h.price,
    'person', (SELECT jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'address', c.address) FROM public.customers c
                WHERE c.id = CASE WHEN f.kind = '중고 매입' THEN h.from_customer_id ELSE h.to_customer_id END AND c.account_kind IS DISTINCT FROM 'walkin'))
    FROM public.machines m JOIN public.machine_filing_rules r ON r.kind = f.kind LEFT JOIN public.machine_sales_history h ON h.id = f.history_id
   WHERE m.id = f.machine_id
$$;

-- 그 판매에 딸린 중고(보상 판매로 받은 것)
CREATE OR REPLACE FUNCTION public._sale_trade_ins(p_history uuid)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT DISTINCT t.machine_id FROM public.machine_sales_history h JOIN public.machine_sales_history t ON t.event_type = 'trade_in'
     AND (t.sale_history_id = h.id OR (t.sale_history_id IS NULL AND t.related_machine_id = h.machine_id AND t.event_date = h.event_date))
   WHERE h.id = p_history AND h.event_type = 'sale'
     AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history b WHERE b.machine_id = t.machine_id AND b.event_type = 'trade_in_back' AND b.created_at > t.created_at)
$$;

-- 손님에게 알릴 것 후보: 우리 재고일 때 한 수리와 전에 돌아온 이유
CREATE OR REPLACE FUNCTION public._sale_flaw_hints(p_history uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'repairs', coalesce((SELECT jsonb_agg(jsonb_build_object('on', r.repair_date, 'text', left(r.repair_content, 200)) ORDER BY r.repair_date)
                 FROM public.repairs r WHERE r.machine_id = h.machine_id AND r.stock_repair AND r.repair_date <= h.event_date
                  AND r.repair_date >= coalesce((SELECT max(b.event_date) FROM public.machine_sales_history b WHERE b.machine_id = h.machine_id AND b.event_type = 'sale' AND b.id <> h.id AND b.created_at < h.created_at), '-infinity'::date)), '[]'::jsonb),
    'returns', coalesce((SELECT jsonb_agg(jsonb_build_object('on', b.event_date, 'text', left(coalesce(nullif(btrim(b.notes), ''), '이유를 안 적었어요'), 200)) ORDER BY b.event_date)
                 FROM public.machine_sales_history b WHERE b.machine_id = h.machine_id AND b.event_type = 'return' AND b.created_at < h.created_at), '[]'::jsonb))
    FROM public.machine_sales_history h WHERE h.id = p_history
$$;

CREATE OR REPLACE FUNCTION public.sale_closing(p_history uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _h public.machine_sales_history; _m public.machines;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 판매를 다루는 권한이 필요해요'; END IF;
  SELECT * INTO _h FROM public.machine_sales_history WHERE id = p_history AND event_type = 'sale';
  IF NOT FOUND THEN RAISE EXCEPTION '판매 기록을 찾지 못했어요. 지워졌을 수 있어요'; END IF;
  SELECT * INTO _m FROM public.machines WHERE id = _h.machine_id;
  RETURN jsonb_build_object('id', _h.id, 'machine_id', _m.id, 'sold_on', _h.event_date, 'price', _h.price,
    'machine', jsonb_build_object('model', _m.model_name, 'maker', _m.manufacturer, 'class', _m.classification, 'type', _m.machine_type, 'key', _m.key_number,
      'serial', CASE WHEN _m.serial_number LIKE '미확인-%' THEN NULL ELSE _m.serial_number END, 'engine', _m.engine_number),
    'buyer', (SELECT jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'address', c.address) FROM public.customers c WHERE c.id = _h.to_customer_id AND c.account_kind IS DISTINCT FROM 'walkin'),
    'units', coalesce((SELECT jsonb_agg(jsonb_build_object('model', u.model_name, 'serial', CASE WHEN u.serial_number LIKE '미확인-%' THEN NULL ELSE u.serial_number END) ORDER BY u.model_name)
                         FROM public.machine_sales_history x JOIN public.machines u ON u.id = x.machine_id
                        WHERE x.event_type = 'sale' AND x.related_machine_id = _h.machine_id AND x.event_date = _h.event_date AND u.kind = '작업기'), '[]'::jsonb),
    'hints', public._sale_flaw_hints(_h.id),
    'returned', EXISTS (SELECT 1 FROM public.machine_sales_history x WHERE x.machine_id = _h.machine_id AND x.event_type = 'return' AND x.created_at > _h.created_at),
    'filings', coalesce((SELECT jsonb_agg(public._filing_json(f) ORDER BY f.due_on, f.kind) FROM public.machine_filings f
                          WHERE f.history_id = _h.id OR (f.kind = '중고 매입' AND f.machine_id IN (SELECT public._sale_trade_ins(_h.id)))), '[]'::jsonb),
    'fuel', coalesce((SELECT jsonb_agg(jsonb_build_object('machine_id', l.machine_id, 'model', m.model_name, 'status', l.fuel_card_status, 'sold', l.machine_id = _h.machine_id,
                        'owner', coalesce((SELECT c.name FROM public.customers c WHERE c.id = l.prev_owner_customer_id), l.prev_owner_name)) ORDER BY l.machine_id = _h.machine_id DESC)
                        FROM public.used_listings l JOIN public.machines m ON m.id = l.machine_id
                       WHERE l.machine_id = _h.machine_id OR l.machine_id IN (SELECT public._sale_trade_ins(_h.id))), '[]'::jsonb),
    'closing', (SELECT to_jsonb(c) - 'id' FROM public.machine_sale_closings c WHERE c.id = _h.id),
    'run', (SELECT jsonb_build_object('id', r.id, 'status', r.status) FROM public.flow_runs r WHERE r.flow_key = 'sale_close' AND r.subject_key = _h.id::text AND r.status <> 'cancelled' LIMIT 1));
END $$;

-- 신고할 것 모아 보기: 남은 것 전부 + 끝낸 것 60일
CREATE OR REPLACE FUNCTION public.machine_filing_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 판매를 다루는 권한이 필요해요'; END IF;
  RETURN jsonb_build_object(
    'rules', (SELECT jsonb_agg(to_jsonb(r) ORDER BY CASE r.kind WHEN '신품 판매' THEN 0 WHEN '중고 매입' THEN 1 ELSE 2 END) FROM public.machine_filing_rules r),
    'items', coalesce((SELECT jsonb_agg(public._filing_json(f) ORDER BY f.status <> '할 일', f.due_on, f.id) FROM public.machine_filings f
                        WHERE f.status = '할 일' OR f.event_on >= (now() AT TIME ZONE 'Asia/Seoul')::date - 60), '[]'::jsonb));
END $$;

-- 지난 판매 가운데 신고 줄이 없는 것 (관리자가 찾을 때만)
CREATE OR REPLACE FUNCTION public.machine_filing_missing(p_days int DEFAULT 365)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '지난 판매 찾기는 관리자만 할 수 있어요'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('history_id', h.id, 'machine_id', m.id, 'model', m.model_name, 'on', h.event_date, 'name', c.name,
      'kind', CASE WHEN h.event_type = 'trade_in' THEN '중고 매입' WHEN m.machine_type = '새기계' THEN '신품 판매' ELSE '중고 판매' END) ORDER BY h.event_date DESC)
    FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id
    LEFT JOIN public.customers c ON c.id = CASE WHEN h.event_type = 'trade_in' THEN h.from_customer_id ELSE h.to_customer_id END AND c.account_kind IS DISTINCT FROM 'walkin'
   WHERE h.event_type IN ('sale', 'trade_in') AND h.event_date >= (now() AT TIME ZONE 'Asia/Seoul')::date - least(greatest(p_days, 1), 1500)
     AND public._filing_target(m.kind, m.classification, m.machine_type)
     AND NOT EXISTS (SELECT 1 FROM public.machine_filings f WHERE f.history_id = h.id OR (f.machine_id = h.machine_id AND f.event_on = h.event_date))), '[]'::jsonb);
END $$;

-- ───────── 쓰기 ─────────
CREATE OR REPLACE FUNCTION public.add_machine_filing(p_history uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '지난 판매를 넣는 것은 관리자만 할 수 있어요'; END IF;
  PERFORM public._filing_from_history(p_history);
  IF NOT EXISTS (SELECT 1 FROM public.machine_filings f WHERE f.history_id = p_history) THEN RAISE EXCEPTION '신고할 기계가 아니에요'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.set_filing_rule(p_kind text, p_who text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin'::public.app_role) THEN RAISE EXCEPTION '누가 신고하는지는 관리자만 정해요'; END IF;
  IF p_who NOT IN ('모름', '우리', '본사', '안 함') THEN RAISE EXCEPTION '누가 신고하는지 골라 주세요'; END IF;
  UPDATE public.machine_filing_rules SET who = p_who, updated_by_name = public._actor_name(auth.uid()), updated_at = now() WHERE kind = p_kind;
  IF NOT FOUND THEN RAISE EXCEPTION '없는 신고 종류예요'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.file_machine(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _f public.machine_filings; _st text := p->>'status'; _today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
  _on date := nullif(p->>'filed_on', '')::date; _why text := nullif(btrim(coalesce(p->>'reason', '')), '');
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 판매를 다루는 권한이 필요해요'; END IF;
  SELECT * INTO _f FROM public.machine_filings WHERE id = (p->>'id')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '신고할 것을 찾지 못했어요. 판매가 지워졌을 수 있어요'; END IF;
  IF _st NOT IN ('할 일', '신고함', '본사가 신고', '대상 아님') OR _st IS NULL THEN RAISE EXCEPTION '어떻게 됐는지 골라 주세요'; END IF;
  IF _st = '신고함' AND (_on IS NULL OR _on > _today OR _on < _f.event_on) THEN RAISE EXCEPTION '신고한 날은 거래한 날부터 오늘까지로 적어 주세요'; END IF;
  IF _st = '대상 아님' AND char_length(coalesce(_why, '')) < 2 THEN RAISE EXCEPTION '왜 대상이 아닌지 적어 주세요'; END IF;
  IF nullif(p->>'built_on', '') IS NOT NULL THEN
    IF (p->>'built_on')::date > _today THEN RAISE EXCEPTION '만든 날은 오늘보다 늦을 수 없어요'; END IF;
    UPDATE public.machines SET built_on = (p->>'built_on')::date WHERE id = _f.machine_id AND built_on IS DISTINCT FROM (p->>'built_on')::date;
  END IF;
  UPDATE public.machine_filings SET status = _st, filed_on = CASE WHEN _st = '신고함' THEN _on END,
         receipt_no = CASE WHEN _st = '신고함' THEN nullif(left(btrim(coalesce(p->>'receipt_no', '')), 60), '') END,
         reason = CASE WHEN _st = '할 일' THEN NULL ELSE left(_why, 200) END,
         done_by = CASE WHEN _st <> '할 일' THEN auth.uid() END, done_by_name = CASE WHEN _st <> '할 일' THEN public._actor_name(auth.uid()) END,
         done_at = CASE WHEN _st <> '할 일' THEN now() END, updated_at = now()
   WHERE id = _f.id RETURNING * INTO _f;
  RETURN public._filing_json(_f);
END $$;

-- part: flaws(알린 흠) · handover(넘겨준 것) · fuel(면세유 카드). clear=true 면 그 칸을 비워 다시 적게 한다
CREATE OR REPLACE FUNCTION public.save_sale_closing(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _id uuid := (p->>'history_id')::uuid; _part text := p->>'part'; _clear boolean := coalesce((p->>'clear')::boolean, false);
  _today date := (now() AT TIME ZONE 'Asia/Seoul')::date; _t text; _none boolean; _on date; _who text := public._actor_name(auth.uid()); _mid uuid;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 판매를 다루는 권한이 필요해요'; END IF;
  PERFORM 1 FROM public.machine_sales_history WHERE id = _id AND event_type = 'sale';
  IF NOT FOUND THEN RAISE EXCEPTION '판매 기록을 찾지 못했어요. 지워졌을 수 있어요'; END IF;
  IF _part IN ('flaws', 'handover') THEN INSERT INTO public.machine_sale_closings (id) VALUES (_id) ON CONFLICT DO NOTHING; END IF;
  IF _part = 'flaws' THEN
    _t := nullif(btrim(coalesce(p->>'text', '')), ''); _none := coalesce((p->>'none')::boolean, false) AND _t IS NULL;
    IF NOT _clear AND _t IS NULL AND NOT _none THEN RAISE EXCEPTION '손님께 알린 것을 적거나 「알릴 것이 없어요」를 골라 주세요'; END IF;
    IF NOT _clear AND _none AND jsonb_array_length(public._sale_flaw_hints(_id)->'returns') > 0 THEN
      RAISE EXCEPTION '전에 팔렸다가 돌아온 기계예요. 돌아온 이유를 손님께 알리고 적어 주세요' USING HINT = 'sale_returned';
    END IF;
    UPDATE public.machine_sale_closings SET flaws = CASE WHEN NOT _clear THEN left(_t, 1000) END, flaws_none = NOT _clear AND _none,
           flaws_by_name = CASE WHEN NOT _clear THEN _who END, flaws_at = CASE WHEN NOT _clear THEN now() END, updated_at = now() WHERE id = _id;
  ELSIF _part = 'handover' THEN
    _on := nullif(p->>'delivered_on', '')::date;
    IF NOT _clear THEN
      IF _on IS NULL OR _on > _today THEN RAISE EXCEPTION '넘겨준 날은 오늘까지로 적어 주세요'; END IF;
      IF nullif(btrim(coalesce(p->>'receiver_name', '')), '') IS NULL THEN RAISE EXCEPTION '받은 분 이름을 적어 주세요'; END IF;
      IF coalesce(p->>'receiver_rel', '') NOT IN ('본인', '배우자', '가족', '직원', '대리인') THEN RAISE EXCEPTION '받은 분이 누구인지 골라 주세요'; END IF;
    END IF;
    UPDATE public.machine_sale_closings SET
           delivered_on = CASE WHEN NOT _clear THEN _on END, receiver_name = CASE WHEN NOT _clear THEN left(btrim(p->>'receiver_name'), 40) END,
           receiver_rel = CASE WHEN NOT _clear THEN p->>'receiver_rel' END, place = CASE WHEN NOT _clear THEN nullif(left(btrim(coalesce(p->>'place', '')), 100), '') END,
           items = CASE WHEN NOT _clear THEN nullif(left(btrim(coalesce(p->>'items', '')), 300), '') END,
           paper_place = CASE WHEN NOT _clear THEN nullif(left(btrim(coalesce(p->>'paper_place', '')), 100), '') END,
           handover_by_name = CASE WHEN NOT _clear THEN _who END, handover_at = CASE WHEN NOT _clear THEN now() END, updated_at = now() WHERE id = _id;
  ELSIF _part = 'fuel' THEN
    _mid := (p->>'machine_id')::uuid;
    IF coalesce(p->>'status', '') NOT IN ('pending', 'done', 'na') THEN RAISE EXCEPTION '면세유 카드가 어떻게 됐는지 골라 주세요'; END IF;
    IF _mid IS DISTINCT FROM (SELECT machine_id FROM public.machine_sales_history WHERE id = _id) AND _mid NOT IN (SELECT public._sale_trade_ins(_id)) THEN RAISE EXCEPTION '이 판매와 상관없는 기계예요'; END IF;
    UPDATE public.used_listings SET fuel_card_status = p->>'status' WHERE machine_id = _mid;
    IF NOT FOUND THEN RAISE EXCEPTION '중고 매물 기록이 없는 기계예요'; END IF;
  ELSE RAISE EXCEPTION '무엇을 저장할지 알 수 없어요'; END IF;
  RETURN public.sale_closing(_id);
END $$;

-- ───────── 순서 (0138 틀) ─────────
INSERT INTO public.flow_kinds (key, title, sort) VALUES ('sale_close', '기계 판매 마무리', 30) ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public._flow_can_sale_close(p_write boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public.can_manage_used() $$;

CREATE OR REPLACE FUNCTION public._flow_suggest_sale_close()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  -- 앞선 15일에 판 본기계. 반납된 것은 뺀다
  SELECT coalesce(jsonb_agg(jsonb_build_object('subject', h.id, 'title', left(m.model_name || coalesce(' · ' || c.name, ''), 80), 'company', NULL,
           'due_on', coalesce((SELECT min(f.due_on) FROM public.machine_filings f WHERE f.history_id = h.id AND f.status = '할 일'), h.event_date + 15)) ORDER BY h.event_date, h.created_at), '[]'::jsonb)
    FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id LEFT JOIN public.customers c ON c.id = h.to_customer_id AND c.account_kind IS DISTINCT FROM 'walkin'
   WHERE h.event_type = 'sale' AND h.event_date >= (now() AT TIME ZONE 'Asia/Seoul')::date - 15 AND m.kind = '본기계' AND m.machine_type IN ('새기계', '중고기계')
     AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history x WHERE x.machine_id = h.machine_id AND x.event_type = 'return' AND x.created_at > h.created_at)
$$;

CREATE OR REPLACE FUNCTION public._flow_facts_sale_close(p_subject text, p_company uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _h public.machine_sales_history; _c public.machine_sale_closings; _hint jsonb; _none jsonb := '[]'::jsonb; _w jsonb := '[]'::jsonb; _wf jsonb;
  _n int; _open int; _due date; _fn int; _fopen int; _unset boolean;
BEGIN
  IF p_subject !~ '^[0-9a-f-]{36}$' THEN RAISE EXCEPTION '어느 판매인지 알 수 없어요'; END IF;
  SELECT * INTO _h FROM public.machine_sales_history WHERE id = p_subject::uuid AND event_type = 'sale';
  IF NOT FOUND THEN _none := jsonb_build_array(jsonb_build_object('text', '판매가 지워졌어요. 아래 「그만두기」를 눌러 이 순서를 접어 주세요', 'url', NULL)); END IF;
  SELECT * INTO _c FROM public.machine_sale_closings WHERE id = p_subject::uuid;
  _hint := coalesce(public._sale_flaw_hints(_h.id), '{"repairs": [], "returns": []}'::jsonb);
  IF EXISTS (SELECT 1 FROM public.machine_sales_history x WHERE x.machine_id = _h.machine_id AND x.event_type = 'return' AND x.created_at > _h.created_at) THEN
    _w := jsonb_build_array(jsonb_build_object('text', '나중에 반납된 판매예요. 이미 신고한 것이 있는지만 보고, 더 할 일이 없으면 이 순서를 그만두세요', 'url', '/machines/' || _h.machine_id));
  END IF;
  SELECT count(*), count(*) FILTER (WHERE f.status = '할 일'), min(f.due_on) FILTER (WHERE f.status = '할 일'), coalesce(bool_or(f.status = '할 일' AND r.who = '모름'), false) INTO _n, _open, _due, _unset
    FROM public.machine_filings f JOIN public.machine_filing_rules r ON r.kind = f.kind
   WHERE f.history_id = _h.id OR (f.kind = '중고 매입' AND f.machine_id IN (SELECT public._sale_trade_ins(_h.id)));
  SELECT count(*), count(*) FILTER (WHERE l.fuel_card_status = 'pending') INTO _fn, _fopen
    FROM public.used_listings l WHERE l.machine_id = _h.machine_id OR l.machine_id IN (SELECT public._sale_trade_ins(_h.id));
  _wf := _w || CASE WHEN _unset THEN jsonb_build_array(jsonb_build_object('text', '우리가 신고하는지 본사가 하는지 아직 안 정했어요. 대표나 얀마 본사에 먼저 물어봐 주세요', 'url', '/machines?filing=1')) ELSE '[]'::jsonb END;
  RETURN jsonb_build_array(
    jsonb_build_object('key', 'flaws', 'kind', 'action', 'done', _c.flaws_at IS NOT NULL, 'facts', jsonb_build_object('repairs', jsonb_array_length(_hint->'repairs'), 'returns', jsonb_array_length(_hint->'returns'), 'none', coalesce(_c.flaws_none, false)), 'blocked', _none, 'warn', _w),
    jsonb_build_object('key', 'handover', 'kind', 'action', 'done', _c.handover_at IS NOT NULL, 'facts', jsonb_build_object('on', _c.delivered_on), 'blocked', _none, 'warn', _w),
    jsonb_build_object('key', 'safety', 'kind', 'outside', 'done', false, 'facts', '{}'::jsonb, 'blocked', _none, 'warn', _w),
    jsonb_build_object('key', 'filing', 'kind', 'action', 'done', _h.id IS NOT NULL AND _open = 0, 'facts', jsonb_build_object('n', _n, 'left', _open, 'due', _due), 'blocked', _none, 'warn', _wf),
    jsonb_build_object('key', 'fuel', 'kind', 'action', 'done', _h.id IS NOT NULL AND _fopen = 0, 'facts', jsonb_build_object('n', _fn, 'left', _fopen), 'blocked', _none, 'warn', _w));
END $$;

-- 다가오는 기한. 이름과 금액은 넣지 않는다
INSERT INTO public.due_sources (key, sort) VALUES ('filing', 75) ON CONFLICT (key) DO NOTHING;
CREATE OR REPLACE FUNCTION public._due_feed_filing(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT f.id::text, 'add_machines', NULL::uuid[], '기계', '농기계 신고(' || f.kind || ') · ' || m.model_name, f.due_on, '/machines?filing=1'
    FROM public.machine_filings f JOIN public.machines m ON m.id = f.machine_id
   WHERE f.status = '할 일' AND f.due_on BETWEEN p_today - 60 AND p_until
$$;

REVOKE ALL ON FUNCTION public._filing_target(text, text, text), public._filing_put(uuid, uuid, text, date), public._filing_from_history(uuid), public.machine_filings_history_trg(), public.machine_filings_entry_trg(),
  public._filing_json(public.machine_filings), public._sale_trade_ins(uuid), public._sale_flaw_hints(uuid), public._flow_can_sale_close(boolean), public._flow_suggest_sale_close(), public._flow_facts_sale_close(text, uuid), public._due_feed_filing(date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.merge_machines(jsonb), public.sale_closing(uuid), public.machine_filing_list(), public.machine_filing_missing(int), public.add_machine_filing(uuid), public.set_filing_rule(text, text),
  public.file_machine(jsonb), public.save_sale_closing(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.merge_machines(jsonb), public.sale_closing(uuid), public.machine_filing_list(), public.machine_filing_missing(int), public.add_machine_filing(uuid), public.set_filing_rule(text, text),
  public.file_machine(jsonb), public.save_sale_closing(jsonb) TO authenticated;

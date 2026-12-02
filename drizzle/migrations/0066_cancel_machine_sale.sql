-- 판매 취소(반납): 산 지 얼마 안 된 손님이 기계를 돌려주면 판매를 없던 일로 한다 (중고 인수와 다름).
-- 기계는 재고로(매입가·입고일 그대로, 판매가·판매일은 지워져 실적에서 빠짐), 판매 이력에 「반납」(환불액·공제액·사유),
-- 중고 매물은 판매 준비로(전 주인은 원래대로, 구매자가 면세유 카드에 올렸으면 「정리 전」),
-- 그 판매 때 받은 보상 중고는 돌려주거나(받기 전 상태로) 우리가 갖는다. 돈은 천년경영이 기록한다.

-- 판매 이력: 반납·보상 중고 돌려줌, 공제액, 보상 중고가 어느 판매에서 왔는지, 받기 전 상태
ALTER TABLE public.machine_sales_history
  ADD COLUMN IF NOT EXISTS deduction integer CHECK (deduction IS NULL OR deduction >= 0),
  ADD COLUMN IF NOT EXISTS related_machine_id uuid,
  ADD COLUMN IF NOT EXISTS prev_state jsonb;
-- related_machine_id는 일부러 외래키 없이 둔다: 기계로 가는 외래키가 둘이면 화면의 machines(*) 끼워 읽기가 어느 쪽인지 몰라 실패한다
ALTER TABLE public.machine_sales_history DROP CONSTRAINT IF EXISTS machine_sales_history_related_machine_id_fkey;
DO $$
DECLARE _c text;
BEGIN
  FOR _c IN SELECT conname FROM pg_constraint
             WHERE conrelid = 'public.machine_sales_history'::regclass AND contype = 'c'
               AND pg_get_constraintdef(oid) LIKE '%event_type%' LOOP
    EXECUTE format('ALTER TABLE public.machine_sales_history DROP CONSTRAINT %I', _c);
  END LOOP;
END $$;
ALTER TABLE public.machine_sales_history ADD CONSTRAINT machine_sales_history_event_type_check
  CHECK (event_type IN ('sale', 'trade_in', 'customer_link', 'transfer', 'return', 'trade_in_back'));
CREATE INDEX IF NOT EXISTS machine_sales_history_related_idx ON public.machine_sales_history (related_machine_id) WHERE related_machine_id IS NOT NULL;

-- sell_machine: 0065와 같고, 보상 중고 이력에 판 기계(related_machine_id)와 받기 전 상태(prev_state)를 남긴다
CREATE OR REPLACE FUNCTION public.sell_machine(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _mid uuid := nullif(p->>'machine_id', '')::uuid;
  _m public.machines;
  _link_only boolean := coalesce((p->>'link_only')::boolean, false);
  _b jsonb := coalesce(p->'buyer', '{}'::jsonb);
  _bmode text := coalesce(nullif(_b->>'mode', ''), 'existing');
  _buyer uuid;
  _bname text; _bphone text;
  _label text;
  _price bigint := nullif(p->>'sale_price', '')::numeric::bigint;
  _date date := coalesce(nullif(p->>'sale_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _notes text := nullif(btrim(p->>'notes'), '');
  _po jsonb := p->'prev_owner';
  _poid uuid; _poname text; _pophone text;
  _t jsonb := p->'trade_in';
  _tmode text; _tid uuid; _tm public.machines; _tprice bigint; _tserial text; _tmaker text; _tmodel text;
  _tprev jsonb;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '판매 처리 권한이 없어요 (기계 등록·수정 권한 필요)'; END IF;
  SELECT * INTO _m FROM public.machines WHERE id = _mid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '기계를 찾지 못했어요'; END IF;
  IF _m.status IS DISTINCT FROM '재고중' THEN RAISE EXCEPTION '재고인 기계만 판매할 수 있어요 (지금: %)', coalesce(_m.status, '-'); END IF;
  IF NOT _link_only AND (_price IS NULL OR _price < 0) THEN RAISE EXCEPTION '판매가를 넣어 주세요'; END IF;

  -- 구매자
  IF _bmode = 'existing' THEN
    _buyer := nullif(_b->>'customer_id', '')::uuid;
    SELECT name, phone INTO _bname, _bphone FROM public.customers WHERE id = _buyer;
    IF _bname IS NULL THEN RAISE EXCEPTION '고객을 골라 주세요'; END IF;
  ELSIF _bmode = 'new' THEN
    _bname := nullif(btrim(_b->>'name'), '');
    IF _bname IS NULL THEN RAISE EXCEPTION '새 고객 이름을 적어 주세요'; END IF;
    _bphone := coalesce(btrim(_b->>'phone'), '');
    INSERT INTO public.customers (name, phone, address) VALUES (_bname, _bphone, nullif(btrim(_b->>'address'), ''))
    RETURNING id INTO _buyer;
  ELSIF _bmode = 'unknown' THEN
    IF _link_only THEN RAISE EXCEPTION '고객 연결은 고객을 골라야 해요'; END IF;
    _label := coalesce(nullif(btrim(_b->>'name'), ''), '이름 모름');
  ELSE
    RAISE EXCEPTION '구매자 종류가 잘못됐어요';
  END IF;

  -- 중고기계면 전 주인·면세유 (매물이 있을 때만)
  IF _po IS NOT NULL AND jsonb_typeof(_po) = 'object' AND EXISTS (SELECT 1 FROM public.used_listings WHERE machine_id = _mid) THEN
    _poname := nullif(btrim(_po->>'name'), '');
    _pophone := nullif(btrim(_po->>'phone'), '');
    SELECT prev_owner_customer_id INTO _poid FROM public.used_listings WHERE machine_id = _mid;
    IF _poid IS NULL AND coalesce((_po->>'register')::boolean, false) AND _poname IS NOT NULL THEN
      INSERT INTO public.customers (name, phone) VALUES (_poname, coalesce(_pophone, '')) RETURNING id INTO _poid;
    END IF;
    UPDATE public.used_listings
       SET prev_owner_name = _poname, prev_owner_phone = _pophone, prev_owner_customer_id = _poid,
           fuel_card_status = CASE WHEN _po->>'fuel_card_status' IN ('pending', 'done', 'na') THEN _po->>'fuel_card_status' ELSE fuel_card_status END
     WHERE machine_id = _mid;
  END IF;

  -- 판매 (중고 매물은 트리거가 판매완료로)
  UPDATE public.machines
     SET status = '판매완료', customer_id = _buyer,
         sale_price = CASE WHEN _link_only THEN NULL ELSE _price END,
         sale_date = CASE WHEN _link_only THEN NULL ELSE _date END,
         notes = CASE WHEN _label IS NOT NULL THEN concat_ws(' / ', nullif(_m.notes, ''), '구매자: ' || _label) ELSE _m.notes END
   WHERE id = _mid;
  INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes)
  VALUES (_mid, CASE WHEN _link_only THEN 'customer_link' ELSE 'sale' END, _date, _m.customer_id, _buyer,
          CASE WHEN _link_only THEN NULL ELSE _price END,
          nullif(concat_ws(' / ', _notes, CASE WHEN _label IS NOT NULL THEN '구매자: ' || _label END), ''));

  -- 보상으로 받은 손님 기계 → 중고 재고
  IF NOT _link_only AND _t IS NOT NULL AND jsonb_typeof(_t) = 'object' THEN
    _tmode := coalesce(nullif(_t->>'mode', ''), 'new');
    _tprice := nullif(_t->>'price', '')::numeric::bigint;
    IF _tprice IS NULL OR _tprice < 0 THEN RAISE EXCEPTION '보상 중고 매입가(보상가)를 넣어 주세요'; END IF;
    IF _tmode = 'existing' THEN
      SELECT * INTO _tm FROM public.machines WHERE id = nullif(_t->>'machine_id', '')::uuid FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION '보상으로 받을 기계를 찾지 못했어요'; END IF;
      IF _buyer IS NULL OR _tm.customer_id IS DISTINCT FROM _buyer THEN RAISE EXCEPTION '구매자의 기계만 보상으로 받을 수 있어요'; END IF;
      IF _tm.id = _mid THEN RAISE EXCEPTION '파는 기계를 보상으로 받을 수는 없어요'; END IF;
      -- 판매 취소로 돌려줄 때 되돌릴 수 있게 받기 전 상태를 남긴다
      _tprev := jsonb_build_object(
        'machine_type', _tm.machine_type, 'status', _tm.status, 'customer_id', _tm.customer_id,
        'sale_price', _tm.sale_price, 'sale_date', _tm.sale_date, 'entry_date', _tm.entry_date, 'purchase_price', _tm.purchase_price,
        'listing', (SELECT jsonb_build_object('status', l.status, 'publish_market', l.publish_market, 'listed_at', l.listed_at, 'sold_at', l.sold_at,
                      'prev_owner_customer_id', l.prev_owner_customer_id, 'prev_owner_name', l.prev_owner_name, 'prev_owner_phone', l.prev_owner_phone,
                      'fuel_card_status', l.fuel_card_status)
                    FROM public.used_listings l WHERE l.machine_id = _tm.id));
      -- 중고 인수와 같다: 매물·전 주인은 트리거가 채운다
      UPDATE public.machines
         SET status = '재고중', machine_type = '중고기계', customer_id = NULL, sale_price = NULL, sale_date = NULL,
             entry_date = _date, purchase_price = _tprice
       WHERE id = _tm.id;
      _tid := _tm.id;
    ELSE
      _tmodel := upper(nullif(btrim(_t->>'model_name'), ''));
      IF _tmodel IS NULL THEN RAISE EXCEPTION '보상 중고 모델명을 적어 주세요'; END IF;
      _tmaker := coalesce(nullif(btrim(_t->>'manufacturer'), ''), '얀마');
      _tserial := nullif(btrim(_t->>'serial_number'), '');
      IF _tserial IS NULL THEN
        IF _tmaker ~* '^(얀마|yanmar)$' THEN RAISE EXCEPTION '얀마 기계는 보상 중고도 제조번호를 적어 주세요'; END IF;
        _tserial := '미확인-' || substr(md5(gen_random_uuid()::text), 1, 8);
      END IF;
      BEGIN
        INSERT INTO public.machines (model_name, serial_number, manufacturer, classification, machine_type, status, entry_date, purchase_price, notes)
        VALUES (_tmodel, _tserial, _tmaker, coalesce(nullif(_t->>'classification', ''), '농업용트랙터'), '중고기계', '재고중', _date, _tprice,
                concat_ws(' / ', nullif(btrim(_t->>'notes'), ''), '보상 중고 (' || coalesce(_m.model_name, '') || ' 판매)'))
        RETURNING id INTO _tid;
      EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION '제조번호 %인 기계가 이미 있어요. 손님 기계로 등록돼 있으면 「구매자 기계에서 고르기」로 골라 주세요', _tserial;
      END;
      _tprev := jsonb_build_object('created', true);
      -- 새로 넣은 보상 중고의 전 주인 = 구매자
      UPDATE public.used_listings
         SET prev_owner_customer_id = _buyer,
             prev_owner_name = coalesce(_bname, _label),
             prev_owner_phone = nullif(_bphone, ''),
             fuel_card_status = 'pending'
       WHERE machine_id = _tid;
    END IF;
    INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, related_machine_id, prev_state)
    VALUES (_tid, 'trade_in', _date, _buyer, NULL, _tprice, '보상 중고 (' || coalesce(_m.model_name, '') || ' 판매)', _mid, _tprev);
  END IF;

  RETURN jsonb_build_object('buyer_customer_id', _buyer, 'prev_owner_customer_id', _poid, 'trade_in_machine_id', _tid);
END $$;
REVOKE ALL ON FUNCTION public.sell_machine(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sell_machine(jsonb) TO authenticated;

-- 판매 취소(반납). p: machine_id, return_date, refund_amount, deduction, reason, fuel_moved, trade_ins: [{machine_id, action: 'back'|'keep'}]
CREATE OR REPLACE FUNCTION public.cancel_machine_sale(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _mid uuid := nullif(p->>'machine_id', '')::uuid;
  _m public.machines;
  _date date := coalesce(nullif(p->>'return_date', '')::date, (now() AT TIME ZONE 'Asia/Seoul')::date);
  _refund bigint := nullif(p->>'refund_amount', '')::numeric::bigint;
  _deduct bigint := coalesce(nullif(p->>'deduction', '')::numeric::bigint, 0);
  _reason text := nullif(btrim(p->>'reason'), '');
  _fuel_moved boolean := coalesce((p->>'fuel_moved')::boolean, true);
  _sale_date date;
  _l public.used_listings;
  _h record;
  _act text;
  _tm public.machines;
  _ps jsonb;
  _back uuid[] := '{}';
  _kept uuid[] := '{}';
  _tnotes text := '';
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::public.app_role)
          OR (public.has_role(auth.uid(), 'employee'::public.app_role) AND public.has_permission(auth.uid(), 'edit_machines'))) THEN
    RAISE EXCEPTION '판매 취소 권한이 없어요 (기계 수정 권한 필요)';
  END IF;
  SELECT * INTO _m FROM public.machines WHERE id = _mid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION '기계를 찾지 못했어요'; END IF;
  IF _m.status IS DISTINCT FROM '판매완료' THEN RAISE EXCEPTION '판매완료인 기계만 판매 취소할 수 있어요 (지금: %)', coalesce(_m.status, '-'); END IF;
  IF _m.machine_type = '타사기계' THEN RAISE EXCEPTION '타사기계는 판 기계가 아니라서 판매 취소가 없어요'; END IF;
  IF _reason IS NULL THEN RAISE EXCEPTION '반납 사유를 적어 주세요'; END IF;
  IF _refund IS NULL OR _refund < 0 THEN RAISE EXCEPTION '환불액을 넣어 주세요 (안 돌려주면 0)'; END IF;
  IF _deduct < 0 THEN RAISE EXCEPTION '공제액이 잘못됐어요'; END IF;
  _sale_date := coalesce(_m.sale_date,
    (SELECT max(event_date) FROM public.machine_sales_history WHERE machine_id = _mid AND event_type = 'sale'));
  IF _sale_date IS NOT NULL AND _date < _sale_date THEN RAISE EXCEPTION '반납일이 판매일(%)보다 빨라요', _sale_date; END IF;

  -- 매물의 전 주인·면세유는 원래대로 되돌린다 (트리거가 반납한 손님을 전 주인으로 바꾸기 때문)
  SELECT * INTO _l FROM public.used_listings WHERE machine_id = _mid;

  UPDATE public.machines SET status = '재고중', customer_id = NULL, sale_price = NULL, sale_date = NULL WHERE id = _mid;

  IF _l.id IS NOT NULL THEN
    UPDATE public.used_listings
       SET status = 'preparing', publish_market = false, listed_at = NULL, sold_at = NULL,
           prev_owner_customer_id = _l.prev_owner_customer_id, prev_owner_name = _l.prev_owner_name, prev_owner_phone = _l.prev_owner_phone,
           fuel_card_status = CASE WHEN _fuel_moved THEN 'pending' ELSE _l.fuel_card_status END
     WHERE machine_id = _mid;
  ELSIF _m.machine_type = '중고기계' THEN
    -- 매물 없이 팔렸던 중고(예전 기록)는 트리거가 새로 만든 매물에서 전 주인을 비운다
    UPDATE public.used_listings
       SET prev_owner_customer_id = NULL, prev_owner_name = NULL, prev_owner_phone = NULL,
           fuel_card_status = CASE WHEN _fuel_moved THEN 'pending' ELSE 'na' END
     WHERE machine_id = _mid;
  END IF;

  -- 그 판매 때 받은 보상 중고
  FOR _h IN
    SELECT h.id, h.machine_id, h.prev_state, m.model_name, m.status
      FROM public.machine_sales_history h JOIN public.machines m ON m.id = h.machine_id
     WHERE h.event_type = 'trade_in' AND h.related_machine_id = _mid AND (_sale_date IS NULL OR h.event_date >= _sale_date)
       AND NOT EXISTS (SELECT 1 FROM public.machine_sales_history b WHERE b.event_type = 'trade_in_back' AND b.related_machine_id = _mid AND b.machine_id = h.machine_id AND b.created_at > h.created_at)
     ORDER BY h.created_at
  LOOP
    SELECT x->>'action' INTO _act FROM jsonb_array_elements(coalesce(p->'trade_ins', '[]'::jsonb)) x WHERE x->>'machine_id' = _h.machine_id::text;
    IF _act IS NULL THEN RAISE EXCEPTION '보상 중고 %을(를) 돌려줄지 우리가 가질지 골라 주세요', _h.model_name; END IF;
    IF _act = 'keep' THEN
      _kept := _kept || _h.machine_id;
      _tnotes := concat_ws(' / ', nullif(_tnotes, ''), '보상 중고 ' || _h.model_name || '은(는) 우리가 가짐');
      CONTINUE;
    END IF;
    IF _act <> 'back' THEN RAISE EXCEPTION '보상 중고 처리 방법이 잘못됐어요'; END IF;
    SELECT * INTO _tm FROM public.machines WHERE id = _h.machine_id FOR UPDATE;
    IF _tm.status IS DISTINCT FROM '재고중' THEN
      RAISE EXCEPTION '보상 중고 %은(는) 이미 재고가 아니라(지금: %) 돌려줄 수 없어요. 「우리가 가짐」으로 골라 주세요', _tm.model_name, coalesce(_tm.status, '-');
    END IF;
    _ps := coalesce(_h.prev_state, '{}'::jsonb);
    IF coalesce((_ps->>'created')::boolean, false) OR NOT (_ps ? 'status') THEN
      -- 판매 때 새로 넣은 손님 기계: 손님 기계(타사기계)로 돌려준다
      UPDATE public.machines
         SET status = '판매완료', machine_type = '타사기계', customer_id = _m.customer_id, sale_price = NULL, sale_date = NULL, purchase_price = NULL,
             notes = concat_ws(' / ', nullif(_tm.notes, ''), '보상 중고였다가 판매 취소로 돌려줌')
       WHERE id = _tm.id;
      DELETE FROM public.used_listings WHERE machine_id = _tm.id;
    ELSE
      -- 원래 손님 기계: 받기 전 상태로
      UPDATE public.machines
         SET machine_type = _ps->>'machine_type', status = _ps->>'status', customer_id = nullif(_ps->>'customer_id', '')::uuid,
             sale_price = nullif(_ps->>'sale_price', '')::numeric, sale_date = nullif(_ps->>'sale_date', '')::date,
             entry_date = coalesce(nullif(_ps->>'entry_date', '')::date, _tm.entry_date), purchase_price = nullif(_ps->>'purchase_price', '')::numeric
       WHERE id = _tm.id;
      IF jsonb_typeof(_ps->'listing') = 'object' THEN
        UPDATE public.used_listings
           SET status = _ps->'listing'->>'status', publish_market = coalesce((_ps->'listing'->>'publish_market')::boolean, false),
               listed_at = nullif(_ps->'listing'->>'listed_at', '')::timestamptz, sold_at = nullif(_ps->'listing'->>'sold_at', '')::timestamptz,
               prev_owner_customer_id = nullif(_ps->'listing'->>'prev_owner_customer_id', '')::uuid,
               prev_owner_name = _ps->'listing'->>'prev_owner_name', prev_owner_phone = _ps->'listing'->>'prev_owner_phone',
               fuel_card_status = coalesce(_ps->'listing'->>'fuel_card_status', 'pending')
         WHERE machine_id = _tm.id;
      ELSE
        DELETE FROM public.used_listings WHERE machine_id = _tm.id;
      END IF;
    END IF;
    INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes, related_machine_id)
    VALUES (_tm.id, 'trade_in_back', _date, NULL, _m.customer_id, NULL, '판매 취소로 손님에게 돌려줌 (' || coalesce(_m.model_name, '') || ' 반납)', _mid);
    _back := _back || _tm.id;
    _tnotes := concat_ws(' / ', nullif(_tnotes, ''), '보상 중고 ' || _tm.model_name || ' 돌려줌');
  END LOOP;

  INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, deduction, notes)
  VALUES (_mid, 'return', _date, _m.customer_id, NULL, _refund, nullif(_deduct, 0),
          concat_ws(' / ', _reason, CASE WHEN _deduct > 0 THEN '공제 ' || to_char(_deduct, 'FM999,999,999,990') || '원' END, nullif(_tnotes, '')));

  RETURN jsonb_build_object('machine_id', _mid, 'trade_ins_back', to_jsonb(_back), 'trade_ins_kept', to_jsonb(_kept));
END $$;
REVOKE ALL ON FUNCTION public.cancel_machine_sale(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_machine_sale(jsonb) TO authenticated;

-- 판매 처리 한 번에: 구매자(기존 고객 / 새 고객 바로 등록 / 이름 모름), 판매가·판매일, 판매 이력,
-- 중고기계면 전 주인 정보·면세유 상태(전 주인을 고객으로 등록 가능), 보상으로 받은 손님 기계를 중고 재고로 등록.
-- 모두 한 트랜잭션이라 중간에 실패하면 아무것도 남지 않는다. 중고 매물은 기존 트리거(machines_used_listing)가 맞춘다.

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
      -- 새로 넣은 보상 중고의 전 주인 = 구매자
      UPDATE public.used_listings
         SET prev_owner_customer_id = _buyer,
             prev_owner_name = coalesce(_bname, _label),
             prev_owner_phone = nullif(_bphone, ''),
             fuel_card_status = 'pending'
       WHERE machine_id = _tid;
    END IF;
    INSERT INTO public.machine_sales_history (machine_id, event_type, event_date, from_customer_id, to_customer_id, price, notes)
    VALUES (_tid, 'trade_in', _date, _buyer, NULL, _tprice, '보상 중고 (' || coalesce(_m.model_name, '') || ' 판매)');
  END IF;

  RETURN jsonb_build_object('buyer_customer_id', _buyer, 'prev_owner_customer_id', _poid, 'trade_in_machine_id', _tid);
END $$;
REVOKE ALL ON FUNCTION public.sell_machine(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sell_machine(jsonb) TO authenticated;

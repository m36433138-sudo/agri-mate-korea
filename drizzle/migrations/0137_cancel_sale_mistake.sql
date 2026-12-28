-- 기계 판매를 잘못 눌렀을 때 한 번에 취소: 마지막 판매(와 그날 바로 다시 들인 기록)를 지우고,
-- 판매할 때 저절로 지워졌거나 덧붙은 칸(보관 위치·매입가·특이사항)을 변경 기록에서 찾아 되돌린다.
-- 지우기 자체는 delete_machine_trade 가 하므로 「지운 기록」에서 똑같이 되살릴 수 있다.
CREATE OR REPLACE FUNCTION public.cancel_sale_mistake(p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE
  _mid uuid := nullif(p->>'machine_id', '')::uuid; _dry boolean := coalesce((p->>'dry')::boolean, false);
  _s public.machine_sales_history; _ids uuid[]; _res jsonb; _m public.machines; _loc text; _pp numeric; _note jsonb; _back jsonb := '{}'::jsonb;
BEGIN
  IF NOT public.can_manage_used() THEN RAISE EXCEPTION '기계 등록·수정 권한이 있어야 판매를 취소할 수 있어요'; END IF;
  SELECT * INTO _s FROM public.machine_sales_history WHERE machine_id = _mid AND event_type = 'sale' ORDER BY event_date DESC, created_at DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION '이 기계는 전산에서 판매 처리한 기록이 없어요'; END IF;
  _ids := public._machine_trade_chain(ARRAY[_s.id], false);
  IF EXISTS (SELECT 1 FROM public.machine_sales_history h WHERE h.machine_id = _mid AND h.id <> ALL (_ids)
                AND h.event_type IN ('sale', 'return', 'trade_in', 'trade_in_back') AND (h.event_date, h.created_at) > (_s.event_date, _s.created_at)) THEN
    RAISE EXCEPTION '판매한 뒤에 다른 거래가 더 있어요. 아래 판매 이력에서 나중 것부터 지워 주세요';
  END IF;

  -- 판매 뒤에 비워진 칸의 전 값과, 판매할 때 덧붙은 특이사항 [전, 후]
  SELECT a.changed->'storage_location'->>0 INTO _loc FROM public.audit_log a
   WHERE a.table_name = 'machines' AND a.row_id = _mid::text AND a.action = '수정' AND a.at >= _s.created_at
     AND a.changed->'storage_location'->>0 IS NOT NULL AND a.changed->'storage_location'->>1 IS NULL ORDER BY a.at, a.id LIMIT 1;
  SELECT nullif(a.changed->'purchase_price'->>0, '')::numeric INTO _pp FROM public.audit_log a
   WHERE a.table_name = 'machines' AND a.row_id = _mid::text AND a.action = '수정' AND a.at >= _s.created_at
     AND a.changed->'purchase_price'->>0 IS NOT NULL AND a.changed->'purchase_price'->>1 IS NULL ORDER BY a.at DESC, a.id DESC LIMIT 1;
  SELECT a.changed->'notes' INTO _note FROM public.audit_log a
   WHERE a.table_name = 'machines' AND a.row_id = _mid::text AND a.action = '수정' AND a.at = _s.created_at
     AND a.changed ? 'notes' ORDER BY a.id LIMIT 1;

  _res := public.delete_machine_trade(jsonb_build_object('history_id', _s.id, 'note', p->>'note', 'dry', _dry));

  SELECT * INTO _m FROM public.machines WHERE id = _mid;
  IF _loc IS NOT NULL AND (_dry AND _m.status <> '재고중' OR _m.storage_location IS NULL) THEN _back := _back || jsonb_build_object('storage_location', _loc); END IF;
  IF _pp > 0 AND _m.purchase_price IS NULL THEN _back := _back || jsonb_build_object('purchase_price', _pp); END IF;
  IF _note IS NOT NULL AND _m.notes IS NOT DISTINCT FROM (_note->>1) THEN _back := _back || jsonb_build_object('notes', _note->>0); END IF;
  IF NOT _dry AND _m.status = '재고중' AND _back <> '{}'::jsonb THEN
    UPDATE public.machines
       SET storage_location = CASE WHEN _back ? 'storage_location' THEN _loc ELSE storage_location END,
           purchase_price = CASE WHEN _back ? 'purchase_price' THEN _pp ELSE purchase_price END,
           notes = CASE WHEN _back ? 'notes' THEN _back->>'notes' ELSE notes END
     WHERE id = _mid;
    -- 되살리기(undo_ledger_delete)가 이 칸들도 취소 전으로 돌려놓게 지운 기록에 같이 적는다
    UPDATE public.ledger_deletes d
       SET data = jsonb_set(d.data, '{machine,machines_after}', (SELECT jsonb_agg(CASE WHEN x->>'id' = _mid::text THEN x || (_back - 'storage_location') ELSE x END)
                                                                  FROM jsonb_array_elements(d.data->'machine'->'machines_after') x))
     WHERE d.id = (_res->>'delete_id')::uuid;
  END IF;
  RETURN _res || jsonb_build_object('restored', _back, 'sale', jsonb_build_object('date', _s.event_date, 'price', _s.price));
END $$;
REVOKE ALL ON FUNCTION public.cancel_sale_mistake(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_sale_mistake(jsonb) TO authenticated;

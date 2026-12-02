-- 중고 매물에 전 주인(이름·전화·고객 연결)과 면세유 카드 정리 상태를 둔다 (내부용, 마켓에는 안 나감).
-- 손님 기계를 「중고 인수」하면 그 직전 고객이 전 주인으로 저절로 들어간다. 사 온 중고는 직원이 적는다.

ALTER TABLE public.used_listings
  ADD COLUMN IF NOT EXISTS prev_owner_customer_id uuid REFERENCES public.customers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS prev_owner_name text CHECK (prev_owner_name IS NULL OR length(prev_owner_name) <= 40),
  ADD COLUMN IF NOT EXISTS prev_owner_phone text CHECK (prev_owner_phone IS NULL OR length(prev_owner_phone) <= 30),
  ADD COLUMN IF NOT EXISTS fuel_card_status text NOT NULL DEFAULT 'pending' CHECK (fuel_card_status IN ('pending', 'done', 'na'));

-- 기계 → 매물 맞추기 (0063과 같고, 중고 인수 때 직전 고객을 전 주인으로 넣는 것만 더함)
CREATE OR REPLACE FUNCTION public.machines_used_listing()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _prev uuid; _pname text; _pphone text;
BEGIN
  IF NEW.machine_type = '중고기계' AND NEW.status = '재고중' THEN
    -- 손님 기계를 받아 오면(중고 인수) 바뀌기 전 주인이 전 주인
    IF TG_OP = 'UPDATE' AND OLD.customer_id IS NOT NULL AND NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
      _prev := OLD.customer_id;
      SELECT name, phone INTO _pname, _pphone FROM public.customers WHERE id = _prev;
    END IF;
    INSERT INTO public.used_listings (machine_id, prev_owner_customer_id, prev_owner_name, prev_owner_phone)
    VALUES (NEW.id, _prev, _pname, _pphone)
    ON CONFLICT (machine_id) DO UPDATE
      SET status = CASE WHEN public.used_listings.status = 'sold' THEN 'preparing' ELSE public.used_listings.status END,
          publish_market = CASE WHEN public.used_listings.status = 'sold' THEN false ELSE public.used_listings.publish_market END,
          listed_at = CASE WHEN public.used_listings.status = 'sold' THEN NULL ELSE public.used_listings.listed_at END,
          prev_owner_customer_id = CASE WHEN _prev IS NOT NULL THEN _prev ELSE public.used_listings.prev_owner_customer_id END,
          prev_owner_name = CASE WHEN _prev IS NOT NULL THEN _pname ELSE public.used_listings.prev_owner_name END,
          prev_owner_phone = CASE WHEN _prev IS NOT NULL THEN _pphone ELSE public.used_listings.prev_owner_phone END,
          fuel_card_status = CASE WHEN _prev IS NOT NULL OR public.used_listings.status = 'sold' THEN 'pending' ELSE public.used_listings.fuel_card_status END;
  ELSIF NEW.status IS DISTINCT FROM '재고중' THEN
    UPDATE public.used_listings
       SET status = 'sold', sold_at = coalesce(NEW.sale_date::timestamptz, now())
     WHERE machine_id = NEW.id AND status <> 'sold';
  ELSE
    UPDATE public.used_listings SET status = 'hidden', publish_market = false
     WHERE machine_id = NEW.id AND status <> 'hidden';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.machines_used_listing() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_machines_used_listing ON public.machines;
CREATE TRIGGER trg_machines_used_listing AFTER INSERT OR UPDATE OF status, machine_type, customer_id ON public.machines
  FOR EACH ROW EXECUTE FUNCTION public.machines_used_listing();

-- 지금 있는 매물: 가장 최근 중고 인수 기록의 이전 고객으로 채운다 (비어 있는 것만)
UPDATE public.used_listings l
   SET prev_owner_customer_id = h.from_customer_id, prev_owner_name = c.name, prev_owner_phone = c.phone
  FROM (SELECT DISTINCT ON (machine_id) machine_id, from_customer_id
          FROM public.machine_sales_history
         WHERE event_type = 'trade_in' AND from_customer_id IS NOT NULL
         ORDER BY machine_id, event_date DESC, created_at DESC) h
  JOIN public.customers c ON c.id = h.from_customer_id
 WHERE l.machine_id = h.machine_id AND l.prev_owner_name IS NULL AND l.status <> 'sold';

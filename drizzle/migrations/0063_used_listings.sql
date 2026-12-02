-- 중고기계 매물: 중고 재고 기계마다 한 줄. 판매 준비(정비·사진) → 판매중 → 예약 → 판매완료.
-- 칸은 market.gwangmun.com(equipment 표)과 같은 뜻으로 둔다: 제목·제조사·모델·종류·가격·사용시간·마력·조수·연식·지역·타이어·설명·사진·판매여부·판매자.
-- 「마켓에 올리기」를 켠 매물만 market-feed 함수가 밖에 보여 준다. 판매되면 저절로 판매완료가 되어 마켓에서 내려간다.

CREATE OR REPLACE FUNCTION public.can_manage_used()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.has_role(auth.uid(), 'admin'::public.app_role)
      OR (public.has_role(auth.uid(), 'employee'::public.app_role)
          AND (public.has_permission(auth.uid(), 'add_machines') OR public.has_permission(auth.uid(), 'edit_machines')))
$$;
REVOKE ALL ON FUNCTION public.can_manage_used() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_manage_used() TO authenticated;

CREATE TABLE IF NOT EXISTS public.used_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  machine_id uuid NOT NULL UNIQUE REFERENCES public.machines(id) ON DELETE CASCADE,
  -- 밖에 보이는 번호 (마켓 주소·사진 주소에 쓴다, 기계 id는 밖에 안 낸다)
  public_id text NOT NULL UNIQUE DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  status text NOT NULL DEFAULT 'preparing' CHECK (status IN ('preparing', 'listed', 'reserved', 'sold', 'hidden')),
  publish_market boolean NOT NULL DEFAULT false,
  title text CHECK (title IS NULL OR length(title) <= 120),
  asking_price bigint CHECK (asking_price IS NULL OR asking_price >= 0),
  -- 내부 전용 (밖에 절대 안 나감)
  min_price bigint CHECK (min_price IS NULL OR min_price >= 0),
  price_negotiable boolean NOT NULL DEFAULT true,
  model_year int CHECK (model_year IS NULL OR model_year BETWEEN 1960 AND 2100),
  hours int CHECK (hours IS NULL OR hours BETWEEN 0 AND 100000),
  horsepower int CHECK (horsepower IS NULL OR horsepower BETWEEN 0 AND 1000),
  rows_count int CHECK (rows_count IS NULL OR rows_count BETWEEN 0 AND 20),
  grade text CHECK (grade IS NULL OR grade IN ('A', 'B', 'C')),
  tire_condition text CHECK (tire_condition IS NULL OR length(tire_condition) <= 20),
  region text CHECK (region IS NULL OR length(region) <= 20),
  description text CHECK (description IS NULL OR length(description) <= 4000),
  highlights text[] NOT NULL DEFAULT '{}',
  -- 보여 줄 기계 사진(machine_photos.id) 순서대로, 첫 장이 대표
  photo_ids uuid[] NOT NULL DEFAULT '{}',
  seller_name text CHECK (seller_name IS NULL OR length(seller_name) <= 40),
  seller_phone text CHECK (seller_phone IS NULL OR length(seller_phone) <= 30),
  -- 내부 메모 (정비 내용·손님 문의 등)
  memo text CHECK (memo IS NULL OR length(memo) <= 2000),
  listed_at timestamptz,
  sold_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
CREATE INDEX IF NOT EXISTS used_listings_status_idx ON public.used_listings (status, publish_market);

REVOKE ALL ON public.used_listings FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.used_listings TO authenticated;
GRANT ALL ON public.used_listings TO service_role;
ALTER TABLE public.used_listings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Staff read used listings" ON public.used_listings;
CREATE POLICY "Staff read used listings" ON public.used_listings FOR SELECT TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))));
DROP POLICY IF EXISTS "Machine managers add used listings" ON public.used_listings;
CREATE POLICY "Machine managers add used listings" ON public.used_listings FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.can_manage_used()));
DROP POLICY IF EXISTS "Machine managers edit used listings" ON public.used_listings;
CREATE POLICY "Machine managers edit used listings" ON public.used_listings FOR UPDATE TO authenticated
  USING ((SELECT public.can_manage_used())) WITH CHECK ((SELECT public.can_manage_used()));
DROP POLICY IF EXISTS "Admin delete used listings" ON public.used_listings;
CREATE POLICY "Admin delete used listings" ON public.used_listings FOR DELETE TO authenticated
  USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)));

-- 고친 사람·때, 판매중이 된 때·판매된 때를 서버가 적는다
CREATE OR REPLACE FUNCTION public.used_listings_stamp()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := coalesce(auth.uid(), NEW.updated_by);
  IF TG_OP = 'UPDATE' THEN
    NEW.machine_id := OLD.machine_id;
    NEW.public_id := OLD.public_id;
    NEW.created_at := OLD.created_at;
  END IF;
  IF NEW.status IN ('listed', 'reserved') AND NEW.listed_at IS NULL THEN NEW.listed_at := now(); END IF;
  IF NEW.status = 'sold' THEN NEW.sold_at := coalesce(NEW.sold_at, now());
  ELSE NEW.sold_at := NULL; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS used_listings_stamp ON public.used_listings;
CREATE TRIGGER used_listings_stamp BEFORE INSERT OR UPDATE ON public.used_listings
  FOR EACH ROW EXECUTE FUNCTION public.used_listings_stamp();
DROP TRIGGER IF EXISTS trg_audit ON public.used_listings;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.used_listings
  FOR EACH ROW EXECUTE FUNCTION public.audit_row();

-- 기계와 매물을 맞춘다:
--  중고기계가 재고가 되면(등록·중고 인수) 매물 「판매 준비」를 만들고, 판매완료였던 매물은 다시 판매 준비로.
--  기계가 판매되면 매물은 판매완료(마켓에서는 판매완료로 바뀌거나 내려감).
CREATE OR REPLACE FUNCTION public.machines_used_listing()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.machine_type = '중고기계' AND NEW.status = '재고중' THEN
    INSERT INTO public.used_listings (machine_id, model_year)
    VALUES (NEW.id, NULL)
    ON CONFLICT (machine_id) DO UPDATE
      SET status = CASE WHEN public.used_listings.status = 'sold' THEN 'preparing' ELSE public.used_listings.status END,
          publish_market = CASE WHEN public.used_listings.status = 'sold' THEN false ELSE public.used_listings.publish_market END,
          listed_at = CASE WHEN public.used_listings.status = 'sold' THEN NULL ELSE public.used_listings.listed_at END;
  ELSIF NEW.status IS DISTINCT FROM '재고중' THEN
    UPDATE public.used_listings
       SET status = 'sold', sold_at = coalesce(NEW.sale_date::timestamptz, now())
     WHERE machine_id = NEW.id AND status <> 'sold';
  ELSE
    -- 재고인데 중고가 아니게 바뀜: 밖에 안 보이게
    UPDATE public.used_listings SET status = 'hidden', publish_market = false
     WHERE machine_id = NEW.id AND status <> 'hidden';
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.machines_used_listing() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_machines_used_listing ON public.machines;
CREATE TRIGGER trg_machines_used_listing AFTER INSERT OR UPDATE OF status, machine_type ON public.machines
  FOR EACH ROW EXECUTE FUNCTION public.machines_used_listing();

-- 지금 있는 중고 재고에 매물 줄 만들기
INSERT INTO public.used_listings (machine_id)
SELECT m.id FROM public.machines m
 WHERE m.machine_type = '중고기계' AND m.status = '재고중'
ON CONFLICT (machine_id) DO NOTHING;

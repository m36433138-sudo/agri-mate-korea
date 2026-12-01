-- 작업기 관리 ↔ 실제 작업기(기계관리에 들어온 대호 써레·휴립복토기 같은 것) 연결, 대호 브랜드·모델

-- 대호 브랜드
INSERT INTO public.attachment_brands (name, sort_order, is_active)
SELECT '대호', 20, true
WHERE NOT EXISTS (SELECT 1 FROM public.attachment_brands WHERE name = '대호');

-- 모델명 비교용: 대소문자·띄어쓰기·기호 무시 (+ 는 남긴다: KR5500++)
CREATE OR REPLACE FUNCTION public.norm_model(p text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = '' AS $$
  SELECT nullif(upper(regexp_replace(coalesce(p, ''), '[^0-9A-Za-z가-힣+]', '', 'g')), '')
$$;

-- 기계 모델명에 맞는 작업기 (모델이 같거나, 「HIT550L-5113」처럼 하이픈 앞이 같으면). 둘 이상이면 고르지 않는다.
CREATE OR REPLACE FUNCTION public.attachment_catalog_match(p_model text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH c AS (
    SELECT id FROM public.attachment_catalog
     WHERE public.norm_model(model) IS NOT NULL
       AND (public.norm_model(model) = public.norm_model(p_model)
            OR (position('-' IN coalesce(p_model, '')) > 1 AND public.norm_model(model) = public.norm_model(split_part(p_model, '-', 1))))
  )
  SELECT CASE WHEN (SELECT count(*) FROM c) = 1 THEN (SELECT id FROM c) END
$$;

ALTER TABLE public.machines ADD COLUMN IF NOT EXISTS catalog_id uuid REFERENCES public.attachment_catalog(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS machines_catalog_id_idx ON public.machines (catalog_id) WHERE catalog_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS machine_attachments_catalog_id_idx ON public.machine_attachments (catalog_id) WHERE catalog_id IS NOT NULL;

-- 새 기계·작업기는 모델명으로 저절로 연결. 모델명을 바꾸면 자동 연결만 다시 맞추고, 손으로 이은 건 그대로 둔다.
CREATE OR REPLACE FUNCTION public.machines_link_catalog()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _col text := CASE WHEN TG_TABLE_NAME = 'machines' THEN 'model_name' ELSE 'model' END;
  _new text := to_jsonb(NEW) ->> _col;
  _old text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.catalog_id IS NULL THEN NEW.catalog_id := public.attachment_catalog_match(_new); END IF;
  ELSE
    _old := to_jsonb(OLD) ->> _col;
    IF _new IS DISTINCT FROM _old AND NEW.catalog_id IS NOT DISTINCT FROM OLD.catalog_id
       AND (OLD.catalog_id IS NULL OR OLD.catalog_id = public.attachment_catalog_match(_old)) THEN
      NEW.catalog_id := public.attachment_catalog_match(_new);
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_machines_link_catalog ON public.machines;
CREATE TRIGGER trg_machines_link_catalog BEFORE INSERT OR UPDATE OF model_name ON public.machines
  FOR EACH ROW EXECUTE FUNCTION public.machines_link_catalog();
DROP TRIGGER IF EXISTS trg_machine_attachments_link_catalog ON public.machine_attachments;
CREATE TRIGGER trg_machine_attachments_link_catalog BEFORE INSERT OR UPDATE OF model ON public.machine_attachments
  FOR EACH ROW EXECUTE FUNCTION public.machines_link_catalog();

-- 작업기 모델을 새로 적거나 고치면, 아직 아무것에도 안 이어진 같은 모델 기계·작업기를 이어 준다
CREATE OR REPLACE FUNCTION public.attachment_catalog_link_units()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.norm_model(NEW.model) IS NULL THEN RETURN NEW; END IF;
  UPDATE public.machines SET catalog_id = NEW.id
   WHERE catalog_id IS NULL AND public.attachment_catalog_match(model_name) = NEW.id;
  UPDATE public.machine_attachments SET catalog_id = NEW.id
   WHERE catalog_id IS NULL AND public.attachment_catalog_match(model) = NEW.id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_attachment_catalog_link_units ON public.attachment_catalog;
CREATE TRIGGER trg_attachment_catalog_link_units AFTER INSERT OR UPDATE OF model ON public.attachment_catalog
  FOR EACH ROW EXECUTE FUNCTION public.attachment_catalog_link_units();

REVOKE ALL ON FUNCTION public.attachment_catalog_match(text), public.machines_link_catalog(), public.attachment_catalog_link_units() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.attachment_catalog_match(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.norm_model(text) TO authenticated;

-- 대호 모델 (천년경영 원장 품목명 「대호무논정지기KR5500++」「휴립복토기-T860+」에서)
INSERT INTO public.attachment_catalog (brand, name, model, category, is_active)
SELECT '대호', v.name, v.model, v.category, true
  FROM (VALUES
    ('무논정지기 KR5100++', 'KR5100++', '써레'),
    ('무논정지기 KR5300++', 'KR5300++', '써레'),
    ('무논정지기 KR5500++', 'KR5500++', '써레'),
    ('무논정지기 KR6400++', 'KR6400++', '써레'),
    ('휴립복토기 T360A', 'T360A', '휴립복토기'),
    ('휴립복토기 T360+', 'T360+', '휴립복토기'),
    ('휴립복토기 T860+', 'T860+', '휴립복토기')) AS v(name, model, category)
 WHERE NOT EXISTS (SELECT 1 FROM public.attachment_catalog c WHERE public.norm_model(c.model) = public.norm_model(v.model));

-- 이미 있는 기계·작업기 연결 (위 INSERT 트리거가 대호 것은 이었고, 나머지 작업기 모델도 한 번 더)
UPDATE public.machines SET catalog_id = public.attachment_catalog_match(model_name)
 WHERE catalog_id IS NULL AND public.attachment_catalog_match(model_name) IS NOT NULL;
UPDATE public.machine_attachments SET catalog_id = public.attachment_catalog_match(model)
 WHERE catalog_id IS NULL AND public.attachment_catalog_match(model) IS NOT NULL;

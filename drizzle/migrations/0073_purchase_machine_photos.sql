-- 매입 사진을 그 매입으로 들어온 기계·작업기의 사진에도 보이게 한다.
-- 파일은 복사하지 않고 매입 사진(part-photos/purchases/…)을 같이 가리킨다:
-- machine_photos.bucket = 'part-photos', purchase_id = 그 매입.
-- 기계 쪽에서 지우면 줄만 지우고(매입 사진은 그대로), 매입에서 사진을 빼면 기계 쪽 줄도 빠진다.

ALTER TABLE public.machine_photos
  ADD COLUMN IF NOT EXISTS bucket text NOT NULL DEFAULT 'machine-photos',
  ADD COLUMN IF NOT EXISTS purchase_id uuid REFERENCES public.purchases(id) ON DELETE CASCADE;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'machine_photos_bucket_check') THEN
    ALTER TABLE public.machine_photos
      ADD CONSTRAINT machine_photos_bucket_check CHECK (bucket IN ('machine-photos', 'part-photos'));
  END IF;
END $$;

-- 한 매입 사진이 여러 대에 붙을 수 있으니 파일 경로 하나만으로는 유일하지 않다
ALTER TABLE public.machine_photos DROP CONSTRAINT IF EXISTS machine_photos_file_path_key;
CREATE UNIQUE INDEX IF NOT EXISTS machine_photos_machine_bucket_path_key
  ON public.machine_photos (machine_id, bucket, file_path);
CREATE INDEX IF NOT EXISTS machine_photos_purchase_id_idx
  ON public.machine_photos (purchase_id) WHERE purchase_id IS NOT NULL;

-- 매입 사진 경로들을 그 매입의 기계(한 대 또는 전부)에 붙인다. 이미 있으면 건너뛴다.
CREATE OR REPLACE FUNCTION public._attach_purchase_photos(p_purchase uuid, p_paths text[], p_machine uuid DEFAULT NULL)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_n integer;
BEGIN
  IF p_paths IS NULL OR cardinality(p_paths) = 0 THEN RETURN 0; END IF;
  INSERT INTO public.machine_photos (machine_id, file_path, file_name, mime_type, bucket, purchase_id, uploaded_by, created_at)
  SELECT DISTINCT i.machine_id, ph.path, regexp_replace(ph.path, '^.*/', ''), 'image/jpeg', 'part-photos', p.id,
         coalesce(auth.uid(), p.created_by), now()
  FROM public.purchases p
  JOIN public.purchase_items i ON i.purchase_id = p.id AND i.machine_id IS NOT NULL
  JOIN public.machines m ON m.id = i.machine_id
  CROSS JOIN LATERAL unnest(p_paths) AS ph(path)
  WHERE p.id = p_purchase
    AND NOT coalesce(p.is_return, false)
    AND (p_machine IS NULL OR i.machine_id = p_machine)
    AND ph.path IS NOT NULL AND ph.path <> ''
  ON CONFLICT (machine_id, bucket, file_path) DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public._attach_purchase_photos(uuid, text[], uuid) FROM PUBLIC, anon, authenticated;

-- 매입 줄에 기계가 붙으면 그 매입 사진을 그 기계에 붙인다 (create_purchase가 줄을 넣을 때)
CREATE OR REPLACE FUNCTION public.purchase_items_machine_photos()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.machine_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.machine_id IS DISTINCT FROM OLD.machine_id) THEN
    PERFORM public._attach_purchase_photos(
      NEW.purchase_id,
      (SELECT photo_paths FROM public.purchases WHERE id = NEW.purchase_id),
      NEW.machine_id);
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS purchase_items_machine_photos ON public.purchase_items;
CREATE TRIGGER purchase_items_machine_photos
AFTER INSERT OR UPDATE OF machine_id ON public.purchase_items
FOR EACH ROW EXECUTE FUNCTION public.purchase_items_machine_photos();

-- 매입 사진을 더하거나 빼면: 새 사진만 기계에 붙이고(기계에서 일부러 지운 사진은 되살리지 않음), 뺀 사진은 기계에서도 뺀다
CREATE OR REPLACE FUNCTION public.purchases_machine_photos()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old text[] := coalesce(OLD.photo_paths, '{}');
  v_new text[] := coalesce(NEW.photo_paths, '{}');
BEGIN
  IF v_old IS NOT DISTINCT FROM v_new THEN RETURN NULL; END IF;
  DELETE FROM public.machine_photos
   WHERE purchase_id = NEW.id AND bucket = 'part-photos' AND NOT (file_path = ANY (v_new));
  PERFORM public._attach_purchase_photos(
    NEW.id,
    ARRAY(SELECT x FROM unnest(v_new) AS x WHERE NOT (x = ANY (v_old))));
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS purchases_machine_photos ON public.purchases;
CREATE TRIGGER purchases_machine_photos
AFTER UPDATE OF photo_paths ON public.purchases
FOR EACH ROW EXECUTE FUNCTION public.purchases_machine_photos();

-- 이미 등록된 매입: 사진을 그 매입의 기계에 채워 넣는다 (사진은 매입 등록 시각으로)
INSERT INTO public.machine_photos (machine_id, file_path, file_name, mime_type, bucket, purchase_id, uploaded_by, created_at)
SELECT DISTINCT i.machine_id, ph.path, regexp_replace(ph.path, '^.*/', ''), 'image/jpeg', 'part-photos', p.id, p.created_by, p.created_at
FROM public.purchases p
JOIN public.purchase_items i ON i.purchase_id = p.id AND i.machine_id IS NOT NULL
JOIN public.machines m ON m.id = i.machine_id
CROSS JOIN LATERAL unnest(p.photo_paths) AS ph(path)
WHERE NOT coalesce(p.is_return, false)
  AND ph.path IS NOT NULL AND ph.path <> ''
ON CONFLICT (machine_id, bucket, file_path) DO NOTHING;

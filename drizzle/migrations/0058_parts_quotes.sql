-- 견적서 관리의 부품 견적서: 보험 견적서처럼 도면에서 담는 부품·공임 견적을 고객용으로 따로 쓴다

ALTER TABLE public.quotes
  ADD COLUMN IF NOT EXISTS quote_type text NOT NULL DEFAULT 'machine',
  ADD COLUMN IF NOT EXISTS machine_model text,
  ADD COLUMN IF NOT EXISTS machine_id uuid REFERENCES public.machines(id) ON DELETE SET NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotes_quote_type_check') THEN
    ALTER TABLE public.quotes ADD CONSTRAINT quotes_quote_type_check CHECK (quote_type IN ('machine', 'parts'));
  END IF;
END $$;

-- 부품 견적 줄 (보험 견적 줄과 같은 모양). diagram_id 는 일부러 외래키를 두지 않는다:
-- 도면이 휴지통에 갔다 되살아나도 같은 id 라 표시가 그대로 이어진다.
CREATE TABLE IF NOT EXISTS public.quote_part_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  item_type text NOT NULL DEFAULT '부품' CHECK (item_type IN ('부품', '공임', '기타')),
  part_code text,
  part_name text NOT NULL DEFAULT '',
  quantity numeric NOT NULL DEFAULT 1,
  unit_price integer NOT NULL DEFAULT 0,
  diagram_id uuid,
  diagram_title text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS quote_part_items_quote_idx ON public.quote_part_items (quote_id, sort_order);
ALTER TABLE public.quote_part_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.quote_part_items FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quote_part_items TO authenticated;
GRANT ALL ON public.quote_part_items TO service_role;

-- 견적서를 볼 수 있는 사람만 그 줄을 본다 (quotes RLS를 그대로 따른다: 관리자·작성자·담당자)
DROP POLICY IF EXISTS "Quote readers see part lines" ON public.quote_part_items;
DROP POLICY IF EXISTS "Quote editors write part lines" ON public.quote_part_items;
CREATE POLICY "Quote readers see part lines" ON public.quote_part_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = quote_id));
CREATE POLICY "Quote editors write part lines" ON public.quote_part_items FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = quote_id))
  WITH CHECK (EXISTS (SELECT 1 FROM public.quotes q WHERE q.id = quote_id));

-- 저장은 한 번에: 견적서 머리 + 줄 전체를 바꾼다. 합계는 서버에서 줄로 다시 계산한다 (RLS 그대로, SECURITY INVOKER).
CREATE OR REPLACE FUNCTION public.save_parts_quote(p_quote jsonb, p_items jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  _id uuid := nullif(p_quote->>'id', '')::uuid;
  _sub numeric;
  _disc numeric := greatest(coalesce(nullif(p_quote->>'discount_total', '')::numeric, 0), 0);
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION '로그인이 필요해요'; END IF;
  IF jsonb_typeof(p_items) <> 'array' THEN RAISE EXCEPTION '견적 줄이 잘못됐어요'; END IF;
  IF jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION '부품이나 공임을 한 줄 이상 넣어 주세요'; END IF;
  IF coalesce(btrim(p_quote->>'customer_name'), '') = '' THEN RAISE EXCEPTION '고객 이름을 적어 주세요'; END IF;

  SELECT coalesce(sum(round(coalesce(nullif(e->>'quantity', '')::numeric, 1) * coalesce(nullif(e->>'unit_price', '')::numeric, 0))), 0)
    INTO _sub FROM jsonb_array_elements(p_items) e;
  IF _disc > _sub THEN RAISE EXCEPTION '할인이 견적 금액보다 커요'; END IF;

  IF _id IS NULL THEN
    INSERT INTO public.quotes (quote_type, quote_number, quote_date, company_id, customer_id, customer_name, customer_phone, customer_address,
                               machine_id, machine_model, memo, assignee, branch, subtotal, discount_total, trade_in_amount, total_amount, created_by)
    VALUES ('parts', p_quote->>'quote_number', coalesce(nullif(p_quote->>'quote_date', '')::date, current_date),
            nullif(p_quote->>'company_id', '')::uuid, nullif(p_quote->>'customer_id', '')::uuid,
            btrim(p_quote->>'customer_name'), nullif(btrim(p_quote->>'customer_phone'), ''), nullif(btrim(p_quote->>'customer_address'), ''),
            nullif(p_quote->>'machine_id', '')::uuid, nullif(btrim(p_quote->>'machine_model'), ''),
            nullif(p_quote->>'memo', ''), nullif(btrim(p_quote->>'assignee'), ''), nullif(p_quote->>'branch', ''),
            _sub, _disc, 0, _sub - _disc, auth.uid())
    RETURNING id INTO _id;
  ELSE
    UPDATE public.quotes SET
      quote_number = p_quote->>'quote_number',
      quote_date = coalesce(nullif(p_quote->>'quote_date', '')::date, quote_date),
      company_id = nullif(p_quote->>'company_id', '')::uuid,
      customer_id = nullif(p_quote->>'customer_id', '')::uuid,
      customer_name = btrim(p_quote->>'customer_name'),
      customer_phone = nullif(btrim(p_quote->>'customer_phone'), ''),
      customer_address = nullif(btrim(p_quote->>'customer_address'), ''),
      machine_id = nullif(p_quote->>'machine_id', '')::uuid,
      machine_model = nullif(btrim(p_quote->>'machine_model'), ''),
      memo = nullif(p_quote->>'memo', ''),
      assignee = nullif(btrim(p_quote->>'assignee'), ''),
      branch = nullif(p_quote->>'branch', ''),
      subtotal = _sub, discount_total = _disc, trade_in_amount = 0, total_amount = _sub - _disc
    WHERE id = _id AND quote_type = 'parts';
    IF NOT FOUND THEN RAISE EXCEPTION '부품 견적서를 찾지 못했거나 고칠 권한이 없어요'; END IF;
    DELETE FROM public.quote_part_items WHERE quote_id = _id;
  END IF;

  INSERT INTO public.quote_part_items (quote_id, sort_order, item_type, part_code, part_name, quantity, unit_price, diagram_id, diagram_title, notes)
  SELECT _id, (e.ord - 1)::integer,
         coalesce(nullif(e.item->>'item_type', ''), '부품'),
         nullif(upper(btrim(e.item->>'part_code')), ''),
         coalesce(e.item->>'part_name', ''),
         coalesce(nullif(e.item->>'quantity', '')::numeric, 1),
         round(coalesce(nullif(e.item->>'unit_price', '')::numeric, 0))::integer,
         nullif(e.item->>'diagram_id', '')::uuid,
         nullif(e.item->>'diagram_title', ''),
         nullif(e.item->>'notes', '')
    FROM jsonb_array_elements(p_items) WITH ORDINALITY AS e(item, ord);
  RETURN _id;
END $$;

REVOKE ALL ON FUNCTION public.save_parts_quote(jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_parts_quote(jsonb, jsonb) TO authenticated;

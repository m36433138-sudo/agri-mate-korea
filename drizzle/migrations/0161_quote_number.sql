-- 견적번호: 한국 날짜로 매기고, 그날 가장 큰 번호 다음을 준다.
-- (전에는 「그날 건수 + 1」이라 001을 지우면 이미 있는 002가 다시 나와 저장이 막혔고, 오전 9시 전에는 하루 전 날짜였다)
CREATE OR REPLACE FUNCTION public.next_quote_number()
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  prefix text := to_char((now() AT TIME ZONE 'Asia/Seoul')::date, 'YYMMDD');
  top int;
BEGIN
  SELECT coalesce(max(split_part(quote_number, '-', 2)::int), 0) + 1 INTO top
    FROM public.quotes WHERE quote_number ~ ('^' || prefix || '-[0-9]{1,6}$');
  RETURN prefix || '-' || CASE WHEN top < 1000 THEN lpad(top::text, 3, '0') ELSE top::text END;
END $$;

-- 개인정보 정리 안내 글: 기간을 바꾼 뒤에도 틀리지 않게 숫자를 뺀다 (처음 글 그대로일 때만)
UPDATE public.privacy_items p SET keep_note = v.new
FROM (VALUES
  ('location_old', '쓸 일이 끝나면 바로 지워요(위치정보법 23조). 90일은 우리가 정한 날이에요', '쓸 일이 끝나면 바로 지워요(위치정보법 23조). 처음 값은 우리가 정했어요'),
  ('location_attend', '쓸 일이 끝나면 바로 지워요(위치정보법 23조). 90일은 우리가 정한 날이에요', '쓸 일이 끝나면 바로 지워요(위치정보법 23조). 처음 값은 우리가 정했어요'),
  ('signed_drafts', '만들고 30일이 지난 것. 30일은 우리가 정한 날이에요', '만들고 정한 날이 지난 것. 처음 값은 우리가 정했어요'),
  ('ai_chats', '마지막으로 물은 날부터 1년. 1년은 우리가 정한 날이에요', '마지막으로 물은 날부터 세요. 처음 값은 우리가 정했어요'),
  ('help_questions', '1년은 우리가 정한 날이에요', '처음 값은 우리가 정했어요')
) v(key, old, new)
WHERE p.key = v.key AND p.keep_note = v.old;

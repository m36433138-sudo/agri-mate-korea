-- 흐린 배선도·회로도 쪽을 선명하게 다시 그린 그림. 스캔한 원래 그림(image_path)은 그대로 두고 화면에서 「원본」으로 바꿔 볼 수 있다.
-- 쪽의 가로세로 비율이 같아야 한다: 정비 자료의 표시 자리(service_notes.views)가 쪽의 % 로 적혀 있다.
ALTER TABLE public.knowledge_pages ADD COLUMN IF NOT EXISTS clean_path text
  CONSTRAINT knowledge_pages_clean_path_check CHECK (clean_path IS NULL OR (clean_path LIKE 'books/%' AND char_length(clean_path) <= 300 AND clean_path <> image_path));

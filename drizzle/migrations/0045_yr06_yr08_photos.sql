-- YR06·YR08 이앙기 실물 사진 30장 (2026-11, 명판 YR06 6조): 「부품 도면 → 기계 사진」에 YR06·YR08 버튼 모두로 보인다.
-- 사진 파일은 앱에 같이 들어 있다 (public/diagram-photos/yr06-yr08, 얼굴·번호판 흐림). image_path가 "/"로 시작하면 사이트 주소로 연다.
-- 부위가 분명한 사진에는 YR06·YR08 부품도면 해당 부의 첫 장으로 가는 파란 상자를 단다. 여러 번 실행해도 한 번만 들어간다.

WITH p(n, title, image_path) AS (VALUES
  (1, 'YR06 / YR08 묘탑재대 전체 (뒤쪽 위에서)', '/diagram-photos/yr06-yr08/photo-01.jpg'),
  (2, 'YR06 / YR08 식부부 아래 (시비 호스·정지 로터)', '/diagram-photos/yr06-yr08/photo-02.jpg'),
  (3, 'YR06 / YR08 뒷바퀴 앞 퓨즈박스·연료 필터', '/diagram-photos/yr06-yr08/photo-03.jpg'),
  (4, 'YR06 / YR08 형식표지판 (YR06 · 6조 · 2026년 11월)', '/diagram-photos/yr06-yr08/photo-04.jpg'),
  (5, 'YR06 / YR08 좌측면 전체', '/diagram-photos/yr06-yr08/photo-05.jpg'),
  (6, 'YR06 / YR08 정면 전체', '/diagram-photos/yr06-yr08/photo-06.jpg'),
  (7, 'YR06 / YR08 좌측 앞 (예비묘탑재대)', '/diagram-photos/yr06-yr08/photo-07.jpg'),
  (8, 'YR06 / YR08 운전석 모니터·조작 스위치', '/diagram-photos/yr06-yr08/photo-08.jpg'),
  (9, 'YR06 / YR08 모니터 위 버튼', '/diagram-photos/yr06-yr08/photo-09.jpg'),
  (10, 'YR06 / YR08 모니터 거치대·예비묘탑재대', '/diagram-photos/yr06-yr08/photo-10.jpg'),
  (11, 'YR06 / YR08 퓨즈박스 커버 (퓨즈 용량 표)', '/diagram-photos/yr06-yr08/photo-11.jpg'),
  (12, 'YR06 / YR08 차체 아래 오른쪽 (프레임·배선)', '/diagram-photos/yr06-yr08/photo-12.jpg'),
  (13, 'YR06 / YR08 뒷차축 케이스', '/diagram-photos/yr06-yr08/photo-13.jpg'),
  (14, 'YR06 / YR08 식부부 옆 (들어 올린 상태)', '/diagram-photos/yr06-yr08/photo-14.jpg'),
  (15, 'YR06 / YR08 식부 구동축 (자재이음·고무 부트)', '/diagram-photos/yr06-yr08/photo-15.jpg'),
  (16, 'YR06 / YR08 횡이송량 절환 요령 스티커', '/diagram-photos/yr06-yr08/photo-16.jpg'),
  (17, 'YR06 / YR08 횡이송 절환 레버 주변', '/diagram-photos/yr06-yr08/photo-17.jpg'),
  (18, 'YR06 / YR08 센터 플로트·정지 로터·시비 호스', '/diagram-photos/yr06-yr08/photo-18.jpg'),
  (19, 'YR06 / YR08 시비 작구 커버·정지 로터', '/diagram-photos/yr06-yr08/photo-19.jpg'),
  (20, 'YR06 / YR08 I/O 드라이버 (컨트롤 유닛)', '/diagram-photos/yr06-yr08/photo-20.jpg'),
  (21, 'YR06 / YR08 시비기 호퍼 — 개폐 방법 스티커', '/diagram-photos/yr06-yr08/photo-21.jpg'),
  (22, 'YR06 / YR08 시비기 호퍼 — 조량 방법 스티커', '/diagram-photos/yr06-yr08/photo-22.jpg'),
  (23, 'YR06 / YR08 시비기 호퍼 — 취급 요령 스티커', '/diagram-photos/yr06-yr08/photo-23.jpg'),
  (24, 'YR06 / YR08 시비 조량 다이얼·시비 운전 스위치', '/diagram-photos/yr06-yr08/photo-24.jpg'),
  (25, 'YR06 / YR08 앞쪽 좌측 전체', '/diagram-photos/yr06-yr08/photo-25.jpg'),
  (26, 'YR06 / YR08 앞 표시봉·발판', '/diagram-photos/yr06-yr08/photo-26.jpg'),
  (27, 'YR06 / YR08 식부부 위 (시비 호스·스프링)', '/diagram-photos/yr06-yr08/photo-27.jpg'),
  (28, 'YR06 / YR08 식부부 뒤쪽 아래 (시비 작구·플로트)', '/diagram-photos/yr06-yr08/photo-28.jpg'),
  (29, 'YR06 / YR08 묘탑재대 옆 (세운 상태)', '/diagram-photos/yr06-yr08/photo-29.jpg'),
  (30, 'YR06 / YR08 묘탑재대 위 (모판 레일)', '/diagram-photos/yr06-yr08/photo-30.jpg')
), ins AS (
  INSERT INTO public.diagrams (title, model_name, machine_type, notes, image_path, kind, sort_order, manufacturer)
  SELECT p.title, 'YR06 / YR08', '이앙기', '현장 사진 (2026-11, YR06 6조 · YR08도 같은 차체)', p.image_path, 'photo', p.n, '얀마'
  FROM p WHERE NOT EXISTS (SELECT 1 FROM public.diagrams d WHERE d.image_path = p.image_path)
  RETURNING id, image_path
), l(image_path, model, sec, x, y, w, h) AS (VALUES
  ('/diagram-photos/yr06-yr08/photo-01.jpg', 'YR06', '묘탑재대부', 35, 30.0, 50, 25.0),
  ('/diagram-photos/yr06-yr08/photo-01.jpg', 'YR08', '묘탑재대부', 35, 55.0, 50, 25.0),
  ('/diagram-photos/yr06-yr08/photo-02.jpg', 'YR06', '시비기부', 10, 15.0, 55, 15.0),
  ('/diagram-photos/yr06-yr08/photo-02.jpg', 'YR08', '시비기부', 10, 30.0, 55, 15.0),
  ('/diagram-photos/yr06-yr08/photo-04.jpg', 'YR06', '명판', 5, 15.0, 60, 15.0),
  ('/diagram-photos/yr06-yr08/photo-04.jpg', 'YR08', '명판', 5, 30.0, 60, 15.0),
  ('/diagram-photos/yr06-yr08/photo-07.jpg', 'YR06', '예비묘탑재대', 25, 5.0, 50, 20.0),
  ('/diagram-photos/yr06-yr08/photo-07.jpg', 'YR08', '예비묘탑재대', 25, 25.0, 50, 20.0),
  ('/diagram-photos/yr06-yr08/photo-10.jpg', 'YR06', '예비묘탑재대', 5, 30.0, 40, 20.0),
  ('/diagram-photos/yr06-yr08/photo-10.jpg', 'YR08', '예비묘탑재대', 5, 50.0, 40, 20.0),
  ('/diagram-photos/yr06-yr08/photo-12.jpg', 'YR06', '프레임부', 20, 10.0, 50, 15.0),
  ('/diagram-photos/yr06-yr08/photo-12.jpg', 'YR08', '프레임부', 20, 25.0, 50, 15.0),
  ('/diagram-photos/yr06-yr08/photo-13.jpg', 'YR06', '주행부', 40, 45.0, 50, 20.0),
  ('/diagram-photos/yr06-yr08/photo-13.jpg', 'YR08', '주행부', 40, 65.0, 50, 20.0),
  ('/diagram-photos/yr06-yr08/photo-14.jpg', 'YR06', '식부지지부', 25, 15.0, 40, 20.0),
  ('/diagram-photos/yr06-yr08/photo-14.jpg', 'YR08', '식부지지부', 25, 35.0, 40, 20.0),
  ('/diagram-photos/yr06-yr08/photo-15.jpg', 'YR06', '식부구동부', 5, 40.0, 60, 12.5),
  ('/diagram-photos/yr06-yr08/photo-15.jpg', 'YR08', '식부구동부', 5, 52.5, 60, 12.5),
  ('/diagram-photos/yr06-yr08/photo-16.jpg', 'YR06', '식부구동부', 10, 40.0, 50, 15.0),
  ('/diagram-photos/yr06-yr08/photo-16.jpg', 'YR08', '식부구동부', 10, 55.0, 50, 15.0),
  ('/diagram-photos/yr06-yr08/photo-17.jpg', 'YR06', '식부구동부', 25, 30.0, 50, 17.5),
  ('/diagram-photos/yr06-yr08/photo-17.jpg', 'YR08', '식부구동부', 25, 47.5, 50, 17.5),
  ('/diagram-photos/yr06-yr08/photo-18.jpg', 'YR06', '식부지지부', 5, 45.0, 60, 15.0),
  ('/diagram-photos/yr06-yr08/photo-18.jpg', 'YR08', '식부지지부', 5, 60.0, 60, 15.0),
  ('/diagram-photos/yr06-yr08/photo-19.jpg', 'YR06', '시비기부', 15, 15.0, 45, 22.5),
  ('/diagram-photos/yr06-yr08/photo-19.jpg', 'YR08', '시비기부', 15, 37.5, 45, 22.5),
  ('/diagram-photos/yr06-yr08/photo-21.jpg', 'YR06', '시비기부', 5, 10.0, 60, 20.0),
  ('/diagram-photos/yr06-yr08/photo-21.jpg', 'YR08', '시비기부', 5, 30.0, 60, 20.0),
  ('/diagram-photos/yr06-yr08/photo-22.jpg', 'YR06', '시비기부', 20, 15.0, 55, 20.0),
  ('/diagram-photos/yr06-yr08/photo-22.jpg', 'YR08', '시비기부', 20, 35.0, 55, 20.0),
  ('/diagram-photos/yr06-yr08/photo-23.jpg', 'YR06', '시비기부', 20, 15.0, 55, 20.0),
  ('/diagram-photos/yr06-yr08/photo-23.jpg', 'YR08', '시비기부', 20, 35.0, 55, 20.0),
  ('/diagram-photos/yr06-yr08/photo-24.jpg', 'YR06', '시비기부', 20, 40.0, 60, 20.0),
  ('/diagram-photos/yr06-yr08/photo-24.jpg', 'YR08', '시비기부', 20, 60.0, 60, 20.0),
  ('/diagram-photos/yr06-yr08/photo-26.jpg', 'YR06', '프레임부', 10, 10.0, 60, 20.0),
  ('/diagram-photos/yr06-yr08/photo-26.jpg', 'YR08', '프레임부', 10, 30.0, 60, 20.0),
  ('/diagram-photos/yr06-yr08/photo-27.jpg', 'YR06', '시비기부', 10, 10.0, 60, 20.0),
  ('/diagram-photos/yr06-yr08/photo-27.jpg', 'YR08', '시비기부', 10, 30.0, 60, 20.0),
  ('/diagram-photos/yr06-yr08/photo-28.jpg', 'YR06', '시비기부', 10, 30.0, 55, 20.0),
  ('/diagram-photos/yr06-yr08/photo-28.jpg', 'YR08', '시비기부', 10, 50.0, 55, 20.0),
  ('/diagram-photos/yr06-yr08/photo-29.jpg', 'YR06', '묘탑재대부', 55, 10.0, 40, 30.0),
  ('/diagram-photos/yr06-yr08/photo-29.jpg', 'YR08', '묘탑재대부', 55, 40.0, 40, 30.0),
  ('/diagram-photos/yr06-yr08/photo-30.jpg', 'YR06', '묘탑재대부', 15, 15.0, 60, 25.0),
  ('/diagram-photos/yr06-yr08/photo-30.jpg', 'YR08', '묘탑재대부', 15, 40.0, 60, 25.0)
), firsts AS (
  SELECT DISTINCT ON (model_name, sec) id, title, model_name, sec FROM (
    SELECT id, title, model_name, sort_order, CASE
      WHEN title ~ '묘탑재대부' AND title !~ '예비' THEN '묘탑재대부'
      WHEN title ~ '예비묘탑재대' THEN '예비묘탑재대'
      WHEN title ~ '명판' THEN '명판'
      WHEN title ~ '시비기부' THEN '시비기부'
      WHEN title ~ '프레임부' THEN '프레임부'
      WHEN title ~ '주행부' THEN '주행부'
      WHEN title ~ '식부구동부' THEN '식부구동부'
      WHEN title ~ '식부지지부' THEN '식부지지부'
    END AS sec
    FROM public.diagrams WHERE model_name IN ('YR06', 'YR08') AND kind = 'diagram' AND coalesce(notes, '') NOT LIKE '%엔진.pdf%'
  ) s WHERE sec IS NOT NULL ORDER BY model_name, sec, sort_order
)
INSERT INTO public.diagram_hotspots (diagram_id, part_code, part_name, x, y, w, h, target_diagram_id)
SELECT ins.id, '', f.title, l.x, l.y, l.w, l.h, f.id
FROM l JOIN ins ON ins.image_path = l.image_path JOIN firsts f ON f.model_name = l.model AND f.sec = l.sec;

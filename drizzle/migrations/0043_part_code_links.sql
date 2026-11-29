-- 품번 변경(설계 변경) 기록: 구품번 → 신품번. 도면에서 같은 그림의 「4 → 4-1」 쌍을 처음에 채우고, 직원이 더하거나 지운다.
-- YNK(얀마코리아 제작), -GM(우리 회사 사제)은 품번 끝으로 알 수 있어 따로 적지 않는다.
CREATE TABLE IF NOT EXISTS public.part_code_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  old_code text NOT NULL,
  new_code text NOT NULL,
  kind text NOT NULL DEFAULT '설계변경' CHECK (kind IN ('설계변경','대체')),
  source text NOT NULL DEFAULT '수동' CHECK (source IN ('도면','수동')),
  note text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (old_code <> new_code),
  UNIQUE (old_code, new_code)
);
CREATE INDEX IF NOT EXISTS part_code_links_new_idx ON public.part_code_links (new_code);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.part_code_links TO authenticated;
GRANT ALL ON public.part_code_links TO service_role;
ALTER TABLE public.part_code_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff part code links" ON public.part_code_links FOR ALL TO authenticated
  USING ((SELECT public.is_staff((SELECT auth.uid()))))
  WITH CHECK ((SELECT public.is_staff((SELECT auth.uid()))));

-- 도면에서 뽑기: 같은 도면의 그림 번호 n 의 품번 → n-1 의 품번. 양쪽 방향이 다 나오는 애매한 쌍은 뺀다.
WITH h AS (
  SELECT diagram_id, callout_no, upper(btrim(part_code)) AS code FROM public.diagram_hotspots
   WHERE callout_no IS NOT NULL AND btrim(part_code) <> '' AND target_diagram_id IS NULL
), p AS (
  SELECT DISTINCT a.code AS old_code, b.code AS new_code
    FROM h a JOIN h b ON a.diagram_id = b.diagram_id AND b.callout_no = a.callout_no || '-1' AND a.code <> b.code
)
INSERT INTO public.part_code_links (old_code, new_code, kind, source, created_by)
SELECT p.old_code, p.new_code, '설계변경', '도면', NULL FROM p
 WHERE NOT EXISTS (SELECT 1 FROM p q WHERE q.old_code = p.new_code AND q.new_code = p.old_code)
ON CONFLICT (old_code, new_code) DO NOTHING;

-- 처음 채운 도면 쌍은 변경 기록에 남기지 않고, 그 뒤 직원이 더하고 지우는 것만 남긴다
DROP TRIGGER IF EXISTS trg_audit ON public.part_code_links;
CREATE TRIGGER trg_audit AFTER INSERT OR UPDATE OR DELETE ON public.part_code_links FOR EACH ROW EXECUTE FUNCTION public.audit_row();

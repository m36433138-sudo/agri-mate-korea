-- 수리 템플릿: 어느 기종·모델에 맞는지, 어느 부위 작업인지 (예: 앞차축 시일 → 트랙터 · YT470·YT490 · 미션·차축)
ALTER TABLE public.repair_templates
  ADD COLUMN IF NOT EXISTS machine_types text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS models text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 지금 있는 템플릿은 설명에 적힌 기종·모델을 옮겨 둔다 (화면에서 고칠 수 있다)
UPDATE public.repair_templates SET machine_types = '{트랙터,콤바인}', category = '오일·필터'
 WHERE template_name = '엔진오일 및 필터 교체 (장흥)' AND machine_types = '{}';
UPDATE public.repair_templates SET machine_types = '{트랙터,콤바인}', category = '오일·필터',
       models = '{YH400,YH1150,YH470,YH570,YH5101,YH6115,YH7115,YT463,YT465,YT470,YT490,YT5101,YT5113}'
 WHERE template_name = '연료필터' AND machine_types = '{}';
UPDATE public.repair_templates SET machine_types = '{트랙터}', category = '오일·필터', models = '{YT490,YT5101,YT5113}'
 WHERE btrim(template_name) = 'YT490,5101,5113 엔진 및 필터 조합' AND machine_types = '{}';
UPDATE public.repair_templates SET machine_types = '{트랙터}', category = '오일·필터', models = '{YT470}'
 WHERE btrim(template_name) = 'YT470 엔진 , 유압 필터 조합' AND machine_types = '{}';

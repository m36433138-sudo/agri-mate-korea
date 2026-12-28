-- 문서함 + 서명 문서.
--  ① 문서함: 회사 계약·인허가·보험·직원 서류를 비공개 보관함(company-docs)에 두고, 끝나는 날을 알린다.
--  ② 서명 문서: 보관증·인수증·동의서·근로계약서·매매계약서를 한 틀로 쓰고, 서명한 뒤에는 아무도 못 고친다.
--  표를 바로 읽는 길은 없다. 직원 서류·비밀 서류가 섞여 있어서 모두 함수가 볼 수 있는 것만 골라 준다.
--  audit_row·trash_capture 를 달지 않는다 (직원 서류 제목이 변경 기록·휴지통에 남지 않게). 기록은 doc_log 에 남긴다.
--  저절로 지우는 것은 없다.

-- ───────────────────────── 문서 종류와 보관 기간
CREATE TABLE IF NOT EXISTS public.doc_kinds (
  key text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]{1,30}$'),
  category text NOT NULL CHECK (category IN ('계약','인허가','보험','직원','안전·환경','자동차·설비','세금','기타')),
  title text NOT NULL, hint text NOT NULL DEFAULT '',
  who text NOT NULL DEFAULT 'office' CHECK (who IN ('office','staff','pay')),   -- staff = 관리자와 본인, pay = 급여 보는 사람과 본인
  has_expiry boolean NOT NULL DEFAULT false,
  notify_days int NOT NULL DEFAULT 30 CHECK (notify_days BETWEEN 0 AND 180),
  keep_years int CHECK (keep_years BETWEEN 1 AND 30),
  keep_from text NOT NULL DEFAULT 'none' CHECK (keep_from IN ('issued','ended','resigned','filed','none')),
  keep_basis text NOT NULL DEFAULT '', source_url text, checked text NOT NULL DEFAULT '',   -- checked = 비어 있지 않으면 「누구 확인 전」
  first_fill boolean NOT NULL DEFAULT false,
  sort int NOT NULL DEFAULT 100, is_active boolean NOT NULL DEFAULT true
);
ALTER TABLE public.doc_kinds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.doc_kinds FROM PUBLIC, anon, authenticated;

INSERT INTO public.doc_kinds (key, category, title, hint, who, has_expiry, notify_days, keep_years, keep_from, keep_basis, source_url, checked, first_fill, sort) VALUES
 ('biz_reg','인허가','사업자등록증','회사마다 한 장씩','office',false,0,NULL,'none','쓰는 동안 계속','','보관 기간은 세무사 확인 전',true,10),
 ('after_service','인허가','농기계 사후관리업 증명','신고증이나 등록증','office',true,60,NULL,'none','쓰는 동안 계속','','보관 기간은 확인 전',true,20),
 ('permit','인허가','그 밖의 허가·신고증','','office',true,60,NULL,'none','쓰는 동안 계속','','보관 기간은 확인 전',false,30),
 ('dealer','계약','대리점 계약','제조사·총판과 맺은 계약서','office',true,90,10,'ended','영업에 관한 중요한 서류 10년(상법 33조)','https://casenote.kr/법령/상법/제33조','',true,40),
 ('rent','계약','땅·건물 빌린 계약','임대차 계약서','office',true,90,10,'ended','영업에 관한 중요한 서류 10년(상법 33조)','https://casenote.kr/법령/상법/제33조','',true,50),
 ('trust','계약','일을 맡긴 계약(개인정보·전산)','개인정보를 다루는 일을 맡긴 곳과 맺은 계약','office',true,30,10,'ended','영업에 관한 중요한 서류 10년(상법 33조)','https://casenote.kr/법령/상법/제33조','',true,60),
 ('contract','계약','그 밖의 계약서','','office',true,30,10,'ended','영업에 관한 중요한 서류 10년(상법 33조)','https://casenote.kr/법령/상법/제33조','',false,70),
 ('fire_ins','보험','화재보험','보험증권','office',true,30,10,'ended','영업에 관한 중요한 서류 10년(상법 33조)','https://casenote.kr/법령/상법/제33조','',true,80),
 ('liability_ins','보험','배상책임보험','보험증권','office',true,30,10,'ended','영업에 관한 중요한 서류 10년(상법 33조)','https://casenote.kr/법령/상법/제33조','',true,90),
 ('car_ins','보험','자동차보험','차마다 한 장','office',true,30,10,'ended','영업에 관한 중요한 서류 10년(상법 33조)','https://casenote.kr/법령/상법/제33조','',true,100),
 ('other_ins','보험','그 밖의 보험','','office',true,30,10,'ended','영업에 관한 중요한 서류 10년(상법 33조)','https://casenote.kr/법령/상법/제33조','',false,110),
 ('labor','직원','근로계약서(종이로 쓴 것)','급여가 적혀 있어 급여 담당과 본인만 볼 수 있어요','pay',true,30,3,'resigned','근로자명부와 계약서 3년(근로기준법 42조)','https://www.nepla.ai/law/근로기준법','',false,120),
 ('roster','직원','근로자명부에 붙는 서류','사직서처럼 채용·퇴사에 관한 서류','staff',false,0,3,'resigned','고용·해고·퇴직에 관한 서류 3년(근로기준법 시행령 22조)','https://www.nepla.ai/law/근로기준법-시행령','',false,130),
 ('license','직원','자격증·면허','운전면허, 지게차 조종 교육, 정비 자격','staff',true,60,3,'resigned','고용에 관한 서류 3년(근로기준법 시행령 22조)','https://www.nepla.ai/law/근로기준법-시행령','노무사 확인 전',false,140),
 ('staff_consent','직원','직원 동의서(종이로 받은 것)','개인정보·지문·위치 동의','staff',false,0,3,'resigned','퇴사 뒤 3년','','노무사 확인 전',false,150),
 ('staff_etc','직원','그 밖의 직원 서류','신분증·진단서·등본은 올리지 마세요','staff',false,0,3,'resigned','퇴사 뒤 3년','','노무사 확인 전',false,160),
 ('work_rules','안전·환경','취업규칙·신고필증','고칠 때마다 새로 올려요','office',false,0,3,'ended','끝난 뒤 3년','','노무사 확인 전',true,170),
 ('waste','안전·환경','폐기물 처리 맡긴 계약','폐유·배터리·필터를 가져가는 곳','office',true,30,10,'ended','영업에 관한 중요한 서류 10년(상법 33조)','https://casenote.kr/법령/상법/제33조','',true,180),
 ('safety','안전·환경','안전 점검·위험 확인 서류','','office',true,30,3,'issued','3년(산업안전보건법 164조)','https://casenote.kr/법령/산업안전보건법/제164조','서류마다 기간이 달라 안전보건공단 확인 전',false,190),
 ('forklift','자동차·설비','지게차·리프트 등록증·검사','','office',true,30,NULL,'none','쓰는 동안 계속','','보관 기간은 확인 전',true,200),
 ('car_reg','자동차·설비','자동차 등록증','','office',false,0,NULL,'none','쓰는 동안 계속','','보관 기간은 확인 전',false,210),
 ('tax','세금','세금 신고서·납부서·증빙','','office',false,0,5,'filed','신고기한부터 5년(국세기본법 85조의3). 다음 해 6월 30일부터 세요','https://casenote.kr/법령/국세기본법/제85조의3','',false,220),
 ('etc','기타','그 밖의 서류','','office',true,30,NULL,'none','','','보관 기간을 정하기 전',false,900)
ON CONFLICT (key) DO NOTHING;

-- ───────────────────────── 문서함
CREATE TABLE IF NOT EXISTS public.company_documents (
  id uuid PRIMARY KEY,                                      -- 화면이 만들어 보낸다: 같은 저장이 두 번 와도 한 장
  rev int NOT NULL DEFAULT 1,
  kind text NOT NULL REFERENCES public.doc_kinds(key),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 80),
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL,
  branch text CHECK (branch IS NULL OR branch IN ('장흥','강진')),
  party text CHECK (party IS NULL OR length(party) <= 60),
  issued_on date, valid_until date, no_expiry boolean NOT NULL DEFAULT false,
  notify_days int NOT NULL DEFAULT 30 CHECK (notify_days BETWEEN 0 AND 180),
  notify uuid[],                                            -- 비면 볼 수 있는 사람 모두
  note text CHECK (note IS NULL OR length(note) <= 500),
  secret boolean NOT NULL DEFAULT false, pay boolean NOT NULL DEFAULT false,
  employee_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT,
  vehicle_id uuid REFERENCES public.assets_vehicles(id) ON DELETE SET NULL,
  legal_hold boolean NOT NULL DEFAULT false, hold_reason text,
  closed_on date, close_reason text,
  replaces uuid REFERENCES public.company_documents(id) ON DELETE SET NULL,
  created_by uuid, created_by_name text, created_at timestamptz NOT NULL DEFAULT now(),
  updated_by_name text, updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT (no_expiry AND valid_until IS NOT NULL)),
  CHECK (NOT legal_hold OR coalesce(length(btrim(hold_reason)), 0) >= 2)
);
CREATE UNIQUE INDEX IF NOT EXISTS company_documents_one_next ON public.company_documents (replaces) WHERE replaces IS NOT NULL;
CREATE INDEX IF NOT EXISTS company_documents_employee ON public.company_documents (employee_id) WHERE employee_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS company_documents_due ON public.company_documents (valid_until) WHERE closed_on IS NULL;

CREATE TABLE IF NOT EXISTS public.doc_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type text NOT NULL CHECK (owner_type IN ('doc','signed','safety')),
  owner_id uuid NOT NULL,
  path text NOT NULL UNIQUE, name text NOT NULL DEFAULT '', mime text, size bigint,
  sort int NOT NULL DEFAULT 0, added_by_name text, added_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS doc_files_owner ON public.doc_files (owner_type, owner_id);

CREATE TABLE IF NOT EXISTS public.doc_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  owner_type text NOT NULL, owner_id uuid, title text NOT NULL DEFAULT '',
  action text NOT NULL, detail text, actor uuid, actor_name text, at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS doc_log_owner ON public.doc_log (owner_id, id DESC);
ALTER TABLE public.company_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doc_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doc_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_documents, public.doc_files, public.doc_log FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public._doc_is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT auth.uid() IS NOT NULL AND public.has_role(auth.uid(), 'admin'::public.app_role) $$;
CREATE OR REPLACE FUNCTION public._can_manage_documents() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public._doc_is_admin() OR (public.is_staff(auth.uid()) AND public.has_permission(auth.uid(), 'manage_documents')) $$;
CREATE OR REPLACE FUNCTION public._can_view_documents() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT public._can_manage_documents() OR (public.is_staff(auth.uid()) AND public.has_permission(auth.uid(), 'view_documents')) $$;
CREATE OR REPLACE FUNCTION public._is_my_employee(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_id IS NOT NULL AND public.is_staff(auth.uid()) AND EXISTS (SELECT 1 FROM public.employees e WHERE e.id = p_id AND e.user_id = auth.uid() AND e.is_active) $$;

-- 이 사람에게 이 문서가 무엇인가: manage / view / self / null
CREATE OR REPLACE FUNCTION public._doc_level(d public.company_documents) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN d.pay THEN CASE WHEN public._can_view_payroll() THEN 'manage' WHEN public._is_my_employee(d.employee_id) THEN 'self' END
    WHEN d.employee_id IS NOT NULL THEN CASE WHEN public._doc_is_admin() THEN 'manage' WHEN public._is_my_employee(d.employee_id) THEN 'self' END
    WHEN d.secret THEN CASE WHEN public._doc_is_admin() THEN 'manage' END
    WHEN public._can_manage_documents() THEN 'manage'
    WHEN public._can_view_documents() THEN 'view' END
$$;

CREATE OR REPLACE FUNCTION public._keep_until(p_from text, p_years int, p_issued date, p_ended date, p_resigned date) RETURNS date
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN p_years IS NULL THEN NULL ELSE (CASE p_from WHEN 'issued' THEN p_issued WHEN 'ended' THEN p_ended WHEN 'resigned' THEN p_resigned
    WHEN 'filed' THEN make_date(extract(year FROM p_issued)::int + 1, 6, 30) END + make_interval(years => p_years))::date END
$$;
CREATE OR REPLACE FUNCTION public._doc_keep_until(d public.company_documents) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public._keep_until(k.keep_from, k.keep_years, coalesce(d.issued_on, d.created_at::date), d.closed_on, (SELECT e.resigned_at::date FROM public.employees e WHERE e.id = d.employee_id AND NOT e.is_active))
    FROM public.doc_kinds k WHERE k.key = d.kind
$$;
-- 지울 수 없는 까닭 (지울 수 있으면 null). 방금 잘못 올린 것은 하루 안에 거둘 수 있다
CREATE OR REPLACE FUNCTION public._doc_keep_reason(d public.company_documents) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _k public.doc_kinds; _until date := public._doc_keep_until(d); _t date := (now() AT TIME ZONE 'Asia/Seoul')::date;
BEGIN
  SELECT * INTO _k FROM public.doc_kinds WHERE key = d.kind;
  IF d.legal_hold THEN RETURN '다툼이 있어 지우지 않기로 한 서류예요 (' || coalesce(d.hold_reason, '') || ')'; END IF;
  IF _k.keep_years IS NULL THEN RETURN CASE WHEN d.closed_on IS NULL THEN '아직 쓰는 서류예요. 먼저 「끝난 서류로」 넘겨 주세요' END; END IF;
  IF _until IS NULL THEN RETURN CASE _k.keep_from WHEN 'resigned' THEN '아직 다니는 직원의 서류예요' ELSE '아직 끝나지 않은 서류예요' END; END IF;
  IF _until > _t THEN RETURN to_char(_until, 'YYYY"년" FMMM"월" FMDD"일"') || '까지 보관해요 (' || _k.keep_basis || ')'; END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public._doc_log_add(p_type text, p_id uuid, p_title text, p_action text, p_detail text DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.doc_log (owner_type, owner_id, title, action, detail, actor, actor_name)
  VALUES (p_type, p_id, left(coalesce(p_title, ''), 80), p_action, left(p_detail, 300), auth.uid(), public._actor_name(auth.uid()))
$$;
CREATE OR REPLACE FUNCTION public._doc_no_resident(VARIADIC p text[]) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY p LOOP
    IF public._tax_has_resident(t) THEN RAISE EXCEPTION '주민등록번호처럼 보이는 숫자가 있어요. 생년월일만 적어 주세요' USING HINT = 'doc_resident'; END IF;
  END LOOP;
END $$;

-- 파일 한 묶음을 문서에 붙인다. 보관함에 실제로 올라간 것만 받는다
CREATE OR REPLACE FUNCTION public._doc_attach(p_type text, p_id uuid, p_files jsonb) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE f jsonb; _n int := 0; _base int; _lead text := left(p_type, 1);
BEGIN
  IF jsonb_typeof(coalesce(p_files, '[]'::jsonb)) <> 'array' THEN RAISE EXCEPTION '파일 목록이 이상해요'; END IF;
  IF p_type = 'safety' THEN _lead := 't'; END IF;
  SELECT coalesce(max(sort), 0) INTO _base FROM public.doc_files WHERE owner_type = p_type AND owner_id = p_id;
  FOR f IN SELECT * FROM jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) LOOP
    IF coalesce(f->>'path', '') !~ ('^' || _lead || '/' || p_id::text || '/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$') THEN RAISE EXCEPTION '파일 자리가 맞지 않아요'; END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'company-docs' AND o.name = f->>'path') THEN RAISE EXCEPTION '파일이 다 올라가지 않았어요. 다시 올려 주세요'; END IF;
    INSERT INTO public.doc_files (owner_type, owner_id, path, name, mime, size, sort, added_by_name)
    VALUES (p_type, p_id, f->>'path', left(coalesce(public._tax_mask(f->>'name'), ''), 120), left(f->>'mime', 60), nullif(f->>'size', '')::bigint, _base + _n + 1, public._actor_name(auth.uid()))
    ON CONFLICT (path) DO NOTHING;
    _n := _n + 1;
  END LOOP;
  IF (SELECT count(*) FROM public.doc_files WHERE owner_type = p_type AND owner_id = p_id) > 40 THEN RAISE EXCEPTION '한 문서에는 40장까지 넣을 수 있어요'; END IF;
  RETURN _n;
END $$;

CREATE OR REPLACE FUNCTION public.save_company_document(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  _id uuid := (p->>'id')::uuid; _k public.doc_kinds; _old public.company_documents; _new public.company_documents; _prev public.company_documents;
  _emp uuid := nullif(p->>'employee_id', '')::uuid; _t date := (now() AT TIME ZONE 'Asia/Seoul')::date; _changed text[] := '{}'; _notify uuid[]; _drop text[] := '{}';
BEGIN
  IF NOT (public._can_manage_documents() OR public._can_view_payroll()) THEN RAISE EXCEPTION '서류를 넣을 권한이 없어요'; END IF;
  IF _id IS NULL THEN RAISE EXCEPTION '문서 번호가 없어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('company_doc|' || _id::text));
  SELECT * INTO _old FROM public.company_documents WHERE id = _id FOR UPDATE;
  SELECT * INTO _k FROM public.doc_kinds WHERE key = p->>'kind' AND is_active;
  IF _k.key IS NULL THEN RAISE EXCEPTION '어떤 서류인지 골라 주세요'; END IF;
  -- 같은 새 서류를 두 번 저장하면 처음 것을 돌려준다
  IF _old.id IS NOT NULL AND p->>'rev' IS NULL THEN
    IF public._doc_level(_old) IS DISTINCT FROM 'manage' THEN RAISE EXCEPTION '이 서류를 고칠 수 없어요'; END IF;
    RETURN jsonb_build_object('id', _id, 'rev', _old.rev, 'already', true);
  END IF;
  IF _old.id IS NULL AND p->>'rev' IS NOT NULL THEN RAISE EXCEPTION '지워진 서류예요'; END IF;
  IF _k.who = 'pay' AND NOT public._can_view_payroll() THEN RAISE EXCEPTION '급여가 적힌 서류는 급여를 볼 수 있는 사람만 넣을 수 있어요'; END IF;
  IF _k.who = 'staff' AND NOT public._doc_is_admin() THEN RAISE EXCEPTION '직원 서류는 관리자만 넣을 수 있어요'; END IF;
  IF _k.who IN ('staff','pay') AND _emp IS NULL THEN RAISE EXCEPTION '누구 서류인지 골라 주세요'; END IF;
  IF _k.who = 'office' THEN _emp := NULL; IF NOT public._can_manage_documents() THEN RAISE EXCEPTION '서류를 넣을 권한이 없어요'; END IF; END IF;
  IF coalesce((p->>'secret')::boolean, false) AND NOT public._doc_is_admin() THEN RAISE EXCEPTION '「관리자만 보기」는 관리자만 켤 수 있어요'; END IF;
  IF _old.id IS NOT NULL THEN
    IF public._doc_level(_old) IS DISTINCT FROM 'manage' THEN RAISE EXCEPTION '이 서류를 고칠 수 없어요'; END IF;
    IF _old.rev IS DISTINCT FROM (p->>'rev')::int THEN RAISE EXCEPTION '그사이 다른 사람이 고쳤어요. 다시 열어 주세요' USING HINT = 'doc_changed'; END IF;
    -- 다른 사람 서류로 바뀌면 열람 범위가 달라진다
    IF _old.employee_id IS DISTINCT FROM _emp THEN RAISE EXCEPTION '누구 서류인지는 바꿀 수 없어요. 잘못 올렸으면 거두고 새로 올려 주세요'; END IF;
    IF _old.pay AND _k.who <> 'pay' THEN RAISE EXCEPTION '급여가 적힌 서류는 다른 종류로 바꿀 수 없어요'; END IF;
  END IF;
  PERFORM public._doc_no_resident(p->>'title', p->>'party', p->>'note', p->>'hold_reason');
  IF nullif(btrim(coalesce(p->>'title', '')), '') IS NULL THEN RAISE EXCEPTION '제목을 적어 주세요'; END IF;
  IF nullif(p->>'valid_until', '')::date < nullif(p->>'issued_on', '')::date THEN RAISE EXCEPTION '끝나는 날이 시작한 날보다 빨라요'; END IF;
  -- 알림 받을 사람은 이 서류를 볼 수 있는 사람만
  SELECT array_agg(DISTINCT x::uuid) INTO _notify FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p->'notify') = 'array' THEN p->'notify' ELSE '[]'::jsonb END) x
   WHERE public._due_ok(x::uuid, CASE WHEN _k.who = 'office' AND NOT coalesce((p->>'secret')::boolean, false) THEN 'view_documents' ELSE 'admin' END) OR public._due_ok(x::uuid, CASE WHEN _k.who = 'office' AND NOT coalesce((p->>'secret')::boolean, false) THEN 'manage_documents' ELSE 'admin' END);

  _new := _old;
  _new.id := _id; _new.kind := _k.key; _new.title := btrim(p->>'title'); _new.company_id := nullif(p->>'company_id', '')::uuid; _new.branch := nullif(p->>'branch', '');
  _new.party := nullif(btrim(coalesce(p->>'party', '')), ''); _new.issued_on := nullif(p->>'issued_on', '')::date; _new.valid_until := nullif(p->>'valid_until', '')::date;
  _new.no_expiry := coalesce((p->>'no_expiry')::boolean, false) AND _new.valid_until IS NULL; _new.notify_days := coalesce((p->>'notify_days')::int, _k.notify_days); _new.notify := _notify;
  _new.note := nullif(btrim(coalesce(p->>'note', '')), ''); _new.secret := coalesce((p->>'secret')::boolean, false); _new.pay := _k.who = 'pay'; _new.employee_id := _emp;
  _new.vehicle_id := nullif(p->>'vehicle_id', '')::uuid; _new.legal_hold := coalesce((p->>'legal_hold')::boolean, false); _new.hold_reason := CASE WHEN _new.legal_hold THEN nullif(btrim(coalesce(p->>'hold_reason', '')), '') END;
  _new.updated_at := now(); _new.updated_by_name := public._actor_name(auth.uid());
  IF _old.legal_hold AND NOT _new.legal_hold AND NOT public._doc_is_admin() THEN RAISE EXCEPTION '「지우지 않기」는 관리자만 풀 수 있어요'; END IF;

  IF _old.id IS NULL THEN
    _new.rev := 1; _new.created_at := now(); _new.created_by := auth.uid(); _new.created_by_name := public._actor_name(auth.uid()); _new.closed_on := NULL; _new.replaces := nullif(p->>'replaces', '')::uuid;
    IF _new.replaces IS NOT NULL THEN
      SELECT * INTO _prev FROM public.company_documents WHERE id = _new.replaces FOR UPDATE;
      IF _prev.id IS NULL OR public._doc_level(_prev) IS DISTINCT FROM 'manage' THEN RAISE EXCEPTION '이어 붙일 지난 서류를 찾지 못했어요'; END IF;
      IF _prev.employee_id IS DISTINCT FROM _emp THEN RAISE EXCEPTION '다른 사람의 서류에는 이어 붙일 수 없어요'; END IF;
      IF EXISTS (SELECT 1 FROM public.company_documents x WHERE x.replaces = _prev.id) THEN RAISE EXCEPTION '이미 새 서류로 바뀐 서류예요. 목록에서 최근 것을 골라 주세요'; END IF;
    END IF;
    IF coalesce(jsonb_array_length(p->'files'), 0) = 0 THEN RAISE EXCEPTION '사진이나 PDF를 한 장은 넣어 주세요'; END IF;
    INSERT INTO public.company_documents SELECT _new.*;
    IF _prev.id IS NOT NULL THEN
      UPDATE public.company_documents SET closed_on = coalesce(closed_on, least(coalesce(_prev.valid_until, _t), _t)), close_reason = coalesce(close_reason, '새 서류로 바뀜'), rev = rev + 1, updated_at = now() WHERE id = _prev.id;
      PERFORM public._doc_log_add('doc', _prev.id, _prev.title, '새 서류로 바뀜');
    END IF;
    PERFORM public._doc_log_add('doc', _id, _new.title, '넣음');
  ELSE
    _new.rev := _old.rev + 1;
    SELECT array_agg(l) INTO _changed FROM (VALUES ('종류', _old.kind IS DISTINCT FROM _new.kind), ('제목', _old.title IS DISTINCT FROM _new.title), ('회사', _old.company_id IS DISTINCT FROM _new.company_id), ('지점', _old.branch IS DISTINCT FROM _new.branch),
      ('상대', _old.party IS DISTINCT FROM _new.party), ('시작한 날', _old.issued_on IS DISTINCT FROM _new.issued_on), ('끝나는 날', (_old.valid_until, _old.no_expiry) IS DISTINCT FROM (_new.valid_until, _new.no_expiry)),
      ('알림', (_old.notify_days, _old.notify) IS DISTINCT FROM (_new.notify_days, _new.notify)), ('메모', _old.note IS DISTINCT FROM _new.note), ('관리자만 보기', _old.secret IS DISTINCT FROM _new.secret), ('차', _old.vehicle_id IS DISTINCT FROM _new.vehicle_id), ('지우지 않기', _old.legal_hold IS DISTINCT FROM _new.legal_hold)) v(l, y) WHERE y;
    UPDATE public.company_documents SET rev = _new.rev, kind = _new.kind, title = _new.title, company_id = _new.company_id, branch = _new.branch, party = _new.party, issued_on = _new.issued_on, valid_until = _new.valid_until, no_expiry = _new.no_expiry,
      notify_days = _new.notify_days, notify = _new.notify, note = _new.note, secret = _new.secret, pay = _new.pay, vehicle_id = _new.vehicle_id, legal_hold = _new.legal_hold, hold_reason = _new.hold_reason, updated_at = now(), updated_by_name = _new.updated_by_name WHERE id = _id;
    -- 잘못 넣은 장은 하루 안에만 뺄 수 있다
    IF jsonb_typeof(p->'drop_files') = 'array' AND jsonb_array_length(p->'drop_files') > 0 THEN
      IF EXISTS (SELECT 1 FROM public.doc_files f WHERE f.owner_type = 'doc' AND f.owner_id = _id AND f.id::text IN (SELECT jsonb_array_elements_text(p->'drop_files')) AND f.added_at < now() - interval '1 day') THEN
        RAISE EXCEPTION '넣은 지 하루가 지난 장은 뺄 수 없어요. 바뀐 서류는 「새 서류로 바꾸기」로 올려 주세요'; END IF;
      WITH d AS (DELETE FROM public.doc_files f WHERE f.owner_type = 'doc' AND f.owner_id = _id AND f.id::text IN (SELECT jsonb_array_elements_text(p->'drop_files')) RETURNING f.path) SELECT coalesce(array_agg(path), '{}') INTO _drop FROM d;
      IF cardinality(_drop) > 0 THEN _changed := coalesce(_changed, '{}') || ('파일 ' || cardinality(_drop) || '장 뺌')::text; END IF;
    END IF;
  END IF;
  IF public._doc_attach('doc', _id, p->'files') > 0 AND _old.id IS NOT NULL THEN _changed := coalesce(_changed, '{}') || '파일 넣음'::text; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.doc_files WHERE owner_type = 'doc' AND owner_id = _id) THEN RAISE EXCEPTION '사진이나 PDF를 한 장은 남겨 주세요'; END IF;
  IF _old.id IS NOT NULL AND coalesce(cardinality(_changed), 0) > 0 THEN PERFORM public._doc_log_add('doc', _id, _new.title, '고침', array_to_string(_changed, ', ')); END IF;
  RETURN jsonb_build_object('id', _id, 'rev', _new.rev, 'paths', to_jsonb(_drop));
END $$;

CREATE OR REPLACE FUNCTION public.close_company_document(p_id uuid, p_on date, p_reason text, p_reopen boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d public.company_documents;
BEGIN
  SELECT * INTO _d FROM public.company_documents WHERE id = p_id FOR UPDATE;
  IF _d.id IS NULL OR public._doc_level(_d) IS DISTINCT FROM 'manage' THEN RAISE EXCEPTION '이 서류를 고칠 수 없어요'; END IF;
  IF p_reopen THEN
    IF _d.closed_on IS NULL THEN RETURN jsonb_build_object('id', p_id, 'already', true); END IF;
    IF EXISTS (SELECT 1 FROM public.company_documents x WHERE x.replaces = p_id) THEN RAISE EXCEPTION '새 서류로 바뀐 것이라 다시 열 수 없어요'; END IF;
    UPDATE public.company_documents SET closed_on = NULL, close_reason = NULL, rev = rev + 1, updated_at = now() WHERE id = p_id;
    PERFORM public._doc_log_add('doc', p_id, _d.title, '다시 씀');
  ELSE
    IF _d.closed_on IS NOT NULL THEN RETURN jsonb_build_object('id', p_id, 'already', true); END IF;
    IF coalesce(length(btrim(p_reason)), 0) < 2 THEN RAISE EXCEPTION '왜 끝났는지 적어 주세요'; END IF;
    PERFORM public._doc_no_resident(p_reason);
    IF p_on IS NULL OR p_on > (now() AT TIME ZONE 'Asia/Seoul')::date THEN RAISE EXCEPTION '끝난 날은 오늘까지만 적을 수 있어요'; END IF;
    UPDATE public.company_documents SET closed_on = p_on, close_reason = left(btrim(p_reason), 200), rev = rev + 1, updated_at = now() WHERE id = p_id;
    PERFORM public._doc_log_add('doc', p_id, _d.title, '끝난 서류로', p_reason);
  END IF;
  RETURN jsonb_build_object('id', p_id);
END $$;

-- 줄을 지우고 남은 파일 자리를 돌려준다. 파일은 화면이 보관함에서 지운다 (SQL 로는 못 지운다)
CREATE OR REPLACE FUNCTION public._doc_destroy(p_id uuid, p_reason text) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d public.company_documents; _paths text[];
BEGIN
  SELECT * INTO _d FROM public.company_documents WHERE id = p_id FOR UPDATE;
  WITH f AS (DELETE FROM public.doc_files WHERE owner_type = 'doc' AND owner_id = p_id RETURNING path) SELECT coalesce(array_agg(path), '{}') INTO _paths FROM f;
  DELETE FROM public.company_documents WHERE id = p_id;
  PERFORM public._doc_log_add('doc', p_id, CASE WHEN _d.employee_id IS NULL THEN _d.title ELSE '직원 서류' END, '지움', p_reason);
  RETURN _paths;
END $$;
CREATE OR REPLACE FUNCTION public.delete_company_document(p_id uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d public.company_documents; _why text; _fresh boolean;
BEGIN
  SELECT * INTO _d FROM public.company_documents WHERE id = p_id FOR UPDATE;
  IF _d.id IS NULL THEN RETURN jsonb_build_object('already', true, 'paths', '[]'::jsonb); END IF;
  IF public._doc_level(_d) IS DISTINCT FROM 'manage' THEN RAISE EXCEPTION '이 서류를 지울 수 없어요'; END IF;
  _fresh := _d.created_at > now() - interval '1 day' AND _d.created_by = auth.uid();
  IF NOT _fresh AND NOT public._doc_is_admin() THEN RAISE EXCEPTION '서류는 관리자만 지울 수 있어요'; END IF;
  _why := public._doc_keep_reason(_d);
  IF _why IS NOT NULL AND (NOT _fresh OR _d.legal_hold) THEN RAISE EXCEPTION '아직 지울 수 없어요. %', _why USING HINT = 'doc_keep'; END IF;
  IF EXISTS (SELECT 1 FROM public.company_documents x WHERE x.replaces = p_id) AND _fresh THEN RAISE EXCEPTION '이 서류 다음에 올린 서류가 있어요'; END IF;
  IF coalesce(length(btrim(p_reason)), 0) < 2 THEN RAISE EXCEPTION '왜 지우는지 적어 주세요'; END IF;
  PERFORM public._doc_no_resident(p_reason);
  -- 방금 올린 새 서류를 거두면 지난 서류가 다시 쓰는 서류가 된다
  IF _fresh AND _d.replaces IS NOT NULL THEN UPDATE public.company_documents SET closed_on = NULL, close_reason = NULL, rev = rev + 1 WHERE id = _d.replaces AND close_reason = '새 서류로 바뀜'; END IF;
  RETURN jsonb_build_object('id', p_id, 'paths', to_jsonb(public._doc_destroy(p_id, p_reason)));
END $$;

CREATE OR REPLACE FUNCTION public._doc_json(d public.company_documents, p_level text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT to_jsonb(d) - 'created_by' || jsonb_build_object('category', k.category, 'kind_title', k.title, 'has_expiry', k.has_expiry, 'keep_until', public._doc_keep_until(d), 'keep_reason', public._doc_keep_reason(d), 'keep_basis', k.keep_basis, 'keep_checked', k.checked,
    'level', p_level, 'employee_name', (SELECT e.name FROM public.employees e WHERE e.id = d.employee_id), 'vehicle_name', (SELECT v.name FROM public.assets_vehicles v WHERE v.id = d.vehicle_id),
    'next_id', (SELECT x.id FROM public.company_documents x WHERE x.replaces = d.id), 'file_count', (SELECT count(*) FROM public.doc_files f WHERE f.owner_type = 'doc' AND f.owner_id = d.id),
    'mine_fresh', d.created_by = auth.uid() AND d.created_at > now() - interval '1 day')
    FROM public.doc_kinds k WHERE k.key = d.kind
$$;
CREATE OR REPLACE FUNCTION public.documents_home() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _admin boolean := public._doc_is_admin(); _pay boolean := public._can_view_payroll();
BEGIN
  IF NOT (public._can_view_documents() OR _pay) THEN RAISE EXCEPTION '문서함을 볼 권한이 없어요'; END IF;
  RETURN jsonb_build_object('today', (now() AT TIME ZONE 'Asia/Seoul')::date, 'admin', _admin, 'pay', _pay, 'can_manage', public._can_manage_documents(),
    'kinds', (SELECT jsonb_agg(to_jsonb(k) ORDER BY k.sort) FROM public.doc_kinds k WHERE k.is_active AND (k.who = 'office' OR (k.who = 'staff' AND _admin) OR (k.who = 'pay' AND _pay))),
    'rows', (SELECT coalesce(jsonb_agg(public._doc_json(d, l.lv) ORDER BY d.closed_on NULLS FIRST, d.valid_until NULLS LAST, d.title), '[]'::jsonb)
               FROM public.company_documents d CROSS JOIN LATERAL (SELECT public._doc_level(d) AS lv) l WHERE l.lv IN ('manage','view')),
    'people', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', u.user_id, 'name', coalesce(public._actor_name(u.user_id), '이름 없음'), 'admin', u.adm) ORDER BY public._actor_name(u.user_id)), '[]'::jsonb)
                 FROM (SELECT r.user_id, bool_or(r.role = 'admin'::public.app_role) AS adm FROM public.user_roles r WHERE r.role IN ('admin'::public.app_role, 'employee'::public.app_role) GROUP BY 1) u
                WHERE public.is_staff(u.user_id) AND (u.adm OR public.has_permission(u.user_id, 'view_documents') OR public.has_permission(u.user_id, 'manage_documents'))),
    'employees', CASE WHEN _admin OR _pay THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'active', e.is_active, 'branch', e.branch) ORDER BY e.is_active DESC, e.name), '[]'::jsonb) FROM public.employees e) ELSE '[]'::jsonb END,
    'vehicles', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name) ORDER BY v.name), '[]'::jsonb) FROM public.assets_vehicles v WHERE v.status = '사용중'));
END $$;

-- 한 장을 연다: 파일 자리를 돌려주고, 직원 서류·관리자만 보는 서류는 누가 열었는지 남긴다
CREATE OR REPLACE FUNCTION public.open_company_document(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d public.company_documents; _lv text;
BEGIN
  SELECT * INTO _d FROM public.company_documents WHERE id = p_id;
  _lv := public._doc_level(_d);
  IF _d.id IS NULL OR _lv IS NULL THEN RAISE EXCEPTION '볼 수 없는 서류예요'; END IF;
  IF (_d.secret OR _d.employee_id IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM public.doc_log l WHERE l.owner_id = p_id AND l.actor = auth.uid() AND l.action = '열어 봄' AND l.at > now() - interval '10 minutes') THEN
    PERFORM public._doc_log_add('doc', p_id, _d.title, '열어 봄'); END IF;
  RETURN jsonb_build_object('doc', public._doc_json(_d, _lv),
    'files', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'path', f.path, 'name', f.name, 'mime', f.mime, 'size', f.size, 'fresh', f.added_at > now() - interval '1 day') ORDER BY f.sort), '[]'::jsonb) FROM public.doc_files f WHERE f.owner_type = 'doc' AND f.owner_id = p_id),
    'log', CASE WHEN _lv = 'manage' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('action', l.action, 'detail', l.detail, 'by', l.actor_name, 'at', l.at) ORDER BY l.id DESC), '[]'::jsonb) FROM (SELECT * FROM public.doc_log WHERE owner_type = 'doc' AND owner_id = p_id ORDER BY id DESC LIMIT 50) l) ELSE '[]'::jsonb END);
END $$;

-- ───────────────────────── 서명 문서 틀
CREATE TABLE IF NOT EXISTS public.doc_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,30}$'), version int NOT NULL,
  title text NOT NULL, hint text NOT NULL DEFAULT '',
  who text NOT NULL CHECK (who IN ('customer','sale','staff')),   -- customer = 직원 누구나 받는다, sale = 기계를 파는 사람, staff = 관리자가 만들고 본인이 서명
  body text NOT NULL, fields jsonb NOT NULL DEFAULT '[]',
  paper_only boolean NOT NULL DEFAULT false,
  law text NOT NULL DEFAULT '', source_url text, reviewer text NOT NULL DEFAULT '변호사',
  reviewed_by text, reviewed_on date,
  keep_years int, keep_from text NOT NULL DEFAULT 'none', keep_basis text NOT NULL DEFAULT '',
  sort int NOT NULL DEFAULT 100, is_active boolean NOT NULL DEFAULT true,
  created_by_name text, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (key, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS doc_templates_active ON public.doc_templates (key) WHERE is_active;

CREATE TABLE IF NOT EXISTS public.signed_docs (
  id uuid PRIMARY KEY, rev int NOT NULL DEFAULT 1, doc_no text UNIQUE,
  template_id uuid NOT NULL REFERENCES public.doc_templates(id), template_key text NOT NULL, title text NOT NULL,
  company_id uuid REFERENCES public.companies(id) ON DELETE SET NULL, company jsonb NOT NULL DEFAULT '{}',
  branch text, customer_id uuid REFERENCES public.customers(id) ON DELETE RESTRICT, employee_id uuid REFERENCES public.employees(id) ON DELETE RESTRICT,
  party_name text NOT NULL CHECK (length(btrim(party_name)) BETWEEN 1 AND 60),
  subject_type text, subject_id uuid,
  data jsonb NOT NULL DEFAULT '{}', body text NOT NULL,
  status text NOT NULL DEFAULT '작성 중' CHECK (status IN ('작성 중','서명함','무효')),
  practice boolean NOT NULL DEFAULT true,                   -- 검토 전 틀로 쓴 것: 인쇄에 「연습용」
  signed_how text CHECK (signed_how IN ('화면','종이')), signer_name text, signer_relation text, signature text, signed_at timestamptz, signed_device text, signed_ip text, signed_by uuid, signed_by_name text,
  content_hash text, void_reason text, voided_at timestamptz, voided_by_name text,
  replaces uuid REFERENCES public.signed_docs(id) ON DELETE SET NULL,
  created_by uuid, created_by_name text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status = '작성 중' OR (signed_at IS NOT NULL AND content_hash IS NOT NULL AND doc_no IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS signed_docs_customer ON public.signed_docs (customer_id, created_at DESC) WHERE customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS signed_docs_employee ON public.signed_docs (employee_id) WHERE employee_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS signed_docs_subject ON public.signed_docs (subject_type, subject_id) WHERE subject_id IS NOT NULL;
ALTER TABLE public.doc_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.signed_docs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.doc_templates, public.signed_docs FROM PUBLIC, anon, authenticated;

-- 서명한 문서는 「무효로」와 고객 합치기 말고는 아무것도 못 바꾼다
CREATE OR REPLACE FUNCTION public.signed_docs_lock() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.status = '작성 중' THEN RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END; END IF;
  IF TG_OP = 'DELETE' THEN
    IF coalesce(current_setting('app.doc_purge', true), '') = 'on' THEN RETURN OLD; END IF;
    RAISE EXCEPTION '서명한 문서는 지울 수 없어요. 「무효로」를 써 주세요';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['status','void_reason','voided_at','voided_by_name','customer_id','rev','updated_at','company_id','subject_id','replaces'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['status','void_reason','voided_at','voided_by_name','customer_id','rev','updated_at','company_id','subject_id','replaces'])
     OR NEW.status = '작성 중' OR (OLD.status = '무효' AND NEW.status <> '무효') THEN
    RAISE EXCEPTION '서명한 문서는 고칠 수 없어요. 무효로 하고 새로 써 주세요' USING HINT = 'doc_signed';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS signed_docs_lock ON public.signed_docs;
CREATE TRIGGER signed_docs_lock BEFORE UPDATE OR DELETE ON public.signed_docs FOR EACH ROW EXECUTE FUNCTION public.signed_docs_lock();

-- 고객을 합치면 서명 문서도 따라간다 (이름은 서명한 그대로 남는다)
CREATE OR REPLACE FUNCTION public.signed_docs_follow_merge() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN UPDATE public.signed_docs SET customer_id = NEW.dst_id WHERE customer_id = NEW.src_id; RETURN NULL; END $$;
DROP TRIGGER IF EXISTS signed_docs_follow_merge ON public.customer_merge_log;
CREATE TRIGGER signed_docs_follow_merge AFTER INSERT ON public.customer_merge_log FOR EACH ROW EXECUTE FUNCTION public.signed_docs_follow_merge();

CREATE OR REPLACE FUNCTION public._template_ok(p_who text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE p_who WHEN 'staff' THEN public._doc_is_admin() WHEN 'sale' THEN public.is_staff(auth.uid()) AND (public.can_manage_used() OR public._can_manage_receivables()) ELSE public.is_staff(auth.uid()) END
$$;
CREATE OR REPLACE FUNCTION public._signed_level(d public.signed_docs) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN d.employee_id IS NOT NULL THEN CASE WHEN public._doc_is_admin() THEN 'manage' WHEN public._is_my_employee(d.employee_id) THEN 'self' END
    WHEN public._template_ok((SELECT t.who FROM public.doc_templates t WHERE t.id = d.template_id)) THEN 'manage' WHEN public.is_staff(auth.uid()) THEN 'view' END
$$;
-- 서명한 내용의 지문: 시각은 세계시로 적어 어느 화면에서 다시 셈해도 같다
CREATE OR REPLACE FUNCTION public._signed_hash(d public.signed_docs) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT encode(sha256(convert_to(jsonb_build_object('no', d.doc_no, 'title', d.title, 'template', d.template_id, 'practice', d.practice, 'company', d.company, 'party', d.party_name, 'data', d.data, 'body', d.body, 'how', d.signed_how,
    'signer', d.signer_name, 'relation', d.signer_relation, 'signature', d.signature, 'at', to_char(d.signed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US'),
    'files', (SELECT coalesce(jsonb_agg(f.path ORDER BY f.path), '[]'::jsonb) FROM public.doc_files f WHERE f.owner_type = 'signed' AND f.owner_id = d.id))::text, 'UTF8')), 'hex')
$$;
CREATE OR REPLACE FUNCTION public._doc_fill(p_body text, p_fields jsonb, p_data jsonb, p_auto jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE _b text := p_body; f jsonb; _v text; k text;
BEGIN
  FOR f IN SELECT * FROM jsonb_array_elements(p_fields) LOOP
    _v := nullif(btrim(regexp_replace(coalesce(p_data->>(f->>'key'), ''), '[{}]', '', 'g')), '');
    IF _v IS NOT NULL THEN
      _v := CASE f->>'type' WHEN 'date' THEN to_char(_v::date, 'YYYY"년" FMMM"월" FMDD"일"') WHEN 'money' THEN to_char(_v::numeric, 'FM999,999,999,999') || '원' ELSE regexp_replace(_v, '\s*\n\s*', ' / ', 'g') END;
    END IF;
    _b := replace(_b, '{{' || (f->>'key') || '}}', coalesce(_v, '(안 적음)'));
  END LOOP;
  FOR k IN SELECT jsonb_object_keys(p_auto) LOOP _b := replace(_b, '{{' || k || '}}', coalesce(nullif(regexp_replace(p_auto->>k, '[{}]', '', 'g'), ''), '(안 적음)')); END LOOP;
  RETURN _b;
END $$;

CREATE OR REPLACE FUNCTION public.doc_templates_list(p_all boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION '직원만 볼 수 있어요'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('ok', public._template_ok(t.who)) ORDER BY t.sort, t.version DESC), '[]'::jsonb) FROM public.doc_templates t
           WHERE (t.is_active OR (p_all AND public._doc_is_admin())) AND (p_all AND public._doc_is_admin() OR public._template_ok(t.who)));
END $$;
-- 글을 고치면 새 판이 되고 검토 표시는 없어진다. 이미 쓴 문서는 그때 글 그대로 남는다
CREATE OR REPLACE FUNCTION public.save_doc_template(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _t public.doc_templates; _bad text; _n int;
BEGIN
  IF NOT public._doc_is_admin() THEN RAISE EXCEPTION '관리자만 고칠 수 있어요'; END IF;
  SELECT * INTO _t FROM public.doc_templates WHERE key = p->>'key' AND is_active FOR UPDATE;
  IF _t.id IS NULL THEN RAISE EXCEPTION '없는 문서 틀이에요'; END IF;
  IF _t.version IS DISTINCT FROM (p->>'version')::int THEN RAISE EXCEPTION '그사이 다른 사람이 고쳤어요. 다시 열어 주세요' USING HINT = 'doc_changed'; END IF;
  IF p ? 'reviewed_by' THEN
    IF nullif(btrim(p->>'reviewed_by'), '') IS NULL THEN UPDATE public.doc_templates SET reviewed_by = NULL, reviewed_on = NULL WHERE id = _t.id;
    ELSE
      IF (p->>'reviewed_on')::date > (now() AT TIME ZONE 'Asia/Seoul')::date OR p->>'reviewed_on' IS NULL THEN RAISE EXCEPTION '검토한 날을 오늘까지로 적어 주세요'; END IF;
      UPDATE public.doc_templates SET reviewed_by = left(btrim(p->>'reviewed_by'), 60), reviewed_on = (p->>'reviewed_on')::date WHERE id = _t.id;
    END IF;
    PERFORM public._doc_log_add('template', _t.id, _t.title, CASE WHEN nullif(btrim(p->>'reviewed_by'), '') IS NULL THEN '검토 표시 풂' ELSE '검토 표시' END, p->>'reviewed_by');
    RETURN jsonb_build_object('key', _t.key, 'version', _t.version);
  END IF;
  IF length(btrim(coalesce(p->>'body', ''))) < 30 THEN RAISE EXCEPTION '글이 너무 짧아요'; END IF;
  SELECT string_agg(DISTINCT m[1], ', ') INTO _bad FROM regexp_matches(p->>'body', '\{\{([^}]*)\}\}', 'g') m
   WHERE m[1] NOT IN ('회사','대표자','회사전화','회사주소','사업자번호','이름','오늘') AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_t.fields) f WHERE f->>'key' = m[1]);
  IF _bad IS NOT NULL THEN RAISE EXCEPTION '모르는 빈칸이 있어요: %', _bad; END IF;
  IF p->>'body' = _t.body THEN RETURN jsonb_build_object('key', _t.key, 'version', _t.version, 'same', true); END IF;
  SELECT max(version) + 1 INTO _n FROM public.doc_templates WHERE key = _t.key;
  UPDATE public.doc_templates SET is_active = false WHERE id = _t.id;
  INSERT INTO public.doc_templates (key, version, title, hint, who, body, fields, paper_only, law, source_url, reviewer, keep_years, keep_from, keep_basis, sort, created_by_name)
  VALUES (_t.key, _n, _t.title, _t.hint, _t.who, p->>'body', _t.fields, _t.paper_only, _t.law, _t.source_url, _t.reviewer, _t.keep_years, _t.keep_from, _t.keep_basis, _t.sort, public._actor_name(auth.uid()));
  PERFORM public._doc_log_add('template', _t.id, _t.title, '글 고침', _n || '판');
  RETURN jsonb_build_object('key', _t.key, 'version', _n);
END $$;

-- 서명하기 전 문서를 만들거나 고친다. 같은 id 로 두 번 와도 한 장
CREATE OR REPLACE FUNCTION public.save_signed_doc(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _id uuid := (p->>'id')::uuid; _t public.doc_templates; _d public.signed_docs; _prev public.signed_docs; _c public.companies; _name text; _company jsonb; _body text; _data jsonb := '{}'; f jsonb; _cust uuid := nullif(p->>'customer_id', '')::uuid; _emp uuid := nullif(p->>'employee_id', '')::uuid;
BEGIN
  IF _id IS NULL THEN RAISE EXCEPTION '문서 번호가 없어요'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('signed_doc|' || _id::text));
  SELECT * INTO _d FROM public.signed_docs WHERE id = _id FOR UPDATE;
  IF _d.id IS NOT NULL THEN
    IF public._signed_level(_d) IS DISTINCT FROM 'manage' THEN RAISE EXCEPTION '이 문서를 고칠 수 없어요'; END IF;
    IF _d.status <> '작성 중' THEN RAISE EXCEPTION '이미 서명한 문서예요. 무효로 하고 새로 써 주세요' USING HINT = 'doc_signed'; END IF;
    SELECT * INTO _t FROM public.doc_templates WHERE id = _d.template_id;
    _cust := coalesce(_cust, _d.customer_id); _emp := _d.employee_id;
  ELSE
    SELECT * INTO _t FROM public.doc_templates WHERE key = p->>'template' AND is_active;
  END IF;
  IF _t.id IS NULL THEN RAISE EXCEPTION '어떤 문서인지 골라 주세요'; END IF;
  IF NOT public._template_ok(_t.who) THEN RAISE EXCEPTION '이 문서를 만들 권한이 없어요'; END IF;
  IF _t.who = 'staff' THEN
    _cust := NULL;
    SELECT e.name INTO _name FROM public.employees e WHERE e.id = _emp;
    IF _name IS NULL THEN RAISE EXCEPTION '직원을 골라 주세요'; END IF;
  ELSE
    _emp := NULL;
    IF _cust IS NOT NULL THEN SELECT c.name INTO _name FROM public.customers c WHERE c.id = _cust AND coalesce(c.account_kind, '') <> 'walkin'; IF _name IS NULL THEN RAISE EXCEPTION '고객을 찾지 못했어요'; END IF; END IF;
    _name := coalesce(nullif(btrim(coalesce(p->>'party_name', '')), ''), _name);
    IF _name IS NULL THEN RAISE EXCEPTION '손님 이름을 적어 주세요'; END IF;
  END IF;
  SELECT * INTO _c FROM public.companies WHERE id = nullif(p->>'company_id', '')::uuid;
  IF _c.id IS NULL THEN RAISE EXCEPTION '우리 회사(사업자)를 골라 주세요'; END IF;
  _company := jsonb_build_object('name', _c.company_name, 'ceo', _c.ceo_name, 'number', _c.business_number, 'phone', _c.phone, 'address', _c.address);
  -- 틀에 있는 칸만 받는다 (급여 금액 칸은 어느 틀에도 없다)
  FOR f IN SELECT * FROM jsonb_array_elements(_t.fields) LOOP
    IF nullif(btrim(coalesce(p->'data'->>(f->>'key'), '')), '') IS NOT NULL THEN
      IF f->>'type' = 'money' AND (p->'data'->>(f->>'key')) !~ '^[0-9]{1,12}$' THEN RAISE EXCEPTION '%에는 숫자만 적어 주세요', f->>'label'; END IF;
      IF f->>'type' = 'date' AND (p->'data'->>(f->>'key')) !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION '% 날짜를 다시 골라 주세요', f->>'label'; END IF;
      _data := _data || jsonb_build_object(f->>'key', left(btrim(p->'data'->>(f->>'key')), 500));
    END IF;
  END LOOP;
  PERFORM public._doc_no_resident(_data::text, _name);
  _body := public._doc_fill(_t.body, _t.fields, _data, jsonb_build_object('회사', _c.company_name, '대표자', _c.ceo_name, '회사전화', _c.phone, '회사주소', _c.address, '사업자번호', _c.business_number, '이름', _name, '오늘', to_char(now() AT TIME ZONE 'Asia/Seoul', 'YYYY"년" FMMM"월" FMDD"일"')));
  IF _d.id IS NULL THEN
    IF nullif(p->>'replaces', '') IS NOT NULL THEN
      SELECT * INTO _prev FROM public.signed_docs WHERE id = (p->>'replaces')::uuid;
      IF _prev.id IS NULL OR _prev.template_key <> _t.key OR public._signed_level(_prev) IS DISTINCT FROM 'manage' OR _prev.employee_id IS DISTINCT FROM _emp THEN RAISE EXCEPTION '다시 쓸 문서를 찾지 못했어요'; END IF;
    END IF;
    INSERT INTO public.signed_docs (id, template_id, template_key, title, company_id, company, branch, customer_id, employee_id, party_name, subject_type, subject_id, data, body, practice, replaces, created_by, created_by_name)
    VALUES (_id, _t.id, _t.key, _t.title, _c.id, _company, nullif(p->>'branch', ''), _cust, _emp, _name, left(nullif(p->>'subject_type', ''), 40), nullif(p->>'subject_id', '')::uuid, _data, _body, _t.reviewed_by IS NULL, _prev.id, auth.uid(), public._actor_name(auth.uid()));
    PERFORM public._doc_log_add('signed', _id, _t.title, '만듦');
  ELSIF (_d.data, _d.body, _d.party_name, _d.company_id, _d.customer_id) IS DISTINCT FROM (_data, _body, _name, _c.id, _cust) THEN
    UPDATE public.signed_docs SET rev = rev + 1, data = _data, body = _body, party_name = _name, company_id = _c.id, company = _company, customer_id = _cust, practice = _t.reviewed_by IS NULL, updated_at = now() WHERE id = _id;
  END IF;
  RETURN public.signed_doc(_id);
END $$;

CREATE OR REPLACE FUNCTION public.signed_doc(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d public.signed_docs; _t public.doc_templates; _lv text;
BEGIN
  SELECT * INTO _d FROM public.signed_docs WHERE id = p_id;
  _lv := public._signed_level(_d);
  IF _d.id IS NULL OR _lv IS NULL THEN RAISE EXCEPTION '볼 수 없는 문서예요'; END IF;
  SELECT * INTO _t FROM public.doc_templates WHERE id = _d.template_id;
  RETURN to_jsonb(_d) - ARRAY['created_by','signed_by'] || jsonb_build_object('level', _lv, 'fields', _t.fields, 'who', _t.who, 'paper_only', _t.paper_only, 'law', _t.law, 'reviewer', _t.reviewer, 'version', _t.version,
    'hash_ok', CASE WHEN _d.content_hash IS NOT NULL THEN _d.content_hash = public._signed_hash(_d) END,
    'keep_until', public._keep_until(_t.keep_from, _t.keep_years, (_d.signed_at AT TIME ZONE 'Asia/Seoul')::date, NULL, (SELECT e.resigned_at::date FROM public.employees e WHERE e.id = _d.employee_id AND NOT e.is_active)), 'keep_basis', _t.keep_basis,
    'next_id', (SELECT x.id FROM public.signed_docs x WHERE x.replaces = _d.id ORDER BY x.created_at DESC LIMIT 1),
    'files', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'path', f.path, 'name', f.name, 'mime', f.mime) ORDER BY f.sort), '[]'::jsonb) FROM public.doc_files f WHERE f.owner_type = 'signed' AND f.owner_id = p_id));
END $$;

CREATE OR REPLACE FUNCTION public.sign_doc(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d public.signed_docs; _t public.doc_templates; f jsonb; _miss text[] := '{}'; _must int; _how text := coalesce(p->>'how', '화면'); _rel text := coalesce(nullif(btrim(p->>'relation'), ''), '본인'); _who text := btrim(coalesce(p->>'signer_name', '')); _head jsonb; _y text; _lv text;
BEGIN
  SELECT * INTO _d FROM public.signed_docs WHERE id = (p->>'id')::uuid FOR UPDATE;
  _lv := public._signed_level(_d);
  IF _d.id IS NULL OR _lv IS NULL OR _lv = 'view' THEN RAISE EXCEPTION '서명을 받을 수 없는 문서예요'; END IF;
  IF _d.status = '서명함' THEN RETURN jsonb_build_object('id', _d.id, 'already', true); END IF;
  IF _d.status = '무효' THEN RAISE EXCEPTION '무효로 한 문서예요'; END IF;
  IF _d.rev IS DISTINCT FROM (p->>'rev')::int THEN RAISE EXCEPTION '읽는 사이에 내용이 바뀌었어요. 다시 읽고 서명해 주세요' USING HINT = 'doc_changed'; END IF;
  SELECT * INTO _t FROM public.doc_templates WHERE id = _d.template_id;
  FOR f IN SELECT * FROM jsonb_array_elements(_t.fields) LOOP
    IF coalesce((f->>'required')::boolean, false) AND nullif(_d.data->>(f->>'key'), '') IS NULL THEN _miss := _miss || (f->>'label'); END IF;
  END LOOP;
  IF cardinality(_miss) > 0 THEN RAISE EXCEPTION '아직 안 적은 칸이 있어요: %', array_to_string(_miss, ', '); END IF;
  IF _how NOT IN ('화면','종이') THEN RAISE EXCEPTION '서명한 방법을 골라 주세요'; END IF;
  IF _t.paper_only AND _how <> '종이' THEN RAISE EXCEPTION '이 문서는 종이에 직접 서명해야 해요. 인쇄해서 서명받고 사진을 올려 주세요' USING HINT = 'paper_only'; END IF;
  IF length(_who) < 2 THEN RAISE EXCEPTION '서명하는 사람 이름을 적어 주세요'; END IF;
  IF _rel NOT IN ('본인','배우자','가족','직원','대리인') THEN RAISE EXCEPTION '손님과 어떤 사이인지 골라 주세요'; END IF;
  IF _d.employee_id IS NOT NULL AND (_rel <> '본인' OR public._name_key(_who) <> public._name_key(_d.party_name)) THEN RAISE EXCEPTION '직원 서류는 본인이 서명해야 해요 (%)', _d.party_name; END IF;
  PERFORM public._doc_no_resident(_who, p->>'device');
  IF _how = '화면' THEN
    SELECT count(*) INTO _must FROM regexp_split_to_table(_d.body, '\n') l WHERE l LIKE '! %';
    IF coalesce((p->>'read')::int, 0) < _must THEN RAISE EXCEPTION '꼭 읽을 줄 %개를 하나씩 눌러 주세요', _must; END IF;
    IF coalesce(p->>'signature', '') !~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' OR length(p->>'signature') NOT BETWEEN 300 AND 400000 THEN RAISE EXCEPTION '서명이 비어 있어요. 손가락으로 서명해 주세요'; END IF;
  ELSE
    IF _lv <> 'manage' THEN RAISE EXCEPTION '종이로 받은 서명은 관리자가 올려요'; END IF;
    IF coalesce(jsonb_array_length(p->'files'), 0) = 0 THEN RAISE EXCEPTION '서명한 종이 사진을 넣어 주세요'; END IF;
    PERFORM public._doc_attach('signed', _d.id, p->'files');
  END IF;
  _head := nullif(current_setting('request.headers', true), '')::jsonb;
  _y := to_char(now() AT TIME ZONE 'Asia/Seoul', 'YYYY');
  PERFORM pg_advisory_xact_lock(hashtext('signed_doc_no'));
  _d.doc_no := _y || '-' || lpad((coalesce((SELECT max(split_part(s.doc_no, '-', 2)::int) FROM public.signed_docs s WHERE s.doc_no LIKE _y || '-%'), 0) + 1)::text, 4, '0');
  _d.status := '서명함'; _d.signed_how := _how; _d.signer_name := _who; _d.signer_relation := _rel; _d.signature := CASE WHEN _how = '화면' THEN p->>'signature' END; _d.signed_at := now();
  _d.practice := _t.reviewed_by IS NULL;
  _d.content_hash := public._signed_hash(_d);
  UPDATE public.signed_docs SET status = _d.status, doc_no = _d.doc_no, signed_how = _how, signer_name = _who, signer_relation = _rel, signature = _d.signature, signed_at = _d.signed_at, practice = _d.practice, content_hash = _d.content_hash,
    signed_device = left(coalesce(p->>'device', ''), 200), signed_ip = left(btrim(split_part(coalesce(_head->>'x-forwarded-for', ''), ',', 1)), 60), signed_by = auth.uid(), signed_by_name = public._actor_name(auth.uid()), updated_at = now() WHERE id = _d.id;
  PERFORM public._doc_log_add('signed', _d.id, _d.title, '서명함', _how || ' · ' || _rel);
  -- 새로 쓴 문서에 서명하면 앞 문서는 무효가 된다
  IF _d.replaces IS NOT NULL THEN
    UPDATE public.signed_docs SET status = '무효', void_reason = '새로 씀 (' || _d.doc_no || ')', voided_at = now(), voided_by_name = public._actor_name(auth.uid()), rev = rev + 1 WHERE id = _d.replaces AND status = '서명함';
  END IF;
  RETURN jsonb_build_object('id', _d.id, 'doc_no', _d.doc_no);
END $$;

CREATE OR REPLACE FUNCTION public.void_signed_doc(p_id uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _d public.signed_docs;
BEGIN
  SELECT * INTO _d FROM public.signed_docs WHERE id = p_id FOR UPDATE;
  IF _d.id IS NULL OR public._signed_level(_d) IS DISTINCT FROM 'manage' THEN RAISE EXCEPTION '이 문서를 무효로 할 수 없어요'; END IF;
  IF _d.status = '무효' THEN RETURN jsonb_build_object('id', p_id, 'already', true); END IF;
  IF _d.status = '작성 중' THEN DELETE FROM public.signed_docs WHERE id = p_id; PERFORM public._doc_log_add('signed', p_id, _d.title, '쓰다 만 것 버림'); RETURN jsonb_build_object('id', p_id, 'dropped', true); END IF;
  IF NOT public._doc_is_admin() AND _d.signed_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION '서명을 받은 사람이나 관리자만 무효로 할 수 있어요'; END IF;
  IF coalesce(length(btrim(p_reason)), 0) < 2 THEN RAISE EXCEPTION '왜 무효로 하는지 적어 주세요'; END IF;
  PERFORM public._doc_no_resident(p_reason);
  UPDATE public.signed_docs SET status = '무효', void_reason = left(btrim(p_reason), 200), voided_at = now(), voided_by_name = public._actor_name(auth.uid()), rev = rev + 1 WHERE id = p_id;
  PERFORM public._doc_log_add('signed', p_id, _d.title, '무효로', p_reason);
  RETURN jsonb_build_object('id', p_id);
END $$;

CREATE OR REPLACE FUNCTION public.signed_docs_list(p jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _q text := regexp_replace(coalesce(p->>'q', ''), '\s', '', 'g');
BEGIN
  IF NOT public.is_staff(auth.uid()) THEN RAISE EXCEPTION '직원만 볼 수 있어요'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(z.j ORDER BY z.at DESC), '[]'::jsonb) FROM (
    SELECT coalesce(d.signed_at, d.created_at) AS at, jsonb_build_object('id', d.id, 'doc_no', d.doc_no, 'template', d.template_key, 'title', d.title, 'party_name', d.party_name, 'customer_id', d.customer_id, 'employee_id', d.employee_id, 'subject_type', d.subject_type, 'subject_id', d.subject_id,
      'status', d.status, 'practice', d.practice, 'signed_how', d.signed_how, 'signed_at', d.signed_at, 'signer_name', d.signer_name, 'signer_relation', d.signer_relation, 'created_at', d.created_at, 'created_by_name', d.created_by_name, 'void_reason', d.void_reason) AS j
      FROM public.signed_docs d
     WHERE public._signed_level(d) IN ('manage','view')
       AND (nullif(p->>'customer_id', '') IS NULL OR d.customer_id = (p->>'customer_id')::uuid) AND (nullif(p->>'employee_id', '') IS NULL OR d.employee_id = (p->>'employee_id')::uuid)
       AND (nullif(p->>'subject_id', '') IS NULL OR (d.subject_id = (p->>'subject_id')::uuid AND d.subject_type IS NOT DISTINCT FROM p->>'subject_type'))
       AND (nullif(p->>'status', '') IS NULL OR d.status = p->>'status') AND (_q = '' OR regexp_replace(d.party_name || d.title || coalesce(d.doc_no, ''), '\s', '', 'g') ILIKE '%' || replace(replace(_q, '\', ''), '%', '') || '%')
     ORDER BY coalesce(d.signed_at, d.created_at) DESC LIMIT least(coalesce((p->>'limit')::int, 100), 300)) z);
END $$;

-- ───────────────────────── 보관함(비공개)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('company-docs', 'company-docs', false, 20971520, ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
CREATE OR REPLACE FUNCTION public._can_read_doc_file(p_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.doc_files f WHERE f.path = p_name AND CASE f.owner_type
    WHEN 'doc' THEN (SELECT public._doc_level(d) FROM public.company_documents d WHERE d.id = f.owner_id) IS NOT NULL
    WHEN 'signed' THEN (SELECT public._signed_level(s) FROM public.signed_docs s WHERE s.id = f.owner_id) IS NOT NULL
    ELSE public._can_manage_documents() END)
$$;
CREATE OR REPLACE FUNCTION public._can_add_doc_file(p_name text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _m text[] := regexp_match(p_name, '^([dst])/([0-9a-f-]{36})/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$'); _id uuid;
BEGIN
  IF _m IS NULL OR auth.uid() IS NULL THEN RETURN false; END IF;
  _id := _m[2]::uuid;
  IF _m[1] = 'd' THEN
    IF EXISTS (SELECT 1 FROM public.company_documents WHERE id = _id) THEN RETURN coalesce((SELECT public._doc_level(d) = 'manage' FROM public.company_documents d WHERE d.id = _id), false); END IF;
    RETURN public._can_manage_documents() OR public._can_view_payroll();
  ELSIF _m[1] = 's' THEN RETURN coalesce((SELECT public._signed_level(s) = 'manage' AND s.status = '작성 중' FROM public.signed_docs s WHERE s.id = _id), false); END IF;
  RETURN public._can_manage_documents();
END $$;
-- 문서에 붙어 있는 파일은 누구도 바로 지울 수 없다. 줄이 먼저 지워져야(보관 기간 확인) 파일을 지운다
CREATE OR REPLACE FUNCTION public._can_drop_doc_file(p_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (public._can_manage_documents() OR public._can_view_payroll()) AND NOT EXISTS (SELECT 1 FROM public.doc_files f WHERE f.path = p_name)
$$;
DROP POLICY IF EXISTS company_docs_read ON storage.objects;
CREATE POLICY company_docs_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'company-docs' AND (public._can_read_doc_file(name) OR public._can_drop_doc_file(name)));
DROP POLICY IF EXISTS company_docs_add ON storage.objects;
CREATE POLICY company_docs_add ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'company-docs' AND public._can_add_doc_file(name));
DROP POLICY IF EXISTS company_docs_drop ON storage.objects;
CREATE POLICY company_docs_drop ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'company-docs' AND public._can_drop_doc_file(name));

-- ───────────────────────── 다가오는 기한
INSERT INTO public.due_sources (key, sort) VALUES ('document', 80), ('sign', 12) ON CONFLICT (key) DO NOTHING;
CREATE OR REPLACE FUNCTION public._due_feed_document(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH d AS (
    SELECT x.*, k.title AS kt, CASE WHEN x.employee_id IS NOT NULL OR x.secret OR x.pay THEN 'admin' ELSE 'view_documents' END AS aud,
      -- 직원 서류·관리자만 보는 서류는 이름 없이 종류만
      CASE WHEN x.employee_id IS NOT NULL THEN '직원 서류 · ' || k.title WHEN x.secret THEN '관리자 서류 · ' || k.title ELSE x.title END AS t,
      CASE WHEN x.notify_days > 7 THEN public._loan_business_day(x.valid_until - x.notify_days) END AS prep,
      (SELECT array_agg(u) FROM unnest(x.notify) u WHERE public.is_staff(u) AND (public._due_ok(u, 'view_documents') OR public._due_ok(u, 'manage_documents'))) AS who
      FROM public.company_documents x JOIN public.doc_kinds k ON k.key = x.kind WHERE x.closed_on IS NULL AND x.valid_until IS NOT NULL
  ), a AS (SELECT d.*, CASE WHEN d.who IS NOT NULL AND (d.aud <> 'admin' OR (SELECT bool_and(public._due_ok(u, 'admin')) FROM unnest(d.who) u)) THEN d.who END AS ppl FROM d)
  SELECT a.id::text, a.aud, a.ppl, '문서', a.t || ' 끝나는 날', a.valid_until, '/documents?doc=' || a.id FROM a WHERE a.valid_until <= p_until
  UNION ALL SELECT a.id || '|prep', a.aud, a.ppl, '문서', a.t || ' · ' || (a.valid_until - a.prep) || '일 뒤 끝나요. 갱신 준비', a.prep, '/documents?doc=' || a.id FROM a WHERE a.prep = p_today AND a.valid_until > p_today
  UNION ALL SELECT a.id || '|me', 'staff', ARRAY[e.user_id], '문서', '내 ' || a.kt || ' 끝나는 날', a.valid_until, '/my-docs' FROM a JOIN public.employees e ON e.id = a.employee_id AND e.is_active AND e.user_id IS NOT NULL WHERE a.valid_until <= p_until AND NOT a.pay
$$;
CREATE OR REPLACE FUNCTION public._due_feed_sign(p_today date, p_until date)
RETURNS TABLE (source_id text, audience text, people uuid[], area text, title text, due_on date, url text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT d.id::text, 'staff', ARRAY[e.user_id], '문서', '서명할 문서 · ' || d.title, (d.created_at AT TIME ZONE 'Asia/Seoul')::date + 3, '/my-docs?sign=' || d.id
    FROM public.signed_docs d JOIN public.employees e ON e.id = d.employee_id AND e.is_active AND e.user_id IS NOT NULL
    JOIN public.doc_templates t ON t.id = d.template_id AND NOT t.paper_only
   WHERE d.status = '작성 중' AND (d.created_at AT TIME ZONE 'Asia/Seoul')::date + 3 <= p_until
$$;

-- ───────────────────────── 문서 틀 (모두 검토 전: 인쇄하면 「연습용」). 급여 금액 칸은 어느 틀에도 없다
CREATE OR REPLACE FUNCTION public._fld(p_key text, p_type text, p_required boolean DEFAULT false, p_hint text DEFAULT '', p_options text[] DEFAULT NULL) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object('key', p_key, 'label', p_key, 'type', p_type, 'required', p_required, 'hint', nullif(p_hint, ''), 'options', to_jsonb(p_options)))
$$;
INSERT INTO public.doc_templates (key, version, title, hint, who, sort, reviewer, law, source_url, keep_years, keep_from, keep_basis, paper_only, fields, body) VALUES
('keep', 1, '보관증', '손님 기계나 부품을 맡아 둘 때', 'customer', 10, '변호사', '전자문서법 4조', 'https://www.nepla.ai/law/전자문서-및-전자거래-기본법', 10, 'issued', '영업에 관한 중요한 서류 10년(상법 33조)', false,
 jsonb_build_array(public._fld('맡은 물건','text',true,'기계 이름이나 부품 이름'), public._fld('제조번호','text'), public._fld('같이 맡은 것','text',false,'열쇠, 작업기, 비료통'), public._fld('맡은 까닭','choice',true,'',ARRAY['수리','겨울 보관','팔아 달라고 맡김','검사','기타']), public._fld('맡은 날','date',true), public._fld('찾아갈 날','date'), public._fld('맡을 때 상태','long',false,'긁힌 곳, 안 되는 곳. 사진도 찍어 두면 좋아요'), public._fld('보관 장소','text')),
$b$## 맡은 물건
- 물건: {{맡은 물건}}
- 제조번호: {{제조번호}}
- 같이 맡은 것: {{같이 맡은 것}}
- 맡은 까닭: {{맡은 까닭}}
- 맡은 날: {{맡은 날}}
- 찾아갈 날: {{찾아갈 날}}
- 보관 장소: {{보관 장소}}
- 맡을 때 상태: {{맡을 때 상태}}
## 약속
{{회사}}은(는) {{이름}} 님의 위 물건을 맡아 두었습니다.
! 물건 안에 둔 개인 물건은 맡기기 전에 꺼냈습니다.
! 찾아갈 날이 바뀌면 서로 미리 알립니다.
물건을 돌려줄 때는 이 보관증을 보고 물건과 상태를 함께 확인합니다.$b$),
('handover', 1, '인수증', '기계나 부품을 손님께 넘겨드릴 때', 'customer', 20, '변호사', '전자문서법 4조', 'https://www.nepla.ai/law/전자문서-및-전자거래-기본법', 10, 'issued', '영업에 관한 중요한 서류 10년(상법 33조)', false,
 jsonb_build_array(public._fld('넘긴 물건','text',true), public._fld('제조번호','text'), public._fld('사용 시간','text',false,'예: 120시간'), public._fld('같이 드린 것','text',false,'열쇠, 설명서, 공구, 작업기'), public._fld('넘긴 날','date',true), public._fld('넘긴 곳','text'), public._fld('넘긴 사람','text',true,'우리 직원 이름'), public._fld('특이사항','long')),
$b$## 넘겨받은 물건
- 물건: {{넘긴 물건}}
- 제조번호: {{제조번호}}
- 사용 시간: {{사용 시간}}
- 같이 받은 것: {{같이 드린 것}}
- 받은 날: {{넘긴 날}}
- 받은 곳: {{넘긴 곳}}
- 넘겨준 직원: {{넘긴 사람}}
- 특이사항: {{특이사항}}
## 확인
{{이름}} 님은 {{회사}}(으)로부터 위 물건을 받았습니다.
! 물건과 같이 받은 것을 눈으로 확인했습니다.
! 다루는 방법과 조심할 점(엔진을 끄고 손대기, 덮개 닫기)을 들었습니다.$b$),
('sale', 1, '기계 매매계약서', '새 기계를 팔 때', 'sale', 30, '변호사', '전자문서법 4조', 'https://www.nepla.ai/law/전자문서-및-전자거래-기본법', 10, 'issued', '영업에 관한 중요한 서류 10년(상법 33조)', false,
 jsonb_build_array(public._fld('기계','text',true,'제조사와 기종'), public._fld('제조번호','text',false,'아직 모르면 비워 두고 인수증에 적어요'), public._fld('작업기와 딸린 것','text'), public._fld('파는 값','money',true,'부가세를 넣은 값'), public._fld('계약금','money'), public._fld('잔금 치를 날','date',true), public._fld('돈 내는 방법','text',false,'계좌이체, 융자, 할부'), public._fld('넘겨줄 날','date',true), public._fld('받는 중고 기계','text',false,'손님이 쓰던 기계를 받을 때'), public._fld('중고 기계 값','money'), public._fld('따로 정한 것','long')),
$b$## 파는 기계
- 기계: {{기계}}
- 제조번호: {{제조번호}}
- 작업기와 딸린 것: {{작업기와 딸린 것}}
## 값과 날짜
- 파는 값: {{파는 값}}
- 계약금: {{계약금}}
- 잔금 치를 날: {{잔금 치를 날}}
- 돈 내는 방법: {{돈 내는 방법}}
- 넘겨줄 날: {{넘겨줄 날}}
- 회사가 받는 중고 기계: {{받는 중고 기계}} / 값 {{중고 기계 값}}
## 약속
1. {{회사}}은(는) 위 기계를 {{이름}} 님께 팔고, {{이름}} 님은 위 값을 치릅니다.
2. 넘겨줄 때 인수증을 함께 쓰고 기계의 상태를 확인합니다.
3. 품질보증은 제조사의 보증서에 따릅니다.
! 파는 값, 계약금, 잔금 치를 날을 확인했습니다.
! 넘겨줄 날이 늦어지면 서로 미리 알리기로 했습니다.
따로 정한 것: {{따로 정한 것}}$b$),
('used_sale', 1, '중고 기계 매매계약서', '중고 기계를 팔 때', 'sale', 40, '변호사', '전자문서법 4조', 'https://www.nepla.ai/law/전자문서-및-전자거래-기본법', 10, 'issued', '영업에 관한 중요한 서류 10년(상법 33조)', false,
 jsonb_build_array(public._fld('기계','text',true,'제조사와 기종'), public._fld('제조번호','text'), public._fld('연식','text'), public._fld('사용 시간','text',true,'계기판에 보이는 시간. 모르면 「모름」'), public._fld('파는 값','money',true), public._fld('계약금','money'), public._fld('잔금 치를 날','date',true), public._fld('넘겨줄 날','date',true), public._fld('알고 있는 고장','long',true,'없으면 「없음」. 숨기면 나중에 다툼이 돼요'), public._fld('고쳐 드리는 범위','text',true,'예: 넘긴 날부터 한 달, 엔진만 / 고쳐 드리지 않음'), public._fld('따로 정한 것','long')),
$b$## 파는 기계(중고)
- 기계: {{기계}}
- 제조번호: {{제조번호}}
- 연식: {{연식}}
- 사용 시간: {{사용 시간}}
- 파는 쪽이 알고 있는 고장: {{알고 있는 고장}}
## 값과 날짜
- 파는 값: {{파는 값}}
- 계약금: {{계약금}}
- 잔금 치를 날: {{잔금 치를 날}}
- 넘겨줄 날: {{넘겨줄 날}}
## 약속
1. {{회사}}은(는) 위 중고 기계를 {{이름}} 님께 팝니다.
2. 넘긴 뒤 고쳐 드리는 범위: {{고쳐 드리는 범위}}
! 중고 기계이고, 위에 적힌 고장을 듣고 샀습니다.
! 넘긴 뒤 고쳐 주는 범위를 확인했습니다.
! 파는 값과 잔금 치를 날을 확인했습니다.
따로 정한 것: {{따로 정한 것}}$b$),
('consent_customer', 1, '개인정보 수집·이용 동의서(손님)', '알림 문자나 사진을 쓰려고 동의받을 때', 'customer', 50, '변호사', '개인정보 보호법 15조', 'https://www.nepla.ai/law/개인정보-보호법', NULL, 'none', '', false,
 jsonb_build_array(public._fld('쓰는 일','choice',true,'',ARRAY['점검·행사 알림 문자','중고 기계 사진 올리기','수리 사례 사진 쓰기']), public._fld('갖고 있는 기간','choice',true,'',ARRAY['동의를 거둘 때까지','1년','3년'])),
$b$## 무엇을, 왜, 언제까지
- 모으는 것: 이름, 전화번호, 주소, 가지고 있는 기계
- 쓰는 일: {{쓰는 일}}
- 갖고 있는 기간: {{갖고 있는 기간}}
## 알아 두실 것
수리·판매·대금처럼 거래에 꼭 필요한 정보는 이 동의와 따로 다룹니다.
! 동의하지 않아도 되고, 동의하지 않아도 수리와 거래는 그대로 됩니다.
! 언제든 {{회사전화}}(으)로 전화해서 동의를 거둘 수 있습니다.
{{이름}}은(는) 위 내용에 동의합니다.$b$),
('labor', 1, '근로계약서', '새 직원과 쓰는 계약서. 급여 금액은 여기 적지 않아요', 'staff', 110, '노무사', '근로기준법 17조', 'https://www.nepla.ai/law/근로기준법', 3, 'resigned', '근로계약서 3년(근로기준법 42조)', false,
 jsonb_build_array(public._fld('일 시작하는 날','date',true), public._fld('계약 끝나는 날','date',false,'기간을 정하지 않으면 비워 두세요'), public._fld('일하는 곳','choice',true,'',ARRAY['장흥','강진','장흥·강진']), public._fld('하는 일','text',true,'예: 농기계 수리, 사무'), public._fld('일하는 요일','text',true,'예: 월요일~금요일'), public._fld('일하는 시간','text',true,'예: 08:30 ~ 17:30'), public._fld('쉬는 시간','text',true,'예: 12:00 ~ 13:00'), public._fld('쉬는 날','text',true,'예: 일요일, 공휴일'), public._fld('임금 조건서 준 날','date',true,'급여 금액과 계산 방법이 적힌 종이를 따로 준 날')),
$b$## 일하는 조건
- 회사: {{회사}} (대표 {{대표자}})
- 직원: {{이름}}
- 일 시작하는 날: {{일 시작하는 날}}
- 계약 끝나는 날: {{계약 끝나는 날}}
- 일하는 곳: {{일하는 곳}}
- 하는 일: {{하는 일}}
- 일하는 요일: {{일하는 요일}}
- 일하는 시간: {{일하는 시간}}
- 쉬는 시간: {{쉬는 시간}}
- 쉬는 날: {{쉬는 날}}
## 임금
임금의 항목, 계산하는 방법, 주는 날과 방법은 {{임금 조건서 준 날}}에 따로 준 「임금 조건서」에 적힌 대로 합니다. 이 계약서와 임금 조건서는 한 벌입니다.
## 휴가와 보험
연차 유급휴가는 근로기준법에 따라 줍니다. 국민연금, 건강보험, 고용보험, 산재보험에 가입합니다.
! 임금의 항목과 계산 방법, 주는 날이 적힌 「임금 조건서」를 종이로 받았습니다.
! 일하는 시간, 쉬는 날, 연차 휴가를 확인했습니다.
이 계약서에 적지 않은 것은 근로기준법과 취업규칙에 따릅니다.$b$),
('consent_staff', 1, '직원 개인정보 동의서', '입사할 때 한 번', 'staff', 120, '노무사', '개인정보 보호법 15조', 'https://www.nepla.ai/law/개인정보-보호법', 3, 'resigned', '퇴사 뒤 3년(기간은 노무사 확인 전)', false,
 jsonb_build_array(public._fld('비상 연락처를 받는 까닭','text',true,'예: 일하다 다쳤을 때 가족에게 알리려고')),
$b$## 법에 따라 갖고 있는 것(동의 없이도 갖고 있음)
- 이름, 생년월일, 주소, 입사·퇴사일, 하는 일: 근로자명부
- 주민등록번호: 4대보험과 세금 신고에만 씁니다. 전산에는 숨겨서 저장합니다.
## 동의를 받는 것
- 비상 연락처: {{비상 연락처를 받는 까닭}}
- 얼굴이 나온 사진: 회사 소식과 업무 기록
- 갖고 있는 기간: 퇴사할 때까지
! 동의하지 않아도 되고, 동의하지 않았다고 불이익을 주지 않습니다.
! 언제든 동의를 거둘 수 있습니다.
{{이름}}은(는) 위 내용에 동의합니다.$b$),
('consent_finger', 1, '지문 출퇴근 동의서', '지문으로 출퇴근을 찍는 직원만', 'staff', 130, '노무사', '개인정보 보호법 23조', 'https://www.nepla.ai/law/개인정보-보호법', 3, 'resigned', '퇴사 뒤 3년(기간은 노무사 확인 전)', false,
 jsonb_build_array(public._fld('지문 대신 할 수 있는 방법','text',true,'예: 출퇴근 시트에 직접 적기')),
$b$## 지문은 따로 동의를 받습니다
- 모으는 것: 지문에서 뽑은 숫자 정보
- 쓰는 일: 출근·퇴근 시간 확인에만 씁니다.
- 어디에: 지문 단말기 안에만 있습니다. 회사 전산에는 지문이 없고 찍은 시각만 있습니다.
- 갖고 있는 기간: 퇴사할 때까지. 퇴사하는 날 단말기에서 지웁니다.
! 원하지 않으면 동의하지 않아도 됩니다. 그때는 「{{지문 대신 할 수 있는 방법}}」(으)로 합니다.
! 동의하지 않았다고 불이익을 주지 않습니다.
{{이름}}은(는) 지문을 출퇴근 확인에 쓰는 데 동의합니다.$b$),
('consent_location', 1, '출장 위치 공유 동의서', '출장 때 위치를 켜는 직원만', 'staff', 140, '변호사', '위치정보법 15조', 'https://www.nepla.ai/law/위치정보의 보호 및 이용 등에 관한 법률', 3, 'resigned', '퇴사 뒤 3년(기간은 노무사 확인 전)', false,
 '[]'::jsonb,
$b$## 언제, 무엇을
- 모으는 것: 휴대폰의 지금 위치
- 쓰는 일: 출장 간 직원에게 가까운 손님을 알려 주고, 급한 수리를 나눌 때
- 언제: 본인이 「내 위치 공유」를 켠 동안만. 정한 시간이 되면 저절로 꺼집니다.
- 보는 사람: 회사 직원
! 켜고 끄는 것은 본인이 정하고, 언제든 끌 수 있습니다.
! 동의하지 않아도 되고, 동의하지 않았다고 불이익을 주지 않습니다.
{{이름}}은(는) 위 내용에 동의합니다.$b$),
('secrecy', 1, '회사 정보·물건 지키기 약속', '입사할 때 한 번', 'staff', 150, '노무사', '', NULL, 3, 'resigned', '퇴사 뒤 3년(기간은 노무사 확인 전)', false,
 jsonb_build_array(public._fld('받은 물건','long',true,'열쇠, 카드, 휴대폰, 공구. 없으면 「없음」')),
$b$## 약속
1. 손님의 이름·전화·주소·거래 내용을 일이 아닌 곳에 쓰거나 밖에 알리지 않습니다.
2. 전산 비밀번호를 다른 사람과 같이 쓰지 않습니다.
3. 그만둘 때는 회사 물건을 돌려주고, 휴대폰에 있는 손님 정보를 지웁니다.
## 받은 물건
{{받은 물건}}
! 손님 정보를 개인 휴대폰이나 다른 곳에 옮겨 두지 않겠습니다.
{{이름}}은(는) 위 약속을 읽고 지키겠습니다.$b$),
('return_items', 1, '퇴사 물건 돌려받기 확인', '그만두는 날', 'staff', 160, '노무사', '', NULL, 3, 'resigned', '퇴사 뒤 3년(기간은 노무사 확인 전)', false,
 jsonb_build_array(public._fld('마지막으로 일한 날','date',true), public._fld('돌려받은 물건','long',true,'열쇠, 카드, 공구. 없으면 「없음」'), public._fld('아직 안 받은 물건','long')),
$b$## 돌려받은 것
- 마지막으로 일한 날: {{마지막으로 일한 날}}
- 돌려받은 물건: {{돌려받은 물건}}
- 아직 안 받은 물건: {{아직 안 받은 물건}}
## 확인
! 개인 휴대폰에 있던 손님 정보와 회사 자료를 지웠습니다.
! 지문 단말기에서 내 지문을 지우는 것을 확인했거나, 지문을 쓰지 않았습니다.
마지막 급여와 퇴직금은 이 문서와 따로 정산합니다.
{{회사}}와(과) {{이름}}은(는) 위 내용을 함께 확인했습니다.$b$),
('guarantee', 1, '보증서(종이에 서명)', '다른 사람이 갚기로 보증할 때. 화면 서명은 안 돼요', 'sale', 60, '변호사', '민법 428조의2', 'https://casenote.kr/법령/민법/제428조의2', 10, 'issued', '영업에 관한 중요한 서류 10년(상법 33조)', true,
 jsonb_build_array(public._fld('빚진 사람','text',true), public._fld('무슨 돈인지','text',true,'예: 트랙터 잔금'), public._fld('보증하는 가장 큰 금액','money',true), public._fld('보증 끝나는 날','date',true)),
$b$## 보증하는 것
- 빚진 사람: {{빚진 사람}}
- 무슨 돈: {{무슨 돈인지}}
- 보증하는 가장 큰 금액: {{보증하는 가장 큰 금액}}
- 보증 끝나는 날: {{보증 끝나는 날}}
## 확인
! 보증은 종이에 직접 이름을 쓰거나 도장을 찍어야 합니다.
{{이름}}은(는) 빚진 사람이 돈을 갚지 못하면 위 금액 안에서 {{회사}}에 대신 갚기로 합니다.$b$)
ON CONFLICT (key, version) DO NOTHING;

-- 서명한 문서가 있는 고객은 지우지 못한다 (0139 의 함수에 한 줄 더함)
CREATE OR REPLACE FUNCTION public.customers_delete_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _out text[] := '{}'; _n bigint; r record;
BEGIN
  IF EXISTS (SELECT 1 FROM public.customers c WHERE c.bill_to = OLD.id) THEN
    RAISE EXCEPTION '이 고객 장부에 함께 적는 가족이 있어요. 가족·관계에서 먼저 미수를 따로로 바꿔 주세요';
  END IF;
  SELECT count(*) INTO _n FROM public.ledger_entries l WHERE l.customer_id = OLD.id OR l.for_customer_id = OLD.id;
  IF _n > 0 THEN _out := _out || ('거래 원장 ' || _n || '줄')::text; END IF;
  FOR r IN SELECT * FROM (VALUES
      ('machines', 'customer_id', '기계'), ('part_sales', 'customer_id', '부품 판매'), ('repairs', 'bill_customer_id', '수리비 청구'),
      ('repair_logs', 'customer_id', '옛 정비 기록'), ('machine_sales_history', 'to_customer_id', '기계 판매'), ('machine_sales_history', 'from_customer_id', '기계 인수·반납'),
      ('finance_records', 'customer_id', '미수금'), ('receivable_promises', 'customer_id', '입금 약속'), ('bank_deposits', 'customer_id', '통장 입금'),
      ('bank_tx_allocations', 'customer_id', '통장 거래'), ('tax_invoices', 'customer_id', '세금계산서'), ('documents', 'customer_id', '문서'), ('signed_docs', 'customer_id', '서명 문서')) v(tbl, col, label) LOOP
    IF to_regclass('public.' || r.tbl) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('SELECT count(*) FROM public.%I WHERE %I = $1', r.tbl, r.col) INTO _n USING OLD.id;
    IF _n > 0 THEN _out := _out || (r.label || ' ' || _n || '건')::text; END IF;
  END LOOP;
  IF cardinality(_out) > 0 THEN
    RAISE EXCEPTION '% 고객은 거래 기록이 있어 지울 수 없어요 (%). 같은 사람이 두 번 등록됐으면 「다른 고객과 합치기」를 써 주세요', OLD.name, array_to_string(_out, ', ')
      USING HINT = 'customer_has_books';
  END IF;
  RETURN OLD;
END $$;

-- ───────────────────────── 누가 부를 수 있나
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['_doc_is_admin()', '_can_manage_documents()', '_can_view_documents()', '_is_my_employee(uuid)', '_doc_level(public.company_documents)', '_keep_until(text,int,date,date,date)', '_doc_keep_until(public.company_documents)', '_doc_keep_reason(public.company_documents)',
    '_doc_log_add(text,uuid,text,text,text)', '_doc_no_resident(text[])', '_doc_attach(text,uuid,jsonb)', '_doc_destroy(uuid,text)', '_doc_json(public.company_documents,text)', '_template_ok(text)', '_signed_level(public.signed_docs)', '_signed_hash(public.signed_docs)', '_doc_fill(text,jsonb,jsonb,jsonb)', '_fld(text,text,boolean,text,text[])',
    '_due_feed_document(date,date)', '_due_feed_sign(date,date)', 'signed_docs_lock()', 'signed_docs_follow_merge()', 'customers_delete_guard()'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon, authenticated';
  END LOOP;
  FOREACH f IN ARRAY ARRAY['save_company_document(jsonb)', 'close_company_document(uuid,date,text,boolean)', 'delete_company_document(uuid,text)', 'documents_home()', 'open_company_document(uuid)', 'doc_templates_list(boolean)', 'save_doc_template(jsonb)', 'save_signed_doc(jsonb)', 'signed_doc(uuid)', 'sign_doc(jsonb)', 'void_signed_doc(uuid,text)', 'signed_docs_list(jsonb)',
    '_can_read_doc_file(text)', '_can_add_doc_file(text)', '_can_drop_doc_file(text)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated';
  END LOOP;
END $$;

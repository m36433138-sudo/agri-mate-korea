-- AI 경리 (/ai-books): AI는 「이런 돈 같아요」를 적어 두기만 하고, 사람이 누르면 전부터 있던 저장 함수로 들어간다.
-- · ai_book_tips = AI가 적어 둔 생각 한 줄씩(출금 한 건 또는 지출 한 줄). 같은 것을 다시 묻지 않고, 사람이 그대로 골랐는지 다르게 골랐는지 센다.
-- · 직원·대표 이름으로 나간 돈과 월급이라고 적힌 돈은 AI에게 보내지 않는다(ai_books_bank 가 빼고 돌려준다). 화면이 직접 묻는다.
CREATE TABLE IF NOT EXISTS public.ai_book_tips (
  target text NOT NULL CHECK (target IN ('bank', 'expense')),
  ref_id uuid NOT NULL,
  tip jsonb NOT NULL CHECK (jsonb_typeof(tip) = 'object' AND pg_column_size(tip) < 8000),
  asked_by uuid,
  asked_at timestamptz NOT NULL DEFAULT now(),
  how text CHECK (how IN ('same', 'changed')),
  picked text CHECK (char_length(picked) <= 120),
  before jsonb,
  decided_by_name text,
  decided_at timestamptz,
  PRIMARY KEY (target, ref_id)
);
ALTER TABLE public.ai_book_tips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_book_tips FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_book_tips TO service_role;
COMMENT ON TABLE public.ai_book_tips IS 'AI 경리가 적어 둔 추천(저장된 거래가 아니다). 함수로만 읽고 쓴다';

CREATE OR REPLACE FUNCTION public._can_manage_expenses()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL AND (public.has_role(auth.uid(), 'admin'::public.app_role) OR public.has_permission(auth.uid(), 'manage_expenses'))
$$;

-- AI에게 보내도 되는 출금인지: 직원·대표 이름, 월급이라고 적힌 돈은 안 된다
CREATE OR REPLACE FUNCTION public._ai_books_private(p_party text, p_words text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH me AS (SELECT regexp_replace(public._bank_norm_name(p_party), '([0-9]{1,2}월)?분?(급여|월급|상여금?|봉급)', '') n)
  SELECT coalesce(p_words, '') ~ '급여|월급|상여|봉급|임금|퇴직'
      OR EXISTS (SELECT 1 FROM public.employees e, me WHERE length(public._bank_norm_name(e.name)) >= 2 AND me.n LIKE '%' || public._bank_norm_name(e.name) || '%')
      OR EXISTS (SELECT 1 FROM public.companies c, me WHERE length(public._bank_norm_name(c.ceo_name)) >= 2 AND me.n LIKE '%' || public._bank_norm_name(c.ceo_name) || '%')
$$;

-- 아직 정리 안 한 출금과 AI가 참고할 것(등록된 거래처, 온 계산서, 같은 이름의 지난 지출). 한 번에 30건
CREATE OR REPLACE FUNCTION public.ai_books_bank(p_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _inv boolean := public._can_view_accounting();
BEGIN
  IF NOT public._can_manage_bank() THEN RAISE EXCEPTION '통장 거래를 정리할 권한이 없어요'; END IF;
  RETURN jsonb_build_object(
    'loans', coalesce((SELECT jsonb_agg(jsonb_build_object('id', l.id, 'name', concat_ws(' ', l.lender, coalesce(l.nickname, l.loan_kind), '끝번호 ' || l.account_tail)) ORDER BY l.start_date, l.id) FROM public.loans l WHERE l.status = 'active'), '[]'::jsonb),
    'cards', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', concat_ws(' ', c.issuer, c.name, c.last4)) ORDER BY c.name, c.id) FROM public.company_cards c WHERE c.is_active), '[]'::jsonb),
    'accounts', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'name', a.nickname || ' (' || o.company_name || ')') ORDER BY a.sort_order, a.id) FROM public.bank_accounts a JOIN public.companies o ON o.id = a.company_id WHERE a.is_active), '[]'::jsonb),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', t.id, 'date', t.tx_date, 'amount', t.amount, 'party', public._bank_mask_text(t.counterparty), 'text', public._bank_mask_text(nullif(concat_ws(' ', t.description, t.memo), '')), 'branch', a.branch,
        'vendors', (SELECT jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name)) FROM (SELECT v.id, v.name FROM public.vendors v WHERE k.keys && (public._party_keys(v.name) || public._party_keys(v.representative)) ORDER BY v.name, v.id LIMIT 4) v),
        'invoices', CASE WHEN _inv THEN (SELECT jsonb_agg(jsonb_build_object('date', i.write_date, 'total', i.total_amount, 'same', i.total_amount = t.amount, 'name', i.counterparty_name) ORDER BY (i.total_amount = t.amount) DESC, i.write_date DESC)
            FROM (SELECT i.* FROM public.tax_invoices i WHERE i.direction = 'purchase' AND i.write_date BETWEEN t.tx_date - 120 AND t.tx_date + 40 AND k.keys && (public._party_keys(i.counterparty_name) || public._party_keys(i.counterparty_ceo))
                   ORDER BY (i.total_amount = t.amount) DESC, i.write_date DESC LIMIT 3) i) END,
        'spent', (SELECT jsonb_agg(DISTINCT e.category) FROM public.expenses e WHERE e.expense_date > t.tx_date - 400 AND length(public._bank_norm_name(t.counterparty)) >= 2 AND public._bank_norm_name(e.vendor) = public._bank_norm_name(t.counterparty)))
        ORDER BY t.tx_date, t.id)
      FROM public.bank_transactions t JOIN public.bank_accounts a ON a.id = t.bank_account_id CROSS JOIN LATERAL (SELECT public._party_keys(t.counterparty) AS keys) k
     WHERE t.id = ANY (p_ids[1:30]) AND t.direction = 'out' AND t.match_status = 'pending'
       AND NOT public._ai_books_private(t.counterparty, concat_ws(' ', t.counterparty, t.description, t.memo))), '[]'::jsonb));
END $$;

-- 볼 지출: 매입 전표에서 오지 않았고, 사람이 아직 확인하지 않았고, 마감하지 않은 줄. AI가 적어 둔 것이 있으면 같이
CREATE OR REPLACE FUNCTION public.ai_books_expenses(p_from date, p_to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_manage_expenses() THEN RAISE EXCEPTION '지출을 고칠 권한이 없어요'; END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_to < p_from OR p_to - p_from > 100 THEN RAISE EXCEPTION '석 달 안의 기간을 골라 주세요'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'date', e.expense_date, 'vendor', e.vendor, 'text', public._bank_mask_text(left(e.description, 120)), 'category', e.category, 'amount', e.amount, 'vat', coalesce(e.vat, 0),
        'method', e.payment_method, 'proof', x.proof, 'ok', coalesce(e.vat_deductible, g.ok), 'reason', CASE WHEN e.vat_deductible IS NULL THEN g.reason ELSE e.no_deduct_reason END,
        'group', e.receipt_group, 'tip', t.tip, 'how', t.how) ORDER BY e.expense_date DESC, e.receipt_group, e.created_at, e.id)
    FROM public.expenses e
    CROSS JOIN LATERAL (SELECT coalesce(e.proof_type, public._proof_guess(e.source, e.payment_method, e.card_id)) AS proof) x
    CROSS JOIN LATERAL public._deduct_guess(e.category, x.proof) g
    LEFT JOIN public.ai_book_tips t ON t.target = 'expense' AND t.ref_id = e.id
   WHERE e.expense_date BETWEEN p_from AND p_to AND e.category !~ '(부품|기계|작업기) 매입$' AND coalesce(e.source, '') NOT IN ('purchase', 'yanmar') AND e.proof_checked_by IS NULL AND e.amount > 0
     AND NOT public._is_closed_date(e.expense_date)
     AND NOT EXISTS (SELECT 1 FROM public.purchases p WHERE p.expense_group = e.receipt_group::text)), '[]'::jsonb);
END $$;

-- 정리 전 출금에 AI가 적어 둔 것 + 지난 60일 동안 사람이 AI 말대로 골랐는지
CREATE OR REPLACE FUNCTION public.ai_books_state()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE _bank boolean := public._can_manage_bank(); _exp boolean := public._can_manage_expenses();
BEGIN
  IF NOT (_bank OR _exp) THEN RAISE EXCEPTION 'AI 경리를 쓸 권한이 없어요'; END IF;
  RETURN jsonb_build_object(
    'bank', CASE WHEN _bank THEN coalesce((SELECT jsonb_object_agg(t.ref_id, t.tip) FROM public.ai_book_tips t JOIN public.bank_transactions b ON b.id = t.ref_id WHERE t.target = 'bank' AND b.match_status = 'pending'), '{}'::jsonb) END,
    'same', (SELECT count(*) FROM public.ai_book_tips t WHERE t.how = 'same' AND t.decided_at > now() - interval '60 days' AND (t.target = 'bank' AND _bank OR t.target = 'expense' AND _exp)),
    'changed', (SELECT count(*) FROM public.ai_book_tips t WHERE t.how = 'changed' AND t.decided_at > now() - interval '60 days' AND (t.target = 'bank' AND _bank OR t.target = 'expense' AND _exp)));
END $$;

-- AI가 본 것을 적는다 (서버만). 사람이 이미 고른 줄과 그 사이 정리된 출금은 건드리지 않는다
CREATE OR REPLACE FUNCTION public.ai_books_store(p_target text, p_user uuid, p_rows jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n int;
BEGIN
  INSERT INTO public.ai_book_tips AS t (target, ref_id, tip, asked_by)
  SELECT p_target, x.id, x.tip, p_user FROM (SELECT DISTINCT ON (r->>'id') (r->>'id')::uuid AS id, r->'tip' AS tip FROM jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r ORDER BY r->>'id') x
   WHERE CASE p_target WHEN 'bank' THEN EXISTS (SELECT 1 FROM public.bank_transactions b WHERE b.id = x.id AND b.match_status = 'pending')
                       ELSE EXISTS (SELECT 1 FROM public.expenses e WHERE e.id = x.id) END
  ON CONFLICT (target, ref_id) DO UPDATE SET tip = excluded.tip, asked_by = excluded.asked_by, asked_at = now() WHERE t.how IS NULL;
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;

-- 출금을 정리한 뒤: AI가 처음 권한 것과 같았는지만 적는다 (정리는 approve_bank_outflow_* 가 이미 했다)
CREATE OR REPLACE FUNCTION public.ai_books_mark(p_tx uuid, p_same boolean, p_picked text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public._can_manage_bank() THEN RAISE EXCEPTION '통장 거래를 정리할 권한이 없어요'; END IF;
  UPDATE public.ai_book_tips t SET how = CASE WHEN p_same THEN 'same' ELSE 'changed' END, picked = left(nullif(btrim(p_picked), ''), 120),
         decided_by_name = left(coalesce(public._actor_name(auth.uid()), '직원'), 40), decided_at = now()
   WHERE t.target = 'bank' AND t.ref_id = p_tx AND EXISTS (SELECT 1 FROM public.bank_transactions b WHERE b.id = p_tx AND b.match_status <> 'pending');
END $$;

-- 지출 고른 대로 저장: p {ids[], category?, deductible? (true|false), reason?, same, picked}. 보낸 칸만 바꾼다. 마감·신고한 기간은 지키는 트리거가 막는다
CREATE OR REPLACE FUNCTION public.ai_books_expense_save(p jsonb)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _ids uuid[]; _n int; _cat text := nullif(btrim(p->>'category'), ''); _ok boolean := (p->>'deductible')::boolean; _why text := nullif(p->>'reason', ''); _name text;
BEGIN
  IF NOT public._can_manage_expenses() THEN RAISE EXCEPTION '지출을 고칠 권한이 없어요'; END IF;
  SELECT array_agg(DISTINCT x::uuid) INTO _ids FROM jsonb_array_elements_text(coalesce(p->'ids', '[]'::jsonb)) x;
  IF coalesce(cardinality(_ids), 0) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION '고칠 지출을 골라 주세요'; END IF;
  IF _ok = false AND _why IS NULL THEN RAISE EXCEPTION '공제가 안 되는 까닭을 골라 주세요'; END IF;
  IF _cat IS NOT NULL AND (char_length(_cat) > 20 OR _cat ~ '(부품|기계|작업기) 매입$') THEN RAISE EXCEPTION '매입은 매입 관리에서 적어 주세요'; END IF;
  _name := left(coalesce(public._actor_name(auth.uid()), '직원'), 40);
  PERFORM 1 FROM public.expenses e WHERE e.id = ANY (_ids) ORDER BY e.id FOR UPDATE;
  INSERT INTO public.ai_book_tips AS t (target, ref_id, tip, how, picked, before, decided_by_name, decided_at)
  SELECT 'expense', e.id, '{}'::jsonb, CASE WHEN coalesce((p->>'same')::boolean, false) THEN 'same' ELSE 'changed' END, left(nullif(btrim(p->>'picked'), ''), 120),
         jsonb_build_object('category', e.category, 'proof_type', e.proof_type, 'vat_deductible', e.vat_deductible, 'no_deduct_reason', e.no_deduct_reason, 'proof_checked_by', e.proof_checked_by), _name, now()
    FROM public.expenses e WHERE e.id = ANY (_ids)
  ON CONFLICT (target, ref_id) DO UPDATE SET how = excluded.how, picked = excluded.picked, before = excluded.before, decided_by_name = excluded.decided_by_name, decided_at = excluded.decided_at;
  IF _ok IS NULL THEN
    UPDATE public.expenses e SET category = coalesce(_cat, e.category) WHERE e.id = ANY (_ids);
  ELSE
    UPDATE public.expenses e SET category = coalesce(_cat, e.category), proof_type = coalesce(e.proof_type, public._proof_guess(e.source, e.payment_method, e.card_id)),
           vat_deductible = _ok, no_deduct_reason = CASE WHEN NOT _ok THEN _why END, proof_checked_by = _name WHERE e.id = ANY (_ids);
  END IF;
  GET DIAGNOSTICS _n = ROW_COUNT;
  IF _n <> cardinality(_ids) THEN RAISE EXCEPTION '지출을 찾지 못했어요. 그 사이 지워졌을 수 있어요'; END IF;
  RETURN _n;
END $$;

-- 방금 고른 것 되돌리기
CREATE OR REPLACE FUNCTION public.ai_books_expense_undo(p_ids uuid[])
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE _n int := 0; _r record; _b jsonb;
BEGIN
  IF NOT public._can_manage_expenses() THEN RAISE EXCEPTION '지출을 고칠 권한이 없어요'; END IF;
  FOR _r IN SELECT t.ref_id, t.before FROM public.ai_book_tips t WHERE t.target = 'expense' AND t.ref_id = ANY (p_ids[1:200]) AND t.before IS NOT NULL ORDER BY t.ref_id FOR UPDATE LOOP
    _b := _r.before;
    -- 분류를 먼저 돌리고(트리거가 공제를 다시 채운다) 그다음 예전 값을 그대로 적는다
    UPDATE public.expenses e SET category = _b->>'category', proof_checked_by = NULL WHERE e.id = _r.ref_id;
    UPDATE public.expenses e SET proof_type = _b->>'proof_type', vat_deductible = (_b->>'vat_deductible')::boolean, no_deduct_reason = _b->>'no_deduct_reason', proof_checked_by = _b->>'proof_checked_by' WHERE e.id = _r.ref_id;
    UPDATE public.ai_book_tips t SET how = NULL, picked = NULL, before = NULL, decided_by_name = NULL, decided_at = NULL WHERE t.target = 'expense' AND t.ref_id = _r.ref_id;
    _n := _n + 1;
  END LOOP;
  RETURN _n;
END $$;

REVOKE ALL ON FUNCTION public._can_manage_expenses(), public._ai_books_private(text, text), public.ai_books_store(text, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_books_store(text, uuid, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.ai_books_bank(uuid[]), public.ai_books_expenses(date, date), public.ai_books_state(), public.ai_books_mark(uuid, boolean, text), public.ai_books_expense_save(jsonb), public.ai_books_expense_undo(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ai_books_bank(uuid[]), public.ai_books_expenses(date, date), public.ai_books_state(), public.ai_books_mark(uuid, boolean, text), public.ai_books_expense_save(jsonb), public.ai_books_expense_undo(uuid[]) TO authenticated;

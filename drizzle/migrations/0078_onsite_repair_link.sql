-- 방문수리 ↔ 수리이력: 끝낸 방문수리가 어느 수리 이력(= 원장 청구·재고 차감)으로 남았는지,
-- 아니면 왜 수리 기록이 필요 없는지(점검·상담만 등) 적어 둔다. 둘 다 없는 완료 건은 「수리 기록 없음」으로 화면에 뜬다.
alter table public.onsite_visits
  add column if not exists repair_id uuid references public.repairs(id) on delete set null,
  add column if not exists no_repair_reason text;

-- 수리 이력 하나는 방문수리 하나에만 잇는다
create unique index if not exists onsite_visits_repair_id_key
  on public.onsite_visits(repair_id) where repair_id is not null;

alter table public.onsite_visits
  add constraint onsite_visits_no_repair_reason_len
  check (no_repair_reason is null or char_length(no_repair_reason) between 1 and 200);

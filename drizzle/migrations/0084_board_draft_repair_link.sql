-- 작업현황판 임시 수리 ↔ 그 임시 수리로 만든 수리이력
-- 전환하면 repair_id를 남겨, 같은 작업을 두 번 수리이력으로 올리지 못하게 한다.

alter table public.operation_repair_drafts
  add column if not exists repair_id uuid references public.repairs(id) on delete set null,
  add column if not exists converted_at timestamptz;

-- 수리 이력 하나는 임시 수리 하나에서만 온다
create unique index if not exists operation_repair_drafts_repair_uidx
  on public.operation_repair_drafts (repair_id) where repair_id is not null;

-- 수리이력으로 올린 임시 수리는 repair_id를 일부러 비우지 않는 한 다시 열리지 않는다.
-- (예전 화면은 같은 칸에 임시 저장하면 upsert로 is_finalized=false를 넣어, 올린 임시 수리가 부품째 되살아나 또 올라갔다)
create or replace function public.operation_repair_drafts_keep_converted()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if new.repair_id is not null then
    new.is_finalized := true;
    if new.repair_id is distinct from old.repair_id or new.converted_at is null then
      new.converted_at := coalesce(new.converted_at, now());
    end if;
  elsif old.repair_id is not null then
    -- 일부러 비웠다 (「새로 적기」): 전환 시각도 지운다
    new.converted_at := null;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_operation_repair_drafts_keep_converted on public.operation_repair_drafts;
create trigger trg_operation_repair_drafts_keep_converted
  before update on public.operation_repair_drafts
  for each row execute function public.operation_repair_drafts_keep_converted();

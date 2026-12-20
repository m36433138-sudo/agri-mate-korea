-- 연결된 수리이력 삭제(ON DELETE SET NULL) 때 converted_at을 지우면
-- repair_id가 없던 예전 전환과 구분할 수 없다. 전환 시각은 남기고,
-- 「새로 적기」와 「다시 열기」에서만 앱이 converted_at을 명시적으로 비운다.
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
  end if;
  return new;
end;
$function$;
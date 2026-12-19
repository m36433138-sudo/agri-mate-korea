-- 출장 위치 공유 (홈 출퇴근 카드 대신)
-- 출근과 상관없이 「출장 위치 공유」를 켠 동안만 위치를 보낸다. 켤 때 정한 시각(share_until)이 지나면
-- 그 줄은 지도에서 빠진다 (휴대폰이 꺼져 「끄기」를 못 보내도 저절로 사라짐).
alter table public.staff_live_locations add column if not exists share_until timestamptz;

comment on column public.staff_live_locations.share_until is
  '출장 위치 공유가 저절로 꺼지는 시각. 지난 줄은 지도에 안 보인다 (null = 예전 앱, 12시간 기준만).';

-- 한 번 끈 출장은 그 출장(같은 share_until)으로 보내던 기기가 다시 켜지 못한다.
-- 다른 기기(PC 등)에서 「끄기」를 눌러도 휴대폰의 다음 저장이 공유를 되살리지 않고,
-- 휴대폰은 저장 응답의 sharing=false 를 보고 스스로 멈춘다. 새로 켜면 share_until 이 달라 다시 켜진다.
create or replace function public.staff_live_locations_keep_stopped()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.sharing = false and new.sharing = true
     and old.share_until is not null
     and new.share_until is not distinct from old.share_until then
    new.sharing := false;
  end if;
  return new;
end
$$;

drop trigger if exists staff_live_locations_keep_stopped_trg on public.staff_live_locations;
create trigger staff_live_locations_keep_stopped_trg
  before update on public.staff_live_locations
  for each row execute function public.staff_live_locations_keep_stopped();

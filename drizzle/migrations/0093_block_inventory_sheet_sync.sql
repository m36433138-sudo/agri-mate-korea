-- 부품관리 「시트 동기화」를 없앤다 (2026-12-17).
-- 옛 구글 시트 값으로 재고를 덮어쓰면서 쉼표 있는 가격(366,700)을 366으로 읽어 장흥·강진 판매가와 장흥 수량·위치를
-- 망가뜨렸다(감사 기록으로 되돌림). 화면 버튼과 google-sheets 의 syncInventory 는 지웠고,
-- 이미 열려 있는 옛 화면이나 아직 다시 올리지 않은 옛 함수가 부르더라도 여기서 막는다.
-- 서버 키(service_role)로 재고 표에 바로 쓰는 곳은 그 동기화뿐이다. RPC(/rpc/…)와 사람 로그인 요청, 내부 SQL은 그대로 둔다.
create or replace function public.inventory_block_sheet_sync()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user = 'service_role'
     and coalesce(current_setting('request.path', true), '') not like '/rpc/%' then
    raise exception '시트 동기화는 없앤 기능이에요. 재고는 앱에서 직접 고쳐 주세요.' using errcode = 'P0001';
  end if;
  return null;
end
$$;

drop trigger if exists trg_inventory_block_sheet_sync on public.inventory;
create trigger trg_inventory_block_sheet_sync
  before insert or update on public.inventory
  for each statement execute function public.inventory_block_sheet_sync();

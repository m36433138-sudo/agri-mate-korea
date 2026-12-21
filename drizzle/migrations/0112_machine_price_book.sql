-- 0112 기계 공급가·원가표 (지정한 계정만 보기)
--
-- 제조사·총판이 보내 준 참고가·공급가·원가는 직원은 물론 관리자라도
-- price_book_viewers 에 들어 있지 않으면 읽을 수 없다.
--  * price_book_viewers: 볼 수 있는 계정 목록. 앱(authenticated)에는 읽기·쓰기 권한이 전혀 없어서
--    화면에서는 누구도 자기를 넣거나 뺄 수 없다. 운영 DB에서 직접만 넣고 뺀다.
--  * machine_price_book: 가격 줄. RLS 가 can_view_price_book() 일 때만 읽기·쓰기를 허락한다.
--  * 변경 기록(audit_row)·휴지통(trash_capture) 트리거를 일부러 달지 않는다.
--    audit_log·deleted_rows 는 관리자 모두가 읽을 수 있어서 가격이 그쪽으로 새기 때문이다.
--  * 가격 숫자는 이 파일·코드·테스트에 넣지 않는다. 데이터는 운영 DB에만 있다.

create table if not exists public.price_book_viewers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.price_book_viewers enable row level security;
revoke all on public.price_book_viewers from anon, authenticated;

create or replace function public.can_view_price_book()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
     and exists (select 1 from public.price_book_viewers v where v.user_id = auth.uid())
$$;
revoke all on function public.can_view_price_book() from public, anon;
grant execute on function public.can_view_price_book() to authenticated;

create table if not exists public.machine_price_book (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.quote_products(id) on delete set null,
  brand text not null check (length(btrim(brand)) between 1 and 20),
  model text not null check (length(btrim(model)) between 1 and 60),
  variant text check (variant is null or length(variant) <= 80),
  edition text check (edition is null or length(edition) <= 40),
  list_price numeric(14,0) check (list_price is null or list_price >= 0),
  supply_price numeric(14,0) check (supply_price is null or supply_price >= 0),
  cost_price numeric(14,0) check (cost_price is null or cost_price >= 0),
  cost_basis text check (cost_basis is null or length(cost_basis) <= 80),
  stock_qty integer check (stock_qty is null or stock_qty >= 0),
  vat_excluded boolean,
  price_note text check (price_note is null or length(price_note) <= 200),
  source text check (source is null or length(source) <= 120),
  effective_on date,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists machine_price_book_product_idx on public.machine_price_book (product_id);
create index if not exists machine_price_book_model_idx on public.machine_price_book (brand, model);

alter table public.machine_price_book enable row level security;
revoke all on public.machine_price_book from anon;
grant select, insert, update, delete on public.machine_price_book to authenticated;

drop policy if exists price_book_select on public.machine_price_book;
create policy price_book_select on public.machine_price_book
  for select to authenticated using (public.can_view_price_book());
drop policy if exists price_book_insert on public.machine_price_book;
create policy price_book_insert on public.machine_price_book
  for insert to authenticated with check (public.can_view_price_book());
drop policy if exists price_book_update on public.machine_price_book;
create policy price_book_update on public.machine_price_book
  for update to authenticated using (public.can_view_price_book()) with check (public.can_view_price_book());
drop policy if exists price_book_delete on public.machine_price_book;
create policy price_book_delete on public.machine_price_book
  for delete to authenticated using (public.can_view_price_book());

drop trigger if exists machine_price_book_updated_at on public.machine_price_book;
create trigger machine_price_book_updated_at
  before update on public.machine_price_book
  for each row execute function public.set_updated_at();

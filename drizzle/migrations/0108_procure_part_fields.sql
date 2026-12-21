-- 작업현황판 조달/필요사항: 부품번호·부품명(메모)·필요 수량을 따로 적는다 (이슈 #98).
-- content는 알림·방문수리 옮기기·예전 화면이 읽는 글이라 화면이 조합해서 그대로 채운다.
-- 예전 줄은 세 칸이 비어 있고, 화면이 지금처럼 content에서 번호·수량을 읽는다.

alter table public.repair_notes
  add column if not exists part_code text,
  add column if not exists part_name text,
  add column if not exists quantity integer;

alter table public.repair_notes drop constraint if exists repair_notes_quantity_check;
alter table public.repair_notes
  add constraint repair_notes_quantity_check check (quantity is null or quantity >= 1);

comment on column public.repair_notes.part_code is '조달할 부품번호 (없으면 null: 자유 메모이거나 예전 줄)';
comment on column public.repair_notes.part_name is '부품명 / 메모';
comment on column public.repair_notes.quantity is '필요 수량 (1 이상, 수량이 없는 메모는 null)';

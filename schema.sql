-- Supabase の SQL Editor に全文を貼り付けて実行してください（何度実行してもOK）

create table if not exists public.team_users (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.team_users enable row level security;  -- アプリからは読み書き不可

-- ログイン中の人が部のアカウントかどうか
create or replace function public.is_team() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.team_users where user_id = auth.uid()) $$;

-- 名簿（中距離・長距離共通）。削除は active=false にして過去の記録を残す
create table if not exists public.members (
  id text primary key,
  name text not null default '',
  sort int not null default 0,
  active boolean not null default true
);
-- ブロックごとの標準ペース
create table if not exists public.block_settings (
  block text primary key check (block in ('middle','long')),
  paces jsonb not null
);
-- 日付×ブロックごとの練習情報
create table if not exists public.practices (
  day date not null,
  block text not null check (block in ('middle','long')),
  place text not null default '',
  menu text not null default '',
  paces jsonb,
  primary key (day, block)
);
-- 誰がどの枠か。1人1行なので、同時に別の人を動かしても消し合わない
-- slot: ペース秒（例 '72'）/ 'other'（別メニュー）/ ''（名前置き場）
create table if not exists public.assignments (
  day date not null,
  block text not null check (block in ('middle','long')),
  member_id text not null,
  slot text not null default '',
  primary key (day, block, member_id)
);
-- 選手メモ（日付ごとに保存）
create table if not exists public.member_notes (
  day date not null,
  member_id text not null,
  note text not null default '',
  primary key (day, member_id)
);

do $$
declare t text;
begin
  foreach t in array array['members','block_settings','practices','assignments','member_notes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists team_all on public.%I', t);
    execute format('create policy team_all on public.%I for all to authenticated using (public.is_team()) with check (public.is_team())', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    if not exists (select 1 from pg_publication_tables
                   where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- Supabase SQL Editorで1回実行: 日付単位の選手メモを追加
create table if not exists public.member_notes (
  day date not null,
  member_id text not null,
  note text not null default '',
  primary key (day, member_id)
);

alter table public.member_notes enable row level security;
drop policy if exists team_all on public.member_notes;
create policy team_all on public.member_notes for all to authenticated
  using (public.is_team()) with check (public.is_team());
revoke all on public.member_notes from anon;
grant select, insert, update on public.member_notes to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname='supabase_realtime' and schemaname='public' and tablename='member_notes') then
    alter publication supabase_realtime add table public.member_notes;
  end if;
end $$;

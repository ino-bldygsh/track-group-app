-- Authentication でユーザーを作成した後に実行。メールは作成したものに置き換える
insert into public.team_users (user_id)
select id from auth.users where email = 'manager@example.com'
on conflict do nothing;

select count(*) as 登録済みアカウント数 from public.team_users;  -- 1 以上ならOK

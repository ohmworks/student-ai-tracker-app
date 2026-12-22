begin;
-- Optional sign-in names. Supabase Auth keeps the email and password; the profile keeps the username.
alter table public.student_profiles add column username text unique
  check (username ~ '^[a-z0-9][a-z0-9._]{2,29}$');

-- Students cannot write this column directly: the column grants from migration 002 do not include it.
create function private.account_claim_username() returns trigger
language plpgsql security definer set search_path='' as $$
declare chosen text:=lower(btrim(new.raw_user_meta_data->>'username'));
begin
  -- Accounts added in the dashboard or through Google have no username and still sign in as before.
  if chosen is null then return new; end if;
  -- A taken or malformed name fails here, so no account is created without the name the student chose.
  insert into public.student_profiles(id,username,display_name) values(new.id,chosen,chosen);
  return new;
end $$;
revoke all on function private.account_claim_username() from public,anon,authenticated;
create trigger account_claim_username after insert on auth.users
  for each row execute function private.account_claim_username();

-- Resolves a username to the address Supabase Auth needs. Only the server may call it,
-- because a public version would reveal students' email addresses.
create function public.account_sign_in_email(name text) returns text
language sql stable security definer set search_path='' as $$
  select u.email::text from public.student_profiles p join auth.users u on u.id=p.id
  where p.username=lower(btrim(name))
$$;
revoke all on function public.account_sign_in_email(text) from public,anon,authenticated;
grant execute on function public.account_sign_in_email(text) to service_role;
commit;

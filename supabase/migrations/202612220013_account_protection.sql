begin;
-- One account per mailbox. Supabase Auth already refuses the same address twice; this also refuses
-- aliases that deliver to the same inbox, such as name+2@example.com or n.ame@gmail.com.
create function private.canonical_email(address text) returns text
language sql immutable set search_path='' as $$
  select case when domain in ('gmail.com','googlemail.com') then replace(mailbox,'.','')||'@gmail.com'
    else mailbox||'@'||domain end
  from (select split_part(split_part(value,'@',1),'+',1) as mailbox, split_part(value,'@',2) as domain
    from (select lower(btrim(address)) as value) a) b
$$;

create table private.account_emails (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  canonical text not null unique
);
-- Accounts that already share a mailbox keep working; the oldest one holds the address.
insert into private.account_emails(owner_id,canonical)
  select id,private.canonical_email(email::text) from auth.users where email is not null and email::text<>''
  order by created_at,id on conflict do nothing;

create function private.account_claim_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.email is null or new.email::text='' then return new; end if;
  insert into private.account_emails(owner_id,canonical) values(new.id,private.canonical_email(new.email::text))
    on conflict (owner_id) do update set canonical=excluded.canonical;
  return new;
end $$;
create trigger account_claim_email after insert on auth.users
  for each row execute function private.account_claim_email();
create trigger account_move_email after update of email on auth.users
  for each row when (old.email is distinct from new.email) execute function private.account_claim_email();

create function public.account_email_taken(address text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.account_emails where canonical=private.canonical_email(address))
$$;

-- Attempt counters for people who are not signed in yet. The server sends a keyed hash,
-- so this table never holds an email or network address.
create table private.account_attempts (
  kind text not null, subject text not null check (length(subject)=64),
  started_at timestamptz not null default now(), hits integer not null default 1,
  primary key (kind,subject)
);
create index account_attempts_age on private.account_attempts(started_at);

create function public.account_attempt(kind text, subject text, succeeded boolean default false) returns boolean
language plpgsql security definer set search_path='' as $$
declare cap integer; span interval; used integer;
begin
  case kind
    when 'sign_in' then cap:=10; span:=interval '15 minutes';
    when 'sign_in_network' then cap:=200; span:=interval '15 minutes';
    when 'sign_up_network' then cap:=30; span:=interval '1 hour';
    when 'email_network' then cap:=10; span:=interval '1 hour';
    else raise invalid_parameter_value;
  end case;
  if succeeded then
    delete from private.account_attempts a where a.kind=account_attempt.kind and a.subject=account_attempt.subject;
    return true;
  end if;
  delete from private.account_attempts a where a.started_at<now()-interval '1 day';
  insert into private.account_attempts as a(kind,subject) values(account_attempt.kind,account_attempt.subject)
    on conflict on constraint account_attempts_pkey do update
      set hits=case when a.started_at<=now()-span then 1 else least(a.hits+1,1000000) end,
        started_at=case when a.started_at<=now()-span then now() else a.started_at end
    returning a.hits into used;
  return used<=cap;
end $$;

revoke all on private.account_emails, private.account_attempts from public,anon,authenticated;
revoke all on function private.canonical_email(text), private.account_claim_email() from public,anon,authenticated;
revoke all on function public.account_email_taken(text), public.account_attempt(text,text,boolean) from public,anon,authenticated;
grant execute on function public.account_email_taken(text), public.account_attempt(text,text,boolean) to service_role;
commit;

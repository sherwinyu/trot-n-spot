-- Only the signed-in caller's JWT selects a counter. Never persist raw user
-- IDs, visit IDs, IPs, actions or payloads. Rotate the digest at UTC midnight.
create schema trot_diagnostics;
revoke all on schema trot_diagnostics from public, anon, authenticated;
create table trot_diagnostics.quota (
  day date not null,
  bucket bytea not null,
  used integer not null,
  primary key (day, bucket)
);
alter table trot_diagnostics.quota enable row level security;
revoke all on trot_diagnostics.quota from public, anon, authenticated;

create function public.reserve_trot_diagnostic()
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  caller uuid := auth.uid();
  today date := (statement_timestamp() at time zone 'UTC')::date;
  account_bucket bytea;
begin
  if caller is null then return false; end if;
  account_bucket := sha256(uuid_send(caller) || date_send(today));

  -- Lock the single daily total first so concurrent workers cannot overspend.
  insert into trot_diagnostics.quota values (today, '', 0)
    on conflict do nothing;
  if found then
    delete from trot_diagnostics.quota where day < today;
  end if;
  perform 1 from trot_diagnostics.quota
    where day = today and bucket = '' and used < 3000 for update;
  if not found then return false; end if;

  insert into trot_diagnostics.quota as q values (today, account_bucket, 1)
    on conflict (day, bucket) do update set used = q.used + 1 where q.used < 120;
  if not found then return false; end if;
  update trot_diagnostics.quota set used = used + 1 where day = today and bucket = '';
  return true;
end $$;
revoke all on function public.reserve_trot_diagnostic() from public, anon, authenticated;
grant execute on function public.reserve_trot_diagnostic() to authenticated;

create function trot_diagnostics.expire_quota()
returns void language sql set search_path = public as $$
  delete from trot_diagnostics.quota
    where day < (statement_timestamp() at time zone 'UTC')::date;
$$;
revoke all on function trot_diagnostics.expire_quota() from public, anon, authenticated;

-- Plain Postgres test fixtures don't have Supabase Cron. The deployment gate
-- requires the cleanup job before enabling the relay.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('trot-diagnostics-expiry', '5 0 * * *',
      'select trot_diagnostics.expire_quota()');
  end if;
end $$;

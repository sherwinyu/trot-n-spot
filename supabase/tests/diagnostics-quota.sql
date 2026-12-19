begin;
do $$
begin
  assert not has_function_privilege('anon', 'public.reserve_trot_diagnostic()', 'execute');
  assert not has_schema_privilege('authenticated', 'trot_diagnostics', 'usage');
  assert not has_table_privilege('authenticated', 'trot_diagnostics.quota', 'select,insert,update,delete');
  assert not has_function_privilege('authenticated', 'trot_diagnostics.expire_quota()', 'execute');
  raise notice 'PASS: callers cannot read, forge or reset private quota rows';
end $$;

set local role authenticated;
select test_login('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
do $$
begin
  for i in 1..120 loop
    assert public.reserve_trot_diagnostic();
  end loop;
  assert not public.reserve_trot_diagnostic(), '121st operation must be refused';
  perform test_login('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
  assert public.reserve_trot_diagnostic(), 'one account cannot exhaust another account limit';
  raise notice 'PASS: 120/account/day, separate users and no visit-based reset';
end $$;

reset role;
do $$
begin
  assert (select used from trot_diagnostics.quota where bucket = '') = 121;
  assert (select count(*) from trot_diagnostics.quota where octet_length(bucket) = 32) = 2;
  update trot_diagnostics.quota set used = 2999 where bucket = '';
end $$;
set local role authenticated;
do $$
begin
  assert public.reserve_trot_diagnostic();
  assert not public.reserve_trot_diagnostic();
  perform test_login('cccccccc-cccc-cccc-cccc-cccccccccccc');
  assert not public.reserve_trot_diagnostic(), 'global budget must cover fresh accounts';
  insert into journeys(user_id) values (auth.uid());
  raise notice 'PASS: 3000/day across accounts; exhausted telemetry never blocks starting a walk';
end $$;

reset role;
do $$
begin
  assert (select count(*) from trot_diagnostics.quota) = 3, 'no row for refused account';
  assert (select used from trot_diagnostics.quota where bucket = '') = 3000;
  update trot_diagnostics.quota set day = day - 1;
  assert public.reserve_trot_diagnostic();
  assert (select count(*) from trot_diagnostics.quota) = 2, 'rollover must clean stale rows before cron';
  update trot_diagnostics.quota set day = day - 1;
  perform trot_diagnostics.expire_quota();
  assert not exists (select from trot_diagnostics.quota);
  assert public.reserve_trot_diagnostic();
  perform trot_diagnostics.expire_quota();
  assert (select count(*) from trot_diagnostics.quota) = 2;
  raise notice 'PASS: expiry removes previous UTC day only and a fresh budget opens';
end $$;
rollback;

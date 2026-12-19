-- Disable the relay before rollback. Never remove the shared cron extension.
begin;
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'trot-diagnostics-expiry';
  end if;
end $$;
drop function public.reserve_trot_diagnostic();
drop function trot_diagnostics.expire_quota();
drop table trot_diagnostics.quota;
drop schema trot_diagnostics;
commit;

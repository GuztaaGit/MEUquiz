create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
select cron.schedule(
  'electrolearn-conversion-analytics-retention',
  '0 3 * * *',
  $$delete from public.conversion_analytics_events where created_at < now() - interval '90 days'$$
);

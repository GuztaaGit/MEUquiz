-- Anonymous, opt-in conversion analytics for ElectroLearn.
-- No user ID, email, IP address, full referrer, or free-form content is stored.
create table if not exists public.conversion_analytics_events (
  id bigint generated always as identity primary key,
  session_id uuid not null,
  event_name text not null check (event_name in (
    'landing_view','pricing_view','pricing_click','plan_selected',
    'signup_start','login_start','signup_submit','signup_email_sent',
    'signup_error','login_success','account_accessed','signup_confirmed',
    'checkout_start','checkout_redirect','checkout_error',
    'payment_return_success','payment_return_cancel','payment_return_expired',
    'payment_confirmed'
  )),
  plan text check (plan is null or plan in ('weekly','monthly')),
  method text check (method is null or method in ('pix','card')),
  source text check (source is null or source in ('direct','google','instagram','tiktok','facebook','whatsapp','other')),
  device text check (device is null or device in ('mobile','desktop')),
  created_at timestamptz not null default now()
);
create index if not exists conversion_analytics_events_created_at_idx
  on public.conversion_analytics_events (created_at desc);
create index if not exists conversion_analytics_events_session_idx
  on public.conversion_analytics_events (session_id, created_at);
alter table public.conversion_analytics_events enable row level security;
revoke all on public.conversion_analytics_events from public, anon, authenticated;
grant select, insert, delete on public.conversion_analytics_events to service_role;
grant usage, select on sequence public.conversion_analytics_events_id_seq to service_role;

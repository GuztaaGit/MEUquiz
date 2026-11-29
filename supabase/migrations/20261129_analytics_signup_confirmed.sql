alter table public.conversion_analytics_events
  drop constraint if exists conversion_analytics_events_event_name_check;
alter table public.conversion_analytics_events
  add constraint conversion_analytics_events_event_name_check
  check (event_name in (
    'landing_view','pricing_view','pricing_click','plan_selected',
    'signup_start','login_start','signup_submit','signup_email_sent',
    'signup_error','login_success','account_accessed','signup_confirmed',
    'checkout_start','checkout_redirect','checkout_error',
    'payment_return_success','payment_return_cancel','payment_return_expired',
    'payment_confirmed'
  ));

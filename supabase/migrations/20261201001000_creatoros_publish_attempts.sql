create table if not exists public.creatoros_publish_attempts (
 id uuid primary key default gen_random_uuid(),
 job_id uuid not null references public.creatoros_video_jobs(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 platform text not null check(platform in ('instagram','tiktok','youtube')),
 status text not null check(status in ('publishing','published','failed')),
 caption text,
 provider_container_id text,
 provider_post_id text,
 error_message text,
 published_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(job_id,platform)
);
alter table public.creatoros_publish_attempts enable row level security;
create policy "users read own publish attempts" on public.creatoros_publish_attempts for select to authenticated using ((select auth.uid())=user_id);
grant select on public.creatoros_publish_attempts to authenticated;

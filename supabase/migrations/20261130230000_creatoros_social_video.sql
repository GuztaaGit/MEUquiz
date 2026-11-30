-- CreatorOS official social connections and video pipeline jobs.
create table if not exists public.creatoros_oauth_states (
 state text primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 platform text not null check(platform in ('instagram','tiktok','youtube')),
 code_verifier text,
 expires_at timestamptz not null,
 used_at timestamptz,
 created_at timestamptz not null default now()
);
alter table public.creatoros_oauth_states enable row level security;
revoke all on public.creatoros_oauth_states from anon, authenticated;

create table if not exists public.creatoros_social_connections (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 platform text not null check(platform in ('instagram','tiktok','youtube')),
 token_ciphertext text not null,
 token_iv text not null,
 token_expires_at timestamptz,
 scope text,
 provider_account_id text,
 metadata jsonb not null default '{}'::jsonb,
 connected_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(user_id,platform)
);
alter table public.creatoros_social_connections enable row level security;
revoke all on public.creatoros_social_connections from anon, authenticated;

create table if not exists public.creatoros_video_jobs (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'queued' check(status in ('queued','planning','generating_audio','generating_visuals','rendering','ready','failed','cancelled')),
 prompt text not null,
 platform_targets text[] not null default array['instagram','tiktok','youtube'],
 aspect_ratio text not null default '9:16',
 duration_seconds integer not null default 30 check(duration_seconds between 5 and 180),
 script jsonb,
 audio_path text,
 video_path text,
 preview_url text,
 provider text,
 provider_job_id text,
 error_message text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
alter table public.creatoros_video_jobs enable row level security;
create policy "users read own CreatorOS video jobs" on public.creatoros_video_jobs for select to authenticated using ((select auth.uid())=user_id);
create policy "users create own CreatorOS video jobs" on public.creatoros_video_jobs for insert to authenticated with check ((select auth.uid())=user_id);
create policy "users update own CreatorOS video jobs" on public.creatoros_video_jobs for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
grant select,insert,update on public.creatoros_video_jobs to authenticated;

# CreatorOS Studio — Independence Roadmap

This document tracks the extraction of CreatorOS from the MEUquiz repository and the EletroLearn Supabase/Vercel projects.

## Safety and separation rules
- Do not reuse EletroLearn's Supabase project, database, storage, or credentials.
- Do not deploy production or publish to social accounts without explicit approval.
- Never commit secrets, service-role keys, OAuth secrets, encryption keys, or API keys.
- Paid provider calls must be behind explicit user confirmation and budget/rate limits.

## Target repository layout
```
CreatorOS-Studio/
  apps/web/                 # responsive CreatorOS UI
  supabase/functions/        # auth-bound API/agents/OAuth/jobs
  database/migrations/       # CreatorOS-only schema and RLS
  video-renderer/            # isolated FFmpeg worker/container
  integrations/               # official platform adapters
  packages/shared/            # shared schemas, validation, types
  tests/                     # unit/integration tests with mocks
  documentation/              # setup, security, architecture, operations
  .env.example
  README.md
```

## Extraction sequence
1. Preserve the existing MEUquiz PR and source branch as the safety copy.
2. Copy only CreatorOS-specific UI, Edge Functions, renderer, migrations, tests, and documentation into the new repository; remove MEUquiz/EletroLearn coupling.
3. Replace hard-coded Supabase project URL/anon key with environment-based configuration. Ensure no production credentials are copied.
4. Create a fresh Supabase project and review every migration before applying. Verify ownership/RLS and Storage policies with two test users.
5. Create a fresh Vercel project linked to the new repo; preview deployments only initially.
6. Configure secrets only in the new Supabase/Vercel/worker secret stores, never in git.
7. Add provider OAuth credentials and callback URLs only after the standalone preview is verified.
8. Implement TikTok and YouTube publishers using official APIs, with idempotency and explicit publish confirmation.
9. Test the entire flow using mocks and non-production test accounts; do not publish publicly.

## Progress update — 2026-12-01
- Added a script-to-video pipeline handoff in the UI: generated/reloaded script can prefill the video-job form with the script and calculated duration; the user must review and manually submit.
- CI now uses Deno npm dependency auto-install for edge-function checks.
- Agent syntax fixes are committed and awaiting fresh CI validation.

## Current known gaps
- OAuth has not been validated against real providers.
- TikTok and YouTube publisher adapters are not complete.
- Instagram Business/Creator account ID discovery remains to be implemented/validated.
- Supabase migrations and Edge Functions are not deployed in a standalone environment.
- Renderer currently creates slideshow videos from generated still images, narration, and captions; it is not footage generation.
- Renderer has an in-memory queue; production requires durable jobs, retry/backoff, concurrency limits, and cost controls.
- No live rendering or publishing test has been performed.

## Required environment variables (names only)
See each component README. Keep values out of this file. Frontend should use public URL/anon key only; privileged service role, OpenAI, OAuth, worker, and encryption secrets must stay server-side.

## Exit criteria for standalone preview
- Fresh repo and isolated Supabase/Vercel projects.
- All migrations reviewed and applied in the isolated database.
- RLS isolation verified with separate test accounts.
- CI passes including all CreatorOS Edge Functions.
- Frontend preview uses only the new project.
- Agent timeout, malformed input, provider errors, and rate-limit behavior tested with mocks.
- Worker health/queue, media validation, signed preview, and failure callbacks tested.
- Social integrations are read/status-only until explicit publish approval.


## Progress update — open-source video toolkits (2026-12-01)
- Located and linked HyperFrames, FFmpeg Skill, Whisper, yt-dlp, Claude Shorts, Ghost Editor, and Motion Skills in the Production UI.
- Added workflow presets to the video-job form and server-side validation/routing instructions in `creatoros-video-jobs`.
- Added `creatoros/VIDEO_TOOLKITS.md` with roles, status, next integration sequence, safety, and licensing notes.
- These are reference links and prompt routing only at this stage; the renderer does not yet execute these toolkits. Actual adapter installation, tests, and media processing are still pending.

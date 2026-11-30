# CreatorOS FFmpeg renderer worker

Standalone worker service. Build/deploy as a container (e.g. a private service); it is not a Supabase Edge Function.

## Environment
- `CREATOROS_VIDEO_WORKER_SECRET` — shared bearer secret
- `CREATOROS_VIDEO_CALLBACK_URL` — Supabase function callback URL
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — server-only Storage upload credentials
- `OPENAI_API_KEY` — required for script, images and TTS; **each job consumes API usage**
- Optional `CREATOROS_SCRIPT_MODEL`, `CREATOROS_IMAGE_MODEL`, `CREATOROS_TTS_MODEL`, `CREATOROS_TTS_VOICE`, `CREATOROS_VIDEO_BUCKET`

## API
- `GET /health`
- `POST /jobs` (Bearer worker secret) accepts job_id,user_id,prompt,duration_seconds,platform_targets,callback_url

The worker writes image-based scenes with narration and burns captions into a 1080x1920 H.264/AAC MP4, then uploads it to private Supabase Storage and calls the job callback. This first renderer uses generated still visuals (not generated motion footage). It uses an in-memory queue and is a prototype: deploy with a single instance, add persistent queue/retries and rate limits before production.

## Deploy
`docker build -t creatoros-renderer .`
Run with the environment above. Configure the Supabase Edge Function `CREATOROS_VIDEO_RENDERER_URL` to the worker's base URL and `CREATOROS_VIDEO_WORKER_SECRET` to the same secret. Create a private Storage bucket named `creatoros-video` first.

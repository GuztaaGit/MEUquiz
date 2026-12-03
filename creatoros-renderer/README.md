# CreatorOS FFmpeg renderer worker

Standalone worker service. Build/deploy as a container (e.g. a private service); it is not a Supabase Edge Function.

## Environment
- `CREATOROS_VIDEO_WORKER_SECRET` — shared bearer secret
- `CREATOROS_VIDEO_CALLBACK_URL` — Supabase function callback URL
- `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — server-only Storage upload credentials
- Optional `CREATOROS_VIDEO_BUCKET` (defaults to `creatoros-video`)

The current storyboard preview uses FFmpeg-generated scene cards and silent audio; it does not call paid providers. Scene cards use color/drawbox/drawtext filters (no SVG decoder required) and subtle animated background shapes. This is motion-graphics/storyboard output, not generated footage.

## API
- `GET /health`
- `POST /jobs` (Bearer worker secret) accepts job_id,user_id,prompt,duration_seconds,platform_targets,callback_url
- `POST /jobs` is limited to 20 requests per socket peer per 60 seconds; the limiter caps tracked peers at 2,048 and does not trust `X-Forwarded-For`.

The worker renders storyboard cards with silent audio and captions, uses `creatoros/video-renderer.js` to produce the final H.264/AAC MP4, then prepares a private Storage object and signed preview. It does not publish. The existing database represents the lifecycle as `queued → planning/rendering → ready` (equivalent to `queued → processing → completed`); errors are reported as `failed`.

The worker retries callbacks and bounds subprocess runtime. Its queue is still in memory: process termination or a prolonged callback/database outage can leave a job in a nonterminal state. A durable queue and independently scheduled reconciliation are required before production; neither is installed or configured here. Supabase schema, access, Storage, and real callbacks have not been validated without the integration.

## Deploy
From the repository root: `docker build -f creatoros-renderer/Dockerfile -t creatoros-renderer .`
Run with the environment above. Configure the Supabase Edge Function `CREATOROS_VIDEO_RENDERER_URL` to the worker's base URL and `CREATOROS_VIDEO_WORKER_SECRET` to the same secret. Create a private Storage bucket named `creatoros-video` first.


## Render output memory bound
- Before loading a completed MP4 into memory for upload, the worker checks that the output is a non-empty regular file (not a symlink) and is at most `CREATOROS_MAX_RENDER_OUTPUT_BYTES`.
- Default maximum is 256 MiB; accepted configuration is 1 byte through 1 GiB. This prevents an unexpectedly large render from being read wholesale into a Node.js buffer. Oversized renders fail before upload and are reported through the existing job failure callback.

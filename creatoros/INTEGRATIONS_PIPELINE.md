# CreatorOS integrations & video pipeline

## Intended pipeline
1. Research/Writer agent returns a structured script with scene beats.
2. Video job persists in `creatoros_video_jobs`.
3. Audio generation (TTS) and visuals are provider adapters; job state is updated at each stage.
4. Render worker produces 1080x1920 H.264/AAC MP4, captions burned in, then uploads to Supabase Storage.
5. User reviews the rendered asset and approves a platform-specific post.
6. Publishing adapters call official APIs only. Publishing remains explicit/manual approval.

## OAuth broker (Edge Function)
Function: `creatoros-social-oauth`
Start endpoints: POST `/instagram/start`, `/tiktok/start`, `/youtube/start` with a signed-in user's Bearer token. The response contains `authorize_url`.
Callback: GET `/callback` (must be registered exactly with each provider).
Tokens are encrypted AES-256-GCM before persistence; the service-role table is inaccessible to client roles.

Required Edge Function secrets:
- `CREATOROS_SOCIAL_CALLBACK_URL` (optional override; otherwise Supabase function callback URL)
- `CREATOROS_TOKEN_ENCRYPTION_KEY` (base64 of exactly 32 random bytes)
- Instagram: `META_APP_ID`, `META_APP_SECRET`
- TikTok: `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`
- YouTube: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`

Provider app review, redirect URI allow-list, scopes, account eligibility and public posting permissions must be completed separately. No account is connected until user completes OAuth. This code does not publish.

## Video worker contract
A renderer worker should accept a job ID plus script, media assets and output settings, render 9:16 MP4 (H.264/AAC, 1080x1920, 30 fps), upload into a private Storage bucket, then mark job `ready`. Do not run FFmpeg in Supabase Edge Functions; use a dedicated worker/container with FFmpeg. The UI should show status and a signed preview URL.

## Storage
Create a private bucket `creatoros-video`; object path format `{user_id}/{job_id}/final.mp4`. Use owner-based Storage policies. Signed URLs should be short-lived.

## Official docs
- Instagram publishing: https://developers.facebook.com/docs/instagram-platform/content-publishing
- TikTok Content Posting API: https://developers.tiktok.com/doc/content-posting-api-get-started
- YouTube upload: https://developers.google.com/youtube/v3/docs/videos/insert

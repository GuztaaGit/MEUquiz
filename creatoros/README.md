# CreatorOS Studio — isolated workspace

This directory is the boundary for CreatorOS work. Do not place CreatorOS runtime code in the ElectroLearn application root, and do not import from the root application.

## Safety contract

- No production deployment or promotion from this workspace.
- No Supabase migrations, OAuth connection changes, publishing, permission changes, user-data access, or paid provider calls without explicit action-specific authorization.
- Runtime tests use synthetic fixtures and local/mock adapters.
- Human approval is required before any publish action.
- Prefer MIT/Apache-2.0 dependencies; license/security review is required before adding media or motion libraries.

## Local transcription

- `transcription-adapter.js` converts Whisper verbose JSON or whisper.cpp transcript JSON into subtitle cues. It supports segment and word timestamps, bounded input, timing/text validation, and deterministic grouping.
- `transcription-runner.js` optionally launches an already-installed local whisper.cpp CLI. It uses `spawn` with `shell: false`, an explicit executable/model/audio path, a timeout, bounded stderr and output size, and temporary JSON cleanup. Model/audio/output files must stay under the configured local workspace; the executable must be an explicit absolute executable path.
- The runner makes no network/provider calls and never downloads a model. Its tests use a fake executable and synthetic placeholder files.

## Audio QA

- `audio-qa.js` validates FFprobe stream metadata and flags suspicious peak/RMS levels.
- `audio-qa-runner.js` runs local FFprobe and FFmpeg using argument arrays and `shell: false`; FFmpeg's `astats` filter supplies measured peak and RMS.
- The runner requires an explicit `workspaceRoot` and an existing regular local input file beneath it. It resolves real paths and rejects symlink escapes, remote/relative/option-like input paths, and NUL characters before spawning. Executable paths must be absolute and explicitly configured.
- It applies process timeouts and output bounds and never uploads or modifies the source audio. Tests inject fake processes and do not claim real FFmpeg waveform execution.

Run `npm test` in this directory for deterministic tests.

This does **not** install or invoke a real Whisper model in CI, decode user audio, or connect to the UI/video job lifecycle. Those remain separate unfinished runtime integrations.

## Verification boundary

Unit tests verify parsing, workspace confinement and process orchestration with fake processes. They do not prove real model inference, browser playback, deployed worker runtime, or end-to-end storage/callback behavior. Production actions and real provider calls remain blocked until separately authorized.

## Bounded media intake fetch

- `media-fetch.js` performs HTTPS-only GETs using DNS results from `media-url-policy.js` and a custom socket lookup pinned to a validated address; TLS SNI and the Host header remain the original DNS hostname.
- Redirects are manual (maximum 3 by default), and each destination is re-normalized and DNS-validated before a new request. No cookies, authorization, or caller-provided headers are forwarded.
- Responses are limited to 20 MiB by default, have a 15-second timeout, and accept only audio/image/video or `application/octet-stream` MIME declarations. Returned bytes remain untrusted and require format, malware/content, and rights review before storage or rendering.
- `media-content-inspection.js` verifies a small allowlist of image/audio/video magic signatures and checks compatibility with the declared MIME type before the fetcher returns bytes. Unknown formats, HTML masquerading as media, and MIME mismatches fail closed.
- This primitive returns bounded bytes only. It does not persist, upload, scan malware, authorize rights, or prove media safety beyond signature checks. Runtime intake integration remains unfinished.

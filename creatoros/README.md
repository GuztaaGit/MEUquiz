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

This does **not** install or invoke a real Whisper model in CI, decode user audio, or connect to the UI/video job lifecycle. Those remain separate unfinished runtime integrations. Run `npm test` in this directory for deterministic tests.

## Verification boundary

Unit tests verify parsing and process orchestration with a fake local executable. They do not prove real model inference, audio decoding, browser playback, deployed worker runtime, or end-to-end storage/callback behavior. Production actions and real provider calls remain blocked until separately authorized.

# CreatorOS Studio — isolated workspace

This directory is the boundary for CreatorOS work. Do not place CreatorOS runtime code in the ElectroLearn application root, and do not import from the root application.

## Safety contract

- No production deployment or promotion from this workspace.
- No Supabase migrations, OAuth connection changes, publishing, permission changes, user-data access, or paid provider calls without explicit action-specific authorization.
- Runtime tests use synthetic fixtures and local/mock adapters.
- Human approval is required before any publish action.
- Prefer MIT/Apache-2.0 dependencies; license/security review is required before adding media or motion libraries.

## Local transcription adapter

`transcription-adapter.js` converts transcript JSON already produced by a local Whisper or whisper.cpp installation into CreatorOS subtitle cues. It supports:
- Whisper verbose JSON `segments` with numeric seconds, timestamp strings, and optional word-level timestamps.
- whisper.cpp `transcription` segments with millisecond `offsets.from/to`.
- Bounded input and segment counts, timestamp/text validation, parent-segment bounds for word timestamps, deterministic grouping, and overlap rejection.

This adapter does **not** invoke or install Whisper, download audio, or make network/provider calls. Audio extraction, local model execution, and the user-facing transcription job remain separate unfinished integration work. Run `npm test` in this directory to exercise the deterministic fixtures.

## Verification boundary

Unit tests verify parsing and normalization only. They do not prove local model inference, audio decoding, browser playback, deployed worker runtime, or end-to-end storage/callback behavior. Production actions and real provider calls remain blocked until separately authorized.

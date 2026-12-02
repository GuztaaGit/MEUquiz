# CreatorOS Studio — isolated workspace

This directory is the boundary for CreatorOS work in this repository. Do not place CreatorOS runtime code in the ElectroLearn application root, and do not import from the root application.

## Safety contract

- No production deployment or promotion from this workspace.
- No Supabase migrations, OAuth connection changes, publishing, permission changes, user-data access, or paid provider calls without explicit action-specific authorization.
- Runtime tests must use synthetic fixtures and local/mock adapters.
- Human approval is required before any publish action.
- Prefer MIT/Apache-2.0 dependencies; license/security review is required before adding media or motion libraries.

## Current verified infrastructure snapshot (2026-12-02)

- Supabase project `creatoros-core` (`reqwmxfqxppughbqblly`) reports `ACTIVE_HEALTHY` in `sa-east-1`.
- Five CreatorOS Edge Functions are listed as `ACTIVE` with JWT verification enabled: agent, publish, video-jobs, social-oauth, and OpenAI healthcheck. This confirms deployment status only, not end-to-end behavior.
- Known Supabase advisor findings from the prior inspection: leaked-password protection disabled and seven RLS init-plan performance warnings. This automation has not changed auth settings or applied migrations.
- A Vercel GitHub integration comment reported a `creatoros` preview deployment as Ready for the isolated directory. The Vercel project/deployment API lookup in this run returned no project in account search and a 404 for the reported project ID; therefore its live runtime and project isolation could not be independently verified.
- This repository still contains unrelated ElectroLearn code outside `/creatoros`. CreatorOS changes in this PR remain restricted to `/creatoros` and its dedicated test workflow. Independent repository extraction is not yet complete.

## Implemented in this workspace

- Dependency-free citation evidence normalizer: HTTPS-only named hosts, rejects credentialed URLs, local names, IP literals, non-HTTPS schemes, duplicate sources, and oversized inputs.
- Deterministic idea scoring and evidence-linked editorial brief/script beats. Every factual basis item carries a source ID, title, URL, and bounded excerpt; output is explicitly marked `draft_requires_human_review`.
- Automated tests for URL safety, evidence deduplication/normalization, citation mapping, missing evidence rejection, and deterministic scoring.

## Verification

- GitHub Actions run `46829730738` on commit `e9cfb1f6d25bfc1123015246ab827ba1f6eef01e`: 8 tests passed, 0 failed.
- CI validates this isolated helper only. It does not verify web retrieval, authenticated user quotas, Supabase runtime, video rendering, or publication.
- The helper consumes supplied evidence; a real web-search adapter and authenticated/rate-limited runtime route are still unfinished.

## Next milestones

Real web research with source-grounded citations and a secure rate-limited endpoint; mobile Research & Writer UI; video-job integration and synthetic FFmpeg QA; local transcription/subtitle sync; audio/review/preview/history; human approval gate. Each integration requires tests and safe runtime evidence before being marked complete.
